export type WishlistTextToken = { type: 'text' | 'link'; value: string; href?: string };

const URL_RE = /https?:\/\/[^\s<>"']+/gi;
const TRAILING_RE = /[.,;:!?)]+$/;

/**
 * Splits plain text into text and link tokens. Only http(s) URLs become links
 * (so `javascript:` and `data:` stay plain text); consumers render the tokens
 * with Vue templates, never as HTML.
 */
export function tokenizeWishlistText(text: string): WishlistTextToken[] {
  const tokens: WishlistTextToken[] = [];
  const source = text ?? '';
  let last = 0;
  const push = (type: 'text' | 'link', value: string, href?: string) => {
    if (!value) return;
    const prev = tokens[tokens.length - 1];
    if (type === 'text' && prev?.type === 'text') prev.value += value;
    else tokens.push(href ? { type, value, href } : { type, value });
  };
  for (const match of source.matchAll(URL_RE)) {
    const start = match.index ?? 0;
    let url = match[0];
    const trailing = TRAILING_RE.exec(url)?.[0] ?? '';
    if (trailing) url = url.slice(0, -trailing.length);
    let valid = false;
    try {
      const parsed = new URL(url);
      valid = (parsed.protocol === 'http:' || parsed.protocol === 'https:') && url.length > parsed.protocol.length + 2;
    } catch {
      valid = false;
    }
    push('text', source.slice(last, start));
    if (valid) {
      push('link', url, url);
      push('text', trailing);
    } else {
      push('text', match[0]);
    }
    last = start + match[0].length;
  }
  push('text', source.slice(last));
  return tokens;
}
