// @vitest-environment jsdom

import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { nextTick, onUpdated } from 'vue';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedGroup, FeedItem, FeedParams, FeedSummaryResponse } from '../../api/photos';

const summaryMock = vi.fn<(p: FeedParams) => Promise<FeedSummaryResponse>>();
const itemsMock = vi.fn<
  (p: FeedParams, g: string, s: string | null, c?: string | null, l?: number) => Promise<{ items: FeedItem[]; nextCursor: string | null }>
>();
const itemsAtMock = vi.fn<
  (p: FeedParams, g: string, s: string | null, offset: number, limit: number) => Promise<{ items: FeedItem[] }>
>();
const albumsMock = vi.fn();
const renditionMock = vi.fn<(hash: string, size: string) => Promise<string>>();
const invalidateMock = vi.fn<(hash: string) => void>();
const getFolderMock = vi.fn();
const isMockMode = vi.fn(() => false);

let mockWidth = 800;
const VIEWPORT = 600;

function mkItem(i: number, over: Partial<FeedItem> = {}): FeedItem {
  const d = new Date(Date.UTC(2026, 9, 28, 12, 0, 0) - i * 3_600_000).toISOString();
  return {
    fileId: `f${i}`,
    hash: `h${i}`,
    name: `p${i}.jpg`,
    mime: 'image/jpeg',
    kind: 'photo',
    processed: true,
    takenAt: d,
    localTakenAt: d,
    width: 1000,
    height: 1000,
    durationSec: null,
    bytes: 4_200_000,
    folderId: null,
    favorite: false,
    albumIds: [],
    thumbhash: null,
    share: null,
    ...over,
  };
}

function params(over: Partial<FeedParams> = {}): FeedParams {
  return {
    sort: [{ key: 'date', desc: true }],
    levels: ['date'],
    period: 'month',
    filter: 'all',
    shared: true,
    ...over,
  };
}

const protoDescriptors: Record<string, PropertyDescriptor | undefined> = {};

beforeAll(() => {
  for (const k of ['clientWidth', 'clientHeight', 'scrollTop']) {
    protoDescriptors[k] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, k);
  }
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => mockWidth });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => VIEWPORT });
  Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
    configurable: true,
    get(this: { __st?: number }) {
      return this.__st ?? 0;
    },
    set(this: { __st?: number }, v: number) {
      this.__st = v;
    },
  });
});

afterAll(() => {
  for (const [k, d] of Object.entries(protoDescriptors)) {
    if (d) Object.defineProperty(HTMLElement.prototype, k, d);
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k];
  }
});

async function load() {
  const mod = await import('./PhotosFeed.vue');
  const i18n = await import('../../composables/useI18n');
  i18n.useI18n().setLocale('ru');
  return mod.default;
}

type Wrapper = VueWrapper;

function mountFeed(Feed: Awaited<ReturnType<typeof load>>, props: Record<string, unknown> = {}): Wrapper {
  return mount(Feed, {
    props: {
      params: params(),
      captionOnTile: [],
      tile: 'm',
      selected: new Set<string>(),
      current: null,
      ...props,
    },
    attachTo: document.body,
  }) as unknown as Wrapper;
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await flushPromises();
}

function scroller(w: Wrapper): HTMLElement {
  return w.get('.pf-scroller').element as HTMLElement;
}

async function scrollTo(w: Wrapper, v: number): Promise<void> {
  const el = scroller(w);
  el.scrollTop = v;
  el.dispatchEvent(new Event('scroll'));
  await new Promise((r) => setTimeout(r, 95));
  await settle();
}

function bottomOf(w: Wrapper): number {
  return parseFloat((w.get('.pf-sizer').element as HTMLElement).style.height) - VIEWPORT;
}

function rowTopOfFile(w: Wrapper, fileId: string): number {
  const tile = w.get(`[data-file-id="${fileId}"]`).element as HTMLElement;
  return parseFloat((tile.closest('.pf-row') as HTMLElement).style.top);
}

/** First photo whose row ends below the sticky band: the same rule the component anchors on. */
function topVisibleFile(w: Wrapper, scrollTop: number): string {
  const rows = w.findAll('.pf-row[data-kind="tiles"]');
  for (const r of rows) {
    const el = r.element as HTMLElement;
    if (parseFloat(el.style.top) + parseFloat(el.style.height) > scrollTop + 48) {
      return r.get('.pf-tile').attributes('data-file-id')!;
    }
  }
  throw new Error('no visible tile');
}

describe('PhotosFeed', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    mockWidth = 800;
    summaryMock.mockReset();
    itemsMock.mockReset();
    itemsAtMock.mockReset().mockImplementation(async (p, g, s, offset, limit) => {
      const res = await itemsMock(p, g, s, offset > 0 ? String(offset) : null, limit);
      return { items: res?.items ?? [] };
    });
    albumsMock.mockReset().mockResolvedValue([]);
    renditionMock.mockReset().mockImplementation(async (hash) => `blob:${hash}`);
    getFolderMock.mockReset().mockResolvedValue({ folder: { name: 'Алтай' }, path: [] });
    isMockMode.mockReset().mockReturnValue(false);
    invalidateMock.mockReset();
    vi.doMock('../../api/photos', async (importOriginal) => {
      const actual = await importOriginal<typeof import('../../api/photos')>();
      return {
        ...actual,
        photosApi: {
          summary: summaryMock,
          items: itemsMock,
          itemsAt: itemsAtMock,
          albums: albumsMock,
          getPreference: vi.fn().mockResolvedValue(null),
          putPreference: vi.fn().mockResolvedValue(undefined),
        },
        renditionUrl: renditionMock,
        invalidateRenditionToken: invalidateMock,
        isPhotosMock: isMockMode,
      };
    });
    vi.doMock('../../api/drive', async (importOriginal) => {
      const actual = await importOriginal<typeof import('../../api/drive')>();
      return { ...actual, driveApi: { getFolder: getFolderMock } };
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock('../../api/photos');
    vi.doUnmock('../../api/drive');
    document.body.innerHTML = '';
  });

  function twoMonths(): void {
    const oct = Array.from({ length: 3 }, (_, i) => mkItem(i));
    const sep = Array.from({ length: 2 }, (_, i) =>
      mkItem(10 + i, { localTakenAt: `2026-09-1${i}T10:00:00.000Z`, takenAt: `2026-09-1${i}T10:00:00.000Z` }),
    );
    summaryMock.mockResolvedValue({
      groups: [
        { key: '2026-10', count: 3 },
        { key: '2026-09', count: 2 },
      ],
    });
    itemsMock.mockImplementation(async (_p, g) => ({ items: g === '2026-10' ? oct : sep, nextCursor: null }));
  }

  it('renders month headers from summary', async () => {
    twoMonths();
    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();
    const titles = w.findAll('.pgh-title').map((n) => n.text());
    expect(titles).toContain('Октябрь 2026');
    expect(titles).toContain('Сентябрь 2026');
    expect(summaryMock).toHaveBeenCalledTimes(1);
    expect(w.findAll('.pf-tile').length).toBe(5);
    expect(w.find('[data-testid="scrubber"]').exists()).toBe(true);
    w.unmount();
  });

  it('click opens, dblclick activates', async () => {
    twoMonths();
    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();
    const tile = w.get('[data-file-id="f1"]');
    await tile.trigger('click');
    expect((w.emitted('open')![0]![0] as FeedItem).fileId).toBe('f1');
    expect(w.emitted('activate')).toBeUndefined();
    await tile.trigger('dblclick');
    expect((w.emitted('activate')![0]![0] as FeedItem).fileId).toBe('f1');
    w.unmount();
  });

  it('calm interaction: single click focuses without checkmark; selected.size >= 1 shows checkmarks; Ctrl+click adds current; group pick selects whole group', async () => {
    twoMonths();
    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();

    // Single click on f1: opens & focuses, NO green checkmark when selected is empty
    await w.get('[data-file-id="f1"]').trigger('click');
    expect((w.emitted('open')![0]![0] as FeedItem).fileId).toBe('f1');
    expect((w.emitted('focus-photo')![0]![0] as FeedItem).fileId).toBe('f1');
    expect(w.find('[data-testid="tile-check"]').exists()).toBe(false);

    // Focused only (selected empty): shows is-current, NO is-checked, NO tile-check
    await w.setProps({ selected: new Set<string>(), current: 'f1' });
    expect(w.get('[data-file-id="f1"]').classes()).toContain('is-current');
    expect(w.get('[data-file-id="f1"]').classes()).not.toContain('is-checked');
    expect(w.find('[data-testid="tile-check"]').exists()).toBe(false);

    // Ctrl+click on f2 when f1 is current adds both -> set-selection ['f1', 'f2']
    await w.get('[data-file-id="f2"]').trigger('click', { ctrlKey: true });
    expect(w.emitted('set-selection')![0]).toEqual([['f1', 'f2']]);

    // Selected size = 1 (e.g. 1-item marquee) immediately shows green checkmark & border
    await w.setProps({ selected: new Set(['f1']), current: 'f1' });
    expect(w.get('[data-file-id="f1"]').classes()).toContain('is-checked');
    expect(w.find('[data-testid="tile-check"]').exists()).toBe(true);

    // When selected.size >= 2, green checkmarks appear on all selected tiles
    await w.setProps({ selected: new Set(['f1', 'f2']) });
    expect(w.get('[data-file-id="f1"]').classes()).toContain('is-checked');
    expect(w.get('[data-file-id="f2"]').classes()).toContain('is-checked');
    expect(w.findAll('[data-testid="tile-check"]').length).toBeGreaterThanOrEqual(2);

    // Clicking tile-check toggles that item
    await w.get('[data-file-id="f1"] [data-testid="tile-check"]').trigger('click');
    expect(w.emitted('toggle-select')![0]).toEqual([['f1'], false]);

    // Group pick selects whole group
    await w.setProps({ selected: new Set<string>() });
    const picks = w.findAll('[data-testid="group-pick"]');
    await picks[0]!.trigger('click');
    await settle();
    const last = (w.emitted('toggle-select') ?? [])[(w.emitted('toggle-select') ?? []).length - 1]!;
    expect([...(last[0] as string[])].sort()).toEqual(['f0', 'f1', 'f2']);
    expect(last[1]).toBe(true);
    w.unmount();
  });

  it('caption shows folder and size when not in sort', async () => {
    summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 1 }] });
    itemsMock.mockResolvedValue({ items: [mkItem(0, { folderId: 'fold1', bytes: 4_404_019 })], nextCursor: null });
    const Feed = await load();
    const w = mountFeed(Feed, { captionOnTile: ['folder', 'size'] });
    await settle();
    const cap = w.get('.pf-cap');
    expect(cap.text()).toContain('Алтай');
    expect(cap.text()).toMatch(/4[.,]2\s*МБ/);
    expect(getFolderMock).toHaveBeenCalledWith('fold1');
    w.unmount();
  });

  it('shows a placeholder instead of a thumbnail when the rendition cannot be tokenized', async () => {
    summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 2 }] });
    itemsMock.mockResolvedValue({ items: [mkItem(0), mkItem(1)], nextCursor: null });
    renditionMock.mockImplementation(async (hash) => {
      if (hash === 'h0') throw new Error('no token');
      return `blob:${hash}`;
    });
    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();
    expect(w.get('[data-file-id="f0"]').find('img').exists()).toBe(false);
    expect(w.get('[data-file-id="f1"]').find('img').attributes('src')).toBe('blob:h1');
    w.unmount();
  });

  it('param change keeps anchor', async () => {
    const octAll = Array.from({ length: 80 }, (_, i) => mkItem(i));
    summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 80 }] });
    itemsMock.mockImplementation(async () => ({ items: octAll, nextCursor: null }));
    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();

    await scrollTo(w, 700);
    const fileId = topVisibleFile(w, 700);
    const screenY = rowTopOfFile(w, fileId) - 700;

    // A new group appears above (a filter/sort change): everything shifts down.
    const newer = Array.from({ length: 12 }, (_, i) =>
      mkItem(200 + i, { localTakenAt: `2026-11-0${(i % 9) + 1}T10:00:00.000Z`, takenAt: '2026-11-05T10:00:00.000Z' }),
    );
    summaryMock.mockResolvedValue({
      groups: [
        { key: '2026-11', count: 12 },
        { key: '2026-10', count: 80 },
      ],
    });
    itemsMock.mockImplementation(async (_p, g) => ({ items: g === '2026-11' ? newer : octAll, nextCursor: null }));
    await w.setProps({ params: params({ filter: 'photo' }) });
    await settle();

    const st = scroller(w).scrollTop;
    expect(st).toBeGreaterThan(700);
    expect(Math.abs(rowTopOfFile(w, fileId) - st - screenY)).toBeLessThanOrEqual(2);

    // Changing the tile size is a pure relayout and keeps the place too.
    const fileId2 = topVisibleFile(w, st);
    const screenY2 = rowTopOfFile(w, fileId2) - st;
    await w.setProps({ tile: 's' });
    await settle();
    const st2 = scroller(w).scrollTop;
    expect(st2).not.toBe(st);
    expect(Math.abs(rowTopOfFile(w, fileId2) - st2 - screenY2)).toBeLessThanOrEqual(2);
    w.unmount();
  });

  it('keeps the place when the photo moved to a group that was not loaded yet', async () => {
    const oct = Array.from({ length: 40 }, (_, i) => mkItem(i));
    summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 40 }] });
    itemsMock.mockResolvedValue({ items: oct, nextCursor: null });
    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();
    await scrollTo(w, 300);
    const fileId = topVisibleFile(w, 300);
    const screenY = rowTopOfFile(w, fileId) - 300;

    // Same photos, now under year grouping: key changes, placeholder first, items later.
    summaryMock.mockResolvedValue({ groups: [{ key: '2026', count: 40 }] });
    await w.setProps({ params: params({ period: 'year' }) });
    await settle();
    const st = scroller(w).scrollTop;
    expect(Math.abs(rowTopOfFile(w, fileId) - st - screenY)).toBeLessThanOrEqual(2);
    w.unmount();
  });

  it('scrubber click scrolls to group', async () => {
    const oct = Array.from({ length: 60 }, (_, i) => mkItem(i));
    summaryMock.mockResolvedValue({
      groups: [
        { key: '2026-10', count: 60 },
        { key: '2026-09', count: 40 },
      ],
    });
    itemsMock.mockImplementation(async (_p, g) => ({
      items: g === '2026-10' ? oct : Array.from({ length: 40 }, (_, i) => mkItem(100 + i, { localTakenAt: '2026-09-10T10:00:00.000Z' })),
      nextCursor: null,
    }));
    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();

    const scrub = w.get('[data-testid="scrubber"]').element as HTMLElement;
    scrub.getBoundingClientRect = () =>
      ({ top: 0, left: 0, right: 56, bottom: 500, width: 56, height: 500, x: 0, y: 0, toJSON() {} }) as DOMRect;
    // 60 of 100 photos precede the second group: it starts at 0.6 of the rail (y = 300).
    scrub.dispatchEvent(new MouseEvent('pointerdown', { clientY: 301, bubbles: true }));
    // Loading after a jump is debounced (80 ms).
    await new Promise((r) => setTimeout(r, 150));
    await settle();

    const st = scroller(w).scrollTop;
    expect(st).toBeGreaterThan(0);
    // Date groups use overlay gradient curtains with zero block-row gap above the first tile row.
    const sepTop = rowTopOfFile(w, 'f100');
    expect(st).toBeGreaterThan(sepTop - 20);
    expect(st).toBeLessThan(sepTop + 40);
    // The group is now current: its header is pinned at the top with a gradient curtain.
    expect(w.get('[data-testid="sticky-head"]').text()).toContain('Сентябрь 2026');
    expect(w.find('[data-testid="sticky-head"] .pgh-curtain').exists()).toBe(true);
    expect(w.find('[data-testid="sticky-head"] .pgh-pill').exists()).toBe(false);
    w.unmount();
  });

  it('date wall renders continuous 2px gap between date groups with overlay gradient curtains', async () => {
    const oct = [mkItem(0), mkItem(1)];
    const sep = [mkItem(10, { localTakenAt: '2026-09-10T10:00:00.000Z', takenAt: '2026-09-10T10:00:00.000Z' })];
    summaryMock.mockResolvedValue({
      groups: [
        { key: '2026-10', count: 2 },
        { key: '2026-09', count: 1 },
      ],
    });
    itemsMock.mockImplementation(async (_p, g) => ({ items: g === '2026-10' ? oct : sep, nextCursor: null }));

    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();

    const tileRows = w.findAll('.pf-row[data-kind="tiles"]');
    expect(tileRows.length).toBe(2);
    const firstEl = tileRows[0]!.element as HTMLElement;
    const secondEl = tileRows[1]!.element as HTMLElement;
    const firstBottom = parseFloat(firstEl.style.top) + parseFloat(firstEl.style.height);
    const secondTop = parseFloat(secondEl.style.top);
    expect(secondTop - firstBottom).toBeCloseTo(2, 3);
    expect(w.findAll('.pf-row.pf-h1.is-overlay .pgh-curtain').length).toBeGreaterThan(0);
    expect(w.findAll('.pgh-pill').length).toBe(0);
    w.unmount();
  });

  it('keeps the scroll position when the layout width drops to zero and comes back', async () => {
    const oct = Array.from({ length: 80 }, (_, i) => mkItem(i));
    summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 80 }] });
    itemsMock.mockResolvedValue({ items: oct, nextCursor: null });
    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();
    await scrollTo(w, 700);
    const fileId = topVisibleFile(w, 700);
    const screenY = rowTopOfFile(w, fileId) - 700;

    const orig = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')!;
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 0 });
    window.dispatchEvent(new Event('resize'));
    await settle();
    expect(w.findAll('.pf-tile').length).toBe(0);
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', orig);
    window.dispatchEvent(new Event('resize'));
    await settle();

    const st = scroller(w).scrollTop;
    expect(Math.abs(rowTopOfFile(w, fileId) - st - screenY)).toBeLessThanOrEqual(2);
    w.unmount();
  });
  function manyGroups(n: number, count = 20): FeedGroup[] {
    return Array.from({ length: n }, (_, i) => ({ key: `k${String(i).padStart(2, '0')}`, count }));
  }

  it('loads groups lazily by visibility', async () => {
    summaryMock.mockResolvedValue({ groups: manyGroups(50) });
    itemsMock.mockImplementation(async (_p, g) => ({
      items: Array.from({ length: 20 }, (_, i) => mkItem(Number(g.slice(1)) * 100 + i)),
      nextCursor: null,
    }));
    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();
    const asked = new Set(itemsMock.mock.calls.map((c) => c[1]));
    expect(asked.has('k00')).toBe(true);
    expect(asked.size).toBeGreaterThan(0);
    expect(asked.size).toBeLessThanOrEqual(3);
    expect(asked.has('k49')).toBe(false);
    w.unmount();
  });

  it('never runs more than four loads at once during a fast scroll', async () => {
    summaryMock.mockResolvedValue({ groups: manyGroups(50) });
    const waiting: Array<() => void> = [];
    let running = 0;
    let peak = 0;
    itemsMock.mockImplementation(
      (_p, g) =>
        new Promise((resolve) => {
          running++;
          peak = Math.max(peak, running);
          waiting.push(() => {
            running--;
            resolve({
              items: Array.from({ length: 20 }, (_, i) => mkItem(Number(g.slice(1)) * 100 + i)),
              nextCursor: null,
            });
          });
        }),
    );
    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();
    const end = bottomOf(w);
    for (let y = 600; y <= end; y += 600) {
      const el = scroller(w);
      el.scrollTop = y;
      el.dispatchEvent(new Event('scroll'));
    }
    await settle();
    expect(peak).toBeLessThanOrEqual(4);
    // Queued units that left the viewport are dropped: far fewer requests than groups passed.
    expect(itemsMock.mock.calls.length).toBeLessThan(15);
    for (let guard = 0; guard < 50 && waiting.length > 0; guard++) {
      waiting.shift()!();
      await settle();
    }
    expect(peak).toBeLessThanOrEqual(4);
    w.unmount();
  });

  it('loads the next chunk when the viewport reaches the end while the current chunk is in flight', async () => {
    summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 201 }] });
    let releaseFirst!: () => void;
    itemsAtMock.mockImplementation((_p, _g, _s, offset) => {
      if (offset === 200) {
        return Promise.resolve({ items: [mkItem(200)] });
      }
      return new Promise((resolve) => {
        releaseFirst = () =>
          resolve({ items: Array.from({ length: 200 }, (_, i) => mkItem(i)) });
      });
    });
    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();

    const el = scroller(w);
    el.scrollTop = 9600;
    el.dispatchEvent(new Event('scroll'));
    releaseFirst();
    await new Promise((r) => setTimeout(r, 95));
    await settle();

    expect(itemsAtMock.mock.calls.some((call) => call[3] === 200)).toBe(true);
    w.unmount();
  });

  it('discards a response that started before a params change was applied', async () => {
    const groups = manyGroups(30, 3);
    const itemsFor = (prefix: string, g: string) =>
      Array.from({ length: 3 }, (_, i) => mkItem(Number(g.slice(1)) * 10 + i, { fileId: `${prefix}${g}-${i}`, hash: `${prefix}${g}-${i}` }));
    let releaseOld: (() => void) | null = null;
    itemsMock.mockImplementation((p, g) => {
      if (p.filter === 'all' && g === 'k29') {
        return new Promise((resolve) => {
          releaseOld = () => resolve({ items: itemsFor('old-', g), nextCursor: null });
        });
      }
      return Promise.resolve({ items: itemsFor(p.filter === 'all' ? 'old-' : 'new-', g), nextCursor: null });
    });
    summaryMock.mockResolvedValueOnce({ groups });
    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();

    // The new summary is slow; meanwhile the user scrolls to the far group (old params).
    let finishSummary: (() => void) | null = null;
    summaryMock.mockImplementationOnce(
      () => new Promise((resolve) => { finishSummary = () => resolve({ groups }); }),
    );
    await w.setProps({ params: params({ filter: 'photo' }) });
    await settle();
    await scrollTo(w, bottomOf(w));
    expect(itemsMock.mock.calls.some((c) => c[1] === 'k29' && c[0].filter === 'all')).toBe(true);

    finishSummary!();
    await settle();
    releaseOld!(); // the old response arrives after the new params were applied
    await settle();

    await scrollTo(w, bottomOf(w));
    const ids = w.findAll('.pf-tile').map((n) => n.attributes('data-file-id')!);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every((id) => id.startsWith('new-'))).toBe(true);
    w.unmount();
  });

  it('a photo hidden by a filter leaves the nearest-by-date photo at the same place', async () => {
    const all = Array.from({ length: 80 }, (_, i) => mkItem(i));
    summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 80 }] });
    itemsMock.mockImplementation(async () => ({ items: all, nextCursor: null }));
    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();
    await scrollTo(w, 700);
    const hidden = topVisibleFile(w, 700);
    const n = Number(hidden.slice(1));
    const screenY = rowTopOfFile(w, hidden) - 700;

    const hiddenDate = Date.parse(all[n]!.localTakenAt!);
    const nearest = `f${n + 1}`;
    const after = all
      .filter((i) => i.fileId !== hidden)
      .map((i) => {
        if (i.fileId !== nearest) return i;
        const d = new Date(hiddenDate - 60_000).toISOString();
        return { ...i, localTakenAt: d, takenAt: d };
      });
    summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: after.length }] });
    itemsMock.mockImplementation(async () => ({ items: after, nextCursor: null }));
    await w.setProps({ params: params({ filter: 'fav' }) });
    await settle();

    expect(w.find(`[data-file-id="${hidden}"]`).exists()).toBe(false);
    const st = scroller(w).scrollTop;
    expect(Math.abs(rowTopOfFile(w, nearest) - st - screenY)).toBeLessThanOrEqual(2);
    w.unmount();
  });

  it('keyboard: Enter and Space activate a tile to open viewer; contextmenu emits right-click', async () => {
    twoMonths();
    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();
    const tile = w.get('[data-file-id="f1"]');
    expect(tile.attributes('tabindex')).toBe('0');
    expect(tile.attributes('role')).toBe('button');
    expect(tile.attributes('aria-label')).toContain('p1.jpg');
    await tile.trigger('keydown.enter');
    expect((w.emitted('activate')![0]![0] as FeedItem).fileId).toBe('f1');
    await tile.trigger('keydown.space');
    expect((w.emitted('activate')![1]![0] as FeedItem).fileId).toBe('f1');
    await tile.trigger('contextmenu');
    expect((w.emitted('contextmenu')![0]![1] as FeedItem).fileId).toBe('f1');
    expect(w.get('[data-testid="group-pick"]').attributes('aria-label')).toContain('Октябрь 2026');
    w.unmount();
  });

  it('does not fetch folder names in mock mode', async () => {
    isMockMode.mockReturnValue(true);
    summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 1 }] });
    itemsMock.mockResolvedValue({ items: [mkItem(0, { folderId: 'fold1' })], nextCursor: null });
    const Feed = await load();
    const w = mountFeed(Feed, { captionOnTile: ['folder'] });
    await settle();
    expect(getFolderMock).not.toHaveBeenCalled();
    w.unmount();
  });

  it('patchItem updates the heart without reloading; refresh refetches the summary', async () => {
    twoMonths();
    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();
    expect(w.find('[data-file-id="f1"] .pf-fav').exists()).toBe(false);
    const api = w.vm as unknown as {
      patchItem(id: string, p: { favorite?: boolean; albumIds?: string[] }): void;
      refresh(): Promise<void>;
      orderedItems(): FeedItem[];
    };
    api.patchItem('f1', { favorite: true });
    await settle();
    expect(w.find('[data-file-id="f1"] .pf-fav').exists()).toBe(true);
    expect(api.orderedItems().find((i) => i.fileId === 'f1')?.favorite).toBe(true);
    expect(summaryMock).toHaveBeenCalledTimes(1);
    await api.refresh();
    await settle();
    expect(summaryMock).toHaveBeenCalledTimes(2);
    w.unmount();
  });

  it('collapsed share block still fetches page 2 when group has more items', async () => {
    summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 202 }] });
    const sharedChunk = Array.from({ length: 200 }, (_, i) =>
      mkItem(i, { share: { rootFolderId: 'sh1', rootName: 'Отпуск', ownerId: 'u2', ownerName: 'Аня' } }),
    );
    itemsAtMock.mockImplementation(async (_p, _g, _s, offset) => ({
      items: offset === 0 ? sharedChunk : [mkItem(200), mkItem(201)],
    }));

    const { usePhotosView } = await import('./usePhotosView');
    usePhotosView().toggleShareCollapsed('2026-10||sh1');

    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();

    expect(itemsAtMock).toHaveBeenCalledTimes(2);
    expect(w.find('[data-file-id="f0"]').exists()).toBe(false);
    expect(w.find('[data-file-id="f200"]').exists()).toBe(true);
    w.unmount();
  });

  it('onThumbError invalidates cached token and retries once before placeholder', async () => {
    vi.useFakeTimers();
    try {
      summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 1 }] });
      itemsAtMock.mockResolvedValue({ items: [mkItem(0)] });
      renditionMock
        .mockResolvedValueOnce('blob:h0-stale')
        .mockResolvedValueOnce('blob:h0-fresh');

      const Feed = await load();
      const w = mountFeed(Feed);
      await settle();

      await w.get('[data-file-id="f0"] img').trigger('error');
      await settle();
      expect(invalidateMock).toHaveBeenCalledWith('h0');

      vi.advanceTimersByTime(1000);
      await settle();
      expect(w.get('[data-file-id="f0"] img').attributes('src')).toBe('blob:h0-fresh');

      await w.get('[data-file-id="f0"] img').trigger('error');
      await settle();
      expect(w.find('[data-file-id="f0"] img').exists()).toBe(false);
      expect(invalidateMock).toHaveBeenCalledTimes(1);
      w.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('loadMore loads the next page of a paged group, then the next unloaded group', async () => {
    const octChunk0 = Array.from({ length: 200 }, (_, i) => mkItem(i));
    summaryMock.mockResolvedValue({
      groups: [
        { key: '2026-10', count: 201 },
        { key: '2026-09', count: 1 },
      ],
    });
    itemsAtMock.mockImplementation(async (_p, g, _s, offset) => {
      if (g === '2026-10') {
        return { items: offset === 0 ? octChunk0 : [mkItem(200)] };
      }
      return {
        items: [mkItem(201, { localTakenAt: '2026-09-10T10:00:00.000Z', takenAt: '2026-09-10T10:00:00.000Z' })],
      };
    });

    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();
    const api = w.vm as unknown as {
      orderedItems(): FeedItem[];
      loadMore(): Promise<boolean>;
    };
    expect(api.orderedItems()).toHaveLength(200);

    expect(await api.loadMore()).toBe(true);
    expect(api.orderedItems()).toHaveLength(201);
    expect(api.orderedItems()[200]!.fileId).toBe('f200');

    expect(await api.loadMore()).toBe(true);
    expect(api.orderedItems()).toHaveLength(202);
    expect(api.orderedItems()[201]!.fileId).toBe('f201');

    expect(await api.loadMore()).toBe(false);
    w.unmount();
  });

  it('stops pointerdown propagation on .pf-scroller when starting marquee selection', async () => {
    twoMonths();
    const Feed = await load();
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const parentPointerDown = vi.fn();
    parent.addEventListener('pointerdown', parentPointerDown);

    const w = mount(Feed, {
      props: {
        params: params(),
        captionOnTile: [],
        tile: 'm',
        selected: new Set<string>(),
        current: null,
      },
      attachTo: parent,
    });
    await settle();

    const sc = w.get('.pf-scroller').element as HTMLElement;
    sc.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true, cancelable: true }));
    window.dispatchEvent(new MouseEvent('pointerup'));
    expect(parentPointerDown).not.toHaveBeenCalled();

    w.unmount();
  });

  it('B-024: renders .pf-stick as direct child of .pf outside .pf-scroller and computes stuck/offset accurately for headroomHidden=false (stickY=50) and headroomHidden=true (stickY=0)', async () => {
    const oct = Array.from({ length: 24 }, (_, i) => mkItem(i));
    const sep = Array.from({ length: 12 }, (_, i) =>
      mkItem(100 + i, { localTakenAt: '2026-09-10T10:00:00.000Z', takenAt: '2026-09-10T10:00:00.000Z' }),
    );
    summaryMock.mockResolvedValue({
      groups: [
        { key: '2026-10', count: 24 },
        { key: '2026-09', count: 12 },
      ],
    });
    itemsMock.mockImplementation(async (_p, g) => ({ items: g === '2026-10' ? oct : sep, nextCursor: null }));

    const Feed = await load();
    const w = mountFeed(Feed, { headroomHidden: false });
    await settle();

    // At st = 0 with headroomHidden=false, first h1 sits flush at y=50px, so sticky-head is not shown
    expect(w.find('[data-testid="sticky-head"]').exists()).toBe(false);

    // At st = 10 with headroomHidden=false (stickY=50), sticky-head mounts as direct child of .pf (outside .pf-scroller)
    await scrollTo(w, 10);
    const stickEl = w.get('[data-testid="sticky-head"]').element as HTMLElement;
    expect(stickEl.parentElement).toBe(w.get('[data-testid="photos-feed"]').element);
    expect(w.get('.pf-scroller').element.contains(stickEl)).toBe(false);
    expect(stickEl.textContent).toContain('Октябрь 2026');
    expect((w.get('.pf-stick-inner').element as HTMLElement).style.transform).toBe('translateY(0px)');

    // Find second group header top
    await scrollTo(w, 800);
    const sepRow = w.findAll('.pf-row[data-kind="tiles"]').find((r) => r.attributes('data-group') === '2026-09');
    expect(sepRow).toBeTruthy();
    const sepTop = parseFloat((sepRow!.element as HTMLElement).style.top);
    expect(sepTop).toBeGreaterThan(100);

    // Approaching sepTop with headroomHidden=false (stickY=50): threshold = st = sepTop - 20 -> offset = -28px
    await scrollTo(w, sepTop - 20);
    expect(w.get('[data-testid="sticky-head"]').text()).toContain('Октябрь 2026');
    expect((w.get('.pf-stick-inner').element as HTMLElement).style.transform).toBe('translateY(-28px)');

    // Just past sepTop with headroomHidden=false: sticky-head switches to Сентябрь 2026 with offset 0
    await scrollTo(w, sepTop + 1);
    expect(w.get('[data-testid="sticky-head"]').text()).toContain('Сентябрь 2026');
    expect((w.get('.pf-stick-inner').element as HTMLElement).style.transform).toBe('translateY(0px)');

    // Now switch to headroomHidden=true (stickY=0, threshold = st - 50)
    await w.setProps({ headroomHidden: true });
    await settle();

    // At st = 40 (<= 50), list[0] is still on screen at y = 50 - 40 = 10 >= 0 -> no sticky-head
    await scrollTo(w, 40);
    expect(w.find('[data-testid="sticky-head"]').exists()).toBe(false);

    // At st = 60 (> 50), list[0] passed y = 0 -> sticky-head shows Октябрь 2026 at offset 0
    await scrollTo(w, 60);
    expect(w.get('[data-testid="sticky-head"]').text()).toContain('Октябрь 2026');
    expect((w.get('.pf-stick-inner').element as HTMLElement).style.transform).toBe('translateY(0px)');

    // At st = sepTop + 30 -> threshold = sepTop - 20 -> nextScreenY = 20 -> offset = -28px (no 50px premature push!)
    await scrollTo(w, sepTop + 30);
    expect(w.get('[data-testid="sticky-head"]').text()).toContain('Октябрь 2026');
    expect((w.get('.pf-stick-inner').element as HTMLElement).style.transform).toBe('translateY(-28px)');

    // At st = sepTop + 51 -> threshold = sepTop + 1 -> sticky-head switches to Сентябрь 2026 at offset 0
    await scrollTo(w, sepTop + 51);
    expect(w.get('[data-testid="sticky-head"]').text()).toContain('Сентябрь 2026');
    expect((w.get('.pf-stick-inner').element as HTMLElement).style.transform).toBe('translateY(0px)');

    w.unmount();
  });

  it('supports two consecutive marquee drags starting below photos (1-item & multi-item), prevents native text selection, deduplicates emits, and suppresses dragstart', async () => {
    twoMonths();
    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();

    const sc = scroller(w);
    const removeAllRanges = vi.fn();
    const getSelectionSpy = vi.spyOn(window, 'getSelection').mockReturnValue({
      removeAllRanges,
    } as unknown as Selection);
    const captureSpy = vi.fn();
    (sc as unknown as { setPointerCapture?: (id: number) => void }).setPointerCapture = captureSpy;

    // Position two tiles in the top area; drags start well below layout.totalHeight (y = 520)
    const t0 = w.get('[data-file-id="f0"]').element as HTMLElement;
    const t1 = w.get('[data-file-id="f1"]').element as HTMLElement;
    t0.getBoundingClientRect = () =>
      ({ left: 10, top: 60, right: 110, bottom: 160, width: 100, height: 100, x: 10, y: 60, toJSON() {} }) as DOMRect;
    t1.getBoundingClientRect = () =>
      ({ left: 120, top: 60, right: 220, bottom: 160, width: 100, height: 100, x: 120, y: 60, toJSON() {} }) as DOMRect;

    // Drag 1: starts below photos -> selects 1 photo (f0)
    const down1 = new MouseEvent('pointerdown', { button: 0, clientX: 50, clientY: 520, bubbles: true, cancelable: true });
    sc.dispatchEvent(down1);
    expect(down1.defaultPrevented).toBe(true);
    expect(removeAllRanges).toHaveBeenCalled();

    // Move multiple times over f0 -> deduplicated to a single emit(['f0'])
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 60, clientY: 120, bubbles: true }));
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 65, clientY: 115, bubbles: true }));
    await settle();
    expect(w.get('[data-testid="photos-feed"]').classes()).toContain('is-marquee');
    expect(w.find('[data-testid="gallery-marquee"]').exists()).toBe(true);
    expect(captureSpy).toHaveBeenCalledTimes(1);
    expect(w.emitted('set-selection')).toEqual([[['f0']]]);

    // Tile dragstart while marquee is active is suppressed
    const dragEvt = new Event('dragstart', { bubbles: true, cancelable: true });
    t0.dispatchEvent(dragEvt);
    expect(dragEvt.defaultPrevented).toBe(true);

    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 65, clientY: 115, bubbles: true }));
    await settle();
    expect(w.get('[data-testid="photos-feed"]').classes()).not.toContain('is-marquee');
    expect(w.find('[data-testid="gallery-marquee"]').exists()).toBe(false);

    // Apply parent selection of 1 item -> immediately visible with green checkmark
    await w.setProps({ selected: new Set(['f0']) });
    expect(w.get('[data-file-id="f0"]').classes()).toContain('is-checked');
    expect(w.find('[data-testid="tile-check"]').exists()).toBe(true);

    // Drag 2 (consecutive): starts below photos again -> selects both f0 and f1
    const down2 = new MouseEvent('pointerdown', { button: 0, clientX: 20, clientY: 540, bubbles: true, cancelable: true });
    sc.dispatchEvent(down2);
    expect(down2.defaultPrevented).toBe(true);

    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 200, clientY: 80, bubbles: true }));
    await settle();
    expect(w.find('[data-testid="gallery-marquee"]').exists()).toBe(true);
    const emits = w.emitted('set-selection')!;
    expect(emits[emits.length - 1]).toEqual([['f0', 'f1']]);

    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 200, clientY: 80, bubbles: true }));
    await settle();
    expect(w.find('[data-testid="gallery-marquee"]').exists()).toBe(false);

    getSelectionSpy.mockRestore();
    w.unmount();
  });

  it('renders externalItems client-side (Yandex mode) with previewSrc, noReferrer, client grouping/sorting/filtering, and natural aspect ratio on load', async () => {
    const Feed = await load();
    const extItems = [
      {
        ...mkItem(1, {
          fileId: 'yd:/Фото/img1.jpg',
          hash: 'yd1',
          name: 'img1.jpg',
          processed: false,
          folderId: '/Фото',
          width: null,
          height: null,
          bytes: 5_000_000,
          localTakenAt: '2026-10-15T10:00:00.000Z',
          takenAt: '2026-10-15T10:00:00.000Z',
        }),
        previewSrc: 'https://hub.example/api/yandex-disk/preview?path=/Фото/img1.jpg',
        noReferrer: true,
      },
      {
        ...mkItem(2, {
          fileId: 'yd:/Видео/clip.mp4',
          hash: 'yd2',
          name: 'clip.mp4',
          mime: 'video/mp4',
          kind: 'video',
          folderId: '/Видео',
          width: null,
          height: null,
          bytes: 60_000_000,
          localTakenAt: '2025-08-03T10:00:00.000Z',
          takenAt: '2025-08-03T10:00:00.000Z',
        }),
        previewSrc: 'https://hub.example/api/yandex-disk/preview?path=/Видео/clip.mp4',
        noReferrer: true,
      },
    ];

    const w = mountFeed(Feed, {
      externalItems: extItems,
      externalLoading: false,
      aspectMode: 'ratio',
      params: params({ period: 'year', levels: ['date'], sort: [{ key: 'date', desc: true }] }),
    });
    await settle();

    // No hub photosApi / renditionUrl calls in external mode
    expect(summaryMock).not.toHaveBeenCalled();
    expect(itemsMock).not.toHaveBeenCalled();
    expect(renditionMock).not.toHaveBeenCalled();

    const titles = w.findAll('.pgh-title').map((n) => n.text());
    expect(titles).toEqual(['2026', '2025']);

    const img1 = w.get('[data-file-id="yd:/Фото/img1.jpg"] img');
    expect(img1.attributes('src')).toContain('/api/yandex-disk/preview?path=/Фото/img1.jpg');
    expect(img1.attributes('referrerpolicy')).toBe('no-referrer');
    // Favorites heart button is enabled on external (Yandex) tiles and emits toggle-favorite
    const extFavBtn = w.get('[data-file-id="yd:/Фото/img1.jpg"] .pf-fav-btn');
    await extFavBtn.trigger('click');
    expect((w.emitted('toggle-favorite')?.[0]?.[0] as FeedItem | undefined)?.fileId).toBe('yd:/Фото/img1.jpg');

    // B-048: unknown dimensions use stable 4:3 aspect ratio and NEVER relayout on load
    const tileEl = w.get('[data-file-id="yd:/Фото/img1.jpg"]').element as HTMLElement;
    const beforeW = parseFloat(tileEl.style.width);
    const beforeH = parseFloat(tileEl.style.height);
    expect(beforeW / beforeH).toBeCloseTo(4 / 3, 1);

    const imgEl = img1.element as HTMLImageElement;
    Object.defineProperty(imgEl, 'naturalWidth', { configurable: true, value: 1600 });
    Object.defineProperty(imgEl, 'naturalHeight', { configurable: true, value: 800 });
    await img1.trigger('load');
    await settle();

    expect(parseFloat(tileEl.style.width)).toBeCloseTo(beforeW, 3);
    expect(parseFloat(tileEl.style.height)).toBeCloseTo(beforeH, 3);
    expect(img1.classes()).toContain('is-loaded');
    const orderedAfterLoad = (w.vm as unknown as { orderedItems: () => Array<{ fileId: string; processed: boolean }> }).orderedItems();
    expect(orderedAfterLoad.find((i) => i.fileId === 'yd:/Фото/img1.jpg')?.processed).toBe(false);

    // Filter to video only
    await w.setProps({
      params: params({ period: 'year', levels: ['date'], filter: 'video', sort: [{ key: 'date', desc: true }] }),
    });
    await settle();
    expect(w.findAll('.pf-tile')).toHaveLength(1);
    expect(w.get('.pf-tile').attributes('data-file-id')).toBe('yd:/Видео/clip.mp4');

    // Group by folder
    await w.setProps({
      params: params({ period: 'month', levels: ['folder'], filter: 'all', sort: [{ key: 'folder', desc: false }] }),
    });
    await settle();
    expect(w.findAll('.pgh-title').map((n) => n.text())).toEqual(['Видео', 'Фото']);

    w.unmount();
  });

  it('yandexDisk.listMedia falls back to bounded BFS walk via yandexDisk.list and filters media items', async () => {
    const { yandexDisk } = await import('../../api/yandexDisk');
    const listSpy = vi.spyOn(yandexDisk, 'list').mockImplementation(async (dirPath: string) => {
      if (dirPath === '/') {
        return {
          item: { path: '/', name: '', type: 'dir', size: null, mime: null, mediaType: null, md5: null, createdAt: null, modifiedAt: null, publicUrl: null, previewUrl: null },
          items: [
            { path: '/Фото', name: 'Фото', type: 'dir', size: null, mime: null, mediaType: null, md5: null, createdAt: null, modifiedAt: null, publicUrl: null, previewUrl: null },
            { path: '/notes.txt', name: 'notes.txt', type: 'file', size: 100, mime: 'text/plain', mediaType: 'document', md5: null, createdAt: null, modifiedAt: null, publicUrl: null, previewUrl: null },
            { path: '/root.jpg', name: 'root.jpg', type: 'file', size: 2048, mime: 'image/jpeg', mediaType: 'image', md5: null, createdAt: null, modifiedAt: null, publicUrl: null, previewUrl: '/api/yandex-disk/preview?path=/root.jpg' },
          ],
          total: 3,
          offset: 0,
          limit: 200,
        };
      }
      return {
        item: { path: '/Фото', name: 'Фото', type: 'dir', size: null, mime: null, mediaType: null, md5: null, createdAt: null, modifiedAt: null, publicUrl: null, previewUrl: null },
        items: [
          { path: '/Фото/clip.mp4', name: 'clip.mp4', type: 'file', size: 9000, mime: 'video/mp4', mediaType: 'video', md5: null, createdAt: null, modifiedAt: null, publicUrl: null, previewUrl: '/api/yandex-disk/preview?path=/Фото/clip.mp4' },
        ],
        total: 1,
        offset: 0,
        limit: 200,
      };
    });

    const media = await yandexDisk.listMedia('/');
    expect(media.map((m) => m.path)).toEqual(['/root.jpg', '/Фото/clip.mp4']);
    expect(listSpy).toHaveBeenCalledWith('/', expect.objectContaining({ limit: 200, previewSize: 'M' }));
    expect(listSpy).toHaveBeenCalledWith('/Фото', expect.objectContaining({ limit: 200, previewSize: 'M' }));

    const ac = new AbortController();
    ac.abort();
    await expect(yandexDisk.listMedia('/', { signal: ac.signal })).rejects.toMatchObject({ name: 'AbortError' });
    listSpy.mockRestore();
  });

  it('keeps the hub’s owner groups and puts extra Yandex files under their owner', async () => {
    localStorage.setItem('currentUser', JSON.stringify({ id: 'me', email: 'me@x.test', name: 'Я' }));
    const owner = (id: string, name: string) => ({ id, name, me: id === 'me' });
    summaryMock.mockResolvedValue({
      groups: [
        { key: 'me', count: 1, owner: owner('me', 'Я'), segments: [{ key: 'own', count: 1 }] },
        {
          key: 'u2',
          count: 1,
          owner: owner('u2', 'Аня'),
          segments: [{ key: 'r', count: 1, share: { rootFolderId: 'r', rootName: 'Отпуск', ownerId: 'u2', ownerName: 'Аня' } }],
        },
      ],
    });
    itemsMock.mockImplementation(async (_p, g) => ({ items: [mkItem(g === 'me' ? 1 : 2, { ownerId: g })], nextCursor: null }));

    const Feed = await load();
    const w = mountFeed(Feed, { params: params({ sort: [{ key: 'owner', desc: false }], levels: ['owner'] }) });
    await settle();
    await w.setProps({
      supplementaryItems: [
        mkItem(3, { fileId: 'yandex:/mine.jpg', ownerId: 'me', ownerName: 'Я' }),
        mkItem(4, { fileId: 'yandex:/anya.jpg', ownerId: 'u2', ownerName: 'Аня' }),
        mkItem(5, { fileId: 'yandex:/boris.jpg', ownerId: 'u3', ownerName: 'Борис' }),
      ],
    });
    await settle();

    expect(w.findAll('.pgh-title').map((n) => n.text())).toEqual(['Вы', 'Аня', 'Борис']);
    expect((w.vm as unknown as { orderedItems: () => FeedItem[] }).orderedItems().map((i) => i.fileId))
      .toEqual(['f1', 'yandex:/mine.jpg', 'f2', 'yandex:/anya.jpg', 'yandex:/boris.jpg']);
    // The owner's name heads the group: no «folder — owner» sub-header under it.
    expect(w.find('.pf-share-owner').exists()).toBe(false);
  });

  it('merges supplementaryItems alongside Q Space photosApi feed, populates Yandex folder names without driveApi.getFolder, and reacts without refetching Q Space', async () => {
    const qOct = [
      mkItem(1, {
        fileId: 'q1',
        name: 'q_oct.jpg',
        localTakenAt: '2026-10-10T10:00:00.000Z',
        takenAt: '2026-10-10T10:00:00.000Z',
        folderId: 'qfold1',
      }),
    ];
    summaryMock.mockResolvedValue({
      groups: [{ key: '2026-10', count: 1 }],
    });
    itemsMock.mockImplementation(async (_p, g) => ({
      items: g === '2026-10' ? qOct : [],
      nextCursor: null,
    }));

    const yOct = {
      ...mkItem(2, {
        fileId: 'yandex:/Путешествия/Горы/y_oct.jpg',
        hash: 'y-oct',
        name: 'y_oct.jpg',
        processed: false,
        folderId: '/Путешествия/Горы',
        favorite: true,
        localTakenAt: '2026-10-20T10:00:00.000Z',
        takenAt: '2026-10-20T10:00:00.000Z',
      }),
      previewSrc: 'https://hub.example/api/yandex-disk/preview?path=/Путешествия/Горы/y_oct.jpg',
      noReferrer: true,
    };
    const yNov = {
      ...mkItem(3, {
        fileId: 'yandex:/y_nov.mp4',
        hash: 'y-nov',
        name: 'y_nov.mp4',
        mime: 'video/mp4',
        kind: 'video',
        processed: false,
        folderId: '/',
        favorite: false,
        localTakenAt: '2026-11-05T10:00:00.000Z',
        takenAt: '2026-11-05T10:00:00.000Z',
      }),
      previewSrc: 'https://hub.example/api/yandex-disk/preview?path=/y_nov.mp4',
      noReferrer: true,
    };

    const Feed = await load();
    const w = mountFeed(Feed, {
      captionOnTile: ['folder'],
      supplementaryItems: [],
    });
    await settle();
    expect(summaryMock).toHaveBeenCalledTimes(1);
    expect(itemsMock).toHaveBeenCalledTimes(1);
    expect(w.findAll('.pf-tile')).toHaveLength(1);

    // Late arrival of Yandex supplementaryItems merges reactively without re-fetching photosApi!
    await w.setProps({ supplementaryItems: [yOct, yNov] });
    await settle();

    expect(summaryMock).toHaveBeenCalledTimes(1);
    // itemsMock was NEVER called for supplementary-only '2026-11' group
    expect(itemsMock).toHaveBeenCalledTimes(1);
    expect(itemsMock).toHaveBeenCalledWith(expect.anything(), '2026-10', null, null, 200);

    // Merged group headers sorted descending: Nov 2026 (supplementary-only), Oct 2026 (merged)
    const titles = w.findAll('.pgh-title').map((n) => n.text());
    expect(titles).toEqual(['Ноябрь 2026', 'Октябрь 2026']);

    // Ordered items: yNov (Nov 5), yOct (Oct 20), q1 (Oct 10)
    const ordered = (w.vm as unknown as { orderedItems: () => FeedItem[] }).orderedItems();
    expect(ordered.map((i) => i.fileId)).toEqual([
      'yandex:/y_nov.mp4',
      'yandex:/Путешествия/Горы/y_oct.jpg',
      'q1',
    ]);

    // Yandex folder captions resolved locally without calling driveApi.getFolder('/...')
    expect(w.get('[data-file-id="yandex:/y_nov.mp4"] .pf-cap').text()).toContain('Яндекс Диск');
    expect(w.get('[data-file-id="yandex:/Путешествия/Горы/y_oct.jpg"] .pf-cap').text()).toContain('Горы');
    expect(getFolderMock).toHaveBeenCalledWith('qfold1');
    expect(getFolderMock).not.toHaveBeenCalledWith('/');
    expect(getFolderMock).not.toHaveBeenCalledWith('/Путешествия/Горы');

    // Favorite heart works on Yandex tile in mixed feed
    await w.get('[data-file-id="yandex:/Путешествия/Горы/y_oct.jpg"] .pf-fav-btn').trigger('click');
    expect((w.emitted('toggle-favorite')?.[0]?.[0] as FeedItem | undefined)?.fileId).toBe(
      'yandex:/Путешествия/Горы/y_oct.jpg',
    );

    // Filter to fav: only favorite supplementary item survives alongside empty Q Space summary
    summaryMock.mockResolvedValue({ groups: [] });
    await w.setProps({ params: params({ filter: 'fav' }) });
    await settle();
    expect(w.findAll('.pf-tile').map((t) => t.attributes('data-file-id'))).toEqual([
      'yandex:/Путешествия/Горы/y_oct.jpg',
    ]);

    // Filter to video: only video supplementary item survives
    await w.setProps({ params: params({ filter: 'video' }) });
    await settle();
    expect(w.findAll('.pf-tile').map((t) => t.attributes('data-file-id'))).toEqual([
      'yandex:/y_nov.mp4',
    ]);

    // recentLimit caps mixed items in group display order
    summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 1 }] });
    await w.setProps({ params: params({ filter: 'all' }), recentLimit: 2 });
    await settle();
    const limited = (w.vm as unknown as { orderedItems: () => FeedItem[] }).orderedItems();
    expect(limited.map((i) => i.fileId)).toEqual([
      'yandex:/y_nov.mp4',
      'yandex:/Путешествия/Горы/y_oct.jpg',
    ]);

    w.unmount();
  });

  it('useYandexMediaLibrary caches listMedia with TTL, dedupes in-flight loads, and reacts to explorer favorites', async () => {
    const clientMod = await import('../../api/client');
    const ydApiMod = await import('../../api/yandexDisk');
    const ydStatusMod = await import('../../composables/useYandexDisk');
    const prefsMod = await import('../../composables/useExplorerLayoutPrefs');
    const libMod = await import('../../composables/useYandexMediaLibrary');

    prefsMod.resetExplorerLayoutPrefs(true);
    ydStatusMod.resetYandexDiskStatus();
    libMod.resetYandexMediaLibraryForTests();

    const authSpy = vi.spyOn(clientMod, 'isAuthenticated').mockReturnValue(true);
    const statusSpy = vi.spyOn(ydApiMod.yandexDisk, 'status').mockResolvedValue({
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'user',
      displayName: 'User',
    });
    const listMediaSpy = vi.spyOn(ydApiMod.yandexDisk, 'listMedia').mockResolvedValue([
      {
        path: '/Отпуск/sea.jpg',
        name: 'sea.jpg',
        type: 'file',
        size: 12345,
        mime: 'image/jpeg',
        mediaType: 'image',
        md5: 'abc123',
        createdAt: '2026-07-01T10:00:00.000Z',
        modifiedAt: '2026-07-02T10:00:00.000Z',
        publicUrl: null,
        previewUrl: '/api/yandex-disk/preview?path=/Отпуск/sea.jpg',
      },
    ]);

    const lib = libMod.useYandexMediaLibrary();
    // Concurrent ensureLoaded calls share a single in-flight listMedia('/') call
    const [a, b] = await Promise.all([lib.ensureLoaded(), lib.ensureLoaded()]);
    expect(statusSpy).toHaveBeenCalledTimes(1);
    expect(listMediaSpy).toHaveBeenCalledTimes(1);
    expect(listMediaSpy).toHaveBeenCalledWith('/', expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(lib.items.value[0]).toMatchObject({
      fileId: 'yandex:/Отпуск/sea.jpg',
      hash: 'abc123',
      name: 'sea.jpg',
      kind: 'photo',
      folderId: '/Отпуск',
      noReferrer: true,
      sizeBytes: 12345,
      mimeType: 'image/jpeg',
      favorite: false,
    });

    // Cached within 60s TTL
    await lib.ensureLoaded();
    expect(listMediaSpy).toHaveBeenCalledTimes(1);

    // Favorite updates reactively from useExplorerLayoutPrefs
    prefsMod.useExplorerLayoutPrefs().toggleFavorite('yandex:/Отпуск/sea.jpg');
    expect(lib.items.value[0]?.favorite).toBe(true);

    // Invalidating cache forces next ensureLoaded to refetch
    libMod.invalidateYandexMediaLibrary();
    await lib.ensureLoaded();
    expect(listMediaSpy).toHaveBeenCalledTimes(2);

    // Disconnected status empties items immediately
    ydStatusMod.useYandexDisk().status.value = {
      enabled: true,
      connected: false,
      reconnectRequired: false,
      login: null,
      displayName: null,
    };
    expect(lib.items.value).toEqual([]);

    authSpy.mockRestore();
    statusSpy.mockRestore();
    listMediaSpy.mockRestore();
    libMod.resetYandexMediaLibraryForTests();
    ydStatusMod.resetYandexDiskStatus();
    prefsMod.resetExplorerLayoutPrefs(true);
  });

  it('Batch9 B-039: PhotosFeed preserves scroll position when externalItems pages append, emits reach-end near bottom, renders loading indicator, and resets scroll on externalFeedKey change', async () => {
    const mkYandexFeedItem = (idx: number): FeedItem & { previewSrc: string; noReferrer: boolean } => ({
      fileId: `yandex:/Фотокамера/p${idx}.jpg`,
      hash: `ym-${idx}`,
      name: `p${idx}.jpg`,
      mime: 'image/jpeg',
      kind: 'photo',
      processed: false,
      takenAt: `2026-10-${String(Math.max(1, 28 - (idx % 25))).padStart(2, '0')}T10:00:00.000Z`,
      localTakenAt: `2026-10-${String(Math.max(1, 28 - (idx % 25))).padStart(2, '0')}T10:00:00.000Z`,
      width: 1200,
      height: 800,
      durationSec: null,
      bytes: 2048,
      folderId: '/Фотокамера',
      favorite: false,
      albumIds: [],
      thumbhash: null,
      share: null,
      previewSrc: `/api/yandex-disk/preview?path=/Фотокамера/p${idx}.jpg`,
      noReferrer: true,
    });

    const Feed = await load();
    const page1 = Array.from({ length: 40 }, (_, i) => mkYandexFeedItem(i + 1));
    const page2 = Array.from({ length: 20 }, (_, i) => mkYandexFeedItem(i + 41));

    const w = mountFeed(Feed, {
      externalItems: page1,
      externalHasMore: true,
      externalLoadingMore: false,
      externalFeedKey: '/Фотокамера',
    });
    await flushPromises();

    const scrollerEl = w.get('.pf-scroller').element as HTMLElement;
    const sizerEl = w.get('.pf-sizer').element as HTMLElement;
    const totalH1 = Number.parseFloat(sizerEl.style.height);
    expect(totalH1).toBeGreaterThan(800);

    // Scroll down near the bottom to trigger reach-end
    const targetScroll = Math.max(400, totalH1 - 900);
    scrollerEl.scrollTop = targetScroll;
    await w.get('.pf-scroller').trigger('scroll');
    await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    await flushPromises();
    expect(w.emitted('reach-end')?.length).toBe(1);

    // While externalLoadingMore is true: glass pill renders and scroll does not spam reach-end
    await w.setProps({ externalLoadingMore: true });
    await flushPromises();
    expect(w.find('[data-testid="photos-loading-more"]').exists()).toBe(true);
    await w.get('.pf-scroller').trigger('scroll');
    expect(w.emitted('reach-end')?.length).toBe(1);

    // Append page 2 under the same externalFeedKey -> scrollTop MUST NOT reset to 0!
    await w.setProps({
      externalItems: [...page1, ...page2],
      externalLoadingMore: false,
      externalHasMore: false,
    });
    await flushPromises();
    expect(w.find('[data-testid="photos-loading-more"]').exists()).toBe(false);
    expect(scrollerEl.scrollTop).toBeGreaterThan(0);
    expect(Number.parseFloat(sizerEl.style.height)).toBeGreaterThan(totalH1);

    // Dragging a Yandex tile populates kind: 'yandex-file' and exact path on GroupDragEntry
    const { useExplorerGroupDnd, resetExplorerGroupDnd } = await import('../../composables/useExplorerGroupDnd');
    resetExplorerGroupDnd();
    const firstTile = w.find('[data-file-id^="yandex:"]');
    expect(firstTile.exists()).toBe(true);
    const tileFileId = firstTile.attributes('data-file-id')!;
    await firstTile.trigger('dragstart');
    const dragPayload = useExplorerGroupDnd().activeDrag.value;
    expect(dragPayload?.items[0]).toMatchObject({
      kind: 'yandex-file',
      path: tileFileId.slice('yandex:'.length),
      id: tileFileId,
    });
    resetExplorerGroupDnd();

    // Switching externalFeedKey to another folder resets scrollTop to 0
    await w.setProps({
      externalFeedKey: '/Общая',
      externalItems: [mkYandexFeedItem(99)],
    });
    await flushPromises();
    expect(scrollerEl.scrollTop).toBe(0);

    // Exiting Yandex external mode back to Q Space (externalItems: null) clears stale Yandex rows and resets scrollTop to 0
    summaryMock.mockResolvedValueOnce({ groups: [{ key: '2026-10', count: 1 }] });
    itemsMock.mockResolvedValueOnce({ items: [mkItem(0)], nextCursor: null });
    scrollerEl.scrollTop = 300;
    await w.get('.pf-scroller').trigger('scroll');
    await w.setProps({
      externalItems: null,
      externalFeedKey: null,
      externalHasMore: false,
      externalLoadingMore: false,
    });
    await flushPromises();
    expect(scrollerEl.scrollTop).toBe(0);
    expect(w.find('[data-file-id^="yandex:"]').exists()).toBe(false);
    expect(w.find('[data-file-id="f0"]').exists()).toBe(true);
    w.unmount();

    // Empty page 1 with externalHasMore=true (deeply nested folder hitting MAX_EMPTY_HOPS) still emits reach-end instead of stalling
    const wEmpty = mountFeed(Feed, {
      externalItems: [],
      externalLoading: false,
      externalHasMore: true,
      externalLoadingMore: false,
      externalFeedKey: '/DeepNested',
    });
    await flushPromises();
    expect(wEmpty.emitted('reach-end')?.length).toBe(1);
    expect(wEmpty.find('.pf-state').exists()).toBe(false);
    wEmpty.unmount();
  });

  it('Batch9 B-039: useYandexMediaLibrary loads page 1 via listMediaPage and appends page 2 via loadMore()', async () => {
    const clientMod = await import('../../api/client');
    const ydApiMod = await import('../../api/yandexDisk');
    const ydStatusMod = await import('../../composables/useYandexDisk');
    const libMod = await import('../../composables/useYandexMediaLibrary');

    ydStatusMod.resetYandexDiskStatus();
    libMod.resetYandexMediaLibraryForTests();

    const authSpy = vi.spyOn(clientMod, 'isAuthenticated').mockReturnValue(true);
    const statusSpy = vi.spyOn(ydApiMod.yandexDisk, 'status').mockResolvedValue({
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'user',
      displayName: 'User',
    });
    const listPageSpy = vi.spyOn(ydApiMod.yandexDisk, 'listMediaPage')
      .mockResolvedValueOnce({
        items: [
          { path: '/Фотокамера/p1.jpg', name: 'p1.jpg', type: 'file', size: 100, mime: 'image/jpeg', mediaType: 'image', md5: 'm1', createdAt: null, modifiedAt: '2026-10-20T10:00:00Z', publicUrl: null, previewUrl: null },
        ],
        offset: 0,
        limit: 120,
        hasMore: true,
        nextCursor: 'cur-2',
      })
      .mockResolvedValueOnce({
        items: [
          { path: '/Фотокамера/p1.jpg', name: 'p1.jpg', type: 'file', size: 100, mime: 'image/jpeg', mediaType: 'image', md5: 'm1', createdAt: null, modifiedAt: '2026-10-20T10:00:00Z', publicUrl: null, previewUrl: null },
          { path: '/Фотокамера/p2.jpg', name: 'p2.jpg', type: 'file', size: 200, mime: 'image/jpeg', mediaType: 'image', md5: 'm2', createdAt: null, modifiedAt: '2026-10-19T10:00:00Z', publicUrl: null, previewUrl: null },
        ],
        offset: 1,
        limit: 120,
        hasMore: false,
        nextCursor: null,
      });

    const lib = libMod.useYandexMediaLibrary();
    await lib.ensureLoaded();
    expect(listPageSpy).toHaveBeenNthCalledWith(
      1,
      '/',
      expect.objectContaining({ limit: 120, signal: expect.any(AbortSignal) }),
    );
    expect(lib.items.value.map((i) => i.yandexPath)).toEqual(['/Фотокамера/p1.jpg']);
    expect(lib.hasMore.value).toBe(true);
    expect(lib.loading.value).toBe(false);

    await lib.loadMore();
    expect(listPageSpy).toHaveBeenNthCalledWith(
      2,
      '/',
      expect.objectContaining({ limit: 120, cursor: 'cur-2', signal: expect.any(AbortSignal) }),
    );
    expect(lib.items.value.map((i) => i.yandexPath)).toEqual(['/Фотокамера/p1.jpg', '/Фотокамера/p2.jpg']);
    expect(lib.hasMore.value).toBe(false);
    expect(lib.loadingMore.value).toBe(false);

    authSpy.mockRestore();
    statusSpy.mockRestore();
    listPageSpy.mockRestore();
    libMod.resetYandexMediaLibraryForTests();
    ydStatusMod.resetYandexDiskStatus();
  });

  it('B-047: sorts parent folders and subfolders strictly contiguously in name and size modes, and renders full slash path in title', async () => {
    const Feed = await load();
    const mkExtFolderItem = (id: number, folderPath: string, bytes: number) => ({
      ...mkItem(id, {
        fileId: `yd:${folderPath}/img-${id}.jpg`,
        hash: `h-${id}`,
        name: `img-${id}.jpg`,
        processed: false,
        folderId: folderPath,
        bytes,
      }),
      previewSrc: `/api/yandex-disk/preview?path=${folderPath}/img-${id}.jpg`,
      noReferrer: true,
    });

    // Root aggregate sizes:
    // - МСТА 2026: 10 MB
    // - ОКО ЗА ОКУ + subfolders: 1 + 2 + 50 + 3 + 4 = 60 MB
    // - Фотокамера: 100 MB
    const extItems = [
      mkExtFolderItem(1, '/Фотокамера', 100_000_000),
      mkExtFolderItem(2, '/ОКО ЗА ОКУ/Финал', 4_000_000),
      mkExtFolderItem(3, '/ОКО ЗА ОКУ/День 1', 50_000_000),
      mkExtFolderItem(4, '/МСТА 2026', 10_000_000),
      mkExtFolderItem(5, '/ОКО ЗА ОКУ/Сплав', 3_000_000),
      mkExtFolderItem(6, '/ОКО ЗА ОКУ', 1_000_000),
      mkExtFolderItem(7, '/ОКО ЗА ОКУ/Аня', 2_000_000),
    ];

    const w = mountFeed(Feed, {
      externalItems: extItems,
      tileHeight: 80,
      params: params({
        levels: ['folder'],
        sort: [{ key: 'folder', desc: false, sub: 'name' }],
      }),
    });
    await settle();

    const expectedAsc = [
      'МСТА 2026',
      'ОКО ЗА ОКУ',
      'ОКО ЗА ОКУ / Аня',
      'ОКО ЗА ОКУ / День 1',
      'ОКО ЗА ОКУ / Сплав',
      'ОКО ЗА ОКУ / Финал',
      'Фотокамера',
    ];
    await scrollTo(w, 80);
    expect(w.findAll('.pgh-title').map((n) => n.text())).toEqual(expectedAsc);
    expect(w.findAll('.pgh-path')).toHaveLength(0);

    // Folder size ascending: root aggregates 10 MB < 60 MB < 100 MB -> identical contiguous hierarchy
    await w.setProps({
      params: params({
        levels: ['folder'],
        sort: [{ key: 'folder', desc: false, sub: 'size' }],
      }),
    });
    await settle();
    await scrollTo(w, 80);
    expect(w.findAll('.pgh-title').map((n) => n.text())).toEqual(expectedAsc);

    // Folder size descending: 100 MB > 60 MB > 10 MB, and ОКО ЗА ОКУ subfolders remain strictly contiguous
    await w.setProps({
      params: params({
        levels: ['folder'],
        sort: [{ key: 'folder', desc: true, sub: 'size' }],
      }),
    });
    await settle();
    await scrollTo(w, 80);
    expect(w.findAll('.pgh-title').map((n) => n.text())).toEqual([
      'Фотокамера',
      'ОКО ЗА ОКУ',
      'ОКО ЗА ОКУ / Аня',
      'ОКО ЗА ОКУ / День 1',
      'ОКО ЗА ОКУ / Сплав',
      'ОКО ЗА ОКУ / Финал',
      'МСТА 2026',
    ]);
    w.unmount();

    // Q Space mode with storageFolders enrichment also keeps subfolders contiguous & displays ОКО ЗА ОКУ / День 1
    const storageFolders = [
      { id: 'f-oko', name: 'ОКО ЗА ОКУ', parentId: null },
      { id: 'f-anya', name: 'Аня', parentId: 'f-oko' },
      { id: 'f-day1', name: 'День 1', parentId: 'f-oko' },
      { id: 'f-splav', name: 'Сплав', parentId: 'f-oko' },
      { id: 'f-final', name: 'Финал', parentId: 'f-oko' },
      { id: 'f-msta', name: 'МСТА 2026', parentId: null },
      { id: 'f-cam', name: 'Фотокамера', parentId: null },
    ];
    summaryMock.mockResolvedValue({
      groups: [
        { key: 'f-cam', count: 1, folder: { name: 'Фотокамера', path: [] } },
        { key: 'f-final', count: 1, folder: { name: 'Финал', path: [] } },
        { key: 'f-day1', count: 1, folder: { name: 'День 1', path: [] } },
        { key: 'f-msta', count: 1, folder: { name: 'МСТА 2026', path: [] } },
        { key: 'f-splav', count: 1, folder: { name: 'Сплав', path: [] } },
        { key: 'f-oko', count: 1, folder: { name: 'ОКО ЗА ОКУ', path: [] } },
        { key: 'f-anya', count: 1, folder: { name: 'Аня', path: [] } },
      ],
    });
    itemsMock.mockResolvedValue({ items: [], nextCursor: null });

    const wq = mountFeed(Feed, {
      storageFolders,
      tileHeight: 80,
      params: params({
        levels: ['folder'],
        sort: [{ key: 'folder', desc: false, sub: 'name' }],
      }),
    });
    await settle();
    await scrollTo(wq, 80);
    expect(wq.findAll('.pgh-title').map((n) => n.text())).toEqual(expectedAsc);
    wq.unmount();
  });

  it('B-048: async img load on 20 unknown-dimension tiles never triggers relayout or changes coordinates, and adds .is-loaded', async () => {
    const Feed = await load();
    const extItems = Array.from({ length: 20 }, (_, i) => ({
      ...mkItem(i, {
        fileId: `yd:/Album/p${i}.jpg`,
        hash: `h-${i}`,
        name: `p${i}.jpg`,
        processed: false,
        width: null,
        height: null,
        folderId: '/Album',
      }),
      previewSrc: `https://cdn.example/thumb/${i}.jpg`,
    }));

    const w = mountFeed(Feed, {
      externalItems: extItems,
      tile: 's',
      aspectMode: 'ratio',
      params: params({ levels: ['date'], sort: [{ key: 'date', desc: true }] }),
    });
    await settle();

    const readCoords = () =>
      w.findAll('.pf-tile').map((tile) => {
        const el = tile.element as HTMLElement;
        const rowEl = el.closest('.pf-row') as HTMLElement;
        return {
          id: tile.attributes('data-file-id'),
          top: rowEl.style.top,
          rowH: rowEl.style.height,
          left: el.style.left,
          width: el.style.width,
          height: el.style.height,
        };
      });

    const before = readCoords();
    expect(before).toHaveLength(20);

    // Scheduler gates up to 6 concurrent imgs at a time; load all batches and verify coordinates never change.
    for (let round = 0; round < 6; round++) {
      const pendingImgs = w.findAll('img.pf-img:not(.is-loaded)');
      if (pendingImgs.length === 0) break;
      expect(pendingImgs.length).toBeLessThanOrEqual(6);
      for (const imgW of pendingImgs) {
        const imgEl = imgW.element as HTMLImageElement;
        Object.defineProperty(imgEl, 'naturalWidth', { configurable: true, value: 1920 });
        Object.defineProperty(imgEl, 'naturalHeight', { configurable: true, value: 1080 });
        await imgW.trigger('load');
      }
      await settle();
    }

    expect(readCoords()).toEqual(before);
    expect(w.findAll('img.pf-img.is-loaded')).toHaveLength(20);
    w.unmount();
  });

  it('B-046: gates /yandex-disk/preview loads to max 6 concurrent slots via thumbScheduler and clears src on switch/unmount', async () => {
    const Feed = await load();
    const extItems = Array.from({ length: 50 }, (_, i) => ({
      ...mkItem(i, {
        fileId: `yd:/Путешествие/p${String(i).padStart(2, '0')}.jpg`,
        hash: `ym-${i}`,
        name: `p${String(i).padStart(2, '0')}.jpg`,
        processed: false,
        width: 1200,
        height: 800,
        folderId: '/Путешествие',
      }),
      previewSrc: `/api/yandex-disk/preview?path=/Путешествие/p${String(i).padStart(2, '0')}.jpg`,
      noReferrer: true,
    }));

    const w = mountFeed(Feed, {
      externalItems: extItems,
      externalFeedKey: '/Путешествие',
      params: params({ levels: ['date'], sort: [{ key: 'date', desc: true }] }),
    });
    await settle();

    const activeImgs = () =>
      w.findAll('img.pf-img:not(.is-loaded)').filter((img) => Boolean(img.attributes('src')));

    // At most 6 concurrent /yandex-disk/preview imgs have src set at once
    const initialActive = activeImgs();
    expect(initialActive.length).toBeLessThanOrEqual(6);
    expect(initialActive.length).toBe(6);

    const visibleTileIdsBefore = w.findAll('.pf-tile').map((t) => t.attributes('data-file-id')!);

    // Scroll down so new tiles enter the viewport
    await scrollTo(w, 600);
    await new Promise((r) => setTimeout(r, 120));
    await settle();
    const visibleTileIdsAfter = w.findAll('.pf-tile').map((t) => t.attributes('data-file-id')!);
    const newlyVisibleIds = visibleTileIdsAfter.filter((id) => !visibleTileIdsBefore.includes(id));
    expect(newlyVisibleIds.length).toBeGreaterThan(0);

    // Complete one active load -> the freed slot picks a visible tile (visibility-first)
    const activeBeforeLoad = activeImgs();
    expect(activeBeforeLoad.length).toBeLessThanOrEqual(6);
    const toComplete = activeBeforeLoad[0]!;
    const activeSetBefore = new Set(activeBeforeLoad.map((i) => i.attributes('src')!));
    await toComplete.trigger('load');
    await settle();

    const activeAfterLoad = activeImgs();
    expect(activeAfterLoad.length).toBeLessThanOrEqual(6);
    const startedSrc = activeAfterLoad
      .map((i) => i.attributes('src')!)
      .find((s) => !activeSetBefore.has(s));
    expect(startedSrc).toBeTruthy();
    const startedTileId = `yd:${startedSrc!.split('path=')[1]}`;
    expect(visibleTileIdsAfter).toContain(startedTileId);

    // On externalFeedKey switch, in-flight img src attributes are removed (never left as "")
    const inflightElsBeforeSwitch = activeImgs().map((i) => i.element as HTMLImageElement);
    expect(inflightElsBeforeSwitch.length).toBeGreaterThan(0);
    await w.setProps({
      externalFeedKey: '/ДругаяПапка',
      externalItems: [
        {
          ...mkItem(99, {
            fileId: 'yd:/ДругаяПапка/one.jpg',
            hash: 'ym-99',
            name: 'one.jpg',
            processed: false,
            width: 1200,
            height: 800,
            folderId: '/ДругаяПапка',
          }),
          previewSrc: '/api/yandex-disk/preview?path=/ДругаяПапка/one.jpg',
          noReferrer: true,
        },
      ],
    });
    await settle();
    for (const el of inflightElsBeforeSwitch) {
      expect(el.getAttribute('src')).toBeNull();
    }

    // On unmount, remaining in-flight img src attribute is removed (never left as "")
    const inflightBeforeUnmount = activeImgs().map((i) => i.element as HTMLImageElement);
    expect(inflightBeforeUnmount.length).toBe(1);
    w.unmount();
    for (const el of inflightBeforeUnmount) {
      expect(el.getAttribute('src')).toBeNull();
    }
  });

  it('B-046: tracks externalImgEls per fileId so unmounting one duplicate-URL tile keeps cancelling the remaining mounted img without src=""', async () => {
    const Feed = await load();
    const sharedUrl = '/api/yandex-disk/preview?path=/Shared/dup.jpg';
    const itemA = {
      ...mkItem(1, {
        fileId: 'yd:/Shared/dup-a',
        hash: 'dup-hash',
        name: 'dup-a.jpg',
        processed: false,
        width: 1200,
        height: 800,
        folderId: '/Shared',
      }),
      previewSrc: sharedUrl,
      noReferrer: true,
    };
    const itemB = {
      ...mkItem(2, {
        fileId: 'yd:/Shared/dup-b',
        hash: 'dup-hash',
        name: 'dup-b.jpg',
        processed: false,
        width: 1200,
        height: 800,
        folderId: '/Shared',
      }),
      previewSrc: sharedUrl,
      noReferrer: true,
    };

    const w = mountFeed(Feed, {
      externalItems: [itemA, itemB],
      externalFeedKey: '/Shared',
      params: params({ levels: ['date'], sort: [{ key: 'date', desc: true }] }),
    });
    await settle();

    const imgsBefore = w.findAll('img.pf-img').map((n) => n.element as HTMLImageElement);
    expect(imgsBefore).toHaveLength(2);
    expect(imgsBefore.every((el) => el.getAttribute('src')?.endsWith(sharedUrl))).toBe(true);

    // Unmount tile A while tile B remains mounted with the same previewSrc URL.
    await w.setProps({ externalItems: [itemB] });
    await settle();

    const remainingImg = w.get('img.pf-img').element as HTMLImageElement;
    expect(remainingImg.getAttribute('src')).toContain(sharedUrl);

    // Switching externalFeedKey cancels tile B's mounted img by removing the src attribute (no bogus GET /).
    await w.setProps({ externalFeedKey: '/Other', externalItems: [] });
    await settle();
    expect(remainingImg.getAttribute('src')).toBeNull();

    w.unmount();
  });

  it('B-047: mixed loaded and unloaded roots under sub="size" preserve strict transitive ordering and contiguous subfolders', async () => {
    const Feed = await load();
    const storageFolders = [
      { id: 'f-alpha', name: 'Alpha', parentId: null },
      { id: 'f-beta', name: 'Beta', parentId: null },
      { id: 'f-beta-sub', name: 'Sub', parentId: 'f-beta' },
      { id: 'f-gamma', name: 'Gamma', parentId: null },
    ];
    summaryMock.mockResolvedValue({
      groups: [
        { key: 'f-gamma', count: 1, folder: { name: 'Gamma', path: [] } },
        { key: 'f-beta-sub', count: 1, folder: { name: 'Sub', path: [] } },
        { key: 'f-alpha', count: 1, folder: { name: 'Alpha', path: [] } },
        { key: 'f-beta', count: 1, folder: { name: 'Beta', path: [] } },
      ],
    });
    // Alpha (100 MB) and Gamma (10 MB) are loaded; Beta has 0 loaded items -> mixed loaded/unloaded roots.
    itemsMock.mockImplementation(async (_p, groupKey) => {
      if (groupKey === 'f-alpha') {
        return { items: [mkItem(1, { folderId: 'f-alpha', bytes: 100_000_000 })], nextCursor: null };
      }
      if (groupKey === 'f-gamma') {
        return { items: [mkItem(2, { folderId: 'f-gamma', bytes: 10_000_000 })], nextCursor: null };
      }
      return { items: [], nextCursor: null };
    });

    const w = mountFeed(Feed, {
      storageFolders,
      tileHeight: 80,
      params: params({
        levels: ['folder'],
        sort: [{ key: 'folder', desc: false, sub: 'size' }],
      }),
    });
    await settle();

    // Mixed loaded/unloaded roots keep deterministic root minIndex ordering and contiguous Beta -> Beta / Sub.
    const titles = w.findAll('.pgh-title').map((n) => n.text());
    expect(titles).toHaveLength(4);
    const betaIdx = titles.indexOf('Beta');
    const betaSubIdx = titles.indexOf('Beta / Sub');
    expect(betaIdx).toBeGreaterThanOrEqual(0);
    expect(betaSubIdx).toBe(betaIdx + 1);

    // Supplementary items with mixed loaded/unloaded roots also keep strict transitive ordering.
    await w.setProps({
      supplementaryItems: [
        {
          ...mkItem(10, {
            fileId: 'yd:/Extra/e.jpg',
            hash: 'he-1',
            name: 'e.jpg',
            processed: false,
            folderId: 'f-gamma',
            bytes: 5_000_000,
          }),
          previewSrc: 'https://cdn.example/e.jpg',
        },
      ],
    });
    await settle();
    const titlesAfter = w.findAll('.pgh-title').map((n) => n.text());
    expect(titlesAfter.indexOf('Beta / Sub')).toBe(titlesAfter.indexOf('Beta') + 1);

    w.unmount();
  });

  it('B-049: supplementaryLoading=true with 0 groups shows skeleton (never empty text) and renders merged items as soon as it flips false', async () => {
    summaryMock.mockResolvedValue({ groups: [] });
    itemsMock.mockResolvedValue({ items: [], nextCursor: null });

    const Feed = await load();
    const w = mountFeed(Feed, {
      supplementaryItems: [],
      supplementaryLoading: true,
    });
    await settle();

    expect(w.find('[data-testid="photos-feed-skeleton"]').exists()).toBe(true);
    expect(w.text()).not.toContain('Здесь пока пусто');

    const suppItem = {
      ...mkItem(1, {
        fileId: 'yandex:/Space/photo.jpg',
        hash: 'y-supp-1',
        name: 'photo.jpg',
        processed: false,
        folderId: '/Space',
      }),
      previewSrc: '/api/yandex-disk/preview?path=/Space/photo.jpg',
      noReferrer: true,
    };

    await w.setProps({
      supplementaryItems: [suppItem],
      supplementaryLoading: false,
    });
    await settle();

    expect(w.find('[data-testid="photos-feed-skeleton"]').exists()).toBe(false);
    expect(w.find('[data-file-id="yandex:/Space/photo.jpg"]').exists()).toBe(true);
    expect(w.text()).not.toContain('Здесь пока пусто');

    // When supplementaryLoading flips false with 0 items total, empty text renders
    await w.setProps({
      supplementaryItems: [],
      supplementaryLoading: false,
    });
    await settle();
    expect(w.find('[data-testid="photos-feed-skeleton"]').exists()).toBe(false);
    expect(w.text()).toContain('Здесь пока пусто');

    w.unmount();
  });

  it('does not enter an infinite render loop when img.complete && naturalWidth > 0', async () => {
    const origComplete = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete');
    const origNaturalWidth = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'naturalWidth');

    Object.defineProperty(HTMLImageElement.prototype, 'complete', { configurable: true, get: () => true });
    Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', { configurable: true, get: () => 200 });

    try {
      const qspaceItem = mkItem(1, { fileId: 'f-qs-1', hash: 'h-qs-1', name: 'qs1.jpg' });
      const externalGatedItem = {
        ...mkItem(2, {
          fileId: 'yd:/Photo/gate.jpg',
          hash: 'h-yd-1',
          name: 'gate.jpg',
          processed: false,
        }),
        previewSrc: '/api/yandex-disk/preview?path=/Photo/gate.jpg',
        noReferrer: true,
      };
      const externalDirectItem = {
        ...mkItem(3, {
          fileId: 'ext:/Photo/direct.jpg',
          hash: 'h-ext-1',
          name: 'direct.jpg',
          processed: false,
        }),
        previewSrc: 'https://cdn.example/direct.jpg',
      };

      summaryMock.mockResolvedValue({
        groups: [{ key: '2026-10', count: 1 }],
      });
      itemsMock.mockResolvedValue({ items: [qspaceItem], nextCursor: null });

      const Feed = await load();
      let renderCount = 0;
      let updateCount = 0;
      const rawFeed = Feed as unknown as {
        setup?: (p: Record<string, unknown>, ctx: unknown) => unknown;
        render?: (...args: unknown[]) => unknown;
      };
      const FeedWithCounters = {
        ...rawFeed,
        setup(p: Record<string, unknown>, ctx: unknown) {
          onUpdated(() => {
            updateCount++;
          });
          const res = rawFeed.setup?.(p, ctx);
          if (typeof res === 'function') {
            return (...args: unknown[]) => {
              renderCount++;
              return (res as (...a: unknown[]) => unknown)(...args);
            };
          }
          return res;
        },
        ...(typeof rawFeed.render === 'function'
          ? {
              render(this: unknown, ...args: unknown[]) {
                renderCount++;
                return rawFeed.render!.apply(this, args);
              },
            }
          : {}),
      };

      const w = mountFeed(FeedWithCounters as Awaited<ReturnType<typeof load>>, {
        supplementaryItems: [externalGatedItem, externalDirectItem],
        storageFolders: [{ id: 'fld-1', name: 'Travel', parentId: null }],
      });
      await settle();

      const imgs = w.findAll('img.pf-img');
      expect(imgs).toHaveLength(3);
      for (const img of imgs) {
        expect(img.classes()).toContain('is-loaded');
      }

      const updatesAfterLoad = updateCount;
      const rendersAfterLoad = renderCount;
      expect(updatesAfterLoad).toBeLessThanOrEqual(5);
      expect(rendersAfterLoad).toBeLessThanOrEqual(10);

      // Extra settle ticks must produce zero additional renders/updates.
      await settle();
      expect(updateCount).toBe(updatesAfterLoad);
      expect(renderCount).toBe(rendersAfterLoad);

      // Re-rendering with a new storageFolders array of identical folder descriptors must not trigger extra updates.
      await w.setProps({
        storageFolders: [{ id: 'fld-1', name: 'Travel', parentId: null }],
      });
      await settle();
      expect(updateCount - updatesAfterLoad).toBeLessThanOrEqual(1);

      w.unmount();
    } finally {
      if (origComplete) Object.defineProperty(HTMLImageElement.prototype, 'complete', origComplete);
      else delete (HTMLImageElement.prototype as unknown as Record<string, unknown>).complete;
      if (origNaturalWidth) Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', origNaturalWidth);
      else delete (HTMLImageElement.prototype as unknown as Record<string, unknown>).naturalWidth;
    }
  });

  it('B-055: zoomed-out 1500-item feed (tileHeight=72) uses static .pf-nothumb, compact tile DOM (inline svg, 0 Heart components), and adaptive overscan', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const sfcSource = readFileSync(resolve(process.cwd(), 'src/components/photos/PhotosFeed.vue'), 'utf8');
    const nothumbCss = sfcSource.match(/\.pf-nothumb\s*\{[^}]*\}/)?.[0] ?? '';
    expect(nothumbCss).not.toContain('pf-shimmer');
    expect(nothumbCss).not.toContain('animation:');
    expect(sfcSource).toContain('contain: strict;');
    expect(sfcSource).toContain('contain: layout style;');

    const Feed = await load();
    const extItems = Array.from({ length: 1500 }, (_, i) => ({
      ...mkItem(i, {
        fileId: `yd:/Zoom/p${String(i).padStart(4, '0')}.jpg`,
        hash: `z-${i}`,
        name: `p${String(i).padStart(4, '0')}.jpg`,
        processed: false,
        width: 1000,
        height: 1000,
        folderId: '/Zoom',
        favorite: i === 0,
        bytes: 1_500_000,
      }),
      previewSrc: `/api/yandex-disk/preview?path=/Zoom/p${String(i).padStart(4, '0')}.jpg&size=M`,
      noReferrer: true,
    }));

    const w = mountFeed(Feed, {
      externalItems: extItems,
      externalFeedKey: '/Zoom',
      tileHeight: 72,
      captionOnTile: ['folder', 'size'],
      params: params({ levels: ['date'], sort: [{ key: 'date', desc: true }] }),
    });
    await settle();

    // Adaptive overscan at tileHeight=72: Math.round(72 * 2.4) = 173px -> viewport 600 + 173*2 = 946px (~13 rows max)
    const renderedRows = w.findAll('.pf-row[data-kind="tiles"]');
    expect(renderedRows.length).toBeGreaterThan(0);
    expect(renderedRows.length).toBeLessThanOrEqual(16);

    // Compact tile DOM (row.height < 104): omit .pf-cap and non-favorite .pf-fav-btn
    expect(w.findAll('.pf-cap')).toHaveLength(0);
    const favBtns = w.findAll('.pf-fav-btn');
    expect(favBtns).toHaveLength(1);
    expect(favBtns[0]!.element.closest('[data-file-id]')?.getAttribute('data-file-id')).toBe('yd:/Zoom/p0000.jpg');
    expect(favBtns[0]!.find('svg').exists()).toBe(true);
    // 0 child Heart components from @lucide/vue
    expect(w.findAllComponents({ name: 'Heart' })).toHaveLength(0);

    // At tileHeight >= 104, captions and hover fav buttons render normally
    await w.setProps({ tileHeight: 120 });
    await settle();
    expect(w.findAll('.pf-cap').length).toBeGreaterThan(0);
    expect(w.findAll('.pf-fav-btn').length).toBeGreaterThan(1);

    w.unmount();
  });

  it('B-055: fast scroll cancels off-screen active external previews immediately and debounces new starts by 80ms', async () => {
    vi.useFakeTimers();
    let w: Wrapper | null = null;
    try {
      const Feed = await load();
      const extItems = Array.from({ length: 300 }, (_, i) => ({
        ...mkItem(i, {
          fileId: `yd:/Fast/p${String(i).padStart(3, '0')}.jpg`,
          hash: `fast-${i}`,
          name: `p${String(i).padStart(3, '0')}.jpg`,
          processed: false,
          width: 1000,
          height: 1000,
          folderId: '/Fast',
        }),
        previewSrc: `/api/yandex-disk/preview?path=/Fast/p${String(i).padStart(3, '0')}.jpg&size=M`,
        noReferrer: true,
      }));

      w = mountFeed(Feed, {
        externalItems: extItems,
        externalFeedKey: '/Fast',
        tileHeight: 72,
        params: params({ levels: ['date'], sort: [{ key: 'date', desc: true }] }),
      });
      await settle();

      const activeImgs = () =>
        w!.findAll('img.pf-img:not(.is-loaded)').filter((img) => Boolean(img.attributes('src')));

      const initialActive = activeImgs();
      expect(initialActive).toHaveLength(6);
      const initialEls = initialActive.map((img) => img.element as HTMLImageElement);

      // Fast scroll (fling > 2 px/ms) far down the wall
      const sc = scroller(w);
      sc.scrollTop = 2000;
      sc.dispatchEvent(new Event('scroll'));
      await nextTick();

      // Immediately after fast scroll (before 80ms/100ms settle): off-screen active imgs have src cleared
      for (const el of initialEls) {
        expect(el.getAttribute('src')).toBeNull();
      }

      // Flush rAF (~25ms < 80ms): new viewport rows mount, but NO new external previews start during fling
      await vi.advanceTimersByTimeAsync(25);
      await settle();
      expect(activeImgs()).toHaveLength(0);

      // Still debounced right before the 80ms idle threshold (79ms total)
      await vi.advanceTimersByTimeAsync(54);
      await settle();
      expect(activeImgs()).toHaveLength(0);

      // After 100ms settle (120ms total): new viewport external previews start up to 6 concurrent slots
      await vi.advanceTimersByTimeAsync(41);
      await settle();
      expect(activeImgs()).toHaveLength(6);
    } finally {
      w?.unmount();
      vi.useRealTimers();
    }
  });

  it('B-055: cancelling and re-queuing the same external URL on params change keeps img src intact', async () => {
    const Feed = await load();
    const extItems = Array.from({ length: 12 }, (_, i) => ({
      ...mkItem(i, {
        fileId: `yd:/Filter/p${String(i).padStart(2, '0')}.jpg`,
        hash: `flt-${i}`,
        name: `p${String(i).padStart(2, '0')}.jpg`,
        processed: false,
        width: 1000,
        height: 1000,
        folderId: '/Filter',
      }),
      previewSrc: `/api/yandex-disk/preview?path=/Filter/p${String(i).padStart(2, '0')}.jpg&size=M`,
      noReferrer: true,
    }));

    const w = mountFeed(Feed, {
      externalItems: extItems,
      externalFeedKey: '/Filter',
      params: params({ levels: ['date'], sort: [{ key: 'date', desc: true }] }),
    });
    await settle();

    const activeImgs = () =>
      w.findAll('img.pf-img:not(.is-loaded)').filter((img) => Boolean(img.attributes('src')));
    const initialActive = activeImgs();
    expect(initialActive).toHaveLength(6);
    const urlsBefore = new Set(initialActive.map((img) => img.attributes('src')!));

    // Changing params keeps the same active URLs granted
    await w.setProps({
      params: params({ period: 'month', levels: ['date'], sort: [{ key: 'date', desc: true }] }),
    });
    await settle();

    const activeAfter = activeImgs();
    expect(activeAfter).toHaveLength(6);
    expect(new Set(activeAfter.map((img) => img.attributes('src')!))).toEqual(urlsBefore);

    w.unmount();
  });

  it('B-057 & B-060: regroups and re-sorts mixed items by date sub-mode (taken/uploaded/modified) and highlights hovered upload drop tile', async () => {
    const Feed = await load();
    const { effectiveItemDate } = await import('./groupTitle');

    const itemA = {
      ...mkItem(1, {
        fileId: 'f-a',
        name: 'a.jpg',
        takenAt: '2026-01-10T10:00:00Z',
        localTakenAt: '2026-01-10T10:00:00',
        uploadedAt: '2026-05-01T10:00:00Z',
        modifiedAt: '2026-03-01T10:00:00Z',
        folderId: 'fold-1',
      }),
    };
    const itemB = {
      ...mkItem(2, {
        fileId: 'yandex:/Trip/b.jpg',
        name: 'b.jpg',
        takenAt: '2026-04-15T10:00:00Z',
        localTakenAt: '2026-04-15T10:00:00',
        uploadedAt: '2026-02-01T10:00:00Z',
        modifiedAt: '2026-06-01T10:00:00Z',
        folderId: '/Trip',
      }),
    };

    expect(effectiveItemDate(itemA, 'taken')).toBe('2026-01-10T10:00:00');
    expect(effectiveItemDate(itemA, 'uploaded')).toBe('2026-05-01T10:00:00Z');
    expect(effectiveItemDate(itemA, 'modified')).toBe('2026-03-01T10:00:00Z');

    const w = mountFeed(Feed, {
      externalItems: [itemA, itemB],
      externalFeedKey: 'mixed',
      params: params({ period: 'month', levels: ['date'], sort: [{ key: 'date', desc: true, sub: 'taken' }] }),
      uploadDropFileId: 'yandex:/Trip/b.jpg',
      uploadDropFolderLabel: 'Trip',
    });
    await settle();

    // Taken desc: itemB (2026-04) comes before itemA (2026-01)
    const idsTaken = w.findAll('[data-file-id]').map((el) => el.attributes('data-file-id'));
    expect(idsTaken).toEqual(['yandex:/Trip/b.jpg', 'f-a']);

    // B-060: hovered upload drop tile gets highlight class & floating folder badge
    const dropTile = w.get('[data-file-id="yandex:/Trip/b.jpg"]');
    expect(dropTile.classes()).toContain('is-upload-drop-target');
    expect(dropTile.get('[data-tile-drop-badge]').text()).toContain('Trip');

    // Uploaded desc: itemA (2026-05) comes before itemB (2026-02)
    await w.setProps({
      params: params({ period: 'month', levels: ['date'], sort: [{ key: 'date', desc: true, sub: 'uploaded' }] }),
    });
    await settle();
    expect(w.findAll('[data-file-id]').map((el) => el.attributes('data-file-id'))).toEqual(['f-a', 'yandex:/Trip/b.jpg']);

    // Modified desc: itemB (2026-06) comes before itemA (2026-03)
    await w.setProps({
      params: params({ period: 'month', levels: ['date'], sort: [{ key: 'date', desc: true, sub: 'modified' }] }),
    });
    await settle();
    expect(w.findAll('[data-file-id]').map((el) => el.attributes('data-file-id'))).toEqual(['yandex:/Trip/b.jpg', 'f-a']);

    w.unmount();
  });

  it('B-062: Yandex folder items with May 2026 takenAt and June 2026 createdAt/modifiedAt bucket strictly into Май 2026 under taken and Июнь 2026 under uploaded', async () => {
    const Feed = await load();
    const mstaItems = Array.from({ length: 4 }, (_, i) =>
      mkItem(i + 1, {
        fileId: `yandex:/МСТА 2026 🌞/IMG_00${i + 1}.jpg`,
        name: `IMG_00${i + 1}.jpg`,
        takenAt: `2026-05-1${i + 1}T10:00:00.000Z`,
        localTakenAt: `2026-05-1${i + 1}T10:00:00.000Z`,
        uploadedAt: `2026-06-1${i + 1}T15:00:00.000Z`,
        modifiedAt: `2026-06-1${i + 1}T15:00:00.000Z`,
        dateSource: 'exif',
        folderId: '/МСТА 2026 🌞',
      }),
    );

    const w = mountFeed(Feed, {
      externalItems: mstaItems,
      externalFeedKey: '/МСТА 2026 🌞',
      params: params({ period: 'month', levels: ['date'], sort: [{ key: 'date', desc: true, sub: 'taken' }] }),
    });
    await settle();

    // Under Date Taken, all 4 items bucket strictly into Май 2026 (NOT Июнь 2026)
    const takenHeads = w.findAll('.pgh-title').map((el) => el.text());
    expect(takenHeads).toEqual(['Май 2026']);
    expect(w.find('.pgh-count').text()).toBe('4');

    // Switching to Date Uploaded re-buckets immediately into Июнь 2026
    await w.setProps({
      params: params({ period: 'month', levels: ['date'], sort: [{ key: 'date', desc: true, sub: 'uploaded' }] }),
    });
    await settle();
    const uploadedHeads = w.findAll('.pgh-title').map((el) => el.text());
    expect(uploadedHeads).toEqual(['Июнь 2026']);
    expect(w.find('.pgh-count').text()).toBe('4');

    w.unmount();
  });

  it('B-062: Q Space folder filter displays the folder own item count in month headers instead of library-wide summary count', async () => {
    const Feed = await load();
    const folderItems = [
      mkItem(1, { folderId: 'fold-trip', takenAt: '2026-05-12T10:00:00.000Z', localTakenAt: '2026-05-12T10:00:00.000Z' }),
      mkItem(2, { folderId: 'fold-trip', takenAt: '2026-05-14T10:00:00.000Z', localTakenAt: '2026-05-14T10:00:00.000Z' }),
      mkItem(3, { folderId: 'fold-other', takenAt: '2026-05-16T10:00:00.000Z', localTakenAt: '2026-05-16T10:00:00.000Z' }),
    ];
    summaryMock.mockResolvedValue({
      groups: [{ key: '2026-05', count: 50 }],
    });
    itemsMock.mockResolvedValue({ items: folderItems, nextCursor: null });

    const w = mountFeed(Feed, {
      folderFilterId: 'fold-trip',
      params: params({ period: 'month', levels: ['date'], sort: [{ key: 'date', desc: true, sub: 'taken' }] }),
    });
    await settle();

    expect(w.findAll('.pgh-title').map((el) => el.text())).toEqual(['Май 2026']);
    expect(w.find('.pgh-count').text()).toBe('2');
    expect(w.findAll('.pf-tile')).toHaveLength(2);

    w.unmount();
  });

  it('slow finger scrolling (1px per event) still wakes the floating scrubber thumb', async () => {
    const Feed = await load();
    summaryMock.mockResolvedValue({ groups: [{ key: '2026-05', count: 30 }, { key: '2026-04', count: 30 }] });
    itemsMock.mockResolvedValue({ items: Array.from({ length: 30 }, (_, i) => mkItem(i)), nextCursor: null });
    const w = mountFeed(Feed, {
      params: params({ period: 'month', levels: ['date'], sort: [{ key: 'date', desc: true, sub: 'taken' }] }),
    });
    await settle();
    const scroller = w.get('.pf-scroller').element as HTMLElement;
    const scrubber = w.findComponent({ name: 'PhotosScrubber' });
    expect(scrubber.exists()).toBe(true);
    const before = scrubber.props('activity') as number;
    for (let i = 1; i <= 6; i++) {
      scroller.scrollTop = i;
      scroller.dispatchEvent(new Event('scroll'));
    }
    await nextTick();
    expect(scrubber.props('activity') as number).toBeGreaterThan(before);
    w.unmount();
  });

  it('#9: programmatic scroll (scrubber jump / setScroll) never hides headroom; genuine user downward scroll hides and upward scroll restores', async () => {
    const prefsMod = await import('../../composables/useExplorerLayoutPrefs');
    prefsMod.resetExplorerLayoutPrefs(true);
    const Feed = await load();
    const many = Array.from({ length: 60 }, (_, i) =>
      mkItem(i, {
        takenAt: `2026-05-${String((i % 28) + 1).padStart(2, '0')}T10:00:00.000Z`,
        localTakenAt: `2026-05-${String((i % 28) + 1).padStart(2, '0')}T10:00:00.000Z`,
      }),
    );
    summaryMock.mockResolvedValue({
      groups: [
        { key: '2026-05', count: 30 },
        { key: '2026-04', count: 30 },
      ],
    });
    itemsMock.mockResolvedValue({ items: many.slice(0, 30), nextCursor: null });

    const w = mountFeed(Feed, {
      params: params({ period: 'month', levels: ['date'], sort: [{ key: 'date', desc: true, sub: 'taken' }] }),
    });
    await settle();
    const scroller = w.get('.pf-scroller').element as HTMLElement;

    // Programmatic scroll via scrubber jump sets scrollTop -> dispatching scroll for that programmatic target MUST NOT hide headroom
    const scrubber = w.findComponent({ name: 'PhotosScrubber' });
    if (scrubber.exists()) {
      scrubber.vm.$emit('jump', '2026-04', 0);
      await nextTick();
      scroller.dispatchEvent(new Event('scroll'));
      await nextTick();
      expect(prefsMod.useExplorerLayoutPrefs().headroomHidden.value).toBe(false);
    }

    // Genuine user downward scroll (from current scrollTop + 180px) DOES hide headroom
    const base = scroller.scrollTop;
    scroller.scrollTop = base + 180;
    scroller.dispatchEvent(new Event('scroll'));
    await nextTick();
    expect(prefsMod.useExplorerLayoutPrefs().headroomHidden.value).toBe(true);

    // Genuine user upward scroll restores headroom
    scroller.scrollTop = Math.max(0, base + 100);
    scroller.dispatchEvent(new Event('scroll'));
    await nextTick();
    expect(prefsMod.useExplorerLayoutPrefs().headroomHidden.value).toBe(false);

    w.unmount();
  });

  it('scales photoTileH smoothly via 2-finger pinch (56..300) and suppresses trailing tile click', async () => {
    const prefsMod = await import('../../composables/useExplorerLayoutPrefs');
    prefsMod.resetExplorerLayoutPrefs(true);
    const Feed = await load();
    const list = Array.from({ length: 12 }, (_, i) => mkItem(i));
    summaryMock.mockResolvedValue({ groups: [{ key: '2026-05', count: 12 }] });
    itemsMock.mockResolvedValue({ items: list, nextCursor: null });

    const w = mountFeed(Feed, {
      params: params({ period: 'month', levels: ['date'], sort: [{ key: 'date', desc: true, sub: 'taken' }] }),
    });
    await settle();

    const scroller = w.get('.pf-scroller').element as HTMLElement;
    const fireTouch = (type: 'touchstart' | 'touchmove' | 'touchend', pts: Array<{ x: number; y: number }>) => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'touches', {
        value: pts.map((p, idx) => ({ identifier: idx, clientX: p.x, clientY: p.y, target: scroller })),
        configurable: true,
      });
      scroller.dispatchEvent(ev);
      return ev;
    };

    const startH = prefsMod.useExplorerLayoutPrefs().photoTileH.value;
    fireTouch('touchstart', [{ x: 100, y: 150 }, { x: 200, y: 150 }]);
    const spreadEv = fireTouch('touchmove', [{ x: 50, y: 150 }, { x: 250, y: 150 }]); // 2.0x -> bigger tiles
    expect(spreadEv.defaultPrevented).toBe(true);
    await nextTick();
    expect(w.find('[data-testid="pinch-density-hud"]').exists()).toBe(true);
    fireTouch('touchend', []);
    await nextTick();

    expect(prefsMod.useExplorerLayoutPrefs().photoTileH.value).toBeGreaterThan(startH);
    expect(prefsMod.useExplorerLayoutPrefs().photoTileH.value).toBeLessThanOrEqual(300);

    // Trailing click immediately after pinch must be suppressed
    await w.findAll('.pf-tile')[0]!.trigger('click');
    expect(w.emitted('open')).toBeUndefined();

    // Pinch together -> dense mobile floor down to 56px
    fireTouch('touchstart', [{ x: 40, y: 150 }, { x: 320, y: 150 }]);
    fireTouch('touchmove', [{ x: 160, y: 150 }, { x: 200, y: 150 }]);
    fireTouch('touchend', []);
    await nextTick();
    expect(prefsMod.useExplorerLayoutPrefs().photoTileH.value).toBeLessThan(startH);

    w.unmount();
  });

  it('loads only the chunk under a scrubber jump', async () => {
    summaryMock.mockResolvedValue({
      groups: [
        { key: '2026-11', count: 100 },
        { key: '2026-10', count: 3000 },
      ],
    });
    itemsAtMock.mockImplementation(async (_p, g, _s, offset, limit) => ({
      items: Array.from({ length: Math.min(limit, (g === '2026-11' ? 100 : 3000) - offset) }, (_, i) =>
        mkItem(offset + i, { fileId: `${g}-${offset + i}`, hash: `h-${g}-${offset + i}` }),
      ),
    }));

    const Feed = await load();
    const w = mountFeed(Feed, { aspectMode: 'square' });
    await settle();

    const scrubber = w.findComponent({ name: 'PhotosScrubber' });
    scrubber.vm.$emit('jump', '2026-10', 1500 / 3000);
    await new Promise((r) => setTimeout(r, 110));
    await settle();

    const octOffsets = itemsAtMock.mock.calls
      .filter((c) => c[1] === '2026-10')
      .map((c) => c[3]);
    expect(octOffsets).toContain(1400);
    for (const bad of [0, 200, 400, 600, 800, 1000, 1200]) {
      expect(octOffsets).not.toContain(bad);
    }
    w.unmount();
  });

  it('visible tiles keep their screen position when neighbour chunks arrive', async () => {
    summaryMock.mockResolvedValue({
      groups: [{ key: '2026-10', count: 600 }],
    });
    const makeChunk = (offset: number, count: number, ratioW: number, ratioH: number) =>
      Array.from({ length: count }, (_, i) =>
        mkItem(offset + i, { width: ratioW, height: ratioH }),
      );
    let releaseChunk0!: () => void;
    let releaseChunk2!: () => void;
    itemsAtMock.mockImplementation((_p, _g, _s, offset) => {
      if (offset === 0) {
        return new Promise((resolve) => {
          // Tall portrait photos so real height differs significantly from placeholder estimate
          releaseChunk0 = () => resolve({ items: makeChunk(0, 200, 600, 1200) });
        });
      }
      if (offset === 200) {
        return Promise.resolve({ items: makeChunk(200, 200, 1000, 1000) });
      }
      return new Promise((resolve) => {
        releaseChunk2 = () => resolve({ items: makeChunk(400, 200, 1200, 800) });
      });
    });

    const Feed = await load();
    const w = mountFeed(Feed, { aspectMode: 'ratio' });
    await settle();

    const scrubber = w.findComponent({ name: 'PhotosScrubber' });
    scrubber.vm.$emit('jump', '2026-10', 0.45);
    await new Promise((r) => setTimeout(r, 110));
    await settle();

    const stBefore = scroller(w).scrollTop;
    const visibleBefore = w
      .findAll('.pf-row[data-kind="tiles"]')
      .filter((r) => {
        const el = r.element as HTMLElement;
        const top = parseFloat(el.style.top);
        const h = parseFloat(el.style.height);
        return top + h > stBefore + 48 && top < stBefore + VIEWPORT;
      })
      .map((r) => ({
        fileId: r.get('.pf-tile').attributes('data-file-id')!,
        screenTop: parseFloat((r.element as HTMLElement).style.top) - stBefore,
      }));
    expect(visibleBefore.length).toBeGreaterThan(0);

    releaseChunk0();
    if (releaseChunk2) releaseChunk2();
    await settle();

    const stAfter = scroller(w).scrollTop;
    for (const entry of visibleBefore) {
      const afterScreenTop = rowTopOfFile(w, entry.fileId) - stAfter;
      expect(Math.abs(afterScreenTop - entry.screenTop)).toBeLessThanOrEqual(0.5);
    }
    w.unmount();
  });

  it('resize keeps anchored tile at top', async () => {
    const all = Array.from({ length: 80 }, (_, i) => mkItem(i));
    summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 80 }] });
    itemsAtMock.mockResolvedValue({ items: all });

    const Feed = await load();
    const w = mountFeed(Feed, { aspectMode: 'square' });
    await settle();

    await scrollTo(w, 700);
    const anchorId = topVisibleFile(w, scroller(w).scrollTop);
    const beforeScreenTop = rowTopOfFile(w, anchorId) - scroller(w).scrollTop;

    mockWidth = 420;
    window.dispatchEvent(new Event('resize'));
    await nextTick();

    const afterScreenTop = rowTopOfFile(w, anchorId) - scroller(w).scrollTop;
    expect(Math.abs(afterScreenTop - beforeScreenTop)).toBeLessThanOrEqual(1);
    w.unmount();
  });

  it('at most 6 img have src at once', async () => {
    const all = Array.from({ length: 40 }, (_, i) => mkItem(i));
    summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 40 }] });
    itemsAtMock.mockResolvedValue({ items: all });

    const Feed = await load();
    const w = mountFeed(Feed, { tileHeight: 72, aspectMode: 'square' });
    await settle();

    const imgsWithSrc = w.findAll('img[src]');
    expect(imgsWithSrc.length).toBeGreaterThan(0);
    expect(imgsWithSrc.length).toBeLessThanOrEqual(6);
    w.unmount();
  });

  it('thumb error retries once with fresh token', async () => {
    vi.useFakeTimers();
    try {
      const all = Array.from({ length: 7 }, (_, i) => mkItem(i));
      summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 7 }] });
      itemsAtMock.mockResolvedValue({ items: all });
      renditionMock.mockImplementation(async (hash) => {
        if (hash === 'h0') {
          const calls = renditionMock.mock.calls.filter((c) => c[0] === 'h0').length;
          return calls <= 1 ? 'blob:h0-stale' : 'blob:h0-fresh';
        }
        return `blob:${hash}`;
      });

      const Feed = await load();
      const w = mountFeed(Feed, { tileHeight: 120, aspectMode: 'square' });
      await settle();

      expect(w.get('[data-file-id="f0"] img').attributes('src')).toBe('blob:h0-stale');
      expect(w.findAll('img[src]').length).toBeLessThanOrEqual(6);

      // First error: invalidates token, pauses before retry, frees slot for f6
      await w.get('[data-file-id="f0"] img').trigger('error');
      await settle();
      expect(invalidateMock).toHaveBeenCalledWith('h0');
      expect(w.find('[data-file-id="f0"] img[src]').exists()).toBe(false);
      expect(w.find('[data-file-id="f6"] img[src]').exists()).toBe(true);

      // Load f6 so a slot is free when f0's retry timer fires
      await w.get('[data-file-id="f6"] img').trigger('load');
      await settle();

      // Advance past retry pause (1000ms) -> fresh renditionUrl requested and granted
      vi.advanceTimersByTime(1000);
      await settle();
      expect(w.get('[data-file-id="f0"] img').attributes('src')).toBe('blob:h0-fresh');

      // Second error: permanent placeholder, no second invalidation, slot stays free
      await w.get('[data-file-id="f0"] img').trigger('error');
      await settle();
      expect(w.find('[data-file-id="f0"] img').exists()).toBe(false);
      expect(invalidateMock).toHaveBeenCalledTimes(1);
      w.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('renditionUrl rejection retries once after delay and resolves to img src', async () => {
    vi.useFakeTimers();
    try {
      summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 1 }] });
      itemsAtMock.mockResolvedValue({ items: [mkItem(0)] });
      renditionMock
        .mockRejectedValueOnce(new Error('network blip'))
        .mockResolvedValueOnce('blob:h0-recovered');

      const Feed = await load();
      const w = mountFeed(Feed, { tileHeight: 120, aspectMode: 'square' });
      await settle();

      expect(invalidateMock).toHaveBeenCalledWith('h0');
      expect(w.find('[data-file-id="f0"] img[src]').exists()).toBe(false);

      vi.advanceTimersByTime(1000);
      await settle();
      expect(w.get('[data-file-id="f0"] img').attributes('src')).toBe('blob:h0-recovered');
      w.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([3, 1000])('stops lighting a virtual row after the visible request fails (%i items)', async (count) => {
    vi.stubEnv('VITE_QSPACE_PLANET_ENABLED', '1');
    try {
      summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count }] });
      let fail!: (error: Error) => void;
      itemsAtMock.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
      const Feed = await load();
      const w = mountFeed(Feed, { tileHeight: 180 });
      await settle();
      expect(w.find('.pf-skeleton[data-scan-pending]').exists()).toBe(true);
      fail(new Error('Offline'));
      await settle();
      expect(w.find('.pf-skeleton').exists()).toBe(true);
      expect(w.find('[data-scan-pending]').exists()).toBe(false);
      w.unmount();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('scans only pending photos and stops on load, before the existing image fade settles', async () => {
    vi.stubEnv('VITE_QSPACE_PLANET_ENABLED', '1');
    try {
      summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 2 }] });
      itemsAtMock.mockResolvedValue({ items: [mkItem(0), mkItem(1)] });
      renditionMock.mockImplementation(async (hash) => `blob:${hash}`);
      const Feed = await load();
      const w = mountFeed(Feed, { tileHeight: 120, aspectMode: 'square' });
      await settle();
      expect(w.findAll('.reveal-scan')).toHaveLength(1);
      expect(w.findAll('[data-scan-pending]')).toHaveLength(2);
      await w.get('[data-file-id="f0"] img').trigger('load');
      await settle();
      expect(w.find('[data-file-id="f0"] [data-scan-pending]').exists()).toBe(false);
      expect(w.find('[data-file-id="f1"] [data-scan-pending]').exists()).toBe(true);
      w.unmount();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('renders thumbhash placeholder on .pf-nothumb until image loads, and drops it on permanent failure', async () => {
    vi.useFakeTimers();
    try {
      const sampleThumbhash = '1QcSHQRnh493V4dIh4eXh1h4kJUI';
      summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 2 }] });
      itemsAtMock.mockResolvedValue({
        items: [
          mkItem(0, { thumbhash: sampleThumbhash }),
          mkItem(1, { thumbhash: sampleThumbhash }),
        ],
      });
      renditionMock.mockImplementation(async (h) => `blob:${h}`);

      const Feed = await load();
      const w = mountFeed(Feed, { tileHeight: 120, aspectMode: 'square' });
      await settle();

      // Before load: .pf-nothumb has thumbhash data-URL background and background-size: cover
      const ph0 = w.get('[data-file-id="f0"] .pf-nothumb').element as HTMLElement;
      expect(ph0.style.backgroundImage).toMatch(/^url\(["']?data:image\/png;base64,/);
      expect(ph0.style.backgroundSize).toBe('cover');
      expect(ph0.getAttribute('title')).toBeNull();

      // Once f0 loads: img gets .is-loaded while .pf-nothumb stays mounted for the 150ms fade,
      // then unmounts once the opacity transition settles.
      await w.get('[data-file-id="f0"] img').trigger('load');
      await settle();
      expect(w.get('[data-file-id="f0"] img').classes()).toContain('is-loaded');
      expect(w.find('[data-file-id="f0"] .pf-nothumb').exists()).toBe(true);
      await w.get('[data-file-id="f0"] img').trigger('transitionend', { propertyName: 'opacity' });
      await settle();
      expect(w.find('[data-file-id="f0"] .pf-nothumb').exists()).toBe(false);

      // Permanent failure on f1 (2 errors): placeholder must NOT keep thumbhash background and MUST show unavailable title
      await w.get('[data-file-id="f1"] img').trigger('error');
      await settle();
      vi.advanceTimersByTime(1000);
      await settle();
      await w.get('[data-file-id="f1"] img').trigger('error');
      await settle();

      const ph1 = w.get('[data-file-id="f1"] .pf-nothumb').element as HTMLElement;
      expect(ph1.style.backgroundImage).toBe('');
      expect(ph1.getAttribute('title')).toBeTruthy();

      w.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps thumbhash background visible at the moment img gets .is-loaded until opacity fade finishes or reduced-motion settles it', async () => {
    vi.useFakeTimers();
    const origMatchMedia = window.matchMedia;
    try {
      const sampleThumbhash = '1QcSHQRnh493V4dIh4eXh1h4kJUI';
      summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 2 }] });
      itemsAtMock.mockResolvedValue({
        items: [
          mkItem(0, { thumbhash: sampleThumbhash }),
          mkItem(1, { thumbhash: sampleThumbhash }),
        ],
      });
      renditionMock.mockImplementation(async (h) => `blob:${h}`);

      const Feed = await load();
      const w = mountFeed(Feed, { tileHeight: 120, aspectMode: 'square' });
      await settle();

      // At the moment f0 gets .is-loaded, thumbhash placeholder is still mounted behind it
      await w.get('[data-file-id="f0"] img').trigger('load');
      await settle();
      expect(w.get('[data-file-id="f0"] img').classes()).toContain('is-loaded');
      const ph0DuringFade = w.get('[data-file-id="f0"] .pf-nothumb').element as HTMLElement;
      expect(ph0DuringFade.style.backgroundImage).toMatch(/^url\(["']?data:image\/png;base64,/);
      expect(ph0DuringFade.style.backgroundSize).toBe('cover');

      // Non-opacity transitionend does not prematurely unmount the placeholder
      await w.get('[data-file-id="f0"] img').trigger('transitionend', { propertyName: 'transform' });
      await settle();
      expect(w.find('[data-file-id="f0"] .pf-nothumb').exists()).toBe(true);

      // Fallback timer (~200ms) settles and unmounts the placeholder if transitionend never fires
      vi.advanceTimersByTime(200);
      await settle();
      expect(w.find('[data-file-id="f0"] .pf-nothumb').exists()).toBe(false);

      // Under prefers-reduced-motion: reduce, placeholder settles immediately on load
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })) as unknown as typeof window.matchMedia;

      await w.get('[data-file-id="f1"] img').trigger('load');
      await settle();
      expect(w.get('[data-file-id="f1"] img').classes()).toContain('is-loaded');
      expect(w.find('[data-file-id="f1"] .pf-nothumb').exists()).toBe(false);

      w.unmount();
    } finally {
      window.matchMedia = origMatchMedia;
      vi.useRealTimers();
    }
  });

  it('fades loaded tile images in with opacity transition <= 150ms', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const sfcSource = readFileSync(resolve(process.cwd(), 'src/components/photos/PhotosFeed.vue'), 'utf8');
    const imgCss = sfcSource.match(/\.pf-img\s*\{[^}]*\}/)?.[0] ?? '';
    const loadedCss = sfcSource.match(/\.pf-img\.is-loaded\s*\{[^}]*\}/)?.[0] ?? '';
    expect(imgCss).toMatch(/opacity:\s*0\s*;/);
    expect(loadedCss).toMatch(/opacity:\s*1\s*;/);
    const opacityMatch = imgCss.match(/opacity\s+(\d+(?:\.\d+)?)(ms|s)/);
    expect(opacityMatch).not.toBeNull();
    const durationMs =
      opacityMatch![2] === 's' ? Number(opacityMatch![1]) * 1000 : Number(opacityMatch![1]);
    expect(durationMs).toBeGreaterThan(0);
    expect(durationMs).toBeLessThanOrEqual(150);
  });

  it('emits first-screen-ready once when all visible tiles load or are unavailable, and again after refresh', async () => {
    summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 3 }] });
    let resolveItems!: (v: { items: FeedItem[]; nextCursor: string | null }) => void;
    itemsMock.mockImplementationOnce(
      () => new Promise((r) => { resolveItems = r; }),
    );
    const Feed = await load();
    const w = mountFeed(Feed, { tileHeight: 180 });
    await settle();

    // Still waiting on chunk 0 (placeholder in viewport) -> must not emit
    expect(w.emitted('first-screen-ready')).toBeUndefined();

    // Deliver 2 processed tiles + 1 unprocessed (unavailable) tile
    resolveItems({
      items: [mkItem(0), mkItem(1), mkItem(2, { processed: false })],
      nextCursor: null,
    });
    await settle();

    // Still waiting for f0 and f1 images to load
    expect(w.emitted('first-screen-ready')).toBeUndefined();

    const imgs = w.findAll('img.pf-img');
    expect(imgs.length).toBe(2);
    await imgs[0]!.trigger('load');
    await settle();
    expect(w.emitted('first-screen-ready')).toBeUndefined();

    await imgs[1]!.trigger('load');
    await settle();
    expect(w.emitted('first-screen-ready')).toHaveLength(1);

    // Extra load events must not re-emit
    await imgs[0]!.trigger('load');
    await settle();
    expect(w.emitted('first-screen-ready')).toHaveLength(1);

    // After refresh(), emits once more when the new first screen is ready
    itemsMock.mockResolvedValueOnce({
      items: [mkItem(10, { processed: false })],
      nextCursor: null,
    });
    summaryMock.mockResolvedValueOnce({ groups: [{ key: '2026-10', count: 1 }] });
    await (w.vm as unknown as { refresh: () => Promise<void> }).refresh();
    await settle();
    expect(w.emitted('first-screen-ready')).toHaveLength(2);
    w.unmount();
  });

  it('emits first-screen-ready once when feed has no tiles after first layout', async () => {
    summaryMock.mockResolvedValue({ groups: [] });
    const Feed = await load();
    const w = mountFeed(Feed);
    await settle();
    expect(w.emitted('first-screen-ready')).toHaveLength(1);
    w.unmount();
  });

  it('loads chunks at offset 200 and 400 for a 450-item group when another group has a supplementary item', async () => {
    const all450 = Array.from({ length: 450 }, (_, i) =>
      mkItem(i, {
        takenAt: new Date(Date.UTC(2026, 9, 28, 12, 0, 0) - i * 60_000).toISOString(),
        localTakenAt: new Date(Date.UTC(2026, 9, 28, 12, 0, 0) - i * 60_000).toISOString(),
      }),
    );
    const suppOtherGroup = {
      ...mkItem(9000, {
        fileId: 'yandex:/other/sep.jpg',
        hash: 'y-sep',
        takenAt: '2026-09-15T10:00:00.000Z',
        localTakenAt: '2026-09-15T10:00:00.000Z',
      }),
      previewSrc: '/api/yandex-disk/preview?path=%2Fother%2Fsep.jpg',
    };
    summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 450 }] });
    itemsAtMock.mockImplementation(async (_p, _g, _s, offset, limit) => ({
      items: all450.slice(offset, offset + limit),
    }));

    const Feed = await load();
    const w = mountFeed(Feed, {
      tileHeight: 180,
      supplementaryItems: [suppOtherGroup],
    });
    await settle();

    // Scroll to the end of the 450-item group
    const totalH = parseFloat((w.get('.pf-sizer').element as HTMLElement).style.height);
    await scrollTo(w, Math.max(0, totalH * 0.5));
    await scrollTo(w, Math.max(0, totalH - VIEWPORT));

    const offsets = itemsAtMock.mock.calls.map((c) => c[3]);
    expect(offsets).toContain(0);
    expect(offsets).toContain(200);
    expect(offsets).toContain(400);
    w.unmount();
  });

  it('loads chunks at offset 200 and 400 for a 450-item group when folderFilterId is set', async () => {
    const all450 = Array.from({ length: 450 }, (_, i) =>
      mkItem(i, {
        folderId: i % 2 === 0 ? 'fold-target' : 'fold-other',
        takenAt: new Date(Date.UTC(2026, 9, 28, 12, 0, 0) - i * 60_000).toISOString(),
        localTakenAt: new Date(Date.UTC(2026, 9, 28, 12, 0, 0) - i * 60_000).toISOString(),
      }),
    );
    summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 450 }] });
    itemsAtMock.mockImplementation(async (_p, _g, _s, offset, limit) => ({
      items: all450.slice(offset, offset + limit),
    }));

    const Feed = await load();
    const w = mountFeed(Feed, {
      tileHeight: 180,
      folderFilterId: 'fold-target',
    });
    await settle();

    // Scroll progressively to the bottom as chunks expand the filtered list
    for (let step = 0; step < 3; step++) {
      await scrollTo(w, Math.max(0, bottomOf(w)));
    }

    const offsets = itemsAtMock.mock.calls.map((c) => c[3]);
    expect(offsets).toContain(0);
    expect(offsets).toContain(200);
    expect(offsets).toContain(400);
    w.unmount();
  });

  it('refresh re-requests a previously failed thumbnail', async () => {
    vi.useFakeTimers();
    try {
      summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 1 }] });
      itemsAtMock.mockResolvedValue({ items: [mkItem(0)] });
      renditionMock.mockResolvedValue('/thumb/h0-v1');

      const Feed = await load();
      const w = mountFeed(Feed, { tileHeight: 180 });
      await settle();

      const img1 = w.get('img.pf-img');
      expect(img1.attributes('src')).toBe('/thumb/h0-v1');

      // First error -> retry after delay
      renditionMock.mockResolvedValueOnce('/thumb/h0-v2');
      await img1.trigger('error');
      await settle();
      vi.advanceTimersByTime(1000);
      await settle();

      // Second error -> permanently failed
      const img2 = w.get('img.pf-img');
      await img2.trigger('error');
      await settle();
      expect(w.find('img.pf-img').exists()).toBe(false);

      // Refresh should reset scheduler & thumbFailed and re-request the thumbnail
      renditionMock.mockResolvedValueOnce('/thumb/h0-v3');
      await (w.vm as unknown as { refresh: () => Promise<void> }).refresh();
      await settle();

      const imgAfterRefresh = w.find('img.pf-img');
      expect(imgAfterRefresh.exists()).toBe(true);
      expect(imgAfterRefresh.attributes('src')).toBe('/thumb/h0-v3');
      w.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('updating supplementaryItems preserves failed Q Space thumbnail state', async () => {
    vi.useFakeTimers();
    try {
      summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 1 }] });
      itemsAtMock.mockResolvedValue({ items: [mkItem(0)] });
      renditionMock.mockResolvedValue('/thumb/h0-v1');

      const supp1 = {
        ...mkItem(9001, {
          fileId: 'yandex:/s1.jpg',
          hash: 'ys1',
          takenAt: '2026-09-10T10:00:00.000Z',
          localTakenAt: '2026-09-10T10:00:00.000Z',
        }),
        previewSrc: '/api/yandex-disk/preview?path=%2Fs1.jpg',
      };
      const supp2 = {
        ...mkItem(9002, {
          fileId: 'yandex:/s2.jpg',
          hash: 'ys2',
          takenAt: '2026-09-11T10:00:00.000Z',
          localTakenAt: '2026-09-11T10:00:00.000Z',
        }),
        previewSrc: '/api/yandex-disk/preview?path=%2Fs2.jpg',
      };

      const Feed = await load();
      const w = mountFeed(Feed, { tileHeight: 180, supplementaryItems: [supp1] });
      await settle();

      // Fail Q Space tile f0 twice -> permanently failed
      await w.get('[data-file-id="f0"] img.pf-img').trigger('error');
      await settle();
      vi.advanceTimersByTime(1000);
      await settle();
      await w.get('[data-file-id="f0"] img.pf-img').trigger('error');
      await settle();
      expect(w.get('[data-file-id="f0"] .pf-nothumb').attributes('title')).toBeTruthy();

      // Update supplementaryItems -> Q Space tile f0 must stay unavailable (not cleared from thumbFailed)
      await w.setProps({ supplementaryItems: [supp1, supp2] });
      await settle();
      expect(w.get('[data-file-id="f0"] .pf-nothumb').attributes('title')).toBeTruthy();
      w.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('yandex tile uses previewSrc via scheduler', async () => {
    const yandexItems = Array.from({ length: 8 }, (_, i) =>
      mkItem(i, {
        fileId: `yandex:/Фото/y${i}.jpg`,
        hash: `yh${i}`,
        name: `y${i}.jpg`,
        processed: false,
        source: 'yandex',
        previewSrc: `/api/yandex-disk/thumb?path=%2F%D0%A4%D0%BE%D1%82%D0%BE%2Fy${i}.jpg&size=M&t=tok${i}`,
      }),
    );
    summaryMock.mockResolvedValue({
      groups: [{ key: '2026-10', count: yandexItems.length }],
    });
    itemsAtMock.mockResolvedValue({ items: yandexItems });

    const Feed = await load();
    const w = mountFeed(Feed, { tileHeight: 180, aspectMode: 'square' });
    await settle();

    // Scheduler grants at most THUMB_MAX_CONCURRENT (6) concurrently
    const imgsBeforeLoad = w.findAll('img.pf-img');
    expect(imgsBeforeLoad).toHaveLength(6);
    expect(renditionMock).not.toHaveBeenCalled();

    const firstImg = w.get('[data-file-id="yandex:/Фото/y0.jpg"] img.pf-img');
    expect(firstImg.attributes('src')).toContain('/api/yandex-disk/thumb?path=%2F%D0%A4%D0%BE%D1%82%D0%BE%2Fy0.jpg&size=M&t=tok0');
    expect(firstImg.attributes('referrerpolicy')).toBeUndefined();

    // Loading 2 granted tiles frees slots for the remaining 2
    await imgsBeforeLoad[0]!.trigger('load');
    await imgsBeforeLoad[1]!.trigger('load');
    await settle();
    expect(w.findAll('img.pf-img')).toHaveLength(8);
    w.unmount();
  });

  it('segments: share bar is placed before its items arrive in feed', async () => {
    const shareObj = {
      rootFolderId: 'root',
      rootName: 'Shared Root',
      ownerId: 'u-alice',
      ownerName: 'Alice',
    };
    const chunk0 = Array.from({ length: 200 }, (_, i) => mkItem(i));
    const chunk1 = [
      ...Array.from({ length: 50 }, (_, i) => mkItem(200 + i)),
      ...Array.from({ length: 3 }, (_, i) => mkItem(250 + i, { share: shareObj })),
    ];
    let resolveChunk1!: (v: { items: FeedItem[] }) => void;
    const chunk1Promise = new Promise<{ items: FeedItem[] }>((r) => {
      resolveChunk1 = r;
    });

    summaryMock.mockResolvedValue({
      groups: [
        {
          key: '2026-10',
          count: 253,
          segments: [
            { key: 'own', count: 250 },
            { key: 'root', count: 3, share: shareObj },
          ],
        },
      ],
    });
    itemsAtMock.mockImplementation(async (_p, _g, _s, offset) => {
      if (offset === 0) return { items: chunk0 };
      return chunk1Promise;
    });

    const Feed = await load();
    const w = mountFeed(Feed, { tileHeight: 160, aspectMode: 'square' });
    await settle();

    // Scroll down near where the share bar sits (~50 rows of 160px)
    const totalBefore = parseFloat((w.get('.pf-sizer').element as HTMLElement).style.height);
    await scrollTo(w, Math.max(0, totalBefore - VIEWPORT));
    const shareBarBefore = w.find('.pf-row[data-kind="share"]');
    expect(shareBarBefore.exists()).toBe(true);
    const shareTopBefore = parseFloat((shareBarBefore.element as HTMLElement).style.top);

    resolveChunk1({ items: chunk1 });
    await settle();

    const shareBarAfter = w.find('.pf-row[data-kind="share"]');
    expect(shareBarAfter.exists()).toBe(true);
    const shareTopAfter = parseFloat((shareBarAfter.element as HTMLElement).style.top);
    expect(shareTopAfter).toBe(shareTopBefore);
    w.unmount();
  });

  it('removeItems in chunk 0 drops later chunks and refetches them at the shifted offset', async () => {
    const shareObj = { rootFolderId: 'root', rootName: 'Shared Root', ownerId: 'u-alice', ownerName: 'Alice' };
    const own = (i: number) => mkItem(i);
    const shared = (i: number) => mkItem(i, { share: shareObj });
    const chunk0 = Array.from({ length: 200 }, (_, i) => own(i));
    const chunk1 = [
      ...Array.from({ length: 50 }, (_, i) => own(200 + i)),
      ...Array.from({ length: 3 }, (_, i) => shared(250 + i)),
    ];
    // server state after deleting f5: positions shift by one
    const chunk0After = [...chunk0.filter((it) => it.fileId !== 'f5'), own(200)];
    const chunk1After = chunk1.slice(1);
    let deleted = false;
    summaryMock.mockResolvedValue({
      groups: [
        {
          key: '2026-10',
          count: 253,
          segments: [
            { key: 'own', count: 250 },
            { key: 'root', count: 3, share: shareObj },
          ],
        },
      ],
    });
    itemsAtMock.mockImplementation(async (_p, _g, _s, offset) => {
      if (offset === 0) return { items: deleted ? chunk0After : chunk0 };
      return { items: deleted ? chunk1After : chunk1 };
    });

    const Feed = await load();
    const w = mountFeed(Feed, { tileHeight: 160, aspectMode: 'square' });
    await settle();
    await scrollTo(w, bottomOf(w));
    expect(itemsAtMock.mock.calls.filter((c) => c[3] === 200)).toHaveLength(1);

    deleted = true;
    (w.vm as unknown as { removeItems: (ids: string[]) => void }).removeItems(['f5']);
    await settle();
    await scrollTo(w, bottomOf(w));

    expect(itemsAtMock.mock.calls.filter((c) => c[3] === 200)).toHaveLength(2);
    // no gap at index 199: f200 was pulled into chunk 0 and chunk 1 starts at f201
    const ordered = (w.vm as unknown as { orderedItems: () => FeedItem[] }).orderedItems();
    expect(ordered).toHaveLength(252);
    expect(ordered[198]!.fileId).toBe('f199');
    expect(ordered[199]!.fileId).toBe('f200');
    expect(ordered[200]!.fileId).toBe('f201');
    // every share tile sits after the share bar, no own tile after it
    const rows = w.findAll('.pf-row');
    const shareTop = parseFloat((w.get('.pf-row[data-kind="share"]').element as HTMLElement).style.top);
    for (const r of rows) {
      const top = parseFloat((r.element as HTMLElement).style.top);
      const ids = r.findAll('[data-file-id]').map((e) => e.attributes('data-file-id')!);
      if (top > shareTop) expect(ids.every((id) => Number(id.slice(1)) >= 250)).toBe(true);
      else if (top < shareTop) expect(ids.every((id) => Number(id.slice(1)) < 250)).toBe(true);
    }
    // last own tile comes from the refetched chunk and is rendered above the share bar
    expect(w.find('[data-file-id="f249"]').exists()).toBe(true);
    w.unmount();
  });

  it('segments: unit with chunk 0 not loaded yet still places share bar and requests chunk 0', async () => {
    const shareObj = { rootFolderId: 'root', rootName: 'Shared Root', ownerId: 'u-alice', ownerName: 'Alice' };
    let resolveChunk0!: (v: { items: FeedItem[] }) => void;
    const chunk0Promise = new Promise<{ items: FeedItem[] }>((r) => {
      resolveChunk0 = r;
    });
    summaryMock.mockResolvedValue({
      groups: [
        {
          key: '2026-10',
          count: 10,
          segments: [
            { key: 'own', count: 7 },
            { key: 'root', count: 3, share: shareObj },
          ],
        },
      ],
    });
    itemsAtMock.mockImplementation(() => chunk0Promise);

    const Feed = await load();
    const w = mountFeed(Feed, { tileHeight: 160, aspectMode: 'square' });
    await settle();

    expect(itemsAtMock).toHaveBeenCalledWith(expect.anything(), '2026-10', null, 0, 200);
    expect(w.find('.pf-row[data-kind="share"]').exists()).toBe(true);
    resolveChunk0({ items: [...Array.from({ length: 7 }, (_, i) => mkItem(i)), ...Array.from({ length: 3 }, (_, i) => mkItem(7 + i, { share: shareObj }))] });
    await settle();
    w.unmount();
  });

  it('removeItems crossing a chunk boundary (401 -> 399) tops up chunk 0, refetches chunk 1, and loses no items', async () => {
    const allBefore = Array.from({ length: 401 }, (_, i) => mkItem(i));
    const removed = new Set(['f3', 'f7']);
    const allAfter = allBefore.filter((it) => !removed.has(it.fileId));
    let deleted = false;
    summaryMock.mockResolvedValue({
      groups: [{ key: '2026-10', count: 401 }],
    });
    itemsAtMock.mockImplementation(async (_p, _g, _s, offset, limit = 200) => {
      const src = deleted ? allAfter : allBefore;
      return { items: src.slice(offset, offset + limit) };
    });

    const Feed = await load();
    const w = mountFeed(Feed, { tileHeight: 160, aspectMode: 'square' });
    await settle();
    // Scroll through middle and bottom so chunks 0, 1, and 2 are all loaded
    const bottom = bottomOf(w);
    await scrollTo(w, Math.floor(bottom / 2));
    await scrollTo(w, bottom);
    expect(itemsAtMock.mock.calls.filter((c) => c[3] === 200)).toHaveLength(1);
    expect(itemsAtMock.mock.calls.filter((c) => c[3] === 400)).toHaveLength(1);

    deleted = true;
    (w.vm as unknown as { removeItems: (ids: string[]) => void }).removeItems(['f3', 'f7']);
    await settle();
    await scrollTo(w, bottomOf(w));

    expect(itemsAtMock.mock.calls.filter((c) => c[3] === 200)).toHaveLength(2);
    const ordered = (w.vm as unknown as { orderedItems: () => FeedItem[] }).orderedItems();
    expect(ordered).toHaveLength(399);
    expect(ordered.map((it) => it.fileId)).toEqual(allAfter.map((it) => it.fileId));
    expect(ordered[398]!.fileId).toBe('f400');
    w.unmount();
  });

  it('removeItems shrinking unit into chunk 0 (201 -> 199) pulls f200 from chunk 1 without losing it', async () => {
    const allBefore = Array.from({ length: 201 }, (_, i) => mkItem(i));
    const removed = new Set(['f1', 'f2']);
    const allAfter = allBefore.filter((it) => !removed.has(it.fileId));
    summaryMock.mockResolvedValue({
      groups: [{ key: '2026-10', count: 201 }],
    });
    itemsAtMock.mockImplementation(async (_p, _g, _s, offset, limit = 200) => ({
      items: allBefore.slice(offset, offset + limit),
    }));

    const Feed = await load();
    const w = mountFeed(Feed, { tileHeight: 160, aspectMode: 'square' });
    await settle();
    await scrollTo(w, bottomOf(w));
    expect(itemsAtMock.mock.calls.filter((c) => c[3] === 200)).toHaveLength(1);

    (w.vm as unknown as { removeItems: (ids: string[]) => void }).removeItems(['f1', 'f2']);
    await settle();

    const ordered = (w.vm as unknown as { orderedItems: () => FeedItem[] }).orderedItems();
    expect(ordered).toHaveLength(199);
    expect(ordered.map((it) => it.fileId)).toEqual(allAfter.map((it) => it.fileId));
    expect(ordered[198]!.fileId).toBe('f200');
    w.unmount();
  });

  describe('yandex indexing banner and found-more chip', () => {
    const unifiedParams = () => params({ sources: ['qspace', 'yandex'] });

    afterEach(() => {
      vi.useRealTimers();
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'visible',
      });
    });

    it('indexing banner shows count', async () => {
      vi.useFakeTimers();
      const items = Array.from({ length: 8 }, (_, i) => mkItem(i));
      summaryMock.mockResolvedValue({
        groups: [{ key: '2026-10', count: 8 }],
        yandex: { state: 'indexing', indexed: 42, lastFullAt: null },
      });
      itemsAtMock.mockResolvedValue({ items });

      const Feed = await load();
      const w = mountFeed(Feed, { params: unifiedParams(), tileHeight: 160, aspectMode: 'square' });
      await settle();

      const banner = w.find('[data-testid="yandex-indexing-banner"]');
      expect(banner.exists()).toBe(true);
      expect(banner.text()).toContain('Облако подключается: найдено 42');
      expect(w.find('[data-testid="yandex-found-more-chip"]').exists()).toBe(false);
      w.unmount();

      // Non-yandex feed does not show banner or start polling
      summaryMock.mockClear();
      const wQspace = mountFeed(Feed, { params: params({ sources: ['qspace'] }), tileHeight: 160, aspectMode: 'square' });
      await settle();
      expect(wQspace.find('[data-testid="yandex-indexing-banner"]').exists()).toBe(false);
      await vi.advanceTimersByTimeAsync(20_000);
      await settle();
      expect(summaryMock).toHaveBeenCalledTimes(1);
      wQspace.unmount();
    });

    it('growing counts show chip without relayout', async () => {
      vi.useFakeTimers();
      const items = Array.from({ length: 12 }, (_, i) => mkItem(i));
      summaryMock
        .mockResolvedValueOnce({
          groups: [{ key: '2026-10', count: 12 }],
          yandex: { state: 'indexing', indexed: 10, lastFullAt: null },
        })
        .mockResolvedValueOnce({
          groups: [
            { key: '2026-11', count: 5 },
            { key: '2026-10', count: 12 },
          ],
          yandex: { state: 'indexing', indexed: 25, lastFullAt: null },
        });
      itemsAtMock.mockResolvedValue({ items });

      const Feed = await load();
      const w = mountFeed(Feed, { params: unifiedParams(), tileHeight: 160, aspectMode: 'square' });
      await settle();

      const sizerBefore = (w.get('.pf-sizer').element as HTMLElement).style.height;
      const rowTopsBefore = w.findAll('.pf-row[data-kind="tiles"]').map((r) => (r.element as HTMLElement).style.top);
      const tileIdsBefore = w.findAll('[data-file-id]').map((e) => e.attributes('data-file-id'));

      await vi.advanceTimersByTimeAsync(10_000);
      await settle();

      expect(summaryMock).toHaveBeenCalledTimes(2);
      expect(w.get('[data-testid="yandex-indexing-banner"]').text()).toContain('Облако подключается: найдено 25');
      const chip = w.find('[data-testid="yandex-found-more-chip"]');
      expect(chip.exists()).toBe(true);
      expect(chip.text()).toContain('Найдено ещё 5 — обновить');

      // Layout and tile tops must not have changed
      expect((w.get('.pf-sizer').element as HTMLElement).style.height).toBe(sizerBefore);
      const rowTopsAfter = w.findAll('.pf-row[data-kind="tiles"]').map((r) => (r.element as HTMLElement).style.top);
      const tileIdsAfter = w.findAll('[data-file-id]').map((e) => e.attributes('data-file-id'));
      expect(rowTopsAfter).toEqual(rowTopsBefore);
      expect(tileIdsAfter).toEqual(tileIdsBefore);
      w.unmount();
    });

    it('chip refresh keeps anchor', async () => {
      vi.useFakeTimers();
      const octItems = Array.from({ length: 40 }, (_, i) => mkItem(i));
      const novItems = Array.from({ length: 20 }, (_, i) =>
        mkItem(1000 + i, {
          takenAt: '2026-11-15T12:00:00.000Z',
          localTakenAt: '2026-11-15T12:00:00.000Z',
        }),
      );
      summaryMock
        .mockResolvedValueOnce({
          groups: [{ key: '2026-10', count: 40 }],
          yandex: { state: 'indexing', indexed: 40, lastFullAt: null },
        })
        .mockResolvedValueOnce({
          groups: [
            { key: '2026-11', count: 20 },
            { key: '2026-10', count: 40 },
          ],
          yandex: { state: 'ready', indexed: 60, lastFullAt: '2026-12-12T10:00:00.000Z' },
        })
        .mockResolvedValueOnce({
          groups: [
            { key: '2026-11', count: 20 },
            { key: '2026-10', count: 40 },
          ],
          yandex: { state: 'ready', indexed: 60, lastFullAt: '2026-12-12T10:00:00.000Z' },
        });
      itemsAtMock.mockImplementation(async (_p, g) => ({
        items: g === '2026-11' ? novItems : octItems,
      }));

      const Feed = await load();
      const w = mountFeed(Feed, { params: unifiedParams(), tileHeight: 160, aspectMode: 'square' });
      await settle();

      // Scroll down into 2026-10 (compatible with fake timers)
      const scrollerEl = w.get('.pf-scroller').element as HTMLElement;
      scrollerEl.scrollTop = 400;
      scrollerEl.dispatchEvent(new Event('scroll'));
      await vi.advanceTimersByTimeAsync(100);
      await settle();

      const scrollBefore = scrollerEl.scrollTop;
      const anchorTileId = topVisibleFile(w, scrollBefore);
      const anchorRelBefore = rowTopOfFile(w, anchorTileId) - scrollBefore;

      // Poll detects +20 items in 2026-11
      await vi.advanceTimersByTimeAsync(10_000);
      await settle();

      const chip = w.get('[data-testid="yandex-found-more-chip"]');
      expect(chip.text()).toContain('Найдено ещё 20 — обновить');

      await chip.trigger('click');
      await settle();

      expect(w.find('[data-testid="yandex-found-more-chip"]').exists()).toBe(false);
      // Anchor tile must still be visible at the same relative offset from scrollTop
      const scrollAfter = scrollerEl.scrollTop;
      expect(scrollAfter).toBeGreaterThan(scrollBefore);
      const anchorRelAfter = rowTopOfFile(w, anchorTileId) - scrollAfter;
      expect(Math.abs(anchorRelAfter - anchorRelBefore)).toBeLessThanOrEqual(1);
      w.unmount();
    });

    it('polling stops when ready', async () => {
      vi.useFakeTimers();
      const items = Array.from({ length: 10 }, (_, i) => mkItem(i));
      summaryMock
        .mockResolvedValueOnce({
          groups: [{ key: '2026-10', count: 10 }],
          yandex: { state: 'indexing', indexed: 10, lastFullAt: null },
        })
        .mockResolvedValueOnce({
          groups: [{ key: '2026-10', count: 17 }],
          yandex: { state: 'ready', indexed: 17, lastFullAt: '2026-12-12T10:00:00.000Z' },
        });
      itemsAtMock.mockResolvedValue({ items });

      const Feed = await load();
      const w = mountFeed(Feed, { params: unifiedParams(), tileHeight: 160, aspectMode: 'square' });
      await settle();
      expect(w.find('[data-testid="yandex-indexing-banner"]').exists()).toBe(true);

      await vi.advanceTimersByTimeAsync(10_000);
      await settle();

      // Banner hides on ready, chip remains until clicked
      expect(w.find('[data-testid="yandex-indexing-banner"]').exists()).toBe(false);
      expect(w.get('[data-testid="yandex-found-more-chip"]').text()).toContain('Найдено ещё 7 — обновить');

      // No further polling after ready
      await vi.advanceTimersByTimeAsync(30_000);
      await settle();
      expect(summaryMock).toHaveBeenCalledTimes(2);
      w.unmount();
    });

    it('polling pauses when document is hidden and resumes on visibilitychange', async () => {
      vi.useFakeTimers();
      const items = Array.from({ length: 8 }, (_, i) => mkItem(i));
      summaryMock.mockResolvedValue({
        groups: [{ key: '2026-10', count: 8 }],
        yandex: { state: 'indexing', indexed: 8, lastFullAt: null },
      });
      itemsAtMock.mockResolvedValue({ items });

      const Feed = await load();
      const w = mountFeed(Feed, { params: unifiedParams(), tileHeight: 160, aspectMode: 'square' });
      await settle();
      expect(summaryMock).toHaveBeenCalledTimes(1);

      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));

      await vi.advanceTimersByTimeAsync(30_000);
      await settle();
      expect(summaryMock).toHaveBeenCalledTimes(1);

      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));

      await vi.advanceTimersByTimeAsync(10_000);
      await settle();
      expect(summaryMock).toHaveBeenCalledTimes(2);
      w.unmount();
    });

    it('error banner shows retry button that re-fetches summary', async () => {
      vi.useFakeTimers();
      const items = Array.from({ length: 8 }, (_, i) => mkItem(i));
      summaryMock
        .mockResolvedValueOnce({
          groups: [{ key: '2026-10', count: 8 }],
          yandex: { state: 'error', indexed: 8, lastFullAt: null },
        })
        .mockResolvedValueOnce({
          groups: [{ key: '2026-10', count: 8 }],
          yandex: { state: 'indexing', indexed: 12, lastFullAt: null },
        });
      itemsAtMock.mockResolvedValue({ items });

      const Feed = await load();
      const w = mountFeed(Feed, { params: unifiedParams(), tileHeight: 160, aspectMode: 'square' });
      await settle();

      const errBanner = w.find('[data-testid="yandex-error-banner"]');
      expect(errBanner.exists()).toBe(true);
      const retryBtn = w.find('[data-testid="yandex-retry-btn"]');
      expect(retryBtn.exists()).toBe(true);
      expect(retryBtn.text()).toContain('Повторить');

      // No polling while in error state
      await vi.advanceTimersByTimeAsync(20_000);
      await settle();
      expect(summaryMock).toHaveBeenCalledTimes(1);

      await retryBtn.trigger('click');
      await settle();
      expect(summaryMock).toHaveBeenCalledTimes(2);
      expect(w.find('[data-testid="yandex-error-banner"]').exists()).toBe(false);
      expect(w.get('[data-testid="yandex-indexing-banner"]').text()).toContain('Облако подключается: найдено 12');
      w.unmount();
    });

    it('polling and banner stop when sources no longer include yandex', async () => {
      vi.useFakeTimers();
      const items = Array.from({ length: 8 }, (_, i) => mkItem(i));
      summaryMock.mockResolvedValue({
        groups: [{ key: '2026-10', count: 8 }],
        yandex: { state: 'indexing', indexed: 8, lastFullAt: null },
      });
      itemsAtMock.mockResolvedValue({ items });

      const Feed = await load();
      const w = mountFeed(Feed, { params: unifiedParams(), tileHeight: 160, aspectMode: 'square' });
      await settle();
      expect(w.find('[data-testid="yandex-indexing-banner"]').exists()).toBe(true);

      await w.setProps({ params: params({ sources: ['qspace'] }) });
      await settle();
      expect(w.find('[data-testid="yandex-indexing-banner"]').exists()).toBe(false);
      const callsAfterSwitch = summaryMock.mock.calls.length;

      await vi.advanceTimersByTimeAsync(20_000);
      await settle();
      expect(summaryMock).toHaveBeenCalledTimes(callsAfterSwitch);
      w.unmount();
    });

    it('notice and chip mount in bottom floating stack without affecting scroller coordinates or sticky head', async () => {
      vi.useFakeTimers();
      const items = Array.from({ length: 40 }, (_, i) => mkItem(i));
      summaryMock
        .mockResolvedValueOnce({
          groups: [{ key: '2026-10', count: 40 }],
          yandex: { state: 'indexing', indexed: 15, lastFullAt: null },
        })
        .mockResolvedValueOnce({
          groups: [{ key: '2026-10', count: 45 }],
          yandex: { state: 'indexing', indexed: 30, lastFullAt: null },
        })
        .mockResolvedValueOnce({
          groups: [{ key: '2026-10', count: 45 }],
          yandex: { state: 'ready', indexed: 45, lastFullAt: '2026-12-12T10:00:00.000Z' },
        });
      itemsAtMock.mockResolvedValue({ items });

      const Feed = await load();
      const w = mountFeed(Feed, { params: unifiedParams(), tileHeight: 160, aspectMode: 'square' });
      await settle();

      const feedEl = w.get('[data-testid="photos-feed"]').element as HTMLElement;
      const scrollerEl = w.get('.pf-scroller').element as HTMLElement;
      const sizerEl = w.get('.pf-sizer').element as HTMLElement;
      const stackEl = w.get('[data-testid="yandex-status-bar"]').element as HTMLElement;
      expect(scrollerEl.firstElementChild).toBe(sizerEl);
      expect(stackEl.parentElement).toBe(feedEl);
      expect(scrollerEl.contains(stackEl)).toBe(false);

      // Scroll down to engage sticky-head
      scrollerEl.scrollTop = 200;
      scrollerEl.dispatchEvent(new Event('scroll'));
      await vi.advanceTimersByTimeAsync(100);
      await settle();

      const stickBefore = w.find('[data-testid="sticky-head"]');
      expect(stickBefore.exists()).toBe(true);
      expect(stickBefore.element.parentElement).toBe(feedEl);
      const scrollBefore = scrollerEl.scrollTop;
      const rowTopsBefore = w.findAll('.pf-row[data-kind="tiles"]').map((r) => (r.element as HTMLElement).style.top);

      // Poll 1: chip mounts in stack right after notice pill; scrollTop and tile tops unchanged
      await vi.advanceTimersByTimeAsync(10_000);
      await settle();
      const bannerEl = w.get('[data-testid="yandex-indexing-banner"]').element as HTMLElement;
      const chipEl = w.get('[data-testid="yandex-found-more-chip"]').element as HTMLElement;
      expect(bannerEl.parentElement).toBe(stackEl);
      expect(chipEl.parentElement).toBe(stackEl);
      expect(bannerEl.nextElementSibling).toBe(chipEl);
      expect(scrollerEl.scrollTop).toBe(scrollBefore);
      expect(w.findAll('.pf-row[data-kind="tiles"]').map((r) => (r.element as HTMLElement).style.top)).toEqual(rowTopsBefore);

      // Poll 2: notice unmounts on ready, chip stays; scrollTop, tile tops, and sticky-head unchanged
      await vi.advanceTimersByTimeAsync(10_000);
      await settle();
      expect(w.find('[data-testid="yandex-indexing-banner"]').exists()).toBe(false);
      expect(w.find('[data-testid="yandex-found-more-chip"]').exists()).toBe(true);
      expect(scrollerEl.scrollTop).toBe(scrollBefore);
      expect(w.findAll('.pf-row[data-kind="tiles"]').map((r) => (r.element as HTMLElement).style.top)).toEqual(rowTopsBefore);
      expect(w.find('[data-testid="sticky-head"]').exists()).toBe(true);
      w.unmount();
    });

    it('bottom floating stack (notice and chip) is hidden in selection mode', async () => {
      vi.useFakeTimers();
      const items = Array.from({ length: 8 }, (_, i) => mkItem(i));
      summaryMock
        .mockResolvedValueOnce({
          groups: [{ key: '2026-10', count: 8 }],
          yandex: { state: 'indexing', indexed: 8, lastFullAt: null },
        })
        .mockResolvedValueOnce({
          groups: [{ key: '2026-10', count: 14 }],
          yandex: { state: 'indexing', indexed: 14, lastFullAt: null },
        });
      itemsAtMock.mockResolvedValue({ items });

      const Feed = await load();
      const w = mountFeed(Feed, { params: unifiedParams(), tileHeight: 160, aspectMode: 'square' });
      await settle();

      await vi.advanceTimersByTimeAsync(10_000);
      await settle();

      expect(w.find('[data-testid="yandex-indexing-banner"]').exists()).toBe(true);
      expect(w.find('[data-testid="yandex-found-more-chip"]').exists()).toBe(true);

      // Hidden while selection mode is active
      await w.setProps({ selected: new Set(['f0']) });
      await nextTick();
      expect(w.find('[data-testid="yandex-status-bar"]').exists()).toBe(false);
      expect(w.find('[data-testid="yandex-indexing-banner"]').exists()).toBe(false);
      expect(w.find('[data-testid="yandex-found-more-chip"]').exists()).toBe(false);

      // Reappears when selection is cleared
      await w.setProps({ selected: new Set() });
      await nextTick();
      expect(w.find('[data-testid="yandex-status-bar"]').exists()).toBe(true);
      expect(w.find('[data-testid="yandex-indexing-banner"]').exists()).toBe(true);
      expect(w.find('[data-testid="yandex-found-more-chip"]').exists()).toBe(true);
      w.unmount();
    });

    it('found-more chip stays visible when refresh fails', async () => {
      vi.useFakeTimers();
      const items = Array.from({ length: 8 }, (_, i) => mkItem(i));
      summaryMock
        .mockResolvedValueOnce({
          groups: [{ key: '2026-10', count: 8 }],
          yandex: { state: 'indexing', indexed: 8, lastFullAt: null },
        })
        .mockResolvedValueOnce({
          groups: [{ key: '2026-10', count: 13 }],
          yandex: { state: 'ready', indexed: 13, lastFullAt: '2026-12-12T10:00:00.000Z' },
        })
        .mockRejectedValueOnce(new Error('network error'));
      itemsAtMock.mockResolvedValue({ items });

      const Feed = await load();
      const w = mountFeed(Feed, { params: unifiedParams(), tileHeight: 160, aspectMode: 'square' });
      await settle();

      await vi.advanceTimersByTimeAsync(10_000);
      await settle();

      const chip = w.get('[data-testid="yandex-found-more-chip"]');
      expect(chip.text()).toContain('Найдено ещё 5 — обновить');

      await chip.trigger('click');
      await settle();

      const chipAfter = w.find('[data-testid="yandex-found-more-chip"]');
      expect(chipAfter.exists()).toBe(true);
      expect(chipAfter.text()).toContain('Найдено ещё 5 — обновить');
      expect((chipAfter.element as HTMLButtonElement).disabled).toBe(false);
      w.unmount();
    });

    it('found-more chip and yandex status clear immediately on params change', async () => {
      vi.useFakeTimers();
      const items = Array.from({ length: 8 }, (_, i) => mkItem(i));
      let resolveNext!: (v: FeedSummaryResponse) => void;
      summaryMock
        .mockResolvedValueOnce({
          groups: [{ key: '2026-10', count: 8 }],
          yandex: { state: 'indexing', indexed: 8, lastFullAt: null },
        })
        .mockResolvedValueOnce({
          groups: [{ key: '2026-10', count: 12 }],
          yandex: { state: 'indexing', indexed: 12, lastFullAt: null },
        })
        .mockImplementationOnce(
          () =>
            new Promise<FeedSummaryResponse>((r) => {
              resolveNext = r;
            }),
        );
      itemsAtMock.mockResolvedValue({ items });

      const Feed = await load();
      const w = mountFeed(Feed, { params: unifiedParams(), tileHeight: 160, aspectMode: 'square' });
      await settle();

      await vi.advanceTimersByTimeAsync(10_000);
      await settle();
      expect(w.find('[data-testid="yandex-indexing-banner"]').exists()).toBe(true);
      expect(w.find('[data-testid="yandex-found-more-chip"]').exists()).toBe(true);

      await w.setProps({ params: params({ filter: 'photo', sources: ['qspace', 'yandex'] }) });
      await nextTick();
      expect(w.find('[data-testid="yandex-indexing-banner"]').exists()).toBe(false);
      expect(w.find('[data-testid="yandex-found-more-chip"]').exists()).toBe(false);

      resolveNext({ groups: [{ key: '2026-10', count: 4 }], yandex: { state: 'ready', indexed: 12, lastFullAt: '2026-12-12T10:00:00.000Z' } });
      await settle();
      w.unmount();
    });

    it('C1: unified-feed Yandex tile reflects prefs.isFavorite reactively even when hub returns favorite=false', async () => {
      const yId = 'yandex:/Фото/fav_tile.jpg';
      const yItem = mkItem(0, {
        fileId: yId,
        source: 'yandex',
        favorite: false,
        processed: false,
        thumbUrl: '/api/yandex-disk/thumb?path=%2F%D0%A4%D0%BE%D1%82%D0%BE%2Ffav_tile.jpg&size=M',
      });
      summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 1 }] });
      itemsAtMock.mockResolvedValue({ items: [yItem] });

      const Feed = await load();
      const { useExplorerLayoutPrefs: getPrefs, resetExplorerLayoutPrefs: resetPrefs } = await import('../../composables/useExplorerLayoutPrefs');
      getPrefs().addFavorites([yId]);

      const w = mountFeed(Feed, { params: unifiedParams(), tileHeight: 160, aspectMode: 'square' });
      await settle();

      const favBtn = w.get(`[data-file-id="${yId}"] .pf-fav-btn`);
      expect(favBtn.classes()).toContain('is-fav');

      getPrefs().toggleFavorite(yId);
      await nextTick();
      expect(w.get(`[data-file-id="${yId}"] .pf-fav-btn`).classes()).not.toContain('is-fav');
      resetPrefs(true);
      w.unmount();
    });

    it('C2: deferLoad holds initial summary request and fires once when released with updated params', async () => {
      summaryMock.mockResolvedValue({ groups: [{ key: '2026-10', count: 2 }] });
      itemsAtMock.mockResolvedValue({ items: [mkItem(0), mkItem(1)] });

      const Feed = await load();
      const w = mountFeed(Feed, { params: params({ sources: ['qspace'] }), deferLoad: true, tileHeight: 160, aspectMode: 'square' });
      await settle();
      expect(summaryMock).not.toHaveBeenCalled();

      // Release deferLoad and switch sources in the same update -> exactly one summary request
      await w.setProps({ deferLoad: false, params: unifiedParams() });
      await settle();
      expect(summaryMock).toHaveBeenCalledTimes(1);
      expect(summaryMock.mock.calls[0]?.[0]?.sources).toEqual(['qspace', 'yandex']);
      w.unmount();
    });

    it('I1: pf-yandex-stack--scrub is gated on scrubOverlay && scrubWorthIt && groups.length > 0', async () => {
      // Simulate narrow mobile viewport (scrubOverlay = true) with only 2 items (not tall enough for scrubWorthIt)
      const origMatchMedia = window.matchMedia;
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('max-width'),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })) as unknown as typeof window.matchMedia;

      try {
        summaryMock.mockResolvedValue({
          groups: [{ key: '2026-10', count: 2 }],
          yandex: { state: 'indexing', indexed: 2, lastFullAt: null },
        });
        itemsAtMock.mockResolvedValue({ items: [mkItem(0), mkItem(1)] });

        const Feed = await load();
        const w = mountFeed(Feed, { params: unifiedParams(), tileHeight: 160, aspectMode: 'square' });
        await settle();

        const stack = w.get('[data-testid="yandex-status-bar"]');
        expect(stack.classes()).not.toContain('pf-yandex-stack--scrub');
        w.unmount();
      } finally {
        window.matchMedia = origMatchMedia;
      }
    });

    it('M3: pollYandexSummary stops after 5 consecutive failures and shows error banner', async () => {
      vi.useFakeTimers();
      const items = Array.from({ length: 4 }, (_, i) => mkItem(i));
      summaryMock
        .mockResolvedValueOnce({
          groups: [{ key: '2026-10', count: 4 }],
          yandex: { state: 'indexing', indexed: 4, lastFullAt: null },
        })
        .mockRejectedValue(new Error('503 service unavailable'));
      itemsAtMock.mockResolvedValue({ items });

      const Feed = await load();
      const w = mountFeed(Feed, { params: unifiedParams(), tileHeight: 160, aspectMode: 'square' });
      await settle();

      expect(w.find('[data-testid="yandex-indexing-banner"]').exists()).toBe(true);
      expect(summaryMock).toHaveBeenCalledTimes(1);

      // 5 consecutive polling errors
      for (let i = 0; i < 5; i++) {
        await vi.advanceTimersByTimeAsync(10_000);
        await settle();
      }
      expect(summaryMock).toHaveBeenCalledTimes(6);
      expect(w.find('[data-testid="yandex-error-banner"]').exists()).toBe(true);
      expect(w.find('[data-testid="yandex-indexing-banner"]').exists()).toBe(false);

      // Polling must stop after 5th error
      await vi.advanceTimersByTimeAsync(30_000);
      await settle();
      expect(summaryMock).toHaveBeenCalledTimes(6);

      // Manual Retry works again
      summaryMock.mockResolvedValueOnce({
        groups: [{ key: '2026-10', count: 4 }],
        yandex: { state: 'ready', indexed: 4, lastFullAt: '2026-12-12T10:00:00.000Z' },
      });
      await w.get('[data-testid="yandex-retry-btn"]').trigger('click');
      await settle();
      expect(summaryMock).toHaveBeenCalledTimes(7);
      expect(summaryMock).toHaveBeenLastCalledWith(expect.objectContaining({ sources: ['qspace', 'yandex'] }), { retryYandex: true });
      expect(w.find('[data-testid="yandex-error-banner"]').exists()).toBe(false);
      w.unmount();
    });

    it('dismissing the error banner hides it and remembers dismissal across remounts until state recovers', async () => {
      localStorage.removeItem('qspace.photos.yandexNoticeDismissed');
      const items = Array.from({ length: 4 }, (_, i) => mkItem(i));
      const errResponse = {
        groups: [{ key: '2026-10', count: 4 }],
        yandex: { state: 'error' as const, indexed: 6865, lastFullAt: null },
      };
      summaryMock.mockResolvedValue(errResponse);
      itemsAtMock.mockResolvedValue({ items });

      const Feed = await load();
      const w1 = mountFeed(Feed, { params: unifiedParams(), tileHeight: 160, aspectMode: 'square' });
      await settle();

      expect(w1.find('[data-testid="yandex-error-banner"]').exists()).toBe(true);
      await w1.get('[data-testid="yandex-dismiss-btn"]').trigger('click');
      await nextTick();
      expect(w1.find('[data-testid="yandex-error-banner"]').exists()).toBe(false);
      expect(localStorage.getItem('qspace.photos.yandexNoticeDismissed')).toBe('error:6865:');
      w1.unmount();

      // Remounting with the same error stays dismissed (no nagging on tab reopen).
      const w2 = mountFeed(Feed, { params: unifiedParams(), tileHeight: 160, aspectMode: 'square' });
      await settle();
      expect(w2.find('[data-testid="yandex-error-banner"]').exists()).toBe(false);
      w2.unmount();

      // Once indexing recovers to ready, stored dismissal is cleared for future errors.
      summaryMock.mockResolvedValueOnce({
        groups: [{ key: '2026-10', count: 4 }],
        yandex: { state: 'ready', indexed: 6865, lastFullAt: '2026-12-21T10:00:00.000Z' },
      });
      const w3 = mountFeed(Feed, { params: unifiedParams(), tileHeight: 160, aspectMode: 'square' });
      await settle();
      expect(localStorage.getItem('qspace.photos.yandexNoticeDismissed')).toBeNull();
      w3.unmount();
    });

    it('dismissing the indexing banner hides the pill while keeping single-row FAB-clear CSS', async () => {
      localStorage.removeItem('qspace.photos.yandexNoticeDismissed');
      const items = Array.from({ length: 4 }, (_, i) => mkItem(i));
      summaryMock.mockResolvedValue({
        groups: [{ key: '2026-10', count: 4 }],
        yandex: { state: 'indexing', indexed: 6865, lastFullAt: null },
      });
      itemsAtMock.mockResolvedValue({ items });

      const Feed = await load();
      const w = mountFeed(Feed, { params: unifiedParams(), tileHeight: 160, aspectMode: 'square' });
      await settle();

      expect(w.find('[data-testid="yandex-indexing-banner"]').exists()).toBe(true);
      await w.get('[data-testid="yandex-dismiss-btn"]').trigger('click');
      await nextTick();
      expect(w.find('[data-testid="yandex-indexing-banner"]').exists()).toBe(false);
      w.unmount();

      const { readFileSync } = await import('node:fs');
      const { resolve } = await import('node:path');
      const sfc = readFileSync(resolve(__dirname, 'PhotosFeed.vue'), 'utf8');
      expect(sfc).toMatch(/\.pf-yandex-banner\s*\{[^}]*flex-wrap:\s*nowrap;/s);
      expect(sfc).toMatch(/\.pf-yandex-dismiss\s*\{[^}]*min-width:\s*44px;\s*min-height:\s*44px;/s);
      expect(sfc).toMatch(/\.pf-yandex-btn::after\s*\{[^}]*inset:\s*-5px\s+0;/s);
      expect(sfc).toMatch(/@media\s*\(max-width:\s*768px\)\s*\{[^}]*\.pf-yandex-stack\s*\{[^}]*bottom:\s*calc\(82px\s*\+\s*env\(safe-area-inset-bottom,\s*0px\)\);/s);
      expect(sfc).toMatch(/\.dashboard-view\.is-android-app\s+\.pf-yandex-stack,\s*\.is-android-app\s+\.pf\s+\.pf-yandex-stack\s*\{[^}]*bottom:\s*calc\(136px\s*\+\s*env\(safe-area-inset-bottom,\s*0px\)\);/s);
    });
  });
});
