import { describe, expect, it } from 'vitest';
import {
  resolveCanvasImageUrl,
  isCanvasImageUrl,
  resolveResourceImageUrl,
  isResourceImageUrl,
  isDocumentAttachmentUrl,
  normalizeSafeRelativeImagePath,
  isSafeRelativeImagePath,
  encodeMarkdownImagePath,
  parseObsidianImageEmbed,
  isValidRawEmbed,
  formatClipboardImageFileName,
  resolveDocumentImageUrl,
  mapHtmlImageUrls,
  unmapResourceImageUrl,
  unmapHtmlImageUrls,
} from './imageUrls';

describe('imageUrls helper', () => {
  const canvasId = 'c-12345';
  const token = 'tok_xyz123';
  const uuid = '3f8b0593-1628-4e38-9538-23253b8fc747';

  it('maps an absolute old URL on localhost to API_BASE endpoint', () => {
    const oldUrl = `http://localhost:3001/api/canvas/files/images/${uuid}.png`;
    const mapped = resolveCanvasImageUrl(oldUrl, canvasId, token);
    expect(mapped).toBe(`http://localhost:3001/api/canvas/${canvasId}/images/${uuid}.png?t=${token}`);
  });

  it('maps an absolute old URL on an external S3/CDN host to API_BASE endpoint', () => {
    const s3Url = `https://s3.eu-central-1.amazonaws.com/my-bucket/api/canvas/files/images/${uuid}.jpg`;
    const mapped = resolveCanvasImageUrl(s3Url, canvasId, token);
    expect(mapped).toBe(`http://localhost:3001/api/canvas/${canvasId}/images/${uuid}.jpg?t=${token}`);
  });

  it('maps a relative old URL to API_BASE endpoint', () => {
    const relativeUrl = `/api/canvas/files/images/${uuid}.webp`;
    const mapped = resolveCanvasImageUrl(relativeUrl, canvasId, token);
    expect(mapped).toBe(`http://localhost:3001/api/canvas/${canvasId}/images/${uuid}.webp?t=${token}`);
  });

  it('preserves all supported extensions (png, jpg, jpeg, webp, gif) case-insensitively', () => {
    for (const ext of ['png', 'jpg', 'jpeg', 'webp', 'gif', 'PNG', 'JPEG']) {
      const url = `/api/canvas/files/images/${uuid}.${ext}`;
      const mapped = resolveCanvasImageUrl(url, canvasId, token);
      expect(mapped).toBe(`http://localhost:3001/api/canvas/${canvasId}/images/${uuid}.${ext}?t=${token}`);
    }
  });

  it('avoids /api/api even if apiBase has trailing slash or /api', () => {
    const relativeUrl = `/api/canvas/files/images/${uuid}.png`;
    const withSlash = resolveCanvasImageUrl(relativeUrl, canvasId, token, 'http://localhost:3001/api/');
    expect(withSlash).toBe(`http://localhost:3001/api/canvas/${canvasId}/images/${uuid}.png?t=${token}`);
    expect(withSlash).not.toContain('/api/api');

    const relativeBase = resolveCanvasImageUrl(relativeUrl, canvasId, token, '/api');
    expect(relativeBase).toBe(`/api/canvas/${canvasId}/images/${uuid}.png?t=${token}`);
    expect(relativeBase).not.toContain('/api/api');
  });

  it('leaves external image URLs unchanged', () => {
    const external = 'https://images.unsplash.com/photo-1512345-abc.png';
    expect(resolveCanvasImageUrl(external, canvasId, token)).toBe(external);

    const otherApi = 'https://other-domain.com/api/v1/files/images/cat.jpg';
    expect(resolveCanvasImageUrl(otherApi, canvasId, token)).toBe(otherApi);
  });

  it('leaves URLs with non-matching extensions unchanged', () => {
    const pdf = `/api/canvas/files/images/${uuid}.pdf`;
    expect(resolveCanvasImageUrl(pdf, canvasId, token)).toBe(pdf);

    const svg = `/api/canvas/files/images/${uuid}.svg`;
    expect(resolveCanvasImageUrl(svg, canvasId, token)).toBe(svg);
  });

  it('leaves old URLs unchanged when token is missing or empty', () => {
    const oldUrl = `/api/canvas/files/images/${uuid}.png`;
    expect(resolveCanvasImageUrl(oldUrl, canvasId, null)).toBe(oldUrl);
    expect(resolveCanvasImageUrl(oldUrl, canvasId, undefined)).toBe(oldUrl);
    expect(resolveCanvasImageUrl(oldUrl, canvasId, '')).toBe(oldUrl);
  });

  it('leaves old URLs unchanged when canvasId is missing or empty', () => {
    const oldUrl = `/api/canvas/files/images/${uuid}.png`;
    expect(resolveCanvasImageUrl(oldUrl, null, token)).toBe(oldUrl);
    expect(resolveCanvasImageUrl(oldUrl, undefined, token)).toBe(oldUrl);
    expect(resolveCanvasImageUrl(oldUrl, '', token)).toBe(oldUrl);
  });

  it('returns empty string when url is empty or null', () => {
    expect(resolveCanvasImageUrl('', canvasId, token)).toBe('');
    expect(resolveCanvasImageUrl(null, canvasId, token)).toBe('');
    expect(resolveCanvasImageUrl(undefined, canvasId, token)).toBe('');
  });

  it('encodes special characters in token and canvasId', () => {
    const specialCanvasId = 'canvas/room 1';
    const specialToken = 'tok+123/abc==&foo';
    const oldUrl = `/api/canvas/files/images/${uuid}.png`;
    const mapped = resolveCanvasImageUrl(oldUrl, specialCanvasId, specialToken);
    expect(mapped).toBe(
      `http://localhost:3001/api/canvas/${encodeURIComponent(specialCanvasId)}/images/${uuid}.png?t=${encodeURIComponent(specialToken)}`,
    );
  });

  it('isCanvasImageUrl identifies canvas image URLs correctly', () => {
    expect(isCanvasImageUrl(`http://localhost:3001/api/canvas/files/images/${uuid}.png`)).toBe(true);
    expect(isCanvasImageUrl(`/api/canvas/files/images/${uuid}.jpg`)).toBe(true);
    expect(isCanvasImageUrl('https://external.com/photo.png')).toBe(false);
    expect(isCanvasImageUrl(null)).toBe(false);
  });

  describe('resolveResourceImageUrl per resource type', () => {
    it('maps text-document image URLs', () => {
      const docId = 'doc-xyz';
      const oldUrl = `/api/canvas/files/images/${uuid}.png`;
      const mapped = resolveResourceImageUrl(oldUrl, 'text-documents', docId, token);
      expect(mapped).toBe(`http://localhost:3001/api/text-documents/${docId}/images/${uuid}.png?t=${token}`);

      const mappedSingular = resolveResourceImageUrl(oldUrl, 'text-document', docId, token);
      expect(mappedSingular).toBe(`http://localhost:3001/api/text-documents/${docId}/images/${uuid}.png?t=${token}`);
    });

    it('maps html-document image URLs', () => {
      const docId = 'html-123';
      const oldUrl = `http://localhost:3001/api/canvas/files/images/${uuid}.webp`;
      const mapped = resolveResourceImageUrl(oldUrl, 'html-documents', docId, token);
      expect(mapped).toBe(`http://localhost:3001/api/html-documents/${docId}/images/${uuid}.webp?t=${token}`);

      const mappedSingular = resolveResourceImageUrl(oldUrl, 'html-document', docId, token);
      expect(mappedSingular).toBe(`http://localhost:3001/api/html-documents/${docId}/images/${uuid}.webp?t=${token}`);
    });

    it('maps interactive-template image URLs (e.g. D&D portrait)', () => {
      const sheetId = 'sheet-456';
      const oldUrl = `/api/canvas/files/images/${uuid}.jpg`;
      const mapped = resolveResourceImageUrl(oldUrl, 'interactive-templates', sheetId, token);
      expect(mapped).toBe(`http://localhost:3001/api/interactive-templates/${sheetId}/images/${uuid}.jpg?t=${token}`);

      const mappedSingular = resolveResourceImageUrl(oldUrl, 'interactive-template', sheetId, token);
      expect(mappedSingular).toBe(`http://localhost:3001/api/interactive-templates/${sheetId}/images/${uuid}.jpg?t=${token}`);
    });

    it('maps canvas image URLs through resolveResourceImageUrl', () => {
      const oldUrl = `/api/canvas/files/images/${uuid}.gif`;
      const mapped = resolveResourceImageUrl(oldUrl, 'canvas', canvasId, token);
      expect(mapped).toBe(`http://localhost:3001/api/canvas/${canvasId}/images/${uuid}.gif?t=${token}`);
    });

    it('isResourceImageUrl identifies both old and tokenized resource URLs', () => {
      expect(isResourceImageUrl(`/api/canvas/files/images/${uuid}.png`)).toBe(true);
      expect(isResourceImageUrl(`http://localhost:3001/api/text-documents/doc-1/images/${uuid}.png?t=abc`)).toBe(true);
      expect(isResourceImageUrl(`/api/html-documents/h-1/images/${uuid}.webp`)).toBe(true);
      expect(isResourceImageUrl(`/api/interactive-templates/s-1/images/${uuid}.jpg?t=xyz`)).toBe(true);
      expect(isResourceImageUrl('https://external.com/photo.jpg')).toBe(false);
    });
  });

  // The server's tokenized routes serve UUID names only; older uploads named by
  // their 64-hex content hash got a 404 there and showed as their label.
  describe('names the tokenized route does not serve', () => {
    const hashName = '6038d696b326a56253934f01fa47cbfdafdf7c04c258503e59e6ffa82a6f4f06.png';
    const uuidName = '3d0bb920-f20f-43cb-8d70-0feb9621e047.png';
    const stored = (name: string) => `https://canvas.qzarov.pro/api/canvas/files/images/${name}`;

    it('keeps a content-hash name on its stored address, and tokenizes a UUID name', () => {
      expect(resolveCanvasImageUrl(stored(hashName), 'c1', 'tok', 'https://qcanva.qzarov.pro/api')).toBe(stored(hashName));
      expect(resolveCanvasImageUrl(stored(uuidName), 'c1', 'tok', 'https://qcanva.qzarov.pro/api'))
        .toBe(`https://qcanva.qzarov.pro/api/canvas/c1/images/${uuidName}?t=tok`);
    });

    it('does the same for every resource type and inside HTML', () => {
      for (const type of ['text-document', 'html-document', 'interactive-template']) {
        expect(resolveResourceImageUrl(stored(hashName), type, 'r1', 'tok', 'https://qcanva.qzarov.pro/api')).toBe(stored(hashName));
      }
      const html = `<img src="${stored(hashName)}"><img src="${stored(uuidName)}">`;
      const mapped = mapHtmlImageUrls(html, 'html-document', 'h1', 'tok', 'https://qcanva.qzarov.pro/api');
      expect(mapped).toContain(`src="${stored(hashName)}"`);
      expect(mapped).toContain(`/html-documents/h1/images/${uuidName}?t=tok`);
    });

    it('accepts the UUID in any case, as the server does', () => {
      const upper = '3D0BB920-F20F-43CB-8D70-0FEB9621E047.PNG';
      expect(resolveCanvasImageUrl(stored(upper), 'c1', 'tok', 'https://qcanva.qzarov.pro/api')).toContain('/canvas/c1/images/');
    });
  });

  describe('mapHtmlImageUrls and unmapHtmlImageUrls', () => {
    it('maps img src attributes within HTML string to resource tokenized route', () => {
      const rawHtml = `
        <div class="content">
          <h1>Title</h1>
          <img src="/api/canvas/files/images/${uuid}.png" alt="Test 1">
          <p>Text</p>
          <img src="https://example.com/other.jpg" alt="External">
        </div>
      `;
      const mapped = mapHtmlImageUrls(rawHtml, 'html-documents', 'doc-99', token);
      expect(mapped).toContain(`src="http://localhost:3001/api/html-documents/doc-99/images/${uuid}.png?t=${token}"`);
      expect(mapped).toContain('src="https://example.com/other.jpg"');
    });

    it('unmaps tokenized resource URLs back to original stored format', () => {
      const tokenized = `http://localhost:3001/api/html-documents/doc-99/images/${uuid}.png?t=${token}`;
      const unmapped = unmapResourceImageUrl(tokenized);
      expect(unmapped).toBe(`http://localhost:3001/api/canvas/files/images/${uuid}.png`);

      const relativeTokenized = `/api/text-documents/doc-77/images/${uuid}.jpg?t=tok123`;
      expect(unmapResourceImageUrl(relativeTokenized)).toBe(`/api/canvas/files/images/${uuid}.jpg`);
    });

    it('unmaps tokenized HTML img src back to original stored format', () => {
      const tokenizedHtml = `
        <div>
          <img src="http://localhost:3001/api/html-documents/doc-99/images/${uuid}.png?t=${token}" alt="Test">
          <img src="https://external.com/cat.png">
        </div>
      `;
      const unmapped = unmapHtmlImageUrls(tokenizedHtml);
      expect(unmapped).toContain(`src="http://localhost:3001/api/canvas/files/images/${uuid}.png"`);
      expect(unmapped).toContain('src="https://external.com/cat.png"');
    });
  });

  describe('T-048 relative Markdown attachments and Obsidian embeds', () => {
    it('normalizes and allows safe relative raster image paths (including Cyrillic, spaces, ./, NFC)', () => {
      expect(normalizeSafeRelativeImagePath('attachments/photo.jpg')).toBe('attachments/photo.jpg');
      expect(normalizeSafeRelativeImagePath('./attachments/фото.PNG')).toBe('attachments/фото.PNG');
      expect(normalizeSafeRelativeImagePath('attachments/%D1%84%D0%BE%D1%82%D0%BE%20(1).webp')).toBe('attachments/фото (1).webp');
      expect(normalizeSafeRelativeImagePath('img/sub/pic.avif')).toBe('img/sub/pic.avif');
      expect(normalizeSafeRelativeImagePath('diagram.bmp')).toBe('diagram.bmp');
      expect(normalizeSafeRelativeImagePath('a/b/c/d/e/f/g/h.gif')).toBe('a/b/c/d/e/f/g/h.gif');
      // NFD Cyrillic (и + combining breve) normalizes to NFC (й)
      const nfd = 'attachments/фа\u0438\u0306л.png';
      expect(normalizeSafeRelativeImagePath(nfd)).toBe('attachments/файл.png');
      expect(isSafeRelativeImagePath('attachments/photo.jpg')).toBe(true);
      expect(isSafeRelativeImagePath(`/api/canvas/files/images/${uuid}.png`)).toBe(false);
    });

    it('rejects path traversal, double encoding, backslashes, schemes, SVG XSS, and excessive depth/length', () => {
      const unsafe = [
        '',
        '   ',
        '../secret.png',
        'attachments/../secret.png',
        'attachments/%2e%2e/secret.png',
        'attachments/%252e%252e/secret.png',
        'attachments/%2f/secret.png',
        'attachments/sub%2fphoto.png',
        'attachments/a%2ejpg',
        'attachments/%00photo.png',
        'attachments/a?b/photo.png',
        'attachments/photo.png?v=1',
        'attachments/a#b/photo.png',
        'attachments/photo.png#top',
        'attachments/%5csecret.png',
        'attachments\\secret.png',
        '././attachments/a.png',
        'attachments/./a.png',
        'attachments//a.png',
        'attachments/a.png/',
        '/attachments/a.png',
        '//evil.tld/a.png',
        'http://example.com/a.png',
        'https://example.com/a.png',
        'javascript:alert(1).png',
        'data:image/png;base64,AAAA',
        'file:///etc/passwd.png',
        'disk:/attachments/a.png',
        'C:/attachments/a.png',
        'attachments/xss.svg',
        'attachments/page.html',
        'attachments/.png',
        'attachments/a.png\0.jpg',
        'attachments/a\n.png',
        'a/b/c/d/e/f/g/h/i.png', // 9 segments > 8
        `attachments/${'a'.repeat(1020)}.png`,
      ];
      for (const candidate of unsafe) {
        expect(normalizeSafeRelativeImagePath(candidate), `should reject: ${JSON.stringify(candidate)}`).toBeNull();
        expect(isSafeRelativeImagePath(candidate), `isSafeRelativeImagePath(${JSON.stringify(candidate)})`).toBe(false);
      }
    });

    it('encodes only spaces and Markdown-sensitive delimiters while keeping Cyrillic readable and idempotent', () => {
      expect(encodeMarkdownImagePath('attachments/фото.jpg')).toBe('attachments/фото.jpg');
      expect(encodeMarkdownImagePath('attachments/Схема сети (1).png')).toBe('attachments/Схема%20сети%20%281%29.png');
      expect(encodeMarkdownImagePath('attachments/Схема%20сети%20%281%29.png')).toBe('attachments/Схема%20сети%20%281%29.png');
    });

    it('formats generic clipboard screenshot names as image-YYYYMMDD-HHmmss.<ext> and preserves real names', () => {
      const fixed = new Date(2026, 11, 30, 1, 2, 3);
      expect(formatClipboardImageFileName({ name: 'image.png', type: 'image/png' }, fixed)).toBe('image-20261230-010203.png');
      expect(formatClipboardImageFileName({ name: 'blob', type: 'image/jpeg' }, fixed)).toBe('image-20261230-010203.jpg');
      expect(formatClipboardImageFileName({ name: '', type: 'image/webp' }, fixed)).toBe('image-20261230-010203.webp');
      expect(formatClipboardImageFileName({ name: 'Схема сети.png', type: 'image/png' }, fixed)).toBe('Схема сети.png');
      expect(formatClipboardImageFileName({ name: 'image-20260101-101010.png', type: 'image/png' }, fixed)).toBe('image-20260101-101010.png');
    });

    it('parses Obsidian image embeds and ignores non-image or unsafe embeds', () => {
      expect(parseObsidianImageEmbed('![[photo.jpg]]')).toEqual({
        raw: '![[photo.jpg]]',
        normalizedPath: 'photo.jpg',
        src: 'photo.jpg',
        alt: '',
        width: null,
        height: null,
      });
      expect(parseObsidianImageEmbed('![[attachments/моё фото.png|640]]')).toEqual({
        raw: '![[attachments/моё фото.png|640]]',
        normalizedPath: 'attachments/моё фото.png',
        src: 'attachments/моё%20фото.png',
        alt: '',
        width: 640,
        height: null,
      });
      expect(parseObsidianImageEmbed('![[photo.png|300x200]]')).toMatchObject({ alt: '', width: 300, height: 200 });
      expect(parseObsidianImageEmbed('![[photo.png|Моя подпись]]')).toMatchObject({ alt: 'Моя подпись', width: null, height: null });
      expect(parseObsidianImageEmbed('![[photo.png|Схема|480]]')).toMatchObject({ alt: 'Схема', width: 480, height: null });

      expect(parseObsidianImageEmbed('![[Другая заметка]]')).toBeNull();
      expect(parseObsidianImageEmbed('![[Заметка#Заголовок]]')).toBeNull();
      expect(parseObsidianImageEmbed('![[doc.pdf]]')).toBeNull();
      expect(parseObsidianImageEmbed('![[../secret.png]]')).toBeNull();
      expect(parseObsidianImageEmbed('![[xss.svg]]')).toBeNull();
      expect(parseObsidianImageEmbed('![[https://evil.tld/a.png]]')).toBeNull();
      expect(isValidRawEmbed('![[photo.png|640]]')).toBe(true);
      expect(isValidRawEmbed('![[../secret.png]]')).toBe(false);
    });

    it('resolves document images across relative attachments, legacy S3, snapshotId, and external URLs', () => {
      const rel = resolveDocumentImageUrl('attachments/фото.jpg', 'doc-1', 'tok-1', { apiBase: 'http://localhost:3001/api' });
      expect(rel).toBe('http://localhost:3001/api/text-documents/doc-1/attachment?path=attachments%2F%D1%84%D0%BE%D1%82%D0%BE.jpg&t=tok-1');
      expect(isDocumentAttachmentUrl(rel)).toBe(true);

      // Percent-encoded input must not double-encode
      const encodedRel = resolveDocumentImageUrl('attachments/%D1%84%D0%BE%D1%82%D0%BE.jpg', 'doc-1', 'tok-1', {
        apiBase: 'http://localhost:3001/api',
        snapshotId: 'snap-42',
      });
      expect(encodedRel).toBe('http://localhost:3001/api/text-documents/doc-1/attachment?path=attachments%2F%D1%84%D0%BE%D1%82%D0%BE.jpg&t=tok-1&snapshotId=snap-42');

      // Re-tokenizes an already-tokenized attachment URL
      expect(resolveDocumentImageUrl(rel, 'doc-1', 'tok-2', { apiBase: 'http://localhost:3001/api' }))
        .toBe('http://localhost:3001/api/text-documents/doc-1/attachment?path=attachments%2F%D1%84%D0%BE%D1%82%D0%BE.jpg&t=tok-2');

      // Missing token or docId returns empty string for relative paths so SPA does not 404
      expect(resolveDocumentImageUrl('attachments/photo.jpg', 'doc-1', '')).toBe('');
      expect(resolveDocumentImageUrl('attachments/photo.jpg', '', 'tok-1')).toBe('');

      // Legacy S3 URL still routes to /images/<uuid>.<ext>
      expect(resolveDocumentImageUrl(`/api/canvas/files/images/${uuid}.png`, 'doc-1', 'tok-1', { apiBase: 'http://localhost:3001/api' }))
        .toBe(`http://localhost:3001/api/text-documents/doc-1/images/${uuid}.png?t=tok-1`);

      // External URL unchanged
      expect(resolveDocumentImageUrl('https://cdn.example/a.png', 'doc-1', 'tok-1')).toBe('https://cdn.example/a.png');
    });
  });
});
