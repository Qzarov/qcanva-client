// @vitest-environment jsdom

import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import DriveFileProperties from './DriveFileProperties.vue';
import { driveApi, type DriveFileMeta } from '../api/drive';
import { COARSE_POINTER, LAYOUT } from '../composables/layoutMedia';
import { runBackHandlers } from '../composables/useBackHandler';
import { useI18n } from '../composables/useI18n';

vi.mock('../api/drive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/drive')>();
  return {
    ...actual,
    driveApi: {
      ...actual.driveApi,
      getFileMeta: vi.fn(),
      listDevices: vi.fn(),
    },
  };
});

const mockMeta: DriveFileMeta = {
  id: 'file-sheet-1',
  ownerId: 'u-1',
  folderId: null,
  name: 'Report_2026.pdf',
  hash: 'hash-1',
  mime: 'application/pdf',
  sizeBytes: 2_097_152,
  createdAt: '2026-03-01T10:00:00.000Z',
  updatedAt: '2026-03-02T12:00:00.000Z',
  deletedAt: null,
  replicas: [
    {
      nodeId: 'node-home',
      name: 'Home Server',
      kind: 'home',
      state: 'verified',
      verifiedAt: '2026-03-02T13:00:00.000Z',
    },
  ],
  hubCopy: true,
};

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

describe('DriveFileProperties mobile bottom sheet', () => {
  let wrapper: VueWrapper | null = null;
  let clock = 1000;

  beforeEach(() => {
    vi.useFakeTimers();
    clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    vi.mocked(driveApi.getFileMeta).mockResolvedValue(mockMeta);
    vi.mocked(driveApi.listDevices).mockResolvedValue([]);
    useI18n().setLocale('ru');
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('keeps desktop modal layout when not mobile', async () => {
    stubMatchMedia(new Set());
    wrapper = mount(DriveFileProperties, {
      attachTo: document.body,
      props: { fileId: 'file-sheet-1', fileName: 'Report_2026.pdf' },
    });
    await flushPromises();

    expect(wrapper.find('.drive-properties-sheet').exists()).toBe(false);
    expect(wrapper.find('.drive-properties-dialog').exists()).toBe(true);
  });

  it('renders mobile bottom sheet at <=768px with grabber, rest translate3d, and closes on backdrop/Escape/Back', async () => {
    stubMatchMedia(new Set([LAYOUT.dashboardDrawer]));
    wrapper = mount(DriveFileProperties, {
      attachTo: document.body,
      props: { fileId: 'file-sheet-1', fileName: 'Report_2026.pdf' },
    });
    await flushPromises();

    const sheetEl = wrapper.get('.drive-properties-sheet').element as HTMLElement;
    expect(wrapper.find('.drive-properties-grabber').exists()).toBe(true);
    expect(sheetEl.style.transform).toBe('translate3d(0, 0px, 0)');

    await wrapper.get('[data-properties-backdrop]').trigger('click');
    expect(wrapper.emitted('close')).toHaveLength(1);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(wrapper.emitted('close')).toHaveLength(2);

    expect(runBackHandlers()).toBe(true);
    expect(wrapper.emitted('close')).toHaveLength(3);
  });

  it('dismisses on swipe down on pointer:coarse and blocks body drag when scrollTop > 0', async () => {
    stubMatchMedia(new Set([COARSE_POINTER]));
    wrapper = mount(DriveFileProperties, {
      attachTo: document.body,
      props: { fileId: 'file-sheet-1', fileName: 'Report_2026.pdf' },
    });
    await flushPromises();

    const sheetEl = wrapper.get('.drive-properties-sheet').element as HTMLElement;
    const contentEl = wrapper.get('.drive-properties-content').element as HTMLElement;
    const grabberEl = wrapper.get('.drive-properties-grabber').element as HTMLElement;
    Object.defineProperty(sheetEl, 'offsetHeight', { value: 380, configurable: true });

    // Body scrolled down -> swipe down inside content must NOT drag sheet
    Object.defineProperty(contentEl, 'scrollTop', { value: 48, writable: true, configurable: true });
    dispatchTouch(contentEl, 'touchstart', [createTouch(contentEl, 160, 320)]);
    clock += 16;
    dispatchTouch(contentEl, 'touchmove', [createTouch(contentEl, 160, 460)]);
    await nextTick();
    expect(sheetEl.style.transform).toBe('translate3d(0, 0px, 0)');
    dispatchTouch(contentEl, 'touchend', [], [createTouch(contentEl, 160, 460)]);

    // Partial drag snaps back and keeps translate3d(0, 0px, 0) at rest
    Object.defineProperty(contentEl, 'scrollTop', { value: 0, writable: true, configurable: true });
    dispatchTouch(grabberEl, 'touchstart', [createTouch(grabberEl, 160, 260)]);
    clock += 80;
    dispatchTouch(grabberEl, 'touchmove', [createTouch(grabberEl, 160, 295)]);
    await nextTick();
    expect(sheetEl.style.transform).toBe('translate3d(0, 35px, 0)');
    clock += 120;
    dispatchTouch(grabberEl, 'touchend', [], [createTouch(grabberEl, 160, 295)]);
    vi.advanceTimersByTime(300);
    await nextTick();
    expect(wrapper.emitted('close')).toBeUndefined();
    expect(sheetEl.style.transform).toBe('translate3d(0, 0px, 0)');

    // Full swipe down from grabber dismisses
    dispatchTouch(grabberEl, 'touchstart', [createTouch(grabberEl, 160, 260)]);
    clock += 16;
    dispatchTouch(grabberEl, 'touchmove', [createTouch(grabberEl, 160, 410)]);
    await nextTick();
    expect(sheetEl.style.transform).toBe('translate3d(0, 150px, 0)');
    clock += 16;
    dispatchTouch(grabberEl, 'touchend', [], [createTouch(grabberEl, 160, 410)]);
    vi.advanceTimersByTime(200);
    await nextTick();
    expect(wrapper.emitted('close')).toHaveLength(1);
  });
});
