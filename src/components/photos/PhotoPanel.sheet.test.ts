// @vitest-environment jsdom

import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import type { FeedItem, PhotoDetails } from '../../api/photos';
import type { SpaceSummary } from '../../api/spaces';
import { COARSE_POINTER, LAYOUT } from '../../composables/layoutMedia';
import { runBackHandlers } from '../../composables/useBackHandler';

const detailsMock = vi.fn<(id: string) => Promise<PhotoDetails>>();
const editMock = vi.fn<(id: string, patch: Record<string, unknown>) => Promise<void>>();
const spacesListMock = vi.fn<() => Promise<{ spaces: SpaceSummary[] }>>();
const addMock = vi.fn<(id: string, ids: string[]) => Promise<{ added: number }>>();
const removeMock = vi.fn<(id: string, ids: string[]) => Promise<{ removed: number }>>();
const createMock = vi.fn<(name: string) => Promise<{ id: string }>>();
const renditionMock = vi.fn<(hash: string, size: string) => Promise<string>>();
const downloadMock = vi.fn<(id: string, name?: string) => Promise<string>>();
const promptMock = vi.fn<(o: Record<string, unknown>) => Promise<string | null>>();
const alertMock = vi.fn<(o: unknown) => Promise<void>>();

function stubMatchMedia(matching: Set<string>): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: matching.has(query),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

function createTouch(target: EventTarget, x: number, y: number, identifier = 1): Touch {
  return {
    identifier,
    target,
    clientX: x,
    clientY: y,
    pageX: x,
    pageY: y,
    screenX: x,
    screenY: y,
    radiusX: 1,
    radiusY: 1,
    rotationAngle: 0,
    force: 1,
  } as Touch;
}

function dispatchTouch(
  target: EventTarget,
  type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
  touches: Touch[],
  changedTouches: Touch[] = touches,
): Event {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'touches', { value: touches });
  Object.defineProperty(ev, 'changedTouches', { value: changedTouches });
  Object.defineProperty(ev, 'targetTouches', { value: touches });
  target.dispatchEvent(ev);
  return ev;
}

function mkItem(over: Partial<FeedItem> = {}): FeedItem {
  return {
    fileId: 'f1',
    hash: 'h1',
    name: 'IMG_0001.jpg',
    mime: 'image/jpeg',
    kind: 'photo',
    processed: true,
    takenAt: '2026-08-17T10:30:00.000Z',
    localTakenAt: '2026-08-17T13:30:00.000Z',
    width: 4032,
    height: 3024,
    durationSec: null,
    bytes: 4_200_000,
    folderId: 'fo2',
    favorite: false,
    albumIds: ['a1'],
    thumbhash: null,
    share: null,
    ...over,
  };
}

function mkDetails(): PhotoDetails {
  return {
    item: mkItem(),
    meta: {
      cameraMake: 'Apple',
      cameraModel: 'iPhone 15 Pro',
      lens: null,
      fNumber: 1.8,
      exposureTime: '1/120',
      iso: 100,
      focalLength: 24,
      gpsLat: 51.4,
      gpsLon: 86.0,
      timeZone: null,
      orientation: 1,
      livePhotoCid: null,
      motionPhoto: false,
    },
    folderPath: [
      { id: 'fo1', name: 'Отпуск' },
      { id: 'fo2', name: 'Алтай' },
    ],
    albums: [{ id: 'a1', name: 'Лето 2026' }],
    edit: { description: 'Озеро утром', rating: null, favorite: false },
    storage: {
      hubCopy: 'present',
      replicas: [],
    },
  };
}

let wrapper: VueWrapper | null = null;
let clock = 1000;

async function setup(matchingMedia: Set<string>) {
  stubMatchMedia(matchingMedia);
  const i18n = await import('../../composables/useI18n');
  i18n.useI18n().setLocale('ru');
  const { default: PhotoPanel } = await import('./PhotoPanel.vue');
  wrapper = mount(PhotoPanel, { props: { fileId: 'f1' }, attachTo: document.body });
  await flushPromises();
  return wrapper;
}

describe('PhotoPanel mobile bottom sheet', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    for (const m of [
      detailsMock,
      editMock,
      spacesListMock,
      addMock,
      removeMock,
      createMock,
      renditionMock,
      downloadMock,
      promptMock,
      alertMock,
    ]) {
      m.mockReset();
    }
    detailsMock.mockResolvedValue(mkDetails());
    editMock.mockResolvedValue(undefined);
    spacesListMock.mockResolvedValue({
      spaces: [
        {
          id: 'a1',
          name: 'Лето 2026',
          role: 'owner',
          ownerId: 'u1',
          memberCount: 1,
          sourceCount: 0,
          mediaCount: 3,
          coverFileIds: [],
          updatedAt: '',
        },
      ],
    });
    addMock.mockResolvedValue({ added: 1 });
    removeMock.mockResolvedValue({ removed: 1 });
    createMock.mockResolvedValue({ id: 'a3' });
    renditionMock.mockImplementation(async (hash, size) => `blob:${hash}:${size}`);
    downloadMock.mockResolvedValue('http://x/dl');
    alertMock.mockResolvedValue(undefined);
    vi.doMock('../../api/photos', () => ({
      isPhotosMock: () => false,
      photosApi: { details: detailsMock, edit: editMock },
      renditionUrl: renditionMock,
    }));
    vi.doMock('../../api/spaces', () => ({
      spacesApi: {
        list: spacesListMock,
        addItems: addMock,
        removeItems: removeMock,
        create: createMock,
      },
    }));
    vi.doMock('../../api/drive', async (importOriginal) => {
      const actual = await importOriginal<typeof import('../../api/drive')>();
      return { ...actual, downloadDriveFile: downloadMock };
    });
    vi.doMock('../../composables/appDialog', () => ({
      promptDialog: promptMock,
      alertDialog: alertMock,
    }));
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.doUnmock('../../api/photos');
    vi.doUnmock('../../api/spaces');
    vi.doUnmock('../../api/drive');
    vi.doUnmock('../../composables/appDialog');
    document.body.innerHTML = '';
  });

  it('keeps desktop layout unchanged when not mobile', async () => {
    const w = await setup(new Set());
    const aside = w.get('[data-photo-panel]');
    expect(aside.classes()).not.toContain('pp--sheet');
    expect(w.find('[data-panel-grabber]').exists()).toBe(false);
    expect(w.find('[data-panel-backdrop]').exists()).toBe(false);
    expect(w.findAll('[data-panel-exif-badge]')).toHaveLength(0);
    expect(w.get('[data-panel-exif-summary]').text()).toContain('f/1.8');
  });

  it('renders mobile sheet classes, grabber, EXIF badges, rest translate3d, and closes on backdrop/Escape/Back', async () => {
    const w = await setup(new Set([LAYOUT.dashboardDrawer]));
    const aside = w.get('[data-photo-panel]');
    expect(aside.classes()).toContain('pp--sheet');
    expect(w.find('[data-panel-grabber]').exists()).toBe(true);
    expect(w.find('[data-panel-backdrop]').exists()).toBe(true);
    expect((aside.element as HTMLElement).style.transform).toBe('translate3d(0, 0px, 0)');

    const badges = w.findAll('[data-panel-exif-badge]').map((el) => el.text());
    expect(badges).toEqual(expect.arrayContaining(['f/1.8', '1/120 с', 'ISO 100']));

    await w.get('[data-panel-backdrop]').trigger('click');
    expect(w.emitted('close')).toHaveLength(1);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(w.emitted('close')).toHaveLength(2);

    expect(runBackHandlers()).toBe(true);
    expect(w.emitted('close')).toHaveLength(3);
  });

  it('dismisses on 1:1 swipe down and blocks body swipe when scrollTop > 0', async () => {
    const w = await setup(new Set([COARSE_POINTER]));
    const asideEl = w.get('[data-photo-panel]').element as HTMLElement;
    const bodyEl = w.get('[data-panel-body]').element as HTMLElement;
    const grabberEl = w.get('[data-panel-grabber]').element as HTMLElement;
    Object.defineProperty(asideEl, 'offsetHeight', { value: 420, configurable: true });

    // Body scrolled down -> swipe down inside body must NOT drag sheet
    Object.defineProperty(bodyEl, 'scrollTop', { value: 60, writable: true, configurable: true });
    dispatchTouch(bodyEl, 'touchstart', [createTouch(bodyEl, 160, 300)]);
    clock += 16;
    dispatchTouch(bodyEl, 'touchmove', [createTouch(bodyEl, 160, 440)]);
    await nextTick();
    expect(asideEl.style.transform).toBe('translate3d(0, 0px, 0)');
    dispatchTouch(bodyEl, 'touchend', [], [createTouch(bodyEl, 160, 440)]);

    // Partial swipe from grabber snaps back and keeps translate3d(0, 0px, 0) at rest
    Object.defineProperty(bodyEl, 'scrollTop', { value: 0, writable: true, configurable: true });
    dispatchTouch(grabberEl, 'touchstart', [createTouch(grabberEl, 160, 200)]);
    clock += 80;
    dispatchTouch(grabberEl, 'touchmove', [createTouch(grabberEl, 160, 240)]);
    await nextTick();
    expect(asideEl.style.transform).toBe('translate3d(0, 40px, 0)');
    clock += 120;
    dispatchTouch(grabberEl, 'touchend', [], [createTouch(grabberEl, 160, 240)]);
    vi.advanceTimersByTime(300);
    await nextTick();
    expect(w.emitted('close')).toBeUndefined();
    expect(asideEl.style.transform).toBe('translate3d(0, 0px, 0)');

    // Full swipe down from grabber dismisses
    dispatchTouch(grabberEl, 'touchstart', [createTouch(grabberEl, 160, 200)]);
    clock += 16;
    dispatchTouch(grabberEl, 'touchmove', [createTouch(grabberEl, 160, 350)]);
    await nextTick();
    expect(asideEl.style.transform).toBe('translate3d(0, 150px, 0)');
    clock += 16;
    dispatchTouch(grabberEl, 'touchend', [], [createTouch(grabberEl, 160, 350)]);
    vi.advanceTimersByTime(200);
    await nextTick();
    expect(w.emitted('close')).toHaveLength(1);
  });

  it('passes explicit confirmLabel to promptDialog when creating a new album', async () => {
    promptMock.mockResolvedValue('Отпуск 2026');
    const w = await setup(new Set());
    await w.get('[data-panel-plus]').trigger('click');
    await flushPromises();
    await w.get('[data-panel-new-album]').trigger('click');
    await flushPromises();

    expect(promptMock).toHaveBeenCalledTimes(1);
    const opts = promptMock.mock.calls[0]![0];
    expect(opts.confirmLabel).toBe('Создать и добавить');
  });
});
