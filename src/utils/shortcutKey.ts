export function layoutShortcutsEnabled(): boolean {
  return import.meta.env.VITE_QSPACE_LAYOUT_SHORTCUTS_ENABLED === '1';
}

const russianLetters = 'йцукенгшщзфывапролдячсмить';
const physicalLetters = 'qwertyuiopasdfghjklzxcvbnm';

/** For shortcut comparisons only. Never normalize typed text or mutate the event. */
export function shortcutKey(event: KeyboardEvent): string {
  const key = (event.key ?? '').toLowerCase();
  if (!layoutShortcutsEnabled()) return key;
  if (event.isComposing || event.keyCode === 229 || event.getModifierState?.('AltGraph')) return '';
  const code = event.code;
  if (code && code !== 'Unidentified') {
    if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    return /^[a-z0-9]$/.test(key) ? '' : key;
  }
  const index = key.length === 1 ? russianLetters.indexOf(key) : -1;
  return index < 0 ? key : physicalLetters.charAt(index);
}
