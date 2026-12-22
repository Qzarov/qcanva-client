<template>
  <!-- Desktop: inline UiMenu popover; Mobile / Touch: teleported Liquid Glass Bottom Sheet (#14) -->
  <div v-if="isSheetMode" class="control-menu dashboard-sort-menu">
    <button
      type="button"
      class="btn-ghost dashboard-icon-button dashboard-sort-trigger"
      :aria-label="`${t('sortBy')}: ${labels[mode]}`"
      :title="`${t('sortBy')}: ${labels[mode]}`"
      aria-haspopup="dialog"
      :aria-expanded="open"
      data-sort-menu-trigger
      @click.stop="emit('toggle')"
    ><ArrowUpDown :size="18" aria-hidden="true" /></button>

    <Teleport to="body">
      <Transition name="dsm-scrim">
        <div
          v-if="open"
          class="dsm-sheet-backdrop"
          data-testid="dashboard-sort-backdrop"
          :style="sheetDrag.backdropStyle.value"
          @click.stop="emit('toggle')"
        />
      </Transition>
      <Transition name="dsm-sheet">
        <div
          v-if="open"
          ref="sheetRef"
          class="dsm-sheet dashboard-sort-popover dashboard-menu-sheet"
          :class="{ 'is-dragging': sheetDrag.isDragging.value }"
          :style="sheetDrag.sheetStyle.value"
          role="dialog"
          :aria-label="t('sortBy')"
          data-sort-menu
          @click.stop
        >
          <div class="dsm-sheet-handle" data-sheet-handle aria-hidden="true" />
          <header class="dsm-sheet-head" data-sheet-handle>
            <h3 class="dsm-sheet-title">{{ t('sortBy') }}</h3>
            <button
              type="button"
              class="dsm-sheet-close"
              :aria-label="t('close')"
              @click="emit('toggle')"
            >
              <X :size="16" aria-hidden="true" />
            </button>
          </header>
          <div class="dsm-sheet-list" role="menu">
            <button
              v-for="option in order"
              :key="option"
              type="button"
              role="menuitemradio"
              class="card-menu-item mobile-sort-option dsm-sheet-option"
              :class="{ active: mode === option }"
              :aria-checked="mode === option"
              :data-sort-option="option"
              @click="emit('select', option)"
            >
              <Check v-if="mode === option" :size="16" class="mobile-sort-check" aria-hidden="true" />
              <span v-else class="mobile-sort-check-spacer"></span>
              <span>{{ labels[option] }}</span>
            </button>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>

  <UiMenu
    v-else
    class="control-menu dashboard-sort-menu"
    :open="open"
    :sheet="false"
    panel-class="mobile-action-popover mobile-sort-popover dashboard-sort-popover"
    :panel-attrs="{ 'data-sort-menu': '' }"
    role="menu"
    @toggle="emit('toggle')"
  >
    <template #trigger>
      <button
        type="button"
        class="btn-ghost dashboard-icon-button dashboard-sort-trigger"
        :aria-label="`${t('sortBy')}: ${labels[mode]}`"
        :title="`${t('sortBy')}: ${labels[mode]}`"
        aria-haspopup="menu"
        :aria-expanded="open"
        data-sort-menu-trigger
        @click.stop="emit('toggle')"
      ><ArrowUpDown :size="17" aria-hidden="true" /></button>
    </template>
    <button
      v-for="option in order"
      :key="option"
      type="button"
      role="menuitemradio"
      class="card-menu-item mobile-sort-option"
      :class="{ active: mode === option }"
      :aria-checked="mode === option"
      :data-sort-option="option"
      @click="emit('select', option)"
    >
      <Check v-if="mode === option" :size="15" class="mobile-sort-check" aria-hidden="true" /><span v-else class="mobile-sort-check-spacer"></span>
      <span>{{ labels[option] }}</span>
    </button>
  </UiMenu>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { ArrowUpDown, Check, X } from '@lucide/vue';
import { LAYOUT, useMediaQuery } from '../../composables/layoutMedia';
import { registerBackHandler } from '../../composables/useBackHandler';
import { useI18n } from '../../composables/useI18n';
import { useSheetDragPhysics } from '../../composables/useSheetDragPhysics';
import { markUiTransition } from '../../composables/useUiTransitionLock';
import { useTouchDevice } from '../../composables/useTouchDevice';
import UiMenu from '../ui/UiMenu.vue';

export type DashboardSortMode = 'updated-desc' | 'updated-asc' | 'title-asc' | 'title-desc';

/** sheet: open as a bottom sheet over the page (mobile/touch), not under the icon. */
const props = defineProps<{ open: boolean; mode: DashboardSortMode; sheet?: boolean }>();
const emit = defineEmits<{ toggle: []; select: [mode: DashboardSortMode] }>();
const { t } = useI18n();
const isMobileViewport = useMediaQuery(LAYOUT.dashboardDrawer);
const { isCoarse } = useTouchDevice();
const isSheetMode = computed(() => Boolean(props.sheet) || isMobileViewport.value || isCoarse.value);

const sheetRef = ref<HTMLElement | null>(null);
const sheetDrag = useSheetDragPhysics({
  sheetEl: sheetRef,
  handleSelector: '[data-sheet-handle], .dsm-sheet-handle, .dsm-sheet-head',
  enabled: () => props.open && isSheetMode.value,
  onClose: () => {
    if (props.open) emit('toggle');
  },
});

function onDocumentKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !props.open || !isSheetMode.value) return;
  event.preventDefault();
  event.stopPropagation();
  emit('toggle');
}

let unregisterBack: (() => void) | null = null;
watch(() => props.open && isSheetMode.value, (active, prev, onCleanup) => {
  if (prev !== undefined && active !== prev) {
    markUiTransition(280);
  }
  unregisterBack?.();
  unregisterBack = null;
  document.removeEventListener('keydown', onDocumentKeydown, true);
  if (!active) {
    sheetDrag.reset();
    return;
  }
  document.addEventListener('keydown', onDocumentKeydown, true);
  const unregister = registerBackHandler(() => {
    if (props.open) {
      emit('toggle');
      return true;
    }
    return false;
  });
  unregisterBack = unregister;
  onCleanup(() => {
    document.removeEventListener('keydown', onDocumentKeydown, true);
    unregister();
    if (unregisterBack === unregister) unregisterBack = null;
  });
}, { immediate: true });

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onDocumentKeydown, true);
  sheetDrag.reset();
  unregisterBack?.();
  unregisterBack = null;
});

const order: DashboardSortMode[] = ['updated-desc', 'updated-asc', 'title-asc', 'title-desc'];
const labels = computed<Record<DashboardSortMode, string>>(() => ({
  'updated-desc': t('newest'),
  'updated-asc': t('oldest'),
  'title-asc': t('titleAsc'),
  'title-desc': t('titleDesc'),
}));
</script>

<style scoped>
.dsm-sheet-backdrop {
  position: fixed;
  inset: 0;
  z-index: calc(var(--z-modal, 1000) - 1);
  background: var(--ui-overlay);
}

.dsm-sheet {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  top: auto;
  z-index: var(--z-modal, 1000);
  display: flex;
  flex-direction: column;
  width: 100%;
  max-height: 75dvh;
  padding: 8px 14px max(16px, env(safe-area-inset-bottom, 0px));
  border-radius: 24px 24px 0 0;
  border: 1px solid var(--ui-border-strong, var(--ui-glass-border));
  border-bottom: 0;
  background: var(--ui-glass-tint), var(--ui-glass-popover-bg, var(--ui-surface-solid));
  box-shadow: var(--ui-shadow);
  backdrop-filter: blur(22px) saturate(1.25);
  -webkit-backdrop-filter: blur(22px) saturate(1.25);
  color: var(--ui-text);
  box-sizing: border-box;
  transform: translate3d(0, 0px, 0);
  will-change: transform;
  backface-visibility: hidden;
}

.dsm-sheet.is-dragging {
  transition: none !important;
}

.dsm-sheet-handle {
  width: 36px;
  height: 4px;
  border-radius: 999px;
  background: var(--ui-border-strong, var(--ui-glass-border));
  margin: 2px auto 10px;
  flex: none;
}

.dsm-sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 4px 10px;
  border-bottom: 1px solid var(--ui-border);
}

.dsm-sheet-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--ui-text);
}

.dsm-sheet-close {
  width: 44px;
  height: 44px;
  min-width: 44px;
  min-height: 44px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--ui-text-muted);
  display: inline-grid;
  place-items: center;
  cursor: pointer;
}

.dsm-sheet-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 8px;
  overflow-y: auto;
}

.dsm-sheet-option {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 48px;
  padding: 10px 14px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: transparent;
  color: var(--ui-text);
  font: inherit;
  font-size: 15px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
}

.dsm-sheet-option.active {
  background: var(--ui-glass-accent-bg);
  border-color: var(--ui-glass-accent-border);
  color: var(--ui-glass-accent-text);
  font-weight: 600;
}

.dsm-scrim-enter-active,
.dsm-scrim-leave-active {
  transition: opacity 0.18s ease;
}

.dsm-scrim-enter-from,
.dsm-scrim-leave-to {
  opacity: 0;
}

.dsm-sheet-enter-active {
  transition: opacity 0.2s ease, transform 0.22s cubic-bezier(0.32, 0.72, 0, 1);
}

.dsm-sheet-leave-active {
  transition: opacity 0.15s ease-in, transform 0.18s ease-in;
  pointer-events: none;
}

.dsm-sheet-enter-from,
.dsm-sheet-leave-to {
  opacity: 0.4;
  transform: translate3d(0, 48px, 0);
}

@media (prefers-reduced-motion: reduce) {
  .dsm-scrim-enter-active,
  .dsm-scrim-leave-active,
  .dsm-sheet-enter-active,
  .dsm-sheet-leave-active {
    transition: none;
  }
}
</style>
