// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { SpaceFeedItem } from '../api/spaces';
import {
  compareSpaceFeed,
  groupSpaceFeed,
  resetSpaceFeedViewState,
  useSpaceFeedView,
  type SpaceFeedContext,
  type SpaceFeedSortKey,
} from './useSpaceFeedView';

const item = (over: Partial<SpaceFeedItem> & { key: string }): SpaceFeedItem => ({
  sourceId: null, origin: 'qspace', kind: 'file', id: over.key, path: null, name: over.key, mime: null, mediaType: null,
  size: null, updatedAt: null, addedBy: { id: 'u1', name: 'Anna' }, previewUrl: null, ...over,
});

const ctx: SpaceFeedContext = {
  locale: 'ru',
  now: Date.parse('2026-12-23T12:00:00Z'),
  sourceName: (id) => (id === 's1' ? 'Work' : null),
  personName: () => null,
  labels: {
    week: 'На этой неделе', noDate: 'Без даты', direct: 'Отдельно', unknownPerson: 'Неизвестно', noSize: 'Без размера',
    sizes: { small: 'S', medium: 'M', large: 'L', huge: 'XL' },
    folders: 'Папки',
    types: { canva: 'Холсты', document: 'Документы', book: 'Книги', image: 'Фото', video: 'Видео', audio: 'Аудио', other: 'Другое' },
  },
};

const items = [
  item({ key: 'b.png', sourceId: 's1', size: 10, updatedAt: '2026-12-22T10:00:00Z', mime: 'image/png' }),
  item({ key: 'a.pdf', size: 5 * 1024 * 1024, updatedAt: '2026-10-02T10:00:00Z', addedBy: { id: 'u2', name: 'Boris' } }),
  item({ key: 'c', kind: 'canvas', updatedAt: '2026-12-21T10:00:00Z', owner: { id: 'u2', name: 'Boris' } }),
];
const titles = (key: SpaceFeedSortKey) => groupSpaceFeed(items, { sort: [key], dirs: {} }, ctx).map((g) => g.title);

describe('useSpaceFeedView', () => {
  beforeEach(() => { localStorage.clear(); resetSpaceFeedViewState(); });

  it('groups by each key', () => {
    expect(titles('date')).toEqual(['На этой неделе', 'Октябрь 2026']);
    expect(titles('type')).toEqual(['Холсты', 'Книги', 'Фото']);
    expect(titles('source')).toEqual(['Work', 'Отдельно']);
    expect(titles('author')).toEqual(['Anna', 'Boris']);
    expect(titles('name')).toEqual(['A', 'B', 'C']);
    expect(titles('size')).toEqual(['M', 'S', 'Без размера']);
    // `owner` falls back to who added it
    expect(groupSpaceFeed(items, { sort: ['owner'], dirs: {} }, ctx).map((g) => g.items.map((i) => i.key))).toEqual([['b.png'], ['c', 'a.pdf']]);
  });

  it('orders inside a group by the next keys', () => {
    const groups = groupSpaceFeed(items, { sort: ['author', 'name'], dirs: {} }, ctx);
    expect(groups[0]!.items.map((i) => i.key)).toEqual(['b.png', 'c']);
  });

  it('keeps the choice in localStorage, date first by default', () => {
    const first = useSpaceFeedView();
    expect(first.state.sort).toEqual(['date']);
    first.setSort(['size', 'name']);
    first.toggleDir('size');
    resetSpaceFeedViewState();
    const second = useSpaceFeedView();
    expect(second.state.sort).toEqual(['size', 'name']);
    expect(second.dirOf('size')).toBe('asc');
  });
});

describe('compareSpaceFeed (inside one folder of the «Папки» view)', () => {
  const small = item({ key: 'a', sourceId: 's1', size: 1 });
  const big = item({ key: 'b', sourceId: 's2', size: 2 });
  it('orders objects by the chosen keys; the source changes nothing', () => {
    expect(compareSpaceFeed(small, big, { sort: ['source', 'size'], dirs: {} }, ctx)).toBeGreaterThan(0);
    expect(compareSpaceFeed(small, big, { sort: ['source'], dirs: {} }, ctx)).toBe(0);
  });
});

it('groups a folder of «Папки» with everything else: by date it has, by size none, by type «Папки»', () => {
  const folder = item({ key: 'dir', kind: 'folder', size: null, updatedAt: '2026-10-05T10:00:00Z' });
  const byKey = (key: SpaceFeedSortKey) => groupSpaceFeed([...items, folder], { sort: [key], dirs: {} }, ctx)
    .find((g) => g.items.includes(folder))!;
  expect(byKey('date').items.map((i) => i.key)).toContain('a.pdf');
  expect(byKey('size').title).toBe('Без размера');
  expect(byKey('type').title).toBe('Папки');
});
