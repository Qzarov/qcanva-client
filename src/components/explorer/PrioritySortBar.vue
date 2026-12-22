<script setup lang="ts">
import { ArrowUpDown } from '@lucide/vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue';
import { LAYOUT, useMediaQuery } from '../../composables/layoutMedia';
import { registerBackHandler } from '../../composables/useBackHandler';
import { useI18n } from '../../composables/useI18n';
import { useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { useSheetDragPhysics } from '../../composables/useSheetDragPhysics';
import { markUiTransition } from '../../composables/useUiTransitionLock';
import { useTouchDevice } from '../../composables/useTouchDevice';
import { isPointerAllowedForElement } from '../../ui/topLayerGuard';

export interface PrioritySortKey {
  key: string;
  label: string;
  icon?: Component;
  ascHint?: string;
  descHint?: string;
  disabled?: boolean;
  disabledTitle?: string;
}

export interface PriorityBadge {
  key: string;
  label: string;
  icon?: Component;
  disabled?: boolean;
  disabledTitle?: string;
}

const props = withDefaults(defineProps<{
  keys: PrioritySortKey[];
  /** Active keys in priority order; `[]` = default order. */
  sort: string[];
  /** When given, active rows show a per-row direction pill. */
  dirs?: Record<string, 'asc' | 'desc'>;
  badges?: PriorityBadge[];
  activeBadges?: string[];
  /** Badges already shown by the grouping — they get an «в группе» hint. */
  suppressedBadges?: string[];
  pillPrefix?: string;
  defaultLabel: string;
  /** Overrides the pill value (and hides the `+N` badge). */
  pillValue?: string;
  badgesHeading?: string;
  /** Prefix of badge chip `data-testid`s. */
  badgeTestidPrefix?: string;
  menuLabel?: string;
  groupLabel?: string;
  hint?: string;
  hidden?: boolean;
  forceVisible?: boolean;
  /** Compact 44x44 icon-only trigger (used inside mobile topbars). */
  iconOnly?: boolean;
}>(), {
  dirs: undefined,
  badges: () => [],
  activeBadges: () => [],
  suppressedBadges: () => [],
  pillPrefix: undefined,
  pillValue: undefined,
  badgesHeading: undefined,
  badgeTestidPrefix: 'badge-',
  menuLabel: undefined,
  groupLabel: undefined,
  hint: undefined,
  hidden: false,
  forceVisible: false,
  iconOnly: false,
});

const emit = defineEmits<{
  (e: 'update:sort', keys: string[]): void;
  (e: 'toggle-dir', key: string): void;
  (e: 'toggle-badge', key: string): void;
  (e: 'reset'): void;
  (e: 'menu-open', open: boolean): void;
}>();

defineSlots<{
  'head-extra'?: () => unknown;
  'row-extra'?: (p: { key: string; on: boolean }) => unknown;
}>();

const { t, locale } = useI18n();
const prefs = useExplorerLayoutPrefs();
const isMobileViewport = useMediaQuery(LAYOUT.dashboardDrawer);
const { isCoarse } = useTouchDevice();
const isSheetMode = computed(() => isMobileViewport.value || isCoarse.value);

const isRu = computed(() => locale.value === 'ru');
const hintText = computed(() => {
  if (props.hint) return props.hint;
  if (isSheetMode.value) {
    return isRu.value ? 'Удерживайте и перетащите строки' : 'Drag rows to reorder';
  }
  return isRu.value ? 'Приоритет — перетащите строки ЛКМ' : 'Drag rows to reorder priority';
});
const inGroupText = computed(() => (isRu.value ? 'в группе' : 'in group'));

type Row = {
  def: PrioritySortKey;
  key: string;
  on: boolean;
  order: number | null;
  sepBefore: boolean;
  disabled: boolean;
};

const keyDefs = computed(() => new Map(props.keys.map((k) => [k.key, k])));
const activeKeys = computed(() => props.sort.filter((k) => keyDefs.value.has(k)));

const rows = computed<Row[]>(() => {
  const active = activeKeys.value;
  const off = props.keys.filter((k) => !active.includes(k.key));
  return [
    ...active.map((key, idx) => ({
      def: keyDefs.value.get(key)!,
      key,
      on: true,
      order: idx + 1,
      sepBefore: false,
      disabled: false,
    })),
    ...off.map((def, i) => ({
      def,
      key: def.key,
      on: false,
      order: null,
      sepBefore: i === 0 && active.length > 0,
      disabled: !!def.disabled,
    })),
  ];
});

const orderSig = computed(() => rows.value.map((r) => `${r.key}${r.on ? '+' : '-'}`).join(','));

const pillText = computed(() => {
  if (props.pillValue !== undefined) return props.pillValue;
  const first = activeKeys.value[0];
  return first ? keyDefs.value.get(first)!.label : props.defaultLabel;
});
const pillExtra = computed(() =>
  props.pillValue === undefined && activeKeys.value.length > 1 ? activeKeys.value.length - 1 : 0,
);

const hasActive = computed(() => activeKeys.value.length > 0 || props.activeBadges.length > 0);

// ---- popover state ----
const MENU_ID = `prio-sort-menu-${Math.random().toString(36).slice(2, 8)}`;
const open = ref(false);
const root = ref<HTMLElement | null>(null);
const pill = ref<HTMLButtonElement | null>(null);
const popRef = ref<HTMLElement | null>(null);
const listEl = ref<HTMLElement | null>(null);
const popTop = ref(0);

const sortSheetDrag = useSheetDragPhysics({
  sheetEl: popRef,
  scrollEl: popRef,
  handleSelector: '[data-sheet-handle], .pvb-sheet-handle, .pvb-st-head',
  enabled: () => open.value && isSheetMode.value,
  onClose: () => closeMenu(false),
});

let unregisterBack: (() => void) | null = null;
watch(open, (val, _, onCleanup) => {
  unregisterBack?.();
  unregisterBack = null;
  if (!val) return;
  const unregister = registerBackHandler(() => {
    closeMenu(false);
    return true;
  });
  unregisterBack = unregister;
  onCleanup(() => {
    unregister();
    if (unregisterBack === unregister) unregisterBack = null;
  });
});

const isHeadroomHidden = computed(
  () => !open.value && !props.forceVisible && (props.hidden || prefs.headroomHidden.value),
);

function keepHeaderVisible(): void {
  if (prefs.headroomHidden.value) prefs.setHeadroomHidden(false);
}

watch(open, (val) => {
  if (isSheetMode.value) markUiTransition(280);
  keepHeaderVisible();
  emit('menu-open', val);
  if (!val) hlOn.value = false;
});

function updatePopTop(): void {
  if (pill.value) popTop.value = Math.round(pill.value.getBoundingClientRect().bottom) + 6;
}

function toggleMenu(): void {
  keepHeaderVisible();
  if (!open.value) updatePopTop();
  open.value = !open.value;
}

watch(pillText, () => {
  if (open.value) void nextTick(updatePopTop);
});

function closeMenu(returnFocus = false): void {
  if (!open.value) return;
  keepHeaderVisible();
  stopDrag?.();
  sortSheetDrag.reset();
  open.value = false;
  if (returnFocus) void nextTick(() => pill.value?.focus());
}

function onDocClick(e: MouseEvent): void {
  const path = e.composedPath();
  if (root.value && path.includes(root.value)) return;
  if (popRef.value && path.includes(popRef.value)) return;
  closeMenu();
}

function onMenuKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape' && open.value) {
    e.stopPropagation();
    closeMenu(true);
  }
}

function onFocusOut(e: FocusEvent): void {
  if (isSheetMode.value) return;
  const next = e.relatedTarget as Node | null;
  if (next && root.value && !root.value.contains(next) && !popRef.value?.contains(next)) closeMenu();
}

// ---- toggling ----
let suppressNextClick = false;

function onToggleKey(row: Row): void {
  if (suppressNextClick) {
    suppressNextClick = false;
    return;
  }
  if (row.disabled) return;
  const next = row.on ? activeKeys.value.filter((k) => k !== row.key) : [...activeKeys.value, row.key];
  emit('update:sort', next);
  // The toggled row moves; keep focus on it so Esc keeps working.
  void nextTick(() => {
    (popRef.value ?? root.value)?.querySelector<HTMLElement>(`[data-key="${row.key}"]`)?.focus();
  });
}

function onToggleBadge(b: PriorityBadge): void {
  if (b.disabled) return;
  emit('toggle-badge', b.key);
}

function dirOf(key: string): 'asc' | 'desc' {
  return props.dirs?.[key] === 'asc' ? 'asc' : 'desc';
}
function dirHint(def: PrioritySortKey): string {
  return (dirOf(def.key) === 'asc' ? def.ascHint : def.descHint) ?? '';
}

// ---- gliding hover highlight (fine pointers only) ----
const hlOn = ref(false);
const hlTop = ref(0);
const hlH = ref(0);

function onRowEnter(e: PointerEvent, row: Row): void {
  if (draggingKey.value !== null || row.disabled) return;
  const el = e.currentTarget as HTMLElement | null;
  if (!el || !isPointerAllowedForElement(el, e)) return;
  hlTop.value = el.offsetTop;
  hlH.value = el.offsetHeight;
  hlOn.value = true;
}
function onListLeave(): void {
  hlOn.value = false;
}

// ---- FLIP when the row order changes ----
const flipTops = new Map<string, number>();

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

function rowEls(): HTMLElement[] {
  return Array.from(listEl.value?.querySelectorAll<HTMLElement>('[data-sort-row]') ?? []);
}

watch(orderSig, () => {
  flipTops.clear();
  for (const el of rowEls()) flipTops.set(el.dataset.sortRow ?? '', el.getBoundingClientRect().top);
}, { flush: 'pre' });

watch(orderSig, () => {
  if (!flipTops.size || prefersReducedMotion()) return;
  const dragging = draggingKey.value !== null;
  for (const el of rowEls()) {
    const key = el.dataset.sortRow ?? '';
    if (key === draggingKey.value) continue;
    const before = flipTops.get(key);
    if (before === undefined || typeof el.animate !== 'function') continue;
    const delta = before - el.getBoundingClientRect().top;
    if (Math.abs(delta) < 0.5) continue;
    el.animate(
      [{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0)' }],
      { duration: dragging ? 200 : 240, easing: dragging ? 'cubic-bezier(0.2,0,0,1)' : 'cubic-bezier(0.16,1,0.3,1)' },
    );
  }
  flipTops.clear();
}, { flush: 'post' });

// ---- 1:1 drag-to-reorder of active rows ----
const ROW_FALLBACK_H = 34;
const RUBBER = 0.22;
const DRAG_THRESHOLD = 5;
const draggingKey = ref<string | null>(null);
const dragOffset = ref(0);
let stopDrag: (() => void) | null = null;

function rowStyle(row: Row): Record<string, string> | undefined {
  if (draggingKey.value !== row.key) return undefined;
  return { transform: `translateY(${dragOffset.value}px) scale(1.02)` };
}

function onRowPointerDown(e: PointerEvent, row: Row): void {
  if (e.button !== 0 || !row.on || row.disabled) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest('.pvb-row-extra, .pvb-row-dir')) return;
  const pool = [...activeKeys.value];
  if (pool.length < 2) return;
  const startIndex = pool.indexOf(row.key);
  if (startIndex < 0) return;

  const rowEl = e.currentTarget as HTMLElement | null;
  const rects = pool.map((k) =>
    listEl.value?.querySelector<HTMLElement>(`[data-sort-row="${k}"]`)?.getBoundingClientRect() ?? null,
  );
  const real = rects.every((r) => r !== null && r.height > 0);
  const rowH = real && rects.length > 1 ? Math.abs(rects[1]!.top - rects[0]!.top) || ROW_FALLBACK_H : ROW_FALLBACK_H;
  const minDy = -startIndex * rowH;
  const maxDy = (pool.length - 1 - startIndex) * rowH;

  stopDrag?.();
  const startY = e.clientY;
  const pointerId = e.pointerId;
  let didDrag = false;
  let currentIndex = startIndex;

  const targetIndex = (clientY: number): number => {
    if (real) {
      for (let i = 0; i < rects.length; i++) {
        if (clientY < rects[i]!.top + rects[i]!.height / 2) return i;
      }
      return pool.length - 1;
    }
    const d = Math.round((clientY - startY) / rowH);
    return Math.max(0, Math.min(pool.length - 1, startIndex + d));
  };

  const onMove = (ev: PointerEvent) => {
    if (!didDrag && Math.abs(ev.clientY - startY) < DRAG_THRESHOLD) return;
    if (!didDrag) {
      didDrag = true;
      draggingKey.value = row.key;
      hlOn.value = false;
      window.getSelection?.()?.removeAllRanges();
      try {
        if (pointerId !== undefined) rowEl?.setPointerCapture?.(pointerId);
      } catch {
        /* synthetic pointer ids have nothing to capture */
      }
    }
    ev.preventDefault();
    let dy = ev.clientY - startY;
    if (dy < minDy) dy = minDy + (dy - minDy) * RUBBER;
    else if (dy > maxDy) dy = maxDy + (dy - maxDy) * RUBBER;
    const idx = targetIndex(ev.clientY);
    if (idx !== currentIndex) {
      const next = pool.filter((k) => k !== row.key);
      next.splice(idx, 0, row.key);
      currentIndex = idx;
      emit('update:sort', next);
    }
    // The row already moved to its new slot; keep it under the pointer.
    dragOffset.value = dy - (currentIndex - startIndex) * rowH;
  };

  const cleanup = () => {
    draggingKey.value = null;
    try {
      if (pointerId !== undefined) rowEl?.releasePointerCapture?.(pointerId);
    } catch {
      /* already released */
    }
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    if (stopDrag === cleanup) stopDrag = null;
  };

  const onUp = () => {
    cleanup();
    if (didDrag) {
      suppressNextClick = true;
      setTimeout(() => {
        suppressNextClick = false;
      }, 0);
    }
  };

  stopDrag = cleanup;
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

onMounted(() => document.addEventListener('click', onDocClick));
onBeforeUnmount(() => {
  stopDrag?.();
  sortSheetDrag.reset();
  unregisterBack?.();
  unregisterBack = null;
  document.removeEventListener('click', onDocClick);
});
</script>

<template>
  <div
    class="pvb"
    :class="{ 'is-hidden': isHeadroomHidden, 'is-active': open || hasActive }"
    role="group"
    :aria-label="groupLabel"
    @pointerdown="keepHeaderVisible"
    @click="keepHeaderVisible"
  >
    <div ref="root" class="pvb-popwrap" @keydown="onMenuKeydown" @focusout="onFocusOut">
      <button
        ref="pill"
        type="button"
        class="pvb-pill"
        :class="{ active: open || hasActive, 'is-icon-only': iconOnly }"
        data-testid="sort-pill"
        :aria-label="iconOnly ? `${pillPrefix ? `${pillPrefix}: ` : ''}${pillText}` : undefined"
        :title="iconOnly ? `${pillPrefix ? `${pillPrefix}: ` : ''}${pillText}` : undefined"
        aria-haspopup="dialog"
        :aria-expanded="open"
        :aria-controls="MENU_ID"
        @click.stop="toggleMenu"
      >
        <template v-if="iconOnly">
          <ArrowUpDown :size="18" aria-hidden="true" />
          <span v-if="hasActive" class="pvb-icon-dot" aria-hidden="true" />
        </template>
        <template v-else>
          <template v-if="pillPrefix"><span class="pvb-pill-prefix">{{ pillPrefix }}:</span>&nbsp;</template><b>{{ pillText }}</b><span v-if="pillExtra" class="pvb-pill-extra">+{{ pillExtra }}</span>&nbsp;<span class="pvb-caret" aria-hidden="true">▾</span>
        </template>
      </button>
      <Teleport to="body" :disabled="!isSheetMode">
        <Transition name="pvb-scrim">
          <div
            v-if="open && isSheetMode"
            class="pvb-sheet-backdrop"
            data-testid="sort-sheet-backdrop"
            :style="sortSheetDrag.backdropStyle.value"
            @click.stop="closeMenu(true)"
          />
        </Transition>
        <Transition :name="isSheetMode ? 'pvb-sheet' : 'pvb-pop'">
          <div
            v-if="open"
            :id="MENU_ID"
            ref="popRef"
            class="pvb-pop"
            :class="{ 'is-sheet': isSheetMode, 'is-dragging': sortSheetDrag.isDragging.value }"
            :style="isSheetMode ? sortSheetDrag.sheetStyle.value : { '--pvb-pop-top': `${popTop}px` }"
            role="dialog"
            :aria-label="menuLabel ?? t('photosSortMenuLabel')"
            data-testid="sort-menu"
            @keydown="onMenuKeydown"
            @click.stop
          >
            <div v-if="isSheetMode" class="pvb-sheet-handle" data-sheet-handle aria-hidden="true" />
            <div class="pvb-st" :class="{ 'is-reordering': draggingKey !== null }">
              <div class="pvb-st-head" :data-sheet-handle="isSheetMode ? '' : undefined">
              <span class="pvb-st-h">{{ t('photosSortBy') }}</span>
              <slot name="head-extra" />
            </div>
            <div ref="listEl" class="pvb-rows" @pointerleave="onListLeave">
              <div
                class="pvb-hover-pill"
                :class="{ 'is-on': hlOn }"
                :style="{ transform: `translateY(${hlTop}px)`, height: `${hlH}px` }"
                aria-hidden="true"
              ></div>
              <template v-for="row in rows" :key="row.key">
                <div v-if="row.sepBefore" class="pvb-sep" data-testid="sort-sep"></div>
                <div
                  class="pvb-row"
                  :class="{
                    'is-on': row.on,
                    'is-disabled': row.disabled,
                    'is-dragging': draggingKey === row.key,
                  }"
                  :style="rowStyle(row)"
                  :data-testid="`sort-row-${row.key}`"
                  :data-sort-row="row.key"
                  :data-no-sheet-drag="isSheetMode && row.on && activeKeys.length >= 2 ? '' : undefined"
                  :aria-disabled="row.disabled ? 'true' : undefined"
                  :title="row.disabled ? row.def.disabledTitle : undefined"
                  @pointerdown="onRowPointerDown($event, row)"
                  @pointerenter="onRowEnter($event, row)"
                >
                  <span class="pvb-grip" aria-hidden="true">
                    <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor">
                      <circle cx="2.5" cy="2.5" r="1.4" /><circle cx="7.5" cy="2.5" r="1.4" />
                      <circle cx="2.5" cy="7" r="1.4" /><circle cx="7.5" cy="7" r="1.4" />
                      <circle cx="2.5" cy="11.5" r="1.4" /><circle cx="7.5" cy="11.5" r="1.4" />
                    </svg>
                  </span>
                  <button
                    type="button"
                    class="pvb-key"
                    :class="{ on: row.on }"
                    :data-testid="`sort-key-${row.key}`"
                    :data-key="row.key"
                    :disabled="row.disabled"
                    :aria-disabled="row.disabled ? 'true' : undefined"
                    :aria-pressed="row.on"
                    @click="onToggleKey(row)"
                  >
                    <span class="pvb-check" aria-hidden="true">
                      <span v-if="row.on" class="pvb-ord-badge">{{ row.order }}</span>
                    </span>
                    <component :is="row.def.icon" v-if="row.def.icon" class="pvb-key-icon" :size="14" aria-hidden="true" />
                    <span>{{ row.def.label }}</span>
                  </button>
                  <span class="pvb-row-extra">
                    <slot name="row-extra" :key="row.key" :on="row.on" />
                  </span>
                  <button
                    v-if="dirs && row.on"
                    type="button"
                    class="pvb-row-dir"
                    :class="{ 'is-asc': dirOf(row.key) === 'asc' }"
                    :data-testid="`sort-dir-${row.key}`"
                    :aria-label="dirHint(row.def)"
                    :title="dirHint(row.def)"
                    @click.stop="emit('toggle-dir', row.key)"
                  >
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M6 2v8M2.8 7 6 10.2 9.2 7" />
                    </svg>
                    <span>{{ dirHint(row.def) }}</span>
                  </button>
                </div>
              </template>
            </div>
          </div>

          <div class="pvb-foot">
            <span>{{ hintText }}</span>
            <button type="button" class="pvb-link" data-testid="sort-reset" @click="emit('reset')">{{ t('photosResetView') }}</button>
          </div>

          <div v-if="badges.length" class="pvb-cap-sec">
            <div v-if="badgesHeading" class="pvb-cap-label">{{ badgesHeading }}</div>
            <div class="pvb-seg" role="group" :aria-label="badgesHeading">
              <button
                v-for="b in badges"
                :key="b.key"
                type="button"
                :class="{ 'is-suppressed': suppressedBadges.includes(b.key) }"
                :data-testid="`${badgeTestidPrefix}${b.key}`"
                :disabled="b.disabled"
                :aria-disabled="b.disabled ? 'true' : undefined"
                :aria-pressed="!b.disabled && activeBadges.includes(b.key)"
                :title="b.disabled ? b.disabledTitle : undefined"
                @click="onToggleBadge(b)"
              >
                <component :is="b.icon" v-if="b.icon" class="pvb-badge-icon" :size="14" aria-hidden="true" />
                <span>{{ b.label }}</span>
                <span v-if="suppressedBadges.includes(b.key)" class="pvb-cap-hint">{{ inGroupText }}</span>
              </button>
            </div>
          </div>
          </div>
        </Transition>
      </Teleport>
    </div>
  </div>
</template>

<style scoped>
.pvb {
  display: inline-flex;
  align-items: center;
  font-size: 12px;
  transition: transform 0.22s ease, opacity 0.2s ease;
}
.pvb.is-hidden {
  opacity: 0;
  transform: translateY(calc(-1 * (var(--dp-top-h, 50px) + 18px)));
  pointer-events: none;
}
:where(.pvb button),
:where(.pvb-pop button) {
  font: inherit;
  cursor: pointer;
  border: 0;
  background: none;
  color: inherit;
}
.pvb button:focus-visible,
.pvb-pop button:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 1px;
}
.pvb-popwrap {
  position: relative;
}
.pvb-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 11px;
  border-radius: 999px;
  white-space: nowrap;
  background: var(--ui-glass-tint), var(--ui-glass-bg);
  border: 1px solid var(--ui-glass-border);
  box-shadow: var(--ui-glass-surface-shadow);
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.2);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.2);
  color: var(--ui-text-secondary);
  transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1), border-color 0.14s ease, color 0.14s ease, background 0.14s ease;
}
.pvb-pill:active {
  transform: scale(0.97);
}
.pvb-pill:hover,
.pvb-pill.active {
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
}
.pvb-pill b {
  color: var(--ui-text);
  font-weight: 600;
}
.pvb-pill.active b {
  color: var(--ui-glass-accent-text);
}
.pvb-pill.is-icon-only {
  position: relative;
  width: 44px;
  height: 44px;
  min-width: 44px;
  min-height: 44px;
  padding: 0;
  justify-content: center;
  border-radius: 999px;
  color: var(--ui-text);
}
.pvb-icon-dot {
  position: absolute;
  top: 7px;
  right: 7px;
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: var(--ui-brand);
  pointer-events: none;
}
.pvb-pill-extra {
  display: inline-grid;
  place-items: center;
  min-width: 18px;
  height: 16px;
  margin-left: 5px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--ui-brand);
  color: var(--ui-brand-on);
  font-size: 10.5px;
  font-weight: 800;
  line-height: 1;
}
.pvb-caret {
  display: inline-block;
  opacity: 0.78;
  transition: transform 200ms cubic-bezier(0.23, 1, 0.32, 1);
}
.pvb-pill[aria-expanded='true'] .pvb-caret {
  transform: rotate(180deg);
}
.pvb-pop {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  left: auto;
  z-index: var(--z-popover, 600);
  box-sizing: border-box;
  max-width: calc(100vw - 16px);
  max-height: calc(100vh - 16px);
  overflow: auto;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--ui-glass-tint), var(--ui-surface-solid);
  border: 1px solid var(--ui-glass-border);
  box-shadow: var(--ui-glass-surface-shadow);
  backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  -webkit-backdrop-filter: blur(var(--ui-glass-blur, 18px)) saturate(1.25);
  color: var(--ui-text);
  transform-origin: top right;
}
.pvb-pop-enter-active {
  transition: opacity 210ms cubic-bezier(0.16, 1, 0.3, 1), transform 210ms cubic-bezier(0.16, 1, 0.3, 1);
}
.pvb-pop-leave-active {
  transition: opacity 130ms cubic-bezier(0.4, 0, 1, 1), transform 130ms cubic-bezier(0.4, 0, 1, 1);
  pointer-events: none;
}
.pvb-pop-enter-from,
.pvb-pop-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.95);
}
.pvb-sheet-backdrop {
  position: fixed;
  inset: 0;
  z-index: calc(var(--z-modal, 1000) - 1);
  background: var(--ui-overlay);
}
.pvb-scrim-enter-active,
.pvb-scrim-leave-active {
  transition: opacity 0.18s ease;
}
.pvb-scrim-enter-from,
.pvb-scrim-leave-to {
  opacity: 0;
}
.pvb-pop.is-sheet {
  position: fixed;
  left: 0;
  right: 0;
  top: auto;
  bottom: 0;
  z-index: var(--z-modal, 1000);
  width: 100%;
  max-width: 100%;
  max-height: 82dvh;
  padding: 6px 16px max(16px, env(safe-area-inset-bottom, 0px));
  border-radius: 24px 24px 0 0;
  border-bottom: 0;
  transform-origin: bottom center;
  font-size: 14px;
  transform: translate3d(0, 0px, 0);
  will-change: transform;
  backface-visibility: hidden;
}
.pvb-pop.is-sheet.is-dragging {
  transition: none !important;
}
.pvb-sheet-handle {
  width: 36px;
  height: 4px;
  border-radius: 999px;
  background: var(--ui-border-strong, var(--ui-glass-border));
  margin: 4px auto 10px;
  flex: none;
}
.pvb-pop.is-sheet .pvb-st {
  min-width: 0;
  width: 100%;
  gap: 4px;
}
.pvb-pop.is-sheet .pvb-st-h {
  font-size: 13px;
  font-weight: 600;
}
.pvb-pop.is-sheet .pvb-row {
  min-height: 44px;
}
.pvb-pop.is-sheet .pvb-key {
  padding: 9px 6px 9px 2px;
  font-size: 15px;
}
.pvb-pop.is-sheet .pvb-seg button {
  min-height: 44px;
  padding: 6px 14px;
  border-radius: 999px;
  font-size: 13.5px;
}
.pvb-pop.is-sheet .pvb-row-dir {
  min-height: 34px;
  padding: 0 12px;
  border-radius: 999px;
}
.pvb-sheet-enter-active {
  transition: opacity 0.2s ease, transform 0.22s cubic-bezier(0.32, 0.72, 0, 1);
}
.pvb-sheet-leave-active {
  transition: opacity 0.15s ease-in, transform 0.18s ease-in;
  pointer-events: none;
}
.pvb-sheet-enter-from,
.pvb-sheet-leave-to {
  opacity: 0.4;
  transform: translate3d(0, 48px, 0);
}
:root[data-theme='light'] .pvb-pill,
:root[data-theme='light'] .pvb-pop {
  background: rgba(255, 255, 255, 0.92);
  border-color: var(--ui-glass-border);
  color: var(--ui-text);
}
.pvb-st {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 288px;
}
.pvb-st.is-reordering,
.pvb-st.is-reordering * {
  user-select: none;
  -webkit-user-select: none;
}
.pvb-st-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 2px 4px 6px 8px;
}
.pvb-st-h {
  color: var(--ui-text-muted);
  font-size: 11.5px;
}
.pvb-rows {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.pvb-hover-pill {
  display: none;
}
@media (hover: hover) and (pointer: fine) {
  .pvb-hover-pill {
    display: block;
    position: absolute;
    left: 0;
    right: 0;
    top: 0;
    border-radius: 9px;
    background: var(--ui-glass-btn-hover);
    opacity: 0;
    pointer-events: none;
    z-index: 0;
    transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1), height 160ms cubic-bezier(0.23, 1, 0.32, 1), opacity 140ms ease;
  }
  .pvb-hover-pill.is-on {
    opacity: 1;
  }
}
.pvb-row {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  border-radius: 9px;
  padding-right: 4px;
  user-select: none;
  -webkit-user-select: none;
  transition: transform 200ms cubic-bezier(0.2, 0, 0, 1), background-color 140ms ease, box-shadow 160ms ease;
}
.pvb-row.is-on {
  cursor: grab;
  touch-action: none;
}
.pvb-row.is-dragging {
  z-index: 10;
  cursor: grabbing;
  background: var(--ui-surface-elevated, var(--ui-surface-solid));
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.34), inset 0 0 0 1px var(--ui-glass-accent-border);
  transition: box-shadow 160ms ease;
}
.pvb-row.is-disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.pvb-grip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  padding-left: 4px;
  color: var(--ui-text-muted);
  opacity: 0.3;
  flex: none;
  transition: opacity 140ms ease, color 140ms ease;
}
.pvb-row.is-on .pvb-grip {
  opacity: 0.72;
}
.pvb-row.is-dragging .pvb-grip {
  opacity: 1;
  color: var(--ui-brand);
}
.pvb-key {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 6px 6px 2px;
  border-radius: 8px;
  text-align: left;
  color: var(--ui-text-muted);
}
.pvb-row:not(.is-disabled) .pvb-key {
  cursor: inherit;
}
.pvb-key:disabled {
  cursor: not-allowed;
}
.pvb-key-icon {
  flex: none;
  color: var(--ui-text-muted);
}
.pvb-key.on .pvb-key-icon {
  color: var(--ui-glass-accent-text);
}
.pvb-check {
  display: inline-grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 6px;
  border: 1.5px solid var(--ui-text-muted);
  flex: none;
  transition: background-color 160ms ease, border-color 160ms ease;
}
.pvb-key.on {
  color: var(--ui-text);
  font-weight: 600;
}
.pvb-key.on .pvb-check {
  background: var(--ui-brand);
  border-color: var(--ui-brand);
}
.pvb-ord-badge {
  color: var(--ui-brand-on);
  font-size: 10.5px;
  font-weight: 800;
  line-height: 1;
  animation: pvb-badge-pop 220ms cubic-bezier(0.23, 1, 0.32, 1);
}
@keyframes pvb-badge-pop {
  0% { transform: scale(0.6); }
  65% { transform: scale(1.18); }
  100% { transform: scale(1); }
}
.pvb-row-extra {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.pvb-row-extra:empty {
  display: none;
}
.pvb-row-dir {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text-secondary);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  flex: none;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, transform 120ms ease;
}
.pvb-row-dir:hover {
  background: var(--ui-glass-btn-hover);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
}
.pvb-row-dir:active {
  transform: scale(0.95);
}
.pvb-row-dir svg {
  transition: transform 220ms cubic-bezier(0.23, 1, 0.32, 1);
}
.pvb-row-dir.is-asc svg {
  transform: rotate(180deg);
}
.pvb-sep {
  height: 1px;
  background: var(--ui-border);
  margin: 4px 0;
}
.pvb-foot {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  margin-top: 8px;
  padding: 8px 8px 0;
  border-top: 1px solid var(--ui-border);
  font-size: 11.5px;
  color: var(--ui-text-muted);
}
.pvb-link {
  white-space: nowrap;
  color: var(--ui-glass-accent-text);
  text-decoration: underline;
}
.pvb-cap-sec {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 10px;
  padding: 8px 8px 2px;
  border-top: 1px solid var(--ui-border);
}
.pvb-cap-label {
  font-size: 11.5px;
  color: var(--ui-text-muted);
}
.pvb-seg {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
.pvb-seg button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 30px;
  padding: 4px 9px;
  border-radius: 9px;
  border: 1px solid var(--ui-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text-secondary);
  font-size: 11.5px;
  text-align: left;
  transition: transform 120ms cubic-bezier(0.23, 1, 0.32, 1), background-color 150ms ease, border-color 150ms ease, color 150ms ease;
}
.pvb-seg button:active:not(:disabled) {
  transform: scale(0.97);
}
.pvb-seg button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.pvb-seg button[aria-pressed='true'] {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
  font-weight: 600;
}
.pvb-seg button:hover:not([aria-pressed='true']):not(:disabled) {
  background: var(--ui-glass-btn-hover);
}
.pvb-seg button.is-suppressed {
  opacity: 0.75;
}
.pvb-badge-icon {
  flex: none;
}
.pvb-cap-hint {
  margin-left: auto;
  flex: none;
  white-space: nowrap;
  padding: 1px 5px;
  border-radius: 999px;
  border: 1px solid var(--ui-border);
  color: var(--ui-text-muted);
  font-size: 10px;
  font-weight: 600;
}

@media (prefers-reduced-motion: reduce) {
  .pvb,
  .pvb-pill,
  .pvb-caret,
  .pvb-row,
  .pvb-hover-pill,
  .pvb-check,
  .pvb-row-dir,
  .pvb-row-dir svg,
  .pvb-seg button,
  .pvb-pop-enter-active,
  .pvb-pop-leave-active,
  .pvb-sheet-enter-active,
  .pvb-sheet-leave-active,
  .pvb-scrim-enter-active,
  .pvb-scrim-leave-active {
    transition-duration: 0.01ms;
  }
  .pvb-ord-badge {
    animation: none;
  }
}

/* Phones: the menu spans the viewport, rows shrink and long labels wrap. */
@media (max-width: 480px) {
  .pvb-pill-prefix {
    display: none;
  }
  .pvb-pop:not(.is-sheet) {
    position: fixed;
    left: 8px;
    right: 8px;
    top: var(--pvb-pop-top, auto);
    max-width: none;
    max-height: calc(100vh - var(--pvb-pop-top, 0px) - 8px);
  }
  .pvb-st {
    min-width: 0;
    width: 100%;
  }
  .pvb-st-head {
    flex-wrap: wrap;
    gap: 6px;
  }
  .pvb-foot {
    flex-wrap: wrap;
    gap: 6px 16px;
  }
}
</style>
