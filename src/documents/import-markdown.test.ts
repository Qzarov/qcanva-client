// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { textDocuments } from '../api/client';
import { importMarkdownContent } from './import-markdown';
import { markdownFooterOffset, renderMarkdownDocument, renderMarkdownForEditor } from './markdown-viewer';

vi.mock('../api/client', () => ({ textDocuments: { putMarkdown: vi.fn(), replaceContent: vi.fn() } }));

const footer = '<!-- QSPACE-META\n{"version":1,"blocks":[{"type":"heading","key":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","blockId":"block-1","headingId":"head-1","collapsed":true}]}\n-->';
describe('QSpace Markdown imports', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.stubEnv('VITE_QSPACE_MARKDOWN_META_ENABLED', '1'); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it('uses legacy HTML import by default even with metadata', async () => {
    vi.stubEnv('VITE_QSPACE_MARKDOWN_META_ENABLED', undefined);
    await importMarkdownContent('new-id', '# Title\n\n' + footer);
    expect(textDocuments.putMarkdown).not.toHaveBeenCalled();
    expect(textDocuments.replaceContent).toHaveBeenCalledWith('new-id', { html: expect.stringContaining('Title') });
  });

  it.each(['\n', '\r\n'])('submits the original %j source while hiding the footer in both previews', async eol => {
    const source = ('# Visible\n\n' + footer + '\n').replace(/\n/g, eol);
    await importMarkdownContent('new-id', source);
    expect(textDocuments.putMarkdown).toHaveBeenCalledWith('new-id', { markdown: source });
    expect(textDocuments.replaceContent).not.toHaveBeenCalled();
    for (const html of [renderMarkdownDocument(source).html, renderMarkdownForEditor(source)]) {
      expect(html).toContain('Visible');
      expect(html).not.toContain('block-1');
    }
  });

  it('preserves both closed and unclosed fenced examples', () => {
    for (const code of ['~~~md\n\n' + footer, '~~~md\n\n' + footer + '\n~~~']) {
      expect(markdownFooterOffset(code)).toBe(-1);
      expect(renderMarkdownForEditor(code)).toContain('QSPACE-META');
    }
  });

  it.each(['# Plain', 'body\n' + footer, footer + '\n\nmore'])('keeps the HTML path for %s', async source => {
    await importMarkdownContent('new-id', source);
    expect(textDocuments.replaceContent).toHaveBeenCalledWith('new-id', { html: renderMarkdownForEditor(source) });
    expect(textDocuments.putMarkdown).not.toHaveBeenCalled();
  });

  it.each([
    footer.replace('"version":1', '"version":2'),
    footer.replace('block-1', 'bad id'),
    footer.replace('"collapsed":true', '"collapsed":1'),
    footer.replace('heading', 'paragraph'),
    '<!-- QSPACE-META\ninvalid\n-->',
    '<!-- QSPACE-META\n--> real text\n-->',
  ])('rejects malformed and unknown metadata: %s', source => {
    expect(markdownFooterOffset(source)).toBe(-1);
  });

  it('preserves visible text after an early comment terminator', () => {
    expect(renderMarkdownForEditor('<!-- QSPACE-META\n--> real text\n-->')).toContain('real text');
  });

  it('propagates server errors without retrying as HTML', async () => {
    vi.mocked(textDocuments.putMarkdown).mockRejectedValueOnce(new Error('invalid'));
    await expect(importMarkdownContent('new-id', footer)).rejects.toThrow('invalid');
    expect(textDocuments.replaceContent).not.toHaveBeenCalled();
  });
});
