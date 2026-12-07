<template>
  <div
    ref="root"
    class="ui-modal-backdrop"
    :class="backdropClass"
    @click.self="emit('close')"
  >
    <section
      v-bind="$attrs"
      class="ui-modal"
      role="dialog"
      aria-modal="true"
      :aria-label="label"
      @keydown.esc.prevent.stop="emit('close')"
    >
      <slot />
    </section>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useBackHandler } from '../../composables/useBackHandler';

defineOptions({ inheritAttrs: false });

defineProps<{
  label: string;
  backdropClass?: string;
}>();

const emit = defineEmits<{ close: [] }>();
const root = ref<HTMLElement | null>(null);

useBackHandler(() => {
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
  width: min(560px, 100%);
  max-height: 85dvh;
  overflow-y: auto;
  padding: 16px 18px;
  border: 1px solid var(--ui-modal-border, rgba(255, 255, 255, 0.16));
  border-radius: 16px;
  background: var(--ui-glass-tint), var(--ui-modal-surface, var(--ui-surface-solid));
  box-shadow: var(--ui-shadow);
  color: var(--ui-text);
  scrollbar-width: thin;
  scrollbar-color: var(--ui-modal-scrollbar-thumb, rgba(68, 207, 110, 0.36)) transparent;
}
.ui-modal::-webkit-scrollbar {
  width: 6px;
}
.ui-modal::-webkit-scrollbar-track {
  background: transparent;
}
.ui-modal::-webkit-scrollbar-thumb {
  background: var(--ui-modal-scrollbar-thumb, rgba(68, 207, 110, 0.36));
  border-radius: 999px;
}
.ui-modal::-webkit-scrollbar-thumb:hover {
  background: var(--ui-modal-scrollbar-thumb-hover, rgba(68, 207, 110, 0.62));
}
</style>
