/**
 * Unified UI layer & pointer-occlusion guard (`topLayerGuard`).
 *
 * Ensures ambient and hover-driven interactive elements on an underlying page
 * (deformable snowdrifts, wishlist baubles, header garlands, frost-shake,
 * parallax boards, editor hover grips, and any future ambient pointer effects)
 * NEVER react to mouse movement or hover when:
 *   1. Any modal dialog / fullscreen viewer (`UiModal`, `[aria-modal="true"]`,
 *      `PhotoViewer`, etc.) is open above `targetEl`'s layer;
 *   2. Any floating popup, right-click context menu (`ПКМ`), flyout, dropdown,
 *      or popover (`role="menu"`, `role="listbox"`, `role="dialog"`,
 *      `[data-explorer-context-menu]`, `.ui-menu__panel`, `.card-menu`,
 *      `[data-s2-popover]`, etc.) is open above `targetEl`'s layer;
 *   3. The pointer coordinates `(clientX, clientY)` physically hit a sticky or
 *      floating chrome surface (sticky header, sidebar, toast, activity journal,
 *      selection bar) that does not contain `targetEl`.
 *
 * Interactive elements located *inside* the active topmost overlay itself
 * (for example, `WinterGarland` inside an open `UiModal`) remain interactive.
 *
 * Also synchronizes `document.documentElement.dataset.topOverlay = "modal" | "popup"`
 * so CSS hover effects on background cards (`src/styles/top-layer-guard.css`)
 * automatically stay calm whenever an overlay is open.
 */

export type TopOverlayKind = 'modal' | 'popup';

export interface ActiveTopOverlayState {
  kind: TopOverlayKind | null;
  topModal: Element | null;
  modals: Element[];
  popups: Element[];
}

export const MODAL_ROOT_SELECTOR = [
  '.ui-modal-backdrop',
  '.dashboard-modal-backdrop',
  '[aria-modal="true"]',
  'dialog[open]',
  '.pv',
  '[data-photo-viewer]',
  '.photo-viewer',
  '.node-fullscreen-editor',
].join(', ');

export const POPUP_LAYER_SELECTOR = [
  '[data-explorer-context-menu]',
  '.explorer-ctx-menu',
  '.explorer-ctx-flyout',
  '.explorer-ctx-backdrop',
  '.fmb-album-menu',
  '[data-multiselect-album-menu]',
  '.dp-ctx-menu',
  '.gs-ctx-menu',
  '.context-menu',
  '.card-menu:not(:empty)',
  '.card-menu-dropdown',
  '.text-doc-export-list',
  '.ui-menu__panel',
  '[data-s2-popover]',
  '.dp-album-picker',
  '.account-menu-popover',
  '.theme-menu-popover',
  '.drive-create-menu',
  '.drive-item-dropdown-menu',
  '.device-menu-list',
  '.pp-menu',
  '.people-popover',
  '.sync-events-popover',
  '.text-doc-menu-popover',
  '.text-doc-table-menu',
  '.text-doc-link-action-menu',
  '.dnd-quick-roll-menu',
  '.dnd-select-list',
  '.dnd-cs-condition-menu',
  '.canvas-color-menu:not(.canvas-color-menu-inline)',
  '.board-label-manager__popover',
  '.html-sync-popover',
  '.ctrl-add-menu',
  '.pvb-pop',
  '.ssc-pop',
  '.mobile-action-popover',
  '.mobile-add-sheet',
  '[role="menu"]',
  '[role="listbox"]:not(.pv-filmstrip):not([data-viewer-filmstrip])',
  '[role="dialog"]:not([aria-modal="true"])',
  '[role="alertdialog"]:not([aria-modal="true"])',
  '[data-floating-popup]',
].join(', ');

export const CHROME_OCCLUDER_SELECTOR = [
  '.explorer-headroom',
  '.dp-top',
  '.wl-topbar',
  '.dashboard-sidebar',
  '.activity-journal',
  '[data-activity-journal]',
  '.toast-container',
  '.fmb-bar',
  '[data-floating-multiselect-bar]',
  '.floating-multiselect-bar',
  '.dashboard-selection-slot',
  '.dp-selection-bar',
  '[data-floating-chrome]',
].join(', ');

const ALL_OCCLUDERS_SELECTOR = `${MODAL_ROOT_SELECTOR}, ${POPUP_LAYER_SELECTOR}, ${CHROME_OCCLUDER_SELECTOR}`;
const MODAL_OR_POPUP_SELECTOR = `${MODAL_ROOT_SELECTOR}, ${POPUP_LAYER_SELECTOR}`;

const LEAVE_TRANSITION_CLASS_RE = /(?:^|\s)\S*-leave-(?:active|to)(?:\s|$)/;

function isBrowserDom(): boolean {
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

function isLeavingTransition(el: Element): boolean {
  let cur: Element | null = el;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    if (typeof cur.className === 'string' && LEAVE_TRANSITION_CLASS_RE.test(cur.className)) {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

/**
 * Checks whether a candidate modal/popup DOM node is actually open and visible
 * (filtering out hidden shells, `v-show="false"`, `aria-hidden="true"`, or
 * Vue leave transitions). Works identically in real browsers and `jsdom`.
 */
export function isVisibleOverlayElement(el: Element): boolean {
  if (!isBrowserDom() || !el.isConnected) return false;
  if ((el as HTMLElement).hidden) return false;
  if (el.closest('[hidden], [aria-hidden="true"]')) return false;
  if (isLeavingTransition(el)) return false;

  if (typeof window.getComputedStyle === 'function') {
    const ownStyle = window.getComputedStyle(el);
    if (
      ownStyle.display === 'none'
      || ownStyle.visibility === 'hidden'
      || ownStyle.pointerEvents === 'none'
    ) {
      return false;
    }

    let cur: Element | null = el.parentElement;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      if ((cur as HTMLElement).hidden || cur.getAttribute('aria-hidden') === 'true') {
        return false;
      }
      const st = window.getComputedStyle(cur);
      if (st.display === 'none' || st.visibility === 'hidden') {
        return false;
      }
      cur = cur.parentElement;
    }
  }

  // In real layout engines (clientWidth > 0), ignore collapsed 0x0 placeholders.
  // In jsdom (clientWidth === 0), skip bounding-box dimensions so unit tests do
  // not have to mock getBoundingClientRect() on every dialog or menu.
  const docEl = document.documentElement;
  const hasLayoutEngine = Boolean(docEl && (docEl.clientWidth > 0 || docEl.clientHeight > 0));
  if (hasLayoutEngine && typeof el.getBoundingClientRect === 'function') {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
  }

  return true;
}

function canonicalModalRoot(el: Element): Element {
  return el.closest('.ui-modal-backdrop, .dashboard-modal-backdrop') ?? el;
}

function effectiveZIndex(el: Element): number {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return 0;
  let cur: Element | null = el;
  let best = 0;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const raw = window.getComputedStyle(cur).zIndex;
    if (raw && raw !== 'auto') {
      const parsed = Number.parseInt(raw, 10);
      if (Number.isFinite(parsed)) {
        best = parsed;
      }
    }
    cur = cur.parentElement;
  }
  return best;
}

function pickTopmostElement(elements: Element[]): Element | null {
  if (elements.length === 0) return null;
  let top = elements[0]!;
  let topZ = effectiveZIndex(top);
  for (let i = 1; i < elements.length; i++) {
    const cand = elements[i]!;
    const candZ = effectiveZIndex(cand);
    // Equal z-index resolves to later DOM order (matching CSS stacking order).
    if (candZ >= topZ) {
      top = cand;
      topZ = candZ;
    }
  }
  return top;
}

function isElementAboveOrInsideModal(popup: Element, modal: Element): boolean {
  if (modal.contains(popup)) return true;
  const popupZ = effectiveZIndex(popup);
  const modalZ = effectiveZIndex(modal);
  if (popupZ !== modalZ) return popupZ > modalZ;
  return Boolean(modal.compareDocumentPosition(popup) & Node.DOCUMENT_POSITION_FOLLOWING);
}

export function queryActiveTopOverlayState(): ActiveTopOverlayState {
  if (!isBrowserDom() || !document.body) {
    return { kind: null, topModal: null, modals: [], popups: [] };
  }

  // Fast path: 99% of pointer frames have zero mounted overlays.
  if (!document.querySelector(MODAL_OR_POPUP_SELECTOR)) {
    return { kind: null, topModal: null, modals: [], popups: [] };
  }

  const modalSet = new Set<Element>();
  document.querySelectorAll(MODAL_ROOT_SELECTOR).forEach((node) => {
    const root = canonicalModalRoot(node);
    if (isVisibleOverlayElement(root)) {
      modalSet.add(root);
    }
  });
  const modals = Array.from(modalSet);
  const topModal = pickTopmostElement(modals);

  const popups: Element[] = [];
  document.querySelectorAll(POPUP_LAYER_SELECTOR).forEach((node) => {
    // Do not classify a modal root itself as a popup.
    if (modalSet.has(node)) return;
    // Ignore inline confirm sub-boxes inside a modal when classifying separate popups,
    // unless it is an actual floating menu/listbox.
    if (
      topModal
      && topModal.contains(node)
      && node.getAttribute('role') === 'alertdialog'
    ) {
      return;
    }
    if (isVisibleOverlayElement(node)) {
      popups.push(node);
    }
  });

  if (topModal) {
    return { kind: 'modal', topModal, modals, popups };
  }
  if (popups.length > 0) {
    return { kind: 'popup', topModal: null, modals, popups };
  }
  return { kind: null, topModal: null, modals: [], popups: [] };
}

export interface PointerLikeEvent {
  clientX: number;
  clientY: number;
  target?: EventTarget | null;
}

interface PerEventCache {
  event: PointerLikeEvent;
  state: ActiveTopOverlayState;
  hitElement: Element | null;
}

let lastEventCache: PerEventCache | null = null;

function safeElementFromPoint(x: number, y: number): Element | null {
  if (!isBrowserDom() || typeof document.elementFromPoint !== 'function') return null;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  try {
    return document.elementFromPoint(x, y);
  } catch {
    return null;
  }
}

function getStateForEvent(event?: PointerLikeEvent): {
  state: ActiveTopOverlayState;
  hitElement: Element | null;
} {
  if (event && lastEventCache?.event === event) {
    return lastEventCache;
  }
  const state = queryActiveTopOverlayState();
  const hitElement = event ? safeElementFromPoint(event.clientX, event.clientY) : null;
  if (event) {
    lastEventCache = { event, state, hitElement };
  }
  return { state, hitElement };
}

/**
 * Returns `true` when any modal dialog, context menu, dropdown, or popover is
 * currently open above the base page.
 */
export function hasActiveTopOverlay(): boolean {
  return queryActiveTopOverlayState().kind !== null;
}

/**
 * Universal pointer/hover gate for interactive & ambient UI elements.
 *
 * Returns `true` iff `targetEl` belongs to the currently active top UI layer
 * AND the pointer at `(event.clientX, event.clientY)` is not occluded by a
 * floating/sticky chrome surface outside `targetEl`.
 */
export function isPointerAllowedForElement(
  targetEl: Element | null | undefined,
  event?: PointerLikeEvent,
): boolean {
  if (!targetEl) return false;

  const { state, hitElement } = getStateForEvent(event);

  // 1. Active modal or popup layer gate:
  if (state.topModal) {
    const activePopupsAboveModal = state.popups.filter((p) =>
      isElementAboveOrInsideModal(p, state.topModal!),
    );
    if (activePopupsAboveModal.length > 0) {
      // A dropdown/listbox is open on top of the modal: only elements inside
      // that open popup may react.
      if (!activePopupsAboveModal.some((p) => p.contains(targetEl))) {
        return false;
      }
    } else if (!state.topModal.contains(targetEl)) {
      // Base page (or lower modal beneath topModal) is completely inert.
      return false;
    }
  } else if (state.popups.length > 0) {
    // A context menu (ПКМ), flyout, dropdown, or popover is open over the page:
    // base-page elements outside the open popup(s) must not react to the mouse.
    if (!state.popups.some((p) => p.contains(targetEl))) {
      return false;
    }
  }

  // 2. Event target quick check (covers jsdom unit tests without layout hit-testing):
  if (event?.target instanceof Element) {
    const targetOverlay = event.target.closest(MODAL_OR_POPUP_SELECTOR);
    if (targetOverlay && !targetOverlay.contains(targetEl) && isVisibleOverlayElement(targetOverlay)) {
      return false;
    }
  }

  // 3. Physical point hit-test occlusion check (sticky topbar, sidebar, toast,
  //    activity journal, selection bar covering scrolled content underneath):
  if (hitElement) {
    const occluder = hitElement.closest(ALL_OCCLUDERS_SELECTOR);
    if (occluder && !occluder.contains(targetEl)) {
      return false;
    }
  }

  return true;
}

export type AmbientPointerEventType = 'pointermove' | 'mousemove' | 'pointerover' | 'mouseover';

export interface AmbientPointerListenerOptions {
  capture?: boolean;
  passive?: boolean;
  onBlocked?: (event: PointerEvent | MouseEvent) => void;
}

/**
 * Attaches a layer-guarded ambient pointer/mouse listener. Future interactive
 * components and composables should use this helper (or call
 * `isPointerAllowedForElement` directly) instead of raw `addEventListener`.
 */
export function addAmbientPointerListener(
  listenTarget: EventTarget,
  type: AmbientPointerEventType,
  getOwnerElement: () => Element | null | undefined,
  handler: (event: PointerEvent | MouseEvent) => void,
  options?: AmbientPointerListenerOptions,
): () => void {
  const capture = options?.capture ?? false;
  const listenerOpts: AddEventListenerOptions = {
    capture,
    passive: options?.passive ?? true,
  };

  const wrapped = (rawEvent: Event) => {
    const event = rawEvent as PointerEvent | MouseEvent;
    const owner = getOwnerElement();
    if (!isPointerAllowedForElement(owner, event)) {
      options?.onBlocked?.(event);
      return;
    }
    handler(event);
  };

  listenTarget.addEventListener(type, wrapped, listenerOpts);
  return () => {
    listenTarget.removeEventListener(type, wrapped, capture);
  };
}

// ----- Reactive `<html data-top-overlay="modal|popup">` synchronization -----

let observerInstalledCount = 0;
let domObserver: MutationObserver | null = null;
let syncScheduled = false;

export function syncTopOverlayDomAttribute(): TopOverlayKind | null {
  if (!isBrowserDom() || !document.documentElement) return null;
  const { kind } = queryActiveTopOverlayState();
  const root = document.documentElement;
  if (kind) {
    if (root.dataset.topOverlay !== kind) {
      root.dataset.topOverlay = kind;
    }
  } else if (root.dataset.topOverlay !== undefined) {
    delete root.dataset.topOverlay;
  }
  return kind;
}

function scheduleSyncTopOverlay(): void {
  if (syncScheduled || !isBrowserDom()) return;
  syncScheduled = true;
  queueMicrotask(() => {
    syncScheduled = false;
    syncTopOverlayDomAttribute();
  });
}

/**
 * Installs a singleton `MutationObserver` on `document.body` that keeps
 * `html[data-top-overlay="modal" | "popup"]` synchronized whenever any modal,
 * context menu, dropdown, or popover opens or closes.
 */
export function installTopLayerObserver(): () => void {
  if (!isBrowserDom()) return () => {};
  observerInstalledCount++;
  if (observerInstalledCount === 1) {
    syncTopOverlayDomAttribute();
    if (typeof MutationObserver !== 'undefined' && document.body) {
      domObserver = new MutationObserver(() => {
        scheduleSyncTopOverlay();
      });
      domObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden', 'open', 'aria-modal', 'aria-hidden'],
      });
    }
  }

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    observerInstalledCount = Math.max(0, observerInstalledCount - 1);
    if (observerInstalledCount === 0) {
      domObserver?.disconnect();
      domObserver = null;
      if (isBrowserDom() && document.documentElement) {
        delete document.documentElement.dataset.topOverlay;
      }
    }
  };
}
