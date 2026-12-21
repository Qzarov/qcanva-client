<template>
  <div class="ssl" :class="{ 'ssl--touch': touch }">
    <button
      type="button"
      class="ssl-row ssl-row--shared"
      :class="{ 'is-checked': inSharedWithMe }"
      role="menuitemcheckbox"
      :aria-checked="inSharedWithMe"
      data-save-shared-row="shared"
      @click="emit('toggle-shared')"
    >
      <Users :size="15" class="ssl-shared-icon" aria-hidden="true" />
      <span class="ssl-name">{{ t('sharedWithMe') }}</span>
      <span class="ssl-check" aria-hidden="true"><Check v-if="inSharedWithMe" :size="12" /></span>
    </button>

    <div class="ssl-sec">{{ t('saveSharedMyAlbums') }}</div>
    <div class="ssl-list" role="group" :aria-label="t('saveSharedMyAlbums')">
      <button
        v-for="album in albums"
        :key="album.id"
        type="button"
        class="ssl-row"
        :class="{ 'is-checked': albumIds.includes(album.id) }"
        role="menuitemcheckbox"
        :aria-checked="albumIds.includes(album.id)"
        :data-save-shared-album="album.id"
        @click="emit('toggle-album', album.id)"
      >
        <span class="ssl-dot" :style="{ background: albumColor(album.id) }" aria-hidden="true"></span>
        <span class="ssl-name">{{ album.name }}</span>
        <span class="ssl-check" aria-hidden="true"><Check v-if="albumIds.includes(album.id)" :size="12" /></span>
      </button>
      <p v-if="!albums.length" class="ssl-empty">{{ t('saveSharedNoAlbums') }}</p>
    </div>

    <form class="ssl-new" @submit.prevent="submitNew">
      <input
        v-model="draft"
        type="text"
        class="ssl-new-input"
        :placeholder="t('photosPanelNewAlbum')"
        :aria-label="t('photosPanelNewAlbum')"
        maxlength="120"
      />
      <button type="submit" class="ssl-new-btn" :disabled="!draft.trim()" :aria-label="t('saveSharedCreateAlbum')">
        <Plus :size="15" aria-hidden="true" />
      </button>
    </form>

    <button v-if="saved" type="button" class="ssl-remove" data-save-shared-remove @click="emit('remove')">
      {{ t('saveSharedRemoveAll') }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { Check, Plus, Users } from '@lucide/vue';
import { useI18n } from '../../composables/useI18n';

/** The «Куда добавить» checklist shared by the desktop menu and the phone sheet. */
defineProps<{
  inSharedWithMe: boolean;
  albumIds: string[];
  albums: Array<{ id: string; name: string }>;
  saved: boolean;
  touch?: boolean;
}>();
const emit = defineEmits<{
  'toggle-shared': [];
  'toggle-album': [id: string];
  'create-album': [name: string];
  remove: [];
}>();

const { t } = useI18n();
const draft = ref('');
const COLORS = ['#ff8fa3', '#44cf6e', '#53dfdd', '#9db4ff', '#c9a2ff', '#ffad6b'];

/** A stable dot colour per album (albums have no colour of their own). */
function albumColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return COLORS[Math.abs(hash) % COLORS.length]!;
}

function submitNew() {
  const name = draft.value.trim();
  if (!name) return;
  emit('create-album', name);
  draft.value = '';
}
</script>

<style scoped>
.ssl { display: flex; flex-direction: column; gap: 2px; }
.ssl-row {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  min-height: 36px;
  padding: 6px 9px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: transparent;
  color: var(--ui-text);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: background-color 120ms ease, transform 120ms cubic-bezier(0.23, 1, 0.32, 1);
}
.ssl-row:active { transform: scale(0.985); }
.ssl-row:focus-visible { outline: 2px solid var(--ui-focus); outline-offset: 1px; }
@media (hover: hover) and (pointer: fine) {
  .ssl-row:hover { background: var(--ui-glass-btn-hover); }
}
.ssl-row--shared { margin-bottom: 4px; background: var(--ui-surface-subtle); font-weight: 600; }
.ssl-row--shared.is-checked { border-color: var(--ui-glass-accent-border); background: var(--ui-glass-accent-bg); }
.ssl-shared-icon { flex: none; color: var(--ui-glass-accent-text); }
.ssl-dot { width: 9px; height: 9px; flex: none; border-radius: 50%; }
.ssl-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ssl-check {
  display: inline-grid;
  place-items: center;
  width: 18px;
  height: 18px;
  flex: none;
  border: 1.5px solid var(--ui-text-muted);
  border-radius: 6px;
  transition: background-color 120ms ease, border-color 120ms ease;
}
.ssl-row.is-checked .ssl-check { border-color: var(--ui-brand); background: var(--ui-brand); color: var(--ui-brand-on); }
.ssl-sec { padding: 6px 6px 4px; color: var(--ui-text-muted); font-size: 11px; font-weight: 600; }
.ssl-list { display: flex; flex-direction: column; gap: 2px; max-height: 220px; overflow-y: auto; }
.ssl-empty { padding: 4px 9px; color: var(--ui-text-muted); font-size: 12px; }
.ssl-new { display: flex; gap: 6px; margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--ui-border); }
.ssl-new-input {
  flex: 1;
  min-width: 0;
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--ui-border);
  border-radius: 9px;
  background: var(--ui-surface-subtle);
  color: var(--ui-text);
  font: inherit;
  font-size: 12.5px;
}
.ssl-new-btn {
  display: inline-grid;
  place-items: center;
  width: 34px;
  height: 34px;
  flex: none;
  border: 1px solid var(--ui-glass-accent-border);
  border-radius: 9px;
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  cursor: pointer;
}
.ssl-new-btn:disabled { opacity: 0.5; cursor: default; }
.ssl-remove {
  width: 100%;
  margin-top: 6px;
  padding: 8px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--ui-danger-foreground);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}
@media (hover: hover) and (pointer: fine) {
  .ssl-remove:hover { background: var(--ui-danger-soft); }
}
.ssl--touch .ssl-row { min-height: 46px; padding: 8px 10px; font-size: 14.5px; }
.ssl--touch .ssl-list { max-height: none; }
.ssl--touch .ssl-new-input, .ssl--touch .ssl-new-btn { height: 44px; font-size: 14px; }
.ssl--touch .ssl-new-btn { width: 44px; }
</style>
