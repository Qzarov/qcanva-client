import { computed, onBeforeUnmount, ref, watch, type ComputedRef, type Ref } from 'vue';
import { driveApi, type DriveItem, type DriveSlice } from '../api/drive';
import { useI18n } from './useI18n';

export function useDriveSearch(options: {
  folderId: ComputedRef<string>;
  slice: Ref<DriveSlice>;
  loading: Ref<boolean>;
  error: Ref<string | null>;
}) {
  const searchQuery = ref('');
  const debouncedQuery = ref('');
  const searchAllDrive = ref(false);
  const searchResults = ref<DriveItem[]>([]);
  const searchNextCursor = ref<string | null>(null);
  const isSearching = computed(() => debouncedQuery.value.length > 0);
  const { t } = useI18n();
  let timer: ReturnType<typeof setTimeout> | null = null;

  let requestSeq = 0;
  let pending = false;
  function cancelSearch() {
    requestSeq++;
    if (pending) options.loading.value = false;
    pending = false;
    searchResults.value = [];
    searchNextCursor.value = null;
  }
  async function performSearch() {
    const seq = ++requestSeq;
    if (!debouncedQuery.value) {
      cancelSearch();
      return;
    }
    pending = true;
    options.loading.value = true;
    try {
      const scopeFolder = searchAllDrive.value || options.folderId.value === 'root' ? undefined : options.folderId.value;
      const res = await driveApi.search({ q: debouncedQuery.value, slice: options.slice.value, folderId: scopeFolder });
      if (seq !== requestSeq) return;
      searchResults.value = res.items;
      searchNextCursor.value = res.nextCursor;
    } catch (error: any) {
      if (seq !== requestSeq) return;
      options.error.value = error.message || t('driveSearchFailed');
    } finally {
      if (seq === requestSeq) {
        pending = false;
        options.loading.value = false;
      }
    }
  }

  function clearSearch() {
    cancelSearch();
    searchQuery.value = '';
    debouncedQuery.value = '';
  }

  watch(searchQuery, (value) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { debouncedQuery.value = value.trim(); }, 300);
  });

  watch([debouncedQuery, searchAllDrive], () => {
    if (debouncedQuery.value) void performSearch();
    else cancelSearch();
  });

  onBeforeUnmount(() => {
    requestSeq++;
    if (timer) clearTimeout(timer);
  });

  return { searchQuery, debouncedQuery, searchAllDrive, searchResults, searchNextCursor, isSearching, performSearch, clearSearch };
}
