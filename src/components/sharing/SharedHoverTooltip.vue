<template>
  <Teleport to="body">
    <div
      v-if="visible && info"
      class="sht-card"
      :style="cardStyle"
      role="tooltip"
      data-shared-hover-tooltip
      @pointerenter="keep"
      @pointerleave="hide"
      @click="onCopyClick"
    >
      <div class="sht-head">
        <ResourceIcon :kind="info.kind" :size="16" />
        <strong class="sht-title" :data-copy="info.title" :title="t('fileInfoCopy')">{{ info.title }}</strong>
        <span
          v-if="info.statusLabel"
          class="sht-status"
          :class="{ 'is-pending': info.isPending, 'is-closed': info.isClosed }"
        >{{ info.statusLabel }}</span>
      </div>

      <dl class="sht-rows">
        <div v-if="info.typeAndAccess" class="sht-row">
          <dt>{{ t('sharedTooltipTypeAccess') }}</dt>
          <dd :data-copy="info.typeAndAccess" :title="t('fileInfoCopy')">{{ info.typeAndAccess }}</dd>
        </div>
        <div v-if="info.sizeLabel" class="sht-row">
          <dt>{{ t('explorerColSize') }}</dt>
          <dd :data-copy="info.sizeLabel" :title="t('fileInfoCopy')">{{ info.sizeLabel }}</dd>
        </div>
        <div v-if="info.ownerLabel" class="sht-row">
          <dt>{{ t('sharedSortOwner') }}</dt>
          <dd :data-copy="info.ownerLabel" :title="t('fileInfoCopy')">{{ info.ownerLabel }}</dd>
        </div>
        <div v-if="info.updatedLabel" class="sht-row">
          <dt>{{ t('sharedTooltipUpdated') }}</dt>
          <dd :data-copy="info.updatedLabel" :title="t('fileInfoCopy')">{{ info.updatedLabel }}</dd>
        </div>
        <div v-if="info.albumsLabel" class="sht-row">
          <dt>{{ t('explorerColAlbums') }}</dt>
          <dd :data-copy="info.albumsLabel" :title="t('fileInfoCopy')">{{ info.albumsLabel }}</dd>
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
import { copyFact, FILE_INFO_GRACE_MS, whenPointerRests } from '../../directives/fileInfo';
import { isPointerAllowedForElement } from '../../ui/topLayerGuard';
import ResourceIcon from '../ResourceIcon.vue';

const CARD_WIDTH = 296;
const CARD_EST_HEIGHT = 176;

const { t } = useI18n();

const visible = ref(false);
const info = ref<SharedTooltipInfo | null>(null);
const coords = ref<{ top?: number; bottom?: number; left: number; origin: string }>({ top: 0, left: 0, origin: 'top left' });

let stopWait: (() => void) | null = null;

function isDesktopFinePointer(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

function clearOpenTimer() {
  stopWait?.();
  stopWait = null;
}

function positionNear(anchorEl: Element, event?: { clientX: number }) {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const rect = anchorEl.getBoundingClientRect();
  // Against the tile, so the pointer reaches the card without crossing another one; a table row is
  // wide, there it opens at the pointer.
  const wide = rect.width > 420;
  const baseX = wide && event && event.clientX > 0 ? event.clientX : rect.left;
  const width = Math.min(CARD_WIDTH, vw - 24);
  const left = Math.round(Math.max(12, Math.min(vw - width - 12, baseX)));
  const flipUp = rect.bottom + CARD_EST_HEIGHT > vh - 12 && rect.top > CARD_EST_HEIGHT + 12;
  coords.value = flipUp
    ? { bottom: Math.round(vh - rect.top + 4), left, origin: 'bottom left' }
    : { top: Math.round(Math.max(12, Math.min(vh - CARD_EST_HEIGHT - 12, rect.bottom + 4))), left, origin: 'top left' };
}

let graceTimer: ReturnType<typeof setTimeout> | null = null;
function stopGrace() {
  if (graceTimer !== null) clearTimeout(graceTimer);
  graceTimer = null;
}
/** The pointer reached the card: it stays, and a tile crossed on the way raises nothing. */
function keep() {
  clearOpenTimer();
  stopGrace();
}
function onCopyClick(event: MouseEvent) {
  const value = (event.target as HTMLElement).closest<HTMLElement>('[data-copy]');
  if (value) void copyFact(value);
}

function onTargetEnter(nextInfo: SharedTooltipInfo, targetEl: Element | null, event: PointerEvent | MouseEvent) {
  if (!targetEl || !isDesktopFinePointer()) return;
  if ('pointerType' in event && event.pointerType && event.pointerType !== 'mouse') return;
  if (!isPointerAllowedForElement(targetEl, event)) {
    hide();
    return;
  }

  clearOpenTimer();
  // Back on its own tile the card stays; over another one it goes, and that one has to be rested on too.
  if (visible.value && info.value?.key === nextInfo.key) {
    stopGrace();
    return;
  }

  stopWait = whenPointerRests(targetEl, event, (at) => {
    stopWait = null;
    if (!targetEl.isConnected || !isPointerAllowedForElement(targetEl)) return;
    stopGrace();
    positionNear(targetEl, at);
    info.value = nextInfo;
    visible.value = true;
  });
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
    stopGrace();
    graceTimer = setTimeout(() => { visible.value = false; }, FILE_INFO_GRACE_MS);
  }
}

function hide() {
  clearOpenTimer();
  stopGrace();
  visible.value = false;
}

const cardStyle = computed(() => ({
  top: coords.value.top === undefined ? 'auto' : `${coords.value.top}px`,
  bottom: coords.value.bottom === undefined ? 'auto' : `${coords.value.bottom}px`,
  left: `${coords.value.left}px`,
  '--sht-origin': coords.value.origin,
}));

onBeforeUnmount(() => {
  clearOpenTimer();
  stopGrace();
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
  transform-origin: var(--sht-origin, top left);
  animation: sht-pop-in 150ms cubic-bezier(0.23, 1, 0.32, 1) both;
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
  overflow-wrap: anywhere;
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
  overflow-wrap: anywhere;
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
