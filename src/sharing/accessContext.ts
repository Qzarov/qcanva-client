import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import { request } from '../api/client';
import type { ShareGrantRole, ShareTargetType } from '../api/shares';
import { onIncomingMutated } from '../notifications/useNotifications';

export interface AccessTarget {
  targetType: ShareTargetType;
  targetId?: string;
  path?: string;
  sourceId?: string;
  subPath?: string;
}

export type AccessItem = {
  id: string;
  kind?: string;
  key?: string;
  name?: string;
  sourceId?: string | null;
  subPath?: string;
};

export type AccessSource = {
  id: string;
  kind: 'folder' | 'space' | 'space_source' | 'share_bundle' | 'yandex' | 'direct' | 'publication';
  publication?: 'public' | 'authenticated';
  title: string;
  href?: string;
  canManage: boolean;
  targetType?: ShareTargetType;
  targetId?: string;
  path?: string;
  spaceSourceId?: string;
  folderTitle?: string;
  removeItem?: { fileIds?: string[]; yandexPaths?: string[]; resources?: { kind: string; id: string }[] };
};

export type AccessPath = {
  sourceId: string;
  role: ShareGrantRole;
  containerRole?: ShareGrantRole;
  applies: boolean;
  canManage: boolean;
};

export type AccessPerson = {
  id: string;
  name: string;
  maxEffectiveRole: ShareGrantRole;
  paths: AccessPath[];
};

export type AccessInvite = {
  id: string;
  invitationId: string;
  name: string;
  sourceId: string;
  role: ShareGrantRole;
  canManage: boolean;
};

export type AccessLink = {
  id: string;
  sourceId: string;
  kind: 'public' | 'native' | 'wishlist_public';
  canManage: boolean;
  authRequired: boolean;
  passwordRequired: boolean;
  role: ShareGrantRole;
  expiresAt?: string | null;
};

interface AccessBase {
  owner: { id: string; name: string };
  sources: AccessSource[];
}

export interface OwnerAccess extends AccessBase {
  audience: 'owner';
  people: AccessPerson[];
  pending: AccessInvite[];
  links: AccessLink[];
}
export interface RecipientAccess extends AccessBase {
  audience: 'recipient';
  self: AccessPerson;
  sharedSpaces: { spaceId: string; participants: { id: string; name: string; role?: ShareGrantRole }[] }[];
}
export type AccessContext = OwnerAccess | RecipientAccess;

export function accessTarget(item?: AccessItem): AccessTarget | undefined {
  if (!item?.id || item.id === 'root' || item.kind === 'yandex-root') return;
  if (item.kind?.startsWith('yandex') || item.id.startsWith('yandex:')) {
    if (item.subPath !== undefined) return { targetType: 'yandex_ref', targetId: item.id, subPath: item.subPath };
    const path = item.id.replace(/^yandex:/, '').replace(/^disk:/, '');
    if (path === '/') return;
    if (item.sourceId) return path.startsWith('/')
      ? { targetType: 'yandex_ref', sourceId: item.sourceId, path }
      : undefined;
    return path.startsWith('/') ? { targetType: 'yandex_ref', path } : { targetType: 'yandex_ref', targetId: path };
  }
  switch (item.kind) {
    case 'canvas': case 'text-document': case 'html-document': case 'interactive-template': case 'folder': case 'space':
      return { targetType: item.kind, targetId: item.id };
    case 'board': case 'sheet': case 'wishlist':
      return { targetType: 'interactive-template', targetId: item.id };
    default: return { targetType: 'file', targetId: item.id };
  }
}

function contextQuery(target: AccessTarget) {
  const params = new URLSearchParams({ targetType: target.targetType });
  for (const key of ['targetId', 'path', 'sourceId', 'subPath'] as const) {
    const value = target[key];
    if (value) params.set(key, value);
  }
  return params.toString();
}

// A change to one ancestor can affect every open descendant. Keep no graph in storage.
const generation = ref(0);
export function invalidateAccessContext() { generation.value++; }

export function useAccessContext(target: Readonly<Ref<AccessTarget | undefined>>) {
  const data = shallowRef<AccessContext>();
  const error = ref(false);
  const refresh = ref(0);
  const query = computed(() => target.value && contextQuery(target.value));
  const reload = () => { refresh.value++; };
  onScopeDispose(onIncomingMutated(reload));
  watch([query, generation, refresh], async ([search], _, cleanup) => {
    data.value = undefined;
    error.value = false;
    if (!search) return;
    const abort = new AbortController();
    cleanup(() => abort.abort());
    try {
      const result = await request<AccessContext>('/shares/context?' + search, {
        cache: 'no-store', signal: abort.signal, skipAuthRedirect: true,
      });
      if (abort.signal.aborted) return;
      if (!result || !Array.isArray(result.sources) || !result.owner ||
        (result.audience === 'owner'
          ? !Array.isArray(result.people) || !Array.isArray(result.pending) || !Array.isArray(result.links)
          : result.audience !== 'recipient' || !result.self || !Array.isArray(result.sharedSpaces))) throw new Error();
      const sources = new Set(result.sources.map(s => s.id));
      const validPath = (path: { sourceId: string }) => sources.has(path.sourceId);
      const validPerson = (person: AccessPerson) => !!person.paths.length && person.paths.every(validPath);
      if (result.audience === 'owner'
        ? !result.people.every(validPerson) || !result.pending.every(validPath) || !result.links.every(validPath)
        : !validPerson(result.self)) throw new Error();
      data.value = result;
    } catch {
      if (!abort.signal.aborted) error.value = true;
    }
  }, { immediate: true, flush: 'sync' });
  return { data, error, reload };
}
