import { ref, type Ref } from 'vue';

export interface LocalImagePreviewEntry {
  thumbUrl: string | null;
  fullUrl: string | null;
  nameSizeKey: string | null;
  createdAt: number;
  lastAccessAt: number;
}

export type PreviewIdInput =
  | string
  | null
  | undefined
  | Array<string | null | undefined>
  | {
      fileId?: string | null;
      photoId?: string | null;
      tempId?: string | null;
      hash?: string | null;
      id?: string | null;
    };

export interface PreviewLookupQuery {
  fileId?: string | null;
  photoId?: string | null;
  tempId?: string | null;
  hash?: string | null;
  name?: string | null;
  size?: number | null;
  bytes?: number | null;
}

const MAX_MEMORY_ENTRIES = 120;
const MAX_IDB_ENTRIES = 40;
const THUMB_MAX_DIM = 420;
const THUMB_QUALITY = 0.82;

const IDB_NAME = 'qspace-local-image-preview-v1';
const IDB_STORE = 'thumbs';

const BROWSER_DECODABLE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/svg+xml',
  'image/bmp',
]);

const BROWSER_DECODABLE_EXTS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'avif',
  'svg',
  'bmp',
]);

/**
 * Returns true if the browser's native <img> element can decode and display this image
 * without waiting for server-side media-worker transcoding.
 */
export function isBrowserDecodableImage(item: {
  name?: string | null;
  mime?: string | null;
  mimeType?: string | null;
  kind?: string | null;
}): boolean {
  if (item.kind === 'video') return false;
  const rawMime = (item.mime || item.mimeType || '').trim().toLowerCase().split(';')[0] ?? '';
  if (rawMime) {
    if (BROWSER_DECODABLE_MIMES.has(rawMime)) return true;
    // Explicit non-browser-decodable image MIME (e.g. image/heic, image/x-canon-cr2, image/tiff)
    if (rawMime.startsWith('image/')) return false;
  }
  const name = (item.name || '').trim().toLowerCase();
  const dot = name.lastIndexOf('.');
  if (dot >= 0 && dot < name.length - 1) {
    const ext = name.slice(dot + 1);
    return BROWSER_DECODABLE_EXTS.has(ext);
  }
  return false;
}

export function makeNameSizeKey(name?: string | null, size?: number | null): string | null {
  if (!name || typeof size !== 'number' || !Number.isFinite(size) || size < 0) return null;
  return `ns:${name}:${size}`;
}

function normalizeIds(ids?: PreviewIdInput): string[] {
  if (!ids) return [];
  if (typeof ids === 'string') return ids.trim() ? [ids.trim()] : [];
  if (Array.isArray(ids)) {
    return ids.map((v) => (typeof v === 'string' ? v.trim() : '')).filter(Boolean);
  }
  const out: string[] = [];
  for (const val of [ids.fileId, ids.photoId, ids.id, ids.tempId, ids.hash]) {
    if (typeof val === 'string' && val.trim()) out.push(val.trim());
  }
  return out;
}

// Reactive version counter bumped whenever entries are added/updated/evicted.
const cacheVersion = ref(0);

// Internal canonical records (unique per uploaded asset) so multiple keys share the same object URLs
// and revoking happens cleanly only when a canonical record is evicted.
interface CanonicalRecord {
  id: number;
  keys: Set<string>;
  thumbUrl: string | null;
  fullUrl: string | null;
  nameSizeKey: string | null;
  createdAt: number;
  lastAccessAt: number;
}

let nextRecordId = 1;
const keyToRecord = new Map<string, CanonicalRecord>();
const recordsByLru = new Map<number, CanonicalRecord>(); // insertion order = LRU order (oldest first)
const pendingIdbHydrations = new Set<string>();

function bumpVersion(): void {
  cacheVersion.value += 1;
}

function revokeUrlSafe(url: string | null): void {
  if (!url || !url.startsWith('blob:')) return;
  try {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  } catch {
    // Ignore revoke errors
  }
}

function touchRecord(rec: CanonicalRecord): void {
  rec.lastAccessAt = Date.now();
  recordsByLru.delete(rec.id);
  recordsByLru.set(rec.id, rec);
}

function evictLruIfNeeded(): void {
  while (recordsByLru.size > MAX_MEMORY_ENTRIES) {
    const oldest = recordsByLru.values().next().value as CanonicalRecord | undefined;
    if (!oldest) break;
    recordsByLru.delete(oldest.id);
    for (const key of oldest.keys) {
      if (keyToRecord.get(key) === oldest) {
        keyToRecord.delete(key);
      }
    }
    revokeUrlSafe(oldest.thumbUrl);
    if (oldest.fullUrl && oldest.fullUrl !== oldest.thumbUrl) {
      revokeUrlSafe(oldest.fullUrl);
    }
  }
}

function createRecord(
  keys: string[],
  fullUrl: string | null,
  thumbUrl: string | null,
  nameSizeKey: string | null,
): CanonicalRecord {
  const now = Date.now();
  const rec: CanonicalRecord = {
    id: nextRecordId++,
    keys: new Set<string>(),
    thumbUrl,
    fullUrl,
    nameSizeKey,
    createdAt: now,
    lastAccessAt: now,
  };
  for (const k of keys) {
    if (!k) continue;
    rec.keys.add(k);
    keyToRecord.set(k, rec);
  }
  if (nameSizeKey) {
    rec.keys.add(nameSizeKey);
    keyToRecord.set(nameSizeKey, rec);
  }
  recordsByLru.set(rec.id, rec);
  evictLruIfNeeded();
  bumpVersion();
  return rec;
}

// ----- IndexedDB persistence for recent <= 40 WebP thumbnails -----

interface StoredThumbRow {
  key: string;
  blob: Blob;
  updatedAt: number;
}

let idbPromise: Promise<IDBDatabase | null> | null = null;

function openPreviewDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (idbPromise) return idbPromise;
  idbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          const store = db.createObjectStore(IDB_STORE, { keyPath: 'key' });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return idbPromise;
}

async function saveThumbBlobToIdb(keys: string[], blob: Blob): Promise<void> {
  if (keys.length === 0) return;
  const db = await openPreviewDb();
  if (!db) return;
  try {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    const now = Date.now();
    for (const key of keys) {
      store.put({ key, blob, updatedAt: now } satisfies StoredThumbRow);
    }
    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
    await pruneIdbEntries(db);
  } catch {
    // Best-effort persistence
  }
}

async function pruneIdbEntries(db: IDBDatabase): Promise<void> {
  try {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    const allReq = store.getAll();
    const rows = await new Promise<StoredThumbRow[]>((resolve) => {
      allReq.onsuccess = () => resolve((allReq.result as StoredThumbRow[]) ?? []);
      allReq.onerror = () => resolve([]);
    });
    if (rows.length <= MAX_IDB_ENTRIES) return;
    rows.sort((a, b) => a.updatedAt - b.updatedAt);
    const toDelete = rows.length - MAX_IDB_ENTRIES;
    for (let i = 0; i < toDelete; i++) {
      const row = rows[i];
      if (row) store.delete(row.key);
    }
  } catch {
    // Ignore pruning errors
  }
}

async function loadThumbBlobFromIdb(keys: string[]): Promise<Blob | null> {
  if (keys.length === 0) return null;
  const db = await openPreviewDb();
  if (!db) return null;
  try {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const store = tx.objectStore(IDB_STORE);
    for (const key of keys) {
      const req = store.get(key);
      const row = await new Promise<StoredThumbRow | undefined>((resolve) => {
        req.onsuccess = () => resolve(req.result as StoredThumbRow | undefined);
        req.onerror = () => resolve(undefined);
      });
      if (row?.blob) return row.blob;
    }
  } catch {
    // Ignore IDB read errors
  }
  return null;
}

// ----- Hardware-accelerated thumbnail generation (createImageBitmap + OffscreenCanvas / canvas) -----

async function generateHardwareThumbnailBlob(file: Blob): Promise<Blob | null> {
  if (typeof createImageBitmap !== 'function') return null;
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const srcW = bitmap.width;
    const srcH = bitmap.height;
    if (!srcW || !srcH) return null;

    const scale = Math.min(1, THUMB_MAX_DIM / Math.max(srcW, srcH));
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));

    if (typeof OffscreenCanvas !== 'undefined') {
      const canvas = new OffscreenCanvas(dstW, dstH);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, dstW, dstH);
        if (typeof canvas.convertToBlob === 'function') {
          try {
            return await canvas.convertToBlob({ type: 'image/webp', quality: THUMB_QUALITY });
          } catch {
            return await canvas.convertToBlob({ type: 'image/jpeg', quality: THUMB_QUALITY });
          }
        }
      }
    }

    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = dstW;
      canvas.height = dstH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, dstW, dstH);
        const blob = await new Promise<Blob | null>((resolve) => {
          try {
            canvas.toBlob((b) => resolve(b), 'image/webp', THUMB_QUALITY);
          } catch {
            resolve(null);
          }
        });
        if (blob) return blob;
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    try {
      bitmap?.close();
    } catch {
      // Ignore bitmap close error
    }
  }
}

function queryKeys(query: PreviewLookupQuery): string[] {
  const keys: string[] = [];
  for (const k of [query.fileId, query.photoId, query.tempId, query.hash]) {
    if (typeof k === 'string' && k.trim()) keys.push(k.trim());
  }
  const sizeVal = typeof query.size === 'number' ? query.size : query.bytes;
  const nsKey = makeNameSizeKey(query.name, sizeVal);
  if (nsKey) keys.push(nsKey);
  return keys;
}

/**
 * Registers an uploaded/picked image File in the local preview cache immediately so
 * grid tiles and fullscreen viewers can display it without waiting for media-worker.
 *
 * Returns a handle with the immediate `fullUrl`, a `bindIds(ids)` helper to attach
 * server-assigned `fileId`/`photoId` once upload completes, and `thumbReady` promise.
 */
export function registerUploadedFilePreview(
  file: File,
  ids?: PreviewIdInput,
): {
  fullUrl: string | null;
  nameSizeKey: string | null;
  bindIds: (serverIds: PreviewIdInput) => void;
  thumbReady: Promise<string | null>;
} {
  const nameSizeKey = makeNameSizeKey(file.name, file.size);
  const initialKeys = normalizeIds(ids);

  const isImage =
    (file.type && file.type.toLowerCase().startsWith('image/')) ||
    isBrowserDecodableImage({ name: file.name, mime: file.type });

  if (!isImage || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return {
      fullUrl: null,
      nameSizeKey,
      bindIds: () => {},
      thumbReady: Promise.resolve(null),
    };
  }

  const fullUrl = URL.createObjectURL(file);
  const rec = createRecord(initialKeys, fullUrl, fullUrl, nameSizeKey);

  let generatedBlob: Blob | null = null;

  const bindIds = (serverIds: PreviewIdInput): void => {
    const newKeys = normalizeIds(serverIds);
    if (newKeys.length === 0) return;
    for (const k of newKeys) {
      rec.keys.add(k);
      keyToRecord.set(k, rec);
    }
    touchRecord(rec);
    bumpVersion();
    if (generatedBlob) {
      void saveThumbBlobToIdb(newKeys, generatedBlob);
    }
  };

  const thumbReady = generateHardwareThumbnailBlob(file).then((blob) => {
    if (!blob) return rec.thumbUrl;
    generatedBlob = blob;
    const thumbUrl = URL.createObjectURL(blob);
    // Only update if this record is still alive in LRU
    if (recordsByLru.has(rec.id)) {
      const prevThumb = rec.thumbUrl;
      rec.thumbUrl = thumbUrl;
      if (prevThumb && prevThumb !== rec.fullUrl) {
        revokeUrlSafe(prevThumb);
      }
      touchRecord(rec);
      bumpVersion();
    } else {
      revokeUrlSafe(thumbUrl);
      return null;
    }
    const persistKeys = Array.from(rec.keys);
    void saveThumbBlobToIdb(persistKeys, blob);
    return thumbUrl;
  });

  return {
    fullUrl,
    nameSizeKey,
    bindIds,
    thumbReady,
  };
}

/**
 * Aliases an existing cached preview entry (found via `fromQuery`) to newly assigned server IDs.
 */
export function aliasUploadedFilePreview(
  fromQuery: PreviewLookupQuery | string,
  newIds: PreviewIdInput,
): boolean {
  const lookupKeys = typeof fromQuery === 'string' ? [fromQuery] : queryKeys(fromQuery);
  let rec: CanonicalRecord | undefined;
  for (const k of lookupKeys) {
    rec = keyToRecord.get(k);
    if (rec) break;
  }
  if (!rec) return false;
  const targets = normalizeIds(newIds);
  if (targets.length === 0) return false;
  for (const k of targets) {
    rec.keys.add(k);
    keyToRecord.set(k, rec);
  }
  touchRecord(rec);
  bumpVersion();
  return true;
}

/**
 * Synchronously looks up a locally cached preview entry (and reads `cacheVersion.value`
 * so Vue computed properties automatically re-evaluate when thumbnails arrive or IDs bind).
 */
export function getLocalPreview(query: PreviewLookupQuery): LocalImagePreviewEntry | null {
  void cacheVersion.value;
  const keys = queryKeys(query);
  for (const k of keys) {
    const rec = keyToRecord.get(k);
    if (rec) {
      touchRecord(rec);
      return {
        thumbUrl: rec.thumbUrl,
        fullUrl: rec.fullUrl,
        nameSizeKey: rec.nameSizeKey,
        createdAt: rec.createdAt,
        lastAccessAt: rec.lastAccessAt,
      };
    }
  }
  return null;
}

/**
 * Attempts to hydrate a persisted WebP thumbnail from IndexedDB for an unprocessed item
 * after a page reload. No-op if already in memory or already hydrating.
 */
export async function hydrateLocalPreview(query: PreviewLookupQuery): Promise<LocalImagePreviewEntry | null> {
  const existing = getLocalPreview(query);
  if (existing) return existing;

  const keys = queryKeys(query);
  if (keys.length === 0) return null;
  const dedupKey = keys[0]!;
  if (pendingIdbHydrations.has(dedupKey)) return null;
  pendingIdbHydrations.add(dedupKey);
  try {
    const blob = await loadThumbBlobFromIdb(keys);
    if (!blob || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return null;
    }
    const thumbUrl = URL.createObjectURL(blob);
    const sizeVal = typeof query.size === 'number' ? query.size : query.bytes;
    const nsKey = makeNameSizeKey(query.name, sizeVal);
    const rec = createRecord(keys, null, thumbUrl, nsKey);
    return {
      thumbUrl: rec.thumbUrl,
      fullUrl: rec.fullUrl,
      nameSizeKey: rec.nameSizeKey,
      createdAt: rec.createdAt,
      lastAccessAt: rec.lastAccessAt,
    };
  } finally {
    pendingIdbHydrations.delete(dedupKey);
  }
}

export function useLocalImagePreviewCache(): {
  version: Ref<number>;
  registerUploadedFilePreview: typeof registerUploadedFilePreview;
  aliasUploadedFilePreview: typeof aliasUploadedFilePreview;
  getLocalPreview: typeof getLocalPreview;
  hydrateLocalPreview: typeof hydrateLocalPreview;
  isBrowserDecodableImage: typeof isBrowserDecodableImage;
} {
  return {
    version: cacheVersion,
    registerUploadedFilePreview,
    aliasUploadedFilePreview,
    getLocalPreview,
    hydrateLocalPreview,
    isBrowserDecodableImage,
  };
}

export function __resetLocalImagePreviewCacheForTests(): void {
  for (const rec of recordsByLru.values()) {
    revokeUrlSafe(rec.thumbUrl);
    if (rec.fullUrl && rec.fullUrl !== rec.thumbUrl) {
      revokeUrlSafe(rec.fullUrl);
    }
  }
  recordsByLru.clear();
  keyToRecord.clear();
  pendingIdbHydrations.clear();
  nextRecordId = 1;
  idbPromise = null;
  bumpVersion();
}
