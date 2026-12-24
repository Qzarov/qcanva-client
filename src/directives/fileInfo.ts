/**
 * v-file-info="{ title, rows }": a file or resource tile shows, on desktop
 * hover, its full name and metadata (size, type, dates) in a floating card.
 *
 * Desktop pointer only: suppressed on touch (`pointerType === 'touch'` or
 * coarse-only touch screens). Appears only after the pointer has rested on the
 * tile for about a second (`whenPointerRests`), so a moving cursor never raises it, and hides on press, dragstart,
 * contextmenu, scroll, Escape, or window blur. Leaving the tile gives a moment
 * to reach the card: its text can be selected, and a click on a value copies
 * it. Rendered as a single fixed-position card appended to <body> so it is
 * never clipped by card overflow.
 */

import type { Directive } from 'vue';
import { useI18n } from '../composables/useI18n';
import { isPointerAllowedForElement, type PointerLikeEvent } from '../ui/topLayerGuard';

export type FileInfo = {
  title: string;
  /** [label, value] pairs; empty values are left out. */
  rows: Array<[string, string | null | undefined]>;
};

/** How long the pointer has to lie still on a tile before its card shows. */
export const FILE_INFO_DELAY_MS = 950;
/** A hand's tremor; a farther move starts the wait over. */
export const FILE_INFO_STILL_PX = 2;
/** Time to cross from the tile to its card. */
export const FILE_INFO_GRACE_MS = 220;
const GAP = 4;
const VIEWPORT_MARGIN = 8;

type ElementState = {
  info: FileInfo | null;
  /** Stops the wait for the pointer to come to rest. */
  wait: (() => void) | null;
  cleanup: () => void;
};

type PointerAt = { clientX: number; clientY: number };

/**
 * Calls `fire` once the pointer has rested on `el` for the delay: every move farther than a tremor
 * starts over, so a slowly travelling mouse never gets a card. Returns the way to call it off.
 */
export function whenPointerRests(el: Element, from: Partial<PointerAt> | undefined, fire: (at: PointerAt) => void): () => void {
  let at: PointerAt = { clientX: from?.clientX ?? 0, clientY: from?.clientY ?? 0 };
  let timer: ReturnType<typeof setTimeout>;
  const stop = () => {
    clearTimeout(timer);
    el.removeEventListener('pointermove', onMove);
  };
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { stop(); fire(at); }, FILE_INFO_DELAY_MS);
  };
  const onMove = (event: Event) => {
    const { clientX, clientY, pointerType } = event as PointerEvent;
    if (pointerType === 'touch' || !isPointerAllowedForElement(el, event as PointerEvent)) return;
    if (Math.hypot(clientX - at.clientX, clientY - at.clientY) <= FILE_INFO_STILL_PX) return;
    at = { clientX, clientY };
    arm();
  };
  el.addEventListener('pointermove', onMove);
  arm();
  return stop;
}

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
let graceTimer: ReturnType<typeof setTimeout> | null = null;

function stopGrace() {
  if (graceTimer) clearTimeout(graceTimer);
  graceTimer = null;
}

/** Copies a value; the tick stands in its place for a moment. Selected text is left to the user. */
export async function copyFact(el: HTMLElement): Promise<void> {
  if (window.getSelection()?.toString()) return;
  try {
    await navigator.clipboard.writeText(el.dataset.copy ?? '');
    el.dataset.copied = useI18n().t('copied');
    setTimeout(() => { delete el.dataset.copied; }, 1200);
  } catch { /* the text can still be selected */ }
}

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
  panel.addEventListener('pointerenter', stopGrace);
  panel.addEventListener('pointerleave', () => hideFileInfo());
  panel.addEventListener('click', (event) => {
    const value = (event.target as HTMLElement).closest<HTMLElement>('[data-copy]');
    if (value) void copyFact(value);
  });
  document.body.appendChild(panel);
  return panel;
}

function render(box: HTMLDivElement, info: FileInfo) {
  box.replaceChildren();
  const title = document.createElement('div');
  title.className = 'ui-file-info-title';
  title.textContent = info.title;
  title.dataset.copy = info.title;
  title.title = useI18n().t('fileInfoCopy');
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
    detail.dataset.copy = value!;
    detail.title = useI18n().t('fileInfoCopy');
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
  stopGrace();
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
  if (!el || owner === el) stopGrace();
  if (el) {
    const state = infos.get(el);
    state?.wait?.();
    if (state) state.wait = null;
    if (pendingOwner === el) pendingOwner = null;
    if (owner !== el) {
      if (!owner && !pendingOwner) detachGlobalListeners();
      return;
    }
  } else if (pendingOwner) {
    const pendingState = infos.get(pendingOwner);
    pendingState?.wait?.();
    if (pendingState) pendingState.wait = null;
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
      wait: null,
      cleanup: () => undefined,
    };
    infos.set(el, state);

    const clearTimer = () => {
      state.wait?.();
      state.wait = null;
      if (pendingOwner === el) pendingOwner = null;
    };

    const scheduleShow = (event?: PointerLikeEvent) => {
      if (owner === el) stopGrace();
      if (sheetOnly || !state.info || isCoarseOnlyDevice()) return;
      if (!isPointerAllowedForElement(el, event)) return;
      if (owner === el && panel?.classList.contains('visible')) return;
      if (state.wait) return;
      if (pendingOwner && pendingOwner !== el) {
        const prev = infos.get(pendingOwner);
        prev?.wait?.();
        if (prev) prev.wait = null;
      }
      if (owner && owner !== el) {
        hideFileInfo(owner);
      }
      pendingOwner = el;
      attachGlobalListeners();
      state.wait = whenPointerRests(el, event as Partial<PointerAt> | undefined, () => {
        state.wait = null;
        show(el);
      });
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
    const onLeave = () => {
      clearTimer();
      if (owner !== el) {
        hideFileInfo(el);
        return;
      }
      stopGrace();
      graceTimer = setTimeout(() => hideFileInfo(el), FILE_INFO_GRACE_MS);
    };

    el.addEventListener('pointerenter', onPointerEnter);
    el.addEventListener('mouseenter', onMouseEnter);
    el.addEventListener('pointerleave', onLeave);
    el.addEventListener('mouseleave', onLeave);
    el.addEventListener('pointerdown', onDismiss);
    el.addEventListener('dragstart', onDismiss);
    el.addEventListener('contextmenu', onDismiss);

    state.cleanup = () => {
      clearTimer();
      el.removeEventListener('pointerenter', onPointerEnter);
      el.removeEventListener('mouseenter', onMouseEnter);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('mouseleave', onLeave);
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
