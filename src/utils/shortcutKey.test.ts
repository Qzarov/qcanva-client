// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { shortcutKey } from './shortcutKey';

describe('shortcutKey', () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  it('preserves the original key by default', () => {
    vi.stubEnv('VITE_QSPACE_LAYOUT_SHORTCUTS_ENABLED', undefined);
    expect(shortcutKey(new KeyboardEvent('keydown', { key: 'Я', code: 'KeyZ' }))).toBe('я');
  });

  it.each([['m', 'Semicolon', ''], ['Я', 'KeyZ', 'z'], ['a', 'KeyQ', 'q'], ['&', 'Digit1', '1'], ['Л', '', 'k'],
    ['ф', 'Unidentified', 'a'], ['Escape', 'Escape', 'escape']])('maps %s using %s', (key, code, expected) => {
    vi.stubEnv('VITE_QSPACE_LAYOUT_SHORTCUTS_ENABLED', '1');
    expect(shortcutKey(new KeyboardEvent('keydown', { key, code }))).toBe(expected);
  });

  it('ignores IME and AltGraph text input', () => {
    vi.stubEnv('VITE_QSPACE_LAYOUT_SHORTCUTS_ENABLED', '1');
    const init = { key: 'д', code: 'KeyL' };
    expect(shortcutKey(new KeyboardEvent('keydown', { ...init, isComposing: true }))).toBe('');
    const event = new KeyboardEvent('keydown', init);
    vi.spyOn(event, 'getModifierState').mockImplementation(name => name === 'AltGraph');
    expect(shortcutKey(event)).toBe('');
  });
});
