// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readAppBack, useAppBack } from './appBack';

afterEach(() => { window.history.replaceState(null, ''); readAppBack(); });

describe('appBack', () => {
  it('goes to the previous screen of the app, and nowhere from a direct link or the login page', () => {
    const step = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    const { canGoBack, goBack } = useAppBack();
    for (const [state, can] of [[null, false], [{ back: null }, false], [{ back: '/login?redirect=%2Fhome' }, false], [{ back: '/spaces' }, true]] as const) {
      window.history.replaceState(state, '');
      readAppBack();
      expect(canGoBack.value).toBe(can);
    }
    goBack();
    expect(step).toHaveBeenCalledOnce();
    step.mockRestore();
  });
});
