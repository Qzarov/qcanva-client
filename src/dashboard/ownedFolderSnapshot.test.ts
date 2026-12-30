import { describe, expect, it } from 'vitest';
import { ownedFolderSnapshot } from './resource-normalizers';
import type { ResourceFolderSummary } from '../api/client';

describe('offline dashboard snapshot', () => {
  it('removes foreign and unattributed children from both representations of an owned folder', () => {
    const mine = { id: 'mine', ownerId: 'me' };
    const foreign = { id: 'foreign', ownerId: 'other', title: 'Hidden' };
    const folder: ResourceFolderSummary = {
      id: 'f', role: 'owner', ownerId: 'me', name: 'Folder', canvasCount: 2, htmlDocumentCount: 1,
      canvases: [foreign], textDocuments: [foreign], interactiveTemplates: [foreign],
      items: { canvases: [mine, foreign], htmlDocuments: [foreign], textDocuments: [{ id: 'unknown' }] },
    };
    const result = ownedFolderSnapshot([folder, { ...folder, id: 'not-mine', role: 'read' }], 'me');
    expect(result).toHaveLength(1);
    expect(result[0]!.items?.canvases).toEqual([mine]);
    expect(result[0]!.canvasCount).toBe(1);
    expect(result[0]!.htmlDocumentCount).toBe(0);
    expect(JSON.stringify(result)).not.toMatch(/foreign|Hidden|unknown/);
    expect(ownedFolderSnapshot([folder])).toEqual([]);
    expect(folder.items?.canvases).toHaveLength(2);
  });
});
