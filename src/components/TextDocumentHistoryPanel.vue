<template>
  <UiModal
    v-if="open"
    teleport
    class="html-history-panel text-doc-history-panel"
    backdrop-class="text-doc-history-backdrop"
    :label="labels.title"
    :body-scroll="false"
    tabindex="-1"
    @close="emit('close')"
  >
    <div class="text-doc-history-grid">
      <div class="html-history-list ui-modal-scroll">
        <div class="html-history-head">
          <strong>{{ labels.title }}</strong>
          <button class="btn-ghost btn-sm" @click="emit('close')">x</button>
        </div>
        <div v-if="loading" class="html-history-empty">{{ labels.loading }}</div>
        <button v-for="entry in items" :key="entry.id" class="html-history-item" :class="{ active: selected?.id === entry.id }" @click="emit('select', entry)">
          <span>{{ labels.revision }} {{ entry.revision }}</span>
          <small>{{ new Date(entry.createdAt).toLocaleString() }}</small>
        </button>
        <div v-if="!loading && !items.length" class="html-history-empty">{{ labels.empty }}</div>
      </div>
      <div class="html-history-preview">
        <div v-if="!selected" class="html-history-empty">{{ labels.select }}</div>
        <template v-else>
          <div class="html-history-preview-head">
            <div>
              <strong>{{ labels.revision }} {{ selected.revision }}</strong>
              <small>{{ selected.plainText || labels.snapshot }}</small>
            </div>
            <button v-if="canEdit" class="btn-ghost btn-sm" :disabled="restoring" @click="emit('restore')">
              {{ restoring ? labels.restoring : labels.restore }}
            </button>
          </div>
          <div class="text-doc-history-preview ui-modal-scroll" v-html="sanitizedHtml"></div>
        </template>
      </div>
    </div>
  </UiModal>
</template>

<script setup lang="ts">
import { computed, type PropType } from 'vue';
import DOMPurify from 'dompurify';
import {
  API_BASE,
  isDocumentAttachmentUrl,
  isResourceImageUrl,
  resolveDocumentImageUrl,
} from '../canvas/imageUrls';
import { isSafeMarkdownImageSrc } from '../documents/markdown-viewer';
import UiModal from './ui/UiModal.vue';

export type TextDocumentHistoryEntry = {
  id: string;
  revision: number;
  createdAt: string;
};

export type TextDocumentHistorySnapshot = {
  id?: string;
  revision: number;
  plainText?: string;
  html: string;
};

export type TextDocumentHistoryLabels = {
  title: string;
  loading: string;
  revision: string;
  empty: string;
  select: string;
  snapshot: string;
  restore: string;
  restoring: string;
};

const props = defineProps({
  open: { type: Boolean, required: true },
  loading: { type: Boolean, required: true },
  items: { type: Array as PropType<TextDocumentHistoryEntry[]>, required: true },
  selected: { type: Object as PropType<TextDocumentHistorySnapshot | null>, default: null },
  canEdit: { type: Boolean, required: true },
  restoring: { type: Boolean, required: true },
  labels: { type: Object as PropType<TextDocumentHistoryLabels>, required: true },
  documentId: { type: String, default: '' },
  imageToken: { type: String, default: '' },
});

function isExternalHttpUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  if (isResourceImageUrl(trimmed) || isDocumentAttachmentUrl(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null') {
      if (parsed.origin === window.location.origin) return false;
    }
    if (/^https?:\/\//i.test(API_BASE)) {
      const apiOrigin = new URL(API_BASE).origin;
      if (parsed.origin === apiOrigin) return false;
    }
    return true;
  } catch {
    return false;
  }
}

const sanitizedHtml = computed(() => {
  const raw = props.selected?.html ?? '';
  if (!raw) return '';
  if (!DOMPurify.isSupported || typeof document === 'undefined') return '';
  const fragment = DOMPurify.sanitize(raw, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: [
      'script', 'style', 'iframe', 'object', 'embed', 'form', 'input',
      'svg', 'math', 'noscript', 'template', 'link', 'meta', 'base',
    ],
    FORBID_ATTR: ['style', 'srcdoc', 'formaction'],
    RETURN_DOM_FRAGMENT: true,
  });
  const root = document.createElement('div');
  root.appendChild(fragment);
  for (const img of Array.from(root.querySelectorAll('img'))) {
    const rawSrc = img.getAttribute('src');
    if (rawSrc === null) continue;
    const allowed = isResourceImageUrl(rawSrc) || isDocumentAttachmentUrl(rawSrc) || isSafeMarkdownImageSrc(rawSrc);
    if (!allowed) {
      img.removeAttribute('src');
      img.removeAttribute('referrerpolicy');
      continue;
    }
    const mapped = resolveDocumentImageUrl(rawSrc, props.documentId, props.imageToken, {
      snapshotId: props.selected?.id ?? null,
    });
    if (!mapped) {
      img.removeAttribute('src');
      img.removeAttribute('referrerpolicy');
      continue;
    }
    img.setAttribute('src', mapped);
    if (isExternalHttpUrl(mapped)) {
      img.setAttribute('referrerpolicy', 'no-referrer');
    } else {
      img.removeAttribute('referrerpolicy');
    }
  }
  return root.innerHTML;
});

const emit = defineEmits<{
  (event: 'close'): void;
  (event: 'select', entry: TextDocumentHistoryEntry): void;
  (event: 'restore'): void;
}>();
</script>

<style scoped>
.text-doc-history-grid {
  display: grid;
  grid-template-columns: minmax(220px, 320px) minmax(0, 1fr);
  gap: 12px;
  flex: 1 1 auto;
  min-height: 0;
}
.text-doc-history-preview {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}
@media (max-width: 760px) {
  .text-doc-history-grid {
    grid-template-columns: 1fr;
  }
}
</style>

<style>
.ui-modal-backdrop.text-doc-history-backdrop {
  z-index: 320;
}
.ui-modal.html-history-panel.text-doc-history-panel {
  position: relative;
  inset: auto;
  z-index: 1;
  display: flex;
  flex-direction: column;
  width: min(1100px, 100%);
  height: min(760px, 85dvh);
  max-height: 85dvh;
  padding: 12px;
}
@media (max-width: 640px) {
  .ui-modal.html-history-panel.text-doc-history-panel {
    width: 100%;
    height: 88dvh;
    max-height: 88dvh;
    padding: 0 12px max(12px, env(safe-area-inset-bottom, 0px));
  }
}
</style>
