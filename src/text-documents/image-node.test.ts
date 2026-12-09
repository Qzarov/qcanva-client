// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { createImageNodeView } from './image-node';

function mountImage(src: string, token = ''): HTMLImageElement {
  const factory = createImageNodeView({
    getDocumentId: () => 'doc-1',
    getImageToken: () => token,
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

  it('allows relative hub resource image paths and maps them with token', () => {
    const uuid = '11111111-2222-3333-4444-555555555555.png';
    const docImg = mountImage(`text-documents/doc-1/images/${uuid}`, 'tok-1');
    expect(docImg.getAttribute('src')).toContain(`/text-documents/doc-1/images/${uuid}?t=tok-1`);
    expect(docImg.getAttribute('referrerpolicy')).toBeNull();

    const legacyImg = mountImage(`api/canvas/files/images/${uuid}`, 'tok-2');
    expect(legacyImg.getAttribute('src')).toContain(`/text-documents/doc-1/images/${uuid}?t=tok-2`);
    expect(legacyImg.getAttribute('referrerpolicy')).toBeNull();
  });

  it('refuses unsafe src values including scheme/protocol-relative lookalikes', () => {
    const uuid = '11111111-2222-3333-4444-555555555555.png';
    expect(mountImage('//attacker.tld/p.png').getAttribute('src')).toBeNull();
    expect(mountImage(`//evil/api/canvas/files/images/${uuid}`, 'tok').getAttribute('src')).toBeNull();
    expect(mountImage(`/\\evil/api/canvas/files/images/${uuid}`, 'tok').getAttribute('src')).toBeNull();
    expect(mountImage(`text-documents\\doc-1\\images\\${uuid}`, 'tok').getAttribute('src')).toBeNull();
    expect(mountImage(`text-documents/doc-1/images/${uuid}\n`, 'tok').getAttribute('src')).toBeNull();
    expect(mountImage('DATA:image/svg+xml,abc').getAttribute('src')).toBeNull();
    expect(mountImage('javascript:alert(1)').getAttribute('src')).toBeNull();
    expect(mountImage(`javascript:alert(1)/api/canvas/files/images/${uuid}`, 'tok').getAttribute('src')).toBeNull();
  });
});
