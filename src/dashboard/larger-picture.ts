/**
 * The same picture in the hub's larger size, for a tile the small one is too soft for.
 * `null` = the hub keeps only one size of it. An older hub ignores what it does not know
 * and answers with the small one.
 */
export function largerPictureUrl(url: string): string | null {
  const at = url.indexOf('?');
  const path = at < 0 ? url : url.slice(0, at);
  const params = new URLSearchParams(at < 0 ? '' : url.slice(at + 1));
  if (/\/api\/media\/[^/]+\/rendition$/.test(path)) {
    if (params.get('size') !== 'thumbnail') return null;
    params.set('size', 'preview');
  } else if (/\/api\/drive\/thumbs\/[^/]+$/.test(path)) {
    if (params.get('size') === 'preview') return null;
    params.set('size', 'preview');
  } else if (/\/api\/yandex-disk\/(?:preview|thumb)$/.test(path)) {
    if (params.get('large') === '1') return null;
    // `size` is part of what the link's signature covers, so it stays as it is.
    params.set('large', '1');
  } else if (/\/api\/s\/[^/]+\/yandex\/preview$/.test(path)) {
    if (params.get('size') === 'XXL') return null;
    params.set('size', 'XXL');
  } else {
    return null;
  }
  return `${path}?${params}`;
}
