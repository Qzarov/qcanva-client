// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keydownHandler } from '@tiptap/pm/keymap';
import type { EditorView } from '@tiptap/pm/view';
import { handleLayoutShortcut } from './layout-shortcuts';

function run(init: KeyboardEventInit, shortcut: string) {
  const command = vi.fn(() => true);
  const handler = keydownHandler({ [shortcut]: command });
  const view = {
    editable: true,
    someProp: (_name: string, invoke: (fn: typeof handler) => boolean) => invoke(handler),
  } as unknown as EditorView;
  const event = new KeyboardEvent('keydown', { cancelable: true, ...init });
  const handled = handleLayoutShortcut(view, event);
  return { handled, command, event };
}

describe('physical editor shortcuts', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ['и', 'KeyB', 'Ctrl-b'], ['ш', 'KeyI', 'Ctrl-i'], ['г', 'KeyU', 'Ctrl-u'],
    ['я', 'KeyZ', 'Ctrl-z'], ['Я', 'KeyZ', 'Shift-Ctrl-z'], ['*', 'Digit8', 'Shift-Ctrl-8'],
    ['z', 'KeyY', 'Ctrl-y'], ['и', '', 'Ctrl-b'],
  ])('runs %s on %s through the installed keymap once', (key, code, shortcut) => {
    vi.stubEnv('VITE_QSPACE_LAYOUT_SHORTCUTS_ENABLED', '1');
    const result = run({ key, code, ctrlKey: true, shiftKey: shortcut.includes('Shift') }, shortcut);
    expect(result.handled).toBe(true);
    expect(result.event.defaultPrevented).toBe(true);
    expect(result.command).toHaveBeenCalledTimes(1);
    expect(result.event.key).toBe(key);
  });

  it('respects Meta and leaves native clipboard defaults alone', () => {
    vi.stubEnv('VITE_QSPACE_LAYOUT_SHORTCUTS_ENABLED', '1');
    expect(run({ key: 'и', code: 'KeyB', metaKey: true }, 'Meta-b').command).toHaveBeenCalledOnce();
    expect(run({ key: 'с', code: 'KeyC', ctrlKey: true }, 'Ctrl-b').event.defaultPrevented).toBe(false);
  });

  it('leaves the original pipeline alone for typing, composition and the disabled feature', () => {
    const init = { key: 'и', code: 'KeyB', ctrlKey: true };
    vi.stubEnv('VITE_QSPACE_LAYOUT_SHORTCUTS_ENABLED', undefined);
    expect(run(init, 'Ctrl-b').handled).toBe(false);
    vi.stubEnv('VITE_QSPACE_LAYOUT_SHORTCUTS_ENABLED', '1');
    expect(run({ ...init, ctrlKey: false }, 'Ctrl-b').handled).toBe(false);
    expect(run({ ...init, isComposing: true }, 'Ctrl-b').handled).toBe(false);
  });
});
