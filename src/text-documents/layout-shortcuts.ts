import type { EditorView } from '@tiptap/pm/view';
import { layoutShortcutsEnabled, shortcutKey } from '../utils/shortcutKey';

/**
 * ProseMirror falls back to legacy keyCode only after trying the typed key.
 * Use physical positions first, including when keyCode is zero. Run the
 * registered keymaps once and leave unhandled defaults to the browser.
 */
export function handleLayoutShortcut(view: EditorView, event: KeyboardEvent): boolean {
  if (!layoutShortcutsEnabled() || !view.editable || view.composing ||
      event.defaultPrevented || !(event.ctrlKey || event.metaKey)) return false;
  const key = shortcutKey(event);
  if (!/^[a-z0-9]$/.test(key) || event.key === key) return false;
  const normalized = new KeyboardEvent('keydown', {
    key, code: event.code, ctrlKey: event.ctrlKey, metaKey: event.metaKey,
    shiftKey: event.shiftKey, altKey: event.altKey, repeat: event.repeat,
    cancelable: true,
  });
  const handled = view.someProp('handleKeyDown', handler => handler(view, normalized));
  if (handled || normalized.defaultPrevented) event.preventDefault();
  // A false return would allow ProseMirror to dispatch the original key again.
  return true;
}
