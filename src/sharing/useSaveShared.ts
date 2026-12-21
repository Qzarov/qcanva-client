import { computed, ref, type Ref } from 'vue';
import { isAuthenticated } from '../api/client';
import { spacesApi } from '../api/spaces';
import {
  sharedMountsApi,
  type IncomingShareItem,
  type MountAlbumsResult,
  type MountSaveResult,
  type ShareViewerState,
} from '../api/sharedMounts';
import { useI18n } from '../composables/useI18n';
import { useSpaces } from '../composables/useSpaces';
import { useToast } from '../composables/useToast';

/**
 * What «Добавить к себе» saves: a `/s/:token` link, a `/w/:token` wishlist link, or
 * an object the viewer reached through an account grant (direct route).
 */
export type SaveSharedTarget =
  | { kind: 'share-token'; token: string; targetType?: IncomingShareItem['targetType']; targetId?: string }
  | { kind: 'wishlist-token'; token: string }
  | { kind: 'grant'; targetType: IncomingShareItem['targetType']; targetId: string };

export type SaveSharedState = {
  mountId: string | null;
  /** In «Поделились со мной»; independent of albums (either may be on alone). */
  inSharedWithMe: boolean;
  albumIds: string[];
};

const PENDING_KEY = 'qspace:pending-save';
const EMPTY: SaveSharedState = { mountId: null, inSharedWithMe: false, albumIds: [] };

export function targetKey(target: SaveSharedTarget): string {
  return target.kind === 'grant' ? `${target.targetType}:${target.targetId}` : `${target.kind}:${target.token}`;
}

/** The server's viewer state (`viewerState` / `save-state`) as client state. */
export function stateFromViewer(viewer: Partial<ShareViewerState> | null | undefined): SaveSharedState {
  if (!viewer) return { ...EMPTY };
  const albumIds = Array.isArray(viewer.albumIds) ? [...viewer.albumIds] : [];
  const inShared = typeof viewer.inSharedWithMe === 'boolean' ? viewer.inSharedWithMe : Boolean(viewer.saved) && albumIds.length === 0;
  return { mountId: viewer.mountId ?? null, inSharedWithMe: inShared, albumIds };
}

function readPending(): { key: string; path: string } | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writePending(value: { key: string; path: string } | null) {
  try {
    if (value) sessionStorage.setItem(PENDING_KEY, JSON.stringify(value));
    else sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // Private mode: the guest simply taps again after signing in.
  }
}

type Navigate = (to: { path: string; query: Record<string, string> }) => unknown;

/**
 * State and actions behind `SaveSharedControl`. Every change is optimistic and rolls
 * back on failure; toasts for one target share a key, so quick toggles update one
 * toast instead of stacking a wall of them.
 */
export function useSaveShared(target: Ref<SaveSharedTarget | null>, options: { currentPath: () => string; navigate: Navigate }) {
  const { t } = useI18n();
  const toast = useToast();
  const { spaces, load: loadSpaces, refresh: refreshSpaces } = useSpaces();
  const state = ref<SaveSharedState>({ ...EMPTY });
  const busy = ref(false);
  let queue: Promise<unknown> = Promise.resolve();

  const saved = computed(() => state.value.inSharedWithMe || state.value.albumIds.length > 0);
  /** Albums the user can add to (own or editor). */
  const albums = computed(() => spaces.value
    .filter((s) => (s.kind ?? 'album') === 'album' && (s.role === 'owner' || s.role === 'editor'))
    .map((s) => ({ id: s.id, name: s.name })));
  const albumNames = computed(() => new Map(albums.value.map((a) => [a.id, a.name])));

  const toastKey = () => (target.value ? `save-shared:${targetKey(target.value)}` : 'save-shared');
  const notify = (message: string, type: 'success' | 'info' | 'error' = 'success') =>
    toast.show(message, type, 3500, { key: toastKey() });

  function setFromViewer(viewer: Partial<ShareViewerState> | null | undefined) {
    state.value = stateFromViewer(viewer);
  }

  async function loadFromServer() {
    const current = target.value;
    if (!current || !isAuthenticated()) return;
    const targetType = current.kind === 'grant' ? current.targetType : current.kind === 'share-token' ? current.targetType : undefined;
    const targetId = current.kind === 'grant' ? current.targetId : current.kind === 'share-token' ? current.targetId : undefined;
    if (!targetType || !targetId) return;
    try {
      setFromViewer(await sharedMountsApi.saveState({ targetType, targetId }));
    } catch {
      // Older hub or no access: leave the button in its unsaved state.
    }
  }

  function applyResult(result: MountSaveResult | MountAlbumsResult | undefined, fallback: SaveSharedState) {
    if (!result) { state.value = fallback; return; }
    const next = result as Partial<SaveSharedState> & { mountId?: string | null };
    state.value = {
      mountId: next.mountId ?? null,
      inSharedWithMe: typeof next.inSharedWithMe === 'boolean' ? next.inSharedWithMe : fallback.inSharedWithMe,
      albumIds: Array.isArray(next.albumIds) ? [...next.albumIds] : fallback.albumIds,
    };
  }

  /** Sends the desired state: creates the mount, updates it, or removes it. */
  function commit(desired: SaveSharedState, message: string | null) {
    const current = target.value;
    if (!current) return Promise.resolve();
    const before = { ...state.value, albumIds: [...state.value.albumIds] };
    state.value = desired;
    if (message) notify(message);
    const run = async () => {
      busy.value = true;
      try {
        const mountId = state.value.mountId ?? before.mountId;
        const wantsAnything = desired.inSharedWithMe || desired.albumIds.length > 0;
        if (!wantsAnything) {
          if (mountId) {
            // PUT lets the hub auto-delete link-only mounts while keeping direct push grants hidden (inSharedWithMe: false).
            applyResult(await sharedMountsApi.updateAlbums(mountId, {
              albumIds: [],
              inSharedWithMe: false,
            }), { ...EMPTY, mountId: null });
            return;
          }
          if (current.kind === 'grant') {
            applyResult(await sharedMountsApi.create({
              targetType: current.targetType,
              targetId: current.targetId,
              albumIds: [],
              inSharedWithMe: false,
            }), { ...EMPTY, mountId: null });
            return;
          }
          state.value = { ...EMPTY };
          return;
        }
        if (!mountId) {
          const body = { albumIds: desired.albumIds, inSharedWithMe: desired.inSharedWithMe };
          const result = current.kind === 'share-token'
            ? await sharedMountsApi.mountToken(current.token, body)
            : current.kind === 'wishlist-token'
              ? await sharedMountsApi.create({ token: current.token, channel: 'wishlist_public', ...body })
              : await sharedMountsApi.create({ targetType: current.targetType, targetId: current.targetId, ...body });
          applyResult(result, desired);
          return;
        }
        applyResult(await sharedMountsApi.updateAlbums(mountId, {
          albumIds: desired.albumIds,
          inSharedWithMe: desired.inSharedWithMe,
        }), { ...desired, mountId });
      } catch (cause) {
        state.value = before;
        notify(cause instanceof Error && cause.message ? cause.message : t('saveSharedFailed'), 'error');
      } finally {
        busy.value = false;
      }
    };
    queue = queue.then(run, run);
    return queue;
  }

  function requireAuth(): boolean {
    if (isAuthenticated()) return true;
    const current = target.value;
    if (current) writePending({ key: targetKey(current), path: options.currentPath() });
    options.navigate({ path: '/login', query: { next: options.currentPath() } });
    return false;
  }

  /** Trigger click / mobile tap: put it in «Поделились со мной» (never removes). */
  function saveDefault(options?: { silent?: boolean }) {
    if (!requireAuth()) return Promise.resolve();
    if (saved.value) return Promise.resolve();
    return commit({ ...state.value, inSharedWithMe: true }, options?.silent ? null : t('saveSharedAddedShared'));
  }

  function toggleShared() {
    if (!requireAuth()) return Promise.resolve();
    const s = state.value;
    if (!s.inSharedWithMe) return commit({ ...s, inSharedWithMe: true }, t('saveSharedAddedShared'));
    if (s.albumIds.length === 0) return commit({ ...s, inSharedWithMe: false }, t('saveSharedRemovedShared'));
    const message = s.albumIds.length === 1
      ? t('saveSharedOnlyInAlbum').replace('{name}', albumNames.value.get(s.albumIds[0]!) ?? '')
      : t('saveSharedOnlyInAlbums').replace('{n}', String(s.albumIds.length));
    return commit({ ...s, inSharedWithMe: false }, message);
  }

  function toggleAlbum(albumId: string) {
    if (!requireAuth()) return Promise.resolve();
    const s = state.value;
    const name = albumNames.value.get(albumId) ?? '';
    if (s.albumIds.includes(albumId)) {
      const albumIds = s.albumIds.filter((id) => id !== albumId);
      const left = s.inSharedWithMe || albumIds.length > 0;
      return commit({ ...s, albumIds }, left ? t('saveSharedRemovedAlbum').replace('{name}', name) : t('saveSharedRemoved'));
    }
    // From nothing saved, ticking an album also puts it in «Поделились со мной» (it can be unticked after).
    const inSharedWithMe = saved.value ? s.inSharedWithMe : true;
    return commit({ ...s, inSharedWithMe, albumIds: [...s.albumIds, albumId] }, t('saveSharedAddedAlbum').replace('{name}', name));
  }

  async function createAlbum(name: string) {
    const trimmed = name.trim();
    if (!trimmed || !requireAuth()) return;
    try {
      const created = await spacesApi.create(trimmed, { kind: 'album' });
      await refreshSpaces();
      if (created?.id) await toggleAlbum(created.id);
    } catch (cause) {
      notify(cause instanceof Error && cause.message ? cause.message : t('saveSharedFailed'), 'error');
    }
  }

  /** Mobile sheet «Отменить» and «Убрать из сохранённых». */
  function removeAll() {
    if (!saved.value) return Promise.resolve();
    return commit({ ...EMPTY, mountId: state.value.mountId }, t('saveSharedRemoved'));
  }

  /** After sign-in: finish the save the guest asked for on this very page. */
  function resumePending(): boolean {
    const pending = readPending();
    const current = target.value;
    if (!pending || !current || !isAuthenticated()) return false;
    if (pending.key !== targetKey(current) || pending.path !== options.currentPath()) return false;
    writePending(null);
    void saveDefault();
    return true;
  }

  function ensureAlbums() {
    if (isAuthenticated()) void loadSpaces();
  }

  return {
    state,
    saved,
    busy,
    albums,
    albumNames,
    setFromViewer,
    loadFromServer,
    saveDefault,
    toggleShared,
    toggleAlbum,
    createAlbum,
    removeAll,
    resumePending,
    ensureAlbums,
  };
}
