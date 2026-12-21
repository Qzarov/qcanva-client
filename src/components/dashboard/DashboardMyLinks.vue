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

    <!-- Table view -->
    <div v-else-if="isTableMode" class="ml-table-shell" role="table" data-testid="my-links-table">
      <div class="ml-table-head" role="row">
        <span class="ml-th" role="columnheader">{{ t('explorerColName') }}</span>
        <span class="ml-th ml-col-hide-sm" role="columnheader">{{ t('explorerColType') }}</span>
        <span class="ml-th ml-col-hide-sm" role="columnheader">{{ accessColLabel }}</span>
        <span class="ml-th ml-col-hide-sm" role="columnheader">{{ detailsColLabel }}</span>
        <span class="ml-th ml-th-actions" role="columnheader">{{ actionsColLabel }}</span>
      </div>

      <div
        v-for="item in filteredItems"
        :key="item.id"
        class="ml-table-row"
        role="row"
        :data-testid="`my-link-row-${item.id}`"
      >
        <div class="ml-td ml-td-name" role="cell">
          <span class="ml-row-icon" aria-hidden="true">
            <component :is="iconFor(item)" :size="16" />
          </span>
          <div class="ml-td-name-stack">
            <strong class="ml-item-title" :title="item.title">{{ item.title }}</strong>
            <span v-if="item.yandexPath" class="ml-path-hint" :title="item.yandexPath">{{ item.yandexPath }}</span>
          </div>
        </div>

        <div class="ml-td ml-td-muted ml-col-hide-sm" role="cell">
          {{ targetTypeLabel(item) }}
        </div>

        <div class="ml-td ml-col-hide-sm" role="cell">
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
            <span v-if="item.passwordEnabled" class="ml-badge ml-badge--warn" :title="t('sharePasswordLabel')">
              <Lock :size="12" aria-hidden="true" />
            </span>
            <span v-if="item.expiresAt" class="ml-badge ml-badge--neutral" :title="t('shareExpiryUntil').replace('{date}', formatDate(item.expiresAt))">
              <Clock :size="12" aria-hidden="true" />
              {{ formatDate(item.expiresAt) }}
            </span>
          </div>
        </div>

        <div class="ml-td ml-td-muted ml-td-num ml-col-hide-sm" role="cell">
          <span v-if="item.itemCount !== null && item.itemCount !== undefined">
            {{ t('myLinksItemCount').replace('{n}', String(item.itemCount)) }}
          </span>
          <span v-else-if="item.createdAt">{{ formatDate(item.createdAt) }}</span>
          <span v-else>—</span>
        </div>

        <div class="ml-td ml-td-actions" role="cell">
          <button
            v-if="copyTargetUrl(item)"
            type="button"
            class="ml-btn-secondary ml-btn-compact"
            :disabled="busyId === item.id"
            :title="copiedId === item.id ? t('copied') : t('copyBtn')"
            data-testid="my-link-copy-btn"
            @click="copyLink(item)"
          >
            <Check v-if="copiedId === item.id" :size="14" aria-hidden="true" />
            <Copy v-else :size="14" aria-hidden="true" />
            <span>{{ copiedId === item.id ? t('copied') : t('copyBtn') }}</span>
          </button>

          <button
            type="button"
            class="ml-btn-secondary ml-btn-compact"
            :disabled="busyId === item.id"
            :title="t('fileProperties')"
            data-testid="my-link-properties-btn"
            @click="openProperties(item)"
          >
            <Info :size="14" aria-hidden="true" />
            <span>{{ t('fileProperties') }}</span>
          </button>

          <button
            v-if="item.linkId || isYandexNative(item)"
            type="button"
            class="ml-btn-danger-ghost ml-btn-compact"
            :disabled="busyId === item.id"
            :title="revokeLabel(item)"
            data-testid="my-link-revoke-btn"
            @click="revokeItem(item)"
          >
            <Trash2 :size="14" aria-hidden="true" />
            <span>{{ revokeLabel(item) }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Grid view -->
    <ul v-else class="ml-grid" data-testid="my-links-grid">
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
            </div>

            <div class="ml-item-subline">
              <span class="ml-meta-chip">{{ targetTypeLabel(item) }}</span>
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
            :title="copiedId === item.id ? t('copied') : t('copyBtn')"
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
            :title="t('fileProperties')"
            data-testid="my-link-properties-btn"
            @click="openProperties(item)"
          >
            <Info :size="14" aria-hidden="true" />
            <span>{{ t('fileProperties') }}</span>
          </button>

          <button
            v-if="item.linkId || isYandexNative(item)"
            type="button"
            class="ml-btn-danger-ghost"
            :disabled="busyId === item.id"
            :title="revokeLabel(item)"
            data-testid="my-link-revoke-btn"
            @click="revokeItem(item)"
          >
            <Trash2 :size="14" aria-hidden="true" />
            <span>{{ revokeLabel(item) }}</span>
          </button>
        </div>
      </li>
    </ul>

    <!-- Read-only Link Properties Modal (GalleryUploadFolderPicker aesthetic) -->
    <Teleport to="body">
      <div
        v-if="propertiesItem"
        class="ml-prop-backdrop"
        data-testid="my-link-properties-modal"
        @click.self="closeProperties"
        @keydown.esc.stop.prevent="closeProperties"
      >
        <div
          ref="propertiesDialogEl"
          class="ml-prop-dialog"
          role="dialog"
          aria-modal="true"
          tabindex="-1"
          :aria-label="propertiesModalTitle"
        >
          <header class="ml-prop-head">
            <div class="ml-prop-head-title">
              <span class="ml-prop-head-icon" aria-hidden="true">
                <component :is="iconFor(propertiesItem)" :size="18" />
              </span>
              <div class="ml-prop-head-text">
                <h2 class="ml-prop-title">{{ propertiesModalTitle }}</h2>
                <p class="ml-prop-subtitle" :title="propertiesItem.title">{{ propertiesItem.title }}</p>
              </div>
            </div>
            <button
              type="button"
              class="ml-prop-close"
              :aria-label="t('close')"
              data-testid="my-link-properties-close"
              @click="closeProperties"
            >
              <X :size="18" aria-hidden="true" />
            </button>
          </header>

          <div class="ml-prop-body">
            <div class="ml-prop-section-label">{{ metadataSectionLabel }}</div>
            <dl class="ml-prop-dl">
              <div class="ml-prop-meta-row">
                <dt>{{ t('explorerColType') }}</dt>
                <dd data-testid="my-link-prop-type">{{ targetTypeLabel(propertiesItem) }}</dd>
              </div>
              <div class="ml-prop-meta-row">
                <dt>{{ accessModeLabel }}</dt>
                <dd data-testid="my-link-prop-access">{{ accessModeText(propertiesItem) }}</dd>
              </div>
              <div class="ml-prop-meta-row">
                <dt>{{ t('sharePasswordLabel') }}</dt>
                <dd data-testid="my-link-prop-password">{{ propertiesItem.passwordEnabled ? yesLabel : noLabel }}</dd>
              </div>
              <div class="ml-prop-meta-row">
                <dt>{{ expiryLabel }}</dt>
                <dd data-testid="my-link-prop-expiry">
                  {{ propertiesItem.expiresAt ? formatDate(propertiesItem.expiresAt) : noExpiryLabel }}
                </dd>
              </div>
              <div class="ml-prop-meta-row">
                <dt>{{ invitedCountLabel }}</dt>
                <dd data-testid="my-link-prop-grants">{{ propertiesItem.grantCount ?? 0 }}</dd>
              </div>
              <div class="ml-prop-meta-row">
                <dt>{{ createdAtLabel }}</dt>
                <dd data-testid="my-link-prop-created">
                  {{ propertiesItem.createdAt ? formatDateTime(propertiesItem.createdAt) : '—' }}
                </dd>
              </div>
              <div v-if="copyTargetUrl(propertiesItem)" class="ml-prop-meta-row ml-prop-meta-row--stack">
                <dt>{{ urlLabel }}</dt>
                <dd>
                  <code class="ml-prop-url" data-testid="my-link-properties-url">{{ copyTargetUrl(propertiesItem) }}</code>
                </dd>
              </div>
            </dl>

            <div class="ml-prop-section-label ml-prop-section-divider">
              <span>{{ sharedObjectsLabel }}</span>
              <span v-if="propertiesItemsRes" class="ml-prop-count-pill">{{ propertiesItemsRes.totalCount }}</span>
            </div>

            <div v-if="propertiesLoading" class="ml-prop-state" data-testid="my-link-properties-items-loading" aria-busy="true">
              <div v-for="n in 3" :key="n" class="ml-prop-item-skeleton"></div>
            </div>

            <div v-else-if="propertiesError" class="ml-prop-state ml-prop-state--error" role="alert" data-testid="my-link-properties-items-error">
              <span>{{ propertiesError }}</span>
              <button type="button" class="ml-prop-btn" @click="reloadPropertiesItems">{{ t('retry') }}</button>
            </div>

            <div v-else-if="!propertiesItemsList.length" class="ml-prop-state ml-prop-state--empty" data-testid="my-link-properties-items-empty">
              {{ noSharedObjectsLabel }}
            </div>

            <ul v-else class="ml-prop-items" data-testid="my-link-properties-items-list">
              <li
                v-for="obj in propertiesItemsList"
                :key="`${obj.origin}:${obj.kind}:${obj.id}:${obj.path || ''}`"
                class="ml-prop-item"
                data-testid="my-link-properties-item"
              >
                <span class="ml-prop-item-icon" aria-hidden="true">
                  <component :is="containedItemIcon(obj)" :size="16" />
                </span>
                <div class="ml-prop-item-main">
                  <span class="ml-prop-item-name" :title="obj.name">{{ obj.name }}</span>
                  <span v-if="obj.path" class="ml-prop-item-path" :title="obj.path">{{ obj.path }}</span>
                </div>
                <div class="ml-prop-item-meta">
                  <span v-if="obj.origin === 'yandex'" class="ml-prop-origin-pill">{{ t('yandexDisk') }}</span>
                  <span v-if="obj.sizeBytes !== null && obj.sizeBytes !== undefined" class="ml-prop-item-size">
                    {{ formatFileSize(obj.sizeBytes) }}
                  </span>
                </div>
              </li>
            </ul>
          </div>

          <footer class="ml-prop-foot">
            <button
              type="button"
              class="ml-prop-btn"
              data-testid="my-link-properties-close-btn"
              @click="closeProperties"
            >
              {{ t('close') }}
            </button>
          </footer>
        </div>
      </div>
    </Teleport>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  Check,
  Clock,
  Cloud,
  Code,
  Copy,
  File,
  FileText,
  Folder,
  Gift,
  Globe,
  Image as ImageIcon,
  Images,
  Info,
  LayoutGrid,
  Link2,
  Lock,
  Table2,
  Trash2,
  UserCheck,
  Video,
  X,
} from '@lucide/vue';
import { formatFileSize } from '../../api/drive';
import {
  buildFullShareUrl,
  sharesApi,
  type OutgoingShareContainedItemDto,
  type OutgoingShareItemDto,
  type OutgoingShareItemsResponseDto,
} from '../../api/shares';
import { confirmDialog } from '../../composables/appDialog';
import { useI18n } from '../../composables/useI18n';
import { isPictureFile, isVideoFile } from '../../dashboard/thumb-kinds';

type FilterId = 'all' | 'links' | 'bundles' | 'yandex';

const props = withDefaults(defineProps<{
  viewMode?: 'grid' | 'table' | 'list';
  searchQuery?: string;
}>(), {
  viewMode: 'grid',
  searchQuery: '',
});

const emit = defineEmits<{
  feedback: [kind: 'success' | 'error', message: string];
}>();

const { t, locale } = useI18n();

const isTableMode = computed(() => props.viewMode === 'table' || props.viewMode === 'list');
const isRu = computed(() => locale.value === 'ru');

// New localized strings (listed for i18n key consolidation in useI18n.ts)
const accessColLabel = computed(() => (isRu.value ? 'Доступ' : 'Access'));
const detailsColLabel = computed(() => (isRu.value ? 'Состав / Дата' : 'Items / Date'));
const actionsColLabel = computed(() => (isRu.value ? 'Действия' : 'Actions'));
const propertiesModalTitle = computed(() => (isRu.value ? 'Свойства ссылки' : 'Link properties'));
const metadataSectionLabel = computed(() => (isRu.value ? 'Параметры ссылки' : 'Link details'));
const accessModeLabel = computed(() => (isRu.value ? 'Режим доступа' : 'Access mode'));
const yesLabel = computed(() => (isRu.value ? 'Включён' : 'Enabled'));
const noLabel = computed(() => (isRu.value ? 'Нет' : 'None'));
const expiryLabel = computed(() => (isRu.value ? 'Срок действия' : 'Expiration'));
const noExpiryLabel = computed(() => (isRu.value ? 'Бессрочная' : 'No expiration'));
const invitedCountLabel = computed(() => (isRu.value ? 'Приглашённых' : 'Invited users'));
const createdAtLabel = computed(() => (isRu.value ? 'Дата создания' : 'Created'));
const urlLabel = computed(() => (isRu.value ? 'Ссылка' : 'Link URL'));
const sharedObjectsLabel = computed(() => (isRu.value ? 'Объекты по ссылке' : 'Shared items'));
const noSharedObjectsLabel = computed(() => (isRu.value ? 'Объекты не найдены.' : 'No shared items found.'));
const loadItemsFailedLabel = computed(() => (isRu.value ? 'Не удалось загрузить список объектов' : 'Failed to load shared items'));

const items = ref<OutgoingShareItemDto[]>([]);
const loading = ref(false);
const loadError = ref('');
const activeFilter = ref<FilterId>('all');
const busyId = ref<string | null>(null);
const copiedId = ref<string | null>(null);
let copiedTimer: ReturnType<typeof setTimeout> | null = null;

// Read-only properties modal state
const propertiesItem = ref<OutgoingShareItemDto | null>(null);
const propertiesItemsRes = ref<OutgoingShareItemsResponseDto | null>(null);
const propertiesLoading = ref(false);
const propertiesError = ref('');
const propertiesDialogEl = ref<HTMLElement | null>(null);
let propertiesRequestSeq = 0;
let previouslyFocused: HTMLElement | null = null;

const propertiesItemsList = computed<OutgoingShareContainedItemDto[]>(() => propertiesItemsRes.value?.items ?? []);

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
  const q = (props.searchQuery || '').trim().toLowerCase();
  return items.value.filter((item) => {
    // Defense-in-depth (#20.1): never show regular albums in «Мои ссылки»
    if (item.spaceKind === 'album') return false;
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

function containedItemIcon(obj: OutgoingShareContainedItemDto) {
  switch (obj.kind) {
    case 'folder': return Folder;
    case 'text-document': return FileText;
    case 'html-document': return Code;
    case 'sheet': return Table2;
    case 'wishlist': return Gift;
    case 'canvas':
    case 'board':
    case 'interactive-template': return LayoutGrid;
    default:
      if (isVideoFile({ name: obj.name, mime: obj.mime ?? undefined })) return Video;
      if (isPictureFile({ name: obj.name, mime: obj.mime ?? undefined })) return ImageIcon;
      return File;
  }
}

function targetTypeLabel(item: OutgoingShareItemDto): string {
  if (item.spaceKind === 'share_bundle' || item.kind === 'bundle' || item.kind === 'share_bundle') {
    return isRu.value ? 'Подборка' : 'Bundle';
  }
  switch (item.targetType) {
    case 'folder': return t('group');
    case 'text-document': return t('document');
    case 'html-document': return 'HTML';
    case 'canvas': return t('canvas');
    case 'interactive-template': return t('interactiveTemplate');
    case 'yandex_ref': return t('yandexDisk');
    case 'space': return isRu.value ? 'Подборка' : 'Bundle';
    default: return t('driveFile');
  }
}

function accessModeText(item: OutgoingShareItemDto): string {
  const parts: string[] = [];
  if (item.linkId || item.token) {
    parts.push(item.authRequired ? t('shareLinkModeAuth') : t('shareLinkModePublic'));
  }
  if (isYandexNative(item)) {
    parts.push('yadi.sk');
  }
  return parts.join(' · ') || '—';
}

function revokeLabel(item: OutgoingShareItemDto): string {
  return isYandexNative(item) && !item.linkId ? t('shareYandexNativeUnpublish') : t('myLinksRevoke');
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

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString(locale.value === 'ru' ? 'ru-RU' : 'en-US', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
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
    items.value = (res?.items ?? []).filter((item) => item.spaceKind !== 'album');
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

async function fetchPropertiesItems(item: OutgoingShareItemDto) {
  const reqId = ++propertiesRequestSeq;
  propertiesLoading.value = true;
  propertiesError.value = '';
  propertiesItemsRes.value = null;
  try {
    const res = await sharesApi.outgoingItems(item.targetType, item.targetId);
    if (reqId !== propertiesRequestSeq) return;
    propertiesItemsRes.value = res;
  } catch (err) {
    if (reqId !== propertiesRequestSeq) return;
    propertiesError.value = err instanceof Error && err.message ? err.message : loadItemsFailedLabel.value;
  } finally {
    if (reqId === propertiesRequestSeq) {
      propertiesLoading.value = false;
    }
  }
}

function onModalWindowKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && propertiesItem.value) {
    event.preventDefault();
    event.stopPropagation();
    closeProperties();
  }
}

function openProperties(item: OutgoingShareItemDto) {
  previouslyFocused = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
  propertiesItem.value = item;
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onModalWindowKeydown, true);
  }
  void fetchPropertiesItems(item);
  void nextTick(() => {
    propertiesDialogEl.value?.focus?.();
  });
}

function reloadPropertiesItems() {
  if (propertiesItem.value) {
    void fetchPropertiesItems(propertiesItem.value);
  }
}

function closeProperties() {
  propertiesRequestSeq += 1;
  propertiesItem.value = null;
  propertiesItemsRes.value = null;
  propertiesLoading.value = false;
  propertiesError.value = '';
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onModalWindowKeydown, true);
  }
  if (previouslyFocused && typeof previouslyFocused.focus === 'function' && document.contains(previouslyFocused)) {
    previouslyFocused.focus();
  }
  previouslyFocused = null;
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
    if (propertiesItem.value?.id === item.id) {
      closeProperties();
    }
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
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onModalWindowKeydown, true);
  }
});
</script>

<style scoped>
.ml-section {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 4px 0 24px;
  min-width: 0;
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

/* Grid view */
.ml-grid {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(310px, 1fr));
  gap: 12px;
}

.ml-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 14px;
  padding: 14px 16px;
  border-radius: 14px;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  background: var(--ui-glass-tint), var(--ui-glass-card-bg, var(--ui-surface));
  box-shadow: var(--ui-glass-card-shadow, none);
  min-width: 0;
}

.ml-card-main {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  min-width: 0;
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
  min-width: 0;
}

.ml-item-subline {
  display: flex;
  align-items: center;
  gap: 6px;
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
  padding-top: 10px;
  border-top: 1px solid var(--ui-border);
}

/* Table view (aligned with ExplorerTableView design tokens) */
.ml-table-shell {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: thin;
  border-radius: 13px;
  background: var(--ui-glass-tint), var(--ui-glass-card-bg, var(--ui-surface-subtle));
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  box-shadow: var(--ui-glass-card-shadow, none);
  padding: 6px 8px 10px;
}

.ml-table-head,
.ml-table-row {
  display: grid;
  grid-template-columns: minmax(170px, 2.2fr) minmax(90px, 0.8fr) minmax(140px, 1.3fr) minmax(100px, 0.9fr) minmax(240px, auto);
  min-width: 720px;
  box-sizing: border-box;
  align-items: center;
  gap: 10px;
  padding: 0 8px;
}

.ml-table-head {
  height: 32px;
  border-bottom: 1px solid var(--ui-glass-border, var(--ui-border));
  color: var(--explorer-muted, var(--ui-text-muted));
  font-size: 11.5px;
  font-weight: 500;
  user-select: none;
}

.ml-th-actions {
  text-align: right;
}

.ml-table-row {
  min-height: 44px;
  padding-top: 5px;
  padding-bottom: 5px;
  border-radius: 8px;
  color: var(--ui-text);
  font-size: 12.5px;
  transition: background-color 0.08s ease;
}

.ml-table-row:hover {
  background: var(--ui-glass-btn-hover, var(--ui-surface-subtle));
}

.ml-td {
  min-width: 0;
}

.ml-td-name {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ml-td-name-stack {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.ml-row-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  color: var(--ui-glass-accent-text, var(--ui-text-secondary));
}

.ml-td-muted {
  color: var(--ui-text-secondary);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ml-td-num {
  font-variant-numeric: tabular-nums;
}

.ml-td-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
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

.ml-btn-compact {
  min-height: 30px;
  padding: 0 9px;
  font-size: 12px;
}

.ml-btn-secondary {
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-btn-bg, var(--ui-surface-subtle));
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

/* Read-only Properties Modal (GalleryUploadFolderPicker aesthetic) */
.ml-prop-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1100;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: var(--ui-modal-scrim, rgba(6, 10, 8, 0.62));
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

.ml-prop-dialog {
  width: 100%;
  max-width: 520px;
  max-height: 82vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 16px;
  background: var(--ui-glass-tint), var(--ui-surface-solid);
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  box-shadow: var(--ui-shadow);
  color: var(--ui-text);
  outline: none;
}

.ml-prop-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px 12px 18px;
  border-bottom: 1px solid var(--ui-border);
}

.ml-prop-head-title {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.ml-prop-head-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: var(--ui-surface-subtle);
  color: var(--ui-glass-accent-text, var(--ui-brand));
  flex: none;
}

.ml-prop-head-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.ml-prop-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.25;
}

.ml-prop-subtitle {
  margin: 2px 0 0;
  font-size: 12.5px;
  color: var(--ui-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ml-prop-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--ui-text-muted);
  cursor: pointer;
  flex: none;
}

.ml-prop-close:hover {
  background: var(--ui-glass-btn-hover, var(--ui-surface-subtle));
  color: var(--ui-text);
}

.ml-prop-body {
  flex: 1;
  min-height: 180px;
  overflow-y: auto;
  padding: 12px 16px 16px;
}

.ml-prop-section-label {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 2px 2px 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ui-text-secondary, var(--ui-text-muted));
}

.ml-prop-section-divider {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--ui-border);
}

.ml-prop-count-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--ui-surface-subtle);
  color: var(--ui-text);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}

.ml-prop-dl {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ml-prop-meta-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 5px 8px;
  border-radius: 8px;
  background: var(--ui-surface-subtle);
  font-size: 13px;
}

.ml-prop-meta-row--stack {
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
}

.ml-prop-meta-row dt {
  color: var(--ui-text-secondary);
  flex: none;
}

.ml-prop-meta-row dd {
  margin: 0;
  color: var(--ui-text);
  font-weight: 500;
  text-align: right;
  min-width: 0;
  overflow-wrap: anywhere;
}

.ml-prop-meta-row--stack dd {
  text-align: left;
}

.ml-prop-url {
  display: block;
  padding: 6px 8px;
  border-radius: 7px;
  border: 1px solid var(--ui-border);
  background: var(--ui-surface-solid);
  color: var(--ui-text);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  line-height: 1.4;
  word-break: break-all;
  user-select: all;
}

.ml-prop-state {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 4px;
  font-size: 13px;
  color: var(--ui-text-secondary);
}

.ml-prop-state--error {
  align-items: flex-start;
  color: var(--ui-danger-foreground);
}

.ml-prop-state--empty {
  text-align: center;
  padding: 18px 8px;
}

.ml-prop-item-skeleton {
  height: 36px;
  border-radius: 9px;
  background: var(--ui-surface-subtle);
}

.ml-prop-items {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ml-prop-item {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 36px;
  padding: 6px 8px;
  border-radius: 9px;
  font-size: 13px;
}

.ml-prop-item:hover {
  background: var(--ui-glass-btn-hover, var(--ui-surface-subtle));
}

.ml-prop-item-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  color: var(--ui-text-secondary);
}

.ml-prop-item-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.ml-prop-item-name {
  color: var(--ui-text);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ml-prop-item-path {
  font-size: 11.5px;
  color: var(--ui-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ml-prop-item-meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

.ml-prop-origin-pill {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--ui-brand-soft);
  color: var(--ui-brand-soft-on);
}

.ml-prop-item-size {
  font-size: 12px;
  color: var(--ui-text-secondary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.ml-prop-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid var(--ui-border);
}

.ml-prop-btn {
  padding: 8px 14px;
  border-radius: 9px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-btn-bg, var(--ui-surface-subtle));
  color: var(--ui-text);
  font: inherit;
  font-size: 13.5px;
  cursor: pointer;
}

.ml-prop-btn:hover {
  background: var(--ui-glass-btn-hover, var(--ui-surface));
}

.ml-prop-close:focus-visible,
.ml-prop-btn:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}

@media (max-width: 640px) {
  .ml-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .ml-btn-secondary,
  .ml-btn-danger-ghost,
  .ml-filter-pill {
    min-height: 44px;
  }

  .ml-prop-foot {
    padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px));
  }
}

@media (prefers-reduced-motion: reduce) {
  .ml-table-row,
  .ml-prop-item,
  .ml-prop-btn,
  .ml-prop-close {
    transition: none;
  }
}
</style>
