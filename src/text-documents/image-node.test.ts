// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { createImageNodeView } from './image-node';

function mountImage(src: string): HTMLImageElement {
  const factory = createImageNodeView({
    getDocumentId: () => 'doc-1',
    getImageToken: () => '',
    onImageError: async () => false,
  });
  const node = { type: { name: 'image' }, attrs: { src, alt: '', title: '' } } as never;
  return factory(node).dom as HTMLImageElement;
}

describe('createImageNodeView', () => {
  it('sets no-referrer on external http(s) images', () => {
    const img = mountImage('https://attacker.tld/p.png');
    expect(img.getAttribute('src')).toBe('https://attacker.tld/p.png');
    expect(img.referrerPolicy).toBe('no-referrer');
  });

  it('does not set no-referrer on same-origin images', () => {
    const img = mountImage(`${window.location.origin}/a.png`);
    expect(img.getAttribute('referrerpolicy')).toBeNull();
  });

  it('refuses unsafe src values', () => {
    expect(mountImage('//attacker.tld/p.png').getAttribute('src')).toBeNull();
    expect(mountImage('DATA:image/svg+xml,abc').getAttribute('src')).toBeNull();
    expect(mountImage('javascript:alert(1)').getAttribute('src')).toBeNull();
  });
});
