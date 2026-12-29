<!--
  Gallery People Grid (/media/people) built directly on the canonical TileBody.vue ("Кадр" 1:1)
  and 22-tiles.css (.q-tile). Zero rainbow AVATAR_COLORS, zero .gpg-badge, zero corner ⓘ/⋯ icons,
  and zero "Выбрать" topbar button.
  Supports: All|Mine scope (1Б), inline unnamed renaming, desktop DnD merge, standard TileBody
  multi-select (Ctrl/Shift/hover check on desktop, long-press on mobile), TransitionGroup FLIP
  motion, and compact dismissible bottom indexing pill (PhotosFeed .pf-yandex-banner pattern).
-->
<template>
  <div class="gpg" :class="{ 'is-selecting': multiSelectedIds.length > 0 }" data-testid="gallery-people-grid">
    <div v-if="loading && visiblePeople.length === 0" class="gpg-empty">
      <p>{{ t('photosLoading') }}</p>
    </div>

    <div v-else-if="visiblePeople.length === 0" class="gpg-empty" data-testid="gallery-people-empty">
      <span class="gpg-empty-icon" aria-hidden="true">
        <Users :size="26" />
      </span>
      <p>{{ t('galleryPeopleEmpty') }}</p>
      <button
        v-if="hasActiveFilter"
        type="button"
        class="gpg-pill-btn"
        @click="emit('reset-filters')"
      >
        {{ t('resetFilters') }}
      </button>
    </div>

    <template v-else>
      <section v-if="namedPeople.length > 0" class="gpg-sec">
        <div class="gpg-sec-head">
          <span class="gpg-sec-title">{{ namedHeading }}</span>
        </div>

        <TransitionGroup
          name="gpg-flip"
          tag="div"
          class="gpg-grid q-tile-grid"
          role="list"
          :aria-label="t('galleryPeople')"
        >
          <div
            v-for="person in namedPeople"
            :key="person.id"
            role="listitem"
            tabindex="0"
            class="q-tile gpg-tile gpg-card"
            :class="{
              'is-drop-target': dropTargetId === person.id,
              'is-hidden-person': person.hidden,
            }"
            :data-person-id="person.id"
            :data-selected="multiSelectedSet.has(person.id) || undefined"
            :draggable="!isCoarse && editingPersonId !== person.id"
            data-winter-frost
            data-winter-snowdrift
            @pointerdown="onPointerDown($event, person)"
            @pointerup="cancelLongPress"
            @pointercancel="cancelLongPress"
            @pointermove="cancelLongPress"
            @click="onCardClick($event, person)"
            @keydown.enter.self.prevent="onCardClick($event, person)"
            @contextmenu.prevent.stop="emit('contextmenu', $event, person)"
            @dragstart="onDragStart($event, person)"
            @dragover="onDragOver($event, person)"
            @dragleave="onDragLeave(person)"
            @drop="onDrop($event, person)"
            @dragend="onDragEnd"
          >
            <TileBody
              kind="file"
              :name="person.name"
              :preview="resolveThumb(person)"
              :meta="metaLine(person)"
              :lazy="false"
            >
              <template #glyph>
                <span class="gpg-fallback-initial">{{ initialOf(person.name) }}</span>
              </template>
              <template #name>
                <input
                  v-if="editingPersonId === person.id"
                  ref="inlineInputRef"
                  v-model="draftName"
                  type="text"
                  class="gpg-inline-input"
                  :placeholder="t('galleryPeopleAddName')"
                  @click.stop
                  @keydown.enter.prevent="commitRename(person)"
                  @keydown.esc.prevent="cancelRename"
                  @blur="commitRename(person)"
                />
                <span v-else class="gpg-name-row">
                  <Pin v-if="person.pinned" :size="12" class="gpg-pin-inline" aria-hidden="true" />
                  <span class="q-tile-text" :title="person.name">{{ person.name }}</span>
                </span>
              </template>
              <template #meta>
                <span class="gpg-count">{{ metaLine(person) }}</span>
              </template>
            </TileBody>

            <!-- Standard quiet hover/multiselect checkbox (no corner ⓘ / ⋯ icons!) -->
            <button
              type="button"
              class="gpg-chk"
              :class="{ 'is-checked': multiSelectedSet.has(person.id) }"
              role="checkbox"
              :aria-checked="multiSelectedSet.has(person.id)"
              :aria-label="`${t('photosSelectPhoto')}: ${person.name || t('galleryPeopleUnnamed')}`"
              @click.stop="emit('toggle-select', person.id)"
            >
              <Check v-if="multiSelectedSet.has(person.id)" :size="12" :stroke-width="3" aria-hidden="true" />
            </button>
          </div>
        </TransitionGroup>
      </section>

      <section v-if="unnamedPeople.length > 0" class="gpg-sec">
        <div class="gpg-sec-head">
          <span class="gpg-sec-title">{{ t('galleryPeopleUnnamed') }} · {{ unnamedPeople.length }}</span>
        </div>

        <TransitionGroup
          name="gpg-flip"
          tag="div"
          class="gpg-grid q-tile-grid"
          role="list"
          :aria-label="t('galleryPeopleUnnamed')"
        >
          <div
            v-for="person in unnamedPeople"
            :key="person.id"
            role="listitem"
            tabindex="0"
            class="q-tile gpg-tile gpg-card"
            :class="{
              'is-drop-target': dropTargetId === person.id,
              'is-hidden-person': person.hidden,
            }"
            :data-person-id="person.id"
            :data-selected="multiSelectedSet.has(person.id) || undefined"
            :draggable="!isCoarse && editingPersonId !== person.id"
            data-winter-frost
            data-winter-snowdrift
            @pointerdown="onPointerDown($event, person)"
            @pointerup="cancelLongPress"
            @pointercancel="cancelLongPress"
            @pointermove="cancelLongPress"
            @click="onCardClick($event, person)"
            @keydown.enter.self.prevent="onCardClick($event, person)"
            @contextmenu.prevent.stop="emit('contextmenu', $event, person)"
            @dragstart="onDragStart($event, person)"
            @dragover="onDragOver($event, person)"
            @dragleave="onDragLeave(person)"
            @drop="onDrop($event, person)"
            @dragend="onDragEnd"
          >
            <TileBody
              kind="file"
              :name="t('galleryPeopleAddName')"
              :preview="resolveThumb(person)"
              :meta="metaLine(person)"
              :lazy="false"
            >
              <template #glyph>
                <Users :size="30" :stroke-width="1.6" />
              </template>
              <template #name>
                <input
                  v-if="editingPersonId === person.id"
                  ref="inlineInputRef"
                  v-model="draftName"
                  type="text"
                  class="gpg-inline-input"
                  :placeholder="t('galleryPeopleAddName')"
                  @click.stop
                  @keydown.enter.prevent="commitRename(person)"
                  @keydown.esc.prevent="cancelRename"
                  @blur="commitRename(person)"
                />
                <button
                  v-else
                  type="button"
                  class="gpg-add-name-btn"
                  :data-inline-rename="person.id"
                  @click.stop="startRename(person)"
                >
                  <Pencil :size="12" aria-hidden="true" />
                  <span>{{ t('galleryPeopleAddName') }}</span>
                </button>
              </template>
              <template #meta>
                <span class="gpg-count">{{ metaLine(person) }}</span>
              </template>
            </TileBody>

            <button
              type="button"
              class="gpg-chk"
              :class="{ 'is-checked': multiSelectedSet.has(person.id) }"
              role="checkbox"
              :aria-checked="multiSelectedSet.has(person.id)"
              :aria-label="`${t('photosSelectPhoto')}: ${t('galleryPeopleUnnamed')}`"
              @click.stop="emit('toggle-select', person.id)"
            >
              <Check v-if="multiSelectedSet.has(person.id)" :size="12" :stroke-width="3" aria-hidden="true" />
            </button>
          </div>
        </TransitionGroup>
      </section>

      <div v-if="hiddenCount > 0 && !showHidden" class="gpg-hidden-row">
        <button
          type="button"
          class="gpg-pill-btn"
          data-testid="people-show-hidden"
          @click="emit('toggle-hidden')"
        >
          <EyeOff :size="15" aria-hidden="true" />
          <span>{{ fmt('galleryPeopleShowHidden', { n: hiddenCount }) }}</span>
        </button>
      </div>
    </template>

    <!-- Compact dismissible floating indexing chip (exact PhotosFeed.vue .pf-yandex-banner pattern; NO "buffalo_l") -->
    <Transition name="gpg-chip-pop">
      <div
        v-if="showIndexingPill"
        class="gpg-indexing-stack"
        role="status"
        aria-live="polite"
      >
        <div class="gpg-indexing-pill" data-testid="people-scan-status">
          <span class="gpg-indexing-dot" aria-hidden="true"></span>
          <span class="gpg-indexing-text">
            {{ fmt('galleryPeopleIndexing', { scanned: indexing?.scannedPhotos ?? 0, total: indexing?.totalPhotos ?? 0 }) }}
          </span>
          <button
            type="button"
            class="gpg-indexing-dismiss"
            data-testid="people-scan-dismiss"
            :aria-label="t('photosDismissNotice')"
            :title="t('photosDismissNotice')"
            @click="dismissedIndexing = true"
          >
            <X :size="14" aria-hidden="true" />
          </button>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { Check, EyeOff, Pencil, Pin, Users, X } from '@lucide/vue';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { API_BASE } from '../../api/client';
import { resolveDownloadUrl } from '../../api/drive';
import { renditionUrl, type PeopleIndexingStatus, type PersonSummary } from '../../api/photos';
import { useI18n } from '../../composables/useI18n';
import { useTouchDevice } from '../../composables/useTouchDevice';
import TileBody from '../dashboard/TileBody.vue';

export interface GalleryPerson {
  id: string;
  name: string;
  count: number;
  ownCount?: number;
  sharedCount?: number;
  pinned?: boolean;
  hidden?: boolean;
  birthDate?: string | null;
  coverFaceId?: string | null;
  avatarUrl?: string | null;
  thumbUrl?: string | null;
  coverHash?: string | null;
  color?: string;
}

const props = withDefaults(defineProps<{
  people: readonly GalleryPerson[];
  selectedIds?: readonly string[];
  multiSelectedIds?: readonly string[];
  scope?: 'all' | 'mine';
  showHidden?: boolean;
  hiddenCount?: number;
  hasActiveFilter?: boolean;
  loading?: boolean;
  indexing?: PeopleIndexingStatus | null;
}>(), {
  selectedIds: () => [],
  multiSelectedIds: () => [],
  scope: 'all',
  showHidden: false,
  hiddenCount: 0,
  hasActiveFilter: false,
  loading: false,
  indexing: null,
});

const emit = defineEmits<{
  (e: 'select', personIds: string[]): void;
  (e: 'update:selectedIds', personIds: string[]): void;
  (e: 'toggle-select', personId: string): void;
  (e: 'rename', personId: string, name: string): void;
  (e: 'merge', targetId: string, sourceIds: string[]): void;
  (e: 'contextmenu', event: MouseEvent, person: GalleryPerson): void;
  (e: 'toggle-hidden'): void;
  (e: 'reset-filters'): void;
}>();

const { t } = useI18n();
const { isCoarse } = useTouchDevice();

const resolvedAvatars = ref<Record<string, string | null>>({});
const requestedHashes = new Set<string>();
const dismissedIndexing = ref(false);
const editingPersonId = ref<string | null>(null);
const draftName = ref('');
const inlineInputRef = ref<HTMLInputElement[] | HTMLInputElement | null>(null);
const draggedId = ref<string | null>(null);
const dropTargetId = ref<string | null>(null);

const multiSelectedSet = computed(() => new Set(props.multiSelectedIds));

watch(
  () => props.people,
  (list) => {
    for (const person of list) {
      if (person.thumbUrl || person.avatarUrl || !person.coverHash || requestedHashes.has(person.coverHash)) continue;
      const hash = person.coverHash;
      requestedHashes.add(hash);
      renditionUrl(hash, 'thumbnail')
        .then((url) => {
          resolvedAvatars.value = { ...resolvedAvatars.value, [hash]: url };
        })
        .catch(() => {
          resolvedAvatars.value = { ...resolvedAvatars.value, [hash]: null };
        });
    }
  },
  { immediate: true },
);

watch(
  () => props.indexing?.pendingPhotos,
  (pending) => {
    if (pending && pending > 0) dismissedIndexing.value = false;
  },
);

const visiblePeople = computed(() => props.people);
const namedPeople = computed(() => visiblePeople.value.filter((p) => p.name.trim().length > 0));
const unnamedPeople = computed(() => visiblePeople.value.filter((p) => p.name.trim().length === 0));

const namedHeading = computed(() => {
  if (props.showHidden) return `${t('galleryPeopleHiddenTitle')} · ${namedPeople.value.length}`;
  if (props.scope === 'mine') return `${t('galleryPeopleScopeMine')} · ${namedPeople.value.length}`;
  return `${t('galleryPeople')} · ${namedPeople.value.length}`;
});

const showIndexingPill = computed(() => {
  if (dismissedIndexing.value) return false;
  if (props.multiSelectedIds.length > 0) return false;
  return Boolean(props.indexing && props.indexing.pendingPhotos > 0 && props.indexing.totalPhotos > 0);
});

function fmt(key: Parameters<typeof t>[0], vars: Record<string, string | number>): string {
  let out: string = t(key);
  for (const [k, v] of Object.entries(vars)) out = out.replace(`{${k}}`, String(v));
  return out;
}

function resolveThumb(person: GalleryPerson): string | null {
  const raw = person.thumbUrl || person.avatarUrl || (person.coverHash ? resolvedAvatars.value[person.coverHash] : null);
  if (!raw) return null;
  if (raw.startsWith('data:') || raw.startsWith('blob:') || raw.startsWith('http')) return raw;
  return resolveDownloadUrl(raw, API_BASE);
}

function initialOf(name: string): string {
  return (name.trim().charAt(0) || '?').toUpperCase();
}

function metaLine(person: GalleryPerson): string {
  const base = fmt(person.count === 1 ? 'galleryPeoplePhotoOne' : 'galleryPeoplePhotoMany', { n: person.count });
  const shared = person.sharedCount ?? 0;
  const own = person.ownCount ?? person.count;
  if (own === 0 && shared > 0) return `${base} · ${t('galleryPeopleSharedSpaceOnly')}`;
  if (shared > 0 && props.scope === 'all') return `${base} (${fmt('galleryPeopleSharedCount', { n: shared })})`;
  return base;
}

function startRename(person: GalleryPerson): void {
  editingPersonId.value = person.id;
  draftName.value = person.name;
  void nextTick(() => {
    const el = Array.isArray(inlineInputRef.value) ? inlineInputRef.value[0] : inlineInputRef.value;
    el?.focus();
    el?.select();
  });
}

function cancelRename(): void {
  editingPersonId.value = null;
}

function commitRename(person: GalleryPerson): void {
  if (editingPersonId.value !== person.id) return;
  editingPersonId.value = null;
  const next = draftName.value.trim();
  if (next && next !== person.name.trim()) {
    emit('rename', person.id, next);
  }
}

let longPressTimer: ReturnType<typeof setTimeout> | null = null;
let longPressFired = false;

function onPointerDown(e: PointerEvent, person: GalleryPerson): void {
  longPressFired = false;
  if (e.pointerType === 'touch') {
    cancelLongPress();
    longPressTimer = setTimeout(() => {
      longPressFired = true;
      emit('toggle-select', person.id);
    }, 420);
  }
}

function cancelLongPress(): void {
  if (longPressTimer) {
    clearTimeout(longPressTimer);
    longPressTimer = null;
  }
}

onBeforeUnmount(() => {
  cancelLongPress();
});

function onCardClick(e: MouseEvent | KeyboardEvent, person: GalleryPerson): void {
  if (longPressFired || editingPersonId.value === person.id) return;
  const multi = 'ctrlKey' in e && (e.ctrlKey || e.metaKey || e.shiftKey);
  if (multi || props.multiSelectedIds.length > 0) {
    emit('toggle-select', person.id);
    if (multi && props.selectedIds.length > 0 && props.multiSelectedIds.length === 0) {
      const next = props.selectedIds.includes(person.id)
        ? props.selectedIds.filter((id) => id !== person.id)
        : [...props.selectedIds, person.id];
      emit('update:selectedIds', next);
      emit('select', next);
    }
    return;
  }
  const next = [person.id];
  emit('update:selectedIds', next);
  emit('select', next);
}

function onDragStart(e: DragEvent, person: GalleryPerson): void {
  draggedId.value = person.id;
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', person.id);
  }
}

function onDragOver(e: DragEvent, person: GalleryPerson): void {
  if (!draggedId.value || draggedId.value === person.id) return;
  e.preventDefault();
  dropTargetId.value = person.id;
}

function onDragLeave(person: GalleryPerson): void {
  if (dropTargetId.value === person.id) dropTargetId.value = null;
}

function onDrop(e: DragEvent, person: GalleryPerson): void {
  e.preventDefault();
  const src = draggedId.value || e.dataTransfer?.getData('text/plain') || '';
  dropTargetId.value = null;
  draggedId.value = null;
  if (src && src !== person.id) {
    emit('merge', person.id, [src]);
  }
}

function onDragEnd(): void {
  draggedId.value = null;
  dropTargetId.value = null;
}

defineExpose({
  startRenameById(personId: string) {
    const p = props.people.find((x) => x.id === personId);
    if (p) startRename(p);
  },
});

export type { PersonSummary };
</script>

<style scoped>
.gpg {
  max-width: 1220px;
  margin: 0 auto;
  padding: 16px 20px 92px;
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.gpg-sec {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.gpg-sec-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

.gpg-sec-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--ui-text-muted);
}

.gpg-sec-hint {
  font-size: 12px;
  color: var(--ui-text-muted);
}

.gpg-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
  gap: 14px;
}

.gpg-tile {
  position: relative;
  aspect-ratio: 1;
  border-radius: 14px;
  cursor: pointer;
  user-select: none;
  isolation: isolate;
}

.gpg-tile.is-hidden-person {
  opacity: 0.66;
}

.gpg-tile.is-drop-target {
  transform: scale(1.03);
}

.gpg-fallback-initial {
  font-size: 36px;
  font-weight: 700;
  color: var(--ui-text-secondary);
}

.gpg-name-row {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
}

.gpg-pin-inline {
  flex: none;
  opacity: 0.88;
}

/* Make inline rename button clickable inside TileBody's pointer-events: none caption */
.gpg-add-name-btn {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background: transparent;
  color: rgba(255, 255, 255, 0.88);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  font-style: italic;
  cursor: pointer;
  max-width: 100%;
}

.gpg-inline-input {
  pointer-events: auto;
  width: 100%;
  height: 26px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.72);
  background: rgba(12, 18, 14, 0.9);
  color: #fff;
  font: inherit;
  font-size: 13px;
  outline: none;
}

/* Standard quiet hover/multiselect checkbox (matches PhotosFeed .pf-chk) */
.gpg-chk {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 5;
  width: 24px;
  height: 24px;
  padding: 0;
  border-radius: 50%;
  border: 1.5px solid rgba(255, 255, 255, 0.88);
  background: rgba(12, 16, 14, 0.45);
  color: #fff;
  display: grid;
  place-items: center;
  cursor: pointer;
  opacity: 0;
  pointer-events: none;
  transition: opacity 130ms ease, background-color 130ms ease, border-color 130ms ease;
}

@media (hover: hover) and (pointer: fine) {
  .gpg-tile:hover .gpg-chk {
    opacity: 0.86;
    pointer-events: auto;
  }
}

.gpg.is-selecting .gpg-chk,
.gpg-chk.is-checked {
  opacity: 1;
  pointer-events: auto;
}

.gpg-chk.is-checked {
  background: var(--ui-brand, #44cf6e);
  border-color: var(--ui-brand, #44cf6e);
  color: #071307;
}

.gpg-hidden-row {
  display: flex;
  justify-content: center;
  padding-top: 4px;
}

.gpg-pill-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 36px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: transform 130ms cubic-bezier(0.23, 1, 0.32, 1), background-color 140ms ease;
}
.gpg-pill-btn:active { transform: scale(0.97); }
@media (hover: hover) and (pointer: fine) {
  .gpg-pill-btn:hover { background: var(--ui-glass-btn-hover); }
}

.gpg-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 48px 24px;
  border-radius: 18px;
  background: var(--ui-glass-tint), var(--ui-glass-bg);
  border: 1px solid var(--ui-glass-border);
  box-shadow: var(--ui-glass-surface-shadow);
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.2);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.2);
  color: var(--ui-text-secondary);
  text-align: center;
}
.gpg-empty p {
  margin: 0;
  max-width: 380px;
  font-size: 14px;
}
.gpg-empty-icon {
  width: 54px;
  height: 54px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  border: 1px solid var(--ui-glass-accent-border);
}

/* Compact dismissible bottom indexing pill (exact PhotosFeed .pf-yandex-stack / .pf-yandex-banner) */
.gpg-indexing-stack {
  position: fixed;
  left: 50%;
  bottom: calc(18px + env(safe-area-inset-bottom, 0px));
  transform: translateX(-50%);
  z-index: 24;
  pointer-events: none;
}

.gpg-indexing-pill {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  padding: 3px 4px 3px 12px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  background: var(--ui-glass-tint, transparent), var(--ui-glass-bg, var(--ui-surface-solid));
  backdrop-filter: blur(var(--ui-glass-blur, 16px)) saturate(1.25);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 16px)) saturate(1.25);
  box-shadow: var(--ui-glass-surface-shadow, 0 8px 24px rgba(0, 0, 0, 0.24));
  color: var(--ui-text);
  font-size: 12.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.gpg-indexing-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
  background: var(--ui-glass-accent-text, var(--ui-brand));
  animation: gpgPulse 1.6s ease-in-out infinite;
}

@keyframes gpgPulse {
  0%, 100% { opacity: 0.4; transform: scale(0.85); }
  50% { opacity: 1; transform: scale(1.1); }
}

.gpg-indexing-dismiss {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--ui-text-secondary);
  cursor: pointer;
}
@media (hover: hover) and (pointer: fine) {
  .gpg-indexing-dismiss:hover {
    background: var(--ui-surface-subtle);
    color: var(--ui-text);
  }
}

/* FLIP TransitionGroup choreography */
.gpg-flip-move {
  transition: transform 240ms cubic-bezier(0.23, 1, 0.32, 1);
}
.gpg-flip-enter-active,
.gpg-flip-leave-active {
  transition: opacity 190ms cubic-bezier(0.23, 1, 0.32, 1), transform 190ms cubic-bezier(0.23, 1, 0.32, 1);
}
.gpg-flip-enter-from,
.gpg-flip-leave-to {
  opacity: 0;
  transform: scale(0.94);
}
.gpg-flip-leave-active {
  position: absolute;
}

.gpg-chip-pop-enter-active,
.gpg-chip-pop-leave-active {
  transition: opacity 180ms cubic-bezier(0.23, 1, 0.32, 1), transform 180ms cubic-bezier(0.23, 1, 0.32, 1);
}
.gpg-chip-pop-enter-from,
.gpg-chip-pop-leave-to {
  opacity: 0;
  transform: translate(-50%, 8px) scale(0.95);
}

@media (max-width: 720px) {
  .gpg {
    padding: 12px 10px 104px;
    gap: 16px;
  }
  .gpg-sec-hint {
    display: none;
  }
  .gpg-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }
  .gpg-pill-btn {
    min-height: 44px;
  }
  .gpg-indexing-stack {
    bottom: calc(76px + env(safe-area-inset-bottom, 0px));
  }
  .gpg-indexing-dismiss::after {
    content: '';
    position: absolute;
    inset: -9px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .gpg-flip-move,
  .gpg-flip-enter-active,
  .gpg-flip-leave-active,
  .gpg-chip-pop-enter-active,
  .gpg-chip-pop-leave-active,
  .gpg-indexing-dot {
    animation: none;
    transition: opacity 140ms ease;
    transform: none !important;
  }
}
</style>
