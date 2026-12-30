<!--
  Compact edge-to-edge scrolling Hero for an open person in Gallery (/media/people/:id),
  modeled 1-to-1 on SpaceInfoBar.vue (.sib) and mounted inside PhotosFeed's #lead slot.
  Teleports its action buttons into DrivePhotos's .dp-top-right (.space-top-actions).
-->
<template>
  <div class="sib gph" data-testid="person-hero">
    <button
      v-if="person"
      type="button"
      class="sib-cover gph-cover"
      :title="t('galleryPeopleChangeCover')"
      :aria-label="t('galleryPeopleChangeCover')"
      data-testid="person-hero-cover"
      @click="emit('pick-cover', person.id)"
    >
      <img v-if="coverUrl" :src="coverUrl" alt="" decoding="async" />
      <Users v-else :size="16" aria-hidden="true" />
    </button>
    <span v-else class="sib-cover gph-cover" aria-hidden="true">
      <Users :size="16" />
    </span>

    <div class="sib-main">
      <div class="gph-name-wrap">
        <template v-if="person && editing">
          <input
            ref="inputEl"
            v-model="draftName"
            type="text"
            class="gph-rename-input"
            :placeholder="t('galleryPeopleAddName')"
            data-testid="person-hero-rename-input"
            @keydown.enter.prevent="commitRename"
            @keydown.esc.prevent="cancelRename"
            @blur="commitRename"
          />
        </template>
        <template v-else-if="person">
          <strong
            class="sib-name gph-name-clickable"
            :title="person.name || t('galleryPeopleAddName')"
            data-testid="person-hero-name"
            @click="startRename"
          >
            {{ person.name.trim() || t('galleryPeopleAddName') }}
          </strong>
          <button
            type="button"
            class="gph-edit-btn"
            :aria-label="t('rename')"
            :title="t('rename')"
            data-testid="person-hero-rename-btn"
            @click="startRename"
          >
            <Pencil :size="13" aria-hidden="true" />
          </button>
        </template>
        <strong v-else class="sib-name" data-testid="person-hero-name">
          {{ multiLabel }}
        </strong>
      </div>

      <div class="sib-facts">
        <span class="sib-fact">{{ countLabel }}</span>
        <span v-if="person && person.sharedCount > 0 && scope === 'all'" class="sib-fact">
          {{ fmt('galleryPeopleSharedCount', { n: person.sharedCount }) }}
        </span>
        <span v-if="person?.birthDate" class="sib-fact">
          {{ person.birthDate }}
        </span>
        <span v-if="!person" class="sib-fact">
          {{ t('galleryPeopleJoint') }}
        </span>
      </div>
    </div>

    <!-- Single compact «⋯» menu trigger teleported into .dp-top-right (32x32 desktop, 44x44 mobile) -->
    <Teleport :to="actionsTo || 'body'" :disabled="!actionsTo">
      <div v-if="person" class="sib-actions" :class="{ 'in-bar': Boolean(actionsTo) }">
        <button
          type="button"
          :class="inPhoneBar ? 'dp-icon-btn gph-more-mob' : 'sib-btn sib-btn--icon'"
          data-testid="hero-more"
          aria-haspopup="menu"
          :aria-label="t('spaceActionsMenu')"
          :title="t('spaceActionsMenu')"
          @click.stop="emit('more', $event, person)"
        >
          <Ellipsis :size="inPhoneBar ? 19 : 16" aria-hidden="true" />
        </button>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { Ellipsis, Pencil, Users } from '@lucide/vue';
import { computed, nextTick, ref } from 'vue';
import { API_BASE } from '../../api/client';
import { resolveDownloadUrl } from '../../api/drive';
import type { PersonSummary } from '../../api/photos';
import { LAYOUT, useMediaQuery } from '../../composables/layoutMedia';
import { useI18n } from '../../composables/useI18n';

const props = withDefaults(defineProps<{
  people: readonly PersonSummary[];
  totalPhotos?: number | null;
  scope?: 'all' | 'mine';
  actionsTo?: HTMLElement | null;
}>(), {
  totalPhotos: null,
  scope: 'all',
  actionsTo: null,
});

const emit = defineEmits<{
  (e: 'rename', personId: string, name: string): void;
  (e: 'pick-cover', personId: string): void;
  (e: 'more', event: MouseEvent, person: PersonSummary): void;
}>();

const { t } = useI18n();
const isNarrow = useMediaQuery(LAYOUT.dashboardDrawer);
const inPhoneBar = computed(() => isNarrow.value);

const person = computed(() => (props.people.length === 1 ? props.people[0]! : null));
const coverUrl = computed(() => {
  const raw = person.value?.thumbUrl;
  if (!raw) return null;
  if (raw.startsWith('data:') || raw.startsWith('blob:') || raw.startsWith('http')) return raw;
  return resolveDownloadUrl(raw, API_BASE);
});

const multiLabel = computed(() =>
  props.people.map((p) => p.name.trim() || t('galleryPeopleUnnamed')).join(' + '),
);

const effectiveCount = computed(() => {
  if (props.totalPhotos !== null && props.totalPhotos !== undefined) return props.totalPhotos;
  return person.value?.count ?? 0;
});

function fmt(key: Parameters<typeof t>[0], vars: Record<string, string | number>): string {
  let out: string = t(key);
  for (const [k, v] of Object.entries(vars)) out = out.replace(`{${k}}`, String(v));
  return out;
}

const countLabel = computed(() => {
  const n = effectiveCount.value;
  return fmt(n === 1 ? 'galleryPeoplePhotoOne' : 'galleryPeoplePhotoMany', { n });
});

const editing = ref(false);
const draftName = ref('');
const inputEl = ref<HTMLInputElement | null>(null);

function startRename(): void {
  if (!person.value) return;
  draftName.value = person.value.name;
  editing.value = true;
  void nextTick(() => {
    inputEl.value?.focus();
    inputEl.value?.select();
  });
}

function cancelRename(): void {
  editing.value = false;
}

function commitRename(): void {
  if (!editing.value || !person.value) return;
  editing.value = false;
  const next = draftName.value.trim();
  if (next !== person.value.name.trim()) {
    emit('rename', person.value.id, next);
  }
}

defineExpose({ startRename });
</script>

<style scoped>
.sib {
  display: flex;
  align-items: center;
  gap: 10px;
  box-sizing: border-box;
  min-height: 52px;
  min-width: 0;
  padding: 7px 14px;
  border-bottom: 1px solid var(--ui-glass-border, var(--ui-border));
  color: var(--ui-text);
  animation: sib-in 150ms cubic-bezier(0.23, 1, 0.32, 1);
}
@keyframes sib-in {
  from { opacity: 0; }
}

.sib-cover {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 0;
  overflow: hidden;
  border-radius: 50%;
  background: var(--ui-glass-card-bg);
  box-shadow: inset 0 0 0 1px var(--ui-glass-border);
  color: var(--ui-text-secondary);
  cursor: pointer;
  transition: transform 130ms cubic-bezier(0.23, 1, 0.32, 1);
}
.sib-cover:active { transform: scale(0.95); }
.sib-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.sib-main {
  display: flex;
  align-items: center;
  flex: 1 1 0;
  gap: 14px;
  min-width: 0;
}

.gph-name-wrap {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: 0 1 auto;
  min-width: 0;
}

.sib-name {
  min-width: 3ch;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 15px;
  font-weight: 700;
}

.gph-name-clickable { cursor: text; }

.gph-edit-btn {
  display: inline-grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--ui-text-muted);
  cursor: pointer;
  flex: none;
  transition: background-color 140ms ease, color 140ms ease;
}
@media (hover: hover) and (pointer: fine) {
  .gph-edit-btn:hover {
    background: var(--ui-glass-btn-hover);
    color: var(--ui-text);
  }
}

.gph-rename-input {
  height: 30px;
  min-width: 150px;
  padding: 0 10px;
  border-radius: 9px;
  border: 1px solid var(--ui-glass-accent-border);
  background: var(--ui-surface-solid);
  color: var(--ui-text);
  font: inherit;
  font-size: 14.5px;
  font-weight: 700;
  outline: none;
}

.sib-facts {
  display: flex;
  align-items: center;
  flex: 1 1 0;
  gap: 12px;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
  white-space: nowrap;
  font-size: 12.5px;
  color: var(--ui-text-muted);
  font-variant-numeric: tabular-nums;
}
.sib-facts::-webkit-scrollbar { display: none; }
.sib-fact { flex: none; }

.sib-actions {
  display: flex;
  align-items: center;
  flex: none;
  gap: 6px;
}
.sib-actions.in-bar { display: contents; }

.sib-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 32px;
  height: 32px;
  padding: 0 11px;
  border: 1px solid var(--ui-glass-border);
  border-radius: 999px;
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: transform 130ms cubic-bezier(0.23, 1, 0.32, 1), background-color 140ms ease;
}
.sib-btn--icon { width: 32px; padding: 0; }
.sib-btn:active { transform: scale(0.96); }
@media (hover: hover) and (pointer: fine) {
  .sib-btn:hover { background: var(--ui-glass-btn-hover); }
}

@media (max-width: 640px) {
  .sib {
    flex-wrap: wrap;
    gap: 4px 8px;
    padding: 7px 10px;
  }
  .sib-cover { width: 32px; height: 32px; }
  .sib-main { display: contents; }
  .gph-name-wrap { flex: 1 1 0; min-width: 0; }
  .sib-name { font-size: 14px; }
  .sib-facts {
    flex: 1 0 100%;
    flex-wrap: wrap;
    gap: 2px 10px;
    font-size: 12px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sib,
  .sib-cover,
  .sib-btn {
    animation: none;
    transition: none;
  }
}
</style>
