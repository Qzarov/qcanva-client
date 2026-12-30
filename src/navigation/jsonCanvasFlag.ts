/** Applies only to the web preview of Drive files, never to import or the local Obsidian plugin. */
export function isJsonCanvasPreviewEnabled(): boolean {
  return import.meta.env.VITE_JSON_CANVAS_PREVIEW_ENABLED === '1';
}
