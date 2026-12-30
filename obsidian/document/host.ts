// Obsidian provides these classes at runtime. The iframe assets only exist
// when building the desktop plugin. Keep both out of the Markdown codec.
export { MarkdownView, Modal, Notice } from 'obsidian';
export { css, js } from 'virtual:qspace-document';
