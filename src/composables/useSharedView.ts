import { reactive, watch } from 'vue';
import type { IncomingShareItem } from '../api/sharedMounts';
import type { FeedTreeNode } from '../dashboard/feed-tree';
import type { SpaceFeedType } from '../api/spaces';

/**
 * The view of «Доступные мне» (`/shared`): how the feed is grouped, sorted,
 * filtered and which badges sit on the cards. The first sort key drives the groups,
 * the rest order the cards inside each group. Kept in `localStorage`.
 */
export type SharedSortKey = 'album' | 'owner' | 'role' | 'type' | 'date';
export type SharedBadgeKey = SharedSortKey | 'size';
export type SharedDir = 'asc' | 'desc';

export type SharedDateBucket = 'week' | 'month' | 'earlier';
export type SharedStatusFilter = 'active' | 'closed';
export const SHARED_DATE_BUCKETS: readonly SharedDateBucket[] = ['week', 'month', 'earlier'];
export const SHARED_NO_ALBUM = '__none__';
const CLOSED_GROUP = '__closed__';

export const SHARED_SORT_KEYS: readonly SharedSortKey[] = ['album', 'owner', 'role', 'type', 'date'];
export const SHARED_BADGE_KEYS: readonly SharedBadgeKey[] = ['album', 'owner', 'role', 'type', 'date', 'size'];

export interface SharedViewState {
  sort: SharedSortKey[];
  dirs: Partial<Record<SharedSortKey, SharedDir>>;
  badges: SharedBadgeKey[];
  filters: {
    types: SpaceFeedType[];
    albums: string[];
    owners: string[];
    roles: Array<IncomingShareItem['role']>;
    dates?: SharedDateBucket[];
    status?: SharedStatusFilter[];
  };
}

export interface SharedLabels {
  noAlbum: string;
  closed: string;
  albumFallback: string;
  roles: Record<IncomingShareItem['role'], string>;
  types: Record<SpaceFeedType, string>;
  dates: { week: string; month: string; earlier: string };
}

export const DEFAULT_SHARED_LABELS: SharedLabels = {
  noAlbum: 'Вне Space',
  closed: 'Доступ закрыт',
  albumFallback: 'Space',
  roles: { editor: 'Редактор', contributor: 'Соавтор', viewer: 'Просмотр' },
  types: { canva: 'Холсты', document: 'Документы', book: 'Книги', image: 'Картинки', video: 'Видео', audio: 'Аудио', other: 'Другое' },
  dates: { week: 'На этой неделе', month: 'В этом месяце', earlier: 'Раньше' },
};

export interface SharedGroup {
  key: string;
  title: string;
  items: IncomingShareItem[];
  pinLast: boolean;
}

export interface AlbumRef { id: string; name: string }

const STORAGE_KEY = 'qspace:sharedView';
const ROLE_RANK: Record<IncomingShareItem['role'], number> = { editor: 3, contributor: 2, viewer: 1 };
const DAY = 86_400_000;

export function defaultSharedView(): SharedViewState {
  return {
    sort: ['album'],
    dirs: {},
    badges: ['owner', 'album'],
    filters: { types: [], albums: [], owners: [], roles: [], dates: [], status: [] },
  };
}

/** Roles and dates read best newest/strongest first; names read A to Z. */
export function defaultDir(key: SharedSortKey): SharedDir {
  return key === 'role' || key === 'date' ? 'desc' : 'asc';
}
const dirOf = (state: SharedViewState, key: SharedSortKey): SharedDir => state.dirs[key] ?? defaultDir(key);
const sign = (state: SharedViewState, key: SharedSortKey) => (dirOf(state, key) === 'desc' ? -1 : 1);

export function isClosed(item: IncomingShareItem): boolean {
  return item.status !== 'active';
}

/** The kind the Filters window knows an item by. */
export function feedTypeOf(item: IncomingShareItem): SpaceFeedType {
  switch (item.targetType) {
    case 'canvas':
    case 'html-document':
    case 'interactive-template':
      return 'canva';
    case 'text-document':
      return 'document';
    case 'file': {
      const mime = (item.mime ?? '').toLowerCase();
      if (mime.startsWith('image/')) return 'image';
      if (mime.startsWith('video/')) return 'video';
      if (mime.startsWith('audio/')) return 'audio';
      if (mime === 'application/pdf' || mime === 'application/epub+zip') return 'book';
      if (mime.startsWith('text/')) return 'document';
      return 'other';
    }
    default:
      return 'other';
  }
}

const stamp = (item: IncomingShareItem): number => {
  const parsed = Date.parse(item.updatedAt ?? item.addedAt);
  return Number.isFinite(parsed) ? parsed : 0;
};
const ownerName = (item: IncomingShareItem) => item.owner.name ?? '';
const collator = (a: string, b: string) => a.localeCompare(b, 'ru', { numeric: true, sensitivity: 'base' });

function albumNamesOf(item: IncomingShareItem, albumsById?: ReadonlyMap<string, AlbumRef> | Record<string, AlbumRef>): AlbumRef[] {
  const lookup = (id: string) => (albumsById instanceof Map ? albumsById.get(id) : (albumsById as Record<string, AlbumRef> | undefined)?.[id]);
  return item.albums.map((album) => ({ id: album.id, name: lookup(album.id)?.name ?? album.name }));
}

function compareBy(a: IncomingShareItem, b: IncomingShareItem, key: SharedSortKey, state: SharedViewState): number {
  const dir = sign(state, key);
  switch (key) {
    case 'owner': return collator(ownerName(a), ownerName(b)) * dir;
    case 'role': return (ROLE_RANK[a.role] - ROLE_RANK[b.role]) * dir;
    case 'type': return collator(feedTypeOf(a), feedTypeOf(b)) * dir;
    case 'date': return (stamp(a) - stamp(b)) * dir;
    case 'album': return collator(a.albums[0]?.name ?? '', b.albums[0]?.name ?? '') * dir;
  }
}

/**
 * The order of objects inside one folder of the «Папки» view. Grouping by Space or owner means
 * nothing there and changes nothing.
 */
export function compareSharedNodes(a: FeedTreeNode, b: FeedTreeNode, state: SharedViewState): number {
  const x = (a.raw as { incoming?: IncomingShareItem } | null)?.incoming;
  const y = (b.raw as { incoming?: IncomingShareItem } | null)?.incoming;
  const type = (node: FeedTreeNode) => feedTypeOf({ targetType: node.kind, mime: node.mime } as IncomingShareItem);
  for (const key of state.sort) {
    let diff = 0;
    if (key === 'date') diff = ((Date.parse(a.updatedAt ?? '') || 0) - (Date.parse(b.updatedAt ?? '') || 0)) * sign(state, key);
    else if (key === 'type') diff = collator(x ? feedTypeOf(x) : type(a), y ? feedTypeOf(y) : type(b)) * sign(state, key);
    else if (key === 'role' && x && y) diff = compareBy(x, y, key, state);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** Items with a closed door sink to the end of a group; the keys after the first order the rest. */
function sortInside(list: IncomingShareItem[], state: SharedViewState): IncomingShareItem[] {
  const secondary = state.sort.slice(1);
  return [...list].sort((a, b) => {
    if (isClosed(a) !== isClosed(b)) return isClosed(a) ? 1 : -1;
    for (const key of secondary) {
      const diff = compareBy(a, b, key, state);
      if (diff !== 0) return diff;
    }
    return (stamp(b) - stamp(a)) || collator(a.title, b.title);
  });
}

export function dateBucket(item: IncomingShareItem, now: number = Date.now()): { key: SharedDateBucket; rank: number } {
  const age = now - stamp(item);
  if (age <= 7 * DAY) return { key: 'week', rank: 3 };
  if (age <= 31 * DAY) return { key: 'month', rank: 2 };
  return { key: 'earlier', rank: 1 };
}

/**
 * Groups the feed by the first sort key. `album` fans one item out into every album it is in
 * («Вне Space» last); `role` puts closed doors under «Доступ закрыт», last.
 */
export function groupIncoming(
  items: readonly IncomingShareItem[],
  state: SharedViewState,
  albumsById?: ReadonlyMap<string, AlbumRef> | Record<string, AlbumRef>,
  labels: SharedLabels = DEFAULT_SHARED_LABELS,
  now: number = Date.now(),
): SharedGroup[] {
  const primary = state.sort[0];
  if (!primary) return [{ key: 'all', title: '', items: sortInside([...items], state), pinLast: false }];

  const map = new Map<string, SharedGroup & { rank: number }>();
  const push = (key: string, title: string, item: IncomingShareItem, pinLast = false, rank = 0) => {
    let group = map.get(key);
    if (!group) map.set(key, (group = { key, title, items: [], pinLast, rank }));
    group.items.push(item);
  };

  for (const item of items) {
    if (primary === 'album') {
      const albums = albumNamesOf(item, albumsById);
      if (!albums.length) push(SHARED_NO_ALBUM, labels.noAlbum, item, true);
      else for (const album of albums) push(album.id, album.name || labels.albumFallback, item);
    } else if (primary === 'owner') {
      push(item.owner.id ?? `name:${ownerName(item)}`, ownerName(item), item);
    } else if (primary === 'role') {
      if (isClosed(item)) push(CLOSED_GROUP, labels.closed, item, true);
      else push(item.role, labels.roles[item.role], item, false, ROLE_RANK[item.role]);
    } else if (primary === 'type') {
      const type = feedTypeOf(item);
      push(type, labels.types[type], item);
    } else {
      const bucket = dateBucket(item, now);
      push(bucket.key, labels.dates[bucket.key as keyof SharedLabels['dates']], item, false, bucket.rank);
    }
  }

  const sg = sign(state, primary);
  return [...map.values()]
    .sort((a, b) => {
      if (a.pinLast !== b.pinLast) return a.pinLast ? 1 : -1;
      if (primary === 'role' || primary === 'date') return (a.rank - b.rank) * sg;
      return collator(a.title, b.title) * sg;
    })
    .map(({ rank: _rank, ...group }) => ({ ...group, items: sortInside(group.items, state) }));
}

/** Narrow the feed by kind, Space («Вне Space» included), owner and role; `query` matches title or owner. */
export function filterIncoming(items: readonly IncomingShareItem[], state: SharedViewState, query = '', now: number = Date.now()): IncomingShareItem[] {
  const q = query.trim().toLowerCase();
  const { types, albums, owners, roles = [], dates = [], status = [] } = state.filters;
  return items.filter((item) => {
    if (q && !item.title.toLowerCase().includes(q) && !ownerName(item).toLowerCase().includes(q)) return false;
    if (types.length && !types.includes(feedTypeOf(item))) return false;
    if (owners.length && !(item.owner.id && owners.includes(item.owner.id))) return false;
    if (roles.length && !roles.includes(item.role)) return false;
    if (dates.length && !dates.includes(dateBucket(item, now).key)) return false;
    if (status.length && !status.includes(isClosed(item) ? 'closed' : 'active')) return false;
    if (albums.length) {
      const none = albums.includes(SHARED_NO_ALBUM) && item.albums.length === 0;
      if (!none && !item.albums.some((album) => albums.includes(album.id))) return false;
    }
    return true;
  });
}

/** The first key already says it in the group title, so its badge would repeat it. */
export function suppressedBadges(state: SharedViewState): SharedBadgeKey[] {
  const primary = state.sort[0];
  return primary && primary !== 'date' ? [primary] : [];
}

const isKey = (value: unknown): value is SharedSortKey => typeof value === 'string' && (SHARED_SORT_KEYS as readonly string[]).includes(value);
const isBadgeKey = (value: unknown): value is SharedBadgeKey => typeof value === 'string' && (SHARED_BADGE_KEYS as readonly string[]).includes(value);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);

export function parseSharedView(raw: string | null): SharedViewState {
  const base = defaultSharedView();
  if (!raw) return base;
  try {
    const data = JSON.parse(raw) as Partial<Record<string, unknown>>;
    if (Array.isArray(data.sort)) base.sort = [...new Set(data.sort.filter(isKey))];
    if (data.dirs && typeof data.dirs === 'object') {
      for (const [key, dir] of Object.entries(data.dirs as Record<string, unknown>)) {
        if (isKey(key) && (dir === 'asc' || dir === 'desc')) base.dirs[key] = dir;
      }
    }
    if (Array.isArray(data.badges)) base.badges = [...new Set(data.badges.filter(isBadgeKey))];
    const filters = (data.filters ?? {}) as Partial<Record<string, unknown>>;
    base.filters = {
      types: strings(filters.types) as SpaceFeedType[],
      albums: strings(filters.albums),
      owners: strings(filters.owners),
      roles: strings(filters.roles).filter((role): role is IncomingShareItem['role'] => role in ROLE_RANK),
      dates: strings(filters.dates).filter((key): key is SharedDateBucket => (SHARED_DATE_BUCKETS as readonly string[]).includes(key)),
      status: strings(filters.status).filter((key): key is SharedStatusFilter => key === 'active' || key === 'closed'),
    };
  } catch {
    return defaultSharedView();
  }
  return base;
}

function readStored(): SharedViewState {
  try {
    return parseSharedView(typeof localStorage === 'undefined' ? null : localStorage.getItem(STORAGE_KEY));
  } catch {
    return defaultSharedView();
  }
}

let shared: SharedViewState | null = null;

/** Tests only. */
export function resetSharedViewState(): void {
  shared = null;
}

const toggled = <T>(list: T[], value: T): T[] => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

export function useSharedView() {
  if (!shared) {
    shared = reactive(readStored()) as SharedViewState;
    watch(shared, (value) => {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch { /* private mode: not kept */ }
    }, { deep: true, flush: 'sync' });
  }
  const state = shared;
  return {
    state,
    setSort: (keys: string[]) => { state.sort = [...new Set(keys.filter(isKey))]; },
    toggleDir: (key: string) => { if (isKey(key)) state.dirs[key] = dirOf(state, key) === 'asc' ? 'desc' : 'asc'; },
    toggleBadge: (key: string) => { if (isBadgeKey(key)) state.badges = toggled(state.badges, key); },
    toggleType: (type: SpaceFeedType) => { state.filters.types = toggled(state.filters.types, type); },
    toggleAlbum: (id: string) => { state.filters.albums = toggled(state.filters.albums, id); },
    toggleOwner: (id: string) => { state.filters.owners = toggled(state.filters.owners, id); },
    toggleRole: (role: IncomingShareItem['role']) => { state.filters.roles = toggled(state.filters.roles, role); },
    toggleDate: (bucket: SharedDateBucket) => { state.filters.dates = toggled(state.filters.dates ?? [], bucket); },
    toggleStatus: (value: SharedStatusFilter) => { state.filters.status = toggled(state.filters.status ?? [], value); },
    /** One album as the only filter (a chip on a card). */
    quickFilterAlbum: (id: string) => { state.filters.albums = state.filters.albums.length === 1 && state.filters.albums[0] === id ? [] : [id]; },
    /** One owner as the only filter (from AuthorContactPopover). */
    quickFilterOwner: (id: string) => { state.filters.owners = state.filters.owners.length === 1 && state.filters.owners[0] === id ? [] : [id]; },
    resetFilters: () => { state.filters = defaultSharedView().filters; },
    resetSort: () => { state.sort = defaultSharedView().sort; state.dirs = {}; },
  };
}
