export type WishlistTextToken = { type: 'text' | 'link'; value: string; href?: string };

const URL_RE = /https?:\/\/[^\s<>"']+/gi;
const TRAILING_PUNCT = new Set(['.', ',', ';', ':', '!', '?', '…', '»', '”', ']']);

function splitTrailing(raw: string): { url: string; trailing: string } {
  let url = raw;
  let trailing = '';
  let opens = (url.match(/\(/g) ?? []).length;
  let closes = (url.match(/\)/g) ?? []).length;
  while (url.length > 0) {
    const last = url[url.length - 1]!;
    if (TRAILING_PUNCT.has(last)) {
      url = url.slice(0, -1);
      trailing = last + trailing;
    } else if (last === ')' && closes > opens) {
      url = url.slice(0, -1);
      trailing = ')' + trailing;
      closes -= 1;
    } else {
      break;
    }
  }
  return { url, trailing };
}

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
    const { url, trailing } = splitTrailing(match[0]);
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
