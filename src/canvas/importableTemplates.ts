import type { InteractiveTemplate } from '../api/client';

/** Only boards and D&D characters have a canvas node; anything else (e.g. a wishlist) must not be offered. */
export const isCanvasImportableTemplate = (template: Pick<InteractiveTemplate, 'templateType'>): boolean =>
  template.templateType === 'trello-board' || template.templateType === 'dnd-character';
