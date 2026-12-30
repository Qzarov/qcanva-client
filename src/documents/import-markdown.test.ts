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

  const snapshot = [
    '---', '# qspace_meta_revision: 2', 'qspace_id: 12fee222-aaaa-4ccc-8ddd-0123456789ab',
    'tags:', '  - Travel', 'description: Winter', 'author: Marina', 'trip:', '  paid: false', '---', '', 'Tea',
  ].join('\n');

  it.each<[string | undefined, string]>([
    [undefined, snapshot],
    ['0', '\uFEFF' + snapshot.replace(/\n/g, '\r\n')],
    ['1', snapshot.replace('qspace_id:', '123: first\nqspace_id:')],
    ['0', snapshot + '\n\n' + footer],
    ['0', snapshot.split('tags:')[0]!.replace('revision: 2', 'revision: 0') + '---\n'],
  ])('sends the full REST snapshot for server-side YAML import with flag %s', async (flag, source) => {
    vi.stubEnv('VITE_QSPACE_MARKDOWN_META_ENABLED', flag);
    await importMarkdownContent('new-id', source);
    expect(textDocuments.putMarkdown).toHaveBeenCalledWith('new-id', { markdown: source });
    expect(textDocuments.replaceContent).not.toHaveBeenCalled();
  });

  it.each([
    '---\nauthor: Marina\n---\n\nTea',
    snapshot.replace('# qspace_meta_revision: 2\n', ''),
    snapshot.replace('qspace_id:', 'external_id:'),
    snapshot.replace('12fee222', 'not-an-id'),
    snapshot.replace('\n---\n\nTea', ''),
    '~~~md\n' + snapshot + '\n~~~',
    '---\n# qspace_meta_revision: 2\n---\n\n' + snapshot,
  ])('keeps external Markdown and examples on the HTML path (%#)', async source => {
    await importMarkdownContent('new-id', source);
    expect(textDocuments.putMarkdown).not.toHaveBeenCalled();
    expect(textDocuments.replaceContent).toHaveBeenCalledWith('new-id', { html: renderMarkdownForEditor(source) });
  });

  it.each(['\n', '\r\n'])('hides only the snapshot comment in file and shared previews (%j)', async eol => {
    const original = ('\uFEFF' + snapshot + '\n\n# qspace_meta_revision: 77\n').replace(/\n/g, eol);
    const expected = original.replace('# qspace_meta_revision: 2' + eol, '');
    expect(renderMarkdownDocument(original)).toEqual(renderMarkdownDocument(expected));
    expect(renderMarkdownForEditor(original)).toEqual(renderMarkdownForEditor(expected));
    const rendered = renderMarkdownDocument(original);
    expect(rendered.html).toContain('Marina');
    expect(rendered.html).toContain('qspace_meta_revision: 77');
    expect(rendered.html).not.toContain('qspace_meta_revision: 2');
    await importMarkdownContent('new-id', original);
    expect(textDocuments.putMarkdown).toHaveBeenCalledWith('new-id', { markdown: original });
  });

  it.each([
    '~~~md\n' + snapshot + '\n~~~',
    snapshot.replace('qspace_id:', 'external_id:'),
    snapshot.replace('\n---\n\nTea', ''),
  ])('does not hide a user comment outside a REST snapshot (%#)', source => {
    expect(renderMarkdownDocument(source).html).toContain('qspace_meta_revision: 2');
    expect(renderMarkdownForEditor(source)).toContain('qspace_meta_revision: 2');
  });

  it.each(['\n', '\r\n'])('matches the hub YAML byte limit with Cyrillic text (%j)', async eol => {
    const prefix = 'qspace_id: 12fee222-aaaa-4ccc-8ddd-0123456789ab' + eol + 'note: ';
    const remaining = 65536 - prefix.length;
    const yaml = prefix + 'я'.repeat(Math.floor(remaining / 2)) + 'x'.repeat(remaining % 2);
    expect(new TextEncoder().encode(yaml)).toHaveLength(65536);
    const source = (extra: string) => ['---', '# qspace_meta_revision: 2', yaml + extra, '---', 'Tea'].join(eol);
    await importMarkdownContent('new-id', source(''));
    expect(textDocuments.putMarkdown).toHaveBeenCalledWith('new-id', { markdown: source('') });
    expect(renderMarkdownDocument(source('')).html).not.toContain('qspace_meta_revision: 2');
    await importMarkdownContent('new-id', source('x'));
    expect(textDocuments.putMarkdown).toHaveBeenCalledTimes(1);
    expect(textDocuments.replaceContent).toHaveBeenCalledTimes(1);
    expect(renderMarkdownDocument(source('x')).html).toContain('qspace_meta_revision: 2');
  });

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

  it.each([footer, snapshot])('propagates server errors without retrying as HTML (%#)', async source => {
    vi.mocked(textDocuments.putMarkdown).mockRejectedValueOnce(new Error('invalid'));
    await expect(importMarkdownContent('new-id', source)).rejects.toThrow('invalid');
    expect(textDocuments.replaceContent).not.toHaveBeenCalled();
  });
});
