import { describe, expect, it } from 'vitest';
import { isCanvasImportableTemplate } from './importableTemplates';

describe('isCanvasImportableTemplate', () => {
  it('accepts boards and characters only', () => {
    expect(isCanvasImportableTemplate({ templateType: 'trello-board' })).toBe(true);
    expect(isCanvasImportableTemplate({ templateType: 'dnd-character' })).toBe(true);
    expect(isCanvasImportableTemplate({ templateType: 'wishlist' })).toBe(false);
  });
});
