// @vitest-environment jsdom
import { defineComponent, h, nextTick, withDirectives } from 'vue';
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WinterGarland from '../components/dashboard/WinterGarland.vue';
import UiModal from '../components/ui/UiModal.vue';
import { useGlobalWinterSnowdrifts } from '../composables/useWinterSnowdrift';
import { FILE_INFO_DELAY_MS, hideFileInfo, vFileInfo } from '../directives/fileInfo';
import { HINT_HOVER_DELAY_MS, hideHint, vHint } from '../directives/hint';
import {
  addAmbientPointerListener,
  hasActiveTopOverlay,
  installTopLayerObserver,
  isPointerAllowedForElement,
  queryActiveTopOverlayState,
} from './topLayerGuard';

function createPointerEvent(
  type: string,
  x: number,
  y: number,
  extra: Partial<PointerEventInit> = {},
): Event {
  const ev = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    ...extra,
  });
  Object.defineProperty(ev, 'pointerType', {
    value: extra.pointerType ?? 'mouse',
    configurable: true,
  });
  return ev;
}

describe('topLayerGuard', () => {
  const originalElementFromPoint = document.elementFromPoint;

  beforeEach(() => {
    document.body.innerHTML = '';
    delete document.documentElement.dataset.topOverlay;
    document.documentElement.dataset.winter = 'on';
  });

  afterEach(() => {
    vi.useRealTimers();
    hideFileInfo();
    hideHint();
    document.body.innerHTML = '';
    delete document.documentElement.dataset.topOverlay;
    if (originalElementFromPoint) {
      document.elementFromPoint = originalElementFromPoint;
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (document as any).elementFromPoint;
    }
  });

  it('allows base-page interactive elements when no modal, menu, or occluder is active', () => {
    const card = document.createElement('div');
    card.className = 'canvas-card';
    document.body.appendChild(card);

    expect(hasActiveTopOverlay()).toBe(false);
    expect(queryActiveTopOverlayState().kind).toBeNull();
    expect(isPointerAllowedForElement(card, { clientX: 120, clientY: 160 })).toBe(true);
    expect(isPointerAllowedForElement(null, { clientX: 120, clientY: 160 })).toBe(false);
  });

  it('blocks base-page elements while UiModal is open, but allows interactive elements inside the open modal', () => {
    const pageSnowTile = document.createElement('div');
    pageSnowTile.className = 'wl-card';
    document.body.appendChild(pageSnowTile);

    const backdrop = document.createElement('div');
    backdrop.className = 'ui-modal-backdrop';
    backdrop.style.zIndex = '2000';
    const dialog = document.createElement('section');
    dialog.className = 'ui-modal';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    const modalGarland = document.createElement('div');
    modalGarland.className = 'garland';
    dialog.appendChild(modalGarland);
    backdrop.appendChild(dialog);
    document.body.appendChild(backdrop);

    expect(hasActiveTopOverlay()).toBe(true);
    expect(queryActiveTopOverlayState().kind).toBe('modal');
    expect(isPointerAllowedForElement(pageSnowTile, { clientX: 80, clientY: 80 })).toBe(false);
    expect(isPointerAllowedForElement(modalGarland, { clientX: 240, clientY: 42 })).toBe(true);
  });

  it('blocks lower modal when a higher-z-index stacked confirm modal opens above it', () => {
    const lowerBackdrop = document.createElement('div');
    lowerBackdrop.className = 'ui-modal-backdrop';
    lowerBackdrop.style.zIndex = '2000';
    const lowerModal = document.createElement('section');
    lowerModal.className = 'ui-modal';
    lowerModal.setAttribute('aria-modal', 'true');
    const lowerGarland = document.createElement('div');
    lowerModal.appendChild(lowerGarland);
    lowerBackdrop.appendChild(lowerModal);

    const upperBackdrop = document.createElement('div');
    upperBackdrop.className = 'ui-modal-backdrop';
    upperBackdrop.style.zIndex = '12000';
    const upperModal = document.createElement('section');
    upperModal.className = 'ui-modal';
    upperModal.setAttribute('aria-modal', 'true');
    const upperGarland = document.createElement('div');
    upperModal.appendChild(upperGarland);
    upperBackdrop.appendChild(upperModal);

    document.body.append(lowerBackdrop, upperBackdrop);

    expect(isPointerAllowedForElement(lowerGarland, { clientX: 200, clientY: 40 })).toBe(false);
    expect(isPointerAllowedForElement(upperGarland, { clientX: 200, clientY: 40 })).toBe(true);
  });

  it('blocks base-page elements whenever a right-click context menu (ПКМ), inline card menu, or popover is open', () => {
    const snowCard = document.createElement('div');
    snowCard.className = 'canvas-card';
    const headerGarland = document.createElement('div');
    headerGarland.className = 'garland';
    document.body.append(snowCard, headerGarland);

    const ctxMenu = document.createElement('div');
    ctxMenu.className = 'explorer-ctx-menu';
    ctxMenu.setAttribute('data-explorer-context-menu', '');
    ctxMenu.setAttribute('role', 'menu');
    const menuItem = document.createElement('button');
    menuItem.setAttribute('role', 'menuitem');
    ctxMenu.appendChild(menuItem);
    document.body.appendChild(ctxMenu);

    expect(queryActiveTopOverlayState().kind).toBe('popup');
    // Even if the mouse moves over uncovered coordinates far from the menu, base-page elements stay inert:
    expect(isPointerAllowedForElement(snowCard, { clientX: 25, clientY: 500 })).toBe(false);
    expect(isPointerAllowedForElement(headerGarland, { clientX: 300, clientY: 16 })).toBe(false);
    // Items inside the open context menu remain interactive:
    expect(isPointerAllowedForElement(menuItem, { clientX: 420, clientY: 220 })).toBe(true);

    ctxMenu.remove();
    expect(isPointerAllowedForElement(snowCard, { clientX: 25, clientY: 500 })).toBe(true);

    // Empty .card-menu placeholder does not block, while populated .card-menu does:
    const inlineCardMenu = document.createElement('div');
    inlineCardMenu.className = 'card-menu';
    document.body.appendChild(inlineCardMenu);
    expect(isPointerAllowedForElement(snowCard, { clientX: 25, clientY: 500 })).toBe(true);

    const cardMenuAction = document.createElement('button');
    cardMenuAction.className = 'card-menu-item';
    inlineCardMenu.appendChild(cardMenuAction);
    expect(isPointerAllowedForElement(snowCard, { clientX: 25, clientY: 500 })).toBe(false);
  });

  it('ignores hidden, v-show="false", aria-hidden="true", and Vue leave-transition overlays immediately', () => {
    const card = document.createElement('div');
    document.body.appendChild(card);

    const hiddenMenu = document.createElement('div');
    hiddenMenu.setAttribute('role', 'menu');
    hiddenMenu.style.display = 'none';
    document.body.appendChild(hiddenMenu);
    expect(isPointerAllowedForElement(card, { clientX: 50, clientY: 50 })).toBe(true);

    const ariaHiddenModal = document.createElement('div');
    ariaHiddenModal.className = 'ui-modal-backdrop';
    ariaHiddenModal.setAttribute('aria-hidden', 'true');
    document.body.appendChild(ariaHiddenModal);
    expect(isPointerAllowedForElement(card, { clientX: 50, clientY: 50 })).toBe(true);

    const leavingModal = document.createElement('div');
    leavingModal.className = 'ui-modal-backdrop ui-modal-fade-leave-active';
    document.body.appendChild(leavingModal);
    expect(isPointerAllowedForElement(card, { clientX: 50, clientY: 50 })).toBe(true);
  });

  it('treats entry-animated overlays starting at opacity: 0 as active immediately, and ignores PhotoViewer filmstrip listbox', async () => {
    const dispose = installTopLayerObserver();
    const baseCard = document.createElement('div');
    document.body.appendChild(baseCard);

    // 1. Entry animation (VITE_QSPACE_POPUP_MOTION_ENABLED=1): menu/modal starts at opacity: 0 on frame 0
    const enteringMenu = document.createElement('div');
    enteringMenu.className = 'ui-menu__panel';
    enteringMenu.style.opacity = '0';
    document.body.appendChild(enteringMenu);
    await Promise.resolve();
    await nextTick();

    expect(document.documentElement.dataset.topOverlay).toBe('popup');
    expect(isPointerAllowedForElement(baseCard, { clientX: 40, clientY: 40 })).toBe(false);
    enteringMenu.remove();

    // 2. PhotoViewer (.pv) mounts an always-visible .pv-filmstrip[role="listbox"] inside itself:
    //    controls elsewhere inside PhotoViewer (toolbar buttons) must remain interactive!
    const pv = document.createElement('div');
    pv.className = 'pv';
    pv.setAttribute('aria-modal', 'true');
    const toolbarBtn = document.createElement('button');
    pv.appendChild(toolbarBtn);
    const filmstrip = document.createElement('div');
    filmstrip.className = 'pv-filmstrip';
    filmstrip.setAttribute('role', 'listbox');
    filmstrip.setAttribute('data-viewer-filmstrip', '');
    pv.appendChild(filmstrip);
    document.body.appendChild(pv);
    await Promise.resolve();
    await nextTick();

    expect(document.documentElement.dataset.topOverlay).toBe('modal');
    expect(isPointerAllowedForElement(baseCard, { clientX: 40, clientY: 40 })).toBe(false);
    expect(isPointerAllowedForElement(toolbarBtn, { clientX: 300, clientY: 24 })).toBe(true);
    expect(isPointerAllowedForElement(filmstrip, { clientX: 300, clientY: 780 })).toBe(true);

    pv.remove();
    dispose();
  });

  it('blocks scrolled cards occluded behind sticky header/sidebar/toast via elementFromPoint while keeping header decor active', () => {
    const header = document.createElement('header');
    header.className = 'explorer-headroom';
    const headerSnow = document.createElement('div');
    headerSnow.className = 'headroom-snow';
    header.appendChild(headerSnow);

    const scrolledCardUnderHeader = document.createElement('div');
    scrolledCardUnderHeader.className = 'canvas-card';
    document.body.append(header, scrolledCardUnderHeader);

    document.elementFromPoint = vi.fn(() => headerSnow);

    const ev = { clientX: 260, clientY: 18 };
    expect(isPointerAllowedForElement(scrolledCardUnderHeader, ev)).toBe(false);
    expect(isPointerAllowedForElement(headerSnow, ev)).toBe(true);
  });

  it('synchronizes html[data-top-overlay="modal" | "popup"] reactively via installTopLayerObserver', async () => {
    const dispose = installTopLayerObserver();
    expect(document.documentElement.dataset.topOverlay).toBeUndefined();

    const menu = document.createElement('div');
    menu.setAttribute('data-explorer-context-menu', '');
    document.body.appendChild(menu);
    await Promise.resolve();
    await nextTick();
    expect(document.documentElement.dataset.topOverlay).toBe('popup');

    const modal = document.createElement('div');
    modal.className = 'ui-modal-backdrop';
    document.body.appendChild(modal);
    await Promise.resolve();
    await nextTick();
    expect(document.documentElement.dataset.topOverlay).toBe('modal');

    modal.classList.add('modal-leave-active');
    await Promise.resolve();
    await nextTick();
    expect(document.documentElement.dataset.topOverlay).toBe('popup');

    menu.remove();
    modal.remove();
    await Promise.resolve();
    await nextTick();
    expect(document.documentElement.dataset.topOverlay).toBeUndefined();

    dispose();
  });

  it('addAmbientPointerListener invokes handler only when owner element is allowed and fires onBlocked otherwise', () => {
    const owner = document.createElement('div');
    document.body.appendChild(owner);

    const allowedCalls: number[] = [];
    const blockedCalls: number[] = [];
    const stop = addAmbientPointerListener(
      window,
      'pointermove',
      () => owner,
      (e) => allowedCalls.push(e.clientX),
      { onBlocked: (e) => blockedCalls.push(e.clientX) },
    );

    window.dispatchEvent(createPointerEvent('pointermove', 42, 50));
    expect(allowedCalls).toEqual([42]);
    expect(blockedCalls).toEqual([]);

    const popup = document.createElement('div');
    popup.className = 'ui-menu__panel';
    document.body.appendChild(popup);

    window.dispatchEvent(createPointerEvent('pointermove', 99, 50));
    expect(allowedCalls).toEqual([42]);
    expect(blockedCalls).toEqual([99]);

    stop();
  });

  it('WinterGarland: blocks header garland under ПКМ menu/modal, while allowing modal garland inside open UiModal', async () => {
    // 1. Header garland on base page:
    const HostShell = defineComponent({
      setup() {
        return () =>
          h('div', { class: 'header-shell' }, [
            h('div', { class: 'header-inner' }, [h(WinterGarland, { header: true })]),
          ]);
      },
    });
    const headerWrapper = mount(HostShell, { attachTo: document.body });
    const headerGarlandEl = headerWrapper.find('.garland').element as HTMLElement;
    vi.spyOn(headerGarlandEl, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 600,
      bottom: 24,
      width: 600,
      height: 24,
      toJSON: () => ({}),
    });

    const hostEl = headerWrapper.find('.header-shell').element as HTMLElement;
    hostEl.dispatchEvent(createPointerEvent('pointermove', 50, 10));
    await nextTick();
    expect(headerWrapper.findAll('.lamp.lit').length).toBe(1);

    // Open a right-click context menu (ПКМ): moving over the header garland clears .lit and stays off
    const ctxMenu = document.createElement('div');
    ctxMenu.setAttribute('data-explorer-context-menu', '');
    document.body.appendChild(ctxMenu);

    hostEl.dispatchEvent(createPointerEvent('pointermove', 150, 10));
    await nextTick();
    expect(headerWrapper.findAll('.lamp.lit').length).toBe(0);

    // 2. Open UiModal on top: header garland remains blocked, while UiModal's own garland lights up!
    const modalWrapper = mount(UiModal, {
      attachTo: document.body,
      props: { open: true, label: 'Поделиться' },
      slots: { default: () => h('div', 'Содержимое модалки') },
    });
    await nextTick();

    const modalSection = document.body.querySelector('.ui-modal') as HTMLElement;
    const modalGarlandEl = modalSection?.querySelector('.garland') as HTMLElement;
    expect(modalGarlandEl).toBeTruthy();

    vi.spyOn(modalGarlandEl, 'getBoundingClientRect').mockReturnValue({
      x: 100,
      y: 100,
      top: 100,
      left: 100,
      right: 700,
      bottom: 124,
      width: 600,
      height: 24,
      toJSON: () => ({}),
    });

    hostEl.dispatchEvent(createPointerEvent('pointermove', 50, 10));
    modalSection.dispatchEvent(createPointerEvent('pointermove', 150, 110));
    await nextTick();

    expect(headerWrapper.findAll('.lamp.lit').length).toBe(0);
    expect(modalGarlandEl.querySelectorAll('.lamp.lit').length).toBe(1);

    modalWrapper.unmount();
    ctxMenu.remove();

    // Once both modal and ПКМ menu close, header garland responds again:
    hostEl.dispatchEvent(createPointerEvent('pointermove', 50, 10));
    await nextTick();
    expect(headerWrapper.findAll('.lamp.lit').length).toBe(1);

    headerWrapper.unmount();
  });

  it('suppresses v-file-info and v-hint hover popups on underlying cards/buttons while ПКМ menu is open', () => {
    vi.useFakeTimers();

    const CardComp = defineComponent({
      setup() {
        return () =>
          h('div', [
            withDirectives(h('div', { class: 'file-tile' }, 'Карточка'), [
              [vFileInfo, { title: 'Отчёт.pdf', rows: [['Размер', '2 МБ']] }],
            ]),
            withDirectives(h('button', { type: 'button', class: 'icon-btn' }, '⚙'), [
              [vHint, 'Настройки'],
            ]),
          ]);
      },
    });

    const wrapper = mount(CardComp, { attachTo: document.body });
    const tile = wrapper.find('.file-tile').element as HTMLElement;
    const btn = wrapper.find('.icon-btn').element as HTMLElement;

    const ctxMenu = document.createElement('div');
    ctxMenu.setAttribute('data-explorer-context-menu', '');
    document.body.appendChild(ctxMenu);

    tile.dispatchEvent(createPointerEvent('pointerenter', 40, 40));
    btn.dispatchEvent(createPointerEvent('pointerenter', 80, 40));
    vi.advanceTimersByTime(Math.max(FILE_INFO_DELAY_MS, HINT_HOVER_DELAY_MS) + 50);

    expect(document.querySelector('.ui-file-info.visible')).toBeNull();
    expect(document.querySelector('.ui-hint.visible')).toBeNull();

    // Remove ПКМ menu -> hover popups work normally again
    ctxMenu.remove();
    tile.dispatchEvent(createPointerEvent('pointerenter', 40, 40));
    btn.dispatchEvent(createPointerEvent('pointerenter', 80, 40));
    vi.advanceTimersByTime(Math.max(FILE_INFO_DELAY_MS, HINT_HOVER_DELAY_MS) + 50);

    expect(document.querySelector('.ui-file-info')?.textContent).toContain('Отчёт.pdf');
    expect(document.querySelector('.ui-hint')?.textContent).toBe('Настройки');

    wrapper.unmount();
  });

  it('useGlobalWinterSnowdrifts: snowdrift ignores pointer sweeps while ПКМ menu or UiModal is open and brushes once closed', async () => {
    const putImageMock = vi.fn();
    const clearRectMock = vi.fn();
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    // Provide a lightweight 2D canvas stub for jsdom so snowdrift rendering & wakeLoop work deterministically
    const baseCtx: Record<string, unknown> = {
      clearRect: clearRectMock,
      createLinearGradient: () => ({ addColorStop: vi.fn() }),
      createRadialGradient: () => ({ addColorStop: vi.fn() }),
      putImageData: putImageMock,
    };
    const proxyCtx = new Proxy(baseCtx, {
      get(target, prop: string) {
        if (!(prop in target)) {
          target[prop] = vi.fn();
        }
        return target[prop];
      },
      set(target, prop: string, value: unknown) {
        target[prop] = value;
        return true;
      },
    });
    HTMLCanvasElement.prototype.getContext = vi.fn(
      () => proxyCtx,
    ) as unknown as typeof HTMLCanvasElement.prototype.getContext;

    try {
      const SnowHost = defineComponent({
        setup() {
          useGlobalWinterSnowdrifts();
          return () => h('div', { class: 'canvas-card', 'data-winter-snowdrift': '' }, 'Плитка');
        },
      });

      const wrapper = mount(SnowHost, { attachTo: document.body });
      await nextTick();

      const cardEl = wrapper.find('.canvas-card').element as HTMLElement;
      vi.spyOn(cardEl, 'getBoundingClientRect').mockReturnValue({
        x: 100,
        y: 120,
        top: 120,
        left: 100,
        right: 340,
        bottom: 260,
        width: 240,
        height: 140,
        toJSON: () => ({}),
      });

      // Flush initial draw frame
      await new Promise((r) => setTimeout(r, 30));
      clearRectMock.mockClear();

      // Open right-click context menu (ПКМ)
      const ctxMenu = document.createElement('div');
      ctxMenu.setAttribute('data-explorer-context-menu', '');
      document.body.appendChild(ctxMenu);

      // Sweep pointer directly across the card's top snowdrift ridge (y = 114..120, x = 110 -> 280)
      window.dispatchEvent(createPointerEvent('pointermove', 110, 116));
      window.dispatchEvent(createPointerEvent('pointermove', 190, 116));
      window.dispatchEvent(createPointerEvent('pointermove', 270, 116));
      await new Promise((r) => setTimeout(r, 30));

      // Zero redraws / zero knocked snow while ПКМ menu is open!
      expect(clearRectMock).not.toHaveBeenCalled();

      // Close ПКМ menu and sweep across the same snowdrift ridge -> snowdrift reacts immediately!
      ctxMenu.remove();
      window.dispatchEvent(createPointerEvent('pointermove', 110, 116));
      window.dispatchEvent(createPointerEvent('pointermove', 220, 116));
      await new Promise((r) => setTimeout(r, 30));

      expect(clearRectMock).toHaveBeenCalled();
      wrapper.unmount();
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
    }
  });
});
