import { describe, expect, it } from 'vitest';
import type { SpaceMembershipsResponse } from '../api/spaces';
import {
  buildFolderExplorerTableRows,
  resolveAlbumsForItem,
} from './useExplorerWorkspaceHelpers';

const memberships: SpaceMembershipsResponse = {
  albums: [
    {
      id: 'alb-trip',
      name: 'Поездка 2026',
      sourceFolderIds: ['f-trip'],
      coveredFolderIds: ['f-trip', 'f-trip-day1'],
      itemFileIds: ['file-direct'],
      itemResourceKeys: ['canvas:cv-1', 'board:tpl-board', 'sheet:tpl-sheet', 'wishlist:tpl-wl', 'text-document:doc-1'],
      yandexSourcePaths: ['/Photos'],
      yandexItemPaths: ['/Docs/itinerary.pdf'],
    },
    {
      id: 'alb-all-yd',
      name: 'Весь Яндекс',
      sourceFolderIds: [],
      coveredFolderIds: [],
      itemFileIds: [],
      itemResourceKeys: [],
      yandexSourcePaths: ['/'],
      yandexItemPaths: [],
    },
  ],
};

describe('useExplorerWorkspaceHelpers (#16 album memberships)', () => {
  it('resolves direct and inherited albums for folders, files, resources, and Yandex items', () => {
    // Direct source folder vs descendant covered folder
    expect(resolveAlbumsForItem({ kind: 'folder', id: 'f-trip' }, memberships)).toEqual([
      { id: 'alb-trip', name: 'Поездка 2026', inherited: false },
    ]);
    expect(resolveAlbumsForItem({ kind: 'folder', id: 'f-trip-day1' }, memberships)).toEqual([
      { id: 'alb-trip', name: 'Поездка 2026', inherited: true },
    ]);

    // Drive file: direct itemFileIds and inherited via coveredFolderIds
    expect(resolveAlbumsForItem({ kind: 'file', id: 'file-direct', folderId: 'other' }, memberships)).toEqual([
      { id: 'alb-trip', name: 'Поездка 2026', inherited: false },
    ]);
    expect(resolveAlbumsForItem({ kind: 'file', id: 'file-nested', folderId: 'f-trip-day1' }, memberships)).toEqual([
      { id: 'alb-trip', name: 'Поездка 2026', inherited: true },
    ]);

    // Q Space resources: canvas, text-document, interactive-template (board & sheet), and inherited via folder
    expect(resolveAlbumsForItem({ kind: 'canvas', id: 'cv-1', folderId: null }, memberships)).toEqual([
      { id: 'alb-trip', name: 'Поездка 2026', inherited: false },
    ]);
    expect(resolveAlbumsForItem({ kind: 'interactive-template', id: 'tpl-board', folderId: null }, memberships)).toEqual([
      { id: 'alb-trip', name: 'Поездка 2026', inherited: false },
    ]);
    expect(resolveAlbumsForItem({ kind: 'interactive-template', id: 'tpl-sheet', folderId: null }, memberships)).toEqual([
      { id: 'alb-trip', name: 'Поездка 2026', inherited: false },
    ]);
    expect(resolveAlbumsForItem({ kind: 'interactive-template', id: 'tpl-wl', folderId: null }, memberships)).toEqual([
      { id: 'alb-trip', name: 'Поездка 2026', inherited: false },
    ]);
    expect(resolveAlbumsForItem({ kind: 'wishlist', id: 'tpl-wl', folderId: null }, memberships)).toEqual([
      { id: 'alb-trip', name: 'Поездка 2026', inherited: false },
    ]);
    expect(resolveAlbumsForItem({ kind: 'html-document', id: 'html-in-folder', folderId: 'f-trip' }, memberships)).toEqual([
      { id: 'alb-trip', name: 'Поездка 2026', inherited: true },
    ]);

    // Yandex items: direct yandexItemPaths + source prefix + root '/' + no false prefix collision (/Photos2)
    expect(resolveAlbumsForItem({ kind: 'yandex-file', path: '/Docs/itinerary.pdf' }, memberships)).toEqual([
      { id: 'alb-trip', name: 'Поездка 2026', inherited: false },
      { id: 'alb-all-yd', name: 'Весь Яндекс', inherited: true },
    ]);
    expect(resolveAlbumsForItem({ kind: 'yandex-file', path: '/Photos/2026/img.jpg' }, memberships)).toEqual([
      { id: 'alb-trip', name: 'Поездка 2026', inherited: true },
      { id: 'alb-all-yd', name: 'Весь Яндекс', inherited: true },
    ]);
    expect(resolveAlbumsForItem({ kind: 'yandex-folder', path: '/Photos2' }, memberships)).toEqual([
      { id: 'alb-all-yd', name: 'Весь Яндекс', inherited: true },
    ]);
  });

  it('populates albumNames in buildFolderExplorerTableRows when albumMemberships is provided', () => {
    const t = (key: string) => key;
    const rows = buildFolderExplorerTableRows(
      [{ id: 'f-trip-day1', name: 'День 1', updatedAt: '2026-12-01T10:00:00Z' }],
      [
        { type: 'canvas', id: 'cv-1', title: 'План', folderId: 'unrelated' },
        { type: 'interactive-template', id: 'tpl-wl', title: 'День рождения', templateType: 'wishlist', folderId: 'unrelated' },
      ],
      [
        {
          id: 'file-direct',
          name: 'ticket.pdf',
          sizeBytes: 1024,
          mime: 'application/pdf',
          folderId: 'unrelated',
        } as any,
        {
          id: 'file-none',
          name: 'random.txt',
          sizeBytes: 12,
          mime: 'text/plain',
          folderId: 'unrelated',
        } as any,
      ],
      {
        sourceLabel: 'Q Space',
        t,
        selectionKey: (item) => `${item.type}:${item.id}`,
        albumMemberships: memberships,
      },
    );

    expect(rows.find((r) => r.key === 'folder:f-trip-day1')?.albumNames).toEqual([
      { id: 'alb-trip', name: 'Поездка 2026', inherited: true },
    ]);
    expect(rows.find((r) => r.key === 'canvas:cv-1')?.albumNames).toEqual([
      { id: 'alb-trip', name: 'Поездка 2026', inherited: false },
    ]);
    const wlRow = rows.find((r) => r.key === 'interactive-template:tpl-wl');
    expect(wlRow?.templateType).toBe('wishlist');
    expect(wlRow?.typeLabel).toBe('driveWishlist');
    expect(wlRow?.albumNames).toEqual([
      { id: 'alb-trip', name: 'Поездка 2026', inherited: false },
    ]);
    expect(rows.find((r) => r.key === 'drive-file:file-direct')?.typeLabel).toBe('PDF');
    expect(rows.find((r) => r.key === 'drive-file:file-none')?.typeLabel).toBe('TXT');
    expect(rows.find((r) => r.key === 'drive-file:file-direct')?.albumNames).toEqual([
      { id: 'alb-trip', name: 'Поездка 2026', inherited: false },
    ]);
    expect(rows.find((r) => r.key === 'drive-file:file-none')?.albumNames).toEqual([]);
  });
});
