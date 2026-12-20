<template>
  <button
    type="button"
    class="ui-add-tile"
    data-winter-frost
    data-winter-snowdrift
    :disabled="disabled"
    @click="emit('click', $event)"
  >
    <span class="wl-ice-rime" aria-hidden="true" />
    <span class="ui-add-tile-orb" aria-hidden="true">
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2.3"
        stroke-linecap="round"
      >
        <path d="M12 5v14M5 12h14" />
      </svg>
    </span>
    <span class="ui-add-tile-title">{{ title }}</span>
    <span v-if="subtitle" class="ui-add-tile-sub">{{ subtitle }}</span>
  </button>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  title: string;
  subtitle?: string;
  disabled?: boolean;
}>(), {
  subtitle: undefined,
  disabled: false,
});

const emit = defineEmits<{
  click: [event: MouseEvent];
}>();
</script>

<style scoped>
.ui-add-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  width: 100%;
  min-height: 196px;
  padding: 22px 18px;
  border-radius: 17px;
  border: 1.5px dashed color-mix(in srgb, var(--ui-glass-border) 85%, var(--ui-border));
  background: var(--ui-glass-tint), var(--ui-glass-card-bg);
  color: var(--ui-text-secondary);
  font: inherit;
  text-align: center;
  cursor: pointer;
  transition:
    transform 160ms cubic-bezier(0.23, 1, 0.32, 1),
    border-color 180ms ease,
    background-color 180ms ease,
    color 180ms ease;
}

.ui-add-tile:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.ui-add-tile-orb {
  position: relative;
  z-index: 5;
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  border-radius: 999px;
  border: 1px solid var(--ui-glass-accent-border);
  background: var(--ui-glass-accent-bg);
  color: var(--ui-glass-accent-text);
  transition: transform 180ms cubic-bezier(0.23, 1, 0.32, 1), box-shadow 180ms ease;
}

.ui-add-tile-title {
  position: relative;
  z-index: 5;
  font-size: 15px;
  font-weight: 660;
  color: var(--ui-text);
}

.ui-add-tile-sub {
  position: relative;
  z-index: 5;
  font-size: 12.5px;
  color: var(--ui-text-muted);
  max-width: 24ch;
  line-height: 1.4;
}

@media (hover: hover) and (pointer: fine) {
  .ui-add-tile:hover:not(:disabled) {
    border-color: var(--ui-glass-accent-border);
    background: var(--ui-glass-tint), var(--ui-glass-card-hover);
    color: var(--ui-text);
    transform: translateY(-1px);
  }
  .ui-add-tile:hover:not(:disabled) .ui-add-tile-orb {
    transform: scale(1.06);
  }
}

.ui-add-tile:active:not(:disabled) {
  transform: scale(0.98);
}

@media (prefers-reduced-motion: reduce) {
  .ui-add-tile,
  .ui-add-tile-orb {
    transition: none;
  }
}
</style>
