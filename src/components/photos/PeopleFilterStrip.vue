<!--
  Horizontal people filter strip shown at the top of open Spaces (Explorer & Media)
  and Media sections. Hidden completely when 0 recognized people exist in the current scope.
  Design: large circular portrait medallions (64x64 desktop, 58x58 mobile) with centered
  1-line name + quiet tabular count below (zero text over face), concentric accent ring +
  check badge on selection, matching circular Reset medallion when >= 2 selected,
  desktop LMB drag-scroll with velocity inertia, native touch pan-x on mobile,
  dynamic edge fade mask, and TransitionGroup FLIP motion.
-->
<template>
  <Transition name="pfs-bar">
    <div
      v-if="people.length > 0"
      class="pfs"
      :class="{
        'is-compact': compact,
        'is-flush': flush,
        'fade-left': fadeLeft,
        'fade-right': fadeRight,
        'is-dragging': isDragging,
      }"
      role="region"
      :aria-label="t('galleryPeopleStripLabel')"
      data-testid="people-filter-strip"
    >
      <div
        ref="trackEl"
        class="pfs-track"
        role="group"
        :aria-label="t('galleryPeopleStripLabel')"
        @scroll.passive="syncEdgeFade"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
      >
        <TransitionGroup name="pfs-item">
          <button
            v-for="person in orderedPeople"
            :key="person.id"
            type="button"
            class="pfs-chip"
            :class="{ 'is-selected': selectedSet.has(person.id) }"
            :aria-pressed="selectedSet.has(person.id)"
            :data-pfs-person="person.id"
            @click="onChipClick(person.id)"
          >
            <span class="pfs-ava-wrap">
              <span class="pfs-ava">
                <img
                  v-if="person.thumbUrl"
                  :src="resolveThumb(person.thumbUrl)"
                  alt=""
                  draggable="false"
                  loading="lazy"
                  decoding="async"
                />
                <span v-else class="pfs-ava-fallback" aria-hidden="true">
                  {{ initialOf(person.name) }}
                </span>
              </span>
              <span v-if="selectedSet.has(person.id)" class="pfs-check-dot" aria-hidden="true">
                <Check :size="11" :stroke-width="3" />
              </span>
            </span>
            <span class="pfs-name" :class="{ 'is-unnamed': !person.name.trim() }">
              {{ person.name.trim() || t('galleryPeopleUnnamed') }}
            </span>
            <span class="pfs-count">{{ person.count }}</span>
          </button>
        </TransitionGroup>

        <Transition name="pfs-clear">
          <button
            v-if="showClear && selectedIds.length >= 2"
            key="__pfs_clear"
            type="button"
            class="pfs-clear"
            data-testid="people-filter-strip-clear"
            :aria-label="t('resetFilters')"
            @click="onClearClick"
          >
            <span class="pfs-ava-wrap">
              <span class="pfs-ava pfs-clear-disc" aria-hidden="true">
                <X :size="20" :stroke-width="2" />
              </span>
            </span>
            <span class="pfs-name pfs-clear-label">{{ t('galleryPeopleResetShort') }}</span>
            <span class="pfs-count" aria-hidden="true">&nbsp;</span>
          </button>
        </Transition>
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { Check, X } from '@lucide/vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { API_BASE } from '../../api/client';
import { resolveDownloadUrl } from '../../api/drive';
import type { PersonSummary } from '../../api/photos';
import { useI18n } from '../../composables/useI18n';

const props = withDefaults(defineProps<{
  people: readonly PersonSummary[];
  selectedIds: readonly string[];
  compact?: boolean;
  showClear?: boolean;
  flush?: boolean;
}>(), {
  compact: false,
  showClear: true,
  flush: false,
});

const emit = defineEmits<{
  (e: 'toggle', personId: string): void;
  (e: 'clear'): void;
}>();

const { t } = useI18n();
const trackEl = ref<HTMLElement | null>(null);
const fadeLeft = ref(false);
const fadeRight = ref(false);
const isDragging = ref(false);

const selectedSet = computed(() => new Set(props.selectedIds));

// Keep selected people gently surfaced on the left so active filters stay visible
const orderedPeople = computed(() => {
  if (props.selectedIds.length === 0) return props.people;
  const sel: PersonSummary[] = [];
  const rest: PersonSummary[] = [];
  for (const p of props.people) {
    if (selectedSet.value.has(p.id)) sel.push(p);
    else rest.push(p);
  }
  return [...sel, ...rest];
});

function resolveThumb(url: string): string {
  if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('http')) return url;
  return resolveDownloadUrl(url, API_BASE);
}

function initialOf(name: string): string {
  return (name.trim().charAt(0) || '?').toUpperCase();
}

function syncEdgeFade(): void {
  const el = trackEl.value;
  if (!el) {
    fadeLeft.value = false;
    fadeRight.value = false;
    return;
  }
  const maxScroll = el.scrollWidth - el.clientWidth;
  fadeLeft.value = el.scrollLeft > 4;
  fadeRight.value = maxScroll > 4 && el.scrollLeft < maxScroll - 4;
}

// Desktop LMB drag-scroll with velocity inertia (never intercepts touch!)
let dragPointerId: number | null = null;
let dragStartX = 0;
let dragStartScroll = 0;
let lastX = 0;
let lastTs = 0;
let velocity = 0;
let suppressNextClick = false;
let inertiaRaf: number | null = null;

function stopInertia(): void {
  if (inertiaRaf !== null) {
    cancelAnimationFrame(inertiaRaf);
    inertiaRaf = null;
  }
}

function onPointerDown(e: PointerEvent): void {
  if (e.pointerType !== 'mouse' || e.button !== 0) return;
  const el = trackEl.value;
  if (!el || el.scrollWidth <= el.clientWidth + 2) return;
  stopInertia();
  dragPointerId = e.pointerId;
  dragStartX = e.clientX;
  dragStartScroll = el.scrollLeft;
  lastX = e.clientX;
  lastTs = performance.now();
  velocity = 0;
  suppressNextClick = false;
}

function onPointerMove(e: PointerEvent): void {
  if (dragPointerId !== e.pointerId) return;
  const el = trackEl.value;
  if (!el) return;
  const dx = e.clientX - dragStartX;
  if (!isDragging.value && Math.abs(dx) > 5) {
    isDragging.value = true;
    suppressNextClick = true;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture is unavailable
    }
  }
  if (!isDragging.value) return;
  el.scrollLeft = dragStartScroll - dx;
  const now = performance.now();
  const dt = Math.max(8, now - lastTs);
  velocity = (lastX - e.clientX) / dt; // px per ms
  lastX = e.clientX;
  lastTs = now;
  syncEdgeFade();
}

function onPointerUp(e: PointerEvent): void {
  if (dragPointerId !== e.pointerId) return;
  const el = trackEl.value;
  dragPointerId = null;
  const wasDragging = isDragging.value;
  isDragging.value = false;
  if (el && wasDragging) {
    try {
      el.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!reduced && Math.abs(velocity) > 0.12) {
      let v = velocity * 16; // px per frame
      const step = () => {
        if (!trackEl.value || Math.abs(v) < 0.35) {
          inertiaRaf = null;
          syncEdgeFade();
          return;
        }
        trackEl.value.scrollLeft += v;
        v *= 0.91;
        syncEdgeFade();
        inertiaRaf = requestAnimationFrame(step);
      };
      inertiaRaf = requestAnimationFrame(step);
    }
    setTimeout(() => {
      suppressNextClick = false;
    }, 0);
  }
}

function onChipClick(personId: string): void {
  if (suppressNextClick) return;
  emit('toggle', personId);
}

function onClearClick(): void {
  if (suppressNextClick) return;
  emit('clear');
}

let ro: ResizeObserver | null = null;
onMounted(() => {
  void nextTick(syncEdgeFade);
  if (typeof ResizeObserver !== 'undefined' && trackEl.value) {
    ro = new ResizeObserver(syncEdgeFade);
    ro.observe(trackEl.value);
  }
});

watch(
  () => [props.people.length, props.selectedIds.length],
  () => {
    void nextTick(syncEdgeFade);
  },
);

onBeforeUnmount(() => {
  stopInertia();
  ro?.disconnect();
});
</script>

<style scoped>
.pfs {
  position: relative;
  width: 100%;
  min-width: 0;
  background: transparent;
}

.pfs-track {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  touch-action: pan-x;
  -webkit-overflow-scrolling: touch;
  padding: 10px 14px 8px 16px;
  cursor: grab;
  user-select: none;
}
.pfs.is-flush .pfs-track {
  padding: 10px 4px 10px 4px;
}
.pfs-track::-webkit-scrollbar {
  display: none;
}
.pfs.is-dragging .pfs-track {
  cursor: grabbing;
}

.pfs.fade-right .pfs-track {
  mask-image: linear-gradient(to right, #000 calc(100% - 34px), transparent);
  -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 34px), transparent);
}
.pfs.fade-left .pfs-track {
  mask-image: linear-gradient(to right, transparent, #000 34px);
  -webkit-mask-image: linear-gradient(to right, transparent, #000 34px);
}
.pfs.fade-left.fade-right .pfs-track {
  mask-image: linear-gradient(to right, transparent, #000 28px, #000 calc(100% - 28px), transparent);
  -webkit-mask-image: linear-gradient(to right, transparent, #000 28px, #000 calc(100% - 28px), transparent);
}

.pfs-chip,
.pfs-clear {
  flex: none;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  width: 74px;
  padding: 2px 0;
  border: 0;
  border-radius: 14px;
  background: transparent;
  color: var(--ui-text);
  font: inherit;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition:
    transform 130ms cubic-bezier(0.23, 1, 0.32, 1),
    opacity 150ms ease;
}

.pfs-chip:active,
.pfs-clear:active {
  transform: scale(0.95);
}

.pfs-chip:focus-visible,
.pfs-clear:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 2px;
}

.pfs-ava-wrap {
  position: relative;
  width: 64px;
  height: 64px;
  flex: none;
  display: grid;
  place-items: center;
}

.pfs-ava {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  overflow: hidden;
  display: grid;
  place-items: center;
  background: var(--ui-surface-subtle);
  box-shadow:
    inset 0 0 0 1px var(--ui-glass-border, rgba(255, 255, 255, 0.16)),
    0 4px 14px rgba(0, 0, 0, 0.22);
  transition:
    transform 180ms cubic-bezier(0.23, 1, 0.32, 1),
    box-shadow 180ms cubic-bezier(0.23, 1, 0.32, 1),
    background-color 160ms ease;
}

:root[data-theme='light'] .pfs-ava {
  box-shadow:
    inset 0 0 0 1px rgba(18, 28, 22, 0.12),
    0 4px 12px rgba(18, 28, 22, 0.12);
}

@media (hover: hover) and (pointer: fine) {
  .pfs-chip:hover .pfs-ava {
    transform: translateY(-1px) scale(1.03);
    box-shadow:
      inset 0 0 0 1px color-mix(in srgb, var(--ui-glass-accent-border, var(--ui-focus)) 65%, var(--ui-glass-border)),
      0 6px 16px rgba(0, 0, 0, 0.26);
  }
  .pfs-clear:hover .pfs-clear-disc {
    transform: translateY(-1px) scale(1.03);
    background: var(--ui-glass-btn-hover, var(--ui-surface-subtle));
    color: var(--ui-text);
  }
}

.pfs-chip.is-selected .pfs-ava {
  box-shadow:
    0 0 0 2px var(--ui-page, var(--ui-surface-solid, #171a19)),
    0 0 0 4px var(--ui-brand, #44cf6e);
}

.pfs-ava img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 28%;
  display: block;
}

.pfs-ava-fallback {
  font-size: 22px;
  font-weight: 700;
  color: var(--ui-text-secondary);
}

.pfs-check-dot {
  position: absolute;
  right: -1px;
  bottom: -1px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--ui-brand, #44cf6e);
  color: #071307;
  box-shadow: 0 0 0 2px var(--ui-page, var(--ui-surface-solid, #171a19));
  z-index: 2;
}

.pfs-name {
  margin-top: 2px;
  max-width: 72px;
  font-size: 12px;
  font-weight: 550;
  line-height: 1.2;
  color: var(--ui-text);
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pfs-chip.is-selected .pfs-name {
  color: var(--ui-glass-accent-text, var(--ui-brand));
  font-weight: 650;
}

.pfs-name.is-unnamed {
  font-style: italic;
  color: var(--ui-text-muted);
}

.pfs-count {
  font-size: 11px;
  line-height: 1.15;
  color: var(--ui-text-muted);
  font-variant-numeric: tabular-nums;
}

.pfs-clear-disc {
  background: var(--ui-glass-btn-bg, var(--ui-surface-subtle));
  color: var(--ui-text-secondary);
  box-shadow: inset 0 0 0 1px var(--ui-glass-border, var(--ui-border));
}
.pfs-clear-label {
  color: var(--ui-text-secondary);
}

/* Mobile (<= 768px / pointer: coarse): 58x58 portrait medallions, touch box >= 66x82 */
@media (max-width: 768px), (pointer: coarse) {
  .pfs-track {
    padding: 8px 10px 6px 10px;
    gap: 10px;
    cursor: default;
  }
  .pfs.is-flush .pfs-track {
    padding: 8px 2px 6px 2px;
  }
  .pfs-chip,
  .pfs-clear {
    width: 68px;
    min-width: 68px;
    min-height: 86px;
  }
  .pfs-ava-wrap,
  .pfs-ava {
    width: 58px;
    height: 58px;
  }
  .pfs-name {
    max-width: 68px;
  }
}

/* Choreography & FLIP transitions (--ease-out: cubic-bezier(0.23, 1, 0.32, 1)) */
.pfs-bar-enter-active,
.pfs-bar-leave-active {
  transition: opacity 200ms cubic-bezier(0.23, 1, 0.32, 1), transform 200ms cubic-bezier(0.23, 1, 0.32, 1);
}
.pfs-bar-enter-from,
.pfs-bar-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

.pfs-item-move {
  transition: transform 220ms cubic-bezier(0.23, 1, 0.32, 1);
}
.pfs-item-enter-active,
.pfs-item-leave-active {
  transition: opacity 180ms cubic-bezier(0.23, 1, 0.32, 1), transform 180ms cubic-bezier(0.23, 1, 0.32, 1);
}
.pfs-item-enter-from,
.pfs-item-leave-to {
  opacity: 0;
  transform: scale(0.92);
}

.pfs-clear-enter-active,
.pfs-clear-leave-active {
  transition: opacity 180ms cubic-bezier(0.23, 1, 0.32, 1), transform 180ms cubic-bezier(0.23, 1, 0.32, 1);
}
.pfs-clear-enter-from,
.pfs-clear-leave-to {
  opacity: 0;
  transform: scale(0.9);
}

@media (prefers-reduced-motion: reduce) {
  .pfs-chip,
  .pfs-clear,
  .pfs-ava,
  .pfs-bar-enter-active,
  .pfs-bar-leave-active,
  .pfs-item-move,
  .pfs-item-enter-active,
  .pfs-item-leave-active,
  .pfs-clear-enter-active,
  .pfs-clear-leave-active {
    transition: opacity 140ms ease;
    transform: none !important;
  }
}
</style>
