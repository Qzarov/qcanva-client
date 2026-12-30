// Never write a stale projection back to the native editor. Offsets use UTF-16,
// like Editor.offsetToPos, but a change must not split an emoji in half.
export const maxLength = 1024 * 1024;
export function markdownChange(current: string, expected: string, next: unknown) {
  if (current !== expected || typeof next !== 'string' || next.length > maxLength || next.includes('\0'))
    throw Error('Заметка изменилась или превышает лимит. Правка не применена.');
  if (current === next) return null;
  let from = 0;
  while (current[from] === next[from]) from++;
  if (from && /[\uD800-\uDBFF]/.test(current[from - 1])) from--;
  let to = current.length;
  let end = next.length;
  while (to > from && end > from && current[to - 1] === next[end - 1]) {
    to--;
    end--;
  }
  if (to < current.length && /[\uDC00-\uDFFF]/.test(current[to])) {
    to++;
    end++;
  }
  return { from, to, text: next.slice(from, end) };
}
