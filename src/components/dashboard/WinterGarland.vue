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
        :class="{ lit: active === span * sockets.length + index }"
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
const colors = ['#ffba56', '#ffdfa1', '#98d9ff', '#ffc573', '#92daff', '#ffd18d', '#ffe5b0'];
const layer = ref<HTMLElement>();
const active = ref(-1);
let releaseTimer: number | null = null;

function clearReleaseTimer() {
  if (releaseTimer !== null) {
    window.clearTimeout(releaseTimer);
    releaseTimer = null;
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

function track(event: PointerEvent) {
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
  host?.addEventListener('pointermove', track, { capture: true, passive: true });
  host?.addEventListener('pointerup', onPointerEnd, { capture: true, passive: true });
  host?.addEventListener('touchmove', trackTouch, { capture: true, passive: true });
  host?.addEventListener('touchend', onTouchEnd, { capture: true, passive: true });
  host?.addEventListener('touchcancel', onTouchEnd, { capture: true, passive: true });
  host?.addEventListener('pointerleave', leave);
});
onBeforeUnmount(() => {
  clearReleaseTimer();
  host?.removeEventListener('pointermove', track, true);
  host?.removeEventListener('pointerup', onPointerEnd, true);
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
  transition: box-shadow 180ms;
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
@keyframes winter-swing {
  25% { transform: rotate(25deg); }
  55% { transform: rotate(-16deg); }
  80% { transform: rotate(7deg); }
}
@media (prefers-reduced-motion: reduce) {
  .lamp, .lamp.lit { animation: none; transition: none; }
}
</style>
