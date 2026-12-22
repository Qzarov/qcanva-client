<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';

const props = withDefaults(defineProps<{
  label: string;
  /** How long the press has to last, ms. */
  duration?: number;
  disabled?: boolean;
  /** Red styling for destructive actions. */
  danger?: boolean;
}>(), { duration: 1600, disabled: false, danger: true });

const emit = defineEmits<{ confirm: []; start: [] }>();

const holding = ref(false);
let timer: ReturnType<typeof setTimeout> | null = null;
/** The key that started a keyboard hold; any keyup of it cancels. */
let heldKey: string | null = null;

function clearTimer() {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
}

function start() {
  if (props.disabled || holding.value) return;
  holding.value = true;
  emit('start');
  timer = setTimeout(() => {
    timer = null;
    holding.value = false;
    heldKey = null;
    // The button may have been disabled during the hold (a request started meanwhile): then nothing is confirmed.
    if (props.disabled) return;
    emit('confirm');
  }, props.duration);
}

function cancel() {
  clearTimer();
  holding.value = false;
  heldKey = null;
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== undefined && e.button !== 0) return;
  // Touch has no pointerleave while the finger is down; keep the stream on the button and check the bounds by hand.
  try {
    (e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId);
  } catch {
    // Capture is an extra; the hold works without it.
  }
  start();
}

function onPointerMove(e: PointerEvent) {
  if (!holding.value || heldKey !== null) return;
  const el = e.currentTarget as HTMLElement | null;
  const r = el?.getBoundingClientRect();
  if (!r || (r.width === 0 && r.height === 0)) return;
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) cancel();
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key !== ' ' && e.key !== 'Enter') return;
  // Never let Space/Enter fire a click: a hold is the only way to confirm.
  e.preventDefault();
  if (e.repeat || heldKey !== null) return;
  heldKey = e.key;
  start();
}

function onKeyUp(e: KeyboardEvent) {
  if (e.key !== ' ' && e.key !== 'Enter') return;
  e.preventDefault();
  cancel();
}

function onVisibility() {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') cancel();
}

onMounted(() => {
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('blur', cancel);
});
onBeforeUnmount(() => {
  cancel();
  document.removeEventListener('visibilitychange', onVisibility);
  window.removeEventListener('blur', cancel);
});
</script>

<template>
  <button
    type="button"
    class="hold"
    :class="{ 'is-holding': holding, 'is-danger': danger }"
    :disabled="disabled"
    :data-holding="holding ? 'true' : 'false'"
    :style="{ '--hold-ms': `${duration}ms` }"
    data-hold-to-confirm
    @pointerdown="onPointerDown"
    @pointerup="cancel"
    @pointercancel="cancel"
    @pointerleave="cancel"
    @pointermove="onPointerMove"
    @contextmenu.prevent
    @keydown="onKeyDown"
    @keyup="onKeyUp"
    @blur="cancel"
    @click.prevent
  >
    <span class="hold-fill" aria-hidden="true" />
    <span class="hold-label">{{ label }}</span>
  </button>
</template>

<style scoped>
.hold {
  position: relative;
  overflow: hidden;
  min-height: 40px;
  padding: 8px 16px;
  border-radius: var(--radius-sm, 8px);
  border: 1px solid var(--ui-danger);
  background: transparent;
  color: var(--ui-danger-foreground);
  font: inherit;
  font-size: 14px;
  cursor: pointer;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}
.hold:not(.is-danger) {
  border-color: var(--ui-border);
  color: var(--ui-text);
}
.hold:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.hold:focus-visible {
  outline: 2px solid var(--ui-focus, currentColor);
  outline-offset: 2px;
}
.hold-fill {
  position: absolute;
  inset: 0;
  background: var(--ui-danger-soft, rgba(251, 70, 76, 0.18));
  transform: scaleX(0);
  transform-origin: left center;
  /* Release snaps back fast. */
  transition: transform 140ms ease-out;
}
.is-holding .hold-fill {
  transform: scaleX(1);
  /* Filling is linear over the whole hold time. */
  transition: transform var(--hold-ms, 1600ms) linear;
  background: var(--ui-danger);
  opacity: 0.35;
}
.hold-label {
  position: relative;
}
@media (prefers-reduced-motion: reduce) {
  .hold-fill,
  .is-holding .hold-fill {
    transition: none;
  }
  .is-holding .hold-fill {
    transform: scaleX(0.04);
  }
  .is-holding {
    outline: 2px dashed var(--ui-danger);
    outline-offset: 2px;
  }
}
</style>
