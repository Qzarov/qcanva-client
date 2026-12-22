<template>
  <div class="seg-group feed-layout" role="group" :aria-label="t('feedLayoutLabel')" data-feed-layout-toggle>
    <span class="feed-layout-thumb" :class="{ 'is-second': mode === 'tree' }" aria-hidden="true"></span>
    <button
      v-for="option in options"
      :key="option.mode"
      type="button"
      class="seg-btn feed-layout-btn"
      :class="{ 'is-on': mode === option.mode }"
      :aria-label="t(option.label)"
      :aria-pressed="mode === option.mode"
      :title="t(option.label)"
      :data-feed-layout="option.mode"
      @click="mode !== option.mode && emit('update:mode', option.mode)"
    >
      <component :is="option.icon" :size="15" aria-hidden="true" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { FolderTree, Rows3 } from '@lucide/vue';
import { useI18n } from '../../composables/useI18n';

defineProps<{ mode: 'feed' | 'tree' }>();
const emit = defineEmits<{ 'update:mode': [mode: 'feed' | 'tree'] }>();
const { t } = useI18n();

const options = [
  { mode: 'feed', label: 'feedLayoutFeed', icon: Rows3 },
  { mode: 'tree', label: 'feedLayoutTree', icon: FolderTree },
] as const;
</script>

<style scoped>
.feed-layout {
  position: relative;
  display: inline-grid;
  grid-template-columns: 1fr 1fr;
}
.feed-layout-thumb {
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: 2px;
  /* Half of what is left after the 2px padding on both sides and the 2px gap. */
  width: calc(50% - 3px);
  box-sizing: border-box;
  border-radius: 7px;
  border: 1px solid var(--ui-glass-accent-border);
  background: var(--ui-glass-accent-tint), var(--ui-glass-accent-bg);
  box-shadow: var(--ui-glass-accent-shadow);
  transition: transform 180ms cubic-bezier(0.23, 1, 0.32, 1);
}
.feed-layout-thumb.is-second {
  transform: translateX(calc(100% + 2px));
}
/* The sliding thumb is the background of the chosen segment, so the buttons stay clear. */
.feed-layout .feed-layout-btn {
  position: relative;
  min-width: 32px;
  color: var(--ui-text-secondary);
}
.feed-layout .feed-layout-btn:active {
  transform: scale(0.97);
}
.feed-layout .feed-layout-btn.is-on {
  color: var(--ui-glass-accent-text);
}
.feed-layout .feed-layout-btn.is-on:hover {
  background: transparent;
}
@media (pointer: coarse) {
  .feed-layout .feed-layout-btn {
    min-width: 44px;
    height: 44px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .feed-layout-thumb {
    transition: none;
  }
}
</style>
