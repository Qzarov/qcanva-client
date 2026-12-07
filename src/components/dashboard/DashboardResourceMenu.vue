<template>
  <div class="card-menu" :data-card-menu="menuId" :style="menuStyle" @click.stop>
    <button
      v-for="action in visibleActions"
      :key="action.key"
      type="button"
      class="card-menu-item card-menu-item-with-icon"
      :class="{ danger: action.danger }"
      :data-action="action.key"
      :disabled="disabled || action.disabled"
      @click="emit('select', action.key)"
    >
      <component :is="iconForAction(action.key)" :size="15" class="card-menu-item-icon" aria-hidden="true" />
      <span>{{ action.label }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed, type Component } from 'vue';
import {
  ArrowRightLeft,
  Copy,
  EyeOff,
  FileText,
  FolderInput,
  MoreHorizontal,
  Pin,
  Tag,
  Trash2,
} from '@lucide/vue';
import type { DashboardResourceAction, DashboardResourceActionItem } from './resource-card.types';

const props = withDefaults(defineProps<{
  actions: DashboardResourceActionItem[];
  disabled?: boolean;
  menuId?: string;
  menuStyle?: Record<string, string> | null;
}>(), {
  disabled: false,
  menuId: undefined,
  menuStyle: null,
});

const emit = defineEmits<{
  select: [action: DashboardResourceAction];
}>();

const visibleActions = computed(() => props.actions.filter((action) => action.visible !== false));

const ACTION_ICONS: Record<DashboardResourceAction, Component> = {
  'move-to-folder': FolderInput,
  duplicate: Copy,
  description: FileText,
  tags: Tag,
  pin: Pin,
  transfer: ArrowRightLeft,
  delete: Trash2,
  'hide-from-public': EyeOff,
};

function iconForAction(key: DashboardResourceAction): Component {
  return ACTION_ICONS[key] ?? MoreHorizontal;
}
</script>

<style scoped>
.card-menu-item-with-icon {
  display: flex;
  align-items: center;
  gap: 8px;
}

.card-menu-item-icon {
  flex: none;
}
</style>
