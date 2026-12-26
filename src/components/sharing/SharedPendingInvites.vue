<template>
  <section
    v-if="items.length"
    class="spi-section"
    :class="{ 'is-collapsed': collapsible && collapsed, 'spi-section--embedded': !collapsible }"
    data-shared-pending-section
  >
    <div
      v-if="collapsible"
      class="spi-head"
      role="button"
      tabindex="0"
      :aria-expanded="!collapsed"
      data-shared-pending-toggle
      @click="collapsed = !collapsed"
      @keydown.enter.prevent="collapsed = !collapsed"
      @keydown.space.prevent="collapsed = !collapsed"
    >
      <div class="spi-head-left">
        <ChevronDown :size="15" class="spi-chevron" aria-hidden="true" />
        <h3 class="spi-title">{{ heading || t('sharedPendingHeading') }}</h3>
        <span class="spi-count" data-shared-pending-count>{{ items.length }}</span>
      </div>
      <button
        type="button"
        class="spi-hide-all"
        :disabled="busyAll"
        data-shared-pending-hide-all
        @click.stop="declineAll"
      >
        {{ t('sharedPendingHideAll') }}
      </button>
    </div>

    <div class="spi-body-grid">
      <div class="spi-body-inner">
        <div class="spi-content">
          <ExplorerTableView
            v-if="viewMode === 'table'"
            :rows="tableRows"
            :show-row-menu-button="false"
            :hide-source="!showCol('owner')"
            :hide-albums="!showCol('album')"
            :show-role="showCol('role')"
            :hide-type="!showCol('type')"
            :hide-modified="!showCol('date')"
            :hide-size="!showCol('size')"
            :source-heading="t('sharedOwnerColumn')"
            :single-click-open="true"
            data-shared-pending-table
            @open="onTableOpen"
            @row-pointerenter="(row, el, ev) => onItemEnter(row.raw as IncomingShareItem, el, ev)"
            @row-pointermove="(_row, el, ev) => onItemMove(el, ev)"
            @row-pointerleave="onItemLeave"
          >
            <template #source="{ row }">
              <AuthorContactPopover
                v-if="ownerPerson(row.raw as IncomingShareItem)"
                :person="ownerPerson(row.raw as IncomingShareItem)!"
                :show-filter="showAuthorFilter"
                @filter-owner="emit('filter-owner', $event)"
              />
              <span v-else>—</span>
            </template>

            <template #row-actions="{ row }">
              <div class="spi-row-actions">
                <div class="spi-split spi-split--compact">
                  <button
                    type="button"
                    class="spi-split-main"
                    :disabled="busyKeys.has((row.raw as IncomingShareItem).key)"
                    :data-pending-accept="(row.raw as IncomingShareItem).key"
                    @click.stop="onAcceptClick(row.raw as IncomingShareItem, $event)"
                    @pointerenter="onSplitPointerEnter(row.raw as IncomingShareItem, $event)"
                    @pointerleave="onSplitPointerLeave($event)"
                  >
                    <Plus :size="13" aria-hidden="true" />
                    <span>{{ t('sharedPendingAddShort') }}</span>
                  </button>
                  <button
                    type="button"
                    class="spi-split-caret"
                    :aria-label="t('sharedPendingAlbumsPick')"
                    :disabled="busyKeys.has((row.raw as IncomingShareItem).key)"
                    :data-pending-albums="(row.raw as IncomingShareItem).key"
                    @click.stop="openAlbumPicker(row.raw as IncomingShareItem, $event.currentTarget as HTMLElement)"
                    @pointerenter="onSplitPointerEnter(row.raw as IncomingShareItem, $event)"
                    @pointerleave="onSplitPointerLeave($event)"
                  >
                    <ChevronDown :size="13" aria-hidden="true" />
                  </button>
                </div>
                <button
                  type="button"
                  class="spi-decline-btn"
                  :aria-label="t('sharedPendingHide')"
                  :title="t('sharedPendingHide')"
                  :disabled="busyKeys.has((row.raw as IncomingShareItem).key)"
                  :data-pending-decline="(row.raw as IncomingShareItem).key"
                  @click.stop="decline(row.raw as IncomingShareItem)"
                >
                  <X :size="14" aria-hidden="true" />
                </button>
              </div>
            </template>
          </ExplorerTableView>

          <TransitionGroup
            v-else
            tag="div"
            name="invite-flip"
            class="dash-grid spi-grid"
            data-shared-pending-grid
          >
            <article
              v-for="item in items"
              :key="item.key"
              class="canvas-card spi-card"
              tabindex="0"
              role="link"
              :data-pending-item="item.key"
              @click="openItem(item)"
              @keydown.enter.prevent="openItem(item)"
              @pointerenter="onItemEnter(item, $event.currentTarget as Element, $event)"
              @pointermove="onItemMove($event.currentTarget as Element, $event)"
              @pointerleave="onItemLeave"
              @pointerdown="onItemLeave"
            >
              <div class="shared-thumb spi-thumb">
                <img v-if="item.previewUrl" :src="item.previewUrl" alt="" loading="lazy" />
                <ResourceIcon v-else :kind="item.kind" :size="30" />
              </div>

              <div class="card-title card-title-with-icon spi-card-title">
                <ResourceIcon :kind="item.kind" :size="16" />
                <span class="card-title-text" :title="item.title">{{ item.title }}</span>
              </div>

              <div class="spi-meta" data-pending-meta>
                <span v-if="showCol('owner') && ownerPerson(item)" class="spi-meta-owner">
                  <span class="spi-meta-prefix">{{ t('sharedFromOwner') }}</span>
                  <AuthorContactPopover
                    :person="ownerPerson(item)!"
                    :show-filter="showAuthorFilter"
                    @filter-owner="emit('filter-owner', $event)"
                  />
                </span>
                <span v-if="showCol('role')" class="spi-badge">{{ roleLabel(item.role) }}</span>
                <span v-if="showCol('type')" class="spi-badge">{{ typeLabel(item) }}</span>
                <span v-if="showCol('date') && formatDate(item)" class="spi-badge">{{ formatDate(item) }}</span>
                <span v-if="showCol('size') && item.sizeBytes" class="spi-badge">{{ formatFileSize(item.sizeBytes) }}</span>
              </div>

              <div class="spi-actions" @click.stop>
                <div class="spi-split">
                  <button
                    type="button"
                    class="spi-split-main"
                    :disabled="busyKeys.has(item.key)"
                    :data-pending-accept="item.key"
                    @click.stop="onAcceptClick(item, $event)"
                    @pointerenter="onSplitPointerEnter(item, $event)"
                    @pointerleave="onSplitPointerLeave($event)"
                  >
                    <Plus :size="14" aria-hidden="true" />
                    <span>{{ t('sharedPendingAdd') }}</span>
                  </button>
                  <button
                    type="button"
                    class="spi-split-caret"
                    :aria-label="t('sharedPendingAlbumsPick')"
                    :disabled="busyKeys.has(item.key)"
                    :data-pending-albums="item.key"
                    @click.stop="openAlbumPicker(item, $event.currentTarget as HTMLElement)"
                    @pointerenter="onSplitPointerEnter(item, $event)"
                    @pointerleave="onSplitPointerLeave($event)"
                  >
                    <ChevronDown :size="13" aria-hidden="true" />
                  </button>
                </div>
                <button
                  type="button"
                  class="spi-decline-btn"
                  :aria-label="t('sharedPendingHide')"
                  :title="t('sharedPendingHide')"
                  :disabled="busyKeys.has(item.key)"
                  :data-pending-decline="item.key"
                  @click.stop="decline(item)"
                >
                  <X :size="15" aria-hidden="true" />
                </button>
              </div>
            </article>
          </TransitionGroup>
        </div>
      </div>
    </div>

    <!-- Desktop hover-dwell / caret album checklist popover (stays open on clicks) -->
    <Teleport to="body">
      <div
        v-if="pickerItem && !isSheetMode"
        ref="pickerEl"
        class="spi-album-pop"
        role="menu"
        :aria-label="t('saveSharedWhere')"
        :style="pickerStyle"
        data-floating-popup
        data-pending-album-popover
        @click.stop
        @pointerenter="onPickerPointerEnter"
        @pointerleave="onPickerPointerLeave"
        @keydown.esc.prevent.stop="closePicker()"
      >
        <div class="spi-album-pop-head">{{ t('saveSharedWhere') }}</div>
        <SaveSharedChecklist
          :in-shared-with-me="true"
          :album-ids="pickerAlbumIds"
          :albums="albumOptions"
          :saved="false"
          @toggle-shared="acceptFromPicker()"
          @toggle-album="togglePickerAlbum"
          @create-album="createAndSelectAlbum"
        />
        <button
          type="button"
          class="spi-album-confirm"
          :disabled="busyKeys.has(pickerItem.key)"
          data-pending-album-confirm
          @click="acceptFromPicker()"
        >
          <Check :size="14" aria-hidden="true" />
          <span>{{ t('sharedPendingAdd') }}</span>
        </button>
      </div>
    </Teleport>

    <!-- Mobile (pointer: coarse) M2 album bottom sheet using UiModal -->
    <UiModal
      v-if="sheetItem && isSheetMode"
      class="spi-sheet"
      :label="t('sharedPendingAlbumsPick')"
      teleport
      @close="closeSheet()"
    >
      <div class="spi-sheet-head">
        <span class="spi-sheet-badge" aria-hidden="true"><Check :size="16" /></span>
        <strong class="spi-sheet-title">{{ sheetItem.title }}</strong>
      </div>
      <SaveSharedChecklist
        :in-shared-with-me="true"
        :album-ids="pickerAlbumIds"
        :albums="albumOptions"
        :saved="false"
        touch
        @toggle-shared="acceptFromSheet()"
        @toggle-album="togglePickerAlbum"
        @create-album="createAndSelectAlbum"
      />
      <button
        type="button"
        class="spi-album-confirm spi-album-confirm--touch"
        :disabled="busyKeys.has(sheetItem.key)"
        data-pending-sheet-confirm
        @click="acceptFromSheet()"
      >
        <Check :size="15" aria-hidden="true" />
        <span>{{ t('sharedPendingAdd') }}</span>
      </button>
    </UiModal>

    <SharedHoverTooltip ref="tooltipRef" />
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import * as VueRouter from 'vue-router';
import { Check, ChevronDown, Plus, X } from '@lucide/vue';
import { formatFileSize } from '../../api/drive';
import { sharedMountsApi, type IncomingShareItem } from '../../api/sharedMounts';
import { spacesApi } from '../../api/spaces';
import { COARSE_POINTER, LAYOUT, useMediaQuery } from '../../composables/layoutMedia';
import { offerContact } from '../../composables/contactOffer';
import { useI18n } from '../../composables/useI18n';
import { feedTypeOf, type SharedBadgeKey } from '../../composables/useSharedView';
import { useSpaces } from '../../composables/useSpaces';
import { useToast } from '../../composables/useToast';
import { formatFileDateTime } from '../../dashboard/file-info';
import { formatDisplayName, formatPublicHandle, sanitizeInternalRoute } from '../../notifications/handleDisplay';
import { notifyIncomingMutated } from '../../notifications/useNotifications';
import { isPointerAllowedForElement } from '../../ui/topLayerGuard';
import ExplorerTableView, { type ExplorerTableRow } from '../dashboard/ExplorerTableView.vue';
import ResourceIcon from '../ResourceIcon.vue';
import UiModal from '../ui/UiModal.vue';
import AuthorContactPopover, { type AuthorContactPerson } from './AuthorContactPopover.vue';
import SaveSharedChecklist from './SaveSharedChecklist.vue';
import SharedHoverTooltip, { type SharedTooltipInfo } from './SharedHoverTooltip.vue';

const props = withDefaults(defineProps<{
  items: readonly IncomingShareItem[];
  viewMode: 'grid' | 'table';
  badges?: readonly SharedBadgeKey[];
  collapsible?: boolean;
  heading?: string;
  showAuthorFilter?: boolean;
}>(), {
  badges: () => ['owner', 'album'],
  collapsible: true,
  heading: '',
  showAuthorFilter: false,
});

const emit = defineEmits<{
  accepted: [item: IncomingShareItem, albumIds: string[]];
  declined: [item: IncomingShareItem];
  'declined-all': [keys: string[]];
  'filter-owner': [ownerId: string];
}>();

function safeUseRouter(): VueRouter.Router | undefined {
  try {
    return typeof VueRouter.useRouter === 'function' ? VueRouter.useRouter() : undefined;
  } catch {
    return undefined;
  }
}

const router = safeUseRouter();
const { t, locale } = useI18n();
const toast = useToast();
const { spaces, load: loadSpaces } = useSpaces();

const isCompact = useMediaQuery(LAYOUT.canvasCompact);
const isCoarse = useMediaQuery(COARSE_POINTER);
const isSheetMode = computed(() => isCompact.value || isCoarse.value);

const collapsed = ref(false);
const busyAll = ref(false);
const busyKeys = ref(new Set<string>());
const tooltipRef = ref<InstanceType<typeof SharedHoverTooltip> | null>(null);

const pickerItem = ref<IncomingShareItem | null>(null);
const sheetItem = ref<IncomingShareItem | null>(null);
const pickerEl = ref<HTMLElement | null>(null);
const pickerAnchorEl = ref<HTMLElement | null>(null);
const pickerPinned = ref(false);
const pickerAlbumIds = ref<string[]>([]);
const pickerPos = ref({ top: 0, left: 0 });

const HOVER_OPEN_MS = 200;
const HOVER_CLOSE_MS = 180;
const POPOVER_WIDTH = 280;
let openTimer: ReturnType<typeof setTimeout> | undefined;
let closeTimer: ReturnType<typeof setTimeout> | undefined;

const albumOptions = computed(() => spaces.value.map((s) => ({ id: s.id, name: s.name })));

const showCol = (key: SharedBadgeKey) => props.badges.includes(key);

function ownerPerson(item: IncomingShareItem): AuthorContactPerson | null {
  if (!item.owner?.id && !item.owner?.name && !item.owner?.handle && !item.owner?.telegramUsername) {
    return null;
  }
  return {
    id: item.owner.id,
    name: item.owner.name,
    handle: item.owner.handle,
    telegramUsername: item.owner.telegramUsername,
    isContact: item.owner.isContact,
  };
}

function roleLabel(role: IncomingShareItem['role']): string {
  if (role === 'editor') return t('sharedRoleEditor');
  if (role === 'contributor') return t('sharedRoleContributor');
  return t('sharedRoleViewer');
}

function typeLabel(item: IncomingShareItem): string {
  if (item.targetType === 'space') return t('sharedSortAlbum');
  if (item.targetType === 'folder') return t('driveFolder');
  const ft = feedTypeOf(item);
  const map: Record<string, string> = {
    canva: t('spaceTypeCanva'),
    document: t('spaceTypeDocument'),
    book: t('spaceTypeBook'),
    image: t('spaceTypeImage'),
    video: t('spaceTypeVideo'),
    audio: t('spaceTypeAudio'),
    other: t('spaceTypeOther'),
  };
  return map[ft] ?? t('spaceTypeOther');
}

const shortDateFmt = computed(() => new Intl.DateTimeFormat(locale.value === 'ru' ? 'ru' : 'en', { day: 'numeric', month: 'short' }));
function formatDate(item: IncomingShareItem): string {
  const d = new Date(item.updatedAt ?? item.addedAt);
  return Number.isNaN(d.getTime()) ? '' : shortDateFmt.value.format(d);
}

function buildTooltipInfo(item: IncomingShareItem): SharedTooltipInfo {
  const ownerName = formatDisplayName(item.owner, '');
  const ownerHandle = formatPublicHandle(item.owner);
  const ownerLabel = ownerName && ownerHandle && ownerName !== ownerHandle
    ? `${ownerName} (${ownerHandle})`
    : (ownerName || ownerHandle || undefined);
  return {
    key: item.key,
    kind: item.kind,
    title: item.title,
    statusLabel: t('sharedPendingStatus'),
    isPending: true,
    typeAndAccess: `${typeLabel(item)} · ${roleLabel(item.role)}`,
    sizeLabel: item.sizeBytes ? formatFileSize(item.sizeBytes) : undefined,
    ownerLabel,
    updatedLabel: formatFileDateTime(item.updatedAt ?? item.addedAt, locale.value) || undefined,
  };
}

function onItemEnter(item: IncomingShareItem, el: Element | null, event: PointerEvent) {
  tooltipRef.value?.onTargetEnter(buildTooltipInfo(item), el, event);
}
function onItemMove(el: Element | null, event: PointerEvent) {
  tooltipRef.value?.onTargetMove(el, event);
}
function onItemLeave() {
  tooltipRef.value?.onTargetLeave();
}

const tableRows = computed<ExplorerTableRow<IncomingShareItem>[]>(() =>
  props.items.map((item) => ({
    key: item.key,
    id: item.key,
    kind: item.kind,
    name: item.title,
    updatedAt: item.updatedAt ?? item.addedAt,
    typeLabel: typeLabel(item),
    sizeBytes: item.sizeBytes ?? null,
    roleLabel: roleLabel(item.role),
    sourceLabel: formatDisplayName(item.owner, ''),
    albumNames: item.albums.map((a) => ({ id: a.id, name: a.name })),
    raw: item,
  })),
);

function openItem(item: IncomingShareItem) {
  tooltipRef.value?.hide();
  const safeUrl = sanitizeInternalRoute(item.openUrl);
  if (!safeUrl) return;
  if (router) void router.push(safeUrl);
  else if (typeof window !== 'undefined') window.location.assign(safeUrl);
}

function onTableOpen(row: ExplorerTableRow) {
  openItem(row.raw as IncomingShareItem);
}

function setKeyBusy(key: string, value: boolean) {
  const next = new Set(busyKeys.value);
  if (value) next.add(key);
  else next.delete(key);
  busyKeys.value = next;
}

async function accept(item: IncomingShareItem, albumIds: string[] = []) {
  if (busyKeys.value.has(item.key)) return;
  setKeyBusy(item.key, true);
  tooltipRef.value?.hide();
  try {
    await sharedMountsApi.respondToIncoming({
      targetType: item.targetType,
      targetId: item.targetId,
      action: 'accept',
      ...(albumIds.length ? { albumIds } : {}),
    });
    if (item.targetType === 'space' || albumIds.length > 0) {
      void loadSpaces(true);
    }
    closePicker();
    closeSheet();
    emit('accepted', item, albumIds);
    notifyIncomingMutated();
    toast.show(t('sharedPendingAccepted'), 'success', 2800, { key: 'pending-accept' });
    void offerContact(item.owner, 'pending-accept');
  } catch {
    toast.show(t('sharedPendingActionFailed'), 'error', 3500, { key: 'pending-error' });
  } finally {
    setKeyBusy(item.key, false);
  }
}

async function decline(item: IncomingShareItem) {
  if (busyKeys.value.has(item.key)) return;
  setKeyBusy(item.key, true);
  tooltipRef.value?.hide();
  try {
    await sharedMountsApi.respondToIncoming({
      targetType: item.targetType,
      targetId: item.targetId,
      action: 'decline',
    });
    if (pickerItem.value?.key === item.key) closePicker();
    if (sheetItem.value?.key === item.key) closeSheet();
    emit('declined', item);
    notifyIncomingMutated();
    toast.show(t('sharedPendingDeclined'), 'success', 2500, { key: 'pending-decline' });
  } catch {
    toast.show(t('sharedPendingActionFailed'), 'error', 3500, { key: 'pending-error' });
  } finally {
    setKeyBusy(item.key, false);
  }
}

async function declineAll() {
  if (busyAll.value || !props.items.length) return;
  busyAll.value = true;
  tooltipRef.value?.hide();
  const targets = [...props.items];
  const hiddenKeys: string[] = [];
  try {
    for (const item of targets) {
      await sharedMountsApi.respondToIncoming({
        targetType: item.targetType,
        targetId: item.targetId,
        action: 'decline',
      });
      hiddenKeys.push(item.key);
    }
    closePicker();
    closeSheet();
    emit('declined-all', hiddenKeys);
    notifyIncomingMutated();
    toast.show(t('sharedPendingDeclined'), 'success', 2500, { key: 'pending-decline' });
  } catch {
    toast.show(t('sharedPendingActionFailed'), 'error', 3500, { key: 'pending-error' });
  } finally {
    busyAll.value = false;
  }
}

function onAcceptClick(item: IncomingShareItem, event: MouseEvent) {
  if (isSheetMode.value) {
    sheetItem.value = item;
    pickerAlbumIds.value = [];
    void loadSpaces();
    return;
  }
  if (pickerItem.value?.key === item.key && pickerAlbumIds.value.length > 0) {
    void accept(item, [...pickerAlbumIds.value]);
    return;
  }
  void event;
  void accept(item, []);
}

function clearTimers() {
  clearTimeout(openTimer);
  clearTimeout(closeTimer);
}

function measurePicker() {
  const anchor = pickerAnchorEl.value;
  if (!anchor) return;
  const rect = anchor.getBoundingClientRect();
  const width = Math.min(POPOVER_WIDTH, window.innerWidth - 24);
  const top = Math.round(Math.min(window.innerHeight - 260, rect.bottom + 8));
  const left = Math.round(Math.max(12, Math.min(window.innerWidth - width - 12, rect.right - width)));
  pickerPos.value = { top: Math.max(12, top), left };
}

const pickerStyle = computed(() => ({
  top: `${pickerPos.value.top}px`,
  left: `${pickerPos.value.left}px`,
}));

function openAlbumPicker(item: IncomingShareItem, anchor: HTMLElement | null, pinned = true) {
  clearTimers();
  tooltipRef.value?.hide();
  void loadSpaces();
  if (isSheetMode.value) {
    sheetItem.value = item;
    pickerAlbumIds.value = [];
    return;
  }
  if (pickerItem.value?.key !== item.key) {
    pickerAlbumIds.value = [];
  }
  pickerItem.value = item;
  pickerAnchorEl.value = anchor;
  pickerPinned.value = pinned;
  measurePicker();
}

function closePicker() {
  clearTimers();
  pickerItem.value = null;
  pickerAnchorEl.value = null;
  pickerPinned.value = false;
  pickerAlbumIds.value = [];
}

function closeSheet() {
  sheetItem.value = null;
  pickerAlbumIds.value = [];
}

function scheduleClosePicker() {
  if (pickerPinned.value) return;
  clearTimeout(closeTimer);
  closeTimer = setTimeout(() => closePicker(), HOVER_CLOSE_MS);
}

function onSplitPointerEnter(item: IncomingShareItem, event: PointerEvent) {
  if (event.pointerType !== 'mouse' || isSheetMode.value) return;
  const target = (event.currentTarget as HTMLElement | null)?.closest('.spi-split') as HTMLElement | null;
  if (!target || !isPointerAllowedForElement(target, event)) return;
  clearTimeout(closeTimer);
  if (pickerItem.value?.key === item.key) return;
  clearTimeout(openTimer);
  openTimer = setTimeout(() => openAlbumPicker(item, target, false), HOVER_OPEN_MS);
}

function onSplitPointerLeave(event: PointerEvent) {
  if (event.pointerType !== 'mouse') return;
  clearTimeout(openTimer);
  if (pickerItem.value) scheduleClosePicker();
}

function onPickerPointerEnter(event: PointerEvent) {
  if (event.pointerType === 'mouse' && isPointerAllowedForElement(pickerEl.value, event)) {
    clearTimeout(closeTimer);
  }
}

function onPickerPointerLeave(event: PointerEvent) {
  if (event.pointerType === 'mouse') scheduleClosePicker();
}

function togglePickerAlbum(albumId: string) {
  // Never closes popover on click!
  pickerPinned.value = true;
  if (pickerAlbumIds.value.includes(albumId)) {
    pickerAlbumIds.value = pickerAlbumIds.value.filter((id) => id !== albumId);
  } else {
    pickerAlbumIds.value = [...pickerAlbumIds.value, albumId];
  }
}

async function createAndSelectAlbum(name: string) {
  pickerPinned.value = true;
  try {
    const created = await spacesApi.create(name);
    await loadSpaces();
    if (created?.id && !pickerAlbumIds.value.includes(created.id)) {
      pickerAlbumIds.value = [...pickerAlbumIds.value, created.id];
    }
  } catch {
    toast.show(t('sharedPendingActionFailed'), 'error', 3000);
  }
}

function acceptFromPicker() {
  if (!pickerItem.value) return;
  void accept(pickerItem.value, [...pickerAlbumIds.value]);
}

function acceptFromSheet() {
  if (!sheetItem.value) return;
  void accept(sheetItem.value, [...pickerAlbumIds.value]);
}

function onDocumentPointerDown(event: PointerEvent) {
  if (!pickerItem.value) return;
  const target = event.target as Node | null;
  if (pickerEl.value?.contains(target) || pickerAnchorEl.value?.contains(target)) return;
  closePicker();
}

function onViewportChange() {
  if (pickerItem.value) measurePicker();
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown, true);
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('scroll', onViewportChange, true);
});

onBeforeUnmount(() => {
  clearTimers();
  document.removeEventListener('pointerdown', onDocumentPointerDown, true);
  window.removeEventListener('resize', onViewportChange);
  window.removeEventListener('scroll', onViewportChange, true);
});
</script>

<style scoped>
.spi-section {
  border-radius: 16px;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  background: var(--ui-glass-tint), var(--ui-glass-card-bg, var(--ui-surface-subtle));
  box-shadow: inset 0 1px 0 var(--ui-glass-highlight, transparent);
  padding: 12px 14px 14px;
  margin-bottom: 18px;
}

.spi-section--embedded {
  border: 0;
  background: transparent;
  box-shadow: none;
  padding: 0;
  margin-bottom: 0;
}

/* The sort pill floats over the right end of this row in «Доступные мне», so the button stays by the title. */
.spi-head {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 10px;
  cursor: pointer;
  user-select: none;
}

.spi-head-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.spi-chevron {
  flex: none;
  color: var(--ui-text-muted);
  transition: transform 200ms cubic-bezier(0.23, 1, 0.32, 1);
}

.spi-section.is-collapsed .spi-chevron {
  transform: rotate(-90deg);
}

.spi-title {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  color: var(--ui-text);
}

.spi-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 22px;
  height: 20px;
  padding: 0 7px;
  border-radius: 999px;
  background: var(--ui-glass-accent-bg);
  border: 1px solid var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
  font-size: 11.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.spi-hide-all {
  border: 0;
  background: transparent;
  color: var(--ui-text-muted);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  padding: 4px 8px;
  border-radius: 8px;
  cursor: pointer;
  transition: transform 120ms cubic-bezier(0.23, 1, 0.32, 1), background-color 140ms ease, color 140ms ease;
}

.spi-hide-all:active {
  transform: scale(0.97);
}

@media (hover: hover) and (pointer: fine) {
  .spi-hide-all:hover {
    background: var(--ui-glass-btn-bg);
    color: var(--ui-text);
  }
}

.spi-body-grid {
  display: grid;
  grid-template-rows: 1fr;
  opacity: 1;
  transition: grid-template-rows 240ms cubic-bezier(0.23, 1, 0.32, 1), opacity 180ms ease;
}

.spi-section.is-collapsed .spi-body-grid {
  grid-template-rows: 0fr;
  opacity: 0;
}

.spi-body-inner {
  overflow: hidden;
}

.spi-content {
  padding-top: 12px;
}

.spi-section--embedded .spi-content {
  padding-top: 0;
}

.spi-grid {
  position: relative;
}

.spi-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  cursor: pointer;
  transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1), border-color 150ms ease, background-color 150ms ease;
}

/* No menu button here, so the dashboard card's wide right padding only cuts the buttons. */
.spi-grid .spi-card.canvas-card {
  padding: 10px;
  container-type: inline-size;
}

.spi-card:active {
  transform: scale(0.99);
}

.spi-thumb {
  display: grid;
  place-items: center;
  aspect-ratio: 16 / 10;
  overflow: hidden;
  border-radius: 10px;
  background: var(--ui-surface-subtle);
  color: var(--ui-text-muted);
}

.spi-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.spi-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 6px;
  font-size: 12px;
  color: var(--ui-text-muted);
  min-width: 0;
}

.spi-meta-owner {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
}

.spi-meta-prefix {
  color: var(--ui-text-muted);
}

.spi-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--ui-card-border, var(--ui-border));
  background: var(--ui-surface-subtle);
  color: var(--ui-text-secondary);
  font-size: 11px;
  white-space: nowrap;
}

.spi-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: auto;
  padding-top: 4px;
}

.spi-row-actions {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.spi-split {
  flex: 1;
  display: inline-flex;
  align-items: stretch;
  height: 32px;
  border-radius: 9px;
  border: 1px solid var(--ui-glass-accent-border);
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  overflow: hidden;
  box-shadow: inset 0 1px 0 var(--ui-glass-highlight, transparent);
}

.spi-card .spi-split {
  flex: 1 1 120px;
  min-width: 0;
}

.spi-card .spi-split-main {
  min-width: 0;
  padding: 0 6px;
  line-height: 1.15;
  white-space: normal;
}

@container (max-width: 200px) {
  .spi-split-main svg {
    display: none;
  }
}

.spi-split--compact {
  flex: none;
  height: 28px;
}

.spi-split-main,
.spi-split-caret {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background-color 120ms ease, transform 120ms cubic-bezier(0.23, 1, 0.32, 1);
}

.spi-split-main {
  flex: 1;
  gap: 5px;
  padding: 0 9px;
  white-space: nowrap;
}

.spi-split--compact .spi-split-main {
  font-size: 12px;
  padding: 0 8px;
}

.spi-split-caret {
  width: 26px;
  flex: none;
  border-left: 1px solid var(--ui-glass-accent-border);
}

.spi-split-main:active,
.spi-split-caret:active {
  transform: scale(0.97);
}

.spi-decline-btn {
  display: inline-grid;
  place-items: center;
  width: 32px;
  height: 32px;
  flex: none;
  border-radius: 9px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ui-text-muted);
  cursor: pointer;
  transition: transform 120ms cubic-bezier(0.23, 1, 0.32, 1), background-color 140ms ease, color 140ms ease;
}

.spi-row-actions .spi-decline-btn {
  width: 28px;
  height: 28px;
}

.spi-decline-btn:active {
  transform: scale(0.97);
}

@media (hover: hover) and (pointer: fine) {
  .spi-split-main:hover,
  .spi-split-caret:hover {
    background: rgba(140, 255, 140, 0.12);
  }
  .spi-decline-btn:hover {
    background: var(--ui-danger-soft);
    color: var(--ui-danger-foreground);
  }
}

.spi-sheet-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 2px 2px 12px;
  margin-bottom: 8px;
  border-bottom: 1px solid var(--ui-border);
}

.spi-sheet-badge {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  flex: none;
  border-radius: 50%;
  background: var(--ui-brand-soft);
  color: var(--ui-brand);
}

.spi-sheet-title {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* FLIP Choreography (`choreograph` popLayout) */
.invite-flip-move {
  transition: transform 240ms cubic-bezier(0.23, 1, 0.32, 1);
}

.invite-flip-leave-active {
  position: absolute;
  pointer-events: none;
  transition: opacity 180ms ease, transform 200ms cubic-bezier(0.23, 1, 0.32, 1), filter 180ms ease;
}

.invite-flip-leave-to {
  opacity: 0;
  transform: scale(0.94);
  filter: blur(2px);
}

@media (pointer: coarse) {
  .spi-split {
    height: 40px;
  }
  .spi-decline-btn {
    width: 40px;
    height: 40px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .spi-body-grid,
  .spi-chevron,
  .invite-flip-move,
  .invite-flip-leave-active {
    transition: opacity 140ms ease;
  }
}
</style>

<style>
.spi-album-pop {
  position: fixed;
  z-index: var(--z-popover, 600);
  width: min(280px, calc(100vw - 24px));
  padding: 10px;
  border-radius: 15px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-tint), var(--ui-surface-elevated);
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  box-shadow: var(--ui-glass-shadow), inset 0 1px 0 var(--ui-glass-highlight);
  color: var(--ui-text);
  transform-origin: top right;
  animation: spi-pop-in 160ms cubic-bezier(0.23, 1, 0.32, 1) both;
}

.spi-album-pop::before {
  content: '';
  position: absolute;
  left: -12px;
  right: -12px;
  top: -14px;
  height: 16px;
}

:root[data-theme='light'] .spi-album-pop {
  background: rgba(255, 255, 255, 0.95);
}

.spi-album-pop-head {
  padding: 4px 6px 8px;
  margin-bottom: 6px;
  border-bottom: 1px solid var(--ui-border);
  color: var(--ui-text-secondary);
  font-size: 12px;
  font-weight: 700;
}

.spi-album-confirm {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  min-height: 34px;
  margin-top: 8px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid var(--ui-glass-accent-border);
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: transform 120ms cubic-bezier(0.23, 1, 0.32, 1);
}

.spi-album-confirm:active {
  transform: scale(0.97);
}

.spi-album-confirm--touch {
  min-height: 44px;
  font-size: 14px;
}

@keyframes spi-pop-in {
  from {
    opacity: 0;
    transform: scale(0.95);
    filter: blur(3px);
  }
  to {
    opacity: 1;
    transform: scale(1);
    filter: blur(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .spi-album-pop {
    animation: none;
  }
}
</style>
