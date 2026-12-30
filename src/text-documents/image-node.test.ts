// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { createImageNodeView, TextDocumentImageNodeViewExtension } from './image-node';

function mountImage(
  src: string,
  token = '',
  extra: { rawEmbed?: string | null; onImageError?: (id: string, src?: string | null) => Promise<boolean> } = {},
): HTMLImageElement {
  const factory = createImageNodeView({
    getDocumentId: () => 'doc-1',
    getImageToken: () => token,
    onImageError: extra.onImageError ?? (async () => false),
  });
  const node = {
    type: { name: 'image' },
    attrs: { src, alt: '', title: '', rawEmbed: extra.rawEmbed ?? null },
  } as never;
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

  it('resolves safe relative attachment paths via /text-documents/:id/attachment?path=...&t=...', () => {
    const img = mountImage('attachments/фото.jpg', 'tok-att', { rawEmbed: '![[attachments/фото.jpg|640]]' });
    expect(img.getAttribute('src')).toBe(
      'http://localhost:3001/api/text-documents/doc-1/attachment?path=attachments%2F%D1%84%D0%BE%D1%82%D0%BE.jpg&t=tok-att',
    );
    expect(img.getAttribute('referrerpolicy')).toBeNull();
    expect(img.getAttribute('data-raw-embed')).toBe('![[attachments/фото.jpg|640]]');

    // Without token yet, omits src so browser does not request a broken SPA path
    const noTokenImg = mountImage('attachments/фото.jpg', '');
    expect(noTokenImg.getAttribute('src')).toBeNull();
  });

  it('refreshes token on attachment error and marks broken state without looping on unrecovered failure', async () => {
    let token = 'tok-expired';
    const onImageError = vi.fn()
      .mockImplementationOnce(async () => {
        token = 'tok-fresh';
        return true;
      })
      .mockResolvedValueOnce(false);
    const factory = createImageNodeView({
      getDocumentId: () => 'doc-1',
      getImageToken: () => token,
      onImageError,
    });
    const node = { type: { name: 'image' }, attrs: { src: 'attachments/pic.png', alt: 'Pic', title: '' } } as never;
    const dom = factory(node).dom as HTMLImageElement;
    expect(dom.getAttribute('src')).toContain('t=tok-expired');

    dom.dispatchEvent(new Event('error'));
    await Promise.resolve();
    await Promise.resolve();
    expect(onImageError).toHaveBeenCalledTimes(1);
    expect(dom.getAttribute('src')).toContain('t=tok-fresh');
    expect(dom.getAttribute('data-image-broken')).toBeNull();

    dom.dispatchEvent(new Event('error'));
    await Promise.resolve();
    await Promise.resolve();
    expect(onImageError).toHaveBeenCalledTimes(2);
    expect(dom.getAttribute('data-image-broken')).toBe('true');
  });

  it('refuses unsafe src values including traversal, SVG XSS, and scheme/protocol-relative lookalikes', () => {
    const uuid = '11111111-2222-3333-4444-555555555555.png';
    expect(mountImage('//attacker.tld/p.png').getAttribute('src')).toBeNull();
    expect(mountImage(`//evil/api/canvas/files/images/${uuid}`, 'tok').getAttribute('src')).toBeNull();
    expect(mountImage(`/\\evil/api/canvas/files/images/${uuid}`, 'tok').getAttribute('src')).toBeNull();
    expect(mountImage(`text-documents\\doc-1\\images\\${uuid}`, 'tok').getAttribute('src')).toBeNull();
    expect(mountImage(`text-documents/doc-1/images/${uuid}\n`, 'tok').getAttribute('src')).toBeNull();
    expect(mountImage('DATA:image/svg+xml,abc').getAttribute('src')).toBeNull();
    expect(mountImage('javascript:alert(1)').getAttribute('src')).toBeNull();
    expect(mountImage(`javascript:alert(1)/api/canvas/files/images/${uuid}`, 'tok').getAttribute('src')).toBeNull();
    expect(mountImage('../secret.png', 'tok').getAttribute('src')).toBeNull();
    expect(mountImage('attachments/%2e%2e/secret.png', 'tok').getAttribute('src')).toBeNull();
    expect(mountImage('attachments/xss.svg', 'tok').getAttribute('src')).toBeNull();
    expect(mountImage('file:///etc/passwd.png', 'tok').getAttribute('src')).toBeNull();
  });

  it('preserves valid rawEmbed through TipTap schema parseHTML/renderHTML and repaints when imageToken updates', () => {
    let token = '';
    const editor = new Editor({
      extensions: [
        StarterKit,
        Image.configure({ inline: false, allowBase64: false }),
        TextDocumentImageNodeViewExtension.configure({
          getDocumentId: () => 'doc-1',
          getImageToken: () => token,
          onImageError: async () => false,
        }),
      ],
      content: '<img src="attachments/scheme.png" alt="" data-raw-embed="![[attachments/scheme.png|640]]">',
    });

    try {
      const json = editor.getJSON();
      const imageNode = json.content?.find((n) => n.type === 'image');
      expect(imageNode?.attrs?.src).toBe('attachments/scheme.png');
      expect(imageNode?.attrs?.rawEmbed).toBe('![[attachments/scheme.png|640]]');
      expect(editor.getHTML()).toContain('data-raw-embed="![[attachments/scheme.png|640]]"');

      // Initially without token -> no broken src attribute in DOM
      const domImg = editor.view.dom.querySelector('img') as HTMLImageElement | null;
      expect(domImg).not.toBeNull();
      expect(domImg!.getAttribute('src')).toBeNull();

      // Token arrives and TextDocumentView dispatches a transaction -> node view repaints live
      token = 'tok-live';
      editor.view.dispatch(editor.view.state.tr);
      expect(domImg!.getAttribute('src')).toBe(
        'http://localhost:3001/api/text-documents/doc-1/attachment?path=attachments%2Fscheme.png&t=tok-live',
      );
    } finally {
      editor.destroy();
    }
  });
});
