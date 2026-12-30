<template>
  <Teleport v-if="teleport && !teleportDisabled" to="body">
    <div
      ref="root"
      v-bind="backdropAttrs"
      class="ui-modal-backdrop"
      :class="[backdropClass, { 'is-sheet-active': isMobileSheet, 'is-sheet-entering': sheetEnterActive }]"
      :style="[sheetDrag.backdropStyle.value, keyboardBackdropStyle]"
      @click.self="onBackdropClick"
    >
      <WinterSnowfall v-if="showWinterDecor && ambientReady" class="ui-modal-ambient-snow" />
      <section
        ref="dialogEl"
        v-bind="$attrs"
        class="ui-modal"
        :class="{
          'is-sheet-entering': sheetEnterActive,
          'is-sheet-dragging': sheetDrag.isActive.value,
          'has-winter-decor': showWinterDecor,
          'ui-modal--no-body-scroll': !bodyScroll,
        }"
        :data-sheet-dragged="sheetDrag.hasDragged.value ? '' : undefined"
        :data-keyboard="keyboard ? '' : undefined"
        :style="[sheetDrag.sheetStyle.value, keyboardSheetStyle]"
        :role="role"
        aria-modal="true"
        :aria-label="label || undefined"
        :aria-labelledby="ariaLabelledby || undefined"
        :aria-describedby="ariaDescribedby || undefined"
        @animationend="onSheetAnimationEnd"
        @keydown.esc="onEscapeKeydown"
      >
        <WinterDialogDecor v-if="showWinterDecor" />
        <div
          v-if="dismissible && showGrabber"
          class="ui-modal-grabber"
          data-sheet-handle
          aria-hidden="true"
        ></div>
        <div v-if="bodyScroll" ref="bodyEl" class="ui-modal-body">
          <slot />
        </div>
        <slot v-else />
      </section>
    </div>
  </Teleport>
  <div
    v-else
    ref="root"
    v-bind="backdropAttrs"
    class="ui-modal-backdrop"
    :class="[backdropClass, { 'is-sheet-active': isMobileSheet, 'is-sheet-entering': sheetEnterActive }]"
    :style="[sheetDrag.backdropStyle.value, keyboardBackdropStyle]"
    @click.self="onBackdropClick"
  >
    <WinterSnowfall v-if="showWinterDecor && ambientReady" class="ui-modal-ambient-snow" />
    <section
      ref="dialogEl"
      v-bind="$attrs"
      class="ui-modal"
      :class="{
        'is-sheet-entering': sheetEnterActive,
        'is-sheet-dragging': sheetDrag.isActive.value,
        'has-winter-decor': showWinterDecor,
        'ui-modal--no-body-scroll': !bodyScroll,
      }"
      :data-sheet-dragged="sheetDrag.hasDragged.value ? '' : undefined"
      :data-keyboard="keyboard ? '' : undefined"
      :style="[sheetDrag.sheetStyle.value, keyboardSheetStyle]"
      :role="role"
      aria-modal="true"
      :aria-label="label || undefined"
      :aria-labelledby="ariaLabelledby || undefined"
      :aria-describedby="ariaDescribedby || undefined"
      @animationend="onSheetAnimationEnd"
      @keydown.esc="onEscapeKeydown"
    >
      <WinterDialogDecor v-if="showWinterDecor" />
      <div
        v-if="dismissible && showGrabber"
        class="ui-modal-grabber"
        data-sheet-handle
        aria-hidden="true"
      ></div>
      <div v-if="bodyScroll" ref="bodyEl" class="ui-modal-body">
        <slot />
      </div>
      <slot v-else />
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { LAYOUT, useMediaQuery } from '../../composables/layoutMedia';
import { useBackHandler } from '../../composables/useBackHandler';
import { useKeyboardInset } from '../../composables/useKeyboardInset';
import { useSheetDragPhysics } from '../../composables/useSheetDragPhysics';
import { markUiTransition } from '../../composables/useUiTransitionLock';
import { useWinterTheme } from '../../composables/useWinterTheme';
import WinterDialogDecor from '../dashboard/WinterDialogDecor.vue';
import WinterSnowfall from '../dashboard/WinterSnowfall.vue';

defineOptions({ inheritAttrs: false });

const props = withDefaults(defineProps<{
  label?: string;
  ariaLabelledby?: string;
  ariaDescribedby?: string;
  role?: 'dialog' | 'alertdialog';
  backdropClass?: string | Record<string, boolean> | Array<string | Record<string, boolean> | undefined>;
  backdropAttrs?: Record<string, unknown>;
  dismissible?: boolean;
  closeOnEscape?: boolean;
  winterDecor?: boolean;
  teleport?: boolean;
  teleportDisabled?: boolean;
  bodyScroll?: boolean;
  showGrabber?: boolean;
  /** Phone sheet: stay above the on-screen keyboard instead of under it. For dialogs that do not handle it themselves. */
  keyboardAware?: boolean;
}>(), {
  label: undefined,
  ariaLabelledby: undefined,
  ariaDescribedby: undefined,
  role: 'dialog',
  backdropClass: undefined,
  backdropAttrs: undefined,
  dismissible: true,
  closeOnEscape: true,
  winterDecor: true,
  teleport: false,
  teleportDisabled: false,
  bodyScroll: true,
  showGrabber: true,
  keyboardAware: false,
});

const emit = defineEmits<{ close: [] }>();
const root = ref<HTMLElement | null>(null);
const dialogEl = ref<HTMLElement | null>(null);
const bodyEl = ref<HTMLElement | null>(null);

const { winterVisible } = useWinterTheme();
const showWinterDecor = computed(() => props.winterDecor && winterVisible.value);

const AMBIENT_SNOW_DEFER_MS = 260;
const ambientReady = ref(false);
let ambientSnowTimer: ReturnType<typeof setTimeout> | null = null;

function clearAmbientSnowTimer(): void {
  if (ambientSnowTimer !== null) {
    clearTimeout(ambientSnowTimer);
    ambientSnowTimer = null;
  }
}

onMounted(() => {
  markUiTransition(300);
  ambientSnowTimer = setTimeout(() => {
    ambientSnowTimer = null;
    ambientReady.value = true;
  }, AMBIENT_SNOW_DEFER_MS);
});

/**
 * The parent removes the sheet at once (`v-if`), so its picture slides away in its place. Not after
 * a drag: the finger has already taken the sheet down.
 */
function slideAway(): void {
  const el = root.value;
  const sheet = dialogEl.value;
  if (!el || !sheet || !isMobileSheet.value || sheetDrag.isActive.value || typeof sheet.animate !== 'function') return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const box = sheet.getBoundingClientRect();
  if (box.height < 1 || box.top >= window.innerHeight - 8) return;
  const ghost = el.cloneNode(true) as HTMLElement;
  for (const node of [ghost, ...ghost.querySelectorAll('*')]) {
    for (const { name } of [...node.attributes]) if (name === 'id' || (name.startsWith('data-') && !name.startsWith('data-v-'))) node.removeAttribute(name);
  }
  ghost.inert = true;
  ghost.setAttribute('aria-hidden', 'true');
  ghost.classList.remove('is-sheet-entering');
  ghost.style.pointerEvents = 'none';
  const copy = ghost.querySelector<HTMLElement>('.ui-modal');
  if (!copy) return;
  copy.classList.remove('is-sheet-entering');
  copy.removeAttribute('role');
  copy.removeAttribute('aria-modal');
  document.body.append(ghost);
  const body = copy.querySelector('.ui-modal-body');
  if (body && bodyEl.value) body.scrollTop = bodyEl.value.scrollTop;
  const timing = { duration: 300, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' } as const;
  ghost.animate([{ opacity: 1 }, { opacity: 0 }], { ...timing, easing: 'ease' });
  const run = copy.animate([{ transform: 'translate3d(0, 0, 0)' }, { transform: 'translate3d(0, 100%, 0)' }], timing);
  const done = () => ghost.remove();
  run.finished.then(done, done);
}

onBeforeUnmount(() => {
  slideAway();
  clearAmbientSnowTimer();
  markUiTransition(300);
});

const isCompactViewport = useMediaQuery(LAYOUT.canvasCompact);
const isMobileSheet = computed(() => isCompactViewport.value);
const dragEnabled = computed(() => props.dismissible && isCompactViewport.value);

const SHEET_TOP_GAP_PX = 8;
const keyboard = useKeyboardInset(() => props.keyboardAware && isMobileSheet.value);
const keyboardBackdropStyle = computed(() => (keyboard.value
  ? { paddingTop: `${keyboard.value.offsetTop}px`, paddingBottom: `${keyboard.value.inset}px` }
  : undefined));
const keyboardSheetStyle = computed(() => (keyboard.value
  ? { maxHeight: `${keyboard.value.height - SHEET_TOP_GAP_PX}px` }
  : undefined));
// The sheet has just become shorter: the field being typed in must not end up below its edge.
watch(keyboard, async (now) => {
  if (!now) return;
  await nextTick();
  const field = document.activeElement;
  if (field instanceof HTMLElement && bodyEl.value?.contains(field)) field.scrollIntoView?.({ block: 'nearest' });
});

function emitClose(): void {
  markUiTransition(300);
  emit('close');
}

const sheetDrag = useSheetDragPhysics({
  sheetEl: dialogEl,
  scrollEl: bodyEl,
  enabled: dragEnabled,
  onClose: emitClose,
});

const sheetEnterActive = ref(true);

function onSheetAnimationEnd(event: AnimationEvent): void {
  if (event.target === dialogEl.value) {
    sheetEnterActive.value = false;
  }
}

watch(
  () => sheetDrag.isActive.value || sheetDrag.hasDragged.value,
  (interacted) => {
    if (interacted) {
      sheetEnterActive.value = false;
    }
  },
);

function onBackdropClick(): void {
  if (!props.dismissible) return;
  emitClose();
}

function onEscapeKeydown(event: KeyboardEvent): void {
  if (!props.closeOnEscape) return;
  event.preventDefault();
  event.stopPropagation();
  if (!props.dismissible) return;
  emitClose();
}

useBackHandler(() => {
  if (!props.dismissible) return true;
  emitClose();
  return true;
});

defineExpose({ root, dialogEl, bodyEl });
</script>

<style scoped>
.ui-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: var(--ui-modal-z-index, var(--z-modal, 1000));
  display: flex;
  align-items: var(--ui-modal-align-items, center);
  justify-content: center;
  padding: var(--ui-modal-padding, 20px);
  background: var(--ui-modal-scrim, rgba(6, 10, 8, 0.62));
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}
.ui-modal-ambient-snow {
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  opacity: 0.72;
}
.ui-modal {
  position: relative;
  z-index: 1;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  width: var(--ui-modal-width, min(560px, 100%));
  max-height: var(--ui-modal-max-height, 85dvh);
  overflow: hidden;
  padding: 0;
  border: 1px solid var(--ui-modal-border, rgba(255, 255, 255, 0.16));
  border-radius: var(--ui-modal-radius, 16px);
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
.ui-modal.has-winter-decor.ui-modal--no-body-scroll {
  padding-top: var(--ui-modal-winter-padding-top, 18px);
}
.ui-modal-grabber {
  display: none;
}

/* Isolate standard scrollbar properties to non-WebKit engines so Chromium 121+
   renders the translucent ::-webkit-scrollbar without a white OS track. */
@supports not selector(::-webkit-scrollbar) {
  .ui-modal-body,
  .ui-modal :deep(.ui-modal-scroll) {
    scrollbar-width: thin;
    scrollbar-color: var(--ui-modal-scrollbar-thumb, rgba(68, 207, 110, 0.36)) transparent;
  }
}
.ui-modal-body::-webkit-scrollbar,
.ui-modal :deep(.ui-modal-scroll)::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}
.ui-modal-body::-webkit-scrollbar-button,
.ui-modal :deep(.ui-modal-scroll)::-webkit-scrollbar-button {
  display: none;
  width: 0;
  height: 0;
}
.ui-modal-body::-webkit-scrollbar-track,
.ui-modal :deep(.ui-modal-scroll)::-webkit-scrollbar-track {
  background: transparent;
  margin-block: 10px;
}
.ui-modal-body::-webkit-scrollbar-corner,
.ui-modal :deep(.ui-modal-scroll)::-webkit-scrollbar-corner {
  background: transparent;
}
.ui-modal-body::-webkit-scrollbar-thumb,
.ui-modal :deep(.ui-modal-scroll)::-webkit-scrollbar-thumb {
  background: var(--ui-modal-scrollbar-thumb, rgba(68, 207, 110, 0.36));
  border-radius: 999px;
}
.ui-modal-body::-webkit-scrollbar-thumb:hover,
.ui-modal :deep(.ui-modal-scroll)::-webkit-scrollbar-thumb:hover {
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
  }
  .ui-modal-backdrop.is-sheet-entering {
    animation: ui-modal-backdrop-fade 300ms ease;
  }
  .ui-modal {
    width: 100%;
    max-width: 100vw;
    max-height: 88dvh;
    border-radius: 24px 24px 0 0;
    border-bottom: 0;
    border-left: 0;
    border-right: 0;
    padding: 0;
    overscroll-behavior: contain;
    transform: translate3d(0, 0px, 0);
    will-change: transform;
    backface-visibility: hidden;
  }
  .ui-modal.is-sheet-entering {
    animation: ui-modal-sheet-enter var(--sheet-in);
  }
  .ui-modal-body {
    padding: 8px 16px max(18px, env(safe-area-inset-bottom, 0px));
    overscroll-behavior: contain;
  }
  .ui-modal.has-winter-decor > .ui-modal-body {
    padding-top: var(--ui-modal-winter-padding-top-mobile, 22px);
  }
  .ui-modal.has-winter-decor.ui-modal--no-body-scroll {
    padding-top: var(--ui-modal-winter-padding-top-mobile, 14px);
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
    touch-action: none;
  }
  .ui-modal-grabber::after {
    content: '';
    position: absolute;
    inset: -12px -48px;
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
