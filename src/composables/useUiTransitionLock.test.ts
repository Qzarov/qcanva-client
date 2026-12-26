// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isUiTransitionActive,
  markUiTransition,
  resetUiTransitionLock,
} from './useUiTransitionLock';

describe('useUiTransitionLock', () => {
  let clock = 1000;

  beforeEach(() => {
    clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    resetUiTransitionLock();
  });

  afterEach(() => {
    resetUiTransitionLock();
    vi.restoreAllMocks();
  });

  it('activates for the requested duration and expires cleanly without timers', () => {
    expect(isUiTransitionActive()).toBe(false);

    markUiTransition(280);
    expect(isUiTransitionActive()).toBe(true);

    clock += 279;
    expect(isUiTransitionActive()).toBe(true);

    clock += 1;
    expect(isUiTransitionActive()).toBe(false);
  });

  it('extends overlapping windows without shortening an existing longer lock', () => {
    markUiTransition(300);
    clock += 50;
    markUiTransition(100); // ends at 1150, earlier than 1300
    clock += 200; // now at 1250
    expect(isUiTransitionActive()).toBe(true);

    markUiTransition(200); // extends to 1450
    clock += 199;
    expect(isUiTransitionActive()).toBe(true);
    clock += 1;
    expect(isUiTransitionActive()).toBe(false);
  });
});
