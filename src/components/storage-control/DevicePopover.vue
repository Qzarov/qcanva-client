<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from '../../composables/useI18n';
import { HUB_PLACE_ID } from '../../storage-control/model';
import type { StoragePlace, StorageQuota } from '../../storage-control/useStorageControl';
import { downloadLine } from '../../storage-control/downloadSource';
import { quotaTotalText, quotaUsedText } from '../../storage-control/quotaText';
import { formatBytes } from '../../utils/deviceStatus';

const props = defineProps<{ place: StoragePlace; quota: StorageQuota | null; /** For the name of the device it downloads from. */ places?: StoragePlace[]; /** A folder has its own switch on the hub. */ hubRules?: boolean }>();
const { t, locale } = useI18n();
const download = computed(() => downloadLine(props.place, props.places ?? [props.place], t, locale.value));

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
    <p v-if="download" class="dp-l muted" data-dp-download>{{ download }}</p>
    <p v-if="syncing" class="dp-l" data-dp-syncing>{{ t('qcDevSyncing') }}</p>
    <p v-if="isHub" class="dp-f" data-dp-hub-note>{{ t(hubRules ? 'qcPopHubPerFolder' : 'qcPopHubReadonly') }}</p>
  </div>
</template>

<style scoped>
.dp { display: flex; flex-direction: column; gap: 6px; padding: 14px 16px; min-width: 240px; max-width: 340px; }
.dp-h { margin: 0; font-size: 15px; font-weight: 600; }
.dp-l { margin: 0; font-size: 13.5px; font-variant-numeric: tabular-nums; }
.dp-f { margin: 4px 0 0; font-size: 12.5px; color: var(--ui-text-muted); line-height: 1.4; }
.muted { color: var(--ui-text-muted); }
</style>
