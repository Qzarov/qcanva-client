// @vitest-environment jsdom
import { nextTick } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerBackHandler, runBackHandlers } from './useBackHandler';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' },
}));

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});
const register = (handler: () => boolean) => {
  const off = registerBackHandler(handler);
  cleanups.push(off);
  return off;
};

describe('back handler registry', () => {
  it('reports unhandled when nothing is registered', () => {
    expect(runBackHandlers()).toBe(false);
  });

  it('asks the most recently registered handler first and stops at the first that handles it', () => {
    const calls: string[] = [];
    register(() => { calls.push('outer'); return true; });
    register(() => { calls.push('inner'); return true; });
    expect(runBackHandlers()).toBe(true);
    expect(calls).toEqual(['inner']);
  });

  it('falls through handlers that decline', () => {
    const outer = vi.fn(() => true);
    register(outer);
    register(() => false);
    expect(runBackHandlers()).toBe(true);
    expect(outer).toHaveBeenCalledOnce();
  });

  it('stops asking a handler once it unregisters', () => {
    const handler = vi.fn(() => true);
    const off = register(handler);
    off();
    expect(runBackHandlers()).toBe(false);
    expect(handler).not.toHaveBeenCalled();
  });

  it('does not pop a newly opened modal when close-A + nextTick open-B share one sentinel', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true });
    let currentState: Record<string, unknown> | null = { current: '/files' };
    const pushSpy = vi.spyOn(window.history, 'pushState').mockImplementation((state) => {
      currentState = (state ?? null) as Record<string, unknown> | null;
    });
    const stateGetter = vi.spyOn(window.history, 'state', 'get').mockImplementation(() => currentState);
    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {
      currentState = { current: '/files' };
    });

    const extraOffs: Array<() => void> = [];
    try {
      const offA = registerBackHandler(() => true);
      expect(pushSpy).toHaveBeenCalledTimes(1);

      offA();
      await nextTick(() => {
        extraOffs.push(registerBackHandler(() => true));
      });
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(backSpy).not.toHaveBeenCalled();
      expect(pushSpy).toHaveBeenCalledTimes(1);
      expect(currentState?.__qspaceBackTop).toBeTypeOf('number');
      expect(runBackHandlers()).toBe(true);

      extraOffs.splice(0).forEach((off) => off());
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(backSpy).toHaveBeenCalledTimes(1);
    } finally {
      extraOffs.splice(0).forEach((off) => off());
      pushSpy.mockRestore();
      stateGetter.mockRestore();
      backSpy.mockRestore();
    }
  });
});
