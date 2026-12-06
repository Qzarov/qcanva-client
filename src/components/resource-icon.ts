/** Which icon a resource gets (ResourceIcon.vue), from its kind and, for a template, its template type. */
export type ResourceIconKey = 'canvas' | 'text-document' | 'html-document' | 'board' | 'sheet' | 'wishlist' | 'template' | 'file';

export function resourceIconKey(kind: string | null | undefined, templateType?: string | null): ResourceIconKey {
  switch (kind) {
    case 'canvas':
    case 'text-document':
    case 'html-document':
    case 'board':
    case 'sheet':
    case 'wishlist':
    case 'file':
      return kind;
    case 'interactive-template':
      if (templateType === 'trello-board') return 'board';
      if (templateType === 'dnd-character') return 'sheet';
      if (templateType === 'wishlist') return 'wishlist';
      return 'template';
    default:
      return 'file';
  }
}
