import { textDocuments } from '../api/client';
import { markdownFooterOffset, renderMarkdownForEditor } from './markdown-viewer';
import { snapshotRevisionLine } from './markdown-snapshot';

/** Only for a newly created document. The hub validates and restores the opaque metadata. */
export function importMarkdownContent(id: string, markdown: string) {
  return snapshotRevisionLine(markdown) !== null || markdownFooterOffset(markdown) >= 0
    ? textDocuments.putMarkdown(id, { markdown })
    : textDocuments.replaceContent(id, { html: renderMarkdownForEditor(markdown) });
}
