import { reactive, ref, watch } from 'vue';
import { spacesApi, type SpaceFeed, type SpaceFeedItem, type SpaceOverviewItem, type SpaceOverviewRecipient, type SpaceOverviewSpace, type SpaceSummary } from '../api/spaces';
import type { ShareTargetType } from '../api/shares';
import type { FeedTreeNode } from '../dashboard/feed-tree';
import { formatDisplayName } from '../notifications/handleDisplay';
import { treeNodePath } from './feedItemActions';
import { useSpaces } from './useSpaces';

/**
 * The view of the `Spaces` overview tab (`/dashboard?tab=spaces`, absorbs the old «Мои ссылки»):
 * how the user's own Spaces and everything they share outward are grouped, sorted, filtered
 * and which badges sit on the cards. The first sort key drives the groups, the rest order the
 * cards inside each group. Sort/badges are kept in `localStorage`; filters are not.
 */
export type SpacesSortKey = 'space' | 'access' | 'recipient' | 'type' | 'date';
export type SpacesBadgeKey = SpacesSortKey | 'size';
export type SpacesDir = 'asc' | 'desc';
/** `shared` = anything shared at all; `foreign` = other people's; the rest narrow how. */
export type SpacesAccessFilter = 'shared' | 'link' | 'accounts' | 'private' | 'foreign';
export type SpacesAccessKind = 'both' | 'link' | 'accounts' | 'private' | 'foreign';
export type SpacesRole = 'editor' | 'contributor' | 'viewer';
export type SpacesDateBucket = 'week' | 'month' | 'earlier';
export const SPACES_ROLES: readonly SpacesRole[] = ['editor', 'contributor', 'viewer'];
export const SPACES_DATE_BUCKETS: readonly SpacesDateBucket[] = ['week', 'month', 'earlier'];
export type SpacesItemType = 'canva' | 'document' | 'book' | 'image' | 'video' | 'audio' | 'folder' | 'other';

export const SPACES_NO_SPACE = '__none__';
const ONLY_LINK_GROUP = '__only-link__';
const ACCOUNTS_GROUP = '__accounts__';
const PRIVATE_GROUP = '__private__';
const FOREIGN_GROUP = '__foreign__';

export const SPACES_SORT_KEYS: readonly SpacesSortKey[] = ['space', 'access', 'recipient', 'type', 'date'];
export const SPACES_BADGE_KEYS: readonly SpacesBadgeKey[] = ['access', 'space', 'recipient', 'type', 'date', 'size'];
export const SPACES_ACCESS_FILTERS: readonly SpacesAccessFilter[] = ['shared', 'link', 'accounts', 'private', 'foreign'];
export const SPACES_ITEM_TYPES: readonly SpacesItemType[] = ['canva', 'document', 'book', 'image', 'video', 'audio', 'folder', 'other'];
const ACCESS_ORDER: readonly SpacesAccessKind[] = ['both', 'link', 'accounts', 'private', 'foreign'];

export interface SpacesViewState {
  sort: SpacesSortKey[];
  dirs: Partial<Record<SpacesSortKey, SpacesDir>>;
  badges: SpacesBadgeKey[];
}

export interface SpacesFilters {
  access: SpacesAccessFilter[];
  /** Space ids; `__none__` = «Вне Space». */
  spaces: string[];
  /** Recipient ids. */
  recipients: string[];
  types: SpacesItemType[];
  roles: SpacesRole[];
  dates: SpacesDateBucket[];
}

export interface SpacesLabels {
  noSpace: string;
  onlyLink: string;
  accounts: string;
  private: string;
  foreign: string;
  access: Record<SpacesAccessKind, string>;
  types: Record<SpacesItemType, string>;
  dates: { week: string; month: string; earlier: string };
}

export const DEFAULT_SPACES_LABELS: SpacesLabels = {
  noSpace: 'Вне Space',
  onlyLink: 'Только по ссылке',
  accounts: 'По аккаунтам',
  private: 'Личный',
  foreign: 'Чужие',
  access: { both: 'По ссылке и аккаунтам', link: 'По ссылке', accounts: 'По аккаунтам', private: 'Личный', foreign: 'Чужие' },
  types: {
    canva: 'Холсты', document: 'Документы', book: 'Книги', image: 'Картинки', video: 'Видео', audio: 'Аудио', folder: 'Папки', other: 'Другое',
  },
  dates: { week: 'На этой неделе', month: 'В этом месяце', earlier: 'Раньше' },
};

export interface SpacesGroup {
  key: string;
  title: string;
  items: SpaceOverviewItem[];
  pinLast: boolean;
  /** Set for a group that is a Space, the user's own or one they are a member of. */
  space: SpacesSpace | null;
}

const STORAGE_KEY = 'qspace:spacesOverviewView';
const DAY = 86_400_000;
const collator = (a: string, b: string) => a.localeCompare(b, 'ru', { numeric: true, sensitivity: 'base' });

export function defaultSpacesView(): SpacesViewState {
  return { sort: ['space'], dirs: {}, badges: ['access', 'recipient'] };
}

export function defaultSpacesFilters(): SpacesFilters {
  return { access: [], spaces: [], recipients: [], types: [], roles: [], dates: [] };
}

/** Dates read best newest first; names and fixed orders read from the top. */
export function defaultDir(key: SpacesSortKey): SpacesDir {
  return key === 'date' ? 'desc' : 'asc';
}
const dirOf = (state: SpacesViewState, key: SpacesSortKey): SpacesDir => state.dirs[key] ?? defaultDir(key);
const sign = (state: SpacesViewState, key: SpacesSortKey) => (dirOf(state, key) === 'desc' ? -1 : 1);

// ---- item facts -----------------------------------------------------------------------------

/** Someone else's object, seen through a Space the user is a member of; `from` names the Space's owner. */
export type SpacesItem = SpaceOverviewItem & { from?: string };
export const isForeignItem = (item: SpaceOverviewItem): boolean => (item as SpacesItem).from !== undefined;

export const hasLink = (item: SpaceOverviewItem): boolean => Boolean(item.hasPublicLink);
export const hasAccounts = (item: SpaceOverviewItem): boolean => Boolean(item.hasAccountShares) || (item.recipients?.length ?? 0) > 0;
export const isSharedItem = (item: SpaceOverviewItem): boolean => Boolean(item.isShared) || hasLink(item) || hasAccounts(item);

export function accessOf(item: SpaceOverviewItem): SpacesAccessKind {
  if (isForeignItem(item)) return 'foreign';
  const link = hasLink(item);
  const accounts = hasAccounts(item);
  if (link && accounts) return 'both';
  if (link) return 'link';
  if (accounts) return 'accounts';
  return 'private';
}

/** The kind the filters know an item by. */
export function overviewTypeOf(item: SpaceOverviewItem): SpacesItemType {
  // A Space's feed also names templates by what they are.
  switch (item.kind as string) {
    case 'canvas':
    case 'html-document':
    case 'interactive-template':
    case 'board':
    case 'sheet':
    case 'wishlist':
      return 'canva';
    case 'text-document':
      return 'document';
    case 'folder':
      return 'folder';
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

/** Which kind of share target an overview item is for `UnifiedSharePanel`; `null` = cannot be shared from here. */
export function shareTargetTypeOf(item: Pick<SpaceOverviewItem, 'targetType' | 'kind'>): ShareTargetType | null {
  switch (item.targetType) {
    case 'file': return 'file';
    case 'folder': return 'folder';
    case 'space': return 'space';
    case 'yandex': return 'yandex_ref';
    case 'resource':
      switch (item.kind) {
        case 'canvas':
        case 'text-document':
        case 'html-document':
        case 'interactive-template':
          return item.kind;
        case 'wishlist':
          return 'interactive-template';
        default:
          return null;
      }
    default:
      return null;
  }
}

/** What the `share` event hands DashboardView to open `UnifiedSharePanel` with. */
export interface SpacesSharePayload {
  targetType: ShareTargetType;
  targetId: string;
  title: string;
  /** Yandex Disk refs are addressed by path. */
  path?: string;
  isDir?: boolean;
}

export function sharePayloadOfItem(item: SpaceOverviewItem): SpacesSharePayload | null {
  const targetType = shareTargetTypeOf(item);
  if (!targetType) return null;
  const payload: SpacesSharePayload = { targetType, targetId: item.targetId, title: item.title };
  if (targetType === 'yandex_ref' && item.targetId.startsWith('/')) payload.path = item.targetId;
  if (targetType === 'folder' || (targetType === 'yandex_ref' && item.kind === 'folder')) payload.isDir = true;
  return payload;
}

export function sharePayloadOfSpace(space: Pick<SpaceOverviewSpace, 'id' | 'name'>): SpacesSharePayload {
  return { targetType: 'space', targetId: space.id, title: space.name };
}

export const recipientKey = (recipient: SpaceOverviewRecipient): string =>
  recipient.id ?? recipient.handle ?? recipient.telegramUsername ?? recipient.name ?? '';
export const recipientName = (recipient: SpaceOverviewRecipient): string =>
  formatDisplayName(recipient, '') || recipientKey(recipient);

const stamp = (item: SpaceOverviewItem): number => {
  const parsed = Date.parse(item.updatedAt ?? item.addedAt);
  return Number.isFinite(parsed) ? parsed : 0;
};
const firstSpaceName = (item: SpaceOverviewItem) => item.spaces?.[0]?.name ?? '';
const firstRecipientName = (item: SpaceOverviewItem) => (item.recipients?.[0] ? recipientName(item.recipients[0]) : '');

function compareBy(a: SpaceOverviewItem, b: SpaceOverviewItem, key: SpacesSortKey, state: SpacesViewState): number {
  const dir = sign(state, key);
  switch (key) {
    case 'space': return collator(firstSpaceName(a), firstSpaceName(b)) * dir;
    case 'access': return (ACCESS_ORDER.indexOf(accessOf(a)) - ACCESS_ORDER.indexOf(accessOf(b))) * dir;
    case 'recipient': return collator(firstRecipientName(a), firstRecipientName(b)) * dir;
    case 'type': return (SPACES_ITEM_TYPES.indexOf(overviewTypeOf(a)) - SPACES_ITEM_TYPES.indexOf(overviewTypeOf(b))) * dir;
    case 'date': return (stamp(a) - stamp(b)) * dir;
  }
}

function sortInside(list: SpaceOverviewItem[], state: SpacesViewState): SpaceOverviewItem[] {
  const secondary = state.sort.slice(1);
  return [...list].sort((a, b) => {
    for (const key of secondary) {
      const diff = compareBy(a, b, key, state);
      if (diff !== 0) return diff;
    }
    return (stamp(b) - stamp(a)) || collator(a.title, b.title);
  });
}

export function dateBucket(item: SpaceOverviewItem, now: number = Date.now()): { key: SpacesDateBucket; rank: number } {
  const age = now - stamp(item);
  if (age <= 7 * DAY) return { key: 'week', rank: 3 };
  if (age <= 31 * DAY) return { key: 'month', rank: 2 };
  return { key: 'earlier', rank: 1 };
}

export interface GroupOptions {
  /** Show the Spaces that hold nothing (only meaningful for the `space` grouping). */
  includeEmptySpaces?: boolean;
  /** When non-empty, empty Spaces outside this list stay hidden. */
  spaceFilter?: readonly string[];
  now?: number;
}

/**
 * Groups the overview by the first sort key. `space` fans one item out into every Space it is in
 * (empty Spaces included, «Вне Space» last); `recipient` fans out per person («Только по ссылке»
 * and «Личный» last); the others bucket by fixed order.
 */
export function groupOverview(
  items: readonly SpaceOverviewItem[],
  spaces: readonly SpacesSpace[],
  state: SpacesViewState,
  labels: SpacesLabels = DEFAULT_SPACES_LABELS,
  options: GroupOptions = {},
): SpacesGroup[] {
  const primary = state.sort[0];
  if (!primary) return [{ key: 'all', title: '', items: sortInside([...items], state), pinLast: false, space: null }];

  const now = options.now ?? Date.now();
  const known = new Map(spaces.map((space) => [space.id, space]));
  const map = new Map<string, SpacesGroup & { rank: number }>();
  const push = (key: string, title: string, item: SpaceOverviewItem | null, extra: { pinLast?: boolean; rank?: number; space?: SpacesSpace | null } = {}) => {
    let group = map.get(key);
    if (!group) map.set(key, (group = { key, title, items: [], pinLast: extra.pinLast ?? false, space: extra.space ?? null, rank: extra.rank ?? 0 }));
    if (item) group.items.push(item);
  };

  for (const item of items) {
    if (primary === 'space') {
      if (!item.spaces?.length) push(SPACES_NO_SPACE, labels.noSpace, item, { pinLast: true });
      else for (const ref of item.spaces) push(ref.id, known.get(ref.id)?.name ?? ref.name, item, { space: known.get(ref.id) ?? null });
    } else if (primary === 'access') {
      const kind = accessOf(item);
      push(kind, labels.access[kind], item, { rank: ACCESS_ORDER.indexOf(kind) });
    } else if (primary === 'recipient') {
      if (isForeignItem(item)) push(FOREIGN_GROUP, labels.foreign, item, { pinLast: true, rank: 4 });
      else if (item.recipients?.length) {
        for (const recipient of item.recipients) {
          const rKey = recipientKey(recipient);
          if (rKey) push(rKey, recipientName(recipient), item);
        }
      } else if (hasLink(item)) push(ONLY_LINK_GROUP, labels.onlyLink, item, { pinLast: true, rank: 1 });
      else if (hasAccounts(item)) push(ACCOUNTS_GROUP, labels.accounts, item, { pinLast: true, rank: 2 });
      else push(PRIVATE_GROUP, labels.private, item, { pinLast: true, rank: 3 });
    } else if (primary === 'type') {
      const type = overviewTypeOf(item);
      push(type, labels.types[type], item, { rank: SPACES_ITEM_TYPES.indexOf(type) });
    } else {
      const bucket = dateBucket(item, now);
      push(bucket.key, labels.dates[bucket.key], item, { rank: bucket.rank });
    }
  }

  if (primary === 'space' && options.includeEmptySpaces) {
    const only = options.spaceFilter?.length ? new Set(options.spaceFilter) : null;
    for (const space of known.values()) {
      if (!map.has(space.id) && (!only || only.has(space.id))) push(space.id, space.name, null, { space });
    }
  }

  const sg = sign(state, primary);
  const rankedByOrder = primary === 'access' || primary === 'type' || primary === 'date';
  return [...map.values()]
    .sort((a, b) => {
      if (a.pinLast !== b.pinLast) return a.pinLast ? 1 : -1;
      if (a.pinLast) return a.rank - b.rank;
      if (rankedByOrder) return (a.rank - b.rank) * sg || collator(a.title, b.title);
      return collator(a.title, b.title) * sg;
    })
    .map(({ rank: _rank, ...group }) => ({ ...group, items: sortInside(group.items, state) }));
}

/**
 * The order of objects inside one folder of the «Папки» view, by the same keys as the feed.
 * The Space grouping means nothing there and changes nothing.
 */
export function compareOverviewNodes(a: FeedTreeNode, b: FeedTreeNode, state: SpacesViewState): number {
  const x = (a.raw as { overview?: SpaceOverviewItem } | null)?.overview;
  const y = (b.raw as { overview?: SpaceOverviewItem } | null)?.overview;
  const typeRank = (node: FeedTreeNode) => SPACES_ITEM_TYPES.indexOf(overviewTypeOf({ kind: node.kind, mime: node.mime } as SpaceOverviewItem));
  for (const key of state.sort) {
    let diff = 0;
    if (key === 'date') diff = ((Date.parse(a.updatedAt ?? '') || 0) - (Date.parse(b.updatedAt ?? '') || 0)) * sign(state, key);
    else if (key === 'type') diff = (typeRank(a) - typeRank(b)) * sign(state, key);
    else if (key !== 'space' && x && y) diff = compareBy(x, y, key, state);
    if (diff !== 0) return diff;
  }
  return 0;
}

const norm = (value: string | null | undefined) => (value ?? '').toLowerCase();

/** Narrow by access, Space («Вне Space» included), recipient and kind; `query` matches title, Space or recipient names. */
export function filterOverview(items: readonly SpaceOverviewItem[], filters: SpacesFilters, query = '', now: number = Date.now()): SpaceOverviewItem[] {
  const q = query.trim().toLowerCase();
  return items.filter((item) => {
    if (q) {
      const hit = norm(item.title).includes(q)
        || (item.spaces ?? []).some((space) => norm(space.name).includes(q))
        || (item.recipients ?? []).some((r) => recipientName(r).toLowerCase().includes(q) || norm(r.handle).includes(q));
      if (!hit) return false;
    }
    if (filters.access.length) {
      const matches = filters.access.some((mode) => {
        if (mode === 'shared') return isSharedItem(item);
        if (mode === 'link') return hasLink(item);
        if (mode === 'accounts') return hasAccounts(item);
        if (mode === 'foreign') return isForeignItem(item);
        return !isSharedItem(item) && !isForeignItem(item);
      });
      if (!matches) return false;
    }
    if (filters.types.length && !filters.types.includes(overviewTypeOf(item))) return false;
    if (filters.roles.length && !filters.roles.includes(item.topRole as SpacesRole)) return false;
    if (filters.dates.length && !filters.dates.includes(dateBucket(item, now).key)) return false;
    if (filters.recipients.length && !(item.recipients ?? []).some((r) => filters.recipients.includes(recipientKey(r)))) return false;
    if (filters.spaces.length) {
      const none = filters.spaces.includes(SPACES_NO_SPACE) && !(item.spaces?.length);
      if (!none && !(item.spaces ?? []).some((space) => filters.spaces.includes(space.id))) return false;
    }
    return true;
  });
}

/** The first key already says it in the group title, so its badge would repeat it. */
export function suppressedBadges(state: SpacesViewState): SpacesBadgeKey[] {
  const primary = state.sort[0];
  return primary && primary !== 'date' ? [primary] : [];
}

export function isFilterActive(filters: SpacesFilters): boolean {
  return Boolean(filters.access.length || filters.spaces.length || filters.recipients.length || filters.types.length || filters.roles.length || filters.dates.length);
}

/** `?access=link` (the old `/my-links` redirect) and its siblings; anything else is ignored. */
export function parseAccessQuery(raw: unknown): SpacesAccessFilter | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' && (SPACES_ACCESS_FILTERS as readonly string[]).includes(value) ? (value as SpacesAccessFilter) : null;
}

// ---- persisted view -------------------------------------------------------------------------

const isKey = (value: unknown): value is SpacesSortKey => typeof value === 'string' && (SPACES_SORT_KEYS as readonly string[]).includes(value);
const isBadgeKey = (value: unknown): value is SpacesBadgeKey => typeof value === 'string' && (SPACES_BADGE_KEYS as readonly string[]).includes(value);

export function parseSpacesView(raw: string | null): SpacesViewState {
  const base = defaultSpacesView();
  if (!raw) return base;
  try {
    const data = JSON.parse(raw) as Partial<Record<string, unknown>> | null;
    if (!data || typeof data !== 'object') return base;
    if (Array.isArray(data.sort)) base.sort = [...new Set(data.sort.filter(isKey))];
    if (data.dirs && typeof data.dirs === 'object') {
      for (const [key, dir] of Object.entries(data.dirs as Record<string, unknown>)) {
        if (isKey(key) && (dir === 'asc' || dir === 'desc')) base.dirs[key] = dir;
      }
    }
    if (Array.isArray(data.badges)) base.badges = [...new Set(data.badges.filter(isBadgeKey))];
  } catch {
    return defaultSpacesView();
  }
  return base;
}

function readStored(): SpacesViewState {
  try {
    return parseSpacesView(typeof localStorage === 'undefined' ? null : localStorage.getItem(STORAGE_KEY));
  } catch {
    return defaultSpacesView();
  }
}

let view: SpacesViewState | null = null;
let filterState: SpacesFilters | null = null;
let appliedQueryAccess: SpacesAccessFilter | null = null;

/** Tests only. */
export function resetSpacesOverviewState(): void {
  view = null;
  filterState = null;
  appliedQueryAccess = null;
}

const toggled = <T>(list: T[], value: T): T[] => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

export function useSpacesOverview() {
  if (!view) {
    view = reactive(readStored()) as SpacesViewState;
    watch(view, (value) => {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch { /* private mode: not kept */ }
    }, { deep: true, flush: 'sync' });
  }
  if (!filterState) filterState = reactive(defaultSpacesFilters()) as SpacesFilters;
  const state = view;
  const filters = filterState;
  return {
    state,
    filters,
    setSort: (keys: string[]) => { state.sort = [...new Set(keys.filter(isKey))]; },
    toggleDir: (key: string) => { if (isKey(key)) state.dirs[key] = dirOf(state, key) === 'asc' ? 'desc' : 'asc'; },
    toggleBadge: (key: string) => { if (isBadgeKey(key)) state.badges = toggled(state.badges, key); },
    resetSort: () => { state.sort = defaultSpacesView().sort; state.dirs = {}; },
    toggleAccess: (mode: SpacesAccessFilter) => {
      appliedQueryAccess = null;
      filters.access = toggled(filters.access, mode);
    },
    toggleSpace: (id: string) => { filters.spaces = toggled(filters.spaces, id); },
    toggleRecipient: (id: string) => { filters.recipients = toggled(filters.recipients, id); },
    toggleType: (type: SpacesItemType) => { filters.types = toggled(filters.types, type); },
    toggleRole: (role: SpacesRole) => { filters.roles = toggled(filters.roles, role); },
    toggleDate: (bucket: SpacesDateBucket) => { filters.dates = toggled(filters.dates, bucket); },
    /** One Space as the only filter (a chip on a card). */
    quickFilterSpace: (id: string) => { filters.spaces = filters.spaces.length === 1 && filters.spaces[0] === id ? [] : [id]; },
    /** One recipient as the only filter (from AuthorContactPopover). */
    quickFilterRecipient: (id: string) => { filters.recipients = filters.recipients.length === 1 && filters.recipients[0] === id ? [] : [id]; },
    /** The `?access=` preset: applies when present, and clears itself once the query param is gone. */
    applyAccessPreset: (raw: unknown) => {
      const mode = parseAccessQuery(raw);
      if (mode) {
        filters.access = [mode];
        appliedQueryAccess = mode;
      } else if (appliedQueryAccess) {
        filters.access = filters.access.filter((m) => m !== appliedQueryAccess);
        appliedQueryAccess = null;
      }
    },
    resetFilters: () => {
      appliedQueryAccess = null;
      filters.access = [];
      filters.spaces = [];
      filters.recipients = [];
      filters.types = [];
      filters.roles = [];
      filters.dates = [];
    },
  };
}

// ---- other people's Spaces ------------------------------------------------------------------

/**
 * `GET /api/spaces/overview` carries only the user's own Spaces, so the ones they are a member of
 * come from the app's list of Spaces, and each one's owner and first page of objects are asked here.
 */
export const FOREIGN_PAGE = 200;
const FOREIGN_REQUESTS = 4;

type ForeignOwner = { id: string; name: string | null; email?: string };

export type ForeignStatus = 'loading' | 'ready' | 'failed';
export interface ForeignSpace {
  summary: SpaceSummary;
  status: ForeignStatus;
  owner: ForeignOwner | null;
  items: SpaceFeedItem[];
  /** The Space holds more than the first page. */
  partial: boolean;
}

export type SpacesSpace = SpaceOverviewSpace & {
  from?: string;
  status?: ForeignStatus;
  /** Set when only the first page is loaded: how many the Space holds. */
  total?: number;
};

/** Kept while the app runs: coming back to the tab asks again only for a Space that changed. */
const foreignCache = new Map<string, { stamp: string; owner: ForeignOwner; feed: SpaceFeed }>();
const stampOfSpace = (s: SpaceSummary) => `${s.updatedAt}:${s.itemCount}:${s.totalCount}:${s.role}`;

export function useForeignSpaces() {
  const foreign = ref<ForeignSpace[]>([]);
  const { spaces: known, load: loadList } = useSpaces();
  let seq = 0;

  async function fill(entry: ForeignSpace): Promise<void> {
    const { id } = entry.summary;
    const stamp = stampOfSpace(entry.summary);
    let hit = foreignCache.get(id);
    if (!hit || hit.stamp !== stamp) {
      // The list names the owner; a nameless one is shown by email, which only the details give.
      const listed = entry.summary.owner;
      const owner = listed && formatDisplayName(listed, '') ? listed : (await spacesApi.get(id)).owner;
      const feed = await spacesApi.feed(id, { limit: FOREIGN_PAGE });
      hit = { stamp, owner, feed };
      foreignCache.set(id, hit);
    }
    Object.assign(entry, {
      status: 'ready', owner: hit.owner, items: hit.feed.items, partial: hit.feed.nextOffset !== null && hit.feed.nextOffset !== undefined,
    });
  }

  /** At most `FOREIGN_REQUESTS` requests at once; a Space that fails stays, marked, and the rest go on. */
  async function run(entries: ForeignSpace[]): Promise<void> {
    const queue = [...entries];
    await Promise.all(Array.from({ length: Math.min(FOREIGN_REQUESTS, queue.length) }, async () => {
      for (let entry = queue.shift(); entry; entry = queue.shift()) {
        try {
          await fill(entry);
        } catch {
          entry.status = 'failed';
        }
      }
    }));
  }

  async function load(): Promise<void> {
    const mine = (seq += 1);
    await loadList(true);
    if (mine !== seq) return;
    foreign.value = known.value.filter((space) => space.role !== 'owner' && space.kind !== 'share_bundle').map((summary) => {
      const before = foreign.value.find((entry) => entry.summary.id === summary.id);
      return before && before.status === 'ready' && stampOfSpace(before.summary) === stampOfSpace(summary)
        ? before
        : { summary, status: 'loading', owner: null, items: [], partial: false };
    });
    // The entries inside the ref are reactive; the plain objects above are not.
    await run(foreign.value.filter((entry) => entry.status === 'loading'));
  }

  async function retry(spaceId: string): Promise<void> {
    const entry = foreign.value.find((item) => item.summary.id === spaceId);
    if (!entry || entry.status !== 'failed') return;
    entry.status = 'loading';
    await run([entry]);
  }

  return { foreign, load, retry };
}

/** Tests only. */
export function resetForeignSpaces(): void {
  foreignCache.clear();
}

function ownerName(owner: ForeignOwner | null): string {
  return owner ? formatDisplayName(owner, '') || owner.email || '' : '';
}

function foreignItem(entry: ForeignSpace, it: SpaceFeedItem, from: string): SpacesItem | null {
  const targetType = it.origin === 'yandex' ? 'yandex' : it.kind === 'file' ? 'file' : 'resource';
  const targetId = it.origin === 'yandex' ? it.path : it.id;
  if (!targetId) return null;
  const spaceId = entry.summary.id;
  const updatedAt = it.updatedAt ?? entry.summary.updatedAt;
  return {
    key: `foreign:${targetType}:${targetId}`,
    targetType,
    targetId,
    kind: it.kind,
    templateType: null,
    mime: it.mime,
    sizeBytes: it.size,
    title: it.name,
    previewUrl: it.previewUrl,
    // A document has its own address; someone else's files are only sure to open inside the Space.
    openUrl: (it.origin === 'qspace' && it.kind !== 'file' ? treeNodePath({ raw: { item: it } } as FeedTreeNode<{ item: SpaceFeedItem }>) : null) ?? `/spaces/${spaceId}`,
    publicUrl: null,
    updatedAt,
    addedAt: updatedAt,
    spaces: [{ id: spaceId, name: entry.summary.name }],
    isShared: false,
    hasPublicLink: false,
    hasAccountShares: false,
    grantCount: 0,
    topRole: 'private',
    recipients: [],
    from,
  } as unknown as SpacesItem;
}

/**
 * Own and member Spaces in one set. An object the user already has in the overview only gains the
 * other Space; `withItems: false` adds the Spaces alone (their objects are still on the way).
 */
export function mergeForeign(
  spaces: readonly SpaceOverviewSpace[],
  items: readonly SpaceOverviewItem[],
  foreign: readonly ForeignSpace[],
  withItems = true,
): { spaces: SpacesSpace[]; items: SpacesItem[] } {
  const ownIds = new Set(spaces.map((space) => space.id));
  const extra = foreign.filter((entry) => !ownIds.has(entry.summary.id));
  const allSpaces: SpacesSpace[] = [...spaces, ...extra.map((entry): SpacesSpace => ({
    ...(entry.summary as unknown as SpaceOverviewSpace),
    isOwner: false,
    hasPublicLink: false,
    publicUrl: null,
    hasAccountShares: false,
    recipients: [],
    from: ownerName(entry.owner),
    status: entry.status,
    total: entry.partial ? Math.max(entry.summary.totalCount ?? entry.summary.itemCount ?? 0, entry.items.length + 1) : undefined,
  } as SpacesSpace))];
  if (!withItems || !extra.length) return { spaces: allSpaces, items: items as SpacesItem[] };

  const all: SpacesItem[] = [...items];
  const at = new Map(all.map((item, index) => [`${item.targetType}:${item.targetId}`, index]));
  for (const entry of extra) {
    const from = ownerName(entry.owner);
    for (const raw of entry.items) {
      const next = foreignItem(entry, raw, from);
      if (!next) continue;
      const id = `${next.targetType}:${next.targetId}`;
      const index = at.get(id);
      if (index === undefined) {
        at.set(id, all.length);
        all.push(next);
      } else if (!all[index]!.spaces?.some((ref) => ref.id === entry.summary.id)) {
        all[index] = { ...all[index]!, spaces: [...(all[index]!.spaces ?? []), ...next.spaces] };
      }
    }
  }
  return { spaces: allSpaces, items: all };
}
