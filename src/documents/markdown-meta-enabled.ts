export function markdownMetaEnabled(): boolean {
  return import.meta.env.VITE_QSPACE_MARKDOWN_META_ENABLED === '1';
}
