<template>
  <nav
    class="explorer-mobile-tabbar mobile-tabbar"
    :aria-label="t('dashboardSections')"
    :style="{ '--tab-i': tabs.findIndex((tab) => tab.id === activeActivity) }"
    data-mobile-tabbar
  >
    <button
      v-for="tab in tabs"
      :key="tab.id"
      type="button"
      class="m-tab"
      :class="{ active: activeActivity === tab.id }"
      :aria-label="tab.label"
      :aria-current="activeActivity === tab.id ? 'page' : undefined"
      :data-mobile-tab="tab.id"
      @click="onSelectTab(tab.id)"
    >
      <component :is="tab.icon" :size="18" aria-hidden="true" />
      <span>{{ tab.label }}</span>
    </button>
  </nav>
</template>

<script setup lang="ts">
import { computed, type Component } from 'vue';
import { FolderTree, House, Images } from '@lucide/vue';
import { useI18n } from '../../composables/useI18n';
import { emitQSpaceHaptic } from '../../composables/usePinchGridZoom';

export type ExplorerMobileTabId = 'home' | 'explorer' | 'gallery';

const props = defineProps<{
  activeActivity: ExplorerMobileTabId;
}>();

const emit = defineEmits<{
  'select-activity': [activity: ExplorerMobileTabId];
}>();

const { t, locale } = useI18n();

function onSelectTab(id: ExplorerMobileTabId): void {
  if (props.activeActivity !== id) {
    emitQSpaceHaptic('tick');
  }
  emit('select-activity', id);
}

const tabs = computed<Array<{ id: ExplorerMobileTabId; label: string; icon: Component }>>(() => [
  { id: 'home', label: t('home'), icon: House },
  { id: 'explorer', label: locale.value === 'ru' ? 'Файлы' : 'Files', icon: FolderTree },
  { id: 'gallery', label: locale.value === 'ru' ? 'Медиа' : 'Media', icon: Images },
]);
</script>
