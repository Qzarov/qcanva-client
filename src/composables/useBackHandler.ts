/**
 * In-app handling of the Android system Back button and Mobile Web browser Back.
 *
 * - On native Android (Capacitor), main.ts's backButton listener asks these
 *   handlers first (LIFO) before falling back to route/exit handling.
 * - On Mobile Web (`!Capacitor.isNativePlatform()`, compact viewport <= 960px
 *   or `pointer: coarse`), registering a handler pushes a synthetic history
 *   state `{ __qspaceBackTop: id }` preserving the current URL and listens to
 *   `window` `popstate` so browser Back closes the top LIFO overlay (drawer,
 *   sheet, modal) without navigating away from the current route.
 */

import { Capacitor } from '@capacitor/core';
import { useViewActivity } from './useViewActivity';

/** Returns true when it handled the Back press. */
export type BackHandler = () => boolean;

interface HandlerEntry {
  handler: BackHandler;
  stateId: number | null;
  poppedByBack: boolean;
}

const entries: HandlerEntry[] = [];
let nextSyntheticId = 1;
let popstateAttached = false;
let suppressPopstateCount = 0;

function isMobileWebViewport(): boolean {
  if (typeof window === 'undefined' || typeof window.history === 'undefined') return false;
  if (Capacitor.isNativePlatform()) return false;
  if (window.innerWidth <= 960) return true;
  if (typeof window.matchMedia === 'function') {
    try {
      return window.matchMedia('(pointer: coarse)').matches;
    } catch {
      return false;
    }
  }
  return false;
}

function getCurrentHistoryBackTop(): number | null {
  if (typeof window === 'undefined') return null;
  const st = window.history.state as { __qspaceBackTop?: unknown } | null;
  return typeof st?.__qspaceBackTop === 'number' ? st.__qspaceBackTop : null;
}

function onWindowPopState(): void {
  if (suppressPopstateCount > 0) {
    suppressPopstateCount -= 1;
    return;
  }
  if (!entries.length) return;
  // Find the topmost entry with a synthetic state and mark it popped so its
  // unregister() does not trigger an extra history.back().
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]!;
    if (entry.stateId !== null && !entry.poppedByBack) {
      entry.poppedByBack = true;
      break;
    }
  }
  runBackHandlers();
}

function ensurePopstateListener(): void {
  if (popstateAttached || typeof window === 'undefined') return;
  window.addEventListener('popstate', onWindowPopState);
  popstateAttached = true;
}

function maybeDetachPopstateListener(): void {
  if (!popstateAttached || typeof window === 'undefined') return;
  if (entries.some((e) => e.stateId !== null)) return;
  window.removeEventListener('popstate', onWindowPopState);
  popstateAttached = false;
}

export function registerBackHandler(handler: BackHandler): () => void {
  let stateId: number | null = null;
  if (isMobileWebViewport() && typeof window.history.pushState === 'function') {
    // A new synthetic state is being pushed; any pending programmatic pop
    // from a previously closed overlay can no longer match the new top.
    suppressPopstateCount = 0;
    stateId = nextSyntheticId++;
    const prevState =
      window.history.state && typeof window.history.state === 'object'
        ? (window.history.state as Record<string, unknown>)
        : {};
    try {
      window.history.pushState({ ...prevState, __qspaceBackTop: stateId }, '');
      ensurePopstateListener();
    } catch {
      stateId = null;
    }
  }

  const entry: HandlerEntry = { handler, stateId, poppedByBack: false };
  entries.push(entry);

  return () => {
    const index = entries.lastIndexOf(entry);
    if (index >= 0) entries.splice(index, 1);

    if (
      entry.stateId !== null
      && !entry.poppedByBack
      && getCurrentHistoryBackTop() === entry.stateId
      && typeof window.history.back === 'function'
    ) {
      suppressPopstateCount += 1;
      window.history.back();
      setTimeout(() => {
        if (suppressPopstateCount > 0) suppressPopstateCount -= 1;
      }, 50);
    }
    maybeDetachPopstateListener();
  };
}

/** True if some registered handler took care of the Back press. */
export function runBackHandlers(): boolean {
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i]!.handler()) return true;
  }
  return false;
}

/**
 * Registers `handler` while the calling component is on screen: mounted, and
 * in tab mode also not asleep in a background tab - a hidden page must not
 * answer the system Back.
 */
export function useBackHandler(handler: BackHandler): void {
  let unregister: (() => void) | null = null;
  useViewActivity({
    onShow: () => { unregister = registerBackHandler(handler); },
    onHide: () => { unregister?.(); unregister = null; },
  });
}
