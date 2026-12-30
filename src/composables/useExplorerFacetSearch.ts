import {
  computed,
  getCurrentScope,
  onScopeDispose,
  ref,
  toValue,
  watch,
  type ComputedRef,
  type MaybeRefOrGetter,
  type Ref,
} from 'vue';
import {
  driveApi,
  type DriveItem,
  type DriveItemsQuery,
  type DriveItemsResponse,
  type DriveSearchQuery,
  type DriveSearchResponse,
} from '../api/drive';
import {
  classifySearchItemType,
  computeSearchFacets,
  type SearchFacetCandidate,
  type SearchFacetTagOption,
  type SearchFacetTypeId,
  type SearchFacetTypeOption,
} from '../dashboard/search-facets';

export type ExplorerSearchScopeMode = 'current' | 'global';

export interface ExplorerFolderNode {
  id: string;
  name: string;
  parentId?: string | null;
  itemCount?: number | null;
  fileCount?: number | null;
}

export interface ExplorerResourceItem {
  id: string;
  type: string;
  title?: string | null;
  folderId?: string | null;
  folderName?: string | null;
  tags?: readonly (string | { name: string })[];
}

export type RemoteDriveSearchItem = DriveItem & {
  folderPath?: string | null;
};

export interface UseExplorerFacetSearchOptions {
  searchQuery: MaybeRefOrGetter<string>;
  scopeMode: MaybeRefOrGetter<ExplorerSearchScopeMode>;
  activeFolderId: MaybeRefOrGetter<string | null | undefined>;
  isScopedFolder?: MaybeRefOrGetter<boolean>;
  selectedTypes: MaybeRefOrGetter<readonly string[]>;
  selectedTags: MaybeRefOrGetter<readonly string[]>;
  folders: MaybeRefOrGetter<readonly ExplorerFolderNode[]>;
  resources: MaybeRefOrGetter<readonly ExplorerResourceItem[]>;
  driveFiles?: MaybeRefOrGetter<readonly DriveItem[]>;
  driveFilesByFolder?: MaybeRefOrGetter<Readonly<Record<string, readonly DriveItem[]>>>;
  folderCounts?: MaybeRefOrGetter<Readonly<Record<string, number>>>;
  debounceMs?: number;
  maxPrefetchFolders?: number;
  searchDrive?: (params: DriveSearchQuery) => Promise<DriveSearchResponse>;
  loadFolderItems?: (folderId: string, params?: DriveItemsQuery) => Promise<DriveItemsResponse>;
  resolveFolderPath?: (folderId: string | null | undefined) => string | null;
}

export interface UseExplorerFacetSearchReturn {
  facetTypeOptions: ComputedRef<SearchFacetTypeOption[]>;
  facetTagOptions: ComputedRef<SearchFacetTagOption[]>;
  remoteDriveItems: Ref<RemoteDriveSearchItem[]>;
  remoteLoading: Ref<boolean>;
  currentScopeCount: ComputedRef<number | null>;
  globalScopeCount: ComputedRef<number>;
  totalResultsCount: ComputedRef<number>;
  subtreeFolderIds: ComputedRef<ReadonlySet<string>>;
  allLocalDriveFiles: ComputedRef<DriveItem[]>;
  getFolderPath: (folderId: string | null | undefined) => string | null;
  matchesActiveTypes: (item: {
    rawType?: string;
    type?: string;
    kind?: string;
    name?: string | null;
    title?: string | null;
    mime?: string | null;
  }) => boolean;
  prefetchSubtreeFiles: () => Promise<string[]>;
  invalidateAccess: () => void;
}

function extractTagNames(tags?: readonly (string | { name: string })[]): string[] {
  if (!tags || tags.length === 0) return [];
  const names: string[] = [];
  for (const tag of tags) {
    if (typeof tag === 'string') {
      if (tag) names.push(tag);
    } else if (tag && typeof tag.name === 'string' && tag.name) {
      names.push(tag.name);
    }
  }
  return names;
}

function driveItemFolderId(item: DriveItem): string | null {
  return item.folderId ?? item.parentId ?? null;
}

export function useExplorerFacetSearch(
  options: UseExplorerFacetSearchOptions,
): UseExplorerFacetSearchReturn {
  const debounceMs = options.debounceMs ?? 250;
  const maxPrefetchFolders = options.maxPrefetchFolders ?? 8;
  const searchDrive = options.searchDrive ?? ((params) => driveApi.search(params));
  const loadFolderItems = options.loadFolderItems ?? ((id, params) => driveApi.getFolderItems(id, params));

  const remoteDriveItems = ref<RemoteDriveSearchItem[]>([]);
  const remoteLoading = ref(false);
  const prefetchedFilesByFolder = ref<Record<string, readonly DriveItem[]>>({});
  const prefetchInFlight = new Set<string>();

  const foldersById = computed<ReadonlyMap<string, ExplorerFolderNode>>(() => {
    const map = new Map<string, ExplorerFolderNode>();
    for (const folder of toValue(options.folders) ?? []) {
      map.set(folder.id, folder);
    }
    return map;
  });

  const childrenByParentId = computed<ReadonlyMap<string, ExplorerFolderNode[]>>(() => {
    const map = new Map<string, ExplorerFolderNode[]>();
    for (const folder of toValue(options.folders) ?? []) {
      if (!folder.parentId) continue;
      const list = map.get(folder.parentId);
      if (list) {
        list.push(folder);
      } else {
        map.set(folder.parentId, [folder]);
      }
    }
    return map;
  });

  const getFolderPath = (folderId: string | null | undefined): string | null => {
    if (!folderId) return null;
    if (options.resolveFolderPath) {
      const custom = options.resolveFolderPath(folderId);
      if (custom !== null) return custom;
    }
    const map = foldersById.value;
    const segments: string[] = [];
    const visited = new Set<string>();
    let currentId: string | null | undefined = folderId;
    while (currentId && !visited.has(currentId)) {
      visited.add(currentId);
      const node = map.get(currentId);
      if (!node) break;
      segments.push(node.name);
      currentId = node.parentId;
    }
    return segments.length > 0 ? segments.reverse().join(' / ') : null;
  };

  const isScoped = computed<boolean>(() => {
    if (options.isScopedFolder !== undefined) {
      return Boolean(toValue(options.isScopedFolder)) && Boolean(toValue(options.activeFolderId));
    }
    return Boolean(toValue(options.activeFolderId));
  });

  const descendantFolderIds = computed<string[]>(() => {
    const rootId = toValue(options.activeFolderId);
    if (!rootId) return [];
    const result: string[] = [];
    const visited = new Set<string>([rootId]);
    const queue: string[] = [rootId];
    const childrenMap = childrenByParentId.value;

    while (queue.length > 0) {
      const current = queue.shift()!;
      const children = childrenMap.get(current);
      if (!children) continue;
      for (const child of children) {
        if (visited.has(child.id)) continue;
        visited.add(child.id);
        result.push(child.id);
        queue.push(child.id);
      }
    }
    return result;
  });

  const subtreeFolderIds = computed<ReadonlySet<string>>(() => {
    const rootId = toValue(options.activeFolderId);
    if (!rootId) return new Set<string>();
    return new Set<string>([rootId, ...descendantFolderIds.value]);
  });

  const allLocalDriveFiles = computed<DriveItem[]>(() => {
    const byId = new Map<string, DriveItem>();
    for (const file of toValue(options.driveFiles) ?? []) {
      byId.set(file.id, file);
    }
    const externalByFolder = toValue(options.driveFilesByFolder) ?? {};
    for (const list of Object.values(externalByFolder)) {
      for (const file of list ?? []) {
        if (!byId.has(file.id)) {
          byId.set(file.id, file);
        }
      }
    }
    for (const list of Object.values(prefetchedFilesByFolder.value)) {
      for (const file of list ?? []) {
        if (!byId.has(file.id)) {
          byId.set(file.id, file);
        }
      }
    }
    return Array.from(byId.values());
  });

  const toDriveCandidate = (file: DriveItem): SearchFacetCandidate => {
    const fId = driveItemFolderId(file);
    return {
      id: `drive:${file.id}`,
      kind: classifySearchItemType({
        rawType: file.kind || 'file',
        name: file.name,
        mime: file.mime ?? null,
      }),
      title: file.name,
      folderId: fId,
      folderPath: getFolderPath(fId),
    };
  };

  const buildCandidates = (scope: ExplorerSearchScopeMode): SearchFacetCandidate[] => {
    const folders = toValue(options.folders) ?? [];
    const resources = toValue(options.resources) ?? [];
    const queryActive = Boolean((toValue(options.searchQuery) || '').trim());
    const activeScopeMode = toValue(options.scopeMode);
    const subtree = subtreeFolderIds.value;
    const scoped = scope === 'current' && isScoped.value;

    const candidates: SearchFacetCandidate[] = [];

    for (const folder of folders) {
      if (scoped) {
        if (!folder.parentId || !subtree.has(folder.parentId)) continue;
      }
      candidates.push({
        id: `folder:${folder.id}`,
        kind: 'folder',
        title: folder.name,
        folderId: folder.parentId ?? null,
        folderPath: getFolderPath(folder.parentId),
      });
    }

    for (const resource of resources) {
      if (scoped) {
        if (!resource.folderId || !subtree.has(resource.folderId)) continue;
      }
      candidates.push({
        id: `resource:${resource.id}`,
        kind: classifySearchItemType({
          rawType: resource.type,
          name: resource.title ?? null,
        }),
        title: resource.title || '',
        folderId: resource.folderId ?? null,
        folderPath: getFolderPath(resource.folderId) ?? resource.folderName ?? null,
        tags: extractTagNames(resource.tags),
      });
    }

    const seenDriveIds = new Set<string>();
    for (const file of allLocalDriveFiles.value) {
      if (file.kind === 'folder') continue;
      const fId = driveItemFolderId(file);
      if (scoped && (!fId || !subtree.has(fId))) continue;
      seenDriveIds.add(file.id);
      candidates.push(toDriveCandidate(file));
    }

    if (queryActive && activeScopeMode === scope) {
      for (const file of remoteDriveItems.value) {
        if (file.kind === 'folder' || seenDriveIds.has(file.id)) continue;
        const fId = driveItemFolderId(file);
        if (scoped && fId && !subtree.has(fId)) continue;
        seenDriveIds.add(file.id);
        candidates.push(toDriveCandidate(file));
      }
    }

    return candidates;
  };

  const currentFacets = computed(() => {
    if (!isScoped.value) return null;
    return computeSearchFacets({
      candidates: buildCandidates('current'),
      query: toValue(options.searchQuery) || '',
      selectedTypes: toValue(options.selectedTypes) ?? [],
      selectedTags: toValue(options.selectedTags) ?? [],
    });
  });

  const globalFacets = computed(() =>
    computeSearchFacets({
      candidates: buildCandidates('global'),
      query: toValue(options.searchQuery) || '',
      selectedTypes: toValue(options.selectedTypes) ?? [],
      selectedTags: toValue(options.selectedTags) ?? [],
    }),
  );

  const activeFacets = computed(() => {
    if (isScoped.value && toValue(options.scopeMode) === 'current' && currentFacets.value) {
      return currentFacets.value;
    }
    return globalFacets.value;
  });

  const facetTypeOptions = computed<SearchFacetTypeOption[]>(() => activeFacets.value.typeOptions);
  const facetTagOptions = computed<SearchFacetTagOption[]>(() => activeFacets.value.tagOptions);
  const currentScopeCount = computed<number | null>(() =>
    currentFacets.value ? currentFacets.value.matchedCandidates.length : null,
  );
  const globalScopeCount = computed<number>(() => globalFacets.value.matchedCandidates.length);
  const totalResultsCount = computed<number>(() => activeFacets.value.matchedCandidates.length);

  const matchesActiveTypes: UseExplorerFacetSearchReturn['matchesActiveTypes'] = (item) => {
    const selected = toValue(options.selectedTypes) ?? [];
    if (selected.length === 0) return true;
    const selectedSet = new Set<string>(selected.map((type) => type.trim().toLowerCase()));
    const classified: SearchFacetTypeId = classifySearchItemType({
      rawType: item.rawType ?? item.kind ?? item.type ?? 'file',
      name: item.name ?? item.title ?? null,
      mime: item.mime ?? null,
    });
    return selectedSet.has(classified);
  };

  let requestSeq = 0;
  const accessRevision = ref(0);
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  const clearDebounceTimer = () => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  };

  watch(
    [
      () => toValue(options.searchQuery),
      () => toValue(options.scopeMode),
      () => toValue(options.activeFolderId),
      () => isScoped.value,
      accessRevision,
    ],
    ([rawQuery, scope, folderId, scoped]) => {
      clearDebounceTimer();
      requestSeq += 1;
      const seq = requestSeq;
      const q = (rawQuery || '').trim();

      if (!q) {
        remoteDriveItems.value = [];
        remoteLoading.value = false;
        return;
      }

      const targetFolderId = scoped && scope === 'current' ? (folderId ?? undefined) : undefined;
      remoteLoading.value = true;

      debounceTimer = setTimeout(async () => {
        debounceTimer = null;
        if (seq !== requestSeq) return;
        try {
          const response = await searchDrive({
            q,
            slice: 'all',
            folderId: targetFolderId,
            limit: 100,
          });
          if (seq !== requestSeq || !(toValue(options.searchQuery) || '').trim()) {
            return;
          }
          remoteDriveItems.value = (response?.items ?? []).map((item) => ({
            ...item,
            folderPath: getFolderPath(driveItemFolderId(item)),
          }));
        } catch {
          if (seq === requestSeq) {
            remoteDriveItems.value = [];
          }
        } finally {
          if (seq === requestSeq) {
            remoteLoading.value = false;
          }
        }
      }, debounceMs);
    },
    { immediate: true },
  );

  if (getCurrentScope()) {
    onScopeDispose(() => {
      clearDebounceTimer();
      requestSeq += 1;
    });
  }

  function invalidateAccess() {
    ++requestSeq;
    clearDebounceTimer();
    remoteDriveItems.value = [];
    remoteLoading.value = false;
    prefetchedFilesByFolder.value = {};
    prefetchInFlight.clear();
    accessRevision.value++;
  }

  const prefetchSubtreeFiles = async (): Promise<string[]> => {
    const revision = accessRevision.value;
    const rootId = toValue(options.activeFolderId);
    if (!rootId) return [];

    const externalByFolder = toValue(options.driveFilesByFolder) ?? {};
    const counts = toValue(options.folderCounts);
    const map = foldersById.value;

    const toFetch: string[] = [];
    for (const folderId of descendantFolderIds.value) {
      if (toFetch.length >= maxPrefetchFolders) break;
      if (
        Object.prototype.hasOwnProperty.call(externalByFolder, folderId)
        || Object.prototype.hasOwnProperty.call(prefetchedFilesByFolder.value, folderId)
        || prefetchInFlight.has(folderId)
      ) {
        continue;
      }
      if (counts) {
        if ((counts[folderId] ?? 0) <= 0) continue;
      } else {
        const node = map.get(folderId);
        const nodeCount = node?.fileCount ?? node?.itemCount;
        if (nodeCount !== undefined && nodeCount !== null && nodeCount <= 0) continue;
      }
      toFetch.push(folderId);
    }

    if (toFetch.length === 0) return [];

    const fetched: string[] = [];
    await Promise.allSettled(
      toFetch.map(async (folderId) => {
        prefetchInFlight.add(folderId);
        try {
          const res = await loadFolderItems(folderId, { slice: 'all', limit: 100 });
          if (revision !== accessRevision.value) return;
          prefetchedFilesByFolder.value = {
            ...prefetchedFilesByFolder.value,
            [folderId]: res?.items ?? [],
          };
          fetched.push(folderId);
        } finally {
          if (revision === accessRevision.value) prefetchInFlight.delete(folderId);
        }
      }),
    );

    return fetched;
  };

  return {
    facetTypeOptions,
    facetTagOptions,
    remoteDriveItems,
    remoteLoading,
    currentScopeCount,
    globalScopeCount,
    totalResultsCount,
    subtreeFolderIds,
    allLocalDriveFiles,
    getFolderPath,
    matchesActiveTypes,
    prefetchSubtreeFiles,
    invalidateAccess,
  };
}
