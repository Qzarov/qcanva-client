<!--
  One notification: who, what they do, to what. With `swipe` (a phone) the answer is a swipe: right
  agrees, left refuses; the words at the edges say which is which, and the same two buttons stay for
  a keyboard and a screen reader. With a mouse the buttons are simply there.
-->
<template>
  <div class="nr" :class="{ 'is-unread': !item.readAt, 'is-swiping': dx !== 0 }" :data-notification-row="item.id" @click="onClick">
    <div v-if="canSwipe && dx" class="nr-under" :class="[dx > 0 ? 'is-yes' : 'is-no', { 'is-armed': armed }]" aria-hidden="true">
      <span class="nr-under-in"><component :is="dx > 0 ? Check : X" :size="20" />{{ dx > 0 ? yes.label : no.label }}</span>
    </div>
    <div
      ref="face"
      class="nr-face"
      :style="dx ? { transform: `translateX(${dx}px)` } : undefined"
      @pointerdown="onDown"
      @pointermove="onMove"
      @pointerup="onUp"
      @pointercancel="onCancel"
    >
      <span class="nr-avatar" aria-hidden="true">{{ initial }}</span>
      <div class="nr-main">
        <div class="nr-top">
          <span v-if="item.actor" class="nr-actor" @click.stop>
            <AuthorContactPopover :person="person!" :in-modal="swipe" @added="added = true">
              <span class="nr-name" :title="inBook ? undefined : t('authorAddToContacts')">
                <span class="nr-name-text">{{ item.actor.name }}</span>
                <UserPlus v-if="!inBook" :size="15" :aria-label="t('authorAddToContacts')" />
                <ChevronRight v-else :size="14" aria-hidden="true" />
              </span>
            </AuthorContactPopover>
          </span>
          <span class="nr-time">{{ time }}</span>
          <span v-if="!item.readAt" class="nr-dot" role="img" :aria-label="t('notificationsUnread')"></span>
        </div>
        <p class="nr-text">{{ what }}</p>
        <p class="nr-title">{{ item.title }}</p>
        <template v-if="pending">
          <p v-if="swipe" class="nr-hint" aria-hidden="true">
            <span><ArrowLeft :size="14" />{{ no.label }}</span>
            <span class="is-yes">{{ yes.label }}<ArrowRight :size="14" /></span>
          </p>
          <div class="nr-actions" :class="{ 'is-spoken': swipe }" @click.stop>
            <button type="button" class="nr-btn is-yes" :disabled="busy" v-bind="yes.attrs" @click="emit('act', yes.action)">{{ yes.label }}</button>
            <button type="button" class="nr-btn" :disabled="busy" v-bind="no.attrs" @click="emit('act', no.action)">{{ no.label }}</button>
          </div>
        </template>
        <p v-else-if="state" class="nr-state"><Check v-if="item.actionState === 'accepted'" :size="14" aria-hidden="true" />{{ state }}</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { ArrowLeft, ArrowRight, Check, ChevronRight, UserPlus, X } from '@lucide/vue';
import type { NotificationActAction, NotificationItem } from '../../api/notifications';
import { useContacts } from '../../composables/useContacts';
import { useI18n } from '../../composables/useI18n';
import { emitQSpaceHaptic } from '../../composables/usePinchGridZoom';
import AuthorContactPopover, { type AuthorContactPerson } from '../sharing/AuthorContactPopover.vue';

const props = defineProps<{ item: NotificationItem; swipe: boolean; busy: boolean }>();
const emit = defineEmits<{ open: []; act: [action: NotificationActAction] }>();
const { t, locale } = useI18n();
const { contacts } = useContacts();

const isRequest = computed(() => props.item.kind === 'access_request_created');
const pending = computed(() => props.item.actionState === 'pending' && props.item.kind !== 'access_request_resolved');
const yes = computed(() => (isRequest.value
  ? { action: 'approve_request' as const, label: t('notificationsApprove'), attrs: { 'data-notification-approve': props.item.id } }
  : { action: 'accept' as const, label: t('sharedPendingAdd'), attrs: { 'data-notification-accept': props.item.id } }));
const no = computed(() => (isRequest.value
  ? { action: 'decline_request' as const, label: t('notificationsDecline'), attrs: { 'data-notification-decline': props.item.id } }
  : { action: 'decline' as const, label: t('sharedPendingHide'), attrs: { 'data-notification-decline': props.item.id } }));

const what = computed(() => {
  const { kind, targetType, payload } = props.item;
  if (kind === 'share_invite') return t(targetType === 'space' ? 'notificationsInvitesToSpace' : 'notificationsShares');
  if (kind === 'access_request_resolved') return t(payload?.status === 'approved' ? 'notificationsGrants' : 'notificationsRefuses');
  return t(['edit', 'editor', 'contributor'].includes(String(payload?.requestedRole)) ? 'notificationsAsksEdit' : 'notificationsAsksView');
});
const state = computed(() => {
  if (props.item.actionState === 'accepted') return t(isRequest.value ? 'notificationsStateApproved' : 'notificationsStateAccepted');
  if (props.item.actionState === 'declined') return t(isRequest.value ? 'notificationsStateRequestDeclined' : 'notificationsStateDeclined');
  return '';
});

const person = computed<AuthorContactPerson | null>(() => {
  const actor = props.item.actor;
  return actor ? { id: actor.id, name: actor.name, handle: actor.handle, telegramUsername: actor.telegramUsername, isContact: actor.isContact } : null;
});
const added = ref(false);
const inBook = computed(() => added.value || Boolean(props.item.actor?.isContact)
  || contacts.value.some((contact) => (contact.userId ?? contact.contactUserId) === props.item.actor?.id));
const initial = computed(() => (props.item.actor?.name || props.item.title).trim().charAt(0).toUpperCase() || '?');

/** Today it is an hour, before today a day: both would not fit the line. */
const time = computed(() => {
  const date = new Date(props.item.createdAt);
  if (Number.isNaN(date.getTime())) return '';
  const today = date.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(locale.value === 'ru' ? 'ru' : 'en', today ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' }).format(date);
});

// ----- swipe: 1:1 under the finger, decided by distance or speed -----
const LOCK = 10;
const face = ref<HTMLElement | null>(null);
const dx = ref(0);
const canSwipe = computed(() => props.swipe && pending.value && !props.busy);
const armAt = () => Math.min(120, (face.value?.offsetWidth ?? 320) * 0.32);
const armed = computed(() => Math.abs(dx.value) >= armAt());
let start: { id: number; x: number; y: number; locked: boolean } | null = null;
let last = { x: 0, at: 0, speed: 0 };
let swallowClick = false;

function onDown(event: PointerEvent): void {
  swallowClick = false;
  if (!canSwipe.value || start || !event.isPrimary) return;
  // A running return is caught where it is.
  const now = dx.value && face.value && typeof DOMMatrixReadOnly === 'function' ? new DOMMatrixReadOnly(getComputedStyle(face.value).transform).m41 : 0;
  face.value?.getAnimations?.().forEach((animation) => animation.cancel());
  dx.value = now;
  start = { id: event.pointerId, x: event.clientX - now, y: event.clientY, locked: now !== 0 };
  last = { x: event.clientX, at: event.timeStamp, speed: 0 };
}

function onMove(event: PointerEvent): void {
  if (!start || event.pointerId !== start.id) return;
  const x = event.clientX - start.x;
  if (!start.locked) {
    if (Math.abs(event.clientY - start.y) > LOCK) { start = null; return; }
    if (Math.abs(x) < LOCK) return;
    start.locked = true;
    // The row starts under the finger, not a step behind it.
    start.x += Math.sign(x) * LOCK;
    face.value?.setPointerCapture?.(event.pointerId);
  }
  const was = armed.value;
  dx.value = event.clientX - start.x;
  if (armed.value && !was) emitQSpaceHaptic('tick');
  const passed = event.timeStamp - last.at;
  if (passed > 0) last = { x: event.clientX, at: event.timeStamp, speed: (event.clientX - last.x) / passed };
}

function onUp(event: PointerEvent): void {
  if (!start || event.pointerId !== start.id) return;
  const moved = start.locked;
  start = null;
  if (!moved) return;
  swallowClick = true;
  const flick = Math.abs(dx.value) > 36 && Math.abs(last.speed) > 0.5 && Math.sign(last.speed) === Math.sign(dx.value) && event.timeStamp - last.at < 80;
  const answer = armed.value || flick ? (dx.value > 0 ? yes.value.action : no.value.action) : null;
  settle();
  if (answer) emit('act', answer);
}
function onCancel(): void {
  start = null;
  settle();
}

function settle(): void {
  const el = face.value;
  const from = dx.value;
  if (!from || !el?.animate) { dx.value = 0; return; }
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const back = el.animate([{ transform: `translateX(${from}px)` }, { transform: 'none' }], { duration: reduce ? 1 : 340, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' });
  back.onfinish = () => { if (!start) dx.value = 0; };
}

/** Shows once that the row moves: a little to the right and back. */
function peek(): void {
  const el = face.value;
  if (!canSwipe.value || !el?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  dx.value = 0.01;
  const run = el.animate(
    [{ transform: 'none' }, { transform: 'translateX(64px)', offset: 0.45 }, { transform: 'none' }],
    { duration: 900, delay: 450, easing: 'cubic-bezier(0.45, 0, 0.2, 1)' },
  );
  run.onfinish = () => { if (!start) dx.value = 0; };
}

function onClick(): void {
  if (swallowClick) { swallowClick = false; return; }
  emit('open');
}

defineExpose({ peek });
</script>

<style scoped>
.nr { position: relative; flex: none; overflow: hidden; cursor: pointer; }
.nr + .nr::before {
  content: '';
  position: absolute;
  z-index: 1;
  top: 0;
  right: 0;
  left: 68px;
  height: 1px;
  background: var(--ui-card-border, var(--ui-border));
}
.nr-face {
  position: relative;
  display: flex;
  gap: 12px;
  padding: 12px 14px;
  touch-action: pan-y;
}
/* Solid only while something lies under it. */
.nr.is-swiping > .nr-face { background: var(--ui-surface-solid); user-select: none; }
.nr-under {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  padding: 0 20px;
  color: #fff;
  font-size: 14px;
  font-weight: 700;
}
.nr-under.is-yes { background: #1c7a40; }
.nr-under.is-no { justify-content: flex-end; background: #5c6470; }
.nr-under-in {
  display: grid;
  justify-items: center;
  gap: 3px;
  max-width: 88px;
  line-height: 1.25;
  text-align: center;
  opacity: 0.75;
  transform: scale(0.88);
  transition: transform 180ms cubic-bezier(0.23, 1, 0.32, 1), opacity 140ms ease;
}
.nr-under.is-armed > .nr-under-in { opacity: 1; transform: none; }
.nr-avatar {
  display: grid;
  flex: none;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background: var(--ui-glass-accent-bg);
  box-shadow: inset 0 0 0 1px var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
  font-size: 17px;
  font-weight: 700;
}
.nr-main { flex: 1; min-width: 0; }
.nr-main p { margin: 0; }
.nr-top { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 22px; }
.nr-actor { display: flex; min-width: 0; }
.nr-actor :deep(.acp-host) { min-width: 0; }
.nr-actor :deep(.acp-trigger) {
  position: relative;
  max-width: 100%;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ui-glass-accent-text);
  font-size: 14px;
  font-weight: 700;
}
.nr-actor :deep(.acp-trigger)::after { content: ''; position: absolute; inset: -11px -8px; }
.nr-name { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; min-width: 0; }
.nr-name-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nr-name svg { flex: none; }
.nr-time { flex: none; margin-left: auto; color: var(--ui-text-muted); font-size: 13px; font-variant-numeric: tabular-nums; }
.nr-dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--ui-brand); }
.nr-text { color: var(--ui-text-secondary); font-size: 13.5px; line-height: 1.4; }
.nr-title { color: var(--ui-text); font-size: 15px; font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; }
.nr-hint {
  display: flex;
  justify-content: space-between;
  padding-top: 7px;
  color: var(--ui-text-muted);
  font-size: 13px;
}
.nr-hint > span { display: inline-flex; align-items: center; gap: 4px; }
.nr-hint > .is-yes { color: var(--ui-glass-accent-text); font-weight: 600; }
.nr-state { display: flex; align-items: center; gap: 5px; padding-top: 5px; color: var(--ui-text-muted); font-size: 13px; }
.nr-actions { display: flex; gap: 8px; padding-top: 9px; }
.nr-actions.is-spoken:not(:focus-within) {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
}
.nr-btn {
  height: 32px;
  padding: 0 14px;
  border: 0;
  border-radius: 999px;
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text-secondary);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1), background-color 140ms ease;
}
.nr-btn.is-yes { background: var(--ui-glass-accent-bg); box-shadow: inset 0 0 0 1px var(--ui-glass-accent-border); color: var(--ui-glass-accent-text); }
.nr-btn:active { transform: scale(0.97); }
.nr-btn:focus-visible { outline: 2px solid var(--ui-focus); outline-offset: 2px; }
.nr-btn:disabled { opacity: 0.55; }
@media (hover: hover) and (pointer: fine) {
  .nr:hover > .nr-face { background: var(--ui-glass-btn-hover); }
}
@media (max-width: 768px), (pointer: coarse) {
  .nr-face { padding: 13px 16px; }
  .nr-btn { height: 44px; }
}
</style>
