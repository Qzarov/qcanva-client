<template>
  <section ref="pageRef" class="text-doc-page is-topbar-hidden" @scroll.passive="syncActiveOutlineHeading(editor)">
    <div class="text-doc-body">
      <TextDocumentOutline
        :is-desktop="outlineIsDesktop" :panel-open="outlinePanelOpen" :mobile-open="outlineMobileOpen"
        :resizing="outlineResizing" :width="outlineWidth" :labels="outlineLabels" :entries="outlineEntries"
        :visible-rows="outlineVisibleRows" :collapsed-sections="outlineCollapsedSections"
        :active-heading-id="activeOutlineHeadingId" :all-sections-collapsed="allOutlineSectionsCollapsed"
        :has-collapsible="hasCollapsibleOutline" @toggle-panel="toggleOutlinePanel" @close-mobile="closeOutlineMobile"
        @navigate="navigateFromOutline" @toggle-section="toggleOutlineSection" @toggle-all="toggleAllOutlineSections"
        @start-resize="startOutlineResize" @reset-width="resetOutlineWidth" @outline-link-hover="onOutlineLinkHover"
      />
      <main class="text-doc-editor-shell">
        <p v-if="reason" class="text-doc-external-notice" role="status">{{ reason }}</p>
        <article class="text-doc-paper" :class="{ readonly: !editable }" @click.self="editor.commands.focus('end')">
          <h1 v-if="model.doc.firstChild?.type.name !== 'heading' || model.doc.firstChild.attrs.level !== 1"
              class="text-doc-title-page-readonly">{{ initial.title }}</h1>
          <div class="text-doc-editor-pane"><EditorContent :editor="editor" /></div>
        </article>
      </main>
    </div>
    <TextDocumentBubbleMenu
      v-if="editable" :editor="editor" :should-show="showBubble" :tippy-options="tippyOptions"
      :link-editor-open="linkEditorOpen" v-model:link-input="linkInput"
      :mark-buttons="markButtons" :link-icon="LINK_ICON" :unlink-icon="UNLINK_ICON"
      @apply-mark="mark => editor.chain().focus(undefined, { scrollIntoView: false }).toggleMark(mark).run()"
      @open-link-editor="openLinkEditor" @remove-link="removeLink" @apply-link="applyLink"
      @close-link-editor="closeLinkEditor"
    />
  </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { Editor, EditorContent } from '@tiptap/vue-3';
import { getSchema } from '@tiptap/core';
import type { EditorState } from '@tiptap/pm/state';
import { applyEffectiveTheme } from '../../src/theme/theme';
import { useI18n } from '../../src/composables/useI18n';
import { useTextDocumentOutline } from '../../src/composables/useTextDocumentOutline';
import { useTextDocumentLinkEditor } from '../../src/composables/useTextDocumentLinkEditor';
import TextDocumentOutline from '../../src/components/TextDocumentOutline.vue';
import TextDocumentBubbleMenu from '../../src/components/TextDocumentBubbleMenu.vue';
import { BUBBLE_MARK_BUTTONS, LINK_ICON, UNLINK_ICON, shouldShowBubbleMenu } from '../../src/text-documents/bubble-menu';
import { documentExtensions, openMarkdown } from './markdown';

const { initial, port } = defineProps<{
  initial: { text: string; title: string; reason: string };
  port: MessagePort;
}>();
const { t } = useI18n();
const pageRef = ref<HTMLElement | null>(null);
const tick = ref(0);
const extensions = documentExtensions();
const model = openMarkdown(initial.text, getSchema(extensions));
const reason = initial.reason || (model.editable ? '' : 'Только просмотр. Чтобы сохранить разметку и свойства, редактируйте заметку в Obsidian.');
const editable = !reason;
let previous = initial.text;
function send() {
  if (!editable || editor.isDestroyed) return;
  const text = model.print(editor.state.doc);
  if (text === previous) return;
  port.postMessage({ type: 'edit', text });
  previous = text;
}
const editor = new Editor({
  extensions,
  content: model.doc.toJSON(),
  editable,
  editorProps: {
    handleDOMEvents: {
      paste(view, event) {
        event.preventDefault();
        const text = event.clipboardData?.getData('text/plain');
        if (text && editable) view.pasteText(text);
        return true;
      },
      drop(_view, event) {
        event.preventDefault();
        return true;
      },
    },
  },
  onUpdate: send,
  onTransaction: () => tick.value++,
});
const getEditor = () => editor;
const {
  outlineIsDesktop, outlineMobileOpen, outlinePanelOpen, outlineWidth, outlineResizing, outlineEntries,
  outlineVisibleRows, outlineCollapsedSections, activeOutlineHeadingId, outlineLabels,
  allOutlineSectionsCollapsed, hasCollapsibleOutline, toggleOutlinePanel, closeOutlineMobile, navigateFromOutline,
  toggleOutlineSection, toggleAllOutlineSections, startOutlineResize, resetOutlineWidth, onOutlineLinkHover,
  syncActiveOutlineHeading,
} = useTextDocumentOutline({ getEditor, pageRef, editorTransactionTick: tick, t });
const {
  linkEditorOpen, linkInput, openLinkEditor, closeLinkEditor, applyLink, removeLink,
} = useTextDocumentLinkEditor({
  getEditor,
  isMobileLayout: () => false,
  rejectedMessage: () => 'Проверьте адрес ссылки.',
  showToast: () => port.postMessage({ type: 'invalid-link' }),
});
const markButtons = BUBBLE_MARK_BUTTONS.filter(b => b.mark in editor.schema.marks)
  .map(button => ({ ...button, label: t(button.labelKey) }));
const tippyOptions = { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 100, offset: [0, 44] };
function showBubble({ from, to }: { from: number; to: number }) {
  const state: EditorState = editor.state;
  return linkEditorOpen.value || shouldShowBubbleMenu(state, from, to);
}
port.onmessage = ({ data }) => {
  if (data.type === 'theme') applyEffectiveTheme(document.documentElement, data.theme);
  if (data.type === 'flush') {
    send();
    port.postMessage({ type: 'flushed', token: data.token });
  }
};
onMounted(() => {
  port.postMessage({ type: 'ready', editable });
  syncActiveOutlineHeading(editor);
});
onBeforeUnmount(() => {
  send();
  closeLinkEditor();
  editor.destroy();
  port.postMessage({ type: 'released' });
});
</script>

<style>
html, body, #app { height: 100%; overflow: hidden; }
#app .text-doc-outline-panel { top: 0; max-height: 100dvh; }
#app .text-doc-page { overscroll-behavior: contain; }
@media (prefers-reduced-motion: no-preference) {
  #app .text-doc-paper { animation: qspace-document-in 150ms cubic-bezier(.23, 1, .32, 1); }
  @keyframes qspace-document-in { from { opacity: 0; transform: translateY(3px); } }
}
@media (prefers-reduced-motion: reduce) {
  #app *, #app *::before, #app *::after { transition-duration: 0s !important; animation-duration: 0s !important; }
}
</style>
