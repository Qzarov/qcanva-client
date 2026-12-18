import { textDocuments } from '../api/client';
import { markdownFooterOffset, renderMarkdownForEditor } from './markdown-viewer';

/** Only for a newly created document. The hub validates and restores the opaque metadata. */
export function importMarkdownContent(id: string, markdown: string) {
  return markdownFooterOffset(markdown) >= 0
    ? textDocuments.putMarkdown(id, { markdown })
    : textDocuments.replaceContent(id, { html: renderMarkdownForEditor(markdown) });
}
