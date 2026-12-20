<template>
  <!-- Add one of one's own QCanva folders to a shared space: the members then
       see everything in it, however deep, read-only. -->
  <Transition name="yandex-picker" appear @after-leave="emit('close')">
    <UiModal
      v-if="visible"
      class="dashboard-modal space-folder-modal"
      backdrop-class="dashboard-modal-backdrop"
      :backdrop-attrs="{ 'data-space-folder-dialog': '' }"
      :label="t('spaceAddFolder')"
      :body-scroll="false"
      tabindex="-1"
      @close="close"
    >
      <div class="dashboard-modal-head">
        <h3>{{ t('spaceAddFolder') }}</h3>
        <button type="button" class="dashboard-modal-close" :aria-label="t('cancel')" @click="close">
          <X :size="18" aria-hidden="true" />
        </button>
      </div>
      <div class="folder-parent-list ui-modal-scroll" data-space-folder-options>
          <p v-if="!folders.length" class="dashboard-modal-note">{{ t('spaceNoOwnFolders') }}</p>
          <button
            v-for="folder in folders"
            :key="folder.id"
            type="button"
            class="folder-parent-option folder-destination"
            :class="{ active: picked === folder.id }"
            :disabled="taken.includes(folder.id)"
            :style="{ paddingLeft: 12 + folder.depth * 16 + 'px' }"
            :data-space-folder-option="folder.id"
            @click="picked = folder.id"
          >
            <span class="folder-destination-name">
              <span v-if="folder.depth" class="folder-destination-branch" aria-hidden="true">└</span>
              {{ folder.name }}
            </span>
            <span class="folder-destination-path">{{ folder.path || t('inRoot') }}</span>
          </button>
        </div>
      <div class="dashboard-modal-actions dashboard-modal-actions-row">
        <button type="button" class="btn-ghost" :disabled="busy" @click="close">{{ t('cancel') }}</button>
        <button type="button" class="btn-primary" :disabled="busy || !picked" data-space-folder-confirm @click="picked && emit('confirm', picked)">{{ t('spaceAdd') }}</button>
      </div>
    </UiModal>
  </Transition>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { X } from '@lucide/vue';
import { useI18n } from '../../composables/useI18n';
import UiModal from '../ui/UiModal.vue';

defineProps<{
  /** The user's own folders (only those can be added). */
  folders: ReadonlyArray<{ id: string; name: string; depth: number; path: string }>;
  /** Folders already in the space. */
  taken: readonly string[];
  busy?: boolean;
}>();
const emit = defineEmits<{ confirm: [folderId: string]; close: [] }>();
const { t } = useI18n();

const visible = ref(true);
const picked = ref<string | null>(null);

function close() {
  visible.value = false;
}
defineExpose({ close });
</script>

<style scoped>
.folder-parent-list {
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  overflow-x: hidden;
  margin-bottom: 0;
}
</style>

<style>
.ui-modal.space-folder-modal {
  width: min(440px, 100%);
  max-height: 82dvh;
  padding: 18px;
}
.ui-modal.space-folder-modal.has-winter-decor.ui-modal--no-body-scroll {
  padding-top: var(--ui-modal-winter-padding-top, 18px);
}
@media (max-width: 640px) {
  .ui-modal.space-folder-modal {
    width: 100%;
    max-height: 88dvh;
    padding: 10px 16px max(18px, env(safe-area-inset-bottom, 0px));
  }
  .ui-modal.space-folder-modal.has-winter-decor.ui-modal--no-body-scroll {
    padding-top: var(--ui-modal-winter-padding-top-mobile, 14px);
  }
}
</style>
