<!-- What the section shows: everything at once, or folder by folder. How it looks (tiles / table)
       is the switch beside it. Both words share one cell, so the button never changes its width. -->
<template>
  <button
    type="button"
    class="icon-btn feed-layout"
    :aria-label="`${t('feedLayoutLabel')}: ${t(current.label)}`"
    :title="t(mode === 'tree' ? 'feedLayoutToFeed' : 'feedLayoutToFolders')"
    :data-feed-layout="mode"
    data-feed-layout-toggle
    @click="emit('update:mode', mode === 'tree' ? 'feed' : 'tree')"
  >
    <component :is="current.icon" :size="16" aria-hidden="true" />
    <span class="feed-layout-words" aria-hidden="true">
      <span v-for="option in options" :key="option.mode" :class="{ 'is-on': option.mode === mode }">{{ t(option.label) }}</span>
    </span>
  </button>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { FolderTree, Rows3 } from '@lucide/vue';
import { useI18n } from '../../composables/useI18n';

const props = defineProps<{ mode: 'feed' | 'tree' }>();
const emit = defineEmits<{ 'update:mode': [mode: 'feed' | 'tree'] }>();
const { t } = useI18n();

const options = [
  { mode: 'feed', label: 'feedLayoutFeed', icon: Rows3 },
  { mode: 'tree', label: 'feedLayoutTree', icon: FolderTree },
] as const;
const current = computed(() => options.find((option) => option.mode === props.mode)!);
</script>

<style scoped>
.icon-btn.feed-layout {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  width: auto;
  padding: 0 11px;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  border-color: var(--ui-glass-border);
  background: var(--ui-glass-btn-bg);
  color: var(--ui-text);
}
.feed-layout:active { transform: scale(0.97); }
.feed-layout-words { display: grid; text-align: left; }
.feed-layout-words > span {
  grid-area: 1 / 1;
  opacity: 0;
  transition: opacity 140ms ease;
}
.feed-layout-words > .is-on { opacity: 1; }
/* A narrow window keeps the icon; the words are in the name and the tip. */
@media (max-width: 1199px), (pointer: coarse) {
  .icon-btn.feed-layout { justify-content: center; padding: 0; }
  .feed-layout-words { display: none; }
}
</style>
