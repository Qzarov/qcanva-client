<template>
  <Teleport to="body">
    <div
      v-if="visible && info"
      class="sht-card"
      :data-instant="instant ? '' : undefined"
      :style="cardStyle"
      role="tooltip"
      data-shared-hover-tooltip
    >
      <div class="sht-head">
        <ResourceIcon :kind="info.kind" :size="16" />
        <strong class="sht-title">{{ info.title }}</strong>
        <span
          v-if="info.statusLabel"
          class="sht-status"
          :class="{ 'is-pending': info.isPending, 'is-closed': info.isClosed }"
        >{{ info.statusLabel }}</span>
      </div>

      <dl class="sht-rows">
        <div v-if="info.typeAndAccess" class="sht-row">
          <dt>{{ t('sharedTooltipTypeAccess') }}</dt>
          <dd>{{ info.typeAndAccess }}</dd>
        </div>
        <div v-if="info.sizeLabel" class="sht-row">
          <dt>{{ t('explorerColSize') }}</dt>
          <dd>{{ info.sizeLabel }}</dd>
        </div>
        <div v-if="info.ownerLabel" class="sht-row">
          <dt>{{ t('sharedSortOwner') }}</dt>
          <dd>{{ info.ownerLabel }}</dd>
        </div>
        <div v-if="info.updatedLabel" class="sht-row">
          <dt>{{ t('sharedTooltipUpdated') }}</dt>
          <dd>{{ info.updatedLabel }}</dd>
        </div>
        <div v-if="info.albumsLabel" class="sht-row">
          <dt>{{ t('explorerColAlbums') }}</dt>
          <dd>{{ info.albumsLabel }}</dd>
        </div>
      </dl>
    </div>
  </Teleport>
</template>

<script lang="ts">
export interface SharedTooltipInfo {
  key: string;
  kind: string;
  title: string;
  statusLabel?: string;
  isPending?: boolean;
  isClosed?: boolean;
  typeAndAccess?: string;
  sizeLabel?: string;
  ownerLabel?: string;
  updatedLabel?: string;
  albumsLabel?: string;
}
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { useI18n } from '../../composables/useI18n';
import { isPointerAllowedForElement } from '../../ui/topLayerGuard';
import ResourceIcon from '../ResourceIcon.vue';

const DWELL_MS = 420;
const WARM_HANDOFF_MS = 350;
const CARD_WIDTH = 296;
const CARD_EST_HEIGHT = 176;

const { t } = useI18n();

const visible = ref(false);
const instant = ref(false);
const info = ref<SharedTooltipInfo | null>(null);
const coords = ref({ top: 0, left: 0, origin: 'top left' });

let openTimer: ReturnType<typeof setTimeout> | null = null;
let warmUntil = 0;

function isDesktopFinePointer(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

function clearOpenTimer() {
  if (openTimer !== null) {
    clearTimeout(openTimer);
    openTimer = null;
  }
}

function positionNear(anchorEl: Element, event?: PointerEvent | MouseEvent) {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const rect = anchorEl.getBoundingClientRect();
  const baseX = event && Number.isFinite(event.clientX) && event.clientX > 0 ? event.clientX + 14 : rect.left + 12;
  const baseY = event && Number.isFinite(event.clientY) && event.clientY > 0 ? event.clientY + 18 : rect.bottom + 8;

  const width = Math.min(CARD_WIDTH, vw - 24);
  const flipUp = baseY + CARD_EST_HEIGHT > vh - 12 && rect.top > CARD_EST_HEIGHT + 12;
  const top = Math.round(
    flipUp
      ? Math.max(12, (event && event.clientY > 0 ? event.clientY - CARD_EST_HEIGHT - 14 : rect.top - CARD_EST_HEIGHT - 8))
      : Math.min(vh - CARD_EST_HEIGHT - 12, Math.max(12, baseY)),
  );
  const left = Math.round(Math.max(12, Math.min(vw - width - 12, baseX)));
  coords.value = { top, left, origin: flipUp ? 'bottom left' : 'top left' };
}

function onTargetEnter(nextInfo: SharedTooltipInfo, targetEl: Element | null, event: PointerEvent | MouseEvent) {
  if (!targetEl || !isDesktopFinePointer()) return;
  if ('pointerType' in event && event.pointerType && event.pointerType !== 'mouse') return;
  if (!isPointerAllowedForElement(targetEl, event)) {
    hide();
    return;
  }

  clearOpenTimer();
  const now = Date.now();
  const isWarm = visible.value || now <= warmUntil;

  if (isWarm) {
    positionNear(targetEl, event);
    info.value = nextInfo;
    instant.value = true;
    visible.value = true;
    warmUntil = now + WARM_HANDOFF_MS;
    return;
  }

  openTimer = setTimeout(() => {
    openTimer = null;
    if (!targetEl.isConnected || !isPointerAllowedForElement(targetEl, event)) return;
    positionNear(targetEl, event);
    info.value = nextInfo;
    instant.value = false;
    visible.value = true;
    warmUntil = Date.now() + WARM_HANDOFF_MS;
  }, DWELL_MS);
}

function onTargetMove(targetEl: Element | null, event: PointerEvent | MouseEvent) {
  if (!targetEl) return;
  if (!isPointerAllowedForElement(targetEl, event)) {
    hide();
  }
}

function onTargetLeave() {
  clearOpenTimer();
  if (visible.value) {
    warmUntil = Date.now() + WARM_HANDOFF_MS;
    visible.value = false;
  }
}

function hide() {
  clearOpenTimer();
  visible.value = false;
  instant.value = false;
}

const cardStyle = computed(() => ({
  top: `${coords.value.top}px`,
  left: `${coords.value.left}px`,
  '--sht-origin': coords.value.origin,
}));

onBeforeUnmount(() => {
  clearOpenTimer();
});

defineExpose({
  onTargetEnter,
  onTargetMove,
  onTargetLeave,
  hide,
});
</script>

<style>
.sht-card {
  position: fixed;
  z-index: var(--z-tooltip, 12500);
  width: min(296px, calc(100vw - 24px));
  padding: 11px 12px;
  border-radius: 14px;
  border: 1px solid var(--ui-glass-border);
  background: var(--ui-glass-tint), var(--ui-surface-elevated);
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  box-shadow: var(--ui-glass-shadow), inset 0 1px 0 var(--ui-glass-highlight);
  color: var(--ui-text);
  pointer-events: none;
  transform-origin: var(--sht-origin, top left);
  animation: sht-pop-in 150ms cubic-bezier(0.23, 1, 0.32, 1) both;
}

.sht-card[data-instant] {
  animation: none;
}

:root[data-theme='light'] .sht-card {
  background: rgba(255, 255, 255, 0.95);
}

.sht-head {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 8px;
  padding-bottom: 7px;
  border-bottom: 1px solid var(--ui-card-border, var(--ui-border));
}

.sht-title {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: 650;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sht-status {
  flex: none;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 650;
  background: var(--ui-surface-subtle);
  border: 1px solid var(--ui-card-border, var(--ui-border));
  color: var(--ui-text-secondary);
}

.sht-status.is-pending {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
}

.sht-status.is-closed {
  background: var(--ui-danger-soft);
  border-color: color-mix(in srgb, var(--ui-danger) 42%, transparent);
  color: var(--ui-danger-foreground);
}

.sht-rows {
  display: grid;
  gap: 4px;
  margin: 0;
}

.sht-row {
  display: grid;
  grid-template-columns: 88px minmax(0, 1fr);
  gap: 8px;
  align-items: baseline;
  font-size: 12px;
  line-height: 1.35;
}

.sht-row dt {
  color: var(--ui-text-muted);
  font-weight: 500;
}

.sht-row dd {
  margin: 0;
  color: var(--ui-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@keyframes sht-pop-in {
  from {
    opacity: 0;
    transform: scale(0.96);
    filter: blur(2px);
  }
  to {
    opacity: 1;
    transform: scale(1);
    filter: blur(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .sht-card {
    animation: none;
  }
}
</style>
