<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from '../../composables/useI18n';
import { HUB_PLACE_ID } from '../../storage-control/model';
import type { StoragePlace, StorageQuota } from '../../storage-control/useStorageControl';
import { quotaTotalText, quotaUsedText } from '../../storage-control/quotaText';
import { formatBytes } from '../../utils/deviceStatus';

const props = defineProps<{ place: StoragePlace; quota: StorageQuota | null }>();
const { t } = useI18n();

const isHub = computed(() => props.place.id === HUB_PLACE_ID);
const syncing = computed(() => (props.place.progress?.totalBytes ?? 0) > (props.place.progress?.doneBytes ?? 0));
</script>

<template>
  <div class="dp" data-device-popover>
    <h3 class="dp-h">{{ place.name }}</h3>
    <p class="dp-l" data-dp-online>{{ place.online ? t('qcOnlineShort') : t('qcOfflineShort') }}</p>
    <p v-if="isHub && quota" class="dp-l" data-dp-quota>
      {{ quotaUsedText(quota, t, formatBytes) }}
      <span class="muted">· {{ quota.planName }}</span>
    </p>
    <p v-if="isHub && quota && quotaTotalText(quota, t, formatBytes)" class="dp-l" data-dp-quota-total>{{ quotaTotalText(quota, t, formatBytes) }}</p>
    <p v-else-if="place.materializedBytes !== null" class="dp-l" data-dp-holds>
      {{ t('qcDevHolds').replace('{size}', formatBytes(place.materializedBytes)) }}
    </p>
    <p v-if="syncing" class="dp-l" data-dp-syncing>{{ t('qcDevSyncing') }}</p>
    <p v-if="isHub" class="dp-f" data-dp-hub-note>{{ t('qcPopHubReadonly') }}</p>
  </div>
</template>

<style scoped>
.dp { display: flex; flex-direction: column; gap: 6px; padding: 14px 16px; min-width: 240px; max-width: 340px; }
.dp-h { margin: 0; font-size: 15px; font-weight: 600; }
.dp-l { margin: 0; font-size: 13.5px; font-variant-numeric: tabular-nums; }
.dp-f { margin: 4px 0 0; font-size: 12.5px; color: var(--ui-text-muted); line-height: 1.4; }
.muted { color: var(--ui-text-muted); }
</style>
