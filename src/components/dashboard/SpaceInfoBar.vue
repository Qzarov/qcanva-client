<template>
  <div
    class="sib"
    :class="{ 'has-people': showPeople }"
    data-space-info-bar
    @contextmenu="onContextmenu"
  >
    <span class="sib-cover" aria-hidden="true">
      <img v-if="coverUrl" :src="coverUrl" alt="" decoding="async" @error="onCoverError" />
      <SpaceIcon v-else :size="16" />
    </span>

    <div class="sib-main">
      <strong class="sib-name" data-space-info-name :title="name">{{ name }}</strong>
      <div class="sib-facts">
        <span v-if="objectsLabel" class="sib-fact">{{ objectsLabel }}</span>
        <span v-if="foldersCount !== null" class="sib-fact">{{ fill('spaceInfoFolders', foldersCount) }}</span>
        <span v-if="role && role !== 'owner'" class="sib-fact sib-role">
          {{ t(role === 'editor' ? 'spaceRoleEditor' : 'spaceRoleViewer') }}
        </span>
        <span v-if="updatedLabel" class="sib-fact">{{ updatedLabel }}</span>
      </div>
    </div>

    <!-- The open Space's buttons belong to the top bar, in Files and in Media alike. -->
    <Teleport :to="actionsTo || 'body'" :disabled="!actionsTo">
      <div class="sib-actions" :class="{ 'in-bar': actionsTo }">
        <button
          v-if="canAdd && !media"
          type="button"
          :class="inPhoneBar ? [phoneButton, 'sib-add'] : 'sib-btn sib-btn--primary'"
          aria-haspopup="menu"
          :data-space-info-add="inPhoneBar ? undefined : ''"
          :data-space-top-add="inPhoneBar ? '' : undefined"
          :aria-label="addLabel"
          :title="addLabel"
          @click="emit('add', $event)"
        >
          <FolderPlus :size="inPhoneBar ? 19 : 16" aria-hidden="true" />
          <span v-if="!inPhoneBar" class="sib-btn-label">{{ addLabel }}</span>
          <ChevronDown v-if="!inPhoneBar" class="sib-btn-label" :size="14" aria-hidden="true" />
        </button>
        <!-- Who has access is the owner's to set; the hub refuses everybody else. -->
        <button
          v-if="role === 'owner'"
          type="button"
          class="sib-btn--icon"
          :class="inPhoneBar ? phoneButton : 'sib-btn'"
          data-space-info-share
          :aria-label="t('spaceInfoShare')"
          :title="t('spaceInfoShare')"
          @click="emit('share', spaceId)"
        >
          <Share2 :size="inPhoneBar ? 19 : 16" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="sib-btn--icon"
          :class="[inPhoneBar ? phoneButton : 'sib-btn', { 'is-copied': copied }]"
          data-space-info-copy-link
          :aria-label="t('copyLink')"
          :title="t('copyLink')"
          :disabled="copying"
          @click="copyLink"
        >
          <Link2 :size="inPhoneBar ? 19 : 16" aria-hidden="true" />
          <Check :size="inPhoneBar ? 19 : 16" aria-hidden="true" />
        </button>

        <!-- On a phone leaving is in «⋯»; on a computer it stays a button of its own. -->
        <button
          v-if="!inPhoneBar && role && role !== 'owner'"
          type="button"
          class="sib-btn sib-btn--leave"
          data-space-info-leave
          :aria-label="t('spaceLeave')"
          :title="t('spaceLeave')"
          @click="emit('leave')"
        >
          <LogOut :size="15" aria-hidden="true" />
          <span class="sib-btn-label">{{ t('spaceLeave') }}</span>
        </button>
      </div>
    </Teleport>

    <!-- A phone: faces in a stack, the owner first and named, the whole list under them. -->
    <div v-if="showPeople && isNarrow" class="sib-crew" role="group" :aria-label="t('spaceMembers')" data-space-info-people>
      <div ref="facesEl" class="sib-faces">
        <button
          v-if="owner"
          type="button"
          class="sib-owner"
          :class="{ 'is-open': openPerson?.id === owner.id }"
          aria-haspopup="menu"
          :aria-expanded="openPerson?.id === owner.id"
          :aria-label="`${owner.name || owner.email}, ${t('spaceRoleOwner')}`"
          :data-space-person="owner.id"
          data-space-owner
          @click="togglePerson($event, owner)"
        >
          <span class="sib-face is-owner" aria-hidden="true">{{ initialsOf(owner.name || owner.email) }}<span class="sib-crown"><Crown :size="10" /></span></span>
          <span class="sib-owner-words" aria-hidden="true">
            <span class="sib-owner-name">{{ owner.name || owner.email }}</span>
            <span class="sib-owner-role">{{ t('spaceRoleOwner') }}</span>
          </span>
        </button>
        <span class="sib-stack">
          <button
            v-for="person in faces"
            :key="person.id"
            type="button"
            class="sib-face-btn"
            :class="{ 'is-open': openPerson?.id === person.id }"
            aria-haspopup="menu"
            :aria-expanded="openPerson?.id === person.id"
            :aria-label="`${person.name || person.email}, ${t(roleKey(person))}`"
            :title="person.name || person.email"
            :data-space-person="person.id"
            @click="togglePerson($event, person)"
          >
            <span class="sib-face" aria-hidden="true">{{ initialsOf(person.name || person.email) }}</span>
          </button>
          <!-- Only a number: the list opens by the line below. -->
          <span v-if="hiddenFaces" class="sib-face-btn is-still" data-space-info-more-faces aria-hidden="true">
            <span class="sib-face is-count">+{{ hiddenFaces }}</span>
          </span>
          <button v-if="role === 'owner'" type="button" class="sib-face-btn sib-face-invite" data-space-info-invite :aria-label="t('spaceInfoInvite')" :title="t('spaceInfoInvite')" @click="emit('share', spaceId, 'people')">
            <span class="sib-face is-invite" aria-hidden="true"><UserPlus :size="17" /></span>
          </button>
        </span>
      </div>
      <button
        type="button"
        class="sib-all"
        :aria-expanded="peopleExpanded"
        data-space-info-people-more
        @click="peopleExpanded = !peopleExpanded"
      >
        <span data-space-info-members-count>{{ fill('spaceCount', membersCount ?? people.length, 'people') }}</span>
        <ChevronDown :size="14" aria-hidden="true" />
      </button>
      <div class="sib-list-wrap" :class="{ 'is-open': peopleExpanded }" :inert="!peopleExpanded || undefined">
        <ul class="sib-list" data-space-info-people-list>
          <li v-for="person in people" :key="person.id">
            <button
              type="button"
              class="sib-line"
              :class="{ 'is-owner': !person.role, 'is-open': openPerson?.id === person.id }"
              aria-haspopup="menu"
              :aria-expanded="openPerson?.id === person.id"
              :data-space-person-line="person.id"
              @click="togglePerson($event, person)"
            >
              <span class="sib-face" :class="{ 'is-owner': !person.role }" aria-hidden="true">{{ initialsOf(person.name || person.email) }}<span v-if="!person.role" class="sib-crown"><Crown :size="10" /></span></span>
              <span class="sib-line-name">{{ person.name || person.email }}</span>
              <span class="sib-line-role">{{ t(roleKey(person)) }}</span>
            </button>
          </li>
        </ul>
      </div>
    </div>

    <div v-else-if="showPeople" class="sib-people-row">
    <div ref="peopleEl" class="sib-people" :class="{ 'is-expanded': peopleExpanded, 'is-cut': peopleCut && !peopleExpanded }" role="group" :aria-label="t('spaceMembers')" data-space-info-people>
      <span class="sib-people-count" data-space-info-members-count>{{ fill('spaceCount', membersCount ?? people.length, 'people') }}</span>
      <button
        v-for="person in people"
        :key="person.id"
        type="button"
        class="sib-person"
        :class="{ 'is-open': openPerson?.id === person.id, 'is-owner': !person.role }"
        :title="person.email"
        aria-haspopup="menu"
        :aria-expanded="openPerson?.id === person.id"
        :data-space-person="person.id"
        :data-space-owner="person.role ? undefined : ''"
        @click="togglePerson($event, person)"
      >
        <span class="sib-avatar" aria-hidden="true">{{ initialsOf(person.name || person.email) }}<span v-if="!person.role" class="sib-crown"><Crown :size="9" /></span></span>
        <span class="sib-person-name">{{ person.name || person.email }}</span>
        <span class="sib-person-role">{{ t(roleKey(person)) }}</span>
      </button>
    </div>
    <button
      v-if="peopleCut || peopleExpanded"
      type="button"
      class="sib-person sib-people-more"
      :aria-expanded="peopleExpanded"
      data-space-info-people-more
      @click="togglePeople"
    >
      <span>{{ peopleExpanded ? t('spacePeopleLess') : t('spacePeopleAll').replace('{n}', String(membersCount ?? people.length)) }}</span>
      <ChevronDown :size="14" aria-hidden="true" />
    </button>
      <button v-if="role === 'owner'" type="button" class="sib-person sib-invite" data-space-info-invite :aria-label="t('spaceInfoInvite')" :title="t('spaceInfoInvite')" @click="emit('share', spaceId, 'people')">
        <UserPlus :size="15" aria-hidden="true" />
        <span class="sib-invite-word">{{ t('spaceInfoInvite') }}</span>
      </button>
    </div>
    <SpacePersonMenu
      v-if="openPerson && personAnchor"
      :key="openPerson.id"
      :person="openPerson"
      :anchor="personAnchor"
      :is-me="openPerson.id === meId"
      :owner="role === 'owner'"
      :busy="personBusy"
      :no-files="media"
      @close="closePerson()"
      @set-role="setRole"
      @show-files="showFiles"
      @copy-email="copyEmail"
      @remove="removePerson"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { Check, ChevronDown, Crown, FolderPlus, Link2, LogOut, Share2, UserPlus } from '@lucide/vue';
import SpaceIcon from '../SpaceIcon.vue';
import { getCurrentUser } from '../../api/client';
import { spacesApi, type SpaceDetails } from '../../api/spaces';
import { confirmDialog } from '../../composables/appDialog';
import { useCardPreviews } from '../../composables/useCardPreviews';
import { useI18n, type MessageKey } from '../../composables/useI18n';
import { LAYOUT, useMediaQuery } from '../../composables/layoutMedia';
import { useSpaces } from '../../composables/useSpaces';
import { copySpaceLink } from '../../composables/spaceLink';
import SpacePersonMenu from './SpacePersonMenu.vue';

const props = defineProps<{
  spaceId: string;
  mode: 'files' | 'media';
  refreshToken?: number;
  /** The place in the top bar the files page's buttons move to. */
  actionsTo?: HTMLElement | null;
}>();
const emit = defineEmits<{
  share: [spaceId: string, startWith?: 'people'];
  /** Right click or a long press on the Space: its actions (rename, delete, leave). */
  menu: [event: MouseEvent, space: { id: string; name: string }];
  add: [event: MouseEvent];
  /** Only what this person added. */
  'show-person': [personId: string];
  leave: [];
  feedback: [kind: 'success' | 'error', message: string];
}>();

const { t, locale } = useI18n();
const isNarrow = useMediaQuery(LAYOUT.dashboardDrawer);
const { spaces, load: loadSpaces } = useSpaces();
/** A phone's top bar takes round icon buttons, not labelled ones. */
const inPhoneBar = computed(() => isNarrow.value);
const media = computed(() => props.mode === 'media');
/** The gallery's top bar has its own round button. */
const phoneButton = computed(() => (media.value ? 'dp-icon-btn' : 'icon-btn'));
/** Only the files page has «Добавить» here; Media adds with the round «+». */
const addLabel = computed(() => t('spaceAdd'));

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
const canAdd = computed(() => role.value === 'owner' || role.value === 'editor');

const fill = (key: MessageKey, value: number, slot = 'n') => t(key).replace(`{${slot}}`, String(value));

const objectsLabel = computed(() => {
  const count = media.value
    ? current.value?.mediaCount ?? summary.value?.mediaCount
    : current.value?.totalCount ?? summary.value?.totalCount ?? current.value?.itemCount ?? summary.value?.itemCount;
  return typeof count === 'number' ? fill(media.value ? 'spaceInfoMedia' : 'spaceInfoObjects', count) : '';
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
const showPeople = computed(() => people.value.length > 0);
const roleKey = (person: { role?: 'editor' | 'viewer' }): MessageKey =>
  person.role === 'editor' ? 'spaceRoleEditor' : person.role === 'viewer' ? 'spaceRoleViewer' : 'spaceRoleOwner';
// ----- a long list of people: one line until asked for the rest -----
const peopleEl = ref<HTMLElement | null>(null);
const peopleExpanded = ref(false);
const peopleCut = ref(false);
function measurePeople(): void {
  const el = peopleEl.value;
  if (el && !peopleExpanded.value) peopleCut.value = el.scrollWidth > el.clientWidth + 4;
}
const peopleObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measurePeople);
watch(peopleEl, (el, old) => {
  if (old) peopleObserver?.unobserve(old);
  if (el) peopleObserver?.observe(el);
});
watch(people, () => { void nextTick(measurePeople); });
watch(() => props.spaceId, () => { peopleExpanded.value = false; peopleCut.value = false; });
onBeforeUnmount(() => peopleObserver?.disconnect());
function togglePeople(): void {
  peopleExpanded.value = !peopleExpanded.value;
  if (!peopleExpanded.value) void nextTick(() => { peopleEl.value?.scrollTo({ left: 0 }); measurePeople(); });
}

// ----- a phone: how many faces fit beside the owner and the invite button -----
const owner = computed(() => people.value.find((person) => !person.role) ?? null);
const others = computed(() => people.value.filter((person) => person.role));
const facesEl = ref<HTMLElement | null>(null);
const facesRoom = ref(4);
/** A face takes 34px of the stack: 44px to press, 10px under its neighbour. */
const FACE_STEP = 34;
function measureFaces(): void {
  const row = facesEl.value;
  if (!row?.clientWidth) return;
  const taken = (row.querySelector<HTMLElement>('.sib-owner')?.offsetWidth ?? 0)
    + (row.querySelector<HTMLElement>('.sib-face-invite') ? 44 : 0) + 20;
  facesRoom.value = Math.max(1, Math.floor((row.clientWidth - taken) / FACE_STEP));
}
const facesObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measureFaces);
watch(facesEl, (el, old) => {
  if (old) facesObserver?.unobserve(old);
  if (el) facesObserver?.observe(el);
});
watch([people, role], () => { void nextTick(measureFaces); });
onBeforeUnmount(() => facesObserver?.disconnect());
const faces = computed(() => (
  others.value.length > facesRoom.value ? others.value.slice(0, Math.max(0, facesRoom.value - 1)) : others.value
));
const hiddenFaces = computed(() => others.value.length - faces.value.length);

// ----- what can be done with one person -----
const meId = getCurrentUser()?.id ?? '';
const openPersonId = ref<string | null>(null);
const personAnchor = ref<HTMLElement | null>(null);
const personBusy = ref(false);
const openPerson = computed(() => people.value.find((person) => person.id === openPersonId.value) ?? null);
watch(() => props.spaceId, () => { openPersonId.value = null; });

function togglePerson(event: MouseEvent, person: Person): void {
  personAnchor.value = event.currentTarget as HTMLElement;
  openPersonId.value = openPersonId.value === person.id ? null : person.id;
}
function closePerson(refocus = true): void {
  openPersonId.value = null;
  if (refocus) personAnchor.value?.focus({ preventScroll: true });
}

async function setRole(next: 'editor' | 'viewer'): Promise<void> {
  const person = openPerson.value;
  const space = details.value;
  if (!person || !space) return;
  const before = space.members;
  // Shown at once, put back if the hub refuses.
  details.value = { ...space, members: before.map((member) => (member.id === person.id ? { ...member, role: next } : member)) };
  personBusy.value = true;
  try {
    await spacesApi.setRole(space.id, person.id, next);
  } catch (error) {
    if (details.value?.id === space.id) details.value = { ...details.value, members: before };
    emit('feedback', 'error', failure(error, 'spaceActionFailed'));
  } finally {
    personBusy.value = false;
  }
}

function showFiles(): void {
  const person = openPerson.value;
  closePerson();
  if (person) emit('show-person', person.id);
}

async function copyEmail(): Promise<void> {
  const email = openPerson.value?.email;
  closePerson();
  if (!email) return;
  try {
    await navigator.clipboard.writeText(email);
    emit('feedback', 'success', t('copied'));
  } catch {
    emit('feedback', 'error', t('spaceActionFailed'));
  }
}

async function removePerson(): Promise<void> {
  const person = openPerson.value;
  const spaceId = props.spaceId;
  closePerson();
  if (!person) return;
  if (person.id === meId) {
    emit('leave');
    return;
  }
  const confirmed = await confirmDialog({
    title: t('spaceRemoveMemberTitle').replace('{name}', person.name || person.email),
    message: t('spacePersonRemoveNote'),
    confirmLabel: t('spacePersonRemove'),
    cancelLabel: t('cancel'),
    danger: true,
  });
  if (!confirmed) return;
  try {
    await spacesApi.removeMember(spaceId, person.id);
    if (details.value?.id === spaceId) details.value = { ...details.value, members: details.value.members.filter((member) => member.id !== person.id) };
    void loadSpaces(true);
  } catch (error) {
    emit('feedback', 'error', failure(error, 'spaceActionFailed'));
  }
}

// ----- the link: the public one while it is on, else the one the people of the Space open -----
const copying = ref(false);
const copied = ref(false);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;
onBeforeUnmount(() => clearTimeout(copiedTimer));

async function copyLink(): Promise<void> {
  copying.value = true;
  try {
    const { open } = await copySpaceLink(props.spaceId);
    copied.value = true;
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => { copied.value = false; }, 1600);
    emit('feedback', 'success', t(open ? 'spaceLinkCopiedOpen' : 'spaceLinkCopiedMembers'));
  } catch {
    emit('feedback', 'error', t('spaceActionFailed'));
  } finally {
    copying.value = false;
  }
}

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

defineExpose({ copyLink, canAdd });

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
  display: inline-grid;
  width: 32px;
  padding: 0;
}
/* The link and the tick share one place: the button answers where it was pressed. */
.sib-btn--icon > svg {
  grid-area: 1 / 1;
  place-self: center;
  transition: opacity 160ms ease, transform 200ms cubic-bezier(0.23, 1, 0.32, 1);
}
.sib-btn--icon > svg:last-child:not(:first-child),
.sib-btn--icon.is-copied > svg:first-child {
  opacity: 0;
  transform: scale(0.8);
}
.sib-btn--icon.is-copied > svg:last-child {
  opacity: 1;
  transform: none;
  color: var(--ui-glass-accent-text);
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
  .sib-btn:hover {
    background: var(--ui-glass-btn-hover);
  }
}
.sib button:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}

/* ----- carried into the top bar ----- */
.sib-actions.in-bar { display: contents; }
.in-bar .sib-btn {
  height: var(--tb-h, 36px);
  min-width: var(--tb-h, 36px);
  border-radius: 999px;
}
.in-bar .sib-btn--icon { width: var(--tb-h, 36px); }
.in-bar .sib-btn:not(.sib-btn--icon) { flex: none; }
.in-bar .icon-btn.sib-btn--icon { display: inline-grid; }
.in-bar button:focus-visible { outline: 2px solid var(--ui-focus); outline-offset: 2px; }
/* A narrow window: the search keeps its words, the buttons keep their icons. */
@media (max-width: 1199px) {
  .in-bar .sib-btn--leave { width: var(--tb-h, 36px); padding: 0; }
  .in-bar .sib-btn--leave .sib-btn-label { display: none; }
}
@media (min-width: 768.02px) and (max-width: 999px) {
  .in-bar .sib-btn--primary { width: var(--tb-h, 36px); padding: 0; }
  .in-bar .sib-btn--primary .sib-btn-label { display: none; }
}

/* ----- the owner ----- */
.sib-avatar,
.sib-face { position: relative; }
.sib-person.is-owner .sib-avatar,
.sib-face.is-owner {
  box-shadow: 0 0 0 2px var(--ui-glass-accent-text);
}
.sib-person.is-owner .sib-person-role,
.sib-line.is-owner .sib-line-role,
.sib-owner-role { color: var(--ui-glass-accent-text); font-weight: 600; }
.sib-crown {
  position: absolute;
  top: -7px;
  right: -5px;
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--ui-glass-accent-text);
  color: var(--ui-surface-solid);
}
.sib-avatar .sib-crown { top: -6px; right: -6px; width: 13px; height: 13px; }

/* ----- a phone's people ----- */
.sib-crew { display: flex; flex: 1 0 100%; flex-direction: column; align-items: flex-start; min-width: 0; order: 2; }
.sib-faces { display: flex; align-items: center; gap: 12px; width: 100%; min-width: 0; padding-top: 6px; }
.sib-owner,
.sib-face-btn,
.sib-all,
.sib-line {
  border: 0;
  background: transparent;
  color: var(--ui-text);
  font: inherit;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.sib-owner {
  display: flex;
  flex: none;
  align-items: center;
  gap: 9px;
  min-height: 48px;
  max-width: 45%;
  padding: 0 2px;
  border-radius: 999px;
  text-align: left;
}
.sib-owner-words { display: grid; min-width: 0; line-height: 1.25; }
.sib-owner-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; }
.sib-owner-role { font-size: 11.5px; }
.sib-face {
  display: inline-grid;
  flex: none;
  place-items: center;
  box-sizing: border-box;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: var(--ui-surface-solid);
  box-shadow: inset 0 0 0 1px var(--ui-glass-border);
  color: var(--ui-text);
  font-size: 13px;
  font-weight: 700;
}
.sib-stack { display: flex; align-items: center; min-width: 0; }
.sib-face-btn { display: grid; flex: none; place-items: center; width: 44px; height: 48px; padding: 0; border-radius: 50%; }
.sib-face-btn + .sib-face-btn { margin-left: -10px; }
.sib-face-btn.is-still { cursor: default; }
/* The ring of the page's colour parts two faces that lie on each other. */
.sib-stack .sib-face:not(.is-invite) { box-shadow: inset 0 0 0 1px var(--ui-glass-border), 0 0 0 2px var(--ui-bg, var(--ui-surface-solid)); }
.sib-face.is-count { color: var(--ui-text-secondary); font-size: 12.5px; font-variant-numeric: tabular-nums; }
.sib-face.is-invite {
  background: var(--ui-glass-accent-tint), var(--ui-glass-accent-bg), var(--ui-surface-solid);
  box-shadow: inset 0 0 0 1px var(--ui-glass-accent-border), 0 0 0 2px var(--ui-bg, var(--ui-surface-solid));
  color: var(--ui-glass-accent-text);
}
.sib-face-btn + .sib-face-invite { margin-left: -4px; }
.sib-face-btn:not(.is-still):active > .sib-face,
.sib-owner:active > .sib-face { transform: scale(0.94); }
.sib-face { transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1); }
.sib-face-btn.is-open > .sib-face { box-shadow: 0 0 0 2px var(--ui-glass-accent-border); }
.sib-all {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 44px;
  padding: 0 4px;
  color: var(--ui-text-secondary);
  font-size: 13px;
  font-weight: 600;
  border-radius: 10px;
}
.sib-all svg { transition: transform 200ms cubic-bezier(0.23, 1, 0.32, 1); }
.sib-all[aria-expanded='true'] svg { transform: rotate(180deg); }
.sib-list-wrap {
  display: grid;
  grid-template-rows: 0fr;
  width: 100%;
  opacity: 0;
  visibility: hidden;
  transition: grid-template-rows 240ms cubic-bezier(0.32, 0.72, 0, 1), opacity 180ms ease, visibility 0s linear 240ms;
}
.sib-list-wrap.is-open {
  grid-template-rows: 1fr;
  opacity: 1;
  visibility: visible;
  transition: grid-template-rows 300ms cubic-bezier(0.32, 0.72, 0, 1), opacity 220ms ease, visibility 0s;
}
.sib-list { min-height: 0; margin: 0; padding: 0; overflow: hidden; list-style: none; }
.sib-line {
  display: grid;
  grid-template-columns: 40px 1fr auto;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 52px;
  padding: 6px 10px;
  border-radius: 14px;
  text-align: left;
}
.sib-line .sib-face { width: 36px; height: 36px; margin-left: 2px; font-size: 12px; }
.sib-line.is-owner { background: var(--ui-glass-btn-bg); }
.sib-line.is-open { background: var(--ui-glass-btn-hover); }
.sib-line-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; }
.sib-line-role { color: var(--ui-text-muted); font-size: 12.5px; }

.sib.has-people {
  flex-wrap: wrap;
}
.sib-people-row {
  display: flex;
  flex: 1 0 100%;
  gap: 6px;
  min-width: 0;
}
.sib-people {
  display: flex;
  flex: 0 1 auto;
  gap: 6px;
  min-width: 0;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
}
.sib-people::-webkit-scrollbar {
  display: none;
}
/* The rest is under a soft edge, and one press away. */
.sib-people.is-cut {
  mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent);
}
.sib-people.is-expanded {
  flex-wrap: wrap;
  max-height: 40vh;
  overflow: hidden auto;
}
.sib-people-more {
  color: var(--ui-text-secondary);
  padding-inline: 12px 9px;
}
.sib-people-more svg { transition: transform 180ms cubic-bezier(0.23, 1, 0.32, 1); }
.sib-people-more[aria-expanded='true'] svg { transform: rotate(180deg); }
.sib-btn--leave { color: var(--ui-danger, #d14343); }
.sib-people-count {
  flex: none;
  align-self: center;
  margin-right: 4px;
  color: var(--ui-text-muted);
  font-size: 12.5px;
}
.sib-person.is-open {
  background: var(--ui-glass-btn-hover);
  box-shadow: inset 0 0 0 1px var(--ui-glass-accent-border);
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
  /* The name shares its line with the cover, the facts take the whole next one: nothing is cut. */
  .sib { flex-wrap: wrap; }
  .sib > .sib-main { display: contents; }
  .sib .sib-name { flex: 1 1 0; min-width: 0; }
  .sib .sib-facts {
    flex: 1 0 100%;
    flex-wrap: wrap;
    order: 1;
    gap: 2px 12px;
    padding-right: 0;
    mask-image: none;
  }
  .sib > .sib-people-row { order: 2; }
  /* The people get the line: «Все N» says how many, inviting is a round button. */
  .is-cut > .sib-people-count,
  .sib-invite-word { display: none; }
  .sib-invite { justify-content: center; width: 44px; padding: 0; }
  .sib .sib-btn { border-radius: 999px; }
  .sib-people-row:has(> .is-expanded) { flex-wrap: wrap; }
  .sib-actions:not(.in-bar) {
    gap: 4px;
  }
  .sib-actions:not(.in-bar) .sib-btn {
    padding: 0;
  }
  .sib-actions:not(.in-bar) .sib-btn-label {
    display: none;
  }
}

@media (pointer: coarse) {
  .sib-btn {
    min-width: 44px;
    height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sib {
    animation: none;
  }
  .sib-list-wrap,
  .sib-list-wrap.is-open,
  .sib-face,
  .sib-all svg,
  .sib-btn,
  .sib-person {
    transition: none;
  }
}
</style>
