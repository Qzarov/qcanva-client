<template>
  <section class="ml-section" data-testid="my-links-view">
    <div class="ml-header">
      <div class="ml-title-row">
        <Link2 :size="18" class="ml-head-icon" aria-hidden="true" />
        <h2 class="ml-title">{{ t('myLinks') }}</h2>
      </div>

      <div class="ml-toolbar">
        <div class="ml-filters" role="tablist" :aria-label="t('myLinks')">
          <button
            v-for="tab in filterTabs"
            :key="tab.id"
            type="button"
            role="tab"
            class="ml-filter-pill"
            :class="{ 'ml-filter-pill--active': activeFilter === tab.id }"
            :aria-selected="activeFilter === tab.id"
            :data-testid="`my-links-filter-${tab.id}`"
            @click="activeFilter = tab.id"
          >
            {{ tab.label }}
          </button>
        </div>

        <div class="ml-search-wrap">
          <Search :size="15" class="ml-search-icon" aria-hidden="true" />
          <input
            v-model.trim="searchText"
            type="search"
            class="ml-search-input"
            :placeholder="t('myLinksSearchPlaceholder')"
            :aria-label="t('myLinksSearchPlaceholder')"
            data-testid="my-links-search"
          />
        </div>
      </div>
    </div>

    <div v-if="loading" class="ml-loading" data-testid="my-links-loading" aria-busy="true">
      <div v-for="n in 4" :key="n" class="ml-skeleton"></div>
    </div>

    <div v-else-if="loadError" class="ml-error" role="alert" data-testid="my-links-error">
      <span>{{ loadError }}</span>
      <button type="button" class="ml-btn-secondary" @click="load">{{ t('retry') }}</button>
    </div>

    <div v-else-if="!filteredItems.length" class="ml-empty" data-testid="my-links-empty">
      <Link2 :size="28" aria-hidden="true" />
      <p>{{ t('myLinksEmpty') }}</p>
    </div>

    <ul v-else class="ml-list" data-testid="my-links-list">
      <li
        v-for="item in filteredItems"
        :key="item.id"
        class="ml-card"
        :data-testid="`my-link-row-${item.id}`"
      >
        <div class="ml-card-main">
          <span class="ml-item-icon" aria-hidden="true">
            <component :is="iconFor(item)" :size="18" />
          </span>

          <div class="ml-item-info">
            <div class="ml-item-title-line">
              <strong class="ml-item-title" :title="item.title">{{ item.title }}</strong>
              <span v-if="item.itemCount !== null && item.itemCount !== undefined" class="ml-meta-chip">
                {{ t('myLinksItemCount').replace('{n}', String(item.itemCount)) }}
              </span>
              <span v-if="item.grantCount && item.grantCount > 0" class="ml-meta-chip">
                {{ t('myLinksGrantCount').replace('{n}', String(item.grantCount)) }}
              </span>
            </div>

            <div class="ml-badges">
              <span v-if="isYandexNative(item)" class="ml-badge ml-badge--yandex">
                <Cloud :size="12" aria-hidden="true" />
                yadi.sk
              </span>
              <span v-if="item.linkId || item.token" class="ml-badge" :class="item.authRequired ? 'ml-badge--auth' : 'ml-badge--public'">
                <UserCheck v-if="item.authRequired" :size="12" aria-hidden="true" />
                <Globe v-else :size="12" aria-hidden="true" />
                {{ item.authRequired ? t('shareLinkModeAuth') : t('shareLinkModePublic') }}
              </span>
              <span v-if="item.passwordEnabled" class="ml-badge ml-badge--warn">
                <Lock :size="12" aria-hidden="true" />
                {{ t('sharePasswordLabel') }}
              </span>
              <span v-if="item.expiresAt" class="ml-badge ml-badge--neutral">
                <Clock :size="12" aria-hidden="true" />
                {{ t('shareExpiryUntil').replace('{date}', formatDate(item.expiresAt)) }}
              </span>
              <span v-if="item.yandexPath" class="ml-path-hint" :title="item.yandexPath">
                {{ item.yandexPath }}
              </span>
            </div>
          </div>
        </div>

        <div class="ml-actions">
          <button
            v-if="copyTargetUrl(item)"
            type="button"
            class="ml-btn-secondary"
            :disabled="busyId === item.id"
            data-testid="my-link-copy-btn"
            @click="copyLink(item)"
          >
            <Check v-if="copiedId === item.id" :size="14" aria-hidden="true" />
            <Copy v-else :size="14" aria-hidden="true" />
            <span>{{ copiedId === item.id ? t('copied') : t('copyBtn') }}</span>
          </button>

          <button
            type="button"
            class="ml-btn-secondary"
            :disabled="busyId === item.id"
            data-testid="my-link-configure-btn"
            @click="emit('configure', item)"
          >
            <SlidersHorizontal :size="14" aria-hidden="true" />
            <span>{{ t('myLinksConfigure') }}</span>
          </button>

          <button
            v-if="item.linkId"
            type="button"
            class="ml-btn-secondary"
            :disabled="busyId === item.id"
            data-testid="my-link-reissue-btn"
            @click="reissueItem(item)"
          >
            <RefreshCw :size="14" aria-hidden="true" />
            <span>{{ t('shareReissueBtn') }}</span>
          </button>

          <button
            v-if="item.spaceKind === 'share_bundle'"
            type="button"
            class="ml-btn-secondary"
            :disabled="busyId === item.id"
            data-testid="my-link-save-album-btn"
            @click="saveAsAlbum(item)"
          >
            <FolderPlus :size="14" aria-hidden="true" />
            <span>{{ t('shareSaveAsAlbum') }}</span>
          </button>

          <button
            v-if="item.linkId || isYandexNative(item)"
            type="button"
            class="ml-btn-danger-ghost"
            :disabled="busyId === item.id"
            data-testid="my-link-revoke-btn"
            @click="revokeItem(item)"
          >
            <Trash2 :size="14" aria-hidden="true" />
            <span>{{ isYandexNative(item) && !item.linkId ? t('shareYandexNativeUnpublish') : t('myLinksRevoke') }}</span>
          </button>
        </div>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  Check,
  Clock,
  Cloud,
  Code,
  Copy,
  File,
  FileText,
  Folder,
  FolderPlus,
  Globe,
  Images,
  LayoutGrid,
  Link2,
  Lock,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  UserCheck,
} from '@lucide/vue';
import { buildFullShareUrl, sharesApi, type OutgoingShareItemDto } from '../../api/shares';
import { spacesApi, type SpaceDetails } from '../../api/spaces';
import { confirmDialog, promptDialog } from '../../composables/appDialog';
import { useI18n } from '../../composables/useI18n';

type FilterId = 'all' | 'links' | 'bundles' | 'yandex';

const emit = defineEmits<{
  configure: [item: OutgoingShareItemDto];
  'saved-as-album': [space: SpaceDetails];
  feedback: [kind: 'success' | 'error', message: string];
}>();

const { t, locale } = useI18n();

const items = ref<OutgoingShareItemDto[]>([]);
const loading = ref(false);
const loadError = ref('');
const activeFilter = ref<FilterId>('all');
const searchText = ref('');
const busyId = ref<string | null>(null);
const copiedId = ref<string | null>(null);
let copiedTimer: ReturnType<typeof setTimeout> | null = null;

const filterTabs = computed<Array<{ id: FilterId; label: string }>>(() => [
  { id: 'all', label: t('myLinksFilterAll') },
  { id: 'links', label: t('myLinksFilterLinks') },
  { id: 'bundles', label: t('myLinksFilterBundles') },
  { id: 'yandex', label: t('myLinksFilterYandex') },
]);

function isYandexNative(item: OutgoingShareItemDto): boolean {
  return Boolean(item.nativePubUrl) || item.kind === 'yandex_native';
}

function isYandexItem(item: OutgoingShareItemDto): boolean {
  return item.targetType === 'yandex_ref' || isYandexNative(item);
}

const filteredItems = computed(() => {
  const q = searchText.value.toLowerCase();
  return items.value.filter((item) => {
    if (activeFilter.value === 'links' && !item.linkId && !item.token) return false;
    if (activeFilter.value === 'bundles' && item.spaceKind !== 'share_bundle' && item.kind !== 'bundle' && item.kind !== 'share_bundle') return false;
    if (activeFilter.value === 'yandex' && !isYandexItem(item)) return false;
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q)
      || (item.yandexPath && item.yandexPath.toLowerCase().includes(q))
    );
  });
});

function iconFor(item: OutgoingShareItemDto) {
  switch (item.targetType) {
    case 'folder': return Folder;
    case 'text-document': return FileText;
    case 'html-document': return Code;
    case 'canvas':
    case 'interactive-template': return LayoutGrid;
    case 'space': return Images;
    case 'yandex_ref': return Cloud;
    default: return File;
  }
}

function copyTargetUrl(item: OutgoingShareItemDto): string {
  if (item.url) return buildFullShareUrl(item.url);
  if (item.token) return buildFullShareUrl(`/s/${item.token}`);
  if (item.nativePubUrl) return item.nativePubUrl;
  return '';
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(locale.value === 'ru' ? 'ru-RU' : 'en-US', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    const res = await sharesApi.outgoing();
    items.value = res?.items ?? [];
  } catch (err) {
    loadError.value = err instanceof Error && err.message ? err.message : t('myLinksLoadFailed');
  } finally {
    loading.value = false;
  }
}

async function copyLink(item: OutgoingShareItemDto) {
  const url = copyTargetUrl(item);
  if (!url) return;
  try {
    await navigator.clipboard?.writeText(url);
  } catch {
    // Clipboard unavailable
  }
  copiedId.value = item.id;
  emit('feedback', 'success', t('yandexLinkCopied'));
  if (copiedTimer) clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => {
    copiedId.value = null;
  }, 1600);
}

async function reissueItem(item: OutgoingShareItemDto) {
  if (!item.linkId) return;
  const ok = await confirmDialog({
    title: t('shareReissueConfirmTitle'),
    message: t('shareReissueConfirmMessage'),
    confirmLabel: t('shareReissueBtn'),
    cancelLabel: t('cancel'),
    danger: true,
  });
  if (!ok) return;
  busyId.value = item.id;
  try {
    await sharesApi.reissueLink(item.linkId);
    emit('feedback', 'success', t('myLinksReissued'));
    await load();
  } catch (err) {
    emit('feedback', 'error', err instanceof Error && err.message ? err.message : t('shareActionFailed'));
  } finally {
    busyId.value = null;
  }
}

async function revokeItem(item: OutgoingShareItemDto) {
  const onlyYandexNative = isYandexNative(item) && !item.linkId;
  const ok = await confirmDialog({
    title: onlyYandexNative
      ? t('shareYandexNativeUnpublishConfirm')
      : t('myLinksRevokeConfirmTitle').replace('{name}', item.title),
    message: onlyYandexNative ? undefined : t('myLinksRevokeConfirmMessage'),
    confirmLabel: onlyYandexNative ? t('shareYandexNativeUnpublish') : t('myLinksRevoke'),
    cancelLabel: t('cancel'),
    danger: true,
  });
  if (!ok) return;
  busyId.value = item.id;
  try {
    if (onlyYandexNative && item.yandexPath) {
      await sharesApi.unpublishYandexNative(item.yandexPath);
      emit('feedback', 'success', t('myLinksYandexUnpublished'));
    } else if (item.linkId) {
      await sharesApi.revokeLink(item.linkId);
      emit('feedback', 'success', t('myLinksRevoked'));
    }
    await load();
  } catch (err) {
    emit('feedback', 'error', err instanceof Error && err.message ? err.message : t('shareActionFailed'));
  } finally {
    busyId.value = null;
  }
}

async function saveAsAlbum(item: OutgoingShareItemDto) {
  const nextName = (await promptDialog({
    title: t('shareSaveAsAlbumTitle'),
    placeholder: t('shareSaveAsAlbumPlaceholder'),
    value: item.title,
    confirmLabel: t('save'),
    cancelLabel: t('cancel'),
  }))?.trim();
  if (!nextName) return;
  busyId.value = item.id;
  try {
    const updated = await spacesApi.update(item.targetId, { kind: 'album', name: nextName });
    emit('saved-as-album', updated);
    emit('feedback', 'success', t('myLinksSavedAsAlbum').replace('{name}', updated.name || nextName));
    await load();
  } catch (err) {
    emit('feedback', 'error', err instanceof Error && err.message ? err.message : t('shareActionFailed'));
  } finally {
    busyId.value = null;
  }
}

defineExpose({ reload: load });

onMounted(() => {
  void load();
});

onBeforeUnmount(() => {
  if (copiedTimer) clearTimeout(copiedTimer);
});
</script>

<style scoped>
.ml-section {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 4px 0 24px;
}

.ml-header {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ml-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ml-head-icon {
  color: var(--ui-glass-accent-text, var(--ui-brand));
}

.ml-title {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
  color: var(--ui-text);
}

.ml-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.ml-filters {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ml-filter-pill {
  min-height: 34px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--ui-border);
  background: var(--ui-surface-subtle);
  color: var(--ui-text-secondary);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.ml-filter-pill--active {
  border-color: var(--ui-glass-accent-border, var(--ui-brand));
  background: var(--ui-glass-accent-bg, var(--ui-brand-soft));
  color: var(--ui-glass-accent-text, var(--ui-brand-soft-on));
  font-weight: 600;
}

.ml-search-wrap {
  position: relative;
  min-width: 220px;
  flex: 0 1 300px;
}

.ml-search-icon {
  position: absolute;
  left: 10px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--ui-text-secondary);
  pointer-events: none;
}

.ml-search-input {
  box-sizing: border-box;
  width: 100%;
  min-height: 36px;
  padding: 0 12px 0 32px;
  border-radius: 10px;
  border: 1px solid var(--ui-border);
  background: var(--ui-surface-subtle);
  color: var(--ui-text);
  font: inherit;
  font-size: 13px;
}

.ml-loading {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ml-skeleton {
  height: 76px;
  border-radius: 14px;
  background: var(--ui-surface-subtle);
}

.ml-error,
.ml-empty {
  padding: 32px 20px;
  border-radius: 14px;
  border: 1px dashed var(--ui-border);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  text-align: center;
  color: var(--ui-text-secondary);
  font-size: 14px;
}

.ml-empty p {
  margin: 0;
}

.ml-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ml-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  padding: 14px 16px;
  border-radius: 14px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-card-bg, var(--ui-surface));
}

.ml-card-main {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  min-width: 0;
  flex: 1 1 280px;
}

.ml-item-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: var(--ui-surface-subtle);
  color: var(--ui-glass-accent-text, var(--ui-brand));
  flex-shrink: 0;
}

.ml-item-info {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  flex: 1;
}

.ml-item-title-line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.ml-item-title {
  font-size: 14.5px;
  font-weight: 650;
  color: var(--ui-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}

.ml-meta-chip {
  font-size: 12px;
  color: var(--ui-text-secondary);
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--ui-surface-subtle);
}

.ml-badges {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ml-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
}

.ml-badge--public {
  background: var(--ui-success-soft, var(--ui-brand-soft));
  color: var(--ui-success-foreground, var(--ui-brand-soft-on));
}

.ml-badge--auth {
  background: var(--ui-info-soft, var(--ui-surface-subtle));
  color: var(--ui-info-foreground, var(--ui-text));
}

.ml-badge--warn {
  background: var(--ui-warning-soft, var(--ui-surface-subtle));
  color: var(--ui-warning-foreground, var(--ui-text));
}

.ml-badge--yandex {
  background: var(--ui-brand-soft);
  color: var(--ui-brand-soft-on);
}

.ml-badge--neutral {
  background: var(--ui-surface-subtle);
  color: var(--ui-text-secondary);
}

.ml-path-hint {
  font-size: 12px;
  color: var(--ui-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 240px;
}

.ml-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ml-btn-secondary,
.ml-btn-danger-ghost {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 34px;
  padding: 0 11px;
  border-radius: 9px;
  font: inherit;
  font-size: 12.5px;
  font-weight: 550;
  cursor: pointer;
  white-space: nowrap;
}

.ml-btn-secondary {
  border: 1px solid var(--ui-border);
  background: var(--ui-surface-subtle);
  color: var(--ui-text);
}

.ml-btn-secondary:hover:not(:disabled) {
  background: var(--ui-glass-btn-hover, var(--ui-surface));
}

.ml-btn-danger-ghost {
  border: 1px solid var(--ui-danger);
  background: var(--ui-danger-soft);
  color: var(--ui-danger-foreground);
}

.ml-btn-secondary:disabled,
.ml-btn-danger-ghost:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.ml-section :is(button, input):focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}

@media (max-width: 640px) {
  .ml-search-wrap {
    flex: 1 1 100%;
  }

  .ml-btn-secondary,
  .ml-btn-danger-ghost,
  .ml-filter-pill,
  .ml-search-input {
    min-height: 44px;
  }
}
</style>
