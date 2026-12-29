// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { spacesApi, type SpaceOverviewItem, type SpaceOverviewSpace } from '../api/spaces';
import { resetSpaces } from './useSpaces';
import {
  compareOverviewNodes,
  DEFAULT_SPACES_LABELS,
  isForeignItem,
  mergeForeign,
  resetForeignSpaces,
  useForeignSpaces,
  accessOf,
  defaultSpacesFilters,
  defaultSpacesView,
  filterOverview,
  groupOverview,
  overviewTypeOf,
  parseAccessQuery,
  parseSpacesView,
  sharePayloadOfItem,
  shareTargetTypeOf,
  SPACES_NO_SPACE,
  suppressedBadges,
  type SpacesFilters,
  type SpacesViewState,
} from './useSpacesOverview';

const NOW = Date.parse('2026-12-22T12:00:00Z');

function space(over: Partial<SpaceOverviewSpace> & { id: string; name: string }): SpaceOverviewSpace {
  return {
    isOwner: true,
    role: 'owner',
    itemCount: 0,
    memberCount: 0,
    isShared: false,
    hasPublicLink: false,
    publicUrl: null,
    hasAccountShares: false,
    recipients: [],
    updatedAt: '2026-12-20T10:00:00Z',
    ...over,
  } as SpaceOverviewSpace;
}

function item(over: Partial<SpaceOverviewItem> & { key: string }): SpaceOverviewItem {
  return {
    targetType: 'resource',
    targetId: over.key,
    kind: 'canvas',
    templateType: null,
    mime: null,
    sizeBytes: null,
    title: `Item ${over.key}`,
    previewUrl: null,
    openUrl: `/canvas/${over.key}`,
    updatedAt: '2026-12-20T10:00:00Z',
    addedAt: '2026-12-20T10:00:00Z',
    spaces: [],
    isShared: false,
    hasPublicLink: false,
    publicUrl: null,
    hasAccountShares: false,
    grantCount: 0,
    topRole: 'private',
    recipients: [],
    ...over,
  } as SpaceOverviewItem;
}

const view = (patch: Partial<SpacesViewState>): SpacesViewState => ({ ...defaultSpacesView(), ...patch });
const filt = (patch: Partial<SpacesFilters>): SpacesFilters => ({ ...defaultSpacesFilters(), ...patch });

describe('groupOverview', () => {
  const spaces = [
    space({ id: 'z', name: 'Зима', itemCount: 2 }),
    space({ id: 'b', name: 'Берег', itemCount: 1 }),
    space({ id: 'e', name: 'Пустой', itemCount: 0 }),
  ];
  const items = [
    item({ key: 'a', spaces: [{ id: 'z', name: 'Зима' }, { id: 'b', name: 'Берег' }] }),
    item({ key: 'n' }),
    item({ key: 'c', spaces: [{ id: 'z', name: 'Зима' }] }),
  ];

  it('fans items into each Space, includes empty owned Spaces and pins «Вне Space» last', () => {
    const groups = groupOverview(items, spaces, view({ sort: ['space'] }), undefined, { includeEmptySpaces: true, now: NOW });
    expect(groups.map((g) => g.title)).toEqual(['Берег', 'Зима', 'Пустой', 'Вне Space']);
    expect(groups[1]!.items.map((i) => i.key).sort()).toEqual(['a', 'c']);
    expect(groups[2]!.items).toEqual([]);
    expect(groups[3]!.items.map((i) => i.key)).toEqual(['n']);
  });

  it('keeps «Вне Space» last when Space sort direction flips', () => {
    const groups = groupOverview(items, spaces, view({ sort: ['space'], dirs: { space: 'desc' } }), undefined, { includeEmptySpaces: true, now: NOW });
    expect(groups.map((g) => g.title)).toEqual(['Пустой', 'Зима', 'Берег', 'Вне Space']);
  });

  it('groups by access in fixed order', () => {
    const list = [
      item({ key: 'priv' }),
      item({ key: 'acc', hasAccountShares: true, recipients: [{ id: 'u1', name: 'Анна', email: null, handle: 'anna', telegramUsername: null, role: 'viewer' }] }),
      item({ key: 'lnk', hasPublicLink: true, publicUrl: '/s/lnk' }),
      item({
        key: 'both',
        hasPublicLink: true,
        publicUrl: '/s/both',
        hasAccountShares: true,
        recipients: [{ id: 'u1', name: 'Анна', email: null, handle: 'anna', telegramUsername: null, role: 'editor' }],
      }),
    ];
    expect(accessOf(list[0]!)).toBe('private');
    expect(groupOverview(list, [], view({ sort: ['access'] })).map((g) => g.title)).toEqual([
      'По ссылке и аккаунтам', 'По ссылке', 'По аккаунтам', 'Личный',
    ]);
    expect(groupOverview(list, [], view({ sort: ['access'], dirs: { access: 'desc' } })).map((g) => g.title)).toEqual([
      'Личный', 'По аккаунтам', 'По ссылке', 'По ссылке и аккаунтам',
    ]);
  });

  it('fans out by recipient and pins link-only and private last', () => {
    const list = [
      item({
        key: 'a',
        recipients: [
          { id: 'u2', name: null, email: null, handle: 'boris', telegramUsername: null, role: 'viewer' },
          { id: 'u1', name: 'Анна', email: null, handle: null, telegramUsername: null, role: 'editor' },
        ],
      }),
      item({ key: 'l', hasPublicLink: true, publicUrl: '/s/l' }),
      item({ key: 'p' }),
    ];
    const groups = groupOverview(list, [], view({ sort: ['recipient'] }));
    expect(groups.map((g) => g.title)).toEqual(['@boris', 'Анна', 'Только по ссылке', 'Личный']);
    expect(groups[0]!.items.map((i) => i.key)).toEqual(['a']);
    expect(groups[1]!.items.map((i) => i.key)).toEqual(['a']);
  });

  it('groups by type and date buckets', () => {
    const typed = [
      item({ key: 'f', targetType: 'folder', kind: 'folder' }),
      item({ key: 'd', kind: 'text-document' }),
      item({ key: 'b', targetType: 'file', kind: 'file', mime: 'application/pdf' }),
      item({ key: 'c', kind: 'canvas' }),
    ];
    expect(overviewTypeOf(typed[2]!)).toBe('book');
    expect(groupOverview(typed, [], view({ sort: ['type'] })).map((g) => g.title)).toEqual([
      'Холсты', 'Документы', 'Книги', 'Папки',
    ]);

    const dated = [
      item({ key: 'old', updatedAt: '2026-01-01T00:00:00Z' }),
      item({ key: 'month', updatedAt: '2026-12-01T00:00:00Z' }),
      item({ key: 'new', updatedAt: '2026-12-21T00:00:00Z' }),
    ];
    expect(groupOverview(dated, [], view({ sort: ['date'] }), undefined, { now: NOW }).map((g) => g.title)).toEqual([
      'На этой неделе', 'В этом месяце', 'Раньше',
    ]);
  });

  it('returns one untitled group when sort is empty', () => {
    expect(groupOverview(items, spaces, view({ sort: [] }))).toHaveLength(1);
  });
});

describe('filterOverview', () => {
  const items = [
    item({
      key: 'both',
      title: 'Бюджет',
      spaces: [{ id: 's1', name: 'Работа' }],
      isShared: true,
      hasPublicLink: true,
      publicUrl: '/s/1',
      hasAccountShares: true,
      recipients: [{ id: 'u1', name: 'Анна', email: null, handle: 'ann', telegramUsername: null, role: 'editor' }],
    }),
    item({ key: 'link', title: 'Схема', isShared: true, hasPublicLink: true, publicUrl: '/s/2', kind: 'text-document' }),
    item({
      key: 'acc',
      title: 'Фото',
      targetType: 'file',
      kind: 'file',
      mime: 'image/png',
      isShared: true,
      hasAccountShares: true,
      recipients: [{ id: 'u2', name: 'Борис', email: null, handle: 'boris_h', telegramUsername: null, role: 'viewer' }],
    }),
    item({ key: 'priv', title: 'Черновик', spaces: [{ id: 's1', name: 'Работа' }] }),
  ];

  it('filters by each access mode', () => {
    expect(filterOverview(items, filt({ access: ['shared'] })).map((i) => i.key)).toEqual(['both', 'link', 'acc']);
    expect(filterOverview(items, filt({ access: ['link'] })).map((i) => i.key)).toEqual(['both', 'link']);
    expect(filterOverview(items, filt({ access: ['accounts'] })).map((i) => i.key)).toEqual(['both', 'acc']);
    expect(filterOverview(items, filt({ access: ['private'] })).map((i) => i.key)).toEqual(['priv']);
  });

  it('filters by space, __none__, recipient, type and query', () => {
    expect(filterOverview(items, filt({ spaces: ['s1'] })).map((i) => i.key)).toEqual(['both', 'priv']);
    expect(filterOverview(items, filt({ spaces: [SPACES_NO_SPACE] })).map((i) => i.key)).toEqual(['link', 'acc']);
    expect(filterOverview(items, filt({ recipients: ['u2'] })).map((i) => i.key)).toEqual(['acc']);
    expect(filterOverview(items, filt({ types: ['image'] })).map((i) => i.key)).toEqual(['acc']);
    expect(filterOverview(items, filt({}), 'работа').map((i) => i.key)).toEqual(['both', 'priv']);
    expect(filterOverview(items, filt({}), 'boris_h').map((i) => i.key)).toEqual(['acc']);
  });
});

describe('shareTargetTypeOf / parseSpacesView / suppressedBadges', () => {
  it('maps overview items to UnifiedSharePanel target types', () => {
    expect(shareTargetTypeOf({ targetType: 'resource', kind: 'canvas' })).toBe('canvas');
    expect(shareTargetTypeOf({ targetType: 'resource', kind: 'text-document' })).toBe('text-document');
    expect(shareTargetTypeOf({ targetType: 'resource', kind: 'html-document' })).toBe('html-document');
    expect(shareTargetTypeOf({ targetType: 'resource', kind: 'interactive-template' })).toBe('interactive-template');
    expect(shareTargetTypeOf({ targetType: 'resource', kind: 'wishlist' })).toBe('interactive-template');
    expect(shareTargetTypeOf({ targetType: 'file', kind: 'file' })).toBe('file');
    expect(shareTargetTypeOf({ targetType: 'folder', kind: 'folder' })).toBe('folder');
    expect(shareTargetTypeOf({ targetType: 'space', kind: 'space' })).toBe('space');
    expect(shareTargetTypeOf({ targetType: 'yandex', kind: 'folder' })).toBe('yandex_ref');
    expect(sharePayloadOfItem(item({ key: 'y1', targetType: 'yandex', targetId: '/Docs/A', kind: 'folder', title: 'A' }))).toEqual({
      targetType: 'yandex_ref', targetId: '/Docs/A', title: 'A', path: '/Docs/A', isDir: true,
    });
  });

  it('tolerates junk in localStorage and parses ?access= presets', () => {
    expect(parseSpacesView('{bad')).toEqual(defaultSpacesView());
    expect(parseSpacesView('null')).toEqual(defaultSpacesView());
    expect(parseSpacesView(JSON.stringify({ sort: ['access', 'bogus'], badges: ['size', 'nope'] }))).toEqual({
      sort: ['access'], dirs: {}, badges: ['size'],
    });
    expect(suppressedBadges(view({ sort: ['recipient', 'date'] }))).toEqual(['recipient']);
    expect(suppressedBadges(view({ sort: ['date'] }))).toEqual([]);
    expect(parseAccessQuery('link')).toBe('link');
    expect(parseAccessQuery('unknown')).toBeNull();
  });
});

describe('compareOverviewNodes', () => {
  const node = (kind: string, updatedAt: string) => ({ key: kind, kind, name: kind, isBranch: false, updatedAt, raw: {} });
  const board = node('canvas', '2026-12-01T00:00:00Z');
  const doc = node('text-document', '2026-12-02T00:00:00Z');
  it('orders by type and date inside a folder; the Space grouping changes nothing', () => {
    expect(compareOverviewNodes(board, doc, { sort: ['space', 'type'], dirs: {}, badges: [] })).toBeLessThan(0);
    expect(compareOverviewNodes(board, doc, { sort: ['space', 'date'], dirs: {}, badges: [] })).toBeGreaterThan(0);
    expect(compareOverviewNodes(board, doc, { sort: ['space'], dirs: {}, badges: [] })).toBe(0);
  });
});

describe('other people\'s Spaces', () => {
  const summary = { id: 'f1', name: 'Дача', kind: 'album' as const, role: 'viewer' as const, ownerId: 'u2', memberCount: 1, sourceCount: 0, itemCount: 300, updatedAt: '2026-12-20T10:00:00Z' };
  const feedItem = (id: string, kind = 'file') => ({
    key: `q:${kind}:${id}`, sourceId: null, origin: 'qspace' as const, kind, id, path: null, name: `${id}.jpg`, mime: 'image/jpeg',
    mediaType: null, size: 1, updatedAt: '2026-12-20T10:00:00Z', addedBy: { id: 'u2', name: 'Аня' }, previewUrl: null,
  });
  const entry = { summary, status: 'ready' as const, owner: { id: 'u2', name: 'Аня', email: 'a@x' }, items: [feedItem('a'), feedItem('mine')], partial: true };
  const mine = {
    key: 'file:mine', targetType: 'file' as const, targetId: 'mine', kind: 'file', title: 'mine.jpg', spaces: [], recipients: [],
    updatedAt: '2026-12-20T10:00:00Z', addedAt: '2026-12-20T10:00:00Z', hasPublicLink: false, hasAccountShares: false, isShared: false,
  } as never;

  it('adds the Space with its owner, and gives an object already listed only the extra Space', () => {
    const merged = mergeForeign([], [mine], [entry]);
    expect(merged.spaces[0]).toMatchObject({ id: 'f1', isOwner: false, from: 'Аня', total: 300 });
    // What its folders hold counts too, when the hub says so.
    const inFolders = mergeForeign([], [], [{ ...entry, summary: { ...summary, itemCount: 0, totalCount: 3000 } }]);
    expect(inFolders.spaces[0]).toMatchObject({ total: 3000 });
    expect(merged.items).toHaveLength(2);
    expect(isForeignItem(merged.items[0]!)).toBe(false);
    expect(merged.items[0]!.spaces).toEqual([{ id: 'f1', name: 'Дача' }]);
    expect(accessOf(merged.items[1]!)).toBe('foreign');
  });

  it('keeps an empty foreign Space, never calls its objects private, and pins «Вне Space» last', () => {
    const merged = mergeForeign([], [{ ...(mine as object), targetId: 'other', key: 'file:other' } as never], [{ ...entry, items: [] }]);
    const groups = groupOverview(merged.items, merged.spaces, defaultSpacesView(), DEFAULT_SPACES_LABELS, { includeEmptySpaces: true });
    expect(groups.map((g) => g.key)).toEqual(['f1', SPACES_NO_SPACE]);
    const all = mergeForeign([], [], [entry]);
    expect(filterOverview(all.items, { ...defaultSpacesFilters(), access: ['private'] })).toEqual([]);
    expect(filterOverview(all.items, { ...defaultSpacesFilters(), access: ['foreign'] })).toHaveLength(2);
  });

  it('asks for at most four at once, and one failure does not break the rest', async () => {
    let running = 0;
    let peak = 0;
    const later = async <T>(value: T) => {
      peak = Math.max(peak, ++running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running -= 1;
      return value;
    };
    const list = vi.spyOn(spacesApi, 'list').mockResolvedValue({ spaces: Array.from({ length: 9 }, (_, i) => ({ ...summary, id: `f${i}` })) });
    const get = vi.spyOn(spacesApi, 'get').mockImplementation(async (id) => {
      const res = await later({ owner: entry.owner } as never);
      if (id === 'f3') throw new Error('no');
      return res;
    });
    const feed = vi.spyOn(spacesApi, 'feed').mockImplementation(() => later({ items: [], offset: 0, limit: 200, nextOffset: null }));
    localStorage.setItem('token', 't');
    resetSpaces();
    resetForeignSpaces();
    const state = useForeignSpaces();
    await state.load();
    expect(peak).toBeLessThanOrEqual(4);
    expect(state.foreign.value.filter((e) => e.status === 'ready')).toHaveLength(8);
    expect(state.foreign.value.find((e) => e.summary.id === 'f3')!.status).toBe('failed');
    // Coming back asks only for what is not there.
    await useForeignSpaces().load();
    expect(get).toHaveBeenCalledTimes(10);
    // A list that names the owner needs no details at all.
    get.mockClear();
    list.mockResolvedValue({ spaces: [{ ...summary, id: 'named', owner: { id: 'u2', name: 'Аня' } }] });
    resetSpaces();
    const named = useForeignSpaces();
    await named.load();
    expect(named.foreign.value.map((e) => [e.status, e.owner?.name])).toEqual([['ready', 'Аня']]);
    expect(get).not.toHaveBeenCalled();
    list.mockRestore(); get.mockRestore(); feed.mockRestore();
    localStorage.removeItem('token');
  });
});
