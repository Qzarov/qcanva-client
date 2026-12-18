<template>
  <div class="control-menu text-doc-menu-mobile">
    <button
      type="button"
      class="btn-ghost btn-sm text-doc-menu-trigger"
      :aria-label="t('documentActionsAria')"
      :title="t('documentActionsAria')"
      @click.stop="emit('toggle', $event)"
    ><MoreVertical :size="18" aria-hidden="true" /></button>
    <Teleport to="body">
      <div v-if="open" class="text-doc-menu-backdrop" @click="emit('close')"></div>
      <div v-if="open" class="text-doc-menu-popover" :style="style" @click.stop>
        <button v-if="!fileMode && isOwner" type="button" class="text-doc-menu-item" @click="emit('share')">{{ t('share') }}</button>
        <button v-if="!fileMode" type="button" class="text-doc-menu-item" @click="emit('history')">{{ t('history') }}</button>
        <button v-if="!fileMode" type="button" class="text-doc-menu-item" @click="emit('copy-link')">{{ t('copyLink') }}</button>
        <button v-if="fileMode && canImport" type="button" class="text-doc-menu-item" @click="emit('import-file')">{{ t('markdownImportToQspace') }}</button>
        <button v-if="canDownload" type="button" class="text-doc-menu-item" :disabled="downloading" @click="emit('download-file')">{{ fileMode || (!showDocumentExport && !markdownMetaEnabled()) ? t('download') : t('exportMarkdown') }}</button>
        <template v-if="showDocumentExport && canDownload && !fileMode">
          <button type="button" class="text-doc-menu-item" :disabled="downloading" @click="emit('export', 'pdf')">{{ t('exportPdf') }}</button>
          <button type="button" class="text-doc-menu-item" :disabled="downloading" @click="emit('export', 'html')">{{ t('exportHtml') }}</button>
        </template>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { markdownMetaEnabled } from '../documents/markdown-meta-enabled';
import { MoreVertical } from '@lucide/vue';
import { useI18n } from '../composables/useI18n';

defineProps<{
  open: boolean;
  style?: Record<string, string> | null;
  isOwner: boolean;
  fileMode?: boolean;
  canDownload?: boolean;
  downloading?: boolean;
  showDocumentExport?: boolean;
  canImport?: boolean;
}>();

const emit = defineEmits<{
  export: [format: 'pdf' | 'html'];
  toggle: [event: MouseEvent];
  close: [];
  share: [];
  history: [];
  'copy-link': [];
  'download-file': [];
  'import-file': [];
}>();

const { t } = useI18n();
</script>
