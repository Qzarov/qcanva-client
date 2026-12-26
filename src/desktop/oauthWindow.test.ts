import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OAUTH_WINDOW_TIMEOUT_MS, watchOAuthWindow } from './oauthWindow';

describe('watchOAuthWindow', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('reports «closed» soon after the window is closed', () => {
    const win = { closed: false };
    const end = vi.fn();
    watchOAuthWindow(win, end);
    vi.advanceTimersByTime(3000);
    expect(end).not.toHaveBeenCalled();
    win.closed = true;
    vi.advanceTimersByTime(1000);
    expect(end).toHaveBeenCalledWith('closed');
    vi.advanceTimersByTime(OAUTH_WINDOW_TIMEOUT_MS);
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('reports «timeout» after two minutes when the window stays open', () => {
    const end = vi.fn();
    watchOAuthWindow({ closed: false }, end);
    vi.advanceTimersByTime(OAUTH_WINDOW_TIMEOUT_MS - 1);
    expect(end).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(end).toHaveBeenCalledWith('timeout');
  });

  it('with no window to look at, only the timeout frees it', () => {
    const end = vi.fn();
    watchOAuthWindow(null, end);
    vi.advanceTimersByTime(OAUTH_WINDOW_TIMEOUT_MS);
    expect(end).toHaveBeenCalledWith('timeout');
  });

  it('treats a window that cannot be read as closed', () => {
    const end = vi.fn();
    watchOAuthWindow({ get closed(): boolean { throw new Error('gone'); } }, end);
    vi.advanceTimersByTime(1000);
    expect(end).toHaveBeenCalledWith('closed');
  });

  it('stop() cancels everything', () => {
    const end = vi.fn();
    const stop = watchOAuthWindow({ closed: true }, end);
    stop();
    vi.advanceTimersByTime(OAUTH_WINDOW_TIMEOUT_MS * 2);
    expect(end).not.toHaveBeenCalled();
  });
});
