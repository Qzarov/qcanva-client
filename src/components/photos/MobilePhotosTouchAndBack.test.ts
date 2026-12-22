// @vitest-environment jsdom

import fs from 'node:fs';
import path from 'node:path';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, nextTick } from 'vue';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedGroup, FeedItem, FeedParams } from '../../api/photos';
import { COARSE_POINTER, LAYOUT } from '../../composables/layoutMedia';
import { runBackHandlers } from '../../composables/useBackHandler';
import { resetExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { resetSpaces } from '../../composables/useSpaces';
import { resetYandexDiskStatus } from '../../composables/useYandexDisk';
import { resetYandexMediaLibraryForTests } from '../../composables/useYandexMediaLibrary';

const summaryMock = vi.hoisted(() => vi.fn<(p: FeedParams) => Promise<{ groups: FeedGroup[] }>>());
const itemsMock = vi.hoisted(() => vi.fn());
const albumsMock = vi.hoisted(() => vi.fn());
const searchMock = vi.hoisted(() => vi.fn());
const editMock = vi.hoisted(() => vi.fn());
const renditionMock = vi.hoisted(() => vi.fn<(hash: string, size: string) => Promise<string>>());
const getTrashMock = vi.hoisted(() => vi.fn());
const trashFileMock = vi.hoisted(() => vi.fn());
const getDownloadLinkMock = vi.hoisted(() => vi.fn());
const downloadDriveFileMock = vi.hoisted(() => vi.fn());
const spacesListMock = vi.hoisted(() => vi.fn());

vi.mock('../../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/client')>();
  return {
    ...actual,
    isAuthenticated: () => true,
  };
});

vi.mock('../../api/spaces', () => ({
  spacesApi: {
    list: spacesListMock,
    get: vi.fn().mockResolvedValue({ id: 'a1', name: 'Trip', role: 'owner', items: [] }),
    feed: vi.fn().mockResolvedValue({ items: [] }),
    addItems: vi.fn().mockResolvedValue({ added: 1 }),
    create: vi.fn().mockResolvedValue({ id: 'sp-new' }),
    removeItems: vi.fn().mockResolvedValue({ removed: 0 }),
  },
}));

vi.mock('../../api/photos', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/photos')>();
  return {
    ...actual,
    isPhotosMock: vi.fn(() => false),
    renditionUrl: renditionMock,
    invalidateRenditionToken: vi.fn(),
    photosApi: {
      ...actual.photosApi,
      summary: summaryMock,
      items: itemsMock,
      albums: albumsMock,
      search: searchMock,
      edit: editMock,
      details: vi.fn().mockRejectedValue(new Error('no details')),
      getPreference: vi.fn().mockResolvedValue(null),
      putPreference: vi.fn().mockResolvedValue(undefined),
    },
  };
});

vi.mock('../../api/drive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/drive')>();
  return {
    ...actual,
    downloadDriveFile: downloadDriveFileMock,
    driveApi: {
      ...actual.driveApi,
      getDownloadLink: getDownloadLinkMock,
      getTrash: getTrashMock,
      trashFile: trashFileMock,
      moveFile: vi.fn().mockResolvedValue({}),
    },
  };
});

function lastSelection(w: VueWrapper): unknown[] | undefined {
  const ev = w.emitted('set-selection');
  return ev ? ev[ev.length - 1] : undefined;
}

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
    folderId: 'fold1',
    favorite: false,
    albumIds: [],
    thumbhash: null,
    share: null,
    ...over,
  };
}

function makePointerEvent(
  type: string,
  opts: {
    pointerType?: 'touch' | 'mouse';
    pointerId?: number;
    clientX?: number;
    clientY?: number;
    button?: number;
  } = {},
): Event {
  const ev = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: opts.clientX ?? 20,
    clientY: opts.clientY ?? 20,
    button: opts.button ?? 0,
  });
  Object.defineProperty(ev, 'pointerType', { value: opts.pointerType ?? 'touch', configurable: true });
  Object.defineProperty(ev, 'pointerId', { value: opts.pointerId ?? 1, configurable: true });
  return ev;
}

function stubMediaMatches(opts: { coarse?: boolean; compact?: boolean }): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches:
        (query === COARSE_POINTER && Boolean(opts.coarse))
        || (query === LAYOUT.canvasCompact && Boolean(opts.compact))
        || (query === LAYOUT.dashboardPhone && Boolean(opts.compact)),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

const protoDescriptors: Record<string, PropertyDescriptor | undefined> = {};

beforeAll(() => {
  for (const k of ['clientWidth', 'clientHeight', 'scrollTop']) {
    protoDescriptors[k] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, k);
  }
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 800 });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 });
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

describe('Mobile Photos touch interactions, safe-area CSS, and LIFO Android back', () => {
  let activeWrapper: VueWrapper | null = null;

  beforeEach(() => {
    localStorage.clear();
    resetExplorerLayoutPrefs();
    resetSpaces();
    resetYandexDiskStatus();
    resetYandexMediaLibraryForTests();
    summaryMock.mockReset().mockResolvedValue({ groups: [{ key: '2026-10', count: 3 }] });
    itemsMock.mockReset().mockResolvedValue({
      items: [mkItem(0), mkItem(1), mkItem(2)],
      nextCursor: null,
    });
    albumsMock.mockReset().mockResolvedValue([{ id: 'alb1', name: 'Отпуск', count: 2, bytes: 100, createdAt: '', addedAt: '', coverFileIds: [] }]);
    searchMock.mockReset().mockResolvedValue({ items: [mkItem(0), mkItem(1)], nextCursor: null });
    editMock.mockReset().mockResolvedValue({});
    renditionMock.mockReset().mockImplementation(async (hash, size) => `blob:${hash}:${size ?? 'thumb'}`);
    getTrashMock.mockReset().mockResolvedValue({ items: [] });
    trashFileMock.mockReset().mockResolvedValue({});
    getDownloadLinkMock.mockReset().mockResolvedValue({ url: '/api/drive/files/f0/download?token=t', expiresAt: '' });
    downloadDriveFileMock.mockReset().mockResolvedValue(undefined);
    spacesListMock.mockReset().mockResolvedValue([]);
    stubMediaMatches({ coarse: false, compact: false });
  });

  afterEach(() => {
    activeWrapper?.unmount();
    activeWrapper = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  describe('PhotosFeed touch & desktop B-030', () => {
    it('disables draggable on coarse pointer and keeps it enabled on desktop', async () => {
      const { default: PhotosFeed } = await import('./PhotosFeed.vue');
      const params: FeedParams = {
        sort: [{ key: 'date', desc: true }],
        levels: ['date'],
        period: 'month',
        filter: 'all',
        shared: true,
      };

      stubMediaMatches({ coarse: false });
      activeWrapper = mount(PhotosFeed, {
        props: { params, captionOnTile: [], tile: 'm', selected: new Set<string>(), current: null },
        attachTo: document.body,
      });
      await flushPromises();
      expect(activeWrapper.get('[data-file-id="f0"]').attributes('draggable')).toBe('true');
      activeWrapper.unmount();

      stubMediaMatches({ coarse: true });
      activeWrapper = mount(PhotosFeed, {
        props: { params, captionOnTile: [], tile: 'm', selected: new Set<string>(), current: null },
        attachTo: document.body,
      });
      await flushPromises();
      expect(activeWrapper.get('[data-file-id="f0"]').attributes('draggable')).toBe('false');
    });

    it('opens PhotoViewer on 1-tap touch, preserves desktop B-030 calm click, and toggles on selection tap', async () => {
      const { default: PhotosFeed } = await import('./PhotosFeed.vue');
      const params: FeedParams = {
        sort: [{ key: 'date', desc: true }],
        levels: ['date'],
        period: 'month',
        filter: 'all',
        shared: true,
      };

      stubMediaMatches({ coarse: true });
      activeWrapper = mount(PhotosFeed, {
        props: { params, captionOnTile: [], tile: 'm', selected: new Set<string>(), current: null },
        attachTo: document.body,
      });
      await flushPromises();

      const tile0 = activeWrapper.get('[data-file-id="f0"]').element;
      // Desktop mouse click even on hybrid touch device MUST NOT activate
      tile0.dispatchEvent(makePointerEvent('click', { pointerType: 'mouse' }));
      await nextTick();
      expect(activeWrapper.emitted('open')).toHaveLength(1);
      expect(activeWrapper.emitted('activate')).toBeUndefined();

      // Touch 1-tap immediately activates (opens PhotoViewer)
      tile0.dispatchEvent(makePointerEvent('click', { pointerType: 'touch' }));
      await nextTick();
      expect(activeWrapper.emitted('activate')).toHaveLength(1);
      expect((activeWrapper.emitted('activate')![0]![0] as FeedItem).fileId).toBe('f0');

      // In selection mode (selected.size >= 1), touch tap toggles selection and shows checkmarks
      await activeWrapper.setProps({ selected: new Set(['f0']) });
      expect(activeWrapper.find('[data-testid="tile-check"]').exists()).toBe(true);
      const tile1 = activeWrapper.get('[data-file-id="f1"]').element;
      tile1.dispatchEvent(makePointerEvent('click', { pointerType: 'touch' }));
      await nextTick();
      expect(activeWrapper.emitted('activate')).toHaveLength(1);
      expect(activeWrapper.emitted('set-selection')).toEqual([[['f0', 'f1']]]);
    });

    it('enters selection on 420ms touch long-press without opening and suppresses trailing click & contextmenu', async () => {
      vi.useFakeTimers();
      const { default: PhotosFeed } = await import('./PhotosFeed.vue');
      const params: FeedParams = {
        sort: [{ key: 'date', desc: true }],
        levels: ['date'],
        period: 'month',
        filter: 'all',
        shared: true,
      };

      stubMediaMatches({ coarse: true });
      activeWrapper = mount(PhotosFeed, {
        props: { params, captionOnTile: [], tile: 'm', selected: new Set<string>(), current: null },
        attachTo: document.body,
      });
      await flushPromises();

      const tile0 = activeWrapper.get('[data-file-id="f0"]').element;
      tile0.dispatchEvent(makePointerEvent('pointerdown', { pointerType: 'touch', clientX: 50, clientY: 50 }));
      vi.advanceTimersByTime(425);
      await nextTick();

      expect(activeWrapper.emitted('set-selection')).toEqual([[['f0']]]);
      expect(activeWrapper.emitted('activate')).toBeUndefined();

      const ctxEv = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      tile0.dispatchEvent(ctxEv);
      expect(ctxEv.defaultPrevented).toBe(true);
      expect(activeWrapper.emitted('contextmenu')).toBeUndefined();

      tile0.dispatchEvent(makePointerEvent('pointerup', { pointerType: 'touch' }));
      tile0.dispatchEvent(makePointerEvent('click', { pointerType: 'touch' }));
      await nextTick();
      expect(activeWrapper.emitted('activate')).toBeUndefined();
    });

    it('steps across multiple columns in a single 2-finger pinch gesture and persists photoTileH in localStorage', async () => {
      const { default: PhotosFeed } = await import('./PhotosFeed.vue');
      const { PREF_KEYS } = await import('../../composables/useExplorerLayoutPrefs');
      const params: FeedParams = {
        sort: [{ key: 'date', desc: true }],
        levels: ['date'],
        period: 'month',
        filter: 'all',
        shared: true,
      };

      stubMediaMatches({ coarse: true });
      activeWrapper = mount(PhotosFeed, {
        props: { params, captionOnTile: [], selected: new Set<string>(), current: null },
        attachTo: document.body,
      });
      await flushPromises();

      const scroller = activeWrapper.get('.pf-scroller').element;
      const sendTouch = (type: string, pts: Array<{ x: number; y: number }>) => {
        const ev = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(ev, 'touches', {
          value: pts.map((p, i) => ({ identifier: i, clientX: p.x, clientY: p.y, target: scroller })),
          configurable: true,
        });
        scroller.dispatchEvent(ev);
      };

      // Pinch inward in one continuous gesture: distance 200 -> 150 -> 110 -> 80
      sendTouch('touchstart', [{ x: 100, y: 100 }, { x: 300, y: 100 }]);
      sendTouch('touchmove', [{ x: 100, y: 100 }, { x: 250, y: 100 }]);
      sendTouch('touchmove', [{ x: 100, y: 100 }, { x: 210, y: 100 }]);
      sendTouch('touchmove', [{ x: 100, y: 100 }, { x: 180, y: 100 }]);
      await nextTick();

      const zoomEvents = activeWrapper.emitted('zoom') ?? [];
      expect(zoomEvents.length).toBeGreaterThanOrEqual(2);
      const heights = zoomEvents.map((e) => Number(e[0]));
      expect(heights[heights.length - 1]!).toBeLessThan(heights[0]!);
      expect(localStorage.getItem(PREF_KEYS.photoTileH)).toBe(String(heights[heights.length - 1]!));

      sendTouch('touchend', []);
    });

    it('supports hold-and-slide contiguous range selection across PhotosFeed tiles', async () => {
      vi.useFakeTimers();
      const { default: PhotosFeed } = await import('./PhotosFeed.vue');
      const params: FeedParams = {
        sort: [{ key: 'date', desc: true }],
        levels: ['date'],
        period: 'month',
        filter: 'all',
        shared: true,
      };

      stubMediaMatches({ coarse: true });
      activeWrapper = mount(PhotosFeed, {
        props: { params, captionOnTile: [], tile: 'm', selected: new Set<string>(), current: null },
        attachTo: document.body,
      });
      await flushPromises();

      const tile0 = activeWrapper.get('[data-file-id="f0"]').element as HTMLElement;
      const tile1 = activeWrapper.get('[data-file-id="f1"]').element as HTMLElement;
      const tile2 = activeWrapper.get('[data-file-id="f2"]').element as HTMLElement;
      const rect = (left: number) => ({
        x: left, y: 0, left, top: 0, width: 100, height: 100, right: left + 100, bottom: 100, toJSON: () => ({}),
      } as DOMRect);
      vi.spyOn(tile0, 'getBoundingClientRect').mockReturnValue(rect(0));
      vi.spyOn(tile1, 'getBoundingClientRect').mockReturnValue(rect(104));
      vi.spyOn(tile2, 'getBoundingClientRect').mockReturnValue(rect(208));

      tile0.dispatchEvent(makePointerEvent('pointerdown', { pointerType: 'touch', clientX: 50, clientY: 50 }));
      vi.advanceTimersByTime(420);
      await nextTick();
      expect(lastSelection(activeWrapper)).toEqual([['f0']]);

      // Slide finger across to tile2 -> selects contiguous f0, f1, f2
      const slideEv = new Event('touchmove', { bubbles: true, cancelable: true });
      Object.defineProperty(slideEv, 'touches', {
        value: [{ identifier: 0, clientX: 250, clientY: 50 }],
        configurable: true,
      });
      activeWrapper.get('.pf-scroller').element.dispatchEvent(slideEv);
      await nextTick();
      expect(slideEv.defaultPrevented).toBe(true);
      expect(lastSelection(activeWrapper)).toEqual([['f0', 'f1', 'f2']]);

      tile2.dispatchEvent(makePointerEvent('pointerup', { pointerType: 'touch' }));
    });
  });

  describe('PhotosSearchGrid touch & desktop', () => {
    it('disables draggable on coarse pointer and opens on touch 1-tap while keeping desktop click calm', async () => {
      const { default: PhotosSearchGrid } = await import('./PhotosSearchGrid.vue');
      const items = [mkItem(0), mkItem(1)];

      stubMediaMatches({ coarse: true });
      activeWrapper = mount(PhotosSearchGrid, {
        props: { items, tile: 'm', current: null, hasMore: false },
        attachTo: document.body,
      });
      await flushPromises();

      const tile0 = activeWrapper.get('[data-file-id="f0"]').element;
      expect(activeWrapper.get('[data-file-id="f0"]').attributes('draggable')).toBe('false');

      tile0.dispatchEvent(makePointerEvent('click', { pointerType: 'mouse' }));
      await nextTick();
      expect(activeWrapper.emitted('open')).toHaveLength(1);
      expect(activeWrapper.emitted('activate')).toBeUndefined();

      tile0.dispatchEvent(makePointerEvent('click', { pointerType: 'touch' }));
      await nextTick();
      expect(activeWrapper.emitted('open')).toHaveLength(2);
      expect(activeWrapper.emitted('activate')).toHaveLength(1);
    });
  });

  describe('PhotoViewer LIFO back & mobile safe-area CSS', () => {
    it('closes info panel first on runBackHandlers(), then emits close on second Back', async () => {
      const { default: PhotoViewer } = await import('./PhotoViewer.vue');
      const item = mkItem(0);
      activeWrapper = mount(PhotoViewer, {
        props: { item, items: [item], index: 0, total: 1, hasPrev: false, hasNext: false },
        attachTo: document.body,
      });
      await flushPromises();

      await activeWrapper.get('[data-viewer-info]').trigger('click');
      await nextTick();
      expect(activeWrapper.find('[data-viewer-side-panel]').exists()).toBe(true);

      expect(runBackHandlers()).toBe(true);
      await nextTick();
      expect(activeWrapper.find('[data-viewer-side-panel]').exists()).toBe(false);
      expect(activeWrapper.emitted('close')).toBeUndefined();

      expect(runBackHandlers()).toBe(true);
      await nextTick();
      expect(activeWrapper.emitted('close')).toHaveLength(1);
    });

    it('preserves safe-area-inset-top, safe-area-inset-bottom, and 44px touch targets in PhotoViewer CSS', () => {
      const pvSrc = fs.readFileSync(path.resolve(__dirname, 'PhotoViewer.vue'), 'utf8');
      expect(pvSrc).toMatch(/@media\s*\(max-width:\s*768px\),\s*\(pointer:\s*coarse\)\s*\{[\s\S]*?\.pv-top\s*\{[\s\S]*?env\(safe-area-inset-top/);
      expect(pvSrc).toMatch(/\.pv-filmstrip\s*\{[\s\S]*?env\(safe-area-inset-bottom/);
      expect(pvSrc).toMatch(/@media\s*\(max-width:\s*768px\),\s*\(pointer:\s*coarse\)\s*\{[\s\S]*?\.pv-back[\s\S]*?min-width:\s*44px;\s*min-height:\s*44px;/);
    });
  });

  describe('DrivePhotos mobile selection bar, bottom sheet, and LIFO back', () => {
    const FeedStub = defineComponent({
      name: 'PhotosFeed',
      props: ['selected', 'current', 'params'],
      emits: ['open', 'focus-photo', 'activate', 'toggle-select', 'set-selection', 'contextmenu'],
      setup(_props, { emit, expose }) {
        const list = [mkItem(0), mkItem(1)];
        expose({
          orderedItems: () => list,
          refresh: vi.fn(),
          refreshAlbums: vi.fn(),
          patchItem: vi.fn(),
          removeItems: vi.fn(),
          loadMore: vi.fn(async () => false),
        });
        return () =>
          h('div', { 'data-testid': 'feed-stub' }, [
            h('button', { 'data-stub-select-one': '', onClick: () => emit('set-selection', ['f0']) }, 'sel1'),
            h('button', {
              'data-stub-ctx': '',
              onContextmenu: (e: MouseEvent) => {
                e.preventDefault();
                emit('contextmenu', e, list[0]!);
              },
            }, 'ctx'),
          ]);
      },
    });

    const PanelStub = defineComponent({
      name: 'PhotoPanel',
      props: ['fileId'],
      emits: ['close'],
      setup(props, { emit }) {
        return () => h('aside', { 'data-photo-panel': '', 'data-panel-file': props.fileId as string }, [
          h('button', { 'data-panel-close': '', onClick: () => emit('close') }, 'close'),
        ]);
      },
    });

    function mountDrivePhotos() {
      return import('./DrivePhotos.vue').then(({ default: DrivePhotos }) =>
        mount(DrivePhotos, {
          props: { activeSection: 'library', hideInternalTabs: true },
          global: {
            stubs: {
              PhotosFeed: FeedStub,
              PhotoPanel: PanelStub,
              PhotoViewer: true,
              FolderPickerDialog: true,
              ExplorerInlineSearch: true,
              PhotosViewBar: true,
              DashboardTrash: true,
              GalleryPeopleGrid: true,
            },
          },
          attachTo: document.body,
        }),
      );
    }

    it('renders bottom selection bar only when isCompactSheet and selected >= 1', async () => {
      stubMediaMatches({ coarse: false, compact: false });
      activeWrapper = await mountDrivePhotos();
      await flushPromises();
      await activeWrapper.get('[data-stub-select-one]').trigger('click');
      await nextTick();
      expect(activeWrapper.find('[data-gallery-selection-bar]').exists()).toBe(false);
      activeWrapper.unmount();

      stubMediaMatches({ coarse: true, compact: true });
      activeWrapper = await mountDrivePhotos();
      await flushPromises();
      await activeWrapper.get('[data-stub-select-one]').trigger('click');
      await nextTick();
      expect(activeWrapper.find('[data-gallery-selection-bar]').exists()).toBe(true);
      expect(activeWrapper.get('[data-multiselect-count]').text()).toBe('1');
      expect(activeWrapper.find('[data-gallery-sel-clear]').exists()).toBe(true);
    });

    it('renders dp-ctx-menu as a bottom sheet with inline album drill-down and dismisses in LIFO order on runBackHandlers()', async () => {
      stubMediaMatches({ coarse: true, compact: true });
      activeWrapper = await mountDrivePhotos();
      await flushPromises();

      // 1. Select an item
      await activeWrapper.get('[data-stub-select-one]').trigger('click');
      await nextTick();
      expect(activeWrapper.find('[data-gallery-selection-bar]').exists()).toBe(true);

      // 2. Open PhotoPanel via keyboard 'i'
      await activeWrapper.get('[data-drive-photos]').trigger('keydown', { key: 'i' });
      await nextTick();
      expect(activeWrapper.find('[data-photo-panel]').exists()).toBe(true);

      // 3. Open context menu (bottom sheet) and drill into inline album submenu
      await activeWrapper.get('[data-stub-ctx]').trigger('contextmenu');
      await flushPromises();
      const sheet = activeWrapper.get('[data-testid="gallery-context-menu"]');
      expect(sheet.attributes('data-gallery-ctx-sheet')).toBe('true');
      expect(activeWrapper.find('[data-gallery-ctx-backdrop]').exists()).toBe(true);

      await sheet.get('[data-ctx-album]').trigger('click');
      await nextTick();
      expect(sheet.find('[data-ctx-back]').exists()).toBe(true);
      expect(document.body.querySelector('[data-gallery-ctx-album-flyout]')).toBeNull();

      // Back #1: closes inline album submenu back to main sheet
      expect(runBackHandlers()).toBe(true);
      await nextTick();
      expect(sheet.find('[data-ctx-back]').exists()).toBe(false);
      expect(activeWrapper.find('[data-testid="gallery-context-menu"]').exists()).toBe(true);

      // Back #2: closes gallery context menu sheet
      expect(runBackHandlers()).toBe(true);
      await nextTick();
      expect(activeWrapper.find('[data-testid="gallery-context-menu"]').exists()).toBe(false);
      expect(activeWrapper.find('[data-photo-panel]').exists()).toBe(true);

      // Back #3: closes PhotoPanel
      expect(runBackHandlers()).toBe(true);
      await nextTick();
      expect(activeWrapper.find('[data-photo-panel]').exists()).toBe(false);
      expect(activeWrapper.find('[data-gallery-selection-bar]').exists()).toBe(true);

      // Back #4: clears selection
      expect(runBackHandlers()).toBe(true);
      await nextTick();
      expect(activeWrapper.find('[data-gallery-selection-bar]').exists()).toBe(false);
    });
  });
});
