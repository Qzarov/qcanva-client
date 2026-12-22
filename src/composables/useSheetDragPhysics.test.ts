// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';
import { COARSE_POINTER, LAYOUT } from './layoutMedia';
import { useSheetDragPhysics } from './useSheetDragPhysics';
import ExplorerContextMenu from '../components/dashboard/ExplorerContextMenu.vue';
import UiModal from '../components/ui/UiModal.vue';
import DriveFileProperties from '../components/DriveFileProperties.vue';
import { useI18n } from './useI18n';

vi.mock('../api/drive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/drive')>();
  return {
    ...actual,
    driveApi: {
      ...actual.driveApi,
      getFileMeta: vi.fn().mockResolvedValue({
        id: 'file-1',
        ownerId: 'u-1',
        folderId: null,
        name: 'SheetTest.pdf',
        hash: 'h1',
        mime: 'application/pdf',
        sizeBytes: 4096,
        createdAt: '2026-03-01T10:00:00.000Z',
        updatedAt: '2026-03-02T10:00:00.000Z',
        deletedAt: null,
        replicas: [],
        hubCopy: true,
      }),
      listDevices: vi.fn().mockResolvedValue([]),
    },
  };
});

function stubMatchMedia(matching: Set<string>): void {
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches: matching.has(query),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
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

describe('useSheetDragPhysics', () => {
  let clock = 1000;
  let haptics: string[] = [];
  const onHaptic = (e: Event) => {
    haptics.push((e as CustomEvent<{ kind: string }>).detail?.kind ?? '');
  };

  beforeEach(() => {
    vi.useFakeTimers();
    clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    haptics = [];
    window.addEventListener('qspace:haptic', onHaptic);
    stubMatchMedia(new Set());
    useI18n().setLocale('ru');
  });

  afterEach(() => {
    window.removeEventListener('qspace:haptic', onHaptic);
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('tracks 1:1 downward drag, interpolates backdrop opacity, and dismisses past distance threshold with tick haptic', () => {
    const el = document.createElement('div');
    Object.defineProperty(el, 'offsetHeight', { value: 400, configurable: true });
    document.body.appendChild(el);

    const onClose = vi.fn();
    const scope = effectScope();
    const sheetEl = ref<HTMLElement | null>(el);
    const enabled = ref(true);
    const drag = scope.run(() => useSheetDragPhysics({ sheetEl, enabled, onClose }))!;

    dispatchTouch(el, 'touchstart', [createTouch(el, 150, 200)]);
    clock += 16;
    const move1 = dispatchTouch(el, 'touchmove', [createTouch(el, 150, 270)]);
    expect(move1.defaultPrevented).toBe(true);
    expect(drag.isDragging.value).toBe(true);
    expect(drag.offsetY.value).toBe(70);
    expect(drag.sheetStyle.value.transform).toBe('translate3d(0, 70px, 0)');
    expect(drag.sheetStyle.value.transition).toBe('none');
    expect(drag.backdropOpacity.value).toBeCloseTo(1 - 70 / 280, 3);

    // Move past Math.min(105, 400 * 0.28) = 105px (slowly, low velocity)
    clock += 200;
    dispatchTouch(el, 'touchmove', [createTouch(el, 150, 320)]);
    clock += 100; // stale pause -> vy = 0, distance alone triggers dismiss
    dispatchTouch(el, 'touchend', [], [createTouch(el, 150, 320)]);

    expect(haptics).toEqual(['tick']);
    expect(drag.phase.value).toBe('dismissing');
    expect(drag.sheetStyle.value.transition).toContain('200ms cubic-bezier(0.2, 0.9, 0.2, 1)');
    expect(onClose).not.toHaveBeenCalled();

    vi.advanceTimersByTime(200);
    expect(onClose).toHaveBeenCalledTimes(1);
    scope.stop();
  });

  it('dismisses on fast downward flick (vy > 0.55 px/ms) even below distance threshold', () => {
    const el = document.createElement('div');
    Object.defineProperty(el, 'offsetHeight', { value: 420, configurable: true });
    document.body.appendChild(el);

    const onClose = vi.fn();
    const scope = effectScope();
    const drag = scope.run(() =>
      useSheetDragPhysics({ sheetEl: ref(el), enabled: ref(true), onClose }),
    )!;

    dispatchTouch(el, 'touchstart', [createTouch(el, 150, 200)]);
    clock += 16;
    dispatchTouch(el, 'touchmove', [createTouch(el, 150, 224)]);
    clock += 16;
    dispatchTouch(el, 'touchmove', [createTouch(el, 150, 250)]); // 50px in 32ms = 1.56 px/ms
    clock += 8;
    dispatchTouch(el, 'touchend', [], [createTouch(el, 150, 256)]);

    expect(haptics).toEqual(['tick']);
    expect(drag.phase.value).toBe('dismissing');
    vi.advanceTimersByTime(200);
    expect(onClose).toHaveBeenCalledTimes(1);
    scope.stop();
  });

  it('applies 0.18x upward rubber-band resistance on handle drag and springs back cleanly on release', () => {
    const el = document.createElement('div');
    const handle = document.createElement('div');
    handle.setAttribute('data-sheet-handle', '');
    el.appendChild(handle);
    Object.defineProperty(el, 'offsetHeight', { value: 360, configurable: true });
    document.body.appendChild(el);

    const onClose = vi.fn();
    const scope = effectScope();
    const drag = scope.run(() =>
      useSheetDragPhysics({ sheetEl: ref(el), enabled: ref(true), onClose }),
    )!;

    dispatchTouch(handle, 'touchstart', [createTouch(handle, 120, 300)]);
    clock += 16;
    dispatchTouch(handle, 'touchmove', [createTouch(handle, 120, 200)]); // dy = -100
    expect(drag.offsetY.value).toBeCloseTo(-18, 2);
    expect(drag.backdropOpacity.value).toBe(1);

    clock += 20;
    dispatchTouch(handle, 'touchend', [], [createTouch(handle, 120, 200)]);
    expect(onClose).not.toHaveBeenCalled();
    expect(haptics).toEqual([]);
    expect(drag.phase.value).toBe('snapping');
    expect(drag.sheetStyle.value.transition).toContain('280ms cubic-bezier(0.32, 0.72, 0, 1)');

    vi.advanceTimersByTime(280);
    expect(drag.phase.value).toBe('idle');
    expect(drag.sheetStyle.value).toEqual({
      transform: 'translate3d(0, 0px, 0)',
      willChange: 'transform',
      backfaceVisibility: 'hidden',
    });
    scope.stop();
  });

  it('settles partial drag snap-back on UiModal without re-triggering entrance animation (Item 17)', async () => {
    stubMatchMedia(new Set([LAYOUT.canvasCompact]));
    const wrapper = mount(UiModal, {
      attachTo: document.body,
      props: { label: 'Добавить' },
      slots: { default: '<header data-sheet-handle>Добавить</header><p>Content</p>' },
    });
    await nextTick();

    const backdropEl = wrapper.get('.ui-modal-backdrop');
    const dialogWrap = wrapper.get('[role="dialog"]');
    const dialogEl = dialogWrap.element as HTMLElement;
    const handleEl = wrapper.get('[data-sheet-handle]').element as HTMLElement;
    Object.defineProperty(dialogEl, 'offsetHeight', { value: 420, configurable: true });

    // Initially entering on mount
    expect(dialogWrap.classes()).toContain('is-sheet-entering');
    expect(backdropEl.classes()).toContain('is-sheet-entering');

    // Partial drag down (45px, below dismiss threshold of 105px)
    dispatchTouch(handleEl, 'touchstart', [createTouch(handleEl, 180, 300)]);
    clock += 16;
    dispatchTouch(handleEl, 'touchmove', [createTouch(handleEl, 180, 345)]);
    await nextTick();

    expect(dialogWrap.classes()).toContain('is-sheet-dragging');
    expect(dialogWrap.classes()).not.toContain('is-sheet-entering');
    expect(backdropEl.classes()).not.toContain('is-sheet-entering');
    expect(dialogEl.style.transform).toBe('translate3d(0, 45px, 0)');
    expect(dialogEl.style.transition).toBe('none');

    // Slow release -> smooth snap-back with iOS sheet curve
    clock += 120;
    dispatchTouch(handleEl, 'touchend', [], [createTouch(handleEl, 180, 345)]);
    await nextTick();

    expect(wrapper.emitted('close')).toBeUndefined();
    expect(dialogEl.style.transform).toBe('translate3d(0, 0px, 0)');
    expect(dialogEl.style.transition).toContain('280ms cubic-bezier(0.32, 0.72, 0, 1)');

    // After snap-back settles, is-sheet-dragging is removed, GPU-promoted resting transform
    // remains intact (preventing layer-demotion twitch), and is-sheet-entering stays absent.
    vi.advanceTimersByTime(280);
    await nextTick();
    expect(dialogWrap.classes()).not.toContain('is-sheet-dragging');
    expect(dialogWrap.classes()).not.toContain('is-sheet-entering');
    expect(dialogWrap.attributes('data-sheet-dragged')).toBe('');
    expect(dialogEl.style.transform).toBe('translate3d(0, 0px, 0)');
    expect(dialogEl.style.willChange).toBe('transform');
    wrapper.unmount();
  });

  it('ignores bubbling child transitionend events and keeps resting GPU layer only while enabled', () => {
    const el = document.createElement('div');
    const child = document.createElement('button');
    el.appendChild(child);
    Object.defineProperty(el, 'offsetHeight', { value: 400, configurable: true });
    document.body.appendChild(el);

    const onClose = vi.fn();
    const enabled = ref(true);
    const scope = effectScope();
    const drag = scope.run(() =>
      useSheetDragPhysics({ sheetEl: ref(el), enabled, onClose }),
    )!;

    // Before any drag, inline sheetStyle stays empty so Vue <Transition> enter-from can animate
    expect(drag.sheetStyle.value).toEqual({});

    dispatchTouch(el, 'touchstart', [createTouch(el, 150, 200)]);
    clock += 16;
    dispatchTouch(el, 'touchmove', [createTouch(el, 150, 240)]);
    clock += 120;
    dispatchTouch(el, 'touchend', [], [createTouch(el, 150, 240)]);
    expect(drag.phase.value).toBe('snapping');

    // Child transitionend with propertyName='transform' must NOT end snap early
    const childTe = new Event('transitionend', { bubbles: true });
    Object.defineProperty(childTe, 'propertyName', { value: 'transform' });
    child.dispatchEvent(childTe);
    expect(drag.phase.value).toBe('snapping');

    // Sheet's own transform transitionend settles cleanly and keeps GPU-promoted resting transform
    const selfTe = new Event('transitionend', { bubbles: true });
    Object.defineProperty(selfTe, 'propertyName', { value: 'transform' });
    el.dispatchEvent(selfTe);
    expect(drag.phase.value).toBe('idle');
    expect(drag.sheetStyle.value).toEqual({
      transform: 'translate3d(0, 0px, 0)',
      willChange: 'transform',
      backfaceVisibility: 'hidden',
    });

    // Disabling mobile sheet mode clears inline GPU styles
    enabled.value = false;
    expect(drag.sheetStyle.value).toEqual({});
    scope.stop();
  });

  it('settles snapping immediately on transform transitionend and handles mid-snap touch interruption cleanly', () => {
    const el = document.createElement('div');
    Object.defineProperty(el, 'offsetHeight', { value: 400, configurable: true });
    document.body.appendChild(el);

    const onClose = vi.fn();
    const scope = effectScope();
    const drag = scope.run(() =>
      useSheetDragPhysics({ sheetEl: ref(el), enabled: ref(true), onClose }),
    )!;

    dispatchTouch(el, 'touchstart', [createTouch(el, 150, 200)]);
    clock += 16;
    dispatchTouch(el, 'touchmove', [createTouch(el, 150, 240)]);
    clock += 120;
    dispatchTouch(el, 'touchend', [], [createTouch(el, 150, 240)]);
    expect(drag.phase.value).toBe('snapping');

    // transitionend on transform settles immediately without waiting for timer
    const te = new Event('transitionend', { bubbles: true });
    Object.defineProperty(te, 'propertyName', { value: 'transform' });
    el.dispatchEvent(te);
    expect(drag.phase.value).toBe('idle');

    // Start another partial drag, release into snapping, then interrupt with a quick tap
    dispatchTouch(el, 'touchstart', [createTouch(el, 150, 200)]);
    clock += 16;
    dispatchTouch(el, 'touchmove', [createTouch(el, 150, 235)]);
    clock += 120;
    dispatchTouch(el, 'touchend', [], [createTouch(el, 150, 235)]);
    expect(drag.phase.value).toBe('snapping');

    dispatchTouch(el, 'touchstart', [createTouch(el, 150, 200)]);
    dispatchTouch(el, 'touchend', [], [createTouch(el, 150, 200)]);
    expect(drag.phase.value).toBe('idle');
    expect(onClose).not.toHaveBeenCalled();
    scope.stop();
  });

  it('does not hijack drag when scrollable content is scrolled down, unless started on grabber handle', () => {
    const el = document.createElement('div');
    const handle = document.createElement('div');
    handle.setAttribute('data-sheet-handle', '');
    const body = document.createElement('div');
    Object.defineProperty(body, 'scrollHeight', { value: 600, configurable: true });
    Object.defineProperty(body, 'clientHeight', { value: 250, configurable: true });
    body.scrollTop = 64;
    el.appendChild(handle);
    el.appendChild(body);
    document.body.appendChild(el);

    const onClose = vi.fn();
    const scope = effectScope();
    const drag = scope.run(() =>
      useSheetDragPhysics({ sheetEl: ref(el), scrollEl: ref(body), enabled: ref(true), onClose }),
    )!;

    // Pulling inside scrolled body must NOT engage sheet drag
    dispatchTouch(body, 'touchstart', [createTouch(body, 100, 200)]);
    clock += 16;
    dispatchTouch(body, 'touchmove', [createTouch(body, 100, 320)]);
    expect(drag.isDragging.value).toBe(false);
    expect(drag.offsetY.value).toBe(0);
    dispatchTouch(body, 'touchend', [], [createTouch(body, 100, 320)]);

    // Pulling on the grabber handle STILL engages sheet drag even when body is scrolled
    dispatchTouch(handle, 'touchstart', [createTouch(handle, 100, 200)]);
    clock += 16;
    dispatchTouch(handle, 'touchmove', [createTouch(handle, 100, 280)]);
    expect(drag.isDragging.value).toBe(true);
    expect(drag.offsetY.value).toBe(80);
    scope.stop();
  });

  it('respects prefers-reduced-motion by dismissing immediately without slide-out delay', () => {
    stubMatchMedia(new Set(['(prefers-reduced-motion: reduce)']));
    const el = document.createElement('div');
    Object.defineProperty(el, 'offsetHeight', { value: 300, configurable: true });
    document.body.appendChild(el);

    const onClose = vi.fn();
    const scope = effectScope();
    scope.run(() => useSheetDragPhysics({ sheetEl: ref(el), enabled: ref(true), onClose }));

    dispatchTouch(el, 'touchstart', [createTouch(el, 100, 100)]);
    clock += 16;
    dispatchTouch(el, 'touchmove', [createTouch(el, 100, 240)]);
    clock += 16;
    dispatchTouch(el, 'touchend', [], [createTouch(el, 100, 240)]);

    expect(haptics).toEqual(['tick']);
    expect(onClose).toHaveBeenCalledTimes(1);
    scope.stop();
  });

  it('wires sheet drag-to-dismiss into ExplorerContextMenu compact bottom sheet', async () => {
    stubMatchMedia(new Set([COARSE_POINTER]));
    const wrapper = mount(ExplorerContextMenu, {
      attachTo: document.body,
      props: {
        open: true,
        x: 100,
        y: 100,
        items: [{ key: 'drive-file:f-1', id: 'f-1', name: 'Photo.jpg', kind: 'drive-file' }],
      },
    });
    await nextTick();

    const menuEl = wrapper.get('[data-explorer-context-menu]').element as HTMLElement;
    const handleEl = wrapper.get('.explorer-ctx-handle').element as HTMLElement;
    Object.defineProperty(menuEl, 'offsetHeight', { value: 320, configurable: true });

    dispatchTouch(handleEl, 'touchstart', [createTouch(handleEl, 180, 400)]);
    clock += 16;
    dispatchTouch(handleEl, 'touchmove', [createTouch(handleEl, 180, 530)]);
    await nextTick();
    expect(menuEl.style.transform).toContain('translate3d(0, 130px, 0)');

    clock += 16;
    dispatchTouch(handleEl, 'touchend', [], [createTouch(handleEl, 180, 530)]);
    vi.advanceTimersByTime(200);
    await nextTick();

    expect(haptics).toEqual(['tick']);
    expect(wrapper.emitted('close')).toHaveLength(1);
    wrapper.unmount();
  });

  it('wires mobile bottom-sheet grabber & drag-to-dismiss into UiModal (respecting dismissible=false and desktop mode)', async () => {
    stubMatchMedia(new Set([LAYOUT.canvasCompact]));
    const wrapper = mount(UiModal, {
      attachTo: document.body,
      props: { label: 'Confirm' },
      slots: { default: '<p>Modal body</p>' },
    });
    await nextTick();

    const dialogEl = wrapper.get('[role="dialog"]').element as HTMLElement;
    const grabberEl = wrapper.get('.ui-modal-grabber').element as HTMLElement;
    Object.defineProperty(dialogEl, 'offsetHeight', { value: 340, configurable: true });

    dispatchTouch(grabberEl, 'touchstart', [createTouch(grabberEl, 160, 420)]);
    clock += 16;
    dispatchTouch(grabberEl, 'touchmove', [createTouch(grabberEl, 160, 560)]);
    await nextTick();
    expect(dialogEl.style.transform).toContain('translate3d(0, 140px, 0)');

    clock += 16;
    dispatchTouch(grabberEl, 'touchend', [], [createTouch(grabberEl, 160, 560)]);
    vi.advanceTimersByTime(200);
    await nextTick();
    expect(wrapper.emitted('close')).toHaveLength(1);
    wrapper.unmount();

    // Non-dismissible UiModal hides grabber and ignores drag
    const locked = mount(UiModal, {
      attachTo: document.body,
      props: { label: 'Locked', dismissible: false },
      slots: { default: '<p>Wait</p>' },
    });
    await nextTick();
    expect(locked.find('.ui-modal-grabber').exists()).toBe(false);
    const lockedDialog = locked.get('[role="dialog"]').element as HTMLElement;
    dispatchTouch(lockedDialog, 'touchstart', [createTouch(lockedDialog, 160, 420)]);
    clock += 16;
    dispatchTouch(lockedDialog, 'touchmove', [createTouch(lockedDialog, 160, 600)]);
    clock += 16;
    dispatchTouch(lockedDialog, 'touchend', [], [createTouch(lockedDialog, 160, 600)]);
    vi.advanceTimersByTime(300);
    expect(locked.emitted('close')).toBeUndefined();
    locked.unmount();
  });

  it('wires mobile bottom-sheet drag-to-close into DriveFileProperties', async () => {
    stubMatchMedia(new Set([LAYOUT.canvasCompact]));
    const wrapper = mount(DriveFileProperties, {
      attachTo: document.body,
      props: { fileId: 'file-1', fileName: 'SheetTest.pdf' },
    });
    await flushPromises();

    const dialogEl = wrapper.get('.drive-properties-dialog').element as HTMLElement;
    const headerEl = wrapper.get('.drive-properties-header').element as HTMLElement;
    Object.defineProperty(dialogEl, 'offsetHeight', { value: 380, configurable: true });

    expect(wrapper.find('.drive-properties-grabber').exists()).toBe(true);

    dispatchTouch(headerEl, 'touchstart', [createTouch(headerEl, 160, 360)]);
    clock += 16;
    dispatchTouch(headerEl, 'touchmove', [createTouch(headerEl, 160, 500)]);
    await nextTick();
    expect(dialogEl.style.transform).toContain('translate3d(0, 140px, 0)');

    clock += 16;
    dispatchTouch(headerEl, 'touchend', [], [createTouch(headerEl, 160, 500)]);
    vi.advanceTimersByTime(200);
    await nextTick();

    expect(haptics).toEqual(['tick']);
    expect(wrapper.emitted('close')).toHaveLength(1);
    wrapper.unmount();
  });
});
