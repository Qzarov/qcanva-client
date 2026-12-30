<!--
  Person modals built strictly on UiModal.vue (with native 120Hz mobile sheet drag physics):
  - merge: Merge target person with others (cosine similarity 0.50..0.60 hints surfaced first)
  - cover: Pick cover face crop from this person's visible faces
  - confirm-dup-merge: Confirm merging when renaming to an existing person's name
-->
<template>
  <UiModal
    v-if="mode"
    :label="modalTitle"
    :winter-decor="false"
    @close="emit('close')"
  >
    <div class="pam-wrap" data-testid="person-action-modal">
      <div class="pam-head">
        <h3 class="pam-title">{{ modalTitle }}</h3>
        <button ref="closeBtnRef" type="button" class="pam-close" :aria-label="t('photosClose')" @click="emit('close')">
          <X :size="17" aria-hidden="true" />
        </button>
      </div>

      <!-- MERGE MODAL -->
      <template v-if="mode === 'merge' && targetPerson">
        <div class="pam-body">
          <div v-if="suggestedList.length > 0" class="pam-sec">
            <div class="pam-sec-label">{{ t('galleryPeopleSimilarHeading') }}</div>
            <div class="pam-list">
              <button
                v-for="s in suggestedList"
                :key="s.personId"
                type="button"
                class="pam-row"
                :class="{ 'is-selected': selectedMergeIds.has(s.personId) }"
                :data-merge-pick="s.personId"
                @click="toggleMergePick(s.personId)"
              >
                <img v-if="s.thumbUrl" class="pam-ava" :src="resolveThumb(s.thumbUrl)" alt="" />
                <span v-else class="pam-ava pam-ava-fb">{{ initialOf(s.name) }}</span>
                <span class="pam-row-meta">
                  <span class="pam-row-name">{{ s.name.trim() || t('galleryPeopleUnnamed') }}</span>
                  <span class="pam-row-sub">{{ formatCount(s.count) }}</span>
                </span>
                <span class="pam-dist-pill" data-testid="merge-similarity-pill">
                  {{ formatSimilarDist(s.distance) }}
                </span>
              </button>
            </div>
          </div>

          <div class="pam-sec">
            <div class="pam-sec-label">{{ t('galleryPeopleOthersHeading') }}</div>
            <div class="pam-list">
              <button
                v-for="p in otherMergeCandidates"
                :key="p.id"
                type="button"
                class="pam-row"
                :class="{ 'is-selected': selectedMergeIds.has(p.id) }"
                :data-merge-pick="p.id"
                @click="toggleMergePick(p.id)"
              >
                <img v-if="p.thumbUrl" class="pam-ava" :src="resolveThumb(p.thumbUrl)" alt="" />
                <span v-else class="pam-ava pam-ava-fb">{{ initialOf(p.name) }}</span>
                <span class="pam-row-meta">
                  <span class="pam-row-name">{{ p.name.trim() || t('galleryPeopleUnnamed') }}</span>
                  <span class="pam-row-sub">
                    {{ formatCount(p.count) }}<template v-if="p.ownCount === 0 && p.sharedCount > 0"> · {{ t('galleryPeopleSharedSpaceOnly') }}</template>
                  </span>
                </span>
              </button>
            </div>
          </div>
        </div>
        <div class="pam-foot">
          <button type="button" class="pam-btn" data-testid="modal-cancel" @click="emit('close')">
            {{ t('cancel') }}
          </button>
          <button
            type="button"
            class="pam-btn pam-btn--accent"
            :disabled="selectedMergeIds.size === 0"
            data-testid="modal-confirm-merge"
            @click="confirmMerge"
          >
            {{ t('galleryPeopleMergeAction') }} ({{ selectedMergeIds.size }})
          </button>
        </div>
      </template>

      <!-- COVER PICKER MODAL -->
      <template v-else-if="mode === 'cover' && targetPerson">
        <div class="pam-body">
          <p v-if="facesLoading" class="pam-muted">{{ t('photosLoading') }}</p>
          <div v-else class="pam-cover-grid">
            <button
              v-for="face in faces"
              :key="face.faceId"
              type="button"
              class="pam-cover-opt"
              :class="{ 'is-current': face.faceId === targetPerson.coverFaceId }"
              :data-pick-cover="face.faceId"
              @click="emit('pick-cover', targetPerson.id, face.faceId)"
            >
              <img :src="resolveThumb(face.thumbUrl)" alt="" loading="lazy" />
            </button>
          </div>
        </div>
        <div class="pam-foot">
          <button type="button" class="pam-btn" @click="emit('close')">{{ t('photosClose') }}</button>
        </div>
      </template>

      <!-- DUPLICATE NAME MERGE CONFIRMATION -->
      <template v-else-if="mode === 'confirm-dup-merge' && dupTarget">
        <div class="pam-body">
          <p class="pam-copy">
            {{ formatDupMergeBody(dupTarget.name) }}
          </p>
        </div>
        <div class="pam-foot">
          <button type="button" class="pam-btn" @click="emit('close')">{{ t('cancel') }}</button>
          <button
            type="button"
            class="pam-btn pam-btn--accent"
            @click="emit('confirm-merge', dupTarget.id, [dupSourceId])"
          >
            {{ t('galleryPeopleMergeAction') }}
          </button>
        </div>
      </template>
    </div>
  </UiModal>
</template>

<script setup lang="ts">
import { X } from '@lucide/vue';
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { API_BASE } from '../../api/client';
import { resolveDownloadUrl } from '../../api/drive';
import {
  photosApi,
  type PersonFaceItem,
  type PersonMergeSuggestion,
  type PersonSummary,
} from '../../api/photos';
import { useI18n } from '../../composables/useI18n';
import UiModal from '../ui/UiModal.vue';

export type PersonModalMode = null | 'merge' | 'cover' | 'confirm-dup-merge';

const props = withDefaults(defineProps<{
  mode: PersonModalMode;
  targetPerson: PersonSummary | null;
  allPeople: readonly PersonSummary[];
  dupTarget?: PersonSummary | null;
  dupSourceId?: string;
}>(), {
  dupTarget: null,
  dupSourceId: '',
});

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'confirm-merge', targetId: string, sourceIds: string[]): void;
  (e: 'pick-cover', personId: string, faceId: string): void;
}>();

const { t } = useI18n();
const closeBtnRef = ref<HTMLButtonElement | null>(null);
const selectedMergeIds = reactive(new Set<string>());
const suggestions = ref<PersonMergeSuggestion[]>([]);
const faces = ref<PersonFaceItem[]>([]);
const facesLoading = ref(false);
let modalLoadSeq = 0;

const modalTitle = computed(() => {
  const name = props.targetPerson?.name.trim() || t('galleryPeopleUnnamed');
  if (props.mode === 'merge') return t('galleryPeopleMergeTitle').replace('{name}', name);
  if (props.mode === 'cover') return t('galleryPeopleCoverTitle').replace('{name}', name);
  if (props.mode === 'confirm-dup-merge') {
    return t('galleryPeopleDupMergeTitle').replace('{name}', props.dupTarget?.name ?? '');
  }
  return '';
});

function formatSimilarDist(distance: number): string {
  return t('galleryPeopleSimilarDist').replace('{d}', distance.toFixed(2));
}

function formatDupMergeBody(name: string): string {
  return t('galleryPeopleDupMergeBody').replace('{name}', name);
}

const suggestedList = computed(() => {
  const liveIds = new Set(props.allPeople.map((p) => p.id));
  return suggestions.value.filter((s) => s.personId !== props.targetPerson?.id && liveIds.has(s.personId));
});

const otherMergeCandidates = computed(() => {
  const sugIds = new Set(suggestedList.value.map((s) => s.personId));
  return props.allPeople.filter(
    (p) => !p.hidden && p.id !== props.targetPerson?.id && !sugIds.has(p.id),
  );
});

function resolveThumb(url: string): string {
  if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('http')) return url;
  return resolveDownloadUrl(url, API_BASE);
}

function initialOf(name: string): string {
  return (name.trim().charAt(0) || '?').toUpperCase();
}

function formatCount(count: number): string {
  return t(count === 1 ? 'galleryPeoplePhotoOne' : 'galleryPeoplePhotoMany').replace('{n}', String(count));
}

function toggleMergePick(id: string): void {
  if (selectedMergeIds.has(id)) selectedMergeIds.delete(id);
  else selectedMergeIds.add(id);
}

function confirmMerge(): void {
  if (!props.targetPerson || selectedMergeIds.size === 0) return;
  emit('confirm-merge', props.targetPerson.id, [...selectedMergeIds]);
}

watch(
  () => props.mode,
  (m) => {
    if (m) {
      void nextTick(() => closeBtnRef.value?.focus({ preventScroll: true }));
    }
  },
  { immediate: true },
);

watch(
  () => [props.mode, props.targetPerson?.id] as const,
  async ([mode, id]) => {
    const seq = ++modalLoadSeq;
    selectedMergeIds.clear();
    suggestions.value = [];
    faces.value = [];
    facesLoading.value = false;
    if (!mode || !id) return;
    if (mode === 'merge') {
      try {
        const detail = await photosApi.getPerson(id);
        if (seq !== modalLoadSeq) return;
        suggestions.value = detail.mergeSuggestions ?? [];
      } catch {
        if (seq === modalLoadSeq) suggestions.value = [];
      }
    } else if (mode === 'cover') {
      facesLoading.value = true;
      try {
        const res = await photosApi.personFaces(id);
        if (seq !== modalLoadSeq) return;
        faces.value = res.faces ?? [];
      } catch {
        if (seq === modalLoadSeq) faces.value = [];
      } finally {
        if (seq === modalLoadSeq) facesLoading.value = false;
      }
    }
  },
  { immediate: true },
);
</script>

<style scoped>
.pam-wrap {
  display: flex;
  flex-direction: column;
  width: min(460px, 100%);
  max-height: min(600px, calc(100dvh - 80px));
}

.pam-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 2px 0 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--ui-glass-border) 55%, transparent);
}

.pam-title {
  margin: 0;
  font-size: 15.5px;
  font-weight: 700;
  color: var(--ui-text);
}

.pam-close {
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text-secondary);
  cursor: pointer;
}

.pam-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.pam-sec-label {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--ui-text-muted);
  margin-bottom: 7px;
}

.pam-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pam-row {
  width: 100%;
  padding: 8px 10px;
  border-radius: 13px;
  border: 1px solid transparent;
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  font: inherit;
  display: flex;
  align-items: center;
  gap: 10px;
  text-align: left;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease, transform 120ms cubic-bezier(0.23, 1, 0.32, 1);
}
.pam-row:active { transform: scale(0.985); }
@media (hover: hover) and (pointer: fine) {
  .pam-row:hover { background: var(--ui-glass-btn-hover); }
}
.pam-row.is-selected {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
}

.pam-ava {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  object-fit: cover;
  flex: none;
  display: grid;
  place-items: center;
  background: var(--ui-surface-subtle);
}
.pam-ava-fb { font-weight: 700; color: var(--ui-text-secondary); }

.pam-row-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.pam-row-name { font-size: 13.5px; font-weight: 650; }
.pam-row-sub { font-size: 11.5px; color: var(--ui-text-muted); }

.pam-dist-pill {
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  border: 1px solid var(--ui-glass-accent-border);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.pam-cover-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

.pam-cover-opt {
  position: relative;
  aspect-ratio: 1;
  padding: 0;
  border-radius: 14px;
  overflow: hidden;
  border: 2px solid transparent;
  background: var(--ui-surface-subtle);
  cursor: pointer;
  transition: transform 130ms cubic-bezier(0.23, 1, 0.32, 1), border-color 140ms ease;
}
.pam-cover-opt:active { transform: scale(0.96); }
.pam-cover-opt.is-current { border-color: var(--ui-focus); }
.pam-cover-opt img { width: 100%; height: 100%; object-fit: cover; display: block; }

.pam-copy,
.pam-muted {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.5;
  color: var(--ui-text-secondary);
}

.pam-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid color-mix(in srgb, var(--ui-glass-border) 55%, transparent);
}

.pam-btn {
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
  transition: transform 120ms cubic-bezier(0.23, 1, 0.32, 1), background-color 140ms ease;
}
.pam-btn:active { transform: scale(0.97); }
.pam-btn:disabled { opacity: 0.45; cursor: default; }
.pam-btn--accent {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
}

@media (max-width: 768px), (pointer: coarse) {
  .pam-close { width: 44px; height: 44px; }
  .pam-row,
  .pam-btn { min-height: 44px; }
}
</style>
