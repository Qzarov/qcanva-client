<template>
  <div class="sib" data-space-info-bar>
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
          @click="emit('share', spaceId)"
        >
          <span v-if="avatars.length" class="sib-avatars" aria-hidden="true">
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

      <div v-if="role" ref="menuRootEl" class="sib-menu-root" @keydown="onMenuKeydown">
        <UiMenu :open="menuOpen" panel-class="sib-menu" @toggle="toggleMenu">
          <template #trigger="{ toggle }">
            <button
              ref="menuTriggerEl"
              type="button"
              class="sib-btn sib-btn--icon"
              data-space-info-menu
              aria-haspopup="menu"
              :aria-expanded="menuOpen"
              :aria-label="t('spaceInfoMore')"
              :title="t('spaceInfoMore')"
              @click.stop="toggle"
            >
              <Ellipsis :size="16" aria-hidden="true" />
            </button>
          </template>
          <button v-if="role === 'owner'" type="button" class="sib-menu-item" role="menuitem" data-space-info-rename @click="renameSpace">
            <Pencil :size="15" aria-hidden="true" />
            <span>{{ t('spaceInfoRename') }}</span>
          </button>
          <div v-if="role === 'owner'" class="sib-menu-sep" role="separator"></div>
          <button type="button" class="sib-menu-item sib-menu-item--danger" role="menuitem" data-space-info-remove @click="removeSpace">
            <Trash2 v-if="role === 'owner'" :size="15" aria-hidden="true" />
            <LogOut v-else :size="15" aria-hidden="true" />
            <span>{{ t(role === 'owner' ? 'spaceInfoRemove' : 'spaceLeave') }}</span>
          </button>
        </UiMenu>
      </div>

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
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { Ellipsis, Layers, LogOut, Pencil, Plus, Share2, Trash2, X } from '@lucide/vue';
import { getCurrentUser } from '../../api/client';
import { spacesApi, type SpaceDetails } from '../../api/spaces';
import { confirmDialog, promptDialog } from '../../composables/appDialog';
import { registerBackHandler } from '../../composables/useBackHandler';
import { useCardPreviews } from '../../composables/useCardPreviews';
import { useI18n, type MessageKey } from '../../composables/useI18n';
import { useSpaces } from '../../composables/useSpaces';
import UiMenu from '../ui/UiMenu.vue';

const props = defineProps<{ spaceId: string; mode: 'files' | 'media'; refreshToken?: number }>();
const emit = defineEmits<{
  share: [spaceId: string];
  close: [];
  renamed: [];
  removed: [];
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

const people = computed(() => (
  current.value?.owner && current.value.members ? [current.value.owner, ...current.value.members] : []
));
const initialsOf = (label: string) =>
  label.trim().split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((part) => part[0]!.toUpperCase()).join('') || '?';
const avatars = computed(() => people.value.slice(0, 3).map((p) => ({ id: p.id, initials: initialsOf(p.name || p.email || '') })));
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

// ----- the ⋯ menu -----
const menuOpen = ref(false);
const menuRootEl = ref<HTMLElement | null>(null);
const menuTriggerEl = ref<HTMLButtonElement | null>(null);
let releaseBack: (() => void) | null = null;

const menuItems = () => Array.from(menuRootEl.value?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
const isOutside = (event: Event) => !menuRootEl.value?.contains(event.target as Node | null);
const onOutside = (event: Event) => { if (isOutside(event)) closeMenu(); };

function openMenu(): void {
  menuOpen.value = true;
  document.addEventListener('pointerdown', onOutside, true);
  // Scrolling hides the gallery's top chrome, the menu with it.
  document.addEventListener('scroll', onOutside, true);
  releaseBack = registerBackHandler(() => { closeMenu(); return true; });
  void nextTick(() => menuItems()[0]?.focus({ preventScroll: true }));
}

function closeMenu(refocus = false): void {
  if (!menuOpen.value) return;
  menuOpen.value = false;
  document.removeEventListener('pointerdown', onOutside, true);
  document.removeEventListener('scroll', onOutside, true);
  releaseBack?.();
  releaseBack = null;
  if (refocus) menuTriggerEl.value?.focus({ preventScroll: true });
}

function toggleMenu(): void {
  if (menuOpen.value) closeMenu();
  else openMenu();
}

function onMenuKeydown(event: KeyboardEvent): void {
  if (!menuOpen.value) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closeMenu(true);
    return;
  }
  if (event.key === 'Tab') {
    closeMenu();
    return;
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  const items = menuItems();
  const at = items.indexOf(document.activeElement as HTMLButtonElement);
  const step = event.key === 'ArrowDown' ? 1 : -1;
  items[(at + step + items.length) % items.length]?.focus();
}

watch(() => props.spaceId, () => closeMenu());
onBeforeUnmount(() => closeMenu());

// ----- actions on the whole space -----
function failure(error: unknown, fallback: MessageKey = 'spaceActionFailed'): string {
  return error instanceof Error && error.message ? error.message : t(fallback);
}

async function renameSpace(): Promise<void> {
  closeMenu(true);
  const id = props.spaceId;
  const before = name.value;
  const next = (await promptDialog({
    title: t('spaceNamePlaceholder'),
    confirmLabel: t('save'),
    cancelLabel: t('cancel'),
    value: before,
    maxLength: 200,
  }))?.trim();
  if (!next || next === before) return;
  try {
    const updated = await spacesApi.rename(id, next);
    if (updated?.id === props.spaceId) details.value = updated;
    await loadSpaces(true);
    emit('renamed');
  } catch (error) {
    emit('feedback', 'error', failure(error));
  }
}

async function removeSpace(): Promise<void> {
  closeMenu(true);
  const id = props.spaceId;
  const isOwner = role.value === 'owner';
  const me = getCurrentUser()?.id;
  if (!isOwner && !me) return;
  const confirmed = await confirmDialog({
    title: t(isOwner ? 'spaceDeleteTitle' : 'spaceLeaveTitle').replace('{name}', name.value),
    message: t('spaceInfoFilesStay'),
    confirmLabel: t(isOwner ? 'delete' : 'spaceLeave'),
    cancelLabel: t('cancel'),
    danger: true,
  });
  if (!confirmed) return;
  try {
    if (isOwner) await spacesApi.remove(id);
    else await spacesApi.removeMember(id, me!);
    await loadSpaces(true);
    emit('removed');
  } catch (error) {
    emit('feedback', 'error', failure(error));
  }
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

.sib-menu-root {
  display: inline-flex;
}
.sib-menu-root :deep(.sib-menu) {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: var(--z-popover);
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 210px;
  padding: 6px;
  border: 1px solid var(--ui-glass-border);
  border-radius: 13px;
  background: var(--ui-glass-tint), var(--ui-surface-solid);
  box-shadow: var(--ui-glass-surface-shadow);
  transform-origin: top right;
  animation: sib-menu-in 130ms cubic-bezier(0.23, 1, 0.32, 1);
}
@keyframes sib-menu-in {
  from { opacity: 0; transform: scale(0.96); }
}
.sib-menu-item {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 34px;
  padding: 0 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--ui-text);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.sib-menu-item:hover,
.sib-menu-item:focus-visible {
  background: var(--ui-glass-btn-hover);
}
.sib-menu-item--danger {
  color: var(--ui-danger-foreground);
}
.sib-menu-item--danger:hover,
.sib-menu-item--danger:focus-visible {
  background: var(--ui-danger-soft);
}
.sib-menu-sep {
  height: 1px;
  margin: 4px 6px;
  background: var(--ui-glass-border);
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
  .sib-menu-item {
    min-height: 44px;
  }
  /* A 28px pill with a 44px touch area. */
  .sib-members {
    position: relative;
    min-height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sib,
  .sib-menu-root :deep(.sib-menu) {
    animation: none;
  }
  .sib-btn {
    transition: none;
  }
}
</style>
