/**
 * v-file-info="{ title, rows }": a file or resource tile shows, on desktop
 * hover, its full name and metadata (size, type, dates) in a floating card.
 *
 * Desktop pointer only: suppressed on touch (`pointerType === 'touch'` or
 * coarse-only touch screens). Appears after a short hover delay (~260ms) so
 * quick cursor sweeps never flicker, and hides immediately on leave, press,
 * dragstart, contextmenu, scroll, Escape, or window blur. Rendered as a single
 * fixed-position card appended to <body> so it is never clipped by card
 * overflow, with `pointer-events: none` so it never intercepts clicks.
 */

import type { Directive } from 'vue';
import { isPointerAllowedForElement, type PointerLikeEvent } from '../ui/topLayerGuard';

export type FileInfo = {
  title: string;
  /** [label, value] pairs; empty values are left out. */
  rows: Array<[string, string | null | undefined]>;
};

export const FILE_INFO_DELAY_MS = 260;
const GAP = 8;
const VIEWPORT_MARGIN = 8;

type ElementState = {
  info: FileInfo | null;
  timer: ReturnType<typeof setTimeout> | null;
  cleanup: () => void;
};

const infos = new WeakMap<HTMLElement, ElementState>();
/** What `v-file-info` was given for this element, without the empty rows. */
export function fileInfoOf(el: Element): FileInfo | null {
  const info = infos.get(el as HTMLElement)?.info;
  return info ? { ...info, rows: info.rows.filter(([, value]) => Boolean(value)) } : null;
}

/** The same facts for a phone, which has no hover: its action sheet shows them above the actions. */
export function fileInfoOfTile(selectKey: string): FileInfo | null {
  for (const el of document.querySelectorAll<HTMLElement>('[data-select-key]')) {
    const info = el.dataset.selectKey === selectKey ? fileInfoOf(el) : null;
    if (info) return info;
  }
  return null;
}

let panel: HTMLDivElement | null = null;
let owner: HTMLElement | null = null;
let pendingOwner: HTMLElement | null = null;
let globalListenersAttached = false;

function isCoarseOnlyDevice(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  } catch {
    return false;
  }
}

function panelElement(): HTMLDivElement {
  if (panel && panel.isConnected) return panel;
  panel = document.createElement('div');
  panel.className = 'ui-file-info';
  panel.setAttribute('role', 'tooltip');
  panel.id = 'ui-file-info';
  panel.dataset.fileInfo = '';
  document.body.appendChild(panel);
  return panel;
}

function render(box: HTMLDivElement, info: FileInfo) {
  box.replaceChildren();
  const title = document.createElement('div');
  title.className = 'ui-file-info-title';
  title.textContent = info.title;
  box.appendChild(title);
  const rows = info.rows.filter(([, value]) => Boolean(value));
  if (!rows.length) return;
  const list = document.createElement('dl');
  list.className = 'ui-file-info-rows';
  for (const [label, value] of rows) {
    const term = document.createElement('dt');
    term.textContent = label;
    const detail = document.createElement('dd');
    detail.textContent = value!;
    list.append(term, detail);
  }
  box.appendChild(list);
}

function place(el: HTMLElement, box: HTMLDivElement) {
  const rect = el.getBoundingClientRect();
  const boxRect = box.getBoundingClientRect();
  const width = box.offsetWidth || Math.round(boxRect.width) || 240;
  const height = box.offsetHeight || Math.round(boxRect.height) || 88;
  const vw = window.innerWidth || 1024;
  const vh = window.innerHeight || 768;

  const fitsBelow = rect.bottom + GAP + height <= vh - VIEWPORT_MARGIN;
  const fitsAbove = rect.top - GAP - height >= VIEWPORT_MARGIN;
  const below = fitsBelow || !fitsAbove;
  const rawTop = below ? rect.bottom + GAP : rect.top - GAP - height;
  const top = Math.max(VIEWPORT_MARGIN, Math.min(rawTop, Math.max(VIEWPORT_MARGIN, vh - height - VIEWPORT_MARGIN)));
  const maxLeft = Math.max(VIEWPORT_MARGIN, vw - width - VIEWPORT_MARGIN);
  const left = Math.max(VIEWPORT_MARGIN, Math.min(rect.left, maxLeft));

  box.style.top = `${Math.round(top)}px`;
  box.style.left = `${Math.round(left)}px`;
  box.dataset.side = below ? 'bottom' : 'top';
}

const onGlobalDismiss = () => hideFileInfo();
const onGlobalKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape') hideFileInfo();
};

function attachGlobalListeners() {
  if (globalListenersAttached || typeof window === 'undefined') return;
  globalListenersAttached = true;
  window.addEventListener('scroll', onGlobalDismiss, true);
  window.addEventListener('blur', onGlobalDismiss);
  window.addEventListener('keydown', onGlobalKeydown, true);
}

function detachGlobalListeners() {
  if (!globalListenersAttached || typeof window === 'undefined') return;
  globalListenersAttached = false;
  window.removeEventListener('scroll', onGlobalDismiss, true);
  window.removeEventListener('blur', onGlobalDismiss);
  window.removeEventListener('keydown', onGlobalKeydown, true);
}

function show(el: HTMLElement) {
  if (!el.isConnected || !isPointerAllowedForElement(el)) return;
  const state = infos.get(el);
  if (!state?.info) return;
  pendingOwner = null;
  const box = panelElement();
  render(box, state.info);
  if (owner && owner !== el) {
    owner.removeAttribute('aria-describedby');
  }
  owner = el;
  el.setAttribute('aria-describedby', box.id);
  place(el, box);
  attachGlobalListeners();
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      if (owner === el) {
        place(el, box);
        box.classList.add('visible');
      }
    });
  } else {
    box.classList.add('visible');
  }
}

export function hideFileInfo(el?: HTMLElement) {
  if (el) {
    const state = infos.get(el);
    if (state?.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    if (pendingOwner === el) pendingOwner = null;
    if (owner !== el) {
      if (!owner && !pendingOwner) detachGlobalListeners();
      return;
    }
  } else if (pendingOwner) {
    const pendingState = infos.get(pendingOwner);
    if (pendingState?.timer) {
      clearTimeout(pendingState.timer);
      pendingState.timer = null;
    }
    pendingOwner = null;
  }
  owner?.removeAttribute('aria-describedby');
  owner = null;
  panel?.classList.remove('visible');
  if (!pendingOwner) detachGlobalListeners();
}

export const vFileInfo: Directive<HTMLElement, FileInfo | null> = {
  mounted(el, binding) {
    // `.sheet`: the tile has a hover card of its own; the facts are for the phone's action sheet only.
    const sheetOnly = Boolean(binding.modifiers?.sheet);
    const state: ElementState = {
      info: binding.value ?? null,
      timer: null,
      cleanup: () => undefined,
    };
    infos.set(el, state);

    const clearTimer = () => {
      if (state.timer) {
        clearTimeout(state.timer);
        state.timer = null;
      }
      if (pendingOwner === el) pendingOwner = null;
    };

    const scheduleShow = (event?: PointerLikeEvent) => {
      if (sheetOnly || !state.info || isCoarseOnlyDevice()) return;
      if (!isPointerAllowedForElement(el, event)) return;
      if (owner === el && panel?.classList.contains('visible')) return;
      if (state.timer) return;
      if (pendingOwner && pendingOwner !== el) {
        const prev = infos.get(pendingOwner);
        if (prev?.timer) {
          clearTimeout(prev.timer);
          prev.timer = null;
        }
      }
      if (owner && owner !== el) {
        hideFileInfo(owner);
      }
      pendingOwner = el;
      attachGlobalListeners();
      state.timer = setTimeout(() => {
        state.timer = null;
        show(el);
      }, FILE_INFO_DELAY_MS);
    };

    const onPointerEnter = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      scheduleShow(event);
    };

    const onMouseEnter = (event: MouseEvent) => {
      scheduleShow(event);
    };

    const onDismiss = () => {
      clearTimer();
      hideFileInfo(el);
    };

    el.addEventListener('pointerenter', onPointerEnter);
    el.addEventListener('mouseenter', onMouseEnter);
    el.addEventListener('pointerleave', onDismiss);
    el.addEventListener('mouseleave', onDismiss);
    el.addEventListener('pointerdown', onDismiss);
    el.addEventListener('dragstart', onDismiss);
    el.addEventListener('contextmenu', onDismiss);

    state.cleanup = () => {
      clearTimer();
      el.removeEventListener('pointerenter', onPointerEnter);
      el.removeEventListener('mouseenter', onMouseEnter);
      el.removeEventListener('pointerleave', onDismiss);
      el.removeEventListener('mouseleave', onDismiss);
      el.removeEventListener('pointerdown', onDismiss);
      el.removeEventListener('dragstart', onDismiss);
      el.removeEventListener('contextmenu', onDismiss);
    };
  },
  updated(el, binding) {
    const state = infos.get(el);
    if (!state) return;
    state.info = binding.value ?? null;
    if (owner === el && panel) {
      if (state.info) {
        render(panel, state.info);
        place(el, panel);
      } else {
        hideFileInfo(el);
      }
    }
  },
  unmounted(el) {
    const state = infos.get(el);
    if (!state) return;
    state.cleanup();
    hideFileInfo(el);
    infos.delete(el);
  },
};
