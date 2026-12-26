<template>
  <div v-if="visible" class="nb-wrap" data-notification-bell-wrap>
    <button
      ref="triggerEl"
      type="button"
      class="nb-trigger"
      :class="{ 'is-open': open, 'nb-trigger--sidebar': placement === 'sidebar' }"
      :aria-label="triggerAria"
      :title="t('notificationsTitle')"
      :aria-expanded="open"
      :aria-haspopup="isSheetMode ? 'dialog' : 'menu'"
      data-notification-bell
      @click.stop="toggle"
    >
      <Bell :size="17" aria-hidden="true" />
      <span
        v-if="unreadCount > 0"
        class="nb-badge"
        data-notification-badge
      >{{ unreadCount > 99 ? '99+' : unreadCount }}</span>
    </button>

    <!-- Desktop: origin-anchored Liquid Glass popover -->
    <Teleport to="body">
      <div
        v-if="open && !isSheetMode"
        ref="popoverEl"
        class="nb-popover"
        role="dialog"
        :aria-label="t('notificationsTitle')"
        :style="popoverStyle"
        data-floating-popup
        data-notification-popover
        @click.stop
        @keydown.esc.prevent.stop="close(true)"
      >
        <div class="nb-head">
          <strong class="nb-title">{{ t('notificationsTitle') }}</strong>
          <button
            v-if="unreadCount > 0"
            type="button"
            class="nb-read-all"
            :disabled="busyAll"
            data-notification-read-all
            @click="onMarkAllRead"
          >{{ t('notificationsMarkAllRead') }}</button>
        </div>

        <div class="nb-list" data-notification-list>
          <p v-if="loading && !items.length" class="nb-empty">{{ t('loading') }}</p>
          <p v-else-if="!items.length" class="nb-empty" data-notification-empty>{{ t('notificationsEmpty') }}</p>
          <NotificationRow
            v-for="item in items"
            :key="item.id"
            :ref="(row) => keepRow(item.id, row)"
            :item="item"
            :swipe="false"
            :busy="busyIds.has(item.id)"
            @open="openTarget(item)"
            @act="runAct(item, $event)"
          />
        </div>
      </div>
    </Teleport>

    <!-- Mobile (pointer: coarse / <= 768px): UiModal bottom sheet -->
    <UiModal
      v-if="open && isSheetMode"
      class="nb-sheet"
      :label="t('notificationsTitle')"
      teleport
      @close="close(false)"
    >
      <div class="nb-head nb-head--sheet">
        <strong class="nb-title">{{ t('notificationsTitle') }}</strong>
        <button
          v-if="unreadCount > 0"
          type="button"
          class="nb-read-all"
          :disabled="busyAll"
          data-notification-read-all
          @click="onMarkAllRead"
        >{{ t('notificationsMarkAllRead') }}</button>
      </div>

        <div class="nb-list nb-list--sheet" data-notification-list>
          <p v-if="loading && !items.length" class="nb-empty">{{ t('loading') }}</p>
          <p v-else-if="!items.length" class="nb-empty" data-notification-empty>{{ t('notificationsEmpty') }}</p>
          <NotificationRow
            v-for="item in items"
            :key="item.id"
            :ref="(row) => keepRow(item.id, row)"
            :item="item"
            :swipe="isCoarse"
            :busy="busyIds.has(item.id)"
            @open="openTarget(item)"
            @act="runAct(item, $event)"
          />
        </div>
    </UiModal>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import * as VueRouter from 'vue-router';
import { Bell } from '@lucide/vue';
import { hubRefusalMessage } from '../../api/hub-errors';
import type { NotificationActAction, NotificationItem } from '../../api/notifications';
import { COARSE_POINTER, useMediaQuery } from '../../composables/layoutMedia';
import { offerContact } from '../../composables/contactOffer';
import { useContacts } from '../../composables/useContacts';
import { useI18n } from '../../composables/useI18n';
import { useSpaces } from '../../composables/useSpaces';
import { useToast } from '../../composables/useToast';
import { sanitizeInternalRoute } from '../../notifications/handleDisplay';
import { isNotificationsAndHandlesEnabled } from '../../notifications/notificationsFlag';
import {
  isRegularAuthenticatedSession,
  resolveNotificationRoute,
  useNotifications,
} from '../../notifications/useNotifications';
import UiModal from '../ui/UiModal.vue';
import NotificationRow from './NotificationRow.vue';

const props = withDefaults(defineProps<{
  placement?: 'header' | 'sidebar';
}>(), {
  placement: 'header',
});

function safeUseRouter(): VueRouter.Router | undefined {
  try {
    return typeof VueRouter.useRouter === 'function' ? VueRouter.useRouter() : undefined;
  } catch {
    return undefined;
  }
}

const router = safeUseRouter();
const { t } = useI18n();
const toast = useToast();
const { load: loadSpaces } = useSpaces();
const { ensureLoaded: ensureContacts } = useContacts();

const {
  items,
  unreadCount,
  loading,
  ensureStarted,
  refresh,
  markRead,
  markAllRead,
  act,
} = useNotifications(router);

const isCoarse = useMediaQuery(COARSE_POINTER);
const isNarrow = useMediaQuery('(max-width: 768px)');
const isSheetMode = computed(() => isCoarse.value || isNarrow.value);

const visible = computed(() => isNotificationsAndHandlesEnabled() && isRegularAuthenticatedSession());

const triggerEl = ref<HTMLButtonElement | null>(null);
const popoverEl = ref<HTMLElement | null>(null);
const open = ref(false);
const busyAll = ref(false);
const busyIds = ref(new Set<string>());
const pos = ref<{ top?: number; bottom?: number; left: number; origin: string }>({ top: 0, left: 0, origin: 'top right' });

const triggerAria = computed(() =>
  unreadCount.value > 0
    ? `${t('notificationsTitle')} (${unreadCount.value})`
    : t('notificationsTitle'),
);

const popoverStyle = computed(() => ({
  ...(pos.value.top !== undefined ? { top: `${pos.value.top}px` } : {}),
  ...(pos.value.bottom !== undefined ? { bottom: `${pos.value.bottom}px` } : {}),
  left: `${pos.value.left}px`,
  '--nb-origin': pos.value.origin,
}));

function measure() {
  const trigger = triggerEl.value;
  if (!trigger) return;
  const rect = trigger.getBoundingClientRect();
  const width = Math.min(392, Math.max(280, window.innerWidth - 24));
  const estHeight = 420;

  if (props.placement === 'sidebar') {
    const left = Math.round(Math.max(12, Math.min(window.innerWidth - width - 12, rect.left)));
    const bottom = Math.round(Math.max(12, window.innerHeight - rect.top + 10));
    pos.value = { bottom, left, origin: 'bottom left' };
    return;
  }

  const left = Math.round(Math.max(12, Math.min(window.innerWidth - width - 12, rect.right - width)));
  const top = Math.round(Math.min(window.innerHeight - estHeight - 12, rect.bottom + 8));
  pos.value = { top: Math.max(12, top), left, origin: 'top right' };
}

function toggle() {
  if (open.value) {
    close(false);
    return;
  }
  measure();
  open.value = true;
  void ensureContacts();
  void Promise.resolve(refresh()).then(showSwipeOnce);
}

// ----- the first time on a phone the first waiting row shows that it moves -----
const SWIPE_SHOWN = 'qspace:notificationSwipeShown';
const rows = new Map<string, InstanceType<typeof NotificationRow>>();
function keepRow(id: string, row: unknown): void {
  if (row) rows.set(id, row as InstanceType<typeof NotificationRow>);
  else rows.delete(id);
}
function showSwipeOnce(): void {
  if (!open.value || !isSheetMode.value || !isCoarse.value) return;
  const first = items.value.find((item) => item.actionState === 'pending');
  if (!first) return;
  try {
    if (localStorage.getItem(SWIPE_SHOWN)) return;
    localStorage.setItem(SWIPE_SHOWN, '1');
  } catch {
    return;
  }
  rows.get(first.id)?.peek();
}

function close(returnFocus = false) {
  open.value = false;
  if (returnFocus) triggerEl.value?.focus();
}

async function openTarget(item: NotificationItem) {
  const targetRoute = sanitizeInternalRoute(resolveNotificationRoute(item));
  close(false);
  if (!item.readAt) {
    void markRead(item.id).catch(() => undefined);
  }
  if (targetRoute) {
    if (router) void router.push(targetRoute);
    else if (typeof window !== 'undefined') window.location.assign(targetRoute);
  }
}

async function onMarkAllRead() {
  if (busyAll.value) return;
  busyAll.value = true;
  try {
    await markAllRead();
  } catch {
    toast.show(t('notificationsActionFailed'), 'error', 3000);
  } finally {
    busyAll.value = false;
  }
}

async function runAct(item: NotificationItem, action: NotificationActAction) {
  if (busyIds.value.has(item.id)) return;
  const next = new Set(busyIds.value);
  next.add(item.id);
  busyIds.value = next;
  try {
    await act(item.id, { action });
    if (action === 'accept' && item.targetType === 'space') {
      void loadSpaces();
    }
    if (action === 'accept') void offerContact(item.actor);
  } catch (err) {
    toast.show(hubRefusalMessage(err) ?? t('notificationsActionFailed'), 'error', 3000);
  } finally {
    const cleaned = new Set(busyIds.value);
    cleaned.delete(item.id);
    busyIds.value = cleaned;
  }
}

function onDocumentPointerDown(event: PointerEvent) {
  if (!open.value || isSheetMode.value) return;
  const target = event.target as Node | null;
  if (popoverEl.value?.contains(target) || triggerEl.value?.contains(target)) return;
  if (target instanceof Element && target.closest('[data-author-contact-popover]')) return;
  close(false);
}

function onViewportChange() {
  if (open.value && !isSheetMode.value) measure();
}

onMounted(() => {
  if (visible.value) {
    ensureStarted(router);
  }
  document.addEventListener('pointerdown', onDocumentPointerDown, true);
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('scroll', onViewportChange, true);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true);
  window.removeEventListener('resize', onViewportChange);
  window.removeEventListener('scroll', onViewportChange, true);
});
</script>

<style scoped>
.nb-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex: none;
}

.nb-trigger {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  background: var(--ui-glass-btn-bg, var(--ui-surface-subtle));
  color: var(--ui-text);
  cursor: pointer;
  transition: transform 120ms cubic-bezier(0.23, 1, 0.32, 1), background-color 140ms ease, border-color 140ms ease, color 140ms ease;
}

.nb-trigger--sidebar {
  width: 34px;
  height: 34px;
  border-radius: 999px;
}

.nb-trigger:active {
  transform: scale(0.97);
}

.nb-trigger.is-open {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
}

@media (hover: hover) and (pointer: fine) {
  .nb-trigger:hover {
    background: var(--ui-glass-btn-hover, var(--ui-surface-subtle));
  }
}

.nb-badge {
  position: absolute;
  top: -4px;
  right: -4px;
  min-width: 17px;
  height: 17px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--ui-brand);
  color: var(--ui-brand-on);
  border: 2px solid var(--ui-surface-solid);
  font-size: 10px;
  font-weight: 800;
  display: inline-grid;
  place-items: center;
  font-variant-numeric: tabular-nums;
}

@media (max-width: 768px), (pointer: coarse) {
  .nb-trigger:not(.nb-trigger--sidebar) {
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
    border-radius: 999px;
  }

  .nb-trigger--sidebar {
    min-width: 44px;
    min-height: 44px;
  }

}

@media (max-width: 768px), (pointer: coarse) {
  .nb-read-all {
    min-height: 44px;
    border-radius: 999px;
    padding: 0 12px;
  }
}
</style>

<style>
.nb-popover {
  position: fixed;
  z-index: var(--z-popover, 600);
  width: min(392px, calc(100vw - 24px));
  max-height: min(560px, calc(100dvh - 32px));
  display: flex;
  flex-direction: column;
  border-radius: 16px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-tint), var(--ui-surface-elevated);
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  box-shadow: var(--ui-glass-shadow), inset 0 1px 0 var(--ui-glass-highlight);
  color: var(--ui-text);
  overflow: hidden;
  transform-origin: var(--nb-origin, top right);
  animation: nb-pop-in 160ms cubic-bezier(0.23, 1, 0.32, 1) both;
}

:root[data-theme='light'] .nb-popover {
  background: rgba(255, 255, 255, 0.95);
}

.nb-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px 8px;
}

.nb-head--sheet {
  padding: 2px 2px 10px;
}

.nb-title {
  font-size: 17px;
  font-weight: 700;
  color: var(--ui-text);
}

.nb-read-all {
  border: 0;
  background: transparent;
  color: var(--ui-glass-accent-text, var(--ui-brand));
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  padding: 3px 6px;
  border-radius: 7px;
  cursor: pointer;
}

.nb-read-all:hover {
  background: var(--ui-glass-accent-bg);
}

.nb-list {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}

.nb-list--sheet {
  /* The rows go from edge to edge of the sheet: a swipe has nothing to be cut by. */
  margin-inline: -16px;
  max-height: 68dvh;
  overflow-x: hidden;
  overscroll-behavior: contain;
}

.nb-empty {
  margin: 0;
  padding: 28px 16px;
  text-align: center;
  color: var(--ui-text-muted);
  font-size: 14px;
}

@keyframes nb-pop-in {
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
  .nb-popover {
    animation: none;
  }
}

@media (max-width: 768px), (pointer: coarse) {
  .nb-read-all {
    min-height: 44px;
    border-radius: 999px;
    padding: 0 12px;
  }
}
</style>
