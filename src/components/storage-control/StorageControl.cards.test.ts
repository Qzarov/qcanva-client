// @vitest-environment jsdom

import { ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { driveApi, type DriveMove } from '../../api/drive';

const sc = vi.hoisted(() => ({ rows: null as any, places: null as any, features: null as any }));

vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }) }));
vi.mock('../../desktop/bridge', () => ({ isDesktop: () => false, bridge: {} }));
vi.mock('../../desktop/useLocalNode', async () => {
  const { ref: r } = await import('vue');
  return {
    useLocalNode: () => ({
      state: r('synced'), ownership: r('own'), nodeId: r(null), info: r(null), disk: r(null), pause: r(null),
      features: r([]), progress: r(null), cleanupUntil: r(null), refresh: vi.fn(),
    }),
  };
});
vi.mock('../../storage-control/useStorageControl', async (orig) => {
  const actual = await orig<typeof import('../../storage-control/useStorageControl')>();
  const { ref: r } = await import('vue');
  return {
    ...actual,
    useStorageControl: () => ({
      rows: sc.rows, places: sc.places, quota: r(null), loading: r(false), error: r(null),
      setMode: vi.fn(), refresh: vi.fn(), features: sc.features, foldersTruncated: r(false),
      deviceName: (id: string) => (id === 'old' ? 'Old laptop' : undefined),
    }),
  };
});

import { useI18n } from '../../composables/useI18n';
import StorageControl from './StorageControl.vue';

const move = (id: string, over: Partial<DriveMove> = {}): DriveMove => ({
  id, state: 'copying', folderId: 'docs', from: { kind: 'device', nodeId: 'pc' }, to: { kind: 'hub' },
  progress: { files: 2, bytes: 20, verifiedFiles: 1, verifiedBytes: 10 }, releaseStarted: false, lostFiles: 0, blockedBy: null,
  stuckFiles: 0, leftOnSourceFiles: 0, leftOnSourceBytes: 0, error: null, ...over,
} as DriveMove);

const mounted: Array<ReturnType<typeof mount>> = [];
async function open(moves: DriveMove[]) {
  vi.spyOn(driveApi, 'listRecentMoves').mockResolvedValue(moves);
  const w = mount(StorageControl, { attachTo: document.body, global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } } });
  mounted.push(w as unknown as ReturnType<typeof mount>);
  await flushPromises();
  return w;
}
const shown = (w: Awaited<ReturnType<typeof open>>) => w.findAll('[data-move-progress]').map((c) => c.attributes('data-move-progress'));

describe('move cards above the map', () => {
  beforeEach(() => {
    useI18n().setLocale('ru');
    localStorage.clear();
    sc.rows = ref([]);
    sc.places = ref([
      { id: 'hub', kind: 'hub', name: 'Q Hub', online: true, device: null },
      { id: 'pc', kind: 'pc', name: 'Laptop', online: true, device: null },
    ]);
    sc.features = ref({ rules: true, move: true, drop: true });
  });
  afterEach(() => { mounted.splice(0).forEach((w) => w.unmount()); vi.restoreAllMocks(); document.body.innerHTML = ''; });

  it('finished ones are behind «Ещё», active ones stay; nothing is lost and hiding still works', async () => {
    const w = await open([move('a'), move('d', { state: 'done' }), move('c', { state: 'cancelled' })]);
    expect(shown(w)).toEqual(['a']);
    const more = w.get('[data-moves-more]');
    expect(more.text()).toBe('Ещё переносы: 2');
    expect(more.attributes('aria-expanded')).toBe('false');
    await more.trigger('click');
    expect(shown(w)).toEqual(['a', 'd', 'c']);
    expect(w.get('[data-moves-more]').text()).toBe('Свернуть переносы');
    await w.get('[data-move-progress="d"] [data-move-dismiss]').trigger('click');
    expect(shown(w)).toEqual(['a', 'c']);
  });

  it('a finished move that did not free the space stays visible', async () => {
    const w = await open([move('a'), move('d', { state: 'done', leftOnSourceFiles: 2, leftOnSourceBytes: 5 }), move('c', { state: 'done' })]);
    expect(shown(w)).toContain('d');
    expect(shown(w)).not.toContain('c');
  });

  it('beyond three active ones collapse, but never one that waits or has failed', async () => {
    const w = await open([
      move('a'), move('b'), move('c'), move('d'),
      move('wait', { blockedBy: 'target_offline' }), move('stuck', { stuckFiles: 1 }),
      move('bad', { state: 'failed', error: { code: 'target_lost' } }),
    ]);
    expect(shown(w)).toEqual(['a', 'b', 'c', 'wait', 'stuck', 'bad']);
    expect(w.get('[data-moves-more]').text()).toBe('Ещё переносы: 1');
  });

  it('no button when there is nothing behind it', async () => {
    expect((await open([move('a')])).find('[data-moves-more]').exists()).toBe(false);
  });

  it('a move the person has just cancelled stays on screen with what the cancel did', async () => {
    const w = await open([move('a')]);
    vi.spyOn(driveApi, 'cancelMove').mockResolvedValue(move('a', { state: 'cancelled' }));
    vi.spyOn(driveApi, 'listRecentMoves').mockResolvedValue([move('a', { state: 'cancelled' })]);
    await w.get('[data-move-stop]').trigger('click');
    await flushPromises();
    expect(shown(w)).toEqual(['a']);
  });

  it('names a signed-out device, and calls a removed one removed', async () => {
    const w = await open([
      move('o', { from: { kind: 'device', nodeId: 'old' } }),
      move('g', { from: { kind: 'device', nodeId: 'gone' } }),
    ]);
    expect(w.get('[data-move-progress="o"] h3').text()).toContain('Old laptop → Q Hub');
    expect(w.get('[data-move-progress="g"] h3').text()).toContain('Удалённое устройство → Q Hub');
  });
});
