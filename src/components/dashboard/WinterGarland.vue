<template>
  <div ref="layer" class="garland" aria-hidden="true">
    <div v-for="(sag, span) in arcs" :key="span" class="strand">
      <svg viewBox="0 0 100 24" preserveAspectRatio="none" width="100%" height="24">
        <path :d="'M0 0 Q50 ' + (2 * sag) + ' 100 0'" fill="none" stroke="currentColor" vector-effect="non-scaling-stroke" />
      </svg>
      <i
        v-for="(x, index) in sockets"
        :key="x"
        class="lamp"
        :class="{
          lit: isLampLit(span * sockets.length + index),
          'tap-lit': tappedLamps.has(span * sockets.length + index),
          twinkle: isLampTwinkling(span * sockets.length + index),
        }"
        :style="{
          left: x * 100 + '%',
          top: 4 * sag * x * (1 - x) + 'px',
          color: colors[(span * sockets.length + index) % colors.length],
        }"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { isPointerAllowedForElement, type PointerLikeEvent } from '../../ui/topLayerGuard';

const props = defineProps<{ header?: boolean }>();

const arcs = [10, 13, 9, 12, 10, 13];
const sockets = [0.16, 0.5, 0.84];
const totalLamps = arcs.length * sockets.length;
const colors = ['#ffba56', '#ffdfa1', '#98d9ff', '#ffc573', '#92daff', '#ffd18d', '#ffe5b0'];

const TAP_LIT_DURATION_MS = 2400;
const TAP_TWINKLE_DURATION_MS = 750;
const TAP_MAX_MOVE_PX = 10;
const TAP_HIT_RADIUS_PX = 28;
const INTERACTIVE_HEADER_SELECTOR =
  'button, a, input, select, textarea, [role="button"], [role="menuitem"], [role="tab"], [contenteditable="true"]';

const layer = ref<HTMLElement>();
const active = ref(-1);
const tappedLamps = ref<Set<number>>(new Set());
const twinkleLamps = ref<Set<number>>(new Set());

const litUntil = new Map<number, number>();
const twinkleUntil = new Map<number, number>();
let releaseTimer: number | null = null;
let tapLitTimer: number | null = null;
let tapStart: { pointerId: number; x: number; y: number } | null = null;

function isLampLit(lampIdx: number): boolean {
  return active.value === lampIdx || tappedLamps.value.has(lampIdx);
}

function isLampTwinkling(lampIdx: number): boolean {
  return twinkleLamps.value.has(lampIdx) && !isLampLit(lampIdx);
}

function clearReleaseTimer() {
  if (releaseTimer !== null) {
    window.clearTimeout(releaseTimer);
    releaseTimer = null;
  }
}

function clearTapLitTimer() {
  if (tapLitTimer !== null) {
    window.clearTimeout(tapLitTimer);
    tapLitTimer = null;
  }
}

function syncTapLamps() {
  clearTapLitTimer();
  const now = Date.now();
  let nextExpiry = Infinity;

  for (const [idx, until] of litUntil) {
    if (until <= now) {
      litUntil.delete(idx);
    } else if (until < nextExpiry) {
      nextExpiry = until;
    }
  }

  for (const [idx, until] of twinkleUntil) {
    if (until <= now) {
      twinkleUntil.delete(idx);
    } else if (until < nextExpiry) {
      nextExpiry = until;
    }
  }

  tappedLamps.value = new Set(litUntil.keys());
  twinkleLamps.value = new Set(twinkleUntil.keys());

  if (nextExpiry < Infinity) {
    tapLitTimer = window.setTimeout(() => {
      tapLitTimer = null;
      syncTapLamps();
    }, Math.max(0, nextExpiry - now));
  }
}

function leave() {
  clearReleaseTimer();
  active.value = -1;
}

function scheduleTouchLeave() {
  clearReleaseTimer();
  releaseTimer = window.setTimeout(() => {
    releaseTimer = null;
    active.value = -1;
  }, 320);
}

function isInteractiveHeaderTarget(target: EventTarget | null | undefined): boolean {
  if (!(target instanceof Element)) return false;
  const interactive = target.closest(INTERACTIVE_HEADER_SELECTOR);
  const headerContainer =
    layer.value?.closest('header, .explorer-headroom, .wl-topbar, .dp-top') ?? layer.value?.parentElement;
  return Boolean(interactive && headerContainer?.contains(interactive));
}

function findTapLampIndex(clientX: number, clientY: number, guardEvent: PointerLikeEvent): number {
  if (!layer.value) return -1;
  const bounds = layer.value.getBoundingClientRect();
  if (!bounds.width) return -1;

  const y = clientY - bounds.top;
  if (y < -8 || y > 44) return -1;
  if (y < 0 && isInteractiveHeaderTarget(guardEvent.target)) return -1;

  const x = clientX - bounds.left;
  if (x < -TAP_HIT_RADIUS_PX || x > bounds.width + TAP_HIT_RADIUS_PX) return -1;

  const width = bounds.width / arcs.length;
  let bestIdx = -1;
  let bestDist = TAP_HIT_RADIUS_PX;

  for (let span = 0; span < arcs.length; span++) {
    for (let s = 0; s < sockets.length; s++) {
      const socketX = (span + sockets[s]!) * width;
      const dist = Math.abs(socketX - x);
      if (dist <= bestDist) {
        bestDist = dist;
        bestIdx = span * sockets.length + s;
      }
    }
  }

  return bestIdx;
}

function handleTap(clientX: number, clientY: number, guardEvent: PointerLikeEvent) {
  if (!layer.value) return;
  if (!isPointerAllowedForElement(layer.value, guardEvent)) return;

  const lampIdx = findTapLampIndex(clientX, clientY, guardEvent);
  if (lampIdx < 0) return;

  const now = Date.now();
  litUntil.set(lampIdx, now + TAP_LIT_DURATION_MS);
  twinkleUntil.delete(lampIdx);

  for (const neighbor of [lampIdx - 1, lampIdx + 1]) {
    if (neighbor >= 0 && neighbor < totalLamps && !litUntil.has(neighbor)) {
      twinkleUntil.set(neighbor, Math.max(twinkleUntil.get(neighbor) ?? 0, now + TAP_TWINKLE_DURATION_MS));
    }
  }

  syncTapLamps();
}

function trackPoint(clientX: number, clientY: number, isTouch: boolean, guardEvent: PointerLikeEvent) {
  if (!layer.value) return;
  if (!isPointerAllowedForElement(layer.value, guardEvent)) return leave();
  const bounds = layer.value.getBoundingClientRect();
  const y = clientY - bounds.top;
  const maxY = isTouch ? 42 : 32;
  if (y < (isTouch ? -8 : 0) || y > maxY || !bounds.width) {
    if (!isTouch) leave();
    return;
  }
  const width = bounds.width / arcs.length;
  const x = clientX - bounds.left;
  if (x < 0 || x >= bounds.width) {
    if (!isTouch) leave();
    return;
  }
  const span = Math.floor(x / width);
  const hitHalf = isTouch ? Math.min(26, width / 4) : Math.min(18, width / 6);
  const socket = sockets.findIndex(offset => Math.abs((span + offset) * width - x) < hitHalf);
  if (socket >= 0) {
    clearReleaseTimer();
    active.value = span * sockets.length + socket;
  } else if (!isTouch) {
    active.value = -1;
  }
}

function onPointerDown(event: PointerEvent) {
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  if (event.pointerType === 'touch' && tapStart && tapStart.pointerId !== event.pointerId) {
    tapStart = null;
    return;
  }
  if (!layer.value || !isPointerAllowedForElement(layer.value, event)) {
    tapStart = null;
    return;
  }
  tapStart = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
}

function track(event: PointerEvent) {
  if (tapStart && tapStart.pointerId === event.pointerId) {
    if (Math.hypot(event.clientX - tapStart.x, event.clientY - tapStart.y) >= TAP_MAX_MOVE_PX) {
      tapStart = null;
    }
  }
  trackPoint(event.clientX, event.clientY, event.pointerType === 'touch', event);
}

function trackTouch(event: TouchEvent) {
  if (event.touches.length !== 1) return;
  const touch = event.touches[0];
  if (!touch) return;
  trackPoint(touch.clientX, touch.clientY, true, {
    clientX: touch.clientX,
    clientY: touch.clientY,
    target: event.target,
  });
}

function onPointerEnd(event: PointerEvent) {
  const start = tapStart && tapStart.pointerId === event.pointerId ? tapStart : null;
  if (start) {
    tapStart = null;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < TAP_MAX_MOVE_PX) {
      handleTap(event.clientX, event.clientY, event);
    }
  }
  if (event.pointerType === 'touch') scheduleTouchLeave();
}

function onPointerCancel(event: PointerEvent) {
  if (tapStart && tapStart.pointerId === event.pointerId) {
    tapStart = null;
  }
  if (event.pointerType === 'touch') scheduleTouchLeave();
}

function onTouchEnd(event: TouchEvent) {
  if (event.touches.length === 0) scheduleTouchLeave();
}

// The lights hang outside the header. Track pointer movement through the
// surrounding shell so the controls beneath them retain every click.
let host: HTMLElement | null | undefined;
onMounted(() => {
  host = props.header
    ? layer.value?.parentElement?.parentElement
    : layer.value?.closest<HTMLElement>('.ui-modal, [role="dialog"], [role="alertdialog"], .dashboard-add-dialog');
  host?.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
  host?.addEventListener('pointermove', track, { capture: true, passive: true });
  host?.addEventListener('pointerup', onPointerEnd, { capture: true, passive: true });
  host?.addEventListener('pointercancel', onPointerCancel, { capture: true, passive: true });
  host?.addEventListener('touchmove', trackTouch, { capture: true, passive: true });
  host?.addEventListener('touchend', onTouchEnd, { capture: true, passive: true });
  host?.addEventListener('touchcancel', onTouchEnd, { capture: true, passive: true });
  host?.addEventListener('pointerleave', leave);
});
onBeforeUnmount(() => {
  clearReleaseTimer();
  clearTapLitTimer();
  litUntil.clear();
  twinkleUntil.clear();
  tapStart = null;
  host?.removeEventListener('pointerdown', onPointerDown, true);
  host?.removeEventListener('pointermove', track, true);
  host?.removeEventListener('pointerup', onPointerEnd, true);
  host?.removeEventListener('pointercancel', onPointerCancel, true);
  host?.removeEventListener('touchmove', trackTouch, true);
  host?.removeEventListener('touchend', onTouchEnd, true);
  host?.removeEventListener('touchcancel', onTouchEnd, true);
  host?.removeEventListener('pointerleave', leave);
});
</script>

<style scoped>
.garland {
  display: flex;
  pointer-events: none;
  user-select: none;
  height: 24px;
  color: color-mix(in srgb, var(--ui-text) 45%, transparent);
}
.strand {
  flex: 1;
  min-width: 0;
  position: relative;
}
.lamp {
  position: absolute;
  width: 6px;
  height: 8px;
  margin: 3px 0 0 -3px;
  border-radius: 45% 45% 55% 55%;
  background: radial-gradient(ellipse, white 15%, currentColor 74%);
  box-shadow: 0 0 4px currentColor, 0 0 10px currentColor;
  transform-origin: center -3px;
  transition: box-shadow 420ms ease-out, filter 420ms ease-out;
}
.lamp::before {
  content: '';
  position: absolute;
  inset: -3px 1px auto;
  height: 3px;
  border-radius: 1px;
  background: #8a8980;
}
.lamp.lit {
  box-shadow: 0 0 6px 2px currentColor, 0 0 17px 4px currentColor;
  animation: winter-swing 800ms ease-in-out;
}
.lamp.tap-lit {
  box-shadow: 0 0 7px 2.5px currentColor, 0 0 20px 5px currentColor;
  filter: brightness(1.18);
}
.lamp.twinkle {
  box-shadow: 0 0 5px 1.5px currentColor, 0 0 13px 2.5px currentColor;
}
@keyframes winter-swing {
  25% { transform: rotate(25deg); }
  55% { transform: rotate(-16deg); }
  80% { transform: rotate(7deg); }
}
@media (prefers-reduced-motion: reduce) {
  .lamp, .lamp.lit, .lamp.tap-lit, .lamp.twinkle { animation: none; transition: none; }
}
</style>
