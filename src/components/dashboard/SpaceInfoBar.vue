<template>
  <div
    class="sib"
    :class="{ 'has-people': showPeople }"
    data-space-info-bar
    @contextmenu="onContextmenu"
  >
    <span class="sib-cover" aria-hidden="true">
      <img v-if="coverUrl" :src="coverUrl" alt="" decoding="async" @error="onCoverError" />
      <Layers v-else :size="16" />
    </span>

    <div class="sib-main">
      <strong class="sib-name" data-space-info-name :title="name">{{ name }}</strong>
      <div class="sib-facts">
        <span v-if="objectsLabel" class="sib-fact">{{ objectsLabel }}</span>
        <span v-if="foldersCount !== null" class="sib-fact">{{ fill('spaceInfoFolders', foldersCount) }}</span>
        <button
          v-if="membersCount !== null"
          type="button"
          class="sib-fact sib-members"
          data-space-info-members
          :title="membersTitle"
          :aria-label="`${fill('spaceCount', membersCount, 'people')}. ${t('spaceInfoOpenMembers')}`"
          @click="emit('share', spaceId, 'people')"
        >
          <span v-if="avatars.length && !showPeople" class="sib-avatars" aria-hidden="true">
            <span v-for="person in avatars" :key="person.id" class="sib-avatar">{{ person.initials }}</span>
          </span>
          {{ fill('spaceCount', membersCount, 'people') }}
        </button>
        <span v-if="role && role !== 'owner'" class="sib-fact sib-role">
          {{ t(role === 'editor' ? 'spaceRoleEditor' : 'spaceRoleViewer') }}
        </span>
        <span v-if="updatedLabel" class="sib-fact">{{ updatedLabel }}</span>
      </div>
    </div>

    <div class="sib-actions">
      <button
        v-if="canAdd"
        type="button"
        class="sib-btn"
        data-space-info-add
        :aria-label="t('spaceAdd')"
        :title="t('spaceAdd')"
        @click="emit('add', $event)"
      >
        <Plus :size="15" aria-hidden="true" />
        <span class="sib-btn-label">{{ t('spaceAdd') }}</span>
      </button>
      <button
        type="button"
        class="sib-btn sib-btn--primary"
        data-space-info-share
        :aria-label="t('spaceInfoShare')"
        :title="t('spaceInfoShare')"
        @click="emit('share', spaceId)"
      >
        <Share2 :size="15" aria-hidden="true" />
        <span class="sib-btn-label">{{ t('spaceInfoShare') }}</span>
      </button>

      <button
        v-if="mode === 'media'"
        type="button"
        class="sib-btn sib-btn--quiet"
        data-space-info-close
        :aria-label="t('spaceInfoAllMedia')"
        :title="t('spaceInfoAllMedia')"
        @click="emit('close')"
      >
        <X :size="15" aria-hidden="true" />
        <span class="sib-btn-label">{{ t('spaceInfoAllMedia') }}</span>
      </button>
    </div>

    <div v-if="showPeople" class="sib-people" role="group" :aria-label="t('spaceMembers')" data-space-info-people>
      <button
        v-for="person in people"
        :key="person.id"
        type="button"
        class="sib-person"
        :title="person.email"
        :data-space-person="person.id"
        @click="emit('share', spaceId, 'people')"
      >
        <span class="sib-avatar" aria-hidden="true">{{ initialsOf(person.name || person.email) }}</span>
        <span class="sib-person-name">{{ person.name || person.email }}</span>
        <span class="sib-person-role">{{ t(roleKey(person)) }}</span>
      </button>
      <button v-if="role === 'owner'" type="button" class="sib-person sib-invite" data-space-info-invite @click="emit('share', spaceId, 'people')">
        <UserPlus :size="15" aria-hidden="true" />
        <span>{{ t('spaceInfoInvite') }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Layers, Plus, Share2, UserPlus, X } from '@lucide/vue';
import { spacesApi, type SpaceDetails } from '../../api/spaces';
import { useCardPreviews } from '../../composables/useCardPreviews';
import { useI18n, type MessageKey } from '../../composables/useI18n';
import { useSpaces } from '../../composables/useSpaces';

const props = defineProps<{ spaceId: string; mode: 'files' | 'media'; refreshToken?: number }>();
const emit = defineEmits<{
  share: [spaceId: string, startWith?: 'people'];
  /** Right click or a long press on the Space: its actions (rename, delete, leave). */
  menu: [event: MouseEvent, space: { id: string; name: string }];
  close: [];
  add: [event: MouseEvent];
  feedback: [kind: 'success' | 'error', message: string];
}>();

const { t, locale } = useI18n();
const { spaces, load: loadSpaces } = useSpaces();

// ----- data: the shared summary shows at once, the details fill in -----
const details = ref<SpaceDetails | null>(null);
let seq = 0;

async function loadDetails(): Promise<void> {
  const id = props.spaceId;
  const ticket = ++seq;
  if (details.value && details.value.id !== id) details.value = null;
  try {
    const next = await spacesApi.get(id);
    if (ticket === seq && next?.id === id) details.value = next;
  } catch (error) {
    // What is on screen stays; only a bar with nothing to show says so.
    if (ticket === seq && !details.value && !summary.value) emit('feedback', 'error', failure(error, 'spaceLoadFailed'));
  }
}

const summary = computed(() => spaces.value.find((s) => s.id === props.spaceId) ?? null);
const current = computed(() => (details.value?.id === props.spaceId ? details.value : null));

watch(() => [props.spaceId, props.refreshToken], () => { void loadDetails(); }, { immediate: true });
// The shared list was reloaded and says the space changed (a member, a folder, its name).
watch(
  () => (summary.value ? `${summary.value.id}|${summary.value.updatedAt}|${summary.value.memberCount}|${summary.value.name}` : ''),
  (next, previous) => {
    if (previous && next && next.split('|')[0] === previous.split('|')[0]) void loadDetails();
  },
);
void loadSpaces();

const name = computed(() => current.value?.name ?? summary.value?.name ?? '');
const role = computed(() => current.value?.role ?? summary.value?.role ?? null);
const canAdd = computed(() => props.mode === 'files' && (role.value === 'owner' || role.value === 'editor'));

const fill = (key: MessageKey, value: number, slot = 'n') => t(key).replace(`{${slot}}`, String(value));

const objectsLabel = computed(() => {
  const media = props.mode === 'media';
  const count = media
    ? current.value?.mediaCount ?? summary.value?.mediaCount
    : current.value?.itemCount ?? summary.value?.itemCount;
  return typeof count === 'number' ? fill(media ? 'spaceInfoMedia' : 'spaceInfoObjects', count) : '';
});

const foldersCount = computed<number | null>(() => {
  // `/.qspace-direct` is where loose files live, not a folder somebody attached.
  if (current.value?.sources) return current.value.sources.filter((s) => s.yandexPath !== '/.qspace-direct').length;
  return summary.value?.sourceCount ?? null;
});

/** The owner is not in `members` (nor in `memberCount`). */
const membersCount = computed<number | null>(() => {
  if (current.value?.members) return current.value.members.length + 1;
  return typeof summary.value?.memberCount === 'number' ? summary.value.memberCount + 1 : null;
});

type Person = { id: string; name: string | null; email: string; role?: 'editor' | 'viewer' };
const people = computed<Person[]>(() => (
  current.value?.owner && current.value.members ? [current.value.owner, ...current.value.members] : []
));
const initialsOf = (label: string) =>
  label.trim().split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((part) => part[0]!.toUpperCase()).join('') || '?';
const avatars = computed(() => people.value.slice(0, 3).map((p) => ({ id: p.id, initials: initialsOf(p.name || p.email || '') })));
/** The people have a line of their own; the gallery's bar has no room for it and keeps the count. */
const showPeople = computed(() => props.mode === 'files' && people.value.length > 0);
const roleKey = (person: { role?: 'editor' | 'viewer' }): MessageKey =>
  person.role === 'editor' ? 'spaceRoleEditor' : person.role === 'viewer' ? 'spaceRoleViewer' : 'spaceRoleOwner';
const membersTitle = computed(() => people.value.map((p) => p.name || p.email).join(', ') || undefined);

const updatedLabel = computed(() => {
  const date = new Date(current.value?.updatedAt ?? summary.value?.updatedAt ?? '');
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  const text = new Intl.DateTimeFormat(locale.value === 'ru' ? 'ru' : 'en', { day: 'numeric', month: 'short', year }).format(date);
  return t('spaceInfoUpdated').replace('{date}', text);
});

// ----- cover -----
const previews = useCardPreviews();
const coverId = computed(() => current.value?.coverFileIds?.[0] ?? summary.value?.coverFileIds?.[0] ?? null);
const coverSource = computed(() => (coverId.value ? { key: `file:${coverId.value}`, fileId: coverId.value } : null));
watch(coverSource, (source) => { if (source) void previews.load([source]); }, { immediate: true });
const coverUrl = computed(() => (coverSource.value ? previews.previewOf(coverSource.value.key) : null));
function onCoverError(): void {
  if (coverSource.value) previews.onError(coverSource.value);
}

/** The gallery keeps the Space's actions in its sidebar, so there the browser's own menu stays. */
function onContextmenu(event: MouseEvent): void {
  if (props.mode !== 'files') return;
  event.preventDefault();
  event.stopPropagation();
  emit('menu', event, { id: props.spaceId, name: name.value });
}

function failure(error: unknown, fallback: MessageKey): string {
  return error instanceof Error && error.message ? error.message : t(fallback);
}
</script>

<style scoped>
.sib {
  display: flex;
  align-items: center;
  gap: 10px;
  box-sizing: border-box;
  min-height: 52px;
  min-width: 0;
  padding: 7px 12px;
  border-bottom: 1px solid var(--ui-glass-border, var(--ui-border));
  color: var(--ui-text);
  animation: sib-in 140ms ease-out;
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
  overflow: hidden;
  border-radius: 10px;
  background: var(--ui-glass-card-bg);
  box-shadow: inset 0 0 0 1px var(--ui-glass-border);
  color: var(--ui-text-secondary);
}
.sib-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.sib-main {
  display: flex;
  align-items: center;
  flex: 1 1 0;
  gap: 16px;
  min-width: 0;
}
.sib-name {
  flex: 0 1 auto;
  min-width: 4ch;
  max-width: 40%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 15px;
  font-weight: 700;
}
.sib-facts {
  display: flex;
  align-items: center;
  flex: 1 1 0;
  gap: 14px;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
  white-space: nowrap;
  font-size: 12.5px;
  color: var(--ui-text-muted);
  font-variant-numeric: tabular-nums;
}
.sib-facts::-webkit-scrollbar {
  display: none;
}
.sib-fact {
  flex: none;
}
.sib-role {
  color: var(--ui-text-secondary);
}
.sib-members {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  padding: 0 8px;
  border: 0;
  border-radius: 999px;
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text-secondary);
  font: inherit;
  cursor: pointer;
}
.sib-avatars {
  display: inline-flex;
}
.sib-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--ui-surface-solid);
  box-shadow: inset 0 0 0 1px var(--ui-glass-border);
  color: var(--ui-text);
  font-size: 9.5px;
  font-weight: 700;
}
.sib-avatar + .sib-avatar {
  margin-left: -6px;
}

.sib-actions {
  display: flex;
  align-items: center;
  flex: none;
  gap: 6px;
}
.sib-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 32px;
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--ui-glass-border);
  border-radius: 10px;
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1), background-color 140ms ease;
}
.sib-btn--icon {
  padding: 0;
}
.sib-btn--primary {
  border-color: var(--ui-glass-accent-border);
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
}
.sib-btn--quiet {
  border-color: transparent;
  background: transparent;
  color: var(--ui-text-secondary);
}
.sib-btn:active {
  transform: scale(0.97);
}
@media (hover: hover) and (pointer: fine) {
  .sib-btn:hover,
  .sib-members:hover {
    background: var(--ui-glass-btn-hover);
  }
}
.sib button:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}

.sib.has-people {
  flex-wrap: wrap;
}
.sib-people {
  display: flex;
  flex: 1 0 100%;
  gap: 6px;
  min-width: 0;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
}
.sib-people::-webkit-scrollbar {
  display: none;
}
.sib-person {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 7px;
  height: 32px;
  max-width: 260px;
  padding: 0 11px 0 6px;
  border: 0;
  border-radius: 999px;
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
  transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1), background-color 140ms ease;
}
.sib-person:active {
  transform: scale(0.97);
}
.sib-person-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sib-person-role {
  flex: none;
  color: var(--ui-text-muted);
}
.sib-invite {
  padding-inline: 11px 13px;
  color: var(--ui-glass-accent-text);
  font-weight: 600;
}
@media (hover: hover) and (pointer: fine) {
  .sib-person:hover {
    background: var(--ui-glass-btn-hover);
  }
}
@media (pointer: coarse) {
  .sib-person {
    height: 44px;
  }
}
@media (max-width: 640px) {
  .sib {
    gap: 8px;
    padding: 6px 8px;
  }
  .sib-cover {
    width: 32px;
    height: 32px;
  }
  .sib-main {
    flex-direction: column;
    align-items: stretch;
    gap: 2px;
  }
  .sib-name {
    max-width: 100%;
    font-size: 14px;
  }
  .sib-facts {
    flex: none;
    gap: 10px;
    font-size: 12px;
    /* What does not fit scrolls under a soft edge instead of a cut word. */
    padding-right: 14px;
    mask-image: linear-gradient(to right, #000 calc(100% - 18px), transparent);
  }
  .sib-members {
    order: -1;
  }
  .sib-actions {
    gap: 4px;
  }
  .sib-btn {
    padding: 0;
  }
  .sib-btn-label {
    display: none;
  }
}

@media (pointer: coarse) {
  .sib-btn {
    min-width: 44px;
    height: 44px;
  }
  /* A 28px pill with a 44px touch area. */
  .sib-members {
    position: relative;
    min-height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sib {
    animation: none;
  }
  .sib-btn,
  .sib-person {
    transition: none;
  }
}
</style>
