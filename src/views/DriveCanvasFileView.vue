<template>
  <main class="canvas-view json-canvas-view">
    <ResourceLoader v-if="loading" />
    <template v-else>
      <div class="canvas-topbar canvas-header">
        <BackButton :to="backTarget.to" :label="backTarget.label" />
        <span class="topbar-title-ro">{{ title }}</span>
        <div class="topbar-right">
          <Eye :size="16" aria-hidden="true" />
          <span>{{ t('accessGateViewOnly') }}</span>
          <button v-if="file" type="button" class="header-tool" data-canvas-download
            :title="t('download')" :aria-label="t('download')" @click="download">
            <Download :size="17" aria-hidden="true" />
          </button>
        </div>
      </div>
      <CanvasLoader v-if="data" :initial-data="data" :file-host="host" readonly />
      <div v-else class="canvas-error" role="alert">
        <div class="error-modal">
          <CircleAlert :size="38" aria-hidden="true" />
          <h2>{{ t('mediaViewerUnavailable') }}</h2>
          <p v-if="oversize">{{ t('canvasFileTooLarge') }}</p>
        </div>
      </div>
    </template>
  </main>
</template>

<script setup lang="ts">
import { isJsonCanvasPreviewEnabled } from '../navigation/jsonCanvasFlag';
import '../styles/canvas-header.css';
import { ref, shallowRef, computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import { CircleAlert, Download, Eye } from '@lucide/vue';
import { driveApi, downloadDriveFile } from '../api/drive';
import { CANVAS_PREVIEW_LIMIT, readCanvasFile } from '../api/canvas-file';
import BackButton from '../components/BackButton.vue';
import ResourceLoader from '../components/ResourceLoader.vue';
import CanvasLoader from '../components/CanvasLoader.vue';
import { useResourceBackTarget } from '../composables/useResourceBackTarget';
import { useI18n } from '../composables/useI18n';
import { useDocumentTitle } from '../composables/useDocumentTitle';
import { useToast } from '../composables/useToast';
import { canPreviewJsonCanvas } from '../dashboard/thumb-kinds';
import type { CanvasFileHost } from '../canvas/fileHost';
import { parseCanvasPreview, canvasPreviewMarkdown } from '../canvas/jsonCanvasPreview';

const route = useRoute();
const { t } = useI18n();
const { show } = useToast();
const { backTarget } = useResourceBackTarget();
const file = shallowRef<{ id: string; name: string }>();
const data = shallowRef<ReturnType<typeof parseCanvasPreview>>();
const loading = ref(true);
const oversize = ref(false);
const title = computed(() => file.value?.name ?? '');
useDocumentTitle(title);

const host: CanvasFileHost = {
  previewOnly: true,
  markdown: canvasPreviewMarkdown,
  image: () => '',
  pick() {},
  exportCopy() {},
  unavailable() {},
};

watch(() => route.params.id, async (id, _, onCleanup) => {
  const controller = new AbortController();
  const { signal } = controller;
  onCleanup(() => controller.abort());
  data.value = undefined;
  file.value = undefined;
  loading.value = true;
  oversize.value = false;
  try {
    if (!isJsonCanvasPreviewEnabled() || typeof id !== 'string' || !id) return;
    const meta = await driveApi.getFileMeta(id);
    if (signal.aborted || meta.id !== id || meta.deletedAt || !canPreviewJsonCanvas(meta)) return;
    file.value = { id, name: meta.name };
    if (meta.sizeBytes > CANVAS_PREVIEW_LIMIT) throw new RangeError();
    const raw = await readCanvasFile(id, signal);
    if (!signal.aborted) data.value = parseCanvasPreview(raw, t('canvasFileAttachmentUnavailable'));
  } catch (error) {
    if (!signal.aborted) oversize.value = error instanceof RangeError;
  } finally {
    if (!signal.aborted) loading.value = false;
  }
}, { immediate: true });

async function download() {
  if (!file.value) return;
  try { await downloadDriveFile(file.value.id, file.value.name); }
  catch { show(t('driveDownloadFailedTitle'), 'error'); }
}
</script>

<style scoped>
.json-canvas-view .canvas-topbar { position: relative; flex-shrink: 0; }
.json-canvas-view .topbar-right { color: var(--ui-text-secondary); font-size: 13px; }
.json-canvas-view .topbar-title-ro { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.json-canvas-view .canvas-viewport, .json-canvas-view .canvas-error { flex: 1; min-height: 0; }
.json-canvas-view :deep(.canvas-controls) { display: flex; }
.json-canvas-view .header-tool:active, .json-canvas-view :deep(.canvas-controls button:active) { background: var(--ui-surface); }
@media (max-width: 540px) {
  .json-canvas-view .topbar-right { font-size: 12px; }
  .json-canvas-view :deep(.canvas-controls) { bottom: max(12px, env(safe-area-inset-bottom)); right: 10px; }
  .json-canvas-view :deep(.canvas-controls button) { width: 44px; height: 44px; }
}
</style>
