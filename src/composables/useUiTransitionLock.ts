/**
 * Lightweight timestamp-based transition lock for 120Hz frame-pacing.
 *
 * Interactive drawers, modals, and bottom sheets call `markUiTransition()` when
 * starting a slide/enter/exit transition so ambient background canvas loops
 * (such as `WinterSnowfall`) skip `clearRect` + particle draws during the
 * transition window and yield the full 8.33ms GPU frame budget.
 */

let transitionUntilMs = 0;

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function markUiTransition(durationMs = 280): void {
  if (durationMs <= 0) return;
  const until = nowMs() + durationMs;
  if (until > transitionUntilMs) {
    transitionUntilMs = until;
  }
}

export function isUiTransitionActive(): boolean {
  return nowMs() < transitionUntilMs;
}

export function resetUiTransitionLock(): void {
  transitionUntilMs = 0;
}
