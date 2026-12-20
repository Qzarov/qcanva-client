<template>
  <div
    ref="root"
    class="ui-modal-backdrop"
    :class="[backdropClass, { 'is-sheet-active': isMobileSheet }]"
    :style="sheetDrag.backdropStyle.value"
    @click.self="onBackdropClick"
  >
    <section
      ref="dialogEl"
      v-bind="$attrs"
      class="ui-modal"
      :class="{ 'is-sheet-dragging': sheetDrag.isActive.value, 'has-winter-decor': showWinterDecor }"
      :style="sheetDrag.sheetStyle.value"
      role="dialog"
      aria-modal="true"
      :aria-label="label"
      @keydown.esc.prevent.stop="onEscapeClose"
    >
      <WinterDialogDecor v-if="showWinterDecor" />
      <div
        v-if="dismissible"
        class="ui-modal-grabber"
        data-sheet-handle
        aria-hidden="true"
      ></div>
      <div ref="bodyEl" class="ui-modal-body">
        <slot />
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { LAYOUT, useMediaQuery } from '../../composables/layoutMedia';
import { useBackHandler } from '../../composables/useBackHandler';
import { useSheetDragPhysics } from '../../composables/useSheetDragPhysics';
import { useWinterTheme } from '../../composables/useWinterTheme';
import WinterDialogDecor from '../dashboard/WinterDialogDecor.vue';

defineOptions({ inheritAttrs: false });

const props = withDefaults(defineProps<{
  label: string;
  backdropClass?: string;
  dismissible?: boolean;
  winterDecor?: boolean;
}>(), {
  backdropClass: undefined,
  dismissible: true,
  winterDecor: true,
});

const emit = defineEmits<{ close: [] }>();
const root = ref<HTMLElement | null>(null);
const dialogEl = ref<HTMLElement | null>(null);
const bodyEl = ref<HTMLElement | null>(null);

const { winterVisible } = useWinterTheme();
const showWinterDecor = computed(() => props.winterDecor && winterVisible.value);

const isCompactViewport = useMediaQuery(LAYOUT.canvasCompact);
const isMobileSheet = computed(() => isCompactViewport.value);
const dragEnabled = computed(() => props.dismissible && isCompactViewport.value);

const sheetDrag = useSheetDragPhysics({
  sheetEl: dialogEl,
  scrollEl: bodyEl,
  enabled: dragEnabled,
  onClose: () => emit('close'),
});

function onBackdropClick(): void {
  if (!props.dismissible) return;
  emit('close');
}

function onEscapeClose(): void {
  if (!props.dismissible) return;
  emit('close');
}

useBackHandler(() => {
  if (!props.dismissible) return true;
  emit('close');
  return true;
});

defineExpose({ root });
</script>

<style scoped>
.ui-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 300;
  display: flex;
  align-items: var(--ui-modal-align-items, center);
  justify-content: center;
  padding: var(--ui-modal-padding, 20px);
  background: var(--ui-modal-scrim, rgba(6, 10, 8, 0.62));
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}
.ui-modal {
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  width: min(560px, 100%);
  max-height: 85dvh;
  overflow: hidden;
  padding: 0;
  border: 1px solid var(--ui-modal-border, rgba(255, 255, 255, 0.16));
  border-radius: 16px;
  background: var(--ui-glass-tint), var(--ui-modal-surface, var(--ui-surface-solid));
  box-shadow: var(--ui-shadow);
  color: var(--ui-text);
}
.ui-modal-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  padding: var(--ui-modal-body-padding, 16px 18px);
}
.ui-modal.has-winter-decor > .ui-modal-body {
  padding-top: var(--ui-modal-winter-padding-top, 30px);
}
.ui-modal-grabber {
  display: none;
}

/* Isolate standard scrollbar properties to non-WebKit engines so Chromium 121+
   renders the translucent ::-webkit-scrollbar without a white OS track. */
@supports not selector(::-webkit-scrollbar) {
  .ui-modal-body {
    scrollbar-width: thin;
    scrollbar-color: var(--ui-modal-scrollbar-thumb, rgba(68, 207, 110, 0.36)) transparent;
  }
}
.ui-modal-body::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}
.ui-modal-body::-webkit-scrollbar-button {
  display: none;
  width: 0;
  height: 0;
}
.ui-modal-body::-webkit-scrollbar-track {
  background: transparent;
  margin-block: 10px;
}
.ui-modal-body::-webkit-scrollbar-corner {
  background: transparent;
}
.ui-modal-body::-webkit-scrollbar-thumb {
  background: var(--ui-modal-scrollbar-thumb, rgba(68, 207, 110, 0.36));
  border-radius: 999px;
}
.ui-modal-body::-webkit-scrollbar-thumb:hover {
  background: var(--ui-modal-scrollbar-thumb-hover, rgba(68, 207, 110, 0.62));
}

@keyframes ui-modal-backdrop-fade {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes ui-modal-sheet-enter {
  from {
    transform: translate3d(0, 100%, 0);
  }
  to {
    transform: translate3d(0, 0, 0);
  }
}

@media (max-width: 640px) {
  .ui-modal-backdrop {
    align-items: flex-end;
    padding: 0;
    animation: ui-modal-backdrop-fade 200ms cubic-bezier(0.32, 0.72, 0, 1);
  }
  .ui-modal {
    width: 100%;
    max-width: 100vw;
    max-height: 88dvh;
    border-radius: 20px 20px 0 0;
    border-bottom: 0;
    border-left: 0;
    border-right: 0;
    padding: 0;
    overscroll-behavior: contain;
    animation: ui-modal-sheet-enter 280ms cubic-bezier(0.32, 0.72, 0, 1);
  }
  .ui-modal-body {
    padding: 8px 16px max(18px, env(safe-area-inset-bottom, 0px));
    overscroll-behavior: contain;
  }
  .ui-modal.has-winter-decor > .ui-modal-body {
    padding-top: var(--ui-modal-winter-padding-top-mobile, 22px);
  }
  .ui-modal.is-sheet-dragging {
    animation: none;
  }
  .ui-modal-grabber {
    display: block;
    width: 38px;
    height: 4px;
    border-radius: 999px;
    background: var(--ui-modal-border, rgba(255, 255, 255, 0.24));
    opacity: 0.78;
    margin: 10px auto 4px;
    flex: none;
    position: relative;
    z-index: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ui-modal-backdrop,
  .ui-modal {
    animation: none;
    transition: none;
  }
}
</style>
