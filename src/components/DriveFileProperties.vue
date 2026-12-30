<template>
  <PropertiesShell>
    <div class="drive-properties-grabber" data-sheet-handle aria-hidden="true"></div>
    <div class="drive-properties-header" data-sheet-handle>
        <h2 id="drive-properties-title" class="drive-properties-title">
          {{ meta?.name || fileName || '' }}
        </h2>
        <button
          type="button"
          class="drive-properties-close-btn"
          :aria-label="t('close')"
          @click="emit('close')"
        >
          <X :size="18" aria-hidden="true" />
        </button>
      </div>

      <div v-if="objectKind" ref="contentEl" class="drive-properties-content ui-modal-scroll">
        <AccessEntry inline expanded :item="{id:fileId, name:fileName, kind:objectKind, sourceId}" />
        <div class="drive-properties-meta-row"><span class="drive-properties-meta-label">{{ t('fileType') }}</span>
          <span class="drive-properties-meta-value">{{ objectDescription }}</span>
        </div>
      </div>
      <div v-else-if="loading" class="drive-properties-loading" data-loading>
        {{ t('loading') }}
      </div>

      <div v-else-if="error" class="drive-properties-content ui-modal-scroll" data-error>
        <AccessEntry inline expanded :item="{ id: fileId, name: fileName }" />
        <div class="drive-properties-error">
          <p class="drive-properties-error-title">{{ t('fileMetaFailed') }}</p>
          <p class="drive-properties-error-msg">{{ error }}</p>
        </div>
      </div>

      <div v-else-if="meta" ref="contentEl" class="drive-properties-content ui-modal-scroll">
        <AccessEntry inline expanded :item="{ id: fileId, name: meta?.name || fileName }" />
        <div class="drive-properties-meta-grid">
          <div class="drive-properties-meta-row">
            <span class="drive-properties-meta-label">{{ t('fileSize') }}</span>
            <span class="drive-properties-meta-value">{{ formatFileSize(meta.sizeBytes) }}</span>
          </div>
          <div class="drive-properties-meta-row">
            <span class="drive-properties-meta-label">{{ t('fileType') }}</span>
            <span class="drive-properties-meta-value">{{ meta.mime || '—' }}</span>
          </div>
          <div class="drive-properties-meta-row">
            <span class="drive-properties-meta-label">{{ t('fileCreated') }}</span>
            <span class="drive-properties-meta-value">{{ formatDate(meta.createdAt) }}</span>
          </div>
          <div class="drive-properties-meta-row">
            <span class="drive-properties-meta-label">{{ t('fileUpdated') }}</span>
            <span class="drive-properties-meta-value">{{ formatDate(meta.updatedAt) }}</span>
          </div>
        </div>

        <div class="drive-properties-copies-section">
          <h3 class="drive-properties-copies-heading">{{ t('fileCopies') }}</h3>
          <ul v-if="places.length > 0 || hubCopy" class="drive-properties-replicas-list">
            <li
              v-for="rep in places"
              :key="rep.nodeId"
              :data-replica="rep.nodeId"
              class="drive-properties-replica-item"
            >
              <div class="drive-properties-replica-top">
                <component
                  :is="getReplicaIcon(rep.kind)"
                  :size="16"
                  class="drive-properties-kind-icon"
                  aria-hidden="true"
                />
                <span class="drive-properties-place-label">{{ getPlaceLabel(rep) }}</span>
                <span class="drive-properties-device-name">{{ rep.name }}</span>
                <span
                  v-if="rep.keeper"
                  class="drive-properties-keeper-badge"
                  data-keeper
                >
                  {{ t('cupKeeper') }}
                </span>
              </div>
              <div class="drive-properties-replica-bottom">
                <span class="drive-properties-replica-state">{{ getReplicaStateText(rep) }}</span>
              </div>
            </li>
            <li v-if="hubCopy" class="drive-properties-replica-item" data-hub-copy>
              <div class="drive-properties-replica-top">
                <Cloud :size="16" class="drive-properties-kind-icon" aria-hidden="true" />
                <span class="drive-properties-place-label">{{ t('fileCopyHub') }}</span>
              </div>
              <div class="drive-properties-replica-bottom">
                <span class="drive-properties-replica-state">{{ t('fileCopyHubNote') }}</span>
              </div>
            </li>
          </ul>
          <p v-if="hubCopy && places.length === 0" class="drive-properties-no-copies" data-no-copies>
            {{ t('fileNoDeviceCopies') }}
          </p>
          <p v-else-if="!hubCopy && places.length === 0" class="drive-properties-no-bytes" role="alert" data-no-bytes>
            <TriangleAlert :size="16" aria-hidden="true" />
            <span>{{ t('fileNoBytesAnywhere') }}</span>
          </p>
        </div>

        <!-- This phone runs the storage node: keep or drop the bytes here. -->
        <div v-if="phoneActive && drivePath" class="drive-properties-phone-section" data-phone-actions>
          <h3 class="drive-properties-copies-heading">{{ t('phoneOnThisPhone') }}</h3>
          <div class="drive-properties-phone-actions">
            <button
              type="button"
              class="drive-properties-phone-btn"
              data-phone-fetch
              :disabled="phoneBusy"
              @click="onPhoneFetch"
            >
              <Download :size="15" aria-hidden="true" />
              <span>{{ t('phoneFetch') }}</span>
            </button>
            <button
              type="button"
              class="drive-properties-phone-btn"
              data-phone-evict
              :disabled="phoneBusy"
              @click="onPhoneEvict"
            >
              <Eraser :size="15" aria-hidden="true" />
              <span>{{ t('phoneEvict') }}</span>
            </button>
          </div>
          <p
            v-if="phoneMessage"
            class="drive-properties-phone-msg"
            :class="{ refused: phoneRefused }"
            :role="phoneRefused ? 'alert' : 'status'"
            data-phone-msg
          >
            {{ phoneMessage }}
          </p>
        </div>
      </div>
  </PropertiesShell>
</template>

<script setup lang="ts">
import AccessEntry from './AccessEntry.vue';
import { computed, defineComponent, h, onMounted, onUnmounted, ref, watch } from 'vue';
import { Cloud, Download, HardDrive, Eraser, House, Laptop, Smartphone, TriangleAlert, X } from '@lucide/vue';
import { driveApi, formatFileSize, hubHoldsCopy, type DriveDevice, type DriveFileMeta } from '../api/drive';
import { COARSE_POINTER, LAYOUT, useMediaQuery } from '../composables/layoutMedia';
import { registerBackHandler } from '../composables/useBackHandler';
import { useI18n } from '../composables/useI18n';
import { useSheetDragPhysics } from '../composables/useSheetDragPhysics';
import { replicaPlaces, type ReplicaPlace } from './driveReplicaPlaces';
import { phoneErrorText, phoneEvictText, phoneFetchText, usePhoneNode } from '../composables/usePhoneNode';
import UiModal from './ui/UiModal.vue';

const props = defineProps<{
  fileId: string;
  fileName?: string;
  objectKind?: string;
  sourceId?: string | null;
  /** The file's path from the drive root by folder names (`Photos/2026/a.jpg`), for the phone's node. */
  drivePath?: string;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const { t, locale } = useI18n();
const objectDescription = computed(() => {
  switch (props.objectKind) {
    case 'yandex-folder':
    case 'yandex-dir': return t('accessYandexFolder');
    case 'yandex-file': return t('accessYandexFile');
    case 'folder': return t('group');
    case 'space': return 'Space';
    case 'canvas': return t('canvas');
    case 'html-document': return t('htmlDocument');
    case 'board': return t('accessBoard');
    case 'sheet': return t('accessSheet');
    case 'wishlist': return t('templateWishlist');
    default: return t('document');
  }
});
const contentEl = ref<HTMLElement | null>(null);
const sheetEl = ref<HTMLElement | null>(null);

const isDrawerViewport = useMediaQuery(LAYOUT.dashboardDrawer);
const isCompactViewport = useMediaQuery(LAYOUT.canvasCompact);
const isCoarsePointer = useMediaQuery(COARSE_POINTER);
const isMobileSheet = computed(
  () => isDrawerViewport.value || isCompactViewport.value || isCoarsePointer.value,
);

const sheetDrag = useSheetDragPhysics({
  sheetEl,
  scrollEl: contentEl,
  handleSelector: '[data-sheet-handle], .drive-properties-grabber, .drive-properties-header',
  enabled: isMobileSheet,
  onClose: () => emit('close'),
});

const sheetStyle = computed<Record<string, string>>(() => {
  if (!isMobileSheet.value) return {};
  const dragStyle = sheetDrag.sheetStyle.value;
  if (Object.keys(dragStyle).length > 0) return dragStyle;
  return { transform: 'translate3d(0, 0px, 0)' };
});

let unregisterBack: (() => void) | null = null;
watch(
  isMobileSheet,
  (active, _, onCleanup) => {
    unregisterBack?.();
    unregisterBack = null;
    if (!active) {
      sheetDrag.reset();
      return;
    }
    const unregister = registerBackHandler(() => {
      emit('close');
      return true;
    });
    unregisterBack = unregister;
    onCleanup(() => {
      unregister();
      if (unregisterBack === unregister) unregisterBack = null;
    });
  },
  { immediate: true },
);

const PropertiesShell = defineComponent({
  name: 'DrivePropertiesShell',
  setup(_, { slots }) {
    return () => {
      if (isMobileSheet.value) {
        return h(
          'div',
          {
            class: ['ui-modal-backdrop', 'drive-properties-backdrop', 'drive-properties-sheet-backdrop', 'is-sheet-active'],
            'data-properties-backdrop': '',
            style: sheetDrag.backdropStyle.value,
            onClick: (event: MouseEvent) => {
              if (event.target === event.currentTarget) emit('close');
            },
          },
          [
            h(
              'section',
              {
                ref: (el: unknown) => {
                  sheetEl.value = el instanceof HTMLElement ? el : null;
                },
                class: [
                  'ui-modal',
                  'drive-properties-dialog',
                  'drive-properties-sheet',
                  { 'is-sheet-dragging': sheetDrag.isActive.value },
                ],
                style: sheetStyle.value,
                'data-sheet-dragged': sheetDrag.hasDragged.value ? '' : undefined,
                role: 'dialog',
                'aria-modal': 'true',
                'aria-labelledby': 'drive-properties-title',
                tabindex: '-1',
                onKeydown: (event: KeyboardEvent) => {
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    emit('close');
                  }
                },
              },
              slots.default?.(),
            ),
          ],
        );
      }

      return h(
        UiModal,
        {
          backdropClass: 'drive-properties-backdrop',
          backdropAttrs: { 'data-properties-backdrop': '' },
          ariaLabelledby: 'drive-properties-title',
          bodyScroll: false,
          showGrabber: false,
          winterDecor: false,
          class: 'drive-properties-dialog',
          tabindex: '-1',
          onClose: () => emit('close'),
        },
        slots,
      );
    };
  },
});

const loading = ref(true);
const error = ref<string | null>(null);
const meta = ref<DriveFileMeta | null>(null);
const devices = ref<DriveDevice[]>([]);

let currentReqId = 0;

async function load(id: string) {
  if (!id) return;
  const reqId = ++currentReqId;
  loading.value = true;
  error.value = null;

  try {
    const [metaResult, devicesResult] = await Promise.allSettled([
      driveApi.getFileMeta(id),
      driveApi.listDevices(),
    ]);

    if (reqId !== currentReqId) return;

    if (metaResult.status === 'fulfilled') {
      meta.value = metaResult.value;
    } else {
      meta.value = null;
      const reason = metaResult.reason;
      error.value = (reason instanceof Error ? reason.message : String(reason || '')) || 'Failed to load file metadata';
    }

    if (devicesResult.status === 'fulfilled') {
      devices.value = devicesResult.value;
    } else {
      devices.value = [];
    }
  } finally {
    if (reqId === currentReqId) {
      loading.value = false;
    }
  }
}

watch(
  [() => props.fileId, () => props.objectKind],
  ([newId, kind]) => {
    currentReqId++;
    meta.value = null;
    if (!kind) void load(newId);
  },
  { immediate: true },
);

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && !document.querySelector('[data-testid=unified-share-panel]')) {
    emit('close');
  }
}

// ---------------------------------------------------------------------------
// This phone as storage: download the file here or free the space it takes.
// ---------------------------------------------------------------------------
const phone = usePhoneNode();
const phoneActive = phone.active;
const phoneBusy = ref(false);
const phoneMessage = ref<string | null>(null);
const phoneRefused = ref(false);

async function phoneAction(action: (path: string) => Promise<{ text: string; refused: boolean }>) {
  if (!props.drivePath) return;
  phoneBusy.value = true;
  phoneMessage.value = null;
  phoneRefused.value = false;
  try {
    const result = await action(props.drivePath);
    phoneMessage.value = result.text;
    phoneRefused.value = result.refused;
  } catch (err) {
    phoneMessage.value = phoneErrorText(err, t);
    phoneRefused.value = true;
  } finally {
    phoneBusy.value = false;
  }
}

const onPhoneFetch = () => phoneAction(async (path) => ({
  text: phoneFetchText(await phone.fetchPath(path), t, formatFileSize),
  refused: false,
}));

const onPhoneEvict = () => phoneAction(async (path) => phoneEvictText(await phone.evictPath(path), t, formatFileSize));

watch(() => props.fileId, () => {
  phoneMessage.value = null;
  phoneRefused.value = false;
});

onMounted(() => {
  window.addEventListener('keydown', onKeydown);
  void phone.ensureLoaded();
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown);
  sheetDrag.reset();
  unregisterBack?.();
  unregisterBack = null;
});

const places = computed(() => {
  if (!meta.value) return [];
  return replicaPlaces(meta.value.replicas, devices.value);
});

const hubCopy = computed(() => hubHoldsCopy(meta.value));

function formatDate(val: string | null | undefined): string {
  if (!val) return '—';
  try {
    const d = new Date(val);
    if (isNaN(d.getTime())) return val;
    return d.toLocaleString(locale.value === 'ru' ? 'ru-RU' : 'en-US');
  } catch {
    return val;
  }
}

function getPlaceLabel(rep: ReplicaPlace): string {
  if (rep.kindKey) {
    return t(rep.kindKey);
  }
  return rep.kind;
}

function getReplicaIcon(kind: string) {
  switch (kind) {
    case 'home':
      return House;
    case 'pc':
      return Laptop;
    case 'phone':
      return Smartphone;
    case 'cloud':
      return Cloud;
    default:
      return HardDrive;
  }
}

function getReplicaStateText(rep: ReplicaPlace): string {
  if (rep.verified && rep.verifiedAt) {
    const formatted = formatDate(rep.verifiedAt);
    return t('fileCopyVerified').replace('{name}', formatted);
  }
  return t('fileCopyUnverified');
}
</script>

<style scoped>
.drive-properties-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px 12px 18px;
  border-bottom: 1px solid var(--ui-modal-divider, var(--ui-border));
  flex-shrink: 0;
}

.drive-properties-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--ui-text);
  overflow-wrap: anywhere;
}

.drive-properties-close-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: none;
  background: transparent;
  color: var(--ui-text-muted);
  cursor: pointer;
  transition: color 0.15s, background-color 0.15s;
}

.drive-properties-close-btn:hover {
  background: var(--ui-glass-btn-hover);
  color: var(--ui-text);
}

.drive-properties-loading {
  padding: 24px 18px;
  text-align: center;
  color: var(--ui-text-muted);
  font-size: 14px;
}

.drive-properties-error {
  margin: 16px 18px;
  padding: 16px;
  border-radius: 10px;
  background: var(--ui-surface-subtle);
  border: 1px solid var(--ui-modal-border, var(--ui-border));
  color: var(--ui-danger);
  font-size: 14px;
}

.drive-properties-content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 18px 20px;
}

.drive-properties-error-title {
  margin: 0 0 6px 0;
  font-weight: 600;
}

.drive-properties-error-msg {
  margin: 0;
  color: var(--ui-text-secondary);
  font-size: 13px;
  overflow-wrap: anywhere;
}

.drive-properties-meta-grid {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-bottom: 20px;
  border-bottom: 1px solid var(--ui-border);
}

.drive-properties-meta-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  font-size: 14px;
}

.drive-properties-meta-label {
  color: var(--ui-text-muted);
  flex-shrink: 0;
}

.drive-properties-meta-value {
  color: var(--ui-text);
  text-align: right;
  overflow-wrap: anywhere;
}

.drive-properties-copies-section {
  margin-top: 20px;
}

.drive-properties-phone-section {
  margin-top: 20px;
}

.drive-properties-phone-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.drive-properties-phone-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  border: 1px solid var(--ui-border);
  border-radius: 8px;
  background: var(--ui-surface-subtle);
  color: var(--ui-text);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.drive-properties-phone-btn:disabled {
  opacity: 0.55;
  cursor: default;
}

.drive-properties-phone-msg {
  margin: 10px 0 0;
  font-size: 13px;
  color: var(--ui-text-secondary);
}

.drive-properties-phone-msg.refused {
  color: var(--ui-danger);
}

.drive-properties-copies-heading {
  margin: 0 0 12px 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--ui-text);
}

.drive-properties-replicas-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.drive-properties-replica-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--ui-surface-subtle);
  border: 1px solid var(--ui-border);
}

.drive-properties-replica-top {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 14px;
}

.drive-properties-kind-icon {
  flex-shrink: 0;
  color: var(--ui-text-secondary);
}

.drive-properties-place-label {
  font-weight: 500;
  color: var(--ui-text);
}

.drive-properties-device-name {
  color: var(--ui-text-secondary);
}

.drive-properties-keeper-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 6px;
  font-size: 11px;
  font-weight: 600;
  border-radius: 4px;
  background: var(--ui-brand);
  color: var(--ui-page);
}

.drive-properties-replica-bottom {
  font-size: 12px;
}

.drive-properties-replica-state {
  color: var(--ui-text-muted);
}

.drive-properties-no-copies {
  margin: 0;
  font-size: 14px;
  color: var(--ui-text-muted);
  padding: 8px 0;
}

.drive-properties-no-bytes {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 8px;
  font-size: 14px;
  background: var(--ui-warning-soft);
  color: var(--ui-warning-foreground);
}

.drive-properties-no-bytes svg {
  flex-shrink: 0;
}

.drive-properties-grabber {
  display: none;
}
</style>

<style>
body:has([data-properties-backdrop], [data-photo-panel]) .ui-modal-backdrop.usp-backdrop {
  --ui-modal-z-index:var(--z-modal-nested);
}
.ui-modal.drive-properties-dialog {
  font-family:Inter, system-ui, sans-serif;
}
.ui-modal.drive-properties-dialog .drive-properties-title {
  font-size:19px; letter-spacing:-.03em; font-weight:620;
}
.ui-modal.drive-properties-dialog .access-entry.inline {
  margin: -7px 0 16px; padding: 0 0 14px;
  border-radius:0; border-bottom:1px solid var(--ui-modal-divider);
}
.ui-modal.drive-properties-dialog .drive-properties-meta-grid {
  padding:0 0 16px; font-size:14px; gap:9px; border:0;
  border-bottom:1px solid var(--ui-modal-divider); border-radius:0; background:transparent;
}
.ui-modal.drive-properties-dialog .drive-properties-copies-heading {
  text-transform:none; font-size:15px; letter-spacing:-.01em; font-weight:600;
}

.ui-modal-backdrop.drive-properties-backdrop {
  --ui-modal-z-index: var(--z-modal);
  --ui-modal-padding: 16px;
}

.ui-modal-backdrop.drive-properties-backdrop .ui-modal.drive-properties-dialog {
  width: min(460px, 100%);
  max-height: 82dvh;
}

.ui-modal-backdrop.drive-properties-sheet-backdrop {
  position: fixed;
  inset: 0;
  z-index: var(--ui-modal-z-index, var(--z-modal, 1000));
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding: 0;
  background: var(--ui-modal-scrim, rgba(6, 10, 8, 0.62));
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

.ui-modal-backdrop.drive-properties-sheet-backdrop .ui-modal.drive-properties-dialog.drive-properties-sheet {
  position: relative;
  z-index: 1;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 100vw;
  max-height: 88dvh;
  overflow: hidden;
  padding: 0;
  border: 1px solid var(--ui-modal-border, rgba(255, 255, 255, 0.16));
  border-bottom: 0;
  border-left: 0;
  border-right: 0;
  border-radius: 24px 24px 0 0;
  background: var(--ui-glass-tint), var(--ui-modal-surface, var(--ui-surface-solid));
  box-shadow: 0 -14px 40px rgba(0, 0, 0, 0.36);
  color: var(--ui-text);
  transform: translate3d(0, 0px, 0);
  overscroll-behavior: contain;
}

.drive-properties-sheet .drive-properties-grabber {
  display: block;
  width: 40px;
  height: 4px;
  border-radius: 999px;
  background: var(--ui-modal-border, rgba(255, 255, 255, 0.28));
  opacity: 0.85;
  margin: 10px auto 4px;
  flex-shrink: 0;
  position: relative;
  touch-action: none;
}

.drive-properties-sheet .drive-properties-grabber::after {
  content: '';
  position: absolute;
  inset: -10px -48px;
}

.drive-properties-sheet .drive-properties-header {
  padding: 6px 16px 12px 20px;
  touch-action: none;
}

.drive-properties-sheet .drive-properties-title {
  font-size: 17px;
  font-weight: 700;
  line-height: 1.3;
}

.drive-properties-sheet .drive-properties-close-btn {
  width: 44px;
  height: 44px;
  border-radius: 999px;
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  -webkit-tap-highlight-color: transparent;
}

.drive-properties-sheet .drive-properties-content {
  padding: 14px 16px max(22px, env(safe-area-inset-bottom, 0px));
  overscroll-behavior: contain;
}

.drive-properties-sheet .drive-properties-meta-grid {
  padding: 14px 16px;
  border-radius: 18px;
  background: var(--ui-surface-subtle);
  border: 1px solid var(--ui-border);
  gap: 12px;
}

.drive-properties-sheet .drive-properties-meta-row {
  font-size: 15px;
  line-height: 1.4;
}

.drive-properties-sheet .drive-properties-meta-label {
  font-size: 13px;
}

.drive-properties-sheet .drive-properties-meta-value {
  font-size: 15px;
  font-weight: 500;
}

.drive-properties-sheet .drive-properties-copies-heading {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--ui-text-muted);
  margin-bottom: 10px;
}

.drive-properties-sheet .drive-properties-replica-item {
  padding: 14px 16px;
  border-radius: 18px;
  gap: 6px;
}

.drive-properties-sheet .drive-properties-replica-top {
  font-size: 15px;
}

.drive-properties-sheet .drive-properties-replica-bottom {
  font-size: 13px;
}

.drive-properties-sheet .drive-properties-keeper-badge {
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 12px;
}

.drive-properties-sheet .drive-properties-phone-btn {
  min-height: 44px;
  padding: 10px 16px;
  border-radius: 999px;
  font-size: 15px;
}

.drive-properties-sheet .drive-properties-no-bytes {
  padding: 14px 16px;
  border-radius: 18px;
  font-size: 15px;
}
</style>
