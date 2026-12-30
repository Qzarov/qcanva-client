import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { formatFileSize, type UploadHandle } from '../api/drive';
import { getPageBackgroundHex, parseThemePalette } from '../theme/palettes';
import { isHubDropBusy } from '../dashboard/upload-queue';

/**
 * Native Android shell bridge (`QSpaceShellPlugin.kt`):
 * - Hardware touch haptics (rate-limited, reduced-motion aware, decoupled via `qspace:haptic`)
 * - Edge-to-edge system status/navigation bar contrast (`data-theme` + `data-viewer-fullscreen`)
 * - Android "Share to Q Space" incoming files (`ACTION_SEND` / `ACTION_SEND_MULTIPLE`)
 */

export type HapticKind = 'tick' | 'selection' | 'longPress' | 'confirm' | 'reject';

export const HAPTIC_EVENT_NAME = 'qspace:haptic';
export const SHARED_UPLOADED_EVENT_NAME = 'qspace:shared-uploaded';
export const HAPTIC_MIN_INTERVAL_MS = 18;

const VALID_HAPTIC_KINDS = new Set<string>(['tick', 'selection', 'longPress', 'confirm', 'reject']);

export interface SharedIncomingFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  path: string;
}

export interface SharedFilesPayload {
  files: SharedIncomingFile[];
  skippedCount?: number;
}

interface QSpaceShellPlugin {
  haptic(options: { kind: HapticKind }): Promise<{ triggered?: boolean }>;
  setSystemBars(options: { lightBars: boolean; backgroundColor?: string }): Promise<void>;
  getPendingSharedFiles(): Promise<SharedFilesPayload>;
  clearSharedFiles(options?: { ids?: string[] }): Promise<{ cleared?: number }>;
  addListener(
    eventName: 'sharedFilesReceived',
    listener: (payload: SharedFilesPayload) => void,
  ): Promise<PluginListenerHandle>;
}

const plugin = registerPlugin<QSpaceShellPlugin>('QSpaceShell');

const onAndroid = (): boolean => Capacitor.getPlatform() === 'android';

let lastHapticAt = -Infinity;
let lastSystemBarsKey: string | null = null;

export function isHapticKind(value: unknown): value is HapticKind {
  return typeof value === 'string' && VALID_HAPTIC_KINDS.has(value);
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * Triggers native Android hardware haptic feedback with an 18ms rate-limiter.
 * Safe no-op on web/desktop and when `prefers-reduced-motion: reduce` is enabled.
 */
export function triggerHaptic(kind: HapticKind): void {
  if (!onAndroid() || !isHapticKind(kind) || prefersReducedMotion()) return;
  const now = Date.now();
  if (now - lastHapticAt < HAPTIC_MIN_INTERVAL_MS) return;
  lastHapticAt = now;
  void plugin.haptic({ kind }).catch(() => {});
}

/**
 * Computes whether system status & navigation bars should render dark icons
 * (`lightBars = true` on Light theme, unless fullscreen PhotoViewer is active).
 */
export function computeLightSystemBars(root?: HTMLElement | null): boolean {
  const el = root ?? (typeof document !== 'undefined' ? document.documentElement : null);
  if (!el) return false;
  return el.dataset.theme === 'light' && el.dataset.viewerFullscreen !== '1';
}

export function computeSystemBarsBackgroundColor(root?: HTMLElement | null): string {
  const el = root ?? (typeof document !== 'undefined' ? document.documentElement : null);
  if (!el || el.dataset.viewerFullscreen === '1') return '#1f2128';
  const theme = el.dataset.theme === 'light' ? 'light' : 'dark';
  const palette = parseThemePalette(el.dataset.palette);
  return getPageBackgroundHex(theme, palette);
}

export function syncSystemBars(root?: HTMLElement | null, force = false): void {
  if (!onAndroid()) return;
  const lightBars = computeLightSystemBars(root);
  const backgroundColor = computeSystemBarsBackgroundColor(root);
  const key = `${lightBars ? '1' : '0'}:${backgroundColor}`;
  if (!force && lastSystemBarsKey === key) return;
  lastSystemBarsKey = key;
  void plugin.setSystemBars({ lightBars, backgroundColor }).catch(() => {});
}

/**
 * Reads a native staged shared file from `cacheDir/shared_incoming/` via
 * Capacitor's local WebView file proxy (`Capacitor.convertFileSrc`) as a Web `File`
 * without base64 bridge overhead.
 */
export async function readSharedFileAsWebFile(
  item: SharedIncomingFile,
  fetchImpl: typeof fetch = fetch,
): Promise<File> {
  const src =
    typeof Capacitor.convertFileSrc === 'function'
      ? Capacitor.convertFileSrc(item.path) || item.path
      : item.path;
  const response = await fetchImpl(src);
  if (!response.ok) {
    throw new Error(`Failed to read shared file (${response.status})`);
  }
  const blob = await response.blob();
  const mimeType = item.mimeType || blob.type || 'application/octet-stream';
  return new File([blob], item.name, { type: mimeType });
}

export async function clearSharedFiles(ids?: string[]): Promise<void> {
  if (!onAndroid()) return;
  try {
    await plugin.clearSharedFiles(ids && ids.length > 0 ? { ids } : {});
  } catch {
    // Cache cleanup is best-effort; stale files are also pruned natively.
  }
}

export interface InitNativeShellOptions {
  onSharedFiles?: (payload: SharedFilesPayload) => void;
}

/**
 * Wires native Android shell integrations once at app root:
 * 1. Global `qspace:haptic` event listener for decoupled haptics across views.
 * 2. Initial + MutationObserver sync for `data-theme` and `data-viewer-fullscreen` -> `setSystemBars`.
 * 3. Live + cold-start incoming Android Share (`ACTION_SEND` / `ACTION_SEND_MULTIPLE`) delivery.
 */
export function initNativeShell(options: InitNativeShellOptions = {}): () => void {
  if (!onAndroid() || typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  let disposed = false;
  const seenSharedIds = new Set<string>();
  let sharedListenerHandle: PluginListenerHandle | null = null;

  const handleHapticEvent = (event: Event) => {
    const detail = (event as CustomEvent<{ kind?: unknown }>).detail;
    if (isHapticKind(detail?.kind)) {
      triggerHaptic(detail.kind);
    }
  };
  window.addEventListener(HAPTIC_EVENT_NAME, handleHapticEvent);

  const root = document.documentElement;
  syncSystemBars(root, true);

  let observer: MutationObserver | null = null;
  if (typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver(() => {
      syncSystemBars(root);
    });
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-palette', 'data-viewer-fullscreen'],
    });
  }

  const deliverSharedPayload = (payload: SharedFilesPayload | null | undefined) => {
    if (disposed || !options.onSharedFiles || !payload) return;
    const rawFiles = Array.isArray(payload.files) ? payload.files : [];
    const freshFiles: SharedIncomingFile[] = [];
    for (const file of rawFiles) {
      if (!file || typeof file.id !== 'string' || !file.id || seenSharedIds.has(file.id)) continue;
      seenSharedIds.add(file.id);
      freshFiles.push(file);
    }
    const skippedCount =
      typeof payload.skippedCount === 'number' && payload.skippedCount > 0
        ? payload.skippedCount
        : 0;
    if (freshFiles.length > 0 || skippedCount > 0) {
      options.onSharedFiles({ files: freshFiles, skippedCount });
    }
  };

  if (options.onSharedFiles) {
    void plugin
      .addListener('sharedFilesReceived', (payload) => {
        deliverSharedPayload(payload);
      })
      .then((handle) => {
        if (disposed) {
          void handle.remove().catch(() => {});
        } else {
          sharedListenerHandle = handle;
        }
      })
      .catch(() => {});

    void plugin
      .getPendingSharedFiles()
      .then((payload) => {
        deliverSharedPayload(payload);
      })
      .catch(() => {});
  }

  return () => {
    disposed = true;
    window.removeEventListener(HAPTIC_EVENT_NAME, handleHapticEvent);
    observer?.disconnect();
    observer = null;
    if (sharedListenerHandle) {
      void sharedListenerHandle.remove().catch(() => {});
      sharedListenerHandle = null;
    }
  };
}

export interface SharedUploadJournal {
  startTask(input: {
    kind: 'upload';
    title: string;
    detail?: string;
    progress?: number | null;
    weight?: number;
  }): string;
  updateTask(id: string, patch: { progress?: number | null; detail?: string }): void;
  completeTask(id: string, detail?: string): void;
  failTask(id: string, detail?: string, retry?: () => void): void;
  removeTask?(id: string): void;
}

export interface SharedUploadCoordinatorDeps {
  isAuthenticated: () => boolean;
  uploadFile: (folderId: string, file: File, onProgress?: (percent: number) => void) => UploadHandle;
  readFile?: (item: SharedIncomingFile) => Promise<File>;
  clearFiles?: (ids?: string[]) => Promise<void>;
  onItemUploaded?: (file: File, items?: Array<{ name?: string; hash?: string | null }>) => void;
  journal: SharedUploadJournal;
  showToast: (message: string, type?: 'success' | 'error' | 'info', duration?: number) => void;
  getLocale?: () => 'ru' | 'en';
  haptic?: (kind: HapticKind) => void;
}

function uploadProgressDetail(size: number, percent: number): string {
  const safeSize = Math.max(0, size);
  const loaded = Math.round((safeSize * Math.min(100, Math.max(0, percent))) / 100);
  return `${formatFileSize(loaded)} / ${formatFileSize(safeSize)}`;
}

/**
 * Coordinates Android Share-to-Q-Space uploads into root Q Space (`'root'`).
 * - When authenticated: streams each cached file into `uploadFile('root', ...)`,
 *   updates `ActivityJournal` + toast feedback, and clears native cache afterwards.
 * - When unauthenticated: holds incoming files pending until `flushPending()` is
 *   called after login.
 */
export function createSharedFilesUploadCoordinator(deps: SharedUploadCoordinatorDeps) {
  const readFile = deps.readFile ?? readSharedFileAsWebFile;
  const clearFiles = deps.clearFiles ?? clearSharedFiles;
  const emitHaptic = deps.haptic ?? triggerHaptic;
  const isRu = () => (deps.getLocale ? deps.getLocale() !== 'en' : true);

  const pending: SharedIncomingFile[] = [];
  const queuedIds = new Set<string>();
  /** Refused while the hub frees the same file's space: not cleared, sent again only when asked. */
  const held = new Map<string, SharedIncomingFile>();
  let processing = false;
  let loginPromptShown = false;

  async function processQueue(): Promise<void> {
    if (processing) return;
    if (pending.length === 0) return;

    if (!deps.isAuthenticated()) {
      if (!loginPromptShown) {
        loginPromptShown = true;
        deps.showToast(
          isRu()
            ? 'Войдите в аккаунт, чтобы загрузить переданные файлы в Q Space'
            : 'Sign in to upload shared files to Q Space',
          'info',
          4500,
        );
      }
      return;
    }

    loginPromptShown = false;
    processing = true;
    let uploadedCount = 0;
    let failedCount = 0;
    const processedIds: string[] = [];

    try {
      while (pending.length > 0 && deps.isAuthenticated()) {
        const item = pending.shift()!;
        const taskId = deps.journal.startTask({
          kind: 'upload',
          title: item.name,
          detail: uploadProgressDetail(item.size, 0),
          progress: 0,
          weight: Math.max(1, item.size),
        });
        let keep = false;

        try {
          const webFile = await readFile(item);
          const handle = deps.uploadFile('root', webFile, (percent) => {
            deps.journal.updateTask(taskId, {
              progress: percent,
              detail: uploadProgressDetail(webFile.size || item.size, percent),
            });
          });
          const result = await handle.promise;
          deps.onItemUploaded?.(webFile, result?.items);
          deps.journal.completeTask(taskId, formatFileSize(webFile.size || item.size));
          uploadedCount += 1;
        } catch (error: any) {
          failedCount += 1;
          const msg =
            typeof error?.message === 'string' && error.message.trim()
              ? error.message.trim()
              : isRu()
                ? 'Не удалось загрузить файл'
                : 'Failed to upload file';
          if (isHubDropBusy(error)) {
            keep = true;
            held.set(item.id, item);
            deps.journal.failTask(taskId, msg, () => retryHeld(item.id, taskId));
          } else {
            deps.journal.failTask(taskId, msg);
          }
        } finally {
          if (!keep) {
            processedIds.push(item.id);
            queuedIds.delete(item.id);
          }
        }
      }
    } finally {
      processing = false;
      if (processedIds.length > 0) {
        await clearFiles(processedIds);
      }
    }

    if (uploadedCount > 0) {
      emitHaptic('confirm');
      deps.showToast(
        isRu()
          ? uploadedCount === 1
            ? 'Файл загружен в Q Space'
            : `Загружено в Q Space: ${uploadedCount}`
          : uploadedCount === 1
            ? 'File uploaded to Q Space'
            : `Uploaded to Q Space: ${uploadedCount}`,
        'success',
      );
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent(SHARED_UPLOADED_EVENT_NAME, { detail: { count: uploadedCount } }),
        );
      }
    }
    if (failedCount > 0) {
      emitHaptic('reject');
      deps.showToast(
        isRu()
          ? failedCount === 1
            ? 'Не удалось загрузить переданный файл'
            : `Не удалось загрузить файлов: ${failedCount}`
          : failedCount === 1
            ? 'Failed to upload shared file'
            : `Failed to upload ${failedCount} shared files`,
        'error',
      );
    }

    if (pending.length > 0 && deps.isAuthenticated()) {
      await processQueue();
    }
  }

  function retryHeld(id: string, taskId: string): void {
    const item = held.get(id);
    if (!item) return;
    held.delete(id);
    deps.journal.removeTask?.(taskId);
    pending.push(item);
    void processQueue();
  }

  function enqueue(payload: SharedFilesPayload): void {
    const files = Array.isArray(payload.files) ? payload.files : [];
    for (const file of files) {
      if (!file?.id || queuedIds.has(file.id)) continue;
      queuedIds.add(file.id);
      pending.push(file);
    }

    if (payload.skippedCount && payload.skippedCount > 0) {
      deps.showToast(
        isRu()
          ? `Пропущено файлов (лимит 20 файлов / 250 МБ): ${payload.skippedCount}`
          : `Skipped ${payload.skippedCount} files (20 files / 250 MB limit)`,
        'info',
        4500,
      );
    }

    if (pending.length > 0) {
      void processQueue();
    }
  }

  function flushPending(): void {
    if (pending.length > 0 && deps.isAuthenticated()) {
      void processQueue();
    }
  }

  return {
    enqueue,
    flushPending,
    getPendingCount: () => pending.length,
  };
}

/** Internal test helper to reset module-level rate-limiter & system-bar cache. */
export function _resetNativeShellStateForTests(): void {
  lastHapticAt = -Infinity;
  lastSystemBarsKey = null;
}
