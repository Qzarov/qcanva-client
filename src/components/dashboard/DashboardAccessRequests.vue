<template>
  <!-- Flag OFF: preserve 100% legacy AccessRequests markup -->
  <div v-if="!notificationsEnabled && requests.length" class="dash-section access-requests-section">
    <div class="dash-section-head">
      <h2>{{ t('accessRequests') }}</h2>
      <button class="btn-ghost btn-sm" @click.stop="emit('refresh')" :disabled="isBusy">{{ t('refresh') }}</button>
    </div>
    <div class="access-request-list">
      <div v-for="request in requests" :key="request.id" class="access-request-row">
        <div>
          <div class="access-request-title">{{ request.resourceTitle || request.resourceId }}</div>
          <div class="access-request-meta">{{ visibleEmail(request.requesterEmail) || request.requesterName || request.requesterId }} asks for {{ request.requestedRole }} on {{ request.resourceType === 'canvas' ? 'canvas' : request.resourceType === 'text-document' ? 'document' : request.resourceType === 'folder' ? 'folder' : 'HTML' }}</div>
        </div>
        <div class="access-request-actions">
          <button class="btn-ghost btn-sm" :disabled="isBusy" @click.stop="emit('resolve', request.id, 'declined')">{{ t('decline') }}</button>
          <button class="btn-primary btn-sm" :disabled="isBusy" @click.stop="emit('resolve', request.id, 'approved')">{{ t('approve') }}</button>
        </div>
      </div>
    </div>
  </div>

  <!-- Flag ON: calm 44px collapsed Liquid Glass strip expanding in-place on Главная -->
  <section
    v-else-if="notificationsEnabled && totalCount > 0"
    class="dash-section home-incoming"
    :class="{ 'is-expanded': expanded }"
    data-home-incoming
  >
    <div
      class="home-incoming-strip"
      role="button"
      tabindex="0"
      :aria-expanded="expanded"
      data-home-incoming-toggle
      @click="expanded = !expanded"
      @keydown.enter.prevent="expanded = !expanded"
      @keydown.space.prevent="expanded = !expanded"
    >
      <div class="home-incoming-strip-left">
        <ChevronRight :size="15" class="home-incoming-chevron" aria-hidden="true" />
        <strong class="home-incoming-title">{{ t('homeIncomingHeading') }}</strong>
        <span class="home-incoming-count" data-home-incoming-count>{{ totalCount }}</span>
        <span v-if="!expanded && summaryText" class="home-incoming-summary">{{ summaryText }}</span>
      </div>
      <span class="home-incoming-toggle-label">
        {{ expanded ? t('homeIncomingCollapse') : t('homeIncomingExpand') }}
      </span>
    </div>

    <div class="home-incoming-body-grid">
      <div class="home-incoming-body-inner">
        <div v-if="expanded" class="home-incoming-panel" data-home-incoming-panel>
          <div v-if="pendingItems.length" class="home-incoming-group" data-home-incoming-invites>
            <h3 v-if="requests.length" class="home-incoming-subhead">{{ t('homeIncomingInvitesSection') }}</h3>
            <SharedPendingInvites
              :items="pendingItems"
              :view-mode="viewMode"
              :badges="['owner', 'role', 'type', 'date']"
              :collapsible="false"
              @accepted="onInviteResolved"
              @declined="onInviteResolved"
              @declined-all="onAllInvitesDeclined"
            />
          </div>

          <div v-if="requests.length" class="home-incoming-group" data-home-incoming-requests>
            <div class="home-incoming-subhead-row">
              <h3 class="home-incoming-subhead">{{ t('homeIncomingRequestsSection') }}</h3>
              <button
                type="button"
                class="home-incoming-refresh"
                :disabled="isBusy"
                @click.stop="emit('refresh')"
              >{{ t('refresh') }}</button>
            </div>

            <TransitionGroup tag="div" name="req-flip" class="home-req-list">
              <div
                v-for="request in requests"
                :key="request.id"
                class="home-req-row"
                role="link"
                tabindex="0"
                :data-access-request-row="request.id"
                @click="openRequestResource(request)"
                @keydown.enter.self.prevent="openRequestResource(request)"
              >
                <div class="home-req-info">
                  <div class="home-req-title">{{ request.resourceTitle || request.resourceId }}</div>
                  <div class="home-req-meta">
                    <AuthorContactPopover
                      :person="requesterPerson(request)"
                      :show-filter="false"
                    />
                    <span class="home-req-sep" aria-hidden="true">·</span>
                    <span>{{ requestedRoleText(request.requestedRole) }}</span>
                  </div>
                </div>
                <div class="home-req-actions" @click.stop>
                  <button
                    type="button"
                    class="home-req-btn home-req-btn--accent"
                    :disabled="isBusy"
                    :data-access-request-approve="request.id"
                    @click.stop="emit('resolve', request.id, 'approved')"
                  >{{ t('notificationsApprove') }}</button>
                  <button
                    type="button"
                    class="home-req-btn home-req-btn--quiet"
                    :disabled="isBusy"
                    :data-access-request-decline="request.id"
                    @click.stop="emit('resolve', request.id, 'declined')"
                  >{{ t('notificationsDecline') }}</button>
                </div>
              </div>
            </TransitionGroup>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import * as VueRouter from 'vue-router';
import { ChevronRight } from '@lucide/vue';
import { sharedMountsApi, type IncomingShareItem } from '../../api/sharedMounts';
import { useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { useI18n } from '../../composables/useI18n';
import { buildResourcePath } from '../../navigation/resourceUrls';
import { formatDisplayName, sanitizeInternalRoute, visibleEmail } from '../../notifications/handleDisplay';
import { isNotificationsAndHandlesEnabled } from '../../notifications/notificationsFlag';
import { onIncomingMutated } from '../../notifications/useNotifications';
import { isSharedMountsEnabled } from '../../sharing/sharedMountsFlag';
import AuthorContactPopover, { type AuthorContactPerson } from '../sharing/AuthorContactPopover.vue';
import SharedPendingInvites from '../sharing/SharedPendingInvites.vue';

export interface DashboardAccessRequestItem {
  id: string;
  resourceTitle?: string;
  resourceId: string;
  requesterEmail?: string;
  requesterName?: string;
  requesterId?: string;
  requesterHandle?: string | null;
  requesterTelegramUsername?: string | null;
  requestedRole: string;
  resourceType: string;
}

const props = defineProps<{
  requests: Array<DashboardAccessRequestItem>;
  isBusy: boolean;
}>();

const emit = defineEmits<{
  refresh: [];
  resolve: [id: string, outcome: 'declined' | 'approved'];
}>();

function safeUseRouter(): VueRouter.Router | undefined {
  try {
    return typeof VueRouter.useRouter === 'function' ? VueRouter.useRouter() : undefined;
  } catch {
    return undefined;
  }
}

const router = safeUseRouter();
const { t } = useI18n();
const { viewMode } = useExplorerLayoutPrefs();

const notificationsEnabled = computed(() => isNotificationsAndHandlesEnabled());
const expanded = ref(false);
const pendingItems = ref<IncomingShareItem[]>([]);

let unsubMutated: (() => void) | null = null;

async function loadPending() {
  if (!notificationsEnabled.value || !isSharedMountsEnabled()) return;
  try {
    const res = await sharedMountsApi.incoming();
    pendingItems.value = Array.isArray(res.pendingItems) ? res.pendingItems : [];
  } catch {
    // Keep existing state on transient errors.
  }
}

onMounted(() => {
  if (!notificationsEnabled.value) return;
  void loadPending();
  unsubMutated = onIncomingMutated(() => {
    void loadPending();
  });
});

onBeforeUnmount(() => {
  unsubMutated?.();
  unsubMutated = null;
});

const totalCount = computed(() => pendingItems.value.length + props.requests.length);

const summaryText = computed(() => {
  const titles: string[] = [
    ...pendingItems.value.map((item) => item.title),
    ...props.requests.map((req) => req.resourceTitle || req.resourceId),
  ].filter(Boolean);
  if (!titles.length) return '';
  const shown = titles.slice(0, 2).join(', ');
  const rest = titles.length - 2;
  return rest > 0 ? `${shown} ${t('homeIncomingMore').replace('{n}', String(rest))}` : shown;
});

function requesterPerson(request: DashboardAccessRequestItem): AuthorContactPerson {
  return {
    id: request.requesterId ?? null,
    name: formatDisplayName(
      {
        name: request.requesterName,
        email: request.requesterEmail,
        handle: request.requesterHandle,
        telegramUsername: request.requesterTelegramUsername,
      },
      request.requesterId ?? '',
    ),
    email: request.requesterEmail ?? null,
    handle: request.requesterHandle ?? null,
    telegramUsername: request.requesterTelegramUsername ?? null,
  };
}

function requestedRoleText(role: string): string {
  return role === 'edit' || role === 'editor' ? t('notificationsRoleEdit') : t('notificationsRoleRead');
}

function openRequestResource(request: DashboardAccessRequestItem) {
  const safePath = sanitizeInternalRoute(
    request.resourceType === 'folder'
      ? `/dashboard?folder=${encodeURIComponent(request.resourceId)}`
      : buildResourcePath(request.resourceType, request.resourceId),
  );
  if (!safePath) return;
  if (router) void router.push(safePath);
  else if (typeof window !== 'undefined') window.location.assign(safePath);
}

function onInviteResolved(item: IncomingShareItem) {
  pendingItems.value = pendingItems.value.filter((p) => p.key !== item.key);
}

function onAllInvitesDeclined(keys: string[]) {
  const dropped = new Set(keys);
  pendingItems.value = pendingItems.value.filter((p) => !dropped.has(p.key));
}
</script>

<style scoped>
.home-incoming {
  border-radius: 15px;
  border: 1px solid var(--ui-glass-border, var(--ui-border));
  background: var(--ui-glass-tint), var(--ui-glass-card-bg, var(--ui-surface-subtle));
  box-shadow: inset 0 1px 0 var(--ui-glass-highlight, transparent);
  margin-bottom: 16px;
  overflow: hidden;
}

.home-incoming-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 44px;
  padding: 6px 14px;
  cursor: pointer;
  user-select: none;
  transition: background-color 140ms ease;
}

@media (hover: hover) and (pointer: fine) {
  .home-incoming-strip:hover {
    background: var(--ui-glass-btn-bg);
  }
}

.home-incoming-strip-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}

.home-incoming-chevron {
  flex: none;
  color: var(--ui-text-muted);
  transition: transform 200ms cubic-bezier(0.23, 1, 0.32, 1);
}

.home-incoming.is-expanded .home-incoming-chevron {
  transform: rotate(90deg);
}

.home-incoming-title {
  font-size: 13.5px;
  font-weight: 650;
  color: var(--ui-text);
  white-space: nowrap;
}

.home-incoming-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  min-width: 20px;
  height: 19px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--ui-glass-accent-bg);
  border: 1px solid var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.home-incoming-summary {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
  color: var(--ui-text-muted);
}

.home-incoming-toggle-label {
  flex: none;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ui-glass-accent-text);
  white-space: nowrap;
}

.home-incoming-body-grid {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows 240ms cubic-bezier(0.23, 1, 0.32, 1), opacity 180ms ease;
}

.home-incoming.is-expanded .home-incoming-body-grid {
  grid-template-rows: 1fr;
  opacity: 1;
}

.home-incoming-body-inner {
  overflow: hidden;
}

.home-incoming-panel {
  display: grid;
  gap: 14px;
  padding: 6px 14px 14px;
  border-top: 1px solid var(--ui-card-border, var(--ui-border));
}

.home-incoming-group {
  display: grid;
  gap: 8px;
}

.home-incoming-subhead-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.home-incoming-subhead {
  margin: 0;
  font-size: 12px;
  font-weight: 700;
  color: var(--ui-text-muted);
}

.home-incoming-refresh {
  border: 0;
  background: transparent;
  color: var(--ui-text-muted);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 6px;
}

.home-req-list {
  position: relative;
  display: grid;
  gap: 8px;
}

.home-req-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--ui-card-border, var(--ui-border));
  background: var(--ui-surface-subtle);
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease;
}

@media (hover: hover) and (pointer: fine) {
  .home-req-row:hover {
    background: var(--ui-glass-card-hover, var(--ui-glass-btn-bg));
    border-color: var(--ui-glass-border, var(--ui-border));
  }
}

.home-req-info {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 2px;
  min-width: 0;
  flex: 1 1 16rem;
}

.home-req-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ui-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.home-req-meta {
  display: flex;
  flex-wrap: wrap;
  min-width: 0;
  overflow-wrap: anywhere;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--ui-text-muted);
}

.home-req-sep {
  opacity: 0.6;
}

.home-req-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

.home-req-role-select {
  height: 30px;
  padding: 0 8px;
  border-radius: 8px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  font: inherit;
  font-size: 12px;
}

.home-req-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: transform 120ms cubic-bezier(0.23, 1, 0.32, 1), background-color 140ms ease;
}

.home-req-btn:active {
  transform: scale(0.97);
}

.home-req-btn--accent {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
}

.home-req-btn--quiet {
  background: transparent;
  border-color: transparent;
  color: var(--ui-text-muted);
}

.req-flip-move {
  transition: transform 220ms cubic-bezier(0.23, 1, 0.32, 1);
}

.req-flip-leave-active {
  position: absolute;
  width: 100%;
  transition: opacity 160ms ease, transform 180ms cubic-bezier(0.23, 1, 0.32, 1);
}

.req-flip-leave-to {
  opacity: 0;
  transform: scale(0.96);
}

.home-incoming-title {
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
}

@media (max-width: 640px) {
  .home-incoming-summary {
    display: none;
  }

  .access-request-row {
    flex-wrap: wrap;
    gap: 8px;
  }

  .access-request-row > :first-child {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .access-request-actions,
  .home-req-actions {
    display: flex;
    flex-basis: 100%;
    gap: 8px;
  }

  .access-request-actions button,
  .home-req-btn {
    flex: 1;
    min-height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .home-incoming-body-grid,
  .home-incoming-chevron,
  .req-flip-move,
  .req-flip-leave-active {
    transition: opacity 140ms ease;
  }
}
</style>
