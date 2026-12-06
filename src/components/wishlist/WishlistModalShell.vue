<template>
  <div class="wl-modal-backdrop" role="presentation" @mousedown.self="emit('close')">
    <section
      ref="dialog"
      class="wl-modal"
      :class="{ 'wl-modal-wide': wide }"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="titleId"
      @keydown.esc.prevent.stop="emit('close')"
      @keydown.tab="trapTab"
    >
      <header class="wl-modal-head">
        <h2 :id="titleId">{{ title }}</h2>
        <button type="button" class="wl-icon-btn" :aria-label="t('wlClose')" data-testid="modal-close" @click="emit('close')">
          <X :size="20" aria-hidden="true" />
        </button>
      </header>
      <slot />
    </section>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { X } from '@lucide/vue';
import { registerBackHandler } from '../../composables/useBackHandler';
import { useI18n } from '../../composables/useI18n';

/**
 * The window every wishlist modal sits in: backdrop click / Esc / system Back
 * close it, Tab is trapped inside and focus returns to where it was. Initial
 * focus goes to `[data-autofocus]` when a child marks one.
 */
defineProps<{ title: string; wide?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();

const titleId = `wl-modal-title-${Math.random().toString(36).slice(2, 9)}`;
const dialog = ref<HTMLElement | null>(null);
let previousFocus: HTMLElement | null = null;
let releaseBack: (() => void) | null = null;

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

onMounted(() => {
  previousFocus = document.activeElement as HTMLElement | null;
  releaseBack = registerBackHandler(() => { emit('close'); return true; });
  const target = dialog.value?.querySelector<HTMLElement>('[data-autofocus]') ?? dialog.value?.querySelector<HTMLElement>(FOCUSABLE);
  target?.focus();
});
onBeforeUnmount(() => {
  releaseBack?.();
  if (previousFocus?.isConnected) previousFocus.focus();
});

const trapTab = (event: KeyboardEvent) => {
  const elements = Array.from(dialog.value?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
  const first = elements[0];
  const last = elements[elements.length - 1];
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
};
</script>
