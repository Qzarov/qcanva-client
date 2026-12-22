import { onMounted, ref, type Ref } from 'vue';
import { driveApi } from '../api/drive';
import { hubFeatures } from './model';

let pending: Promise<boolean> | null = null;

/** Whether the hub counts the plan quota by its own bytes (`features.bytesQuota` of the storage map). False on an old hub or on any error. */
export function loadBytesQuotaFeature(): Promise<boolean> {
  if (!pending) {
    const p: Promise<boolean> = driveApi
      .getStorageMap()
      .then((map) => hubFeatures(map).bytesQuota)
      .catch(() => {
        if (pending === p) pending = null;
        return false;
      });
    pending = p;
  }
  return pending;
}

export function resetBytesQuotaFeature(): void {
  pending = null;
}

/** Reactive flag for panels outside Q Control (settings plan, admin). Starts false: nothing changes until the hub says so. */
export function useBytesQuotaFeature(): Ref<boolean> {
  const on = ref(false);
  onMounted(() => {
    void loadBytesQuotaFeature().then((v) => { on.value = v; });
  });
  return on;
}
