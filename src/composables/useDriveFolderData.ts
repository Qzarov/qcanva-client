import { computed, ref, type ComputedRef, type Ref } from 'vue';
import { driveApi, type DriveFolderResponse, type DriveItem, type DriveOrder, type DriveSlice, type DriveSort } from '../api/drive';
import { useI18n } from './useI18n';

export function useDriveFolderData(options: {
  folderId: ComputedRef<string>;
  slice: Ref<DriveSlice>;
  sort: Ref<DriveSort>;
  order: Ref<DriveOrder>;
  isSearching: ComputedRef<boolean>;
  debouncedQuery: Ref<string>;
  searchAllDrive: Ref<boolean>;
  searchResults: Ref<DriveItem[]>;
  searchNextCursor: Ref<string | null>;
  performSearch: () => Promise<void>;
  loading: Ref<boolean>;
  loadingMore: Ref<boolean>;
  error: Ref<string | null>;
}) {
  const folderInfo = ref<DriveFolderResponse | null>(null);
  const items = ref<DriveItem[]>([]);
  const nextCursor = ref<string | null>(null);
  const activeNextCursor = computed(() => options.isSearching.value ? options.searchNextCursor.value : nextCursor.value);
  const { t } = useI18n();
  let requestSeq = 0;

  function invalidateAccess() {
    requestSeq++;
    folderInfo.value = null;
    items.value = [];
    nextCursor.value = null;
    options.searchResults.value = [];
    options.searchNextCursor.value = null;
    options.loadingMore.value = false;
    if (options.isSearching.value) void options.performSearch();
    void loadCurrentFolder();
  }

  async function loadCurrentFolder() {
    const seq = ++requestSeq;
    options.loading.value = true;
    options.loadingMore.value = false;
    options.error.value = null;
    try {
      const [infoRes, itemsRes] = await Promise.all([
        driveApi.getFolder(options.folderId.value),
        driveApi.getFolderItems(options.folderId.value, { slice: options.slice.value, sort: options.sort.value, order: options.order.value }),
      ]);
      if (seq !== requestSeq) return;
      folderInfo.value = infoRes;
      items.value = itemsRes.items;
      nextCursor.value = itemsRes.nextCursor;
    } catch (error: any) {
      if (seq !== requestSeq) return;
      options.error.value = error.message || t('driveFolderLoadFailed');
    } finally {
      if (seq === requestSeq) {
        options.loading.value = false;
      }
    }
  }

  async function refetchItemsOnly() {
    const seq = ++requestSeq;
    options.loadingMore.value = false;
    if (options.isSearching.value) {
      try {
        await options.performSearch();
      } finally {
        if (seq === requestSeq) {
          options.loading.value = false;
        }
      }
      return;
    }
    try {
      const res = await driveApi.getFolderItems(options.folderId.value, { slice: options.slice.value, sort: options.sort.value, order: options.order.value });
      if (seq !== requestSeq) return;
      items.value = res.items;
      nextCursor.value = res.nextCursor;
    } catch (error: any) {
      if (seq !== requestSeq) return;
      options.error.value = error.message || t('driveRefreshFailed');
    } finally {
      if (seq === requestSeq) {
        options.loading.value = false;
      }
    }
  }

  function setSlice(slice: DriveSlice) {
    if (options.slice.value === slice) return;
    options.slice.value = slice;
    void refetchItemsOnly();
  }

  function setSort(sort: DriveSort) {
    if (options.sort.value === sort) return;
    options.sort.value = sort;
    void refetchItemsOnly();
  }

  function toggleOrder() {
    options.order.value = options.order.value === 'asc' ? 'desc' : 'asc';
    void refetchItemsOnly();
  }

  async function onLoadMore() {
    if (options.loadingMore.value || !activeNextCursor.value) return;
    const seq = ++requestSeq;
    options.loadingMore.value = true;
    try {
      if (options.isSearching.value) {
        const scopeFolder = options.searchAllDrive.value || options.folderId.value === 'root' ? undefined : options.folderId.value;
        const query = options.debouncedQuery.value, cursor = options.searchNextCursor.value;
        const res = await driveApi.search({ q: query, slice: options.slice.value, folderId: scopeFolder, cursor });
        if (seq !== requestSeq || query !== options.debouncedQuery.value || cursor !== options.searchNextCursor.value) return;
        options.searchResults.value = [...options.searchResults.value, ...res.items];
        options.searchNextCursor.value = res.nextCursor;
      } else {
        const res = await driveApi.getFolderItems(options.folderId.value, { slice: options.slice.value, sort: options.sort.value, order: options.order.value, cursor: nextCursor.value });
        if (seq !== requestSeq) return;
        items.value = [...items.value, ...res.items];
        nextCursor.value = res.nextCursor;
      }
    } catch (error: any) {
      if (seq !== requestSeq) return;
      options.error.value = error.message || t('driveLoadMoreItemsFailed');
    } finally {
      if (seq === requestSeq) {
        options.loadingMore.value = false;
      }
    }
  }

  return { invalidateAccess, folderInfo, items, nextCursor, activeNextCursor, loadCurrentFolder, refetchItemsOnly, setSlice, setSort, toggleOrder, onLoadMore };
}
