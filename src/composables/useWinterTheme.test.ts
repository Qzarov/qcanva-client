// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWinterTheme } from './useWinterTheme';

const root = document.documentElement;
const { winterEnabled, winterVisible, toggleWinter } = useWinterTheme();
const initial = winterEnabled.value;
const stored = localStorage.getItem('qcanva.winterTheme');

describe('winter motion', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    winterEnabled.value = true;
    Object.defineProperty(root, 'animate', { configurable: true, value: vi.fn() });
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(root, 'animate');
    winterEnabled.value = initial;
    if (stored === null) localStorage.removeItem('qcanva.winterTheme');
    else localStorage.setItem('qcanva.winterTheme', stored);
  });

  it('saves the choice immediately and retains the decorations for the gust', () => {
    expect(root.dataset.winter).toBe('on');
    toggleWinter();
    expect(winterEnabled.value).toBe(false);
    expect(localStorage.getItem('qcanva.winterTheme')).toBe('off');
    expect(root.dataset.winterMotion).toBe('leaving');
    expect(root.dataset.winter).toBe('on');
    vi.advanceTimersByTime(539);
    expect(winterVisible.value).toBe(true);
    expect(root.dataset.winter).toBe('on');
    vi.advanceTimersByTime(1);
    expect(winterVisible.value).toBe(false);
    expect(root.dataset.winter).toBe('off');
    expect(root.dataset.winterMotion).toBeUndefined();
  });

  it('reverses a gust without letting the old timer end the new transition', () => {
    toggleWinter();
    expect(root.dataset.winter).toBe('on');
    vi.advanceTimersByTime(300);
    useWinterTheme().toggleWinter();
    expect(winterEnabled.value).toBe(true);
    expect(localStorage.getItem('qcanva.winterTheme')).toBe('on');
    expect(root.dataset.winter).toBe('on');
    vi.advanceTimersByTime(240);
    expect(root.dataset.winterMotion).toBe('entering');
    expect(winterVisible.value).toBe(true);
    expect(root.dataset.winter).toBe('on');
    vi.advanceTimersByTime(300);
    expect(root.dataset.winterMotion).toBeUndefined();
    expect(winterVisible.value).toBe(true);
    expect(root.dataset.winter).toBe('on');
  });

  it.each(['reduced motion', 'unsupported animations'])('switches instantly with %s', (reason) => {
    if (reason === 'reduced motion') vi.stubGlobal('matchMedia', () => ({ matches: true }));
    else Object.defineProperty(root, 'animate', { configurable: true, value: undefined });
    expect(root.dataset.winter).toBe('on');
    toggleWinter();
    expect(winterVisible.value).toBe(false);
    expect(root.dataset.winter).toBe('off');
    expect(root.dataset.winterMotion).toBeUndefined();
    toggleWinter();
    expect(winterVisible.value).toBe(true);
    expect(root.dataset.winter).toBe('on');
    expect(root.dataset.winterMotion).toBeUndefined();
  });
});
