<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from '../../composables/useI18n';
import { emitQSpaceHaptic } from '../../composables/usePinchGridZoom';
import { isPointerAllowedForElement } from '../../ui/topLayerGuard';

export type ScrubGroup = {
  key: string;
  count: number;
  /** Full label (tooltip, and the visible label for non-date groups). */
  label: string;
  /** Date groups: short label shown on the rail (the year); repeated values are skipped. */
  short?: string | null;
};

const props = defineProps<{
  groups: ScrubGroup[];
  kind: 'date' | 'other';
  /** Current place: group key and fraction (0..1) inside it. */
  current: { key: string; frac: number } | null;
  /** Tooltip text for a pointer position; defaults to the group label. */
  hoverLabel?: (key: string, frac: number) => string;
  /**
   * Phones: float over the right edge of the feed instead of taking a column.
   * At rest only a thumb that shows up while the feed scrolls; dragging it
   * brings up the year rail and the date bubble (the Google Photos pattern).
   */
  overlay?: boolean;
  /** Bumped by the feed on every user scroll; wakes the overlay thumb. */
  activity?: number;
  /** Keep the handle discoverable on touch screens between scrolls. */
  peek?: boolean;
}>();

const emit = defineEmits<{ (e: 'jump', key: string, frac: number): void }>();

const { t } = useI18n();
const FALLBACK_HEIGHT = 600;
const root = ref<HTMLElement | null>(null);
const height = ref(0);
const dragging = ref(false);
const hover = ref<{ y: number; label: string } | null>(null);
let lastHapticGroupKey: string | null = null;

/** Overlay thumb: shown while the feed scrolls, hidden after a quiet pause. */
const THUMB_IDLE_MS = 1600;
const THUMB_HALF = 22;
const awake = ref(false);
let idleTimer: ReturnType<typeof setTimeout> | null = null;
/** Finger offset from the thumb centre at grab time, so grabbing never jumps. */
let grabOffset = 0;
/** Pointer that owns the drag: a second finger on the rail must not end or restart it. */
let activePointer: number | undefined | null = null;

function clearIdle(): void {
  if (idleTimer !== null) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

function wake(): void {
  awake.value = true;
  clearIdle();
  if (dragging.value) return;
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (!dragging.value) awake.value = false;
  }, THUMB_IDLE_MS);
}

watch(
  () => props.activity,
  (next, prev) => {
    if (props.overlay && next !== prev) wake();
  },
);

const total = computed(() => props.groups.reduce((s, g) => s + g.count, 0) || 1);

/** Start/size of every group as fractions of the rail. */
const spans = computed(() => {
  let acc = 0;
  return props.groups.map((g) => {
    const start = acc / total.value;
    acc += g.count;
    return { key: g.key, start, size: g.count / total.value };
  });
});

const railHeight = computed(() => height.value || FALLBACK_HEIGHT);

const marks = computed(() => {
  const maxN = Math.max(...props.groups.map((g) => g.count), 1);
  const out: Array<{
    key: string;
    top: number;
    width: number;
    label: string | null;
    title: string;
    fold: boolean;
  }> = [];
  let lastShort: string | null = null;
  let lastLabelY = -99;
  props.groups.forEach((g, i) => {
    const sp = spans.value[i]!;
    const y = sp.start * railHeight.value;
    let label: string | null = null;
    let fold = false;
    if (props.kind === 'date') {
      const short = g.short ?? null;
      if (short && short !== lastShort && y - lastLabelY > 16) {
        label = short;
        lastLabelY = y;
      }
      if (short) lastShort = short;
    } else if (y - lastLabelY > 26) {
      label = g.label;
      fold = true;
      lastLabelY = y;
    }
    out.push({
      key: g.key,
      top: sp.start * 100,
      width: props.kind === 'date' ? 4 + (10 * g.count) / maxN : 14,
      label,
      title: g.label,
      fold,
    });
  });
  return out;
});

const nowTop = computed(() => {
  const cur = props.current;
  if (!cur) return null;
  const sp = spans.value.find((s) => s.key === cur.key);
  if (!sp) return null;
  return (sp.start + Math.min(Math.max(cur.frac, 0), 1) * sp.size) * 100;
});

/**
 * Overlay: the thumb centre travels over [THUMB_HALF, h - THUMB_HALF] so the
 * pill never leaves the rail. Marks, the thumb and the drag all use this same
 * range, otherwise the ends of the feed are out of reach and a grab near an
 * end jumps the feed.
 */
function clampThumb(y: number, h: number): number {
  if (h <= THUMB_HALF * 2) return h / 2;
  return Math.min(Math.max(y, THUMB_HALF), h - THUMB_HALF);
}

function usableHeight(h: number): number {
  return Math.max(h - THUMB_HALF * 2, 1);
}

/** CSS `top` for a rail position given in percent of the timeline. */
function railTop(pct: number): string {
  if (!props.overlay) return `${pct}%`;
  return `calc(${THUMB_HALF}px + (100% - ${THUMB_HALF * 2}px) * ${pct / 100})`;
}

const thumbTop = computed(() => {
  if (dragging.value && hover.value) return `${hover.value.y}px`;
  if (nowTop.value === null) return null;
  return railTop(nowTop.value);
});

const showRail = computed(() => !props.overlay || dragging.value);

const currentIndex = computed(() => {
  const i = props.groups.findIndex((g) => g.key === props.current?.key);
  return i < 0 ? 0 : i;
});
const valueText = computed(() => props.groups[currentIndex.value]?.label ?? '');

const PAGE_STEP = 5;

function onKey(e: KeyboardEvent): void {
  const n = props.groups.length;
  if (n === 0) return;
  const i = currentIndex.value;
  let to: number;
  switch (e.key) {
    case 'ArrowUp':
      to = i - 1;
      break;
    case 'ArrowDown':
      to = i + 1;
      break;
    case 'PageUp':
      to = i - PAGE_STEP;
      break;
    case 'PageDown':
      to = i + PAGE_STEP;
      break;
    case 'Home':
      to = 0;
      break;
    case 'End':
      to = n - 1;
      break;
    default:
      return;
  }
  e.preventDefault();
  to = Math.min(Math.max(to, 0), n - 1);
  const g = props.groups[to];
  if (g) emit('jump', g.key, 0);
}

function measure(): void {
  const el = root.value;
  if (!el) return;
  height.value = el.getBoundingClientRect().height || el.clientHeight || 0;
}

function labelFor(key: string, frac: number): string {
  if (props.hoverLabel) return props.hoverLabel(key, frac);
  return props.groups.find((g) => g.key === key)?.label ?? '';
}

function move(e: PointerEvent, jump: boolean): void {
  const el = root.value;
  if (!el || props.groups.length === 0) return;
  const r = el.getBoundingClientRect();
  const h = r.height || 1;
  let y: number;
  let yf: number;
  if (props.overlay) {
    y = clampThumb(e.clientY - r.top - grabOffset, h);
    yf = Math.min(Math.max((y - THUMB_HALF) / usableHeight(h), 0), 0.9999);
  } else {
    y = Math.min(Math.max(e.clientY - r.top, 0), h - 1);
    yf = y / h;
  }
  let idx = 0;
  for (let i = 0; i < spans.value.length; i++) {
    if (spans.value[i]!.start <= yf) idx = i;
  }
  const sp = spans.value[idx]!;
  const frac = Math.min(Math.max((yf - sp.start) / (sp.size || 1), 0), 0.999);
  hover.value = { y, label: labelFor(sp.key, frac) };
  if (jump) {
    if (dragging.value && lastHapticGroupKey !== null && lastHapticGroupKey !== sp.key) {
      emitQSpaceHaptic('tick');
    }
    lastHapticGroupKey = sp.key;
    emit('jump', sp.key, frac);
  }
}

function isOtherPointer(e: PointerEvent): boolean {
  return dragging.value && activePointer !== undefined && e.pointerId !== activePointer;
}

function onDown(e: PointerEvent): void {
  if (dragging.value) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (props.overlay) {
    // Only the visible thumb is grabbable: a tap near the edge must still open the tile under it.
    const onThumb = (e.target as Element | null)?.closest?.('.scrub-thumb');
    if (!onThumb || (!awake.value && !props.peek)) return;
    const r = root.value?.getBoundingClientRect();
    const h = r?.height || railHeight.value;
    const centre = h <= THUMB_HALF * 2 ? h / 2 : THUMB_HALF + ((nowTop.value ?? 0) / 100) * usableHeight(h);
    grabOffset = e.clientY - (r?.top ?? 0) - centre;
    clearIdle();
  }
  dragging.value = true;
  activePointer = e.pointerId;
  lastHapticGroupKey = null;
  const el = root.value;
  if (el && typeof el.setPointerCapture === 'function' && e.pointerId !== undefined) {
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Capture is best effort (synthetic events have no active pointer).
    }
  }
  if (!props.overlay) move(e, true);
  else move(e, false);
}

function onMove(e: PointerEvent): void {
  if (isOtherPointer(e)) return;
  if (!dragging.value && !isPointerAllowedForElement(root.value, e)) {
    hover.value = null;
    return;
  }
  move(e, dragging.value);
}

function onUp(e: PointerEvent): void {
  if (isOtherPointer(e)) return;
  const wasDragging = dragging.value;
  dragging.value = false;
  activePointer = null;
  lastHapticGroupKey = null;
  if (e.pointerType !== 'mouse' || props.overlay) {
    hover.value = null;
  }
  if (props.overlay && wasDragging) wake();
}

function onLeave(): void {
  if (!dragging.value) hover.value = null;
}

let ro: ResizeObserver | null = null;
let roRaf = 0;

function scheduleMeasure(): void {
  if (typeof requestAnimationFrame !== 'function') {
    measure();
    return;
  }
  if (roRaf) cancelAnimationFrame(roRaf);
  roRaf = requestAnimationFrame(() => {
    roRaf = 0;
    measure();
  });
}

onMounted(() => {
  measure();
  if (typeof ResizeObserver !== 'undefined' && root.value) {
    ro = new ResizeObserver(scheduleMeasure);
    ro.observe(root.value);
  }
  window.addEventListener('resize', measure);
});
onBeforeUnmount(() => {
  clearIdle();
  if (roRaf && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(roRaf);
    roRaf = 0;
  }
  ro?.disconnect();
  window.removeEventListener('resize', measure);
});
</script>

<template>
  <div
    ref="root"
    class="scrub"
    :class="{ 'is-peeking': peek, 'near-middle': peek && nowTop !== null && Math.abs(nowTop-47) * Math.max(0, railHeight-44) < 6700, drag: dragging, 'is-overlay': overlay, 'is-awake': overlay && (awake || dragging) }"
    data-testid="scrubber"
    role="slider"
    tabindex="0"
    aria-orientation="vertical"
    :aria-label="t('photosScrubberLabel')"
    :aria-valuemin="0"
    :aria-valuemax="Math.max(0, groups.length - 1)"
    :aria-valuenow="currentIndex"
    :aria-valuetext="valueText"
    @keydown="onKey"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
    @pointerleave="onLeave"
  >
    <span v-if="overlay" class="scrub-scrim" aria-hidden="true"></span>
    <template v-for="m in showRail ? marks : []" :key="m.key">
      <span v-if="m.label" class="scrub-year" :class="{ fold: m.fold }" :style="{ top: railTop(m.top) }" :title="m.title">{{ m.label }}</span>
      <span class="scrub-tick" :class="{ other: kind === 'other' }" :style="{ top: railTop(m.top), width: `${m.width}px` }"></span>
    </template>
    <span v-if="hover && !overlay" class="scrub-line" :style="{ top: `${hover.y}px` }"></span>
    <span
      v-if="hover && (!overlay || dragging)"
      class="scrub-hover"
      data-testid="scrub-hover"
      :style="{ top: overlay && thumbTop ? thumbTop : `${hover.y}px` }"
    >{{ hover.label }}</span>
    <span v-if="nowTop !== null && !overlay" class="scrub-now" data-testid="scrub-now" :style="{ top: `${nowTop}%` }"></span>
    <span
      v-if="overlay && thumbTop"
      class="scrub-thumb"
      :class="{ 'is-awake': awake || dragging }"
      data-testid="scrub-thumb"
      aria-hidden="true"
      :style="{ top: thumbTop }"
    >
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="m7 9 5-5 5 5" />
        <path d="m7 15 5 5 5-5" />
      </svg>
    </span>
  </div>
</template>

<style scoped>
.scrub {
  position: relative;
  width: 56px;
  flex: none;
  margin: 14px 6px 14px 0;
  cursor: ns-resize;
  user-select: none;
  touch-action: none;
}
.scrub:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
  border-radius: 4px;
}
.scrub-tick {
  position: absolute;
  right: 8px;
  height: 2px;
  border-radius: 1px;
  background: color-mix(in srgb, var(--ui-text-muted) 40%, transparent);
}
.scrub-tick.other {
  background: color-mix(in srgb, var(--ui-accent-strong) 55%, transparent);
}
.scrub-year {
  position: absolute;
  right: 16px;
  transform: translateY(-50%);
  font-size: 11px;
  font-weight: 600;
  color: var(--ui-text-muted);
  white-space: nowrap;
}
.scrub-year.fold {
  font-weight: 500;
  max-width: 40px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.scrub-now {
  position: absolute;
  right: 2px;
  left: auto;
  width: 3px;
  height: 18px;
  border-radius: 999px;
  transform: translateY(-50%);
  background: var(--ui-brand);
  box-shadow: 0 0 10px color-mix(in srgb, var(--ui-brand) 60%, transparent);
  pointer-events: none;
}
.scrub-line {
  position: absolute;
  left: 6px;
  right: 0;
  height: 1px;
  background: color-mix(in srgb, var(--ui-accent-strong) 50%, transparent);
  pointer-events: none;
}
.scrub-hover {
  position: absolute;
  right: calc(100% + 6px);
  transform: translateY(-50%);
  padding: 5px 10px;
  border-radius: 8px;
  background: var(--ui-glass-bg);
  border: 1px solid var(--ui-glass-border);
  backdrop-filter: blur(var(--ui-glass-blur, 18px));
  color: var(--ui-text);
  font-weight: 600;
  white-space: nowrap;
  pointer-events: none;
  z-index: 5;
}
:root[data-theme='light'] .scrub-hover {
  background: rgba(255, 255, 255, 0.92);
  border-color: var(--ui-glass-border);
  color: var(--ui-text);
}

@media (max-width: 768px), (pointer: coarse) {
  .scrub {
    min-width: 40px;
  }
  .scrub-hover {
    right: 48px;
    padding: 6px 12px;
    font-size: 13px;
    border-radius: 10px;
    box-shadow: var(--ui-glass-surface-shadow);
  }
}
/* Phones: the rail floats over the feed (Google Photos pattern) so the
   tiles get the full width. At rest nothing covers the photos; a scroll
   shows the thumb, a drag brings up the scrim, years and the date bubble. */
.scrub.is-overlay {
  position: absolute;
  top: calc(var(--dp-top-h, 50px) + 12px);
  /* Clear the floating create button (bottom 20px + 52px). */
  bottom: calc(84px + env(safe-area-inset-bottom, 0px));
  right: 0;
  width: 44px;
  min-width: 0;
  margin: 0;
  z-index: 12;
  pointer-events: none;
  cursor: default;
}
.scrub.is-overlay.drag {
  pointer-events: auto;
  cursor: grabbing;
}
.scrub-scrim {
  position: absolute;
  top: -48px;
  bottom: -48px;
  right: 0;
  width: 132px;
  /* Fade top and bottom so the scrim never draws a hard horizontal edge. */
  -webkit-mask-image: linear-gradient(180deg, transparent 0, #000 56px, #000 calc(100% - 56px), transparent 100%);
  mask-image: linear-gradient(180deg, transparent 0, #000 56px, #000 calc(100% - 56px), transparent 100%);
  background: linear-gradient(90deg, transparent 0%, color-mix(in srgb, var(--ui-page) 50%, transparent) 55%, color-mix(in srgb, var(--ui-page) 72%, transparent) 100%);
  opacity: 0;
  transition: opacity 180ms ease;
  pointer-events: none;
}
:root[data-theme='light'] .scrub-scrim {
  background: linear-gradient(90deg, transparent 0%, color-mix(in srgb, var(--ui-page) 70%, transparent) 55%, color-mix(in srgb, var(--ui-page) 90%, transparent) 100%);
}
.scrub.is-overlay.drag .scrub-scrim {
  opacity: 1;
}
.scrub.is-overlay .scrub-tick {
  right: 14px;
  background: color-mix(in srgb, var(--ui-text) 45%, transparent);
}
.scrub.is-overlay .scrub-year {
  right: 40px;
  font-size: 12px;
  font-weight: 700;
  color: var(--ui-text);
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.45);
}
:root[data-theme='light'] .scrub.is-overlay .scrub-year {
  text-shadow: 0 1px 2px rgba(255, 255, 255, 0.8);
}
.scrub.is-overlay .scrub-hover {
  right: 44px;
  margin-right: 6px;
}
.scrub-thumb {
  position: absolute;
  right: 6px;
  width: 30px;
  height: 44px;
  box-sizing: border-box;
  display: grid;
  place-items: center;
  border-radius: 999px;
  background: var(--ui-glass-tint, transparent), var(--ui-glass-bg, rgba(13, 17, 14, 0.78));
  border: 1px solid var(--ui-glass-border);
  box-shadow: inset 0 1px 0 var(--ui-glass-highlight, transparent), var(--ui-glass-surface-shadow);
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.22);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.22);
  color: var(--ui-text);
  opacity: 0;
  transform: translate(10px, -50%);
  transition:
    opacity 200ms ease,
    transform 240ms var(--motion-spring-snappy, cubic-bezier(0.22, 1, 0.36, 1)),
    background-color 140ms ease;
  pointer-events: none;
  touch-action: none;
  -webkit-tap-highlight-color: transparent;
}
/* 48px-wide touch target around the 30x44 pill. */
.scrub-thumb::before {
  content: '';
  position: absolute;
  inset: -8px -6px -8px -12px;
}
.scrub-thumb.is-awake {
  opacity: 1;
  transform: translate(0, -50%);
  pointer-events: auto;
  cursor: grab;
}
.scrub.is-overlay.drag .scrub-thumb {
  background: var(--ui-glass-accent-tint, transparent), var(--ui-glass-accent-bg, var(--ui-brand));
  border-color: var(--ui-glass-accent-border, var(--ui-brand));
  color: var(--ui-glass-accent-text, var(--ui-text));
  transform: translate(0, -50%) scale(1.06);
  transition: opacity 200ms ease, background-color 140ms ease;
}
:root[data-theme='light'] .scrub-thumb {
  background: rgba(255, 255, 255, 0.92);
  border-color: var(--ui-glass-border);
}
:root[data-theme='light'] .scrub.is-overlay.drag .scrub-thumb {
  background: var(--ui-glass-accent-tint, transparent), var(--ui-glass-accent-bg, var(--ui-brand));
  border-color: var(--ui-glass-accent-border, var(--ui-brand));
}
.scrub.is-overlay:focus-visible {
  outline: none;
}
.scrub.is-overlay:focus-visible .scrub-thumb {
  opacity: 1;
  transform: translate(0, -50%);
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}
@media (prefers-reduced-motion: reduce) {
  .scrub-thumb,
  .scrub-scrim {
    transition: none;
  }
}
</style>

<style>
/* Android: the create button sits above the bottom tab bar (bottom 74px + 52px). */
.is-android-app .scrub.is-overlay {
  bottom: calc(140px + env(safe-area-inset-bottom, 0px));
}
</style>
