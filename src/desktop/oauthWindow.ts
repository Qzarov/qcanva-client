export const OAUTH_WINDOW_TIMEOUT_MS = 2 * 60 * 1000;
const POLL_MS = 1000;

export type OAuthWindowEnd = 'closed' | 'timeout';

/**
 * Watches the window of an outside sign-in page. The page cannot report back to the app, so the button that
 * opened it must not wait for that: it is released when the window is closed, or after two minutes at the
 * latest (a shell may hand back no window to look at, and then only the timeout is left). Returns `stop`.
 */
export function watchOAuthWindow(
  win: Pick<Window, 'closed'> | null,
  onEnd: (why: OAuthWindowEnd) => void,
  timeoutMs: number = OAUTH_WINDOW_TIMEOUT_MS,
): () => void {
  let done = false;
  let poll: ReturnType<typeof setInterval> | null = null;
  const finish = (why: OAuthWindowEnd) => {
    if (done) return;
    done = true;
    stop();
    onEnd(why);
  };
  function stop() {
    done = true;
    if (poll !== null) { clearInterval(poll); poll = null; }
    clearTimeout(timer);
  }
  const timer = setTimeout(() => finish('timeout'), timeoutMs);
  if (win) {
    poll = setInterval(() => {
      let closed = false;
      try { closed = win.closed; } catch { closed = true; }
      if (closed) finish('closed');
    }, POLL_MS);
  }
  return stop;
}
