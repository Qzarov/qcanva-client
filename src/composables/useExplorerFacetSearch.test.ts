import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import type { DriveItem, DriveItemsResponse, DriveSearchResponse } from '../api/drive';
import {
  useExplorerFacetSearch,
  type ExplorerFolderNode,
  type ExplorerResourceItem,
} from './useExplorerFacetSearch';

function makeDriveItem(partial: Partial<DriveItem> & Pick<DriveItem, 'id' | 'name' | 'kind'>): DriveItem {
  return {
    folderId: null,
    sizeBytes: 1024,
    mime: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...partial,
  } as DriveItem;
}

describe('useExplorerFacetSearch', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const folders: ExplorerFolderNode[] = [
    { id: 'trips', name: 'Поездки', parentId: null },
    { id: 'trips-altai', name: 'Алтай', parentId: 'trips' },
    { id: 'trips-docs', name: 'Документы', parentId: 'trips' },
    { id: 'work', name: 'Работа', parentId: null },
    { id: 'dnd', name: 'D&D', parentId: null },
  ];

  const resources: ExplorerResourceItem[] = [
    {
      id: 'res-trip-doc',
      type: 'text-document',
      title: 'План поездки',
      folderId: 'trips',
      tags: [{ name: '#Отпуск' }],
    },
    {
      id: 'res-altai-canvas',
      type: 'canvas',
      title: 'Карта маршрута',
      folderId: 'trips-altai',
      tags: [{ name: 'алтай' }],
    },
    {
      id: 'res-work-board',
      type: 'interactive-template',
      title: 'Квартальный план',
      folderId: 'work',
      tags: [{ name: 'квартал' }],
    },
    {
      id: 'res-dnd-doc',
      type: 'text-document',
      title: 'Кампания',
      folderId: 'dnd',
      tags: [{ name: 'персонажи' }],
    },
  ];

  it('scopes candidate facets recursively to active folder subtree and excludes unrelated top-level folders', () => {
    const searchQuery = ref('');
    const scopeMode = ref<'current' | 'global'>('current');
    const activeFolderId = ref<string | null>('trips');
    const selectedTypes = ref<string[]>([]);
    const selectedTags = ref<string[]>([]);
    const driveFilesByFolder = ref<Record<string, DriveItem[]>>({
      'trips-docs': [
        makeDriveItem({ id: 'file-pdf', name: 'Билеты.pdf', kind: 'file', folderId: 'trips-docs', mime: 'application/pdf' }),
      ],
      work: [
        makeDriveItem({ id: 'file-work', name: 'Отчёт.mp4', kind: 'video', folderId: 'work', mime: 'video/mp4' }),
      ],
    });

    const engine = useExplorerFacetSearch({
      searchQuery,
      scopeMode,
      activeFolderId,
      selectedTypes,
      selectedTags,
      folders: ref(folders),
      resources: ref(resources),
      driveFilesByFolder,
      searchDrive: vi.fn(),
      loadFolderItems: vi.fn(),
    });

    // Current scope includes trips + trips-altai + trips-docs:
    // subfolders: trips-altai, trips-docs (2 folders)
    // resources: res-trip-doc (doc), res-altai-canvas (canvas)
    // drive files: file-pdf (pdf)
    expect(engine.facetTypeOptions.value.map((o) => `${o.id}:${o.count}`)).toEqual([
      'folder:2',
      'doc:1',
      'pdf:1',
      'canvas:1',
    ]);
    // Tags come only from trips subtree ('отпуск', 'алтай'), NOT 'квартал' or 'персонажи'
    expect(engine.facetTagOptions.value.map((t) => t.name.toLocaleLowerCase())).toEqual(['алтай', 'отпуск']);
    expect(engine.currentScopeCount.value).toBe(5);
    expect(engine.totalResultsCount.value).toBe(5);
    // Global includes everything: 5 folders + 4 resources + 2 drive files = 11
    expect(engine.globalScopeCount.value).toBe(11);

    // Switching to global exposes 'work' video and 'квартал'/'персонажи' tags
    scopeMode.value = 'global';
    expect(engine.facetTypeOptions.value.some((o) => o.id === 'video' && o.count === 1)).toBe(true);
    expect(engine.facetTagOptions.value.map((t) => t.name.toLocaleLowerCase())).toContain('квартал');
    expect(engine.totalResultsCount.value).toBe(11);
  });

  it('debounces driveApi.search by 250ms with folderId for current scope and undefined for global scope, resolving folderPath', async () => {
    const searchDrive = vi.fn(async (params): Promise<DriveSearchResponse> => {
      if (params.folderId === 'trips') {
        return {
          items: [
            makeDriveItem({ id: 'f-trip-1', name: 'Билеты Алтай.pdf', kind: 'file', folderId: 'trips-docs', mime: 'application/pdf' }),
          ],
          nextCursor: null,
        } as DriveSearchResponse;
      }
      return {
        items: [
          makeDriveItem({ id: 'f-trip-1', name: 'Билеты Алтай.pdf', kind: 'file', folderId: 'trips-docs', mime: 'application/pdf' }),
          makeDriveItem({ id: 'f-work-1', name: 'Билеты командировка.pdf', kind: 'file', folderId: 'work', mime: 'application/pdf' }),
        ],
        nextCursor: null,
      } as DriveSearchResponse;
    });

    const searchQuery = ref('');
    const scopeMode = ref<'current' | 'global'>('current');
    const activeFolderId = ref<string | null>('trips');

    const engine = useExplorerFacetSearch({
      searchQuery,
      scopeMode,
      activeFolderId,
      selectedTypes: ref([]),
      selectedTags: ref([]),
      folders: ref(folders),
      resources: ref(resources),
      searchDrive,
      loadFolderItems: vi.fn(),
    });

    searchQuery.value = 'Билеты';
    await vi.advanceTimersByTimeAsync(249);
    expect(searchDrive).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(searchDrive).toHaveBeenCalledTimes(1);
    expect(searchDrive).toHaveBeenLastCalledWith({
      q: 'Билеты',
      slice: 'all',
      folderId: 'trips',
      limit: 100,
    });
    expect(engine.remoteDriveItems.value).toHaveLength(1);
    expect(engine.remoteDriveItems.value[0]?.folderPath).toBe('Поездки / Документы');

    scopeMode.value = 'global';
    await vi.advanceTimersByTimeAsync(250);
    expect(searchDrive).toHaveBeenCalledTimes(2);
    expect(searchDrive).toHaveBeenLastCalledWith({
      q: 'Билеты',
      slice: 'all',
      folderId: undefined,
      limit: 100,
    });
    expect(engine.remoteDriveItems.value).toHaveLength(2);
    expect(engine.remoteDriveItems.value[1]?.folderPath).toBe('Работа');
  });

  it('discards stale async driveApi.search responses when a newer query resolves or search is cleared', async () => {
    let resolveFirst!: (value: DriveSearchResponse) => void;
    let resolveSecond!: (value: DriveSearchResponse) => void;

    const searchDrive = vi.fn((params) => {
      if (params.q === 'от') {
        return new Promise<DriveSearchResponse>((resolve) => {
          resolveFirst = resolve;
        });
      }
      return new Promise<DriveSearchResponse>((resolve) => {
        resolveSecond = resolve;
      });
    });

    const searchQuery = ref('');
    const scopeMode = ref<'current' | 'global'>('global');

    const engine = useExplorerFacetSearch({
      searchQuery,
      scopeMode,
      activeFolderId: ref(null),
      selectedTypes: ref([]),
      selectedTags: ref([]),
      folders: ref(folders),
      resources: ref([]),
      searchDrive,
      loadFolderItems: vi.fn(),
    });

    // Request #1: 'от'
    searchQuery.value = 'от';
    await vi.advanceTimersByTimeAsync(250);
    expect(searchDrive).toHaveBeenCalledTimes(1);

    // Request #2: 'отчёт'
    searchQuery.value = 'отчёт';
    await vi.advanceTimersByTimeAsync(250);
    expect(searchDrive).toHaveBeenCalledTimes(2);

    // Request #2 resolves first
    resolveSecond({
      items: [makeDriveItem({ id: 'new-1', name: 'Отчёт 2026.pdf', kind: 'file', folderId: 'work' })],
      nextCursor: null,
    } as DriveSearchResponse);
    await Promise.resolve();
    expect(engine.remoteDriveItems.value.map((i) => i.id)).toEqual(['new-1']);

    // Stale request #1 resolves later — must be discarded
    resolveFirst({
      items: [makeDriveItem({ id: 'stale-1', name: 'Открытка.jpg', kind: 'photo', folderId: 'trips' })],
      nextCursor: null,
    } as DriveSearchResponse);
    await Promise.resolve();
    expect(engine.remoteDriveItems.value.map((i) => i.id)).toEqual(['new-1']);

    // Start another slow request, then clear query before it resolves
    let resolveThird!: (value: DriveSearchResponse) => void;
    searchDrive.mockImplementationOnce(
      () =>
        new Promise<DriveSearchResponse>((resolve) => {
          resolveThird = resolve;
        }),
    );

    searchQuery.value = 'договор';
    await vi.advanceTimersByTimeAsync(250);
    searchQuery.value = '';
    await Promise.resolve();
    expect(engine.remoteDriveItems.value).toEqual([]);
    expect(engine.remoteLoading.value).toBe(false);

    resolveThird({
      items: [makeDriveItem({ id: 'stale-after-clear', name: 'Договор.pdf', kind: 'file', folderId: 'work' })],
      nextCursor: null,
    } as DriveSearchResponse);
    await Promise.resolve();
    expect(engine.remoteDriveItems.value).toEqual([]);
  });

  it('prefetchSubtreeFiles lazily loads at most 8 uncached non-empty descendant folders', async () => {
    const manyFolders: ExplorerFolderNode[] = [
      { id: 'root', name: 'Корень', parentId: null },
      ...Array.from({ length: 12 }, (_, idx) => ({
        id: `sub-${idx + 1}`,
        name: `Подпапка ${idx + 1}`,
        parentId: 'root',
      })),
    ];

    const folderCounts = ref<Record<string, number>>({
      'sub-1': 0, // empty -> skip
      'sub-2': 3, // already cached -> skip
      'sub-3': 2,
      'sub-4': 1,
      'sub-5': 5,
      'sub-6': 2,
      'sub-7': 1,
      'sub-8': 4,
      'sub-9': 2,
      'sub-10': 3,
      'sub-11': 7, // 9th eligible -> beyond limit of 8
      'sub-12': 1, // 10th eligible -> beyond limit of 8
    });

    const loadFolderItems = vi.fn(async (folderId: string): Promise<DriveItemsResponse> => ({
      items: [
        makeDriveItem({ id: `file-${folderId}`, name: `doc-${folderId}.pdf`, kind: 'file', folderId, mime: 'application/pdf' }),
      ],
      nextCursor: null,
    } as DriveItemsResponse));

    const engine = useExplorerFacetSearch({
      searchQuery: ref(''),
      scopeMode: ref<'current' | 'global'>('current'),
      activeFolderId: ref<string | null>('root'),
      selectedTypes: ref([]),
      selectedTags: ref([]),
      folders: ref(manyFolders),
      resources: ref([]),
      driveFilesByFolder: ref({
        'sub-2': [makeDriveItem({ id: 'cached-2', name: 'cached.jpg', kind: 'photo', folderId: 'sub-2' })],
      }),
      folderCounts,
      searchDrive: vi.fn(),
      loadFolderItems,
    });

    const fetched = await engine.prefetchSubtreeFiles();
    expect(fetched).toEqual(['sub-3', 'sub-4', 'sub-5', 'sub-6', 'sub-7', 'sub-8', 'sub-9', 'sub-10']);
    expect(loadFolderItems).toHaveBeenCalledTimes(8);
    expect(engine.facetTypeOptions.value).toContainEqual({ id: 'pdf', count: 8, selected: false });
    expect(engine.facetTypeOptions.value).toContainEqual({ id: 'photo', count: 1, selected: false });

    // Second call skips already-prefetched folders and loads only the remaining 2
    const fetchedSecond = await engine.prefetchSubtreeFiles();
    expect(fetchedSecond).toEqual(['sub-11', 'sub-12']);
    expect(loadFolderItems).toHaveBeenCalledTimes(10);
  });

  it('matchesActiveTypes classifies items consistently with selectedTypes', () => {
    const selectedTypes = ref<string[]>(['pdf', 'doc']);
    const engine = useExplorerFacetSearch({
      searchQuery: ref(''),
      scopeMode: ref<'current' | 'global'>('global'),
      activeFolderId: ref(null),
      selectedTypes,
      selectedTags: ref([]),
      folders: ref(folders),
      resources: ref([]),
      searchDrive: vi.fn(),
      loadFolderItems: vi.fn(),
    });

    expect(engine.matchesActiveTypes({ kind: 'file', name: 'contract.pdf', mime: 'application/pdf' })).toBe(true);
    expect(engine.matchesActiveTypes({ type: 'text-document', title: 'Заметка' })).toBe(true);
    expect(engine.matchesActiveTypes({ kind: 'file', name: 'clip.mp4', mime: 'video/mp4' })).toBe(false);

    selectedTypes.value = [];
    expect(engine.matchesActiveTypes({ kind: 'file', name: 'clip.mp4', mime: 'video/mp4' })).toBe(true);
  });

  it('drops pre-revocation search and subtree responses, then rechecks the same query', async () => {
    const old = makeDriveItem({ id: 'old', name: 'Photo', kind: 'file', folderId: 'trips-docs' });
    const remaining = makeDriveItem({ id: 'other-path', name: 'Photo.jpg', kind: 'file', folderId: 'trips' });
    let finish!: (value: unknown) => void;
    const pending = new Promise(resolve => { finish = resolve; });
    const searchDrive = vi.fn().mockReturnValueOnce(pending).mockResolvedValue({ items: [remaining], nextCursor: null });
    const engine = useExplorerFacetSearch({
      searchQuery: ref('Photo'), scopeMode: ref('current'), activeFolderId: ref('trips'),
      selectedTypes: ref([]), selectedTags: ref([]), folders: ref(folders), resources: ref([]),
      driveFilesByFolder: ref({}), searchDrive, loadFolderItems: vi.fn().mockReturnValue(pending),
    });
    const cached = engine.prefetchSubtreeFiles();
    await vi.advanceTimersByTimeAsync(300);
    expect(searchDrive).toHaveBeenCalledOnce();
    engine.invalidateAccess();
    finish({ items: [old], nextCursor: null });
    expect(await cached).toEqual([]);
    expect(engine.remoteDriveItems.value).toEqual([]);
    await vi.advanceTimersByTimeAsync(300);
    expect(searchDrive).toHaveBeenCalledTimes(2);
    expect(engine.remoteDriveItems.value.map(item => item.id)).toEqual(['other-path']);
  });
});
