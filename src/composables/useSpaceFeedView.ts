import { dateFormat } from '../dashboard/date-format';
import { reactive, watch } from 'vue';
import type { SpaceFeedItem, SpaceFeedType } from '../api/spaces';
import { getFileExtension } from '../api/drive';
import type { useI18n } from './useI18n';
import { isMarkdownFile, isPictureFile, isVideoFile } from '../dashboard/thumb-kinds';

/**
 * The feed of one Space: how its objects are sorted and grouped. The first sort key makes the
 * groups, the rest order the cards inside each group. Kept in `localStorage`.
 */
export type SpaceFeedSortKey = 'date' | 'type' | 'source' | 'author' | 'owner' | 'name' | 'size';
export type SpaceFeedDir = 'asc' | 'desc';

export const SPACE_FEED_SORT_KEYS: readonly SpaceFeedSortKey[] = ['date', 'type', 'source', 'author', 'owner', 'name', 'size'];
export const SPACE_FEED_TYPES: readonly SpaceFeedType[] = ['canva', 'document', 'book', 'image', 'video', 'audio', 'other'];
/** Group key of objects put into the Space one by one, not through an attached folder. */
export const SPACE_FEED_DIRECT = 'direct';

const STORAGE_KEY = 'qspace:spaceFeedView';
const DAY = 86_400_000;
const MB = 1024 * 1024;

export interface SpaceFeedViewState {
  sort: SpaceFeedSortKey[];
  dirs: Partial<Record<SpaceFeedSortKey, SpaceFeedDir>>;
}

export interface SpaceFeedLabels {
  week: string;
  noDate: string;
  direct: string;
  unknownPerson: string;
  noSize: string;
  sizes: { small: string; medium: string; large: string; huge: string };
  types: Record<SpaceFeedType, string>;
  /** «Папки» group folders (and Spaces) by type too; a feed itself holds none. */
  folders: string;
}

export interface SpaceFeedContext {
  labels: SpaceFeedLabels;
  locale: string;
  sourceName: (sourceId: string) => string | null;
  personName: (personId: string) => string | null;
  now?: number;
}

export interface SpaceFeedGroup {
  key: string;
  title: string;
  items: SpaceFeedItem[];
}

/** The group titles of a Space feed, also used by the groups of «Папки». */
export function spaceFeedLabels(t: ReturnType<typeof useI18n>['t']): SpaceFeedLabels {
  return {
    week: t('sharedDateWeek'),
    noDate: t('spaceFeedNoDate'),
    direct: t('spaceFeedDirect'),
    unknownPerson: t('spaceFeedUnknownPerson'),
    noSize: t('spaceFeedNoSize'),
    sizes: { small: t('spaceFeedSizeSmall'), medium: t('spaceFeedSizeMedium'), large: t('spaceFeedSizeLarge'), huge: t('spaceFeedSizeHuge') },
    folders: t('driveFolders'),
    types: {
      canva: t('spovTypeCanva'), document: t('spovTypeDocument'), book: t('spovTypeBook'), image: t('spovTypeImage'),
      video: t('spovTypeVideo'), audio: t('spovTypeAudio'), other: t('spovTypeOther'),
    },
  };
}

export function defaultSpaceFeedView(): SpaceFeedViewState {
  return { sort: ['date'], dirs: {} };
}

/** Dates and sizes read biggest first; names and fixed orders read from the top. */
export const defaultSpaceFeedDir = (key: SpaceFeedSortKey): SpaceFeedDir => (key === 'date' || key === 'size' ? 'desc' : 'asc');
const dirOf = (state: SpaceFeedViewState, key: SpaceFeedSortKey): SpaceFeedDir => state.dirs[key] ?? defaultSpaceFeedDir(key);

export function spaceFeedTypeOf(item: SpaceFeedItem): SpaceFeedType {
  if (['canvas', 'board', 'sheet', 'wishlist', 'interactive-template'].includes(item.kind)) return 'canva';
  if (item.kind === 'text-document' || item.kind === 'html-document') return 'document';
  const file = { name: item.name, mime: item.mime, kind: item.mediaType === 'video' ? 'video' : item.mediaType === 'image' ? 'photo' : undefined };
  if (isMarkdownFile(file)) return 'document';
  if (isPictureFile(file)) return 'image';
  if (isVideoFile(file)) return 'video';
  if (item.mime?.startsWith('audio/')) return 'audio';
  if (['pdf', 'epub', 'fb2', 'djvu'].includes(getFileExtension(item.name).toLocaleLowerCase())) return 'book';
  return 'other';
}

export const spaceFeedOwnerId = (item: SpaceFeedItem): string => item.owner?.id ?? item.addedBy.id;

const stamp = (item: SpaceFeedItem): number => {
  const parsed = item.updatedAt ? Date.parse(item.updatedAt) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
};

interface Bucket {
  key: string;
  title: string;
  /** Orders the groups before `title`. */
  rank: number;
  pinLast?: boolean;
}

export function bucketOf(item: SpaceFeedItem, key: SpaceFeedSortKey, ctx: SpaceFeedContext): Bucket {
  const { labels } = ctx;
  switch (key) {
    case 'date': {
      const time = stamp(item);
      if (!time) return { key: 'no-date', title: labels.noDate, rank: 0, pinLast: true };
      if ((ctx.now ?? Date.now()) - time <= 7 * DAY) return { key: 'week', title: labels.week, rank: Number.MAX_SAFE_INTEGER };
      const date = new Date(time);
      const month = dateFormat(ctx.locale === 'ru' ? 'ru-RU' : 'en-US', { month: 'long', year: 'numeric' }).format(date);
      return {
        key: `m:${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
        title: month.charAt(0).toLocaleUpperCase() + month.slice(1).replace(/\s*г\.$/, ''),
        rank: date.getFullYear() * 12 + date.getMonth(),
      };
    }
    case 'type': {
      if (item.kind === 'folder') return { key: 't:folder', title: labels.folders, rank: -1 };
      if (item.kind === 'space') return { key: 't:space', title: 'Space', rank: -2 };
      const type = spaceFeedTypeOf(item);
      return { key: `t:${type}`, title: labels.types[type], rank: SPACE_FEED_TYPES.indexOf(type) };
    }
    case 'source': {
      const name = item.sourceId ? ctx.sourceName(item.sourceId) : null;
      return name
        ? { key: `s:${item.sourceId}`, title: name, rank: 0 }
        : { key: SPACE_FEED_DIRECT, title: labels.direct, rank: 0, pinLast: true };
    }
    case 'author':
    case 'owner': {
      const id = key === 'author' ? item.addedBy.id : spaceFeedOwnerId(item);
      const own = key === 'author' ? item.addedBy.name : item.owner?.name;
      const name = own || ctx.personName(id);
      return { key: `p:${id}`, title: name || labels.unknownPerson, rank: 0, pinLast: !name };
    }
    case 'name': {
      const first = (item.name.trim()[0] ?? '#').toLocaleUpperCase();
      const letter = /\p{L}/u.test(first) ? first : '#';
      return { key: `n:${letter}`, title: letter, rank: 0 };
    }
    case 'size': {
      const size = item.size;
      if (size === null || size === undefined) return { key: 'z:none', title: labels.noSize, rank: 0, pinLast: true };
      if (size >= 1024 * MB) return { key: 'z:huge', title: labels.sizes.huge, rank: 4 };
      if (size >= 100 * MB) return { key: 'z:large', title: labels.sizes.large, rank: 3 };
      if (size >= MB) return { key: 'z:medium', title: labels.sizes.medium, rank: 2 };
      return { key: 'z:small', title: labels.sizes.small, rank: 1 };
    }
  }
}

function compareBy(a: SpaceFeedItem, b: SpaceFeedItem, key: SpaceFeedSortKey, state: SpaceFeedViewState, ctx: SpaceFeedContext): number {
  const dir = dirOf(state, key) === 'desc' ? -1 : 1;
  if (key === 'date') return (stamp(a) - stamp(b)) * dir;
  if (key === 'size') return ((a.size ?? -1) - (b.size ?? -1)) * dir;
  if (key === 'name') return a.name.localeCompare(b.name, ctx.locale, { numeric: true, sensitivity: 'base' }) * dir;
  const x = bucketOf(a, key, ctx);
  const y = bucketOf(b, key, ctx);
  return ((x.rank - y.rank) || x.title.localeCompare(y.title, ctx.locale)) * dir;
}

/** The order of two objects inside one folder: every key but the source, which the folder already is. */
export function compareSpaceFeed(a: SpaceFeedItem, b: SpaceFeedItem, state: SpaceFeedViewState, ctx: SpaceFeedContext): number {
  for (const key of state.sort) {
    if (key === 'source') continue;
    const diff = compareBy(a, b, key, state, ctx);
    if (diff !== 0) return diff;
  }
  return 0;
}

const newestFirst = (a: SpaceFeedItem, b: SpaceFeedItem) => (stamp(b) - stamp(a)) || a.name.localeCompare(b.name);

/** Order by every key in turn; used where there are no groups (an opened subfolder). */
export function sortSpaceFeed(items: readonly SpaceFeedItem[], state: SpaceFeedViewState, ctx: SpaceFeedContext): SpaceFeedItem[] {
  return [...items].sort((a, b) => {
    for (const key of state.sort) {
      const diff = compareBy(a, b, key, state, ctx);
      if (diff !== 0) return diff;
    }
    return newestFirst(a, b);
  });
}

/** Groups by the first sort key; the others order the objects inside each group. */
export function groupSpaceFeed(items: readonly SpaceFeedItem[], state: SpaceFeedViewState, ctx: SpaceFeedContext): SpaceFeedGroup[] {
  const primary = state.sort[0];
  const inner: SpaceFeedViewState = { sort: state.sort.slice(1), dirs: state.dirs };
  if (!primary) return items.length ? [{ key: 'all', title: '', items: sortSpaceFeed(items, inner, ctx) }] : [];

  const map = new Map<string, Bucket & { items: SpaceFeedItem[] }>();
  for (const item of items) {
    const bucket = bucketOf(item, primary, ctx);
    let group = map.get(bucket.key);
    if (!group) map.set(bucket.key, (group = { ...bucket, items: [] }));
    group.items.push(item);
  }
  const sign = dirOf(state, primary) === 'desc' ? -1 : 1;
  return [...map.values()]
    .sort((a, b) => {
      if (Boolean(a.pinLast) !== Boolean(b.pinLast)) return a.pinLast ? 1 : -1;
      return ((a.rank - b.rank) || a.title.localeCompare(b.title, ctx.locale)) * sign;
    })
    .map((group) => ({ key: group.key, title: group.title, items: sortSpaceFeed(group.items, inner, ctx) }));
}

const isKey = (value: unknown): value is SpaceFeedSortKey => typeof value === 'string' && (SPACE_FEED_SORT_KEYS as readonly string[]).includes(value);

export function parseSpaceFeedView(raw: string | null): SpaceFeedViewState {
  const base = defaultSpaceFeedView();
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
  } catch {
    return defaultSpaceFeedView();
  }
  return base;
}

let view: SpaceFeedViewState | null = null;

/** Tests only. */
export function resetSpaceFeedViewState(): void {
  view = null;
}

export function useSpaceFeedView() {
  if (!view) {
    let stored: string | null = null;
    try { stored = localStorage.getItem(STORAGE_KEY); } catch { /* storage closed */ }
    view = reactive(parseSpaceFeedView(stored)) as SpaceFeedViewState;
    watch(view, (value) => {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch { /* private mode: not kept */ }
    }, { deep: true, flush: 'sync' });
  }
  const state = view;
  return {
    state,
    dirOf: (key: SpaceFeedSortKey) => dirOf(state, key),
    setSort: (keys: string[]) => { state.sort = [...new Set(keys.filter(isKey))]; },
    toggleDir: (key: string) => { if (isKey(key)) state.dirs[key] = dirOf(state, key) === 'asc' ? 'desc' : 'asc'; },
    resetSort: () => { state.sort = defaultSpaceFeedView().sort; state.dirs = {}; },
  };
}
