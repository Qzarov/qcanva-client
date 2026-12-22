/**
 * In-app handling of the Android system Back button and Mobile Web browser Back.
 *
 * - On native Android (Capacitor), main.ts's backButton listener asks these
 *   handlers first (LIFO) before falling back to route/exit handling.
 * - On Mobile Web (`!Capacitor.isNativePlatform()`, compact viewport <= 960px
 *   or `pointer: coarse`), dynamic overlays (`registerBackHandler` with
 *   `mobileWebHistory: true`, the default) share a single synthetic history
 *   sentinel `{ __qspaceBackTop: id }`:
 *   - Permanently mounted base handlers registered via `useBackHandler` pass
 *     `mobileWebHistory: false` so they never push no-op history entries.
 *   - Nested overlays reuse the single sentinel (eliminating non-LIFO orphan
 *     entries). When browser Back pops the sentinel, the top LIFO overlay
 *     closes and a fresh sentinel is re-armed if any dynamic overlay remains.
 *   - Programmatic close of the last overlay clears `activeSentinelId` first
 *     and pops the sentinel in a deferred macrotask; any delayed `popstate`
 *     sees `activeSentinelId === null` and never invokes another handler.
 *   - If a replacement overlay registers after a microtask / Vue `nextTick`
 *     (close-A + open-B transition) before the deferred pop runs, it reuses the
 *     still-unpopped sentinel entry and cancels the pending `history.back()`.
 */

import { Capacitor } from '@capacitor/core';
import { useViewActivity } from './useViewActivity';

/** Returns true when it handled the Back press. */
export type BackHandler = () => boolean;

export interface RegisterBackHandlerOptions {
  /**
   * Whether this handler participates in Mobile Web synthetic `history.pushState`
   * / `popstate` LIFO interception. Defaults to `true` for dynamic overlays;
   * `useBackHandler` sets `false` for permanently mounted base handlers.
   */
  mobileWebHistory?: boolean;
}

interface HandlerEntry {
  handler: BackHandler;
  mobileWebHistory: boolean;
}

const entries: HandlerEntry[] = [];
let nextSentinelId = 1;
let activeSentinelId: number | null = null;
let popstateAttached = false;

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

function hasDynamicMobileWebHandlers(): boolean {
  return entries.some((e) => e.mobileWebHistory);
}

function armMobileWebSentinel(): void {
  if (activeSentinelId !== null) return;
  if (!isMobileWebViewport() || typeof window.history.pushState !== 'function') return;
  const existingId = getCurrentHistoryBackTop();
  if (existingId !== null) {
    activeSentinelId = existingId;
    ensurePopstateListener();
    return;
  }
  const id = nextSentinelId++;
  const prevState =
    window.history.state && typeof window.history.state === 'object'
      ? (window.history.state as Record<string, unknown>)
      : {};
  try {
    window.history.pushState({ ...prevState, __qspaceBackTop: id }, '');
    activeSentinelId = id;
    ensurePopstateListener();
  } catch {
    activeSentinelId = null;
  }
}

function onWindowPopState(): void {
  // If no sentinel is armed (e.g. delayed popstate after programmatic close), ignore.
  if (activeSentinelId === null) return;
  // If history is still positioned on our active sentinel, nothing was popped.
  if (getCurrentHistoryBackTop() === activeSentinelId) return;

  // Browser Back popped our sentinel; disarm before running handlers so
  // unregister() does not trigger an extra history.back().
  activeSentinelId = null;
  runBackHandlers();

  // If nested dynamic overlays remain open, re-arm a fresh sentinel for the next Back.
  if (hasDynamicMobileWebHandlers()) {
    armMobileWebSentinel();
  } else {
    maybeDetachPopstateListener();
  }
}

function ensurePopstateListener(): void {
  if (popstateAttached || typeof window === 'undefined') return;
  window.addEventListener('popstate', onWindowPopState);
  popstateAttached = true;
}

function maybeDetachPopstateListener(): void {
  if (!popstateAttached || typeof window === 'undefined') return;
  if (activeSentinelId !== null || hasDynamicMobileWebHandlers()) return;
  window.removeEventListener('popstate', onWindowPopState);
  popstateAttached = false;
}

export function registerBackHandler(
  handler: BackHandler,
  options: RegisterBackHandlerOptions = {},
): () => void {
  const mobileWebHistory = options.mobileWebHistory !== false && isMobileWebViewport();
  const entry: HandlerEntry = { handler, mobileWebHistory };
  entries.push(entry);

  if (mobileWebHistory) {
    armMobileWebSentinel();
  }

  return () => {
    const index = entries.lastIndexOf(entry);
    if (index >= 0) entries.splice(index, 1);

    if (entry.mobileWebHistory && !hasDynamicMobileWebHandlers() && activeSentinelId !== null) {
      const sentinelToPop = activeSentinelId;
      activeSentinelId = null;
      maybeDetachPopstateListener();
      // Defer history.back() past microtasks / Vue nextTick so a close-A + open-B
      // transition (where B registers its handler in nextTick) reuses the sentinel
      // and cancels this pop instead of having its fresh modal popped mid-open.
      setTimeout(() => {
        if (
          activeSentinelId === null
          && !hasDynamicMobileWebHandlers()
          && getCurrentHistoryBackTop() === sentinelToPop
          && typeof window.history.back === 'function'
        ) {
          window.history.back();
        }
      }, 0);
    }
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
 * answer the system Back. Base mounted handlers do not push Mobile Web
 * synthetic history entries so normal browser Back navigation stays intact.
 */
export function useBackHandler(handler: BackHandler): void {
  let unregister: (() => void) | null = null;
  useViewActivity({
    onShow: () => { unregister = registerBackHandler(handler, { mobileWebHistory: false }); },
    onHide: () => { unregister?.(); unregister = null; },
  });
}
