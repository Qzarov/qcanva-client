import { describe, expect, it } from 'vitest';
import type { IncomingShareItem } from '../api/sharedMounts';
import { compareSharedNodes, defaultSharedView, filterIncoming, groupIncoming, parseSharedView, suppressedBadges, type SharedViewState } from './useSharedView';

const NOW = Date.parse('2026-12-21T12:00:00Z');
function item(over: Partial<IncomingShareItem> & { key: string }): IncomingShareItem {
  return {
    mountId: `m-${over.key}`,
    targetType: 'canvas',
    targetId: over.key,
    kind: 'canvas',
    title: over.key,
    owner: { id: 'o1', name: 'Анна' },
    role: 'viewer',
    via: 'link',
    status: 'active',
    openUrl: `/x/${over.key}`,
    albums: [],
    addedAt: '2026-12-20T10:00:00Z',
    updatedAt: '2026-12-20T10:00:00Z',
    canRemoveMount: true,
    canLeaveGrant: false,
    ...over,
  } as IncomingShareItem;
}
const state = (patch: Partial<SharedViewState>): SharedViewState => ({ ...defaultSharedView(), ...patch });

describe('groupIncoming', () => {
  const items = [
    item({ key: 'a', albums: [{ id: 'z', name: 'Зима' }, { id: 'b', name: 'Берег' }] }),
    item({ key: 'b' }),
    item({ key: 'c', albums: [{ id: 'z', name: 'Зима' }] }),
  ];

  it('fans an item out into each album and pins «Без Space» last', () => {
    const groups = groupIncoming(items, state({ sort: ['album'] }), undefined, undefined, NOW);
    expect(groups.map((g) => g.title)).toEqual(['Берег', 'Зима', 'Без Space']);
    expect(groups[1]!.items.map((i) => i.key).sort()).toEqual(['a', 'c']);
    expect(groups[2]!.items.map((i) => i.key)).toEqual(['b']);
  });

  it('keeps «Без Space» last when the album direction flips', () => {
    const groups = groupIncoming(items, state({ sort: ['album'], dirs: { album: 'desc' } }), undefined, undefined, NOW);
    expect(groups.map((g) => g.title)).toEqual(['Зима', 'Берег', 'Без Space']);
  });

  it('groups by role, strongest first, closed doors last', () => {
    const list = [
      item({ key: 'v', role: 'viewer' }),
      item({ key: 'e', role: 'editor' }),
      item({ key: 'x', role: 'editor', status: 'revoked' }),
    ];
    const groups = groupIncoming(list, state({ sort: ['role'] }), undefined, undefined, NOW);
    expect(groups.map((g) => g.title)).toEqual(['Редактор', 'Просмотр', 'Доступ закрыт']);
  });

  it('orders inside a group by the secondary keys with their own directions', () => {
    const list = [
      item({ key: 'a', owner: { id: '1', name: 'Борис' } }),
      item({ key: 'b', owner: { id: '2', name: 'Алла' } }),
    ];
    const asc = groupIncoming(list, state({ sort: ['type', 'owner'] }), undefined, undefined, NOW);
    expect(asc[0]!.items.map((i) => i.key)).toEqual(['b', 'a']);
    const desc = groupIncoming(list, state({ sort: ['type', 'owner'], dirs: { owner: 'desc' } }), undefined, undefined, NOW);
    expect(desc[0]!.items.map((i) => i.key)).toEqual(['a', 'b']);
  });

  it('buckets by date, newest first', () => {
    const list = [item({ key: 'old', updatedAt: '2026-01-01T00:00:00Z' }), item({ key: 'new', updatedAt: '2026-12-20T00:00:00Z' })];
    const groups = groupIncoming(list, state({ sort: ['date'] }), undefined, undefined, NOW);
    expect(groups.map((g) => g.title)).toEqual(['На этой неделе', 'Раньше']);
  });

  it('returns one untitled group with no sort key', () => {
    expect(groupIncoming(items, state({ sort: [] }), undefined, undefined, NOW)).toHaveLength(1);
  });
});

describe('filterIncoming', () => {
  const items = [
    item({ key: 'a', albums: [{ id: 'z', name: 'Зима' }] }),
    item({ key: 'b', owner: { id: 'o2', name: 'Борис' }, targetType: 'text-document' }),
  ];
  it('filters by album and «Без Space»', () => {
    expect(filterIncoming(items, state({ filters: { types: [], albums: ['z'], owners: [], roles: [] } })).map((i) => i.key)).toEqual(['a']);
    expect(filterIncoming(items, state({ filters: { types: [], albums: ['__none__'], owners: [], roles: [] } })).map((i) => i.key)).toEqual(['b']);
  });
  it('filters by type, owner, role and search', () => {
    const withRoles = [item({ key: 'a', role: 'editor' }), item({ key: 'b', role: 'viewer' })];
    expect(filterIncoming(items, state({ filters: { types: ['document'], albums: [], owners: [], roles: [] } })).map((i) => i.key)).toEqual(['b']);
    expect(filterIncoming(items, state({ filters: { types: [], albums: [], owners: ['o2'], roles: [] } })).map((i) => i.key)).toEqual(['b']);
    expect(filterIncoming(withRoles, state({ filters: { types: [], albums: [], owners: [], roles: ['editor'] } })).map((i) => i.key)).toEqual(['a']);
    expect(filterIncoming(items, state({}), 'борис').map((i) => i.key)).toEqual(['b']);
  });
});

describe('suppressedBadges / parseSharedView', () => {
  it('hides the badge of the first key', () => {
    expect(suppressedBadges(state({ sort: ['owner', 'date'] }))).toEqual(['owner']);
    expect(suppressedBadges(state({ sort: [] }))).toEqual([]);
  });
  it('falls back to defaults on bad storage and parses legacy filters without roles', () => {
    expect(parseSharedView('{oops')).toEqual(defaultSharedView());
    expect(parseSharedView(JSON.stringify({ sort: ['owner', 'nope'] })).sort).toEqual(['owner']);
    expect(parseSharedView(JSON.stringify({ filters: { types: ['canva'], albums: ['z'], owners: ['o1'] } })).filters).toEqual({
      types: ['canva'], albums: ['z'], owners: ['o1'], roles: [], dates: [], status: [],
    });
    expect(parseSharedView(JSON.stringify({ filters: { roles: ['editor', 'invalid'] } })).filters.roles).toEqual(['editor']);
  });
});

describe('compareSharedNodes', () => {
  const node = (updatedAt: string) => ({ key: updatedAt, kind: 'file', name: updatedAt, isBranch: false, updatedAt, raw: {} });
  const older = node('2026-12-01T00:00:00Z');
  const newer = node('2026-12-02T00:00:00Z');
  it('orders by date inside a folder and ignores the grouping keys', () => {
    expect(compareSharedNodes(older, newer, { ...defaultSharedView(), sort: ['album', 'date'] })).toBeGreaterThan(0);
    expect(compareSharedNodes(older, newer, defaultSharedView())).toBe(0);
  });
  it('shows no Space chips until «Отображать» asks for them', () => {
    expect(defaultSharedView().badges).toEqual(['owner', 'album']);
  });
});
