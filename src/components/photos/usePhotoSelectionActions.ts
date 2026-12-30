/**
 * What photo selection actions do: move the selected photos to a folder, add them to
 * an album (or a new one), remove them from the open album. The container owns the
 * selection and the feed; it hands in accessors and callbacks and renders
 * `FolderPickerDialog` from the state returned here.
 */
import { ref, type Ref } from 'vue';
import { hubRefusalMessage } from '../../api/hub-errors';
import { ApiError } from '../../api/client';
import { driveApi } from '../../api/drive';
import { isPhotosMock, photosApi, photosMockDrive, type Album } from '../../api/photos';
import { spacesApi, type SpaceItemsInput, type SpaceSummary } from '../../api/spaces';
import { promptDialog } from '../../composables/appDialog';
import { refusedNewSpaceText } from '../../composables/spaceAdd';
import { useI18n } from '../../composables/useI18n';
import { useSpaces } from '../../composables/useSpaces';
import { useToast } from '../../composables/useToast';
import type { PickedFolder } from '../FolderPickerDialog.vue';

function isMockPhotosMode(): boolean {
  return typeof isPhotosMock === 'function' && isPhotosMock();
}

export function spaceToAlbum(s: SpaceSummary): Album {
  return {
    id: s.id,
    name: s.name,
    count: s.mediaCount ?? s.itemCount ?? s.sourceCount ?? 0,
    bytes: 0,
    createdAt: s.updatedAt ?? '',
    addedAt: s.updatedAt ?? '',
    coverFileIds: s.coverFileIds ?? [],
  };
}

export async function listGalleryAlbums(): Promise<Album[]> {
  if (isMockPhotosMode()) return photosApi.albums();
  const { spaces } = useSpaces();
  const res = await spacesApi.list();
  const list = Array.isArray(res.spaces) ? res.spaces : [];
  spaces.value = list;
  return list.map(spaceToAlbum);
}

export async function createGalleryAlbum(name: string): Promise<{ id: string }> {
  if (isMockPhotosMode()) return photosApi.createAlbum(name);
  const created = await spacesApi.create(name);
  await useSpaces().load(true);
  return { id: created.id };
}

export async function addGalleryAlbumItems(albumId: string, fileIds: readonly string[]): Promise<number> {
  if (isMockPhotosMode()) return photosApi.addToAlbum(albumId, [...fileIds]);
  const res = await spacesApi.addItems(albumId, fileIds);
  void useSpaces().load(true);
  return res.added;
}

export function removedFromSpaceKey(removed: number, total: number, notYours: number) {
  if (removed >= total) return 'photosRemovedFromAlbumToast' as const;
  return notYours ? 'photosRemovedOwnToast' as const : 'photosRemovedPartialToast' as const;
}

/** An editor of a Space takes out only what they added: the hub answers `space_not_your_item`. */
export function albumRemoveErrorKey(err: unknown): 'photosAlbumRemoveNotYoursToast' | 'photosAlbumRemoveFailedToast' {
  return err instanceof ApiError && err.body?.code === 'space_not_your_item'
    ? 'photosAlbumRemoveNotYoursToast'
    : 'photosAlbumRemoveFailedToast';
}

/**
 * Takes the objects out of a Space. When others added some of them, the hub refuses and names those:
 * the rest goes without them. Nothing of one's own among them → the refusal itself.
 */
export async function removeOwnSpaceItems(
  spaceId: string,
  input: SpaceItemsInput,
): Promise<{ removed: number; notYours: number }> {
  try {
    return { removed: (await spacesApi.removeItems(spaceId, input)).removed, notYours: 0 };
  } catch (err) {
    const foreign = err instanceof ApiError && err.body?.code === 'space_not_your_item' ? err.body.notYours : null;
    if (!foreign) throw err;
    const asked = 'length' in input ? { fileIds: input } : input;
    const rest = {
      fileIds: (asked.fileIds ?? []).filter((id) => !foreign.fileIds.includes(id)),
      yandexPaths: (asked.yandexPaths ?? []).filter((path) => !foreign.yandexPaths.includes(path)),
      resources: (asked.resources ?? []).filter((one) => !foreign.resources.some(
        (other: { kind: string; id: string }) => other.kind === one.kind && other.id === one.id,
      )),
    };
    if (!rest.fileIds.length && !rest.yandexPaths.length && !rest.resources.length) throw err;
    return {
      removed: (await spacesApi.removeItems(spaceId, rest)).removed,
      notYours: foreign.fileIds.length + foreign.yandexPaths.length + foreign.resources.length,
    };
  }
}

export async function removeGalleryAlbumItems(albumId: string, fileIds: readonly string[]): Promise<number> {
  if (isMockPhotosMode()) return photosApi.removeFromAlbum(albumId, [...fileIds]);
  const res = await spacesApi.removeItems(albumId, fileIds);
  void useSpaces().load(true);
  return res.removed;
}

export async function renameGalleryAlbum(albumId: string, name: string): Promise<void> {
  if (isMockPhotosMode()) {
    await photosApi.renameAlbum(albumId, name);
    return;
  }
  await spacesApi.rename(albumId, name);
  await useSpaces().load(true);
}

export async function deleteGalleryAlbum(albumId: string): Promise<void> {
  if (isMockPhotosMode()) {
    await photosApi.deleteAlbum(albumId);
    return;
  }
  await spacesApi.remove(albumId);
  await useSpaces().load(true);
}

/** At most this many `PATCH /drive/files/:id` in flight. */
export const MOVE_CONCURRENCY = 6;

export interface MoveResult {
  moved: string[];
  failed: string[];
  /** Why the hub refused, when a folder rule was the reason for a failure. */
  refusal?: string;
}

/** Moves every file; one failure never stops the others. Results keep the input order. */
export async function moveFilesToFolder(
  fileIds: readonly string[],
  folderId: string | null,
  concurrency: number = MOVE_CONCURRENCY,
): Promise<MoveResult> {
  const ok: boolean[] = new Array(fileIds.length).fill(false);
  let next = 0;
  let refusal: string | null = null;
  const worker = async (): Promise<void> => {
    while (next < fileIds.length) {
      const i = next;
      next += 1;
      try {
        const mockDrive = photosMockDrive();
        if (mockDrive) await mockDrive.moveFile(fileIds[i] as string, folderId);
        else await driveApi.moveFile(fileIds[i] as string, folderId);
        ok[i] = true;
      } catch (err) {
        ok[i] = false;
        refusal ??= hubRefusalMessage(err);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, fileIds.length) }, worker));
  return {
    moved: fileIds.filter((_, i) => ok[i]),
    failed: fileIds.filter((_, i) => !ok[i]),
    ...(refusal ? { refusal } : {}),
  };
}

export interface PhotoSelectionActionsOptions {
  /** The current selection, read when an action starts. */
  selected: () => Iterable<string>;
  /** The album the feed is showing, if any ("remove from album" works on it). */
  albumId?: () => string | null | undefined;
  /**
   * The folder a selected file is in now (`null` = disk root); `undefined` when unknown.
   * Used to skip no-op moves and to grey out the current folder in the picker.
   */
  folderOf?: (fileId: string) => string | null | undefined;
  /** Drop these file ids from the selection. */
  deselect: (fileIds: string[]) => void;
  /** Files that actually moved: the feed reloads the groups they left and entered. */
  onMoved?: (fileIds: string[], folderId: string | null) => void;
  /** Album membership changed: the feed reloads (inside an album) and counts refresh. */
  onAlbumChanged?: (kind: 'add' | 'remove', albumId: string, fileIds: string[]) => void;
}

export interface PhotoSelectionActions {
  busy: Ref<boolean>;
  moveOpen: Ref<boolean>;
  albumMenuOpen: Ref<boolean>;
  /** `null` until loaded. */
  albums: Ref<Album[] | null>;
  albumsFailed: Ref<boolean>;
  /** What the picker must not offer: the folder the whole selection already sits in. */
  moveExclusion(): { ids: string[]; root: boolean };
  openMove(): void;
  closeMove(): void;
  loadAlbums(): Promise<void>;
  toggleAlbumMenu(): Promise<void>;
  closeAlbumMenu(): void;
  moveTo(folder: PickedFolder): Promise<void>;
  addToAlbum(albumId: string): Promise<void>;
  createAlbumAndAdd(): Promise<void>;
  removeFromAlbum(): Promise<void>;
}

export function usePhotoSelectionActions(opts: PhotoSelectionActionsOptions): PhotoSelectionActions {
  const { t } = useI18n();
  const toast = useToast();

  const busy = ref(false);
  const moveOpen = ref(false);
  const albumMenuOpen = ref(false);
  const albums = ref<Album[] | null>(null);
  const albumsFailed = ref(false);

  const fmt = (key: Parameters<typeof t>[0], vars: Record<string, string | number>): string =>
    t(key).replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));

  const snapshot = (): string[] => [...opts.selected()];

  function openMove(): void {
    if (busy.value || snapshot().length === 0) return;
    albumMenuOpen.value = false;
    moveOpen.value = true;
  }

  function closeMove(): void {
    moveOpen.value = false;
  }

  function closeAlbumMenu(): void {
    albumMenuOpen.value = false;
  }

  async function loadAlbums(): Promise<void> {
    albumsFailed.value = false;
    albums.value = null;
    try {
      albums.value = await listGalleryAlbums();
    } catch {
      albumsFailed.value = true;
    }
  }

  async function toggleAlbumMenu(): Promise<void> {
    if (albumMenuOpen.value) {
      albumMenuOpen.value = false;
      return;
    }
    if (busy.value) return;
    albumMenuOpen.value = true;
    await loadAlbums();
  }

  function moveExclusion(): { ids: string[]; root: boolean } {
    const ids = snapshot();
    if (ids.length === 0 || !opts.folderOf) return { ids: [], root: false };
    const first = opts.folderOf(ids[0] as string);
    if (first === undefined || !ids.every((id) => opts.folderOf?.(id) === first)) {
      return { ids: [], root: false };
    }
    return first === null ? { ids: [], root: true } : { ids: [first], root: false };
  }

  async function moveTo(folder: PickedFolder): Promise<void> {
    const all = snapshot();
    moveOpen.value = false;
    if (all.length === 0 || busy.value) return;
    // Files already in the target are not touched (unknown location: send it).
    const already = all.filter((id) => opts.folderOf?.(id) === folder.id);
    const ids = all.filter((id) => !already.includes(id));
    if (ids.length === 0) {
      toast.show(t('photosAlreadyInFolderToast'), 'info');
      return;
    }
    busy.value = true;
    try {
      const { moved, failed, refusal } = await moveFilesToFolder(ids, folder.id);
      // Moved photos (and those that were there already) leave the selection; failed ones stay.
      const done = [...moved, ...already];
      if (done.length > 0) opts.deselect(done);
      if (moved.length > 0) opts.onMoved?.(moved, folder.id);
      if (failed.length === 0) {
        toast.show(fmt('photosMovedToast', { n: moved.length, folder: folder.name }), 'success');
      } else if (moved.length === 0) {
        toast.show(refusal ?? fmt('photosMoveFailedToast', { failed: failed.length }), 'error');
      } else {
        const partial = fmt('photosMovedPartialToast', { n: moved.length, folder: folder.name, failed: failed.length });
        toast.show(refusal ? `${partial} ${refusal}` : partial, 'error');
      }
    } finally {
      busy.value = false;
    }
  }

  /**
   * The hub says how many it really added (photos already in the album do not count).
   * 0: nothing happened, the selection stays and an info toast says so. Otherwise the
   * whole selection is done (the rest were in the album already) and leaves the selection.
   */
  async function addIds(albumId: string, albumName: string, ids: string[], created: boolean): Promise<void> {
    let added: number;
    try {
      added = await addGalleryAlbumItems(albumId, ids);
    } catch (err) {
      toast.show((created ? refusedNewSpaceText(err, t) : null) ?? hubRefusalMessage(err) ?? t('photosAlbumAddFailedToast'), 'error');
      return;
    }
    if (added <= 0) {
      toast.show(fmt('photosAlreadyInAlbumToast', { album: albumName }), 'info');
      return;
    }
    opts.deselect(ids);
    opts.onAlbumChanged?.('add', albumId, ids);
    const vars = { n: added, total: ids.length, album: albumName };
    const key = created
      ? 'photosAlbumCreatedToast'
      : added < ids.length
        ? 'photosAddedPartialToast'
        : 'photosAddedToAlbumToast';
    toast.show(fmt(key, vars), 'success');
  }

  async function addToAlbum(albumId: string): Promise<void> {
    const ids = snapshot();
    albumMenuOpen.value = false;
    if (ids.length === 0 || busy.value) return;
    const name = albums.value?.find((a) => a.id === albumId)?.name ?? '';
    busy.value = true;
    try {
      await addIds(albumId, name, ids, false);
    } finally {
      busy.value = false;
    }
  }

  async function createAlbumAndAdd(): Promise<void> {
    const ids = snapshot();
    albumMenuOpen.value = false;
    if (ids.length === 0 || busy.value) return;
    const name = (
      await promptDialog({
        title: t('photosNewAlbumTitle'),
        placeholder: t('photosNewAlbumName'),
        confirmLabel: t('photosCreateAndAdd'),
        cancelLabel: t('cancel'),
        maxLength: 120,
      })
    )?.trim();
    if (!name) return;
    busy.value = true;
    try {
      let id: string;
      try {
        ({ id } = await createGalleryAlbum(name));
      } catch {
        toast.show(t('photosAlbumAddFailedToast'), 'error');
        return;
      }
      await addIds(id, name, ids, true);
    } finally {
      busy.value = false;
    }
  }

  async function removeFromAlbum(): Promise<void> {
    const albumId = opts.albumId?.();
    const ids = snapshot();
    if (!albumId || ids.length === 0 || busy.value) return;
    busy.value = true;
    try {
      let removed: number;
      let notYours = 0;
      try {
        if (isMockPhotosMode()) removed = await photosApi.removeFromAlbum(albumId, [...ids]);
        else {
          ({ removed, notYours } = await removeOwnSpaceItems(albumId, ids));
          void useSpaces().load(true);
        }
      } catch (err) {
        toast.show(t(albumRemoveErrorKey(err)), 'error');
        return;
      }
      // The hub reports how many were really in the album; 0 means nothing changed.
      if (removed <= 0) {
        toast.show(t('photosNotInAlbumToast'), 'info');
        return;
      }
      opts.deselect(ids);
      opts.onAlbumChanged?.('remove', albumId, ids);
      toast.show(
        fmt(removedFromSpaceKey(removed, ids.length, notYours), {
          n: removed,
          total: ids.length,
        }),
        'success',
      );
    } finally {
      busy.value = false;
    }
  }

  return {
    busy,
    moveOpen,
    albumMenuOpen,
    albums,
    albumsFailed,
    moveExclusion,
    openMove,
    closeMove,
    loadAlbums,
    toggleAlbumMenu,
    closeAlbumMenu,
    moveTo,
    addToAlbum,
    createAlbumAndAdd,
    removeFromAlbum,
  };
}
