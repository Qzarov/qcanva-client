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

        <div class="nb-tabs" role="tablist" :aria-label="t('notificationsTitle')">
          <button
            v-for="tab in TABS"
            :key="tab.key"
            type="button"
            role="tab"
            class="nb-tab"
            :class="{ 'is-active': activeTab === tab.key }"
            :aria-selected="activeTab === tab.key"
            :data-notification-tab="tab.key"
            @click="activeTab = tab.key"
          >
            <span>{{ t(tab.label) }}</span>
            <span v-if="tabCount(tab.key) > 0" class="nb-tab-count">{{ tabCount(tab.key) }}</span>
          </button>
        </div>

        <div class="nb-list" data-notification-list>
          <p v-if="loading && !items.length" class="nb-empty">{{ t('loading') }}</p>
          <p v-else-if="!filteredItems.length" class="nb-empty" data-notification-empty>{{ t('notificationsEmpty') }}</p>
          <article
            v-for="item in filteredItems"
            :key="item.id"
            class="nb-row"
            :class="{ 'is-unread': !item.readAt }"
            :data-notification-row="item.id"
            @click="openTarget(item)"
          >
            <div class="nb-row-top">
              <span v-if="!item.readAt" class="nb-unread-dot" aria-hidden="true"></span>
              <span class="nb-row-title">{{ item.title }}</span>
              <span class="nb-row-time">{{ formatTime(item.createdAt) }}</span>
            </div>

            <div v-if="item.actor" class="nb-row-actor" @click.stop>
              <AuthorContactPopover :person="actorPerson(item.actor)" :in-modal="false" />
            </div>

            <div v-if="item.actionState === 'pending'" class="nb-row-actions" @click.stop>
              <template v-if="item.kind === 'share_invite'">
                <button
                  type="button"
                  class="nb-btn nb-btn--accent"
                  :disabled="busyIds.has(item.id)"
                  :data-notification-accept="item.id"
                  @click="runAct(item, 'accept')"
                >{{ t('sharedPendingAdd') }}</button>
                <button
                  type="button"
                  class="nb-btn nb-btn--quiet"
                  :disabled="busyIds.has(item.id)"
                  :data-notification-decline="item.id"
                  @click="runAct(item, 'decline')"
                >{{ t('sharedPendingHide') }}</button>
              </template>
              <template v-else-if="item.kind === 'access_request_created'">
                <button
                  type="button"
                  class="nb-btn nb-btn--accent"
                  :disabled="busyIds.has(item.id)"
                  :data-notification-approve="item.id"
                  @click="runAct(item, 'approve_request')"
                >{{ t('notificationsApprove') }}</button>
                <button
                  type="button"
                  class="nb-btn nb-btn--quiet"
                  :disabled="busyIds.has(item.id)"
                  :data-notification-decline="item.id"
                  @click="runAct(item, 'decline_request')"
                >{{ t('notificationsDecline') }}</button>
              </template>
            </div>
            <div v-else-if="resolvedLabel(item)" class="nb-row-status">
              {{ resolvedLabel(item) }}
            </div>
          </article>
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

      <div class="nb-tabs" role="tablist" :aria-label="t('notificationsTitle')">
        <button
          v-for="tab in TABS"
          :key="tab.key"
          type="button"
          role="tab"
          class="nb-tab"
          :class="{ 'is-active': activeTab === tab.key }"
          :aria-selected="activeTab === tab.key"
          :data-notification-tab="tab.key"
          @click="activeTab = tab.key"
        >
          <span>{{ t(tab.label) }}</span>
          <span v-if="tabCount(tab.key) > 0" class="nb-tab-count">{{ tabCount(tab.key) }}</span>
        </button>
      </div>

      <div class="nb-list nb-list--sheet" data-notification-list>
        <p v-if="loading && !items.length" class="nb-empty">{{ t('loading') }}</p>
        <p v-else-if="!filteredItems.length" class="nb-empty" data-notification-empty>{{ t('notificationsEmpty') }}</p>
        <article
          v-for="item in filteredItems"
          :key="item.id"
          class="nb-row"
          :class="{ 'is-unread': !item.readAt }"
          :data-notification-row="item.id"
          @click="openTarget(item)"
        >
          <div class="nb-row-top">
            <span v-if="!item.readAt" class="nb-unread-dot" aria-hidden="true"></span>
            <span class="nb-row-title">{{ item.title }}</span>
            <span class="nb-row-time">{{ formatTime(item.createdAt) }}</span>
          </div>

          <div v-if="item.actor" class="nb-row-actor" @click.stop>
            <AuthorContactPopover :person="actorPerson(item.actor)" :in-modal="true" />
          </div>

          <div v-if="item.actionState === 'pending'" class="nb-row-actions" @click.stop>
            <template v-if="item.kind === 'share_invite'">
              <button
                type="button"
                class="nb-btn nb-btn--accent nb-btn--touch"
                :disabled="busyIds.has(item.id)"
                :data-notification-accept="item.id"
                @click="runAct(item, 'accept')"
              >{{ t('sharedPendingAdd') }}</button>
              <button
                type="button"
                class="nb-btn nb-btn--quiet nb-btn--touch"
                :disabled="busyIds.has(item.id)"
                :data-notification-decline="item.id"
                @click="runAct(item, 'decline')"
              >{{ t('sharedPendingHide') }}</button>
            </template>
            <template v-else-if="item.kind === 'access_request_created'">
              <button
                type="button"
                class="nb-btn nb-btn--accent nb-btn--touch"
                :disabled="busyIds.has(item.id)"
                :data-notification-approve="item.id"
                @click="runAct(item, 'approve_request')"
              >{{ t('notificationsApprove') }}</button>
              <button
                type="button"
                class="nb-btn nb-btn--quiet nb-btn--touch"
                :disabled="busyIds.has(item.id)"
                :data-notification-decline="item.id"
                @click="runAct(item, 'decline_request')"
              >{{ t('notificationsDecline') }}</button>
            </template>
          </div>
          <div v-else-if="resolvedLabel(item)" class="nb-row-status">
            {{ resolvedLabel(item) }}
          </div>
        </article>
      </div>
    </UiModal>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import * as VueRouter from 'vue-router';
import { Bell } from '@lucide/vue';
import type { NotificationActAction, NotificationActor, NotificationItem } from '../../api/notifications';
import { COARSE_POINTER, useMediaQuery } from '../../composables/layoutMedia';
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
import AuthorContactPopover, { type AuthorContactPerson } from '../sharing/AuthorContactPopover.vue';
import UiModal from '../ui/UiModal.vue';

type TabKey = 'all' | 'invites' | 'access';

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
const { t, locale } = useI18n();
const toast = useToast();
const { load: loadSpaces } = useSpaces();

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

const TABS: Array<{ key: TabKey; label: Parameters<typeof t>[0] }> = [
  { key: 'all', label: 'notificationsTabAll' },
  { key: 'invites', label: 'notificationsTabInvites' },
  { key: 'access', label: 'notificationsTabAccess' },
];

const isCoarse = useMediaQuery(COARSE_POINTER);
const isNarrow = useMediaQuery('(max-width: 768px)');
const isSheetMode = computed(() => isCoarse.value || isNarrow.value);

const visible = computed(() => isNotificationsAndHandlesEnabled() && isRegularAuthenticatedSession());

const triggerEl = ref<HTMLButtonElement | null>(null);
const popoverEl = ref<HTMLElement | null>(null);
const open = ref(false);
const activeTab = ref<TabKey>('all');
const busyAll = ref(false);
const busyIds = ref(new Set<string>());
const pos = ref<{ top?: number; bottom?: number; left: number; origin: string }>({ top: 0, left: 0, origin: 'top right' });

const triggerAria = computed(() =>
  unreadCount.value > 0
    ? `${t('notificationsTitle')} (${unreadCount.value})`
    : t('notificationsTitle'),
);

const filteredItems = computed(() => {
  if (activeTab.value === 'invites') {
    return items.value.filter((i) => i.kind === 'share_invite');
  }
  if (activeTab.value === 'access') {
    return items.value.filter((i) => i.kind === 'access_request_created' || i.kind === 'access_request_resolved');
  }
  return items.value;
});

function tabCount(key: TabKey): number {
  if (key === 'all') return unreadCount.value;
  if (key === 'invites') return items.value.filter((i) => i.kind === 'share_invite' && !i.readAt).length;
  return items.value.filter((i) => (i.kind === 'access_request_created' || i.kind === 'access_request_resolved') && !i.readAt).length;
}

function actorPerson(actor: NotificationActor): AuthorContactPerson {
  return {
    id: actor.id,
    name: actor.name,
    handle: actor.handle,
    telegramUsername: actor.telegramUsername,
    isContact: actor.isContact,
  };
}

const timeFmt = computed(() => new Intl.DateTimeFormat(locale.value === 'ru' ? 'ru' : 'en', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }));
function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : timeFmt.value.format(d);
}

function resolvedLabel(item: NotificationItem): string {
  if (item.actionState === 'accepted') {
    return item.kind === 'access_request_created' ? t('notificationsStateApproved') : t('notificationsStateAccepted');
  }
  if (item.actionState === 'declined') {
    return item.kind === 'access_request_created' ? t('notificationsStateRequestDeclined') : t('notificationsStateDeclined');
  }
  return '';
}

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
  const width = Math.min(372, Math.max(280, window.innerWidth - 24));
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
  void refresh();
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
  } catch {
    toast.show(t('notificationsActionFailed'), 'error', 3000);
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
  border-radius: 10px;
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
    border-radius: 11px;
  }

  .nb-trigger--sidebar {
    min-width: 44px;
    min-height: 44px;
  }

  .nb-head--sheet + .nb-tabs .nb-tab {
    min-height: 44px;
    padding: 0 12px;
    font-size: 13px;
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
  width: min(372px, calc(100vw - 24px));
  max-height: min(460px, calc(100dvh - 32px));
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
  font-size: 14.5px;
  font-weight: 700;
  color: var(--ui-text);
}

.nb-read-all {
  border: 0;
  background: transparent;
  color: var(--ui-glass-accent-text, var(--ui-brand));
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  padding: 3px 6px;
  border-radius: 7px;
  cursor: pointer;
}

.nb-read-all:hover {
  background: var(--ui-glass-accent-bg);
}

.nb-tabs {
  display: flex;
  gap: 4px;
  padding: 0 12px 8px;
  border-bottom: 1px solid var(--ui-card-border, var(--ui-border));
}

.nb-head--sheet + .nb-tabs {
  padding-inline: 0;
}

.nb-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ui-text-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: transform 120ms cubic-bezier(0.23, 1, 0.32, 1), background-color 140ms ease, color 140ms ease;
}

.nb-tab:active {
  transform: scale(0.97);
}

.nb-tab.is-active {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
}

.nb-tab-count {
  font-size: 11px;
  opacity: 0.85;
  font-variant-numeric: tabular-nums;
}

.nb-list {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}

.nb-list--sheet {
  max-height: 62dvh;
}

.nb-empty {
  margin: 0;
  padding: 28px 16px;
  text-align: center;
  color: var(--ui-text-muted);
  font-size: 13px;
}

.nb-row {
  display: grid;
  gap: 5px;
  padding: 11px 14px;
  border-bottom: 1px solid var(--ui-card-border, var(--ui-border));
  cursor: pointer;
  transition: background-color 130ms ease;
}

.nb-row:last-child {
  border-bottom: 0;
}

.nb-row.is-unread {
  background: color-mix(in srgb, var(--ui-glass-accent-bg, transparent) 38%, transparent);
}

@media (hover: hover) and (pointer: fine) {
  .nb-row:hover {
    background: var(--ui-glass-btn-hover, var(--ui-surface-subtle));
  }
}

.nb-row-top {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.nb-unread-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
  background: var(--ui-brand);
}

.nb-row-title {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--ui-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nb-row-time {
  flex: none;
  font-size: 11px;
  color: var(--ui-text-muted);
  font-variant-numeric: tabular-nums;
}

.nb-row-actor {
  font-size: 12px;
  color: var(--ui-text-secondary);
}

.nb-row-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-top: 2px;
}

.nb-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 28px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: transform 120ms cubic-bezier(0.23, 1, 0.32, 1), background-color 140ms ease;
}

.nb-btn:active {
  transform: scale(0.97);
}

.nb-btn--accent {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
}

.nb-btn--quiet {
  background: transparent;
  border-color: transparent;
  color: var(--ui-text-muted);
}

.nb-btn--touch {
  min-height: 40px;
  padding: 0 14px;
  font-size: 13px;
}

.nb-row-status {
  font-size: 11.5px;
  color: var(--ui-text-muted);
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
