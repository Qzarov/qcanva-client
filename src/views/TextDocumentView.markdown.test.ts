// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, textDocuments } from '../api/client';
import { confirmDialog } from '../composables/appDialog';
import { useI18n } from '../composables/useI18n';
import * as markdownViewer from '../documents/markdown-viewer';
import TextDocumentView from './TextDocumentView.vue';

const push = vi.fn();
const replace = vi.fn();
const beforeEachGuards: Array<(to: any, from: any) => unknown> = [];
const unregisterGuardMock = vi.fn();
const beforeEachMock = vi.fn((guard: (to: any, from: any) => unknown) => {
  beforeEachGuards.push(guard);
  return () => {
    unregisterGuardMock();
    const idx = beforeEachGuards.indexOf(guard);
    if (idx >= 0) beforeEachGuards.splice(idx, 1);
  };
});
const showToastMock = vi.hoisted(() => vi.fn());
const resyncMock = vi.hoisted(() => vi.fn());

const tiptapMock = vi.hoisted(() => ({
  editorRef: null as any,
}));

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { id: 'doc-1' }, fullPath: '/docs/doc-1', query: {} }),
  useRouter: () => ({ push, replace, beforeEach: beforeEachMock }),
}));

vi.mock('@tiptap/vue-3', async () => {
  const vue = await vi.importActual<typeof import('vue')>('vue');
  tiptapMock.editorRef = vue.shallowRef({
    isActive: () => false,
    isEditable: true,
    isDestroyed: false,
    isFocused: false,
    can: () => ({ undo: () => false, redo: () => false }),
    chain: () => ({ focus: () => ({ undo: () => ({ run: vi.fn() }), redo: () => ({ run: vi.fn() }), run: vi.fn() }) }),
    commands: { blur: vi.fn() },
    state: { doc: { childCount: 1, forEach: () => {} }, selection: { anchor: 0, head: 0, empty: true } },
    setEditable: vi.fn(),
    destroy: vi.fn(),
  });
  return {
    EditorContent: { props: ['editor'], template: '<div class="mock-editor ProseMirror" />' },
    BubbleMenu: {
      props: ['editor', 'shouldShow', 'tippyOptions', 'pluginKey', 'updateDelay'],
      template: '<div class="mock-bubble-menu"><slot /></div>',
    },
    useEditor: () => tiptapMock.editorRef,
  };
});

vi.mock('@tiptap/starter-kit', () => ({ default: { configure: vi.fn(() => ({})) } }));
vi.mock('@tiptap/extension-underline', () => ({ default: {} }));
vi.mock('@tiptap/extension-link', () => ({ default: { configure: vi.fn(() => ({})) } }));
vi.mock('@tiptap/extension-task-list', () => ({ default: {} }));
vi.mock('@tiptap/extension-image', () => ({ default: { configure: vi.fn(() => ({})) } }));
vi.mock('@tiptap/extension-task-item', () => ({
  default: {
    extend: vi.fn(() => ({ configure: vi.fn(() => ({})) })),
    configure: vi.fn(() => ({})),
  },
}));
vi.mock('../text-documents/collaboration', () => ({ default: { configure: vi.fn(() => ({})) } }));
vi.mock('@tiptap/extension-collaboration-cursor', () => ({ default: { configure: vi.fn(() => ({})) } }));

vi.mock('../api/client', () => ({
  accessRequests: { create: vi.fn() },
  ApiError: class ApiError extends Error {
    status: number;
    body: any;
    constructor(status: number, message = 'API error', body: any = {}) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.body = body;
    }
  },
  auth: { resourcePasswordLogin: vi.fn() },
  getCurrentUser: vi.fn(() => ({ id: 'user-1', email: 'owner@example.com' })),
  isAuthenticated: vi.fn(() => true),
  setToken: vi.fn(),
  uploadImage: vi.fn(),
  textDocuments: {
    get: vi.fn(),
    permissions: vi.fn().mockResolvedValue([]),
    mentions: vi.fn().mockResolvedValue({ items: [] }),
    backlinks: vi.fn().mockResolvedValue({ items: [] }),
    getMarkdown: vi.fn(),
    exportDocument: vi.fn(),
    putMarkdown: vi.fn(),
  },
}));

vi.mock('../composables/appDialog', async () => {
  const actual = await vi.importActual<typeof import('../composables/appDialog')>('../composables/appDialog');
  return {
    ...actual,
    confirmDialog: vi.fn(),
    confirmRestoreRevision: vi.fn(),
  };
});

vi.mock('../composables/useTextDocumentSocket', async () => {
  const vue = await vi.importActual<typeof import('vue')>('vue');
  return {
    useTextDocumentSocket: () => ({
      connected: vue.ref(true),
      currentRevision: vue.ref(3),
      pendingUpdatesCount: vue.ref(0),
      connect: vi.fn(),
      disconnect: vi.fn(),
      sendUpdate: vi.fn(),
      sendAwareness: vi.fn(),
      onRemoteUpdate: vi.fn(),
      onRoomState: vi.fn(),
      resync: resyncMock,
      halt: vi.fn(),
      onReject: vi.fn(),
      onAck: vi.fn(),
      setRevision: vi.fn(),
      clearPendingUpdates: vi.fn(),
      probe: vi.fn(),
    }),
  };
});

vi.mock('../composables/useToast', () => ({
  useToast: () => ({ show: showToastMock }),
}));

const SAMPLE_MD = [
  '---',
  'aliases:',
  '  - Notes',
  'tags:',
  '  - project',
  'qspace_id: "doc-1"',
  '---',
  '',
  '# Heading',
  '',
  'Body paragraph.',
  '',
  '<!-- QSPACE-META',
  '{"version":1,"blocks":[]}',
  '-->',
].join('\n');

async function mountView(role: 'owner' | 'edit' | 'read' = 'owner') {
  vi.mocked(textDocuments.get).mockResolvedValue({
    document: {
      id: 'doc-1',
      title: 'Project notes',
      revision: 3,
      visibility: 'private',
      listedInPublic: false,
    },
    role,
  });
  vi.mocked(textDocuments.getMarkdown).mockResolvedValue({
    markdown: SAMPLE_MD,
    revision: 3,
    metaRevision: 1,
    title: 'Project notes',
    frontmatterYaml: 'aliases:\n  - Notes',
  });

  const wrapper = mount(TextDocumentView, {
    attachTo: document.body,
    global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
  });
  await flushPromises();
  await wrapper.vm.$nextTick();
  return wrapper;
}

describe('TextDocumentView Markdown source mode', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    beforeEachGuards.length = 0;
    useI18n().setLocale('ru');
  });

  it('switches to Исходник MD, loads GET /markdown with frontmatter, and keeps Save disabled while clean', async () => {
    const wrapper = await mountView('owner');

    const editorBtn = wrapper.find('[data-text-doc-mode="editor"]');
    const sourceBtn = wrapper.find('[data-text-doc-mode="source"]');
    expect(editorBtn.exists()).toBe(true);
    expect(sourceBtn.exists()).toBe(true);
    expect(editorBtn.attributes('aria-pressed')).toBe('true');
    expect(sourceBtn.attributes('aria-pressed')).toBe('false');

    await sourceBtn.trigger('click');
    await flushPromises();

    expect(textDocuments.getMarkdown).toHaveBeenCalledWith('doc-1');
    const textarea = wrapper.find('[data-text-doc-source-input]');
    expect(textarea.exists()).toBe(true);
    expect((textarea.element as HTMLTextAreaElement).value).toBe(SAMPLE_MD);
    expect((textarea.element as HTMLTextAreaElement).readOnly).toBe(false);

    const saveBtn = wrapper.find('[data-text-doc-source-save]');
    expect(saveBtn.exists()).toBe(true);
    expect((saveBtn.element as HTMLButtonElement).disabled).toBe(true);

    wrapper.unmount();
  });

  it('renders a readonly textarea without Save button or Ctrl+S saving for read-only viewers', async () => {
    const wrapper = await mountView('read');

    await wrapper.find('[data-text-doc-mode="source"]').trigger('click');
    await flushPromises();

    expect(textDocuments.getMarkdown).toHaveBeenCalledWith('doc-1');
    const textarea = wrapper.find('[data-text-doc-source-input]');
    expect(textarea.exists()).toBe(true);
    expect((textarea.element as HTMLTextAreaElement).value).toBe(SAMPLE_MD);
    expect((textarea.element as HTMLTextAreaElement).readOnly).toBe(true);
    expect(wrapper.find('[data-text-doc-source-save]').exists()).toBe(false);

    await textarea.trigger('keydown', { key: 's', code: 'KeyS', ctrlKey: true });
    await flushPromises();
    expect(textDocuments.putMarkdown).not.toHaveBeenCalled();

    wrapper.unmount();
  });

  it('saves via Save button and Ctrl+S (including Russian layout) using expectedRevision', async () => {
    const wrapper = await mountView('edit');
    vi.mocked(textDocuments.putMarkdown)
      .mockResolvedValueOnce({ revision: 4, metaRevision: 1, changed: true })
      .mockResolvedValueOnce({ revision: 5, metaRevision: 1, changed: true });

    await wrapper.find('[data-text-doc-mode="source"]').trigger('click');
    await flushPromises();

    const textarea = wrapper.find('[data-text-doc-source-input]');
    const updatedV1 = `${SAMPLE_MD}\n\nEdited line.`;
    await textarea.setValue(updatedV1);

    const saveBtn = wrapper.find('[data-text-doc-source-save]');
    expect((saveBtn.element as HTMLButtonElement).disabled).toBe(false);

    await saveBtn.trigger('click');
    await flushPromises();

    expect(textDocuments.putMarkdown).toHaveBeenNthCalledWith(1, 'doc-1', {
      markdown: updatedV1,
      expectedRevision: 3,
    });
    expect((saveBtn.element as HTMLButtonElement).disabled).toBe(true);

    const updatedV2 = `${updatedV1}\nSecond line.`;
    await textarea.setValue(updatedV2);
    // Russian keyboard layout: key === 'ы', code === 'KeyS'
    await textarea.trigger('keydown', { key: 'ы', code: 'KeyS', ctrlKey: true });
    await flushPromises();

    expect(textDocuments.putMarkdown).toHaveBeenNthCalledWith(2, 'doc-1', {
      markdown: updatedV2,
      expectedRevision: 4,
    });

    wrapper.unmount();
  });

  it('renders 409 revision_mismatch conflict banner with Reload, Overwrite, and visible follow-up errors', async () => {
    const wrapper = await mountView('owner');

    await wrapper.find('[data-text-doc-mode="source"]').trigger('click');
    await flushPromises();

    const textarea = wrapper.find('[data-text-doc-source-input]');
    const localDraft = `${SAMPLE_MD}\n\nLocal edit.`;
    await textarea.setValue(localDraft);

    vi.mocked(textDocuments.putMarkdown).mockRejectedValueOnce(
      new ApiError(409, 'Revision mismatch', {
        code: 'revision_mismatch',
        currentRevision: 7,
        currentMarkdown: `${SAMPLE_MD}\n\nRemote edit.`,
      }),
    );

    await wrapper.find('[data-text-doc-source-save]').trigger('click');
    await flushPromises();

    expect(wrapper.find('[data-text-doc-source-conflict]').exists()).toBe(true);
    expect(wrapper.find('[data-text-doc-source-conflict-reload]').exists()).toBe(true);
    expect(wrapper.find('[data-text-doc-source-conflict-overwrite]').exists()).toBe(true);

    // Follow-up error during Overwrite MUST render alongside conflict banner (never swallowed by v-else-if)
    vi.mocked(textDocuments.putMarkdown).mockRejectedValueOnce(new ApiError(500, 'Hub unreachable'));
    await wrapper.find('[data-text-doc-source-conflict-overwrite]').trigger('click');
    await flushPromises();

    expect(wrapper.find('[data-text-doc-source-conflict]').exists()).toBe(true);
    const errorEl = wrapper.find('[data-text-doc-source-action-error]');
    expect(errorEl.exists()).toBe(true);
    expect(errorEl.text()).toContain('Hub unreachable');

    // Retrying Overwrite sends markdown without stale expectedRevision
    vi.mocked(textDocuments.putMarkdown).mockResolvedValueOnce({ revision: 8, metaRevision: 1, changed: true });
    await wrapper.find('[data-text-doc-source-conflict-overwrite]').trigger('click');
    await flushPromises();

    expect(textDocuments.putMarkdown).toHaveBeenLastCalledWith('doc-1', {
      markdown: localDraft,
    });
    expect(wrapper.find('[data-text-doc-source-conflict]').exists()).toBe(false);
    expect(wrapper.find('[data-text-doc-source-action-error]').exists()).toBe(false);
    expect((wrapper.find('[data-text-doc-source-save]').element as HTMLButtonElement).disabled).toBe(true);

    // Trigger another 409 and verify Reload re-fetches getMarkdown and resets dirty state
    await textarea.setValue(`${localDraft}\nMore edits`);
    vi.mocked(textDocuments.putMarkdown).mockRejectedValueOnce(
      new ApiError(409, 'Revision mismatch', {
        code: 'revision_mismatch',
        currentRevision: 9,
        currentMarkdown: '# Server fresh',
      }),
    );
    await wrapper.find('[data-text-doc-source-save]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-text-doc-source-conflict]').exists()).toBe(true);

    vi.mocked(textDocuments.getMarkdown).mockResolvedValueOnce({
      markdown: '# Server fresh',
      revision: 9,
      metaRevision: 2,
      title: 'Project notes',
      frontmatterYaml: null,
    });
    await wrapper.find('[data-text-doc-source-conflict-reload]').trigger('click');
    await flushPromises();

    expect((wrapper.find('[data-text-doc-source-input]').element as HTMLTextAreaElement).value).toBe('# Server fresh');
    expect(wrapper.find('[data-text-doc-source-conflict]').exists()).toBe(false);
    expect((wrapper.find('[data-text-doc-source-save]').element as HTMLButtonElement).disabled).toBe(true);

    wrapper.unmount();
  });

  it('prompts confirmation when switching back to Редактор with unsaved source edits and never auto-saves', async () => {
    const wrapper = await mountView('owner');

    await wrapper.find('[data-text-doc-mode="source"]').trigger('click');
    await flushPromises();

    const textarea = wrapper.find('[data-text-doc-source-input]');
    await textarea.setValue('# Half typed...');

    // Cancel confirmation -> stays in source mode, keeps draft, does not save
    vi.mocked(confirmDialog).mockResolvedValueOnce(false);
    await wrapper.find('[data-text-doc-mode="editor"]').trigger('click');
    await flushPromises();

    expect(confirmDialog).toHaveBeenCalledTimes(1);
    expect(textDocuments.putMarkdown).not.toHaveBeenCalled();
    expect(wrapper.find('[data-text-doc-source-input]').exists()).toBe(true);
    expect((wrapper.find('[data-text-doc-source-input]').element as HTMLTextAreaElement).value).toBe('# Half typed...');

    // Confirm discard -> switches back to editor mode without saving
    vi.mocked(confirmDialog).mockResolvedValueOnce(true);
    await wrapper.find('[data-text-doc-mode="editor"]').trigger('click');
    await flushPromises();

    expect(confirmDialog).toHaveBeenCalledTimes(2);
    expect(textDocuments.putMarkdown).not.toHaveBeenCalled();
    expect(wrapper.find('[data-text-doc-source-input]').exists()).toBe(false);
    expect(wrapper.find('[data-text-doc-mode="editor"]').attributes('aria-pressed')).toBe('true');

    wrapper.unmount();
  });

  it('resyncs editor state when switching back after a saved Markdown edit if Yjs revision lags', async () => {
    const wrapper = await mountView('owner');
    vi.mocked(textDocuments.putMarkdown).mockResolvedValueOnce({ revision: 4, metaRevision: 1, changed: true });

    await wrapper.find('[data-text-doc-mode="source"]').trigger('click');
    await flushPromises();

    await wrapper.find('[data-text-doc-source-input]').setValue(`${SAMPLE_MD}\nUpdated.`);
    await wrapper.find('[data-text-doc-source-save]').trigger('click');
    await flushPromises();

    await wrapper.find('[data-text-doc-mode="editor"]').trigger('click');
    await flushPromises();

    expect(confirmDialog).not.toHaveBeenCalled();
    expect(resyncMock).toHaveBeenCalled();

    wrapper.unmount();
  });

  it('shows load error with retry action when GET /markdown fails', async () => {
    const wrapper = await mountView('owner');
    vi.mocked(textDocuments.getMarkdown)
      .mockRejectedValueOnce(new ApiError(502, 'Gateway error'))
      .mockResolvedValueOnce({
        markdown: SAMPLE_MD,
        revision: 3,
        metaRevision: 1,
        title: 'Project notes',
        frontmatterYaml: null,
      });

    await wrapper.find('[data-text-doc-mode="source"]').trigger('click');
    await flushPromises();

    expect(wrapper.find('[data-text-doc-source-error]').exists()).toBe(true);
    expect(wrapper.find('[data-text-doc-source-error]').text()).toContain('Gateway error');

    await wrapper.find('[data-text-doc-source-retry]').trigger('click');
    await flushPromises();

    expect(wrapper.find('[data-text-doc-source-error]').exists()).toBe(false);
    expect((wrapper.find('[data-text-doc-source-input]').element as HTMLTextAreaElement).value).toBe(SAMPLE_MD);

    wrapper.unmount();
  });

  it('preserves dirty state if user keeps typing while putMarkdown is in flight', async () => {
    const wrapper = await mountView('owner');
    let resolveSave!: (value: { revision: number; metaRevision: number; changed: boolean }) => void;
    vi.mocked(textDocuments.putMarkdown).mockImplementationOnce(
      () => new Promise((resolve) => { resolveSave = resolve; }),
    );

    await wrapper.find('[data-text-doc-mode="source"]').trigger('click');
    await flushPromises();

    const textarea = wrapper.find('[data-text-doc-source-input]');
    const v1 = `${SAMPLE_MD}\nVersion 1`;
    await textarea.setValue(v1);

    await wrapper.find('[data-text-doc-source-save]').trigger('click');
    await wrapper.vm.$nextTick();

    // User keeps typing before the in-flight PUT resolves
    const v2 = `${v1} + extra`;
    await textarea.setValue(v2);

    resolveSave({ revision: 4, metaRevision: 1, changed: true });
    await flushPromises();

    expect(textDocuments.putMarkdown).toHaveBeenCalledWith('doc-1', {
      markdown: v1,
      expectedRevision: 3,
    });
    expect((wrapper.vm as any).isSourceDirty).toBe(true);
    expect((wrapper.find('[data-text-doc-source-save]').element as HTMLButtonElement).disabled).toBe(false);

    wrapper.unmount();
  });

  it('blocks mode switching while saveMarkdownSource is in flight', async () => {
    const wrapper = await mountView('owner');
    let resolveSave!: (value: { revision: number; metaRevision: number; changed: boolean }) => void;
    vi.mocked(textDocuments.putMarkdown).mockImplementationOnce(
      () => new Promise((resolve) => { resolveSave = resolve; }),
    );

    await wrapper.find('[data-text-doc-mode="source"]').trigger('click');
    await flushPromises();

    await wrapper.find('[data-text-doc-source-input]').setValue(`${SAMPLE_MD}\nSaving...`);
    await wrapper.find('[data-text-doc-source-save]').trigger('click');
    await wrapper.vm.$nextTick();

    const editorBtn = wrapper.find('[data-text-doc-mode="editor"]');
    const sourceBtn = wrapper.find('[data-text-doc-mode="source"]');
    expect((editorBtn.element as HTMLButtonElement).disabled).toBe(true);
    expect((sourceBtn.element as HTMLButtonElement).disabled).toBe(true);

    // Direct call while saving must also be ignored without prompting confirmDialog
    await (wrapper.vm as any).setViewMode('editor');
    expect(confirmDialog).not.toHaveBeenCalled();
    expect(wrapper.find('[data-text-doc-source-input]').exists()).toBe(true);

    resolveSave({ revision: 4, metaRevision: 1, changed: true });
    await flushPromises();

    expect((editorBtn.element as HTMLButtonElement).disabled).toBe(false);
    expect((sourceBtn.element as HTMLButtonElement).disabled).toBe(false);

    wrapper.unmount();
  });

  it('resyncs editor when returning from source mode after conflict Reload advanced revision', async () => {
    const wrapper = await mountView('owner');

    await wrapper.find('[data-text-doc-mode="source"]').trigger('click');
    await flushPromises();

    await wrapper.find('[data-text-doc-source-input]').setValue(`${SAMPLE_MD}\nConflict draft`);
    vi.mocked(textDocuments.putMarkdown).mockRejectedValueOnce(
      new ApiError(409, 'Revision mismatch', {
        code: 'revision_mismatch',
        currentRevision: 7,
        currentMarkdown: '# Server rev 7',
      }),
    );
    await wrapper.find('[data-text-doc-source-save]').trigger('click');
    await flushPromises();

    vi.mocked(textDocuments.getMarkdown).mockResolvedValueOnce({
      markdown: '# Server rev 7',
      revision: 7,
      metaRevision: 2,
      title: 'Project notes',
      frontmatterYaml: null,
    });
    await wrapper.find('[data-text-doc-source-conflict-reload]').trigger('click');
    await flushPromises();

    resyncMock.mockClear();
    await wrapper.find('[data-text-doc-mode="editor"]').trigger('click');
    await flushPromises();

    expect(resyncMock).toHaveBeenCalledTimes(1);

    wrapper.unmount();
  });

  it('ignores AltGr+S and Ctrl+Shift+S, but saves on Ctrl+S dispatched on window', async () => {
    const wrapper = await mountView('owner');
    vi.mocked(textDocuments.putMarkdown).mockResolvedValueOnce({ revision: 4, metaRevision: 1, changed: true });

    await wrapper.find('[data-text-doc-mode="source"]').trigger('click');
    await flushPromises();

    await wrapper.find('[data-text-doc-source-input]').setValue(`${SAMPLE_MD}\nWindow save`);

    const altGrEvent = new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true, altKey: true, cancelable: true });
    window.dispatchEvent(altGrEvent);
    expect(altGrEvent.defaultPrevented).toBe(false);

    const ctrlShiftEvent = new KeyboardEvent('keydown', { key: 'S', code: 'KeyS', ctrlKey: true, shiftKey: true, cancelable: true });
    window.dispatchEvent(ctrlShiftEvent);
    expect(ctrlShiftEvent.defaultPrevented).toBe(false);
    expect(textDocuments.putMarkdown).not.toHaveBeenCalled();

    const saveEvent = new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true, cancelable: true });
    window.dispatchEvent(saveEvent);
    await flushPromises();

    expect(saveEvent.defaultPrevented).toBe(true);
    expect(textDocuments.putMarkdown).toHaveBeenCalledTimes(1);

    wrapper.unmount();
  });

  it('guards SPA navigation via router.beforeEach when source has unsaved edits', async () => {
    const wrapper = await mountView('owner');
    expect(beforeEachGuards.length).toBe(1);
    const guard = beforeEachGuards[0]!;

    await wrapper.find('[data-text-doc-mode="source"]').trigger('click');
    await flushPromises();

    // Clean source allows navigation without confirmDialog
    await expect(guard({ name: 'dashboard', params: {} }, { name: 'text-document', params: { id: 'doc-1' } })).resolves.toBe(true);
    expect(confirmDialog).not.toHaveBeenCalled();

    await wrapper.find('[data-text-doc-source-input]').setValue(`${SAMPLE_MD}\nUnsaved leave`);

    // Cancel confirmation blocks navigation
    vi.mocked(confirmDialog).mockResolvedValueOnce(false);
    await expect(guard({ name: 'dashboard', params: {} }, { name: 'text-document', params: { id: 'doc-1' } })).resolves.toBe(false);
    expect(confirmDialog).toHaveBeenCalledTimes(1);

    // Confirming allows navigation
    vi.mocked(confirmDialog).mockResolvedValueOnce(true);
    await expect(guard({ name: 'dashboard', params: {} }, { name: 'text-document', params: { id: 'doc-1' } })).resolves.toBe(true);
    expect(confirmDialog).toHaveBeenCalledTimes(2);

    wrapper.unmount();
    expect(unregisterGuardMock).toHaveBeenCalledTimes(1);
  });

  it('keeps --text-doc-table-bleed intact in source mode, recalculates on editor return, and reloads mention resolutions', async () => {
    const wrapper = await mountView('owner');
    const vm = wrapper.vm as any;

    const bodyEl = vm.docBodyRef as HTMLElement;
    const paperEl = vm.docPaperRef as HTMLElement;
    const proseEl = paperEl.querySelector('.ProseMirror') as HTMLElement;
    expect(bodyEl).toBeTruthy();
    expect(paperEl).toBeTruthy();
    expect(proseEl).toBeTruthy();

    let visibleColumnRight = 900;
    vi.spyOn(bodyEl, 'getBoundingClientRect').mockReturnValue({
      left: 0, right: 1200, top: 0, bottom: 800, width: 1200, height: 800, x: 0, y: 0, toJSON: () => ({}),
    } as DOMRect);
    vi.spyOn(proseEl, 'getBoundingClientRect').mockImplementation(() => {
      const right = vm.viewMode === 'editor' ? visibleColumnRight : 0;
      return {
        left: 0, right, top: 0, bottom: right ? 600 : 0, width: right, height: right ? 600 : 0, x: 0, y: 0, toJSON: () => ({}),
      } as DOMRect;
    });

    // Establish baseline bleed in editor mode (1200 - 900 - 32 = 268px)
    vm.toggleOutlinePanel();
    await wrapper.vm.$nextTick();
    await flushPromises();
    expect(paperEl.style.getPropertyValue('--text-doc-table-bleed')).toBe('268px');

    // Switch to source mode, save an edit mentioning another doc, and toggle fullscreen while hidden
    vi.mocked(textDocuments.mentions).mockClear();
    vi.mocked(textDocuments.putMarkdown).mockResolvedValueOnce({ revision: 4, metaRevision: 1, changed: true });

    await wrapper.find('[data-text-doc-mode="source"]').trigger('click');
    await flushPromises();

    // Toggling fullscreen while in source mode must NOT overwrite bleed with bogus rect.right === 0 (1168px)
    vm.fullscreenDoc = true;
    await wrapper.vm.$nextTick();
    await flushPromises();
    expect(paperEl.style.getPropertyValue('--text-doc-table-bleed')).toBe('268px');

    // Save a newly typed mention in source mode
    await wrapper.find('[data-text-doc-source-input]').setValue(`${SAMPLE_MD}\n\nSee @[Target](doc:doc-2)`);
    await wrapper.find('[data-text-doc-source-save]').trigger('click');
    await flushPromises();

    // Return to editor mode with wider fullscreen column (1200 - 1000 - 32 = 168px)
    visibleColumnRight = 1000;
    await wrapper.find('[data-text-doc-mode="editor"]').trigger('click');
    await wrapper.vm.$nextTick();
    await flushPromises();

    expect(paperEl.style.getPropertyValue('--text-doc-table-bleed')).toBe('168px');
    expect(resyncMock).toHaveBeenCalled();
    expect(textDocuments.mentions).toHaveBeenCalledWith('doc-1');

    wrapper.unmount();
  });

  it('does not trigger Ctrl+S save while discard confirmDialog is open', async () => {
    const wrapper = await mountView('owner');

    await wrapper.find('[data-text-doc-mode="source"]').trigger('click');
    await flushPromises();

    await wrapper.find('[data-text-doc-source-input]').setValue(`${SAMPLE_MD}\nUnsaved edit`);

    let resolveConfirm!: (value: boolean) => void;
    vi.mocked(confirmDialog).mockImplementationOnce(
      () => new Promise<boolean>((resolve) => { resolveConfirm = resolve; }),
    );

    // Clicking Editor opens discard confirmDialog and keeps it pending
    const switchPromise = wrapper.find('[data-text-doc-mode="editor"]').trigger('click');
    await wrapper.vm.$nextTick();
    expect(confirmDialog).toHaveBeenCalledTimes(1);

    // Ctrl+S while confirmDialog is open must NOT call putMarkdown or hijack keydown
    const blockedEvent = new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true, cancelable: true });
    window.dispatchEvent(blockedEvent);
    await flushPromises();

    expect(blockedEvent.defaultPrevented).toBe(false);
    expect(textDocuments.putMarkdown).not.toHaveBeenCalled();

    // Cancel dialog -> Ctrl+S works again
    resolveConfirm(false);
    await switchPromise;
    await flushPromises();

    vi.mocked(textDocuments.putMarkdown).mockResolvedValueOnce({ revision: 4, metaRevision: 1, changed: true });
    const saveEvent = new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true, cancelable: true });
    window.dispatchEvent(saveEvent);
    await flushPromises();

    expect(saveEvent.defaultPrevented).toBe(true);
    expect(textDocuments.putMarkdown).toHaveBeenCalledTimes(1);

    wrapper.unmount();
  });

  it('survives tippy reparenting BubbleMenu nodes into document.body across editor <-> source toggles without Vue errors', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wrapper = await mountView('owner');

    try {
      const bubblesBefore = wrapper.findAll('.mock-bubble-menu');
      expect(bubblesBefore.length).toBe(2);
      const firstEl = bubblesBefore[0]!.element;
      const secondEl = bubblesBefore[1]!.element;

      // Simulate tippy.js reparenting BubbleMenu elements into document.body
      document.body.appendChild(firstEl);
      document.body.appendChild(secondEl);

      // Switch editor -> source: nodes are not torn down by v-if
      await wrapper.find('[data-text-doc-mode="source"]').trigger('click');
      await flushPromises();
      expect(document.body.contains(firstEl)).toBe(true);
      expect(document.body.contains(secondEl)).toBe(true);

      // Switch source -> editor (no insertBefore / reparent crash)
      await wrapper.find('[data-text-doc-mode="editor"]').trigger('click');
      await flushPromises();
      expect(document.body.contains(firstEl)).toBe(true);
      expect(document.body.contains(secondEl)).toBe(true);
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      wrapper.unmount();
      firstElCleanup(document.body);
      errorSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  afterEach(() => { vi.unstubAllEnvs(); });
  it('keeps the existing download label by default', async () => {
    vi.stubEnv('VITE_QSPACE_DOCUMENT_EXPORT_ENABLED', undefined);
    vi.stubEnv('VITE_QSPACE_MARKDOWN_META_ENABLED', undefined);
    const wrapper = await mountView();
    const button = wrapper.get('[data-text-doc-file-download]');
    expect(button.text()).not.toContain('.md');
    expect(button.attributes('aria-label')).toBe('Скачать');
    wrapper.unmount();
  });

  it.each(['pdf', 'html'] as const)('exports %s for a reader using the selected format', async format => {
    vi.stubEnv('VITE_QSPACE_DOCUMENT_EXPORT_ENABLED', '1');
    const wrapper = await mountView('read');
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const create = vi.fn(() => 'blob:example');
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = create;
      static revokeObjectURL = vi.fn();
    });
    try {
      const blob = new Blob(['document']);
      vi.mocked(textDocuments.exportDocument).mockResolvedValueOnce({ blob, revision: 3 });
      await wrapper.get('[data-text-doc-file-download]').trigger('click');
      const options = wrapper.findAll('.text-doc-export-list button');
      expect(options).toHaveLength(3);
      await options[format === 'pdf' ? 1 : 2]!.trigger('click');
      await flushPromises();
      expect(textDocuments.exportDocument).toHaveBeenCalledWith('doc-1', format, expect.anything());
      expect(create).toHaveBeenCalledWith(blob);
      expect((download.mock.contexts[0] as HTMLAnchorElement)?.download).toBe('Project notes.' + format);
      expect(wrapper.find('.text-doc-export-list').exists()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
      download.mockRestore();
      wrapper.unmount();
    }
  });

  it('blocks PDF when edits are pending and discards stale HTML responses', async () => {
    vi.stubEnv('VITE_QSPACE_DOCUMENT_EXPORT_ENABLED', '1');
    const wrapper = await mountView();
    wrapper.vm.pendingUpdatesCount = 1;
    await wrapper.vm.exportDocument('pdf');
    expect(textDocuments.exportDocument).not.toHaveBeenCalled();
    wrapper.vm.pendingUpdatesCount = 0;
    wrapper.vm.currentRevision = 5;
    vi.mocked(textDocuments.exportDocument).mockResolvedValueOnce({ blob: new Blob(['stale']), revision: 4 });
    await wrapper.vm.exportDocument('html');
    expect(textDocuments.exportDocument).toHaveBeenCalledTimes(1);
    expect(showToastMock).toHaveBeenCalledWith(expect.stringContaining('синхронизации'), 'info');
    expect(wrapper.vm.exportingDocument).toBe(false);
    wrapper.unmount();
  });

  it.each([[undefined, '1'], ['1', undefined], ['1', '1']])('warns for pending edits with export %s and metadata %s', async (menu, meta) => {
    vi.stubEnv('VITE_QSPACE_DOCUMENT_EXPORT_ENABLED', menu);
    vi.stubEnv('VITE_QSPACE_MARKDOWN_META_ENABLED', meta);
    const wrapper = await mountView();
    wrapper.vm.pendingUpdatesCount = 1;
    await wrapper.get('[data-text-doc-file-download]').trigger('click');
    if (menu) await wrapper.get('.text-doc-export-list button').trigger('click');
    expect(textDocuments.getMarkdown).not.toHaveBeenCalled();
    expect(showToastMock).toHaveBeenCalledWith(expect.stringContaining('синхронизации'), 'info');
    wrapper.unmount();
  });

  it('downloads markdown with frontmatter via getMarkdown', async () => {
    vi.stubEnv('VITE_QSPACE_DOCUMENT_EXPORT_ENABLED', undefined);
    vi.stubEnv('VITE_QSPACE_MARKDOWN_META_ENABLED', '1');
    const downloadSpy = vi.spyOn(markdownViewer, 'downloadMarkdownBlob').mockImplementation(() => {});
    const wrapper = await mountView('owner');

    const button = wrapper.get('[data-text-doc-file-download]');
    expect(button.text()).toContain('.md');
    expect(button.attributes('aria-label')).toBe('Экспорт в Markdown (.md)');
    await button.trigger('click');
    await flushPromises();

    expect(textDocuments.getMarkdown).toHaveBeenCalledWith('doc-1');
    expect(downloadSpy).toHaveBeenCalledWith(SAMPLE_MD, 'Project notes');

    downloadSpy.mockRestore();
    wrapper.unmount();
  });

  it('keeps BubbleMenu instances mounted across editor <-> source toggles, blurs editor, and suppresses shouldShow in source mode', async () => {
    const wrapper = await mountView('owner');
    const vm = wrapper.vm as any;

    const initialMenus = wrapper.findAll('.mock-bubble-menu');
    expect(initialMenus).toHaveLength(2);
    const initialNodes = initialMenus.map((m) => m.element);

    const fakeTableEditor = { isActive: (name: string) => name === 'table' };
    const fakeSelectionState = {
      selection: {
        empty: false,
      },
      doc: {
        textBetween: () => 'selected text',
        resolve: () => ({
          depth: 1,
          node: () => ({ type: { spec: { code: false } } }),
          marks: () => [],
        }),
      },
    };

    expect(vm.tableMenuShouldShow({ editor: fakeTableEditor })).toBe(true);
    expect(vm.bubbleShouldShow({ state: fakeSelectionState, from: 1, to: 10 })).toBe(true);

    // Switch editor -> source: blur called, BubbleMenus stay mounted (same DOM nodes), shouldShow returns false
    await wrapper.find('[data-text-doc-mode="source"]').trigger('click');
    await flushPromises();

    expect(tiptapMock.editorRef.value.commands.blur).toHaveBeenCalled();
    const sourceMenus = wrapper.findAll('.mock-bubble-menu');
    expect(sourceMenus).toHaveLength(2);
    expect(sourceMenus.map((m) => m.element)).toEqual(initialNodes);
    expect(vm.bubbleShouldShow({ state: fakeSelectionState, from: 1, to: 10 })).toBe(false);
    expect(vm.tableMenuShouldShow({ editor: fakeTableEditor })).toBe(false);

    // Switch source -> editor: BubbleMenus still same mounted DOM nodes, shouldShow active again
    await wrapper.find('[data-text-doc-mode="editor"]').trigger('click');
    await flushPromises();

    const restoredMenus = wrapper.findAll('.mock-bubble-menu');
    expect(restoredMenus).toHaveLength(2);
    expect(restoredMenus.map((m) => m.element)).toEqual(initialNodes);
    expect(vm.bubbleShouldShow({ state: fakeSelectionState, from: 1, to: 10 })).toBe(true);
    expect(vm.tableMenuShouldShow({ editor: fakeTableEditor })).toBe(true);

    wrapper.unmount();
  });

  it('transparently retries once on no-op 409 revision_mismatch when currentMarkdown matches saved baseline, but shows conflict banner on real divergence', async () => {
    const wrapper = await mountView('owner');

    await wrapper.find('[data-text-doc-mode="source"]').trigger('click');
    await flushPromises();

    const textarea = wrapper.find('[data-text-doc-source-input]');
    const draftV1 = `${SAMPLE_MD}\n\nLocal addition.`;
    await textarea.setValue(draftV1);

    // (a) No-op 409: server bumped revision 3 -> 4 with byte-identical Markdown
    vi.mocked(textDocuments.putMarkdown)
      .mockRejectedValueOnce(
        new ApiError(409, 'Revision mismatch', {
          code: 'revision_mismatch',
          currentRevision: 4,
          currentMarkdown: SAMPLE_MD,
        }),
      )
      .mockResolvedValueOnce({ revision: 5, metaRevision: 1, changed: true });

    await wrapper.find('[data-text-doc-source-save]').trigger('click');
    await flushPromises();

    expect(textDocuments.putMarkdown).toHaveBeenCalledTimes(2);
    expect(textDocuments.putMarkdown).toHaveBeenNthCalledWith(1, 'doc-1', {
      markdown: draftV1,
      expectedRevision: 3,
    });
    expect(textDocuments.putMarkdown).toHaveBeenNthCalledWith(2, 'doc-1', {
      markdown: draftV1,
      expectedRevision: 4,
    });
    expect(wrapper.find('[data-text-doc-source-conflict]').exists()).toBe(false);
    expect((wrapper.find('[data-text-doc-source-save]').element as HTMLButtonElement).disabled).toBe(true);

    // (b) Real 409: server Markdown actually diverged -> no retry, shows conflict banner
    vi.mocked(textDocuments.putMarkdown).mockClear();
    const draftV2 = `${draftV1}\nAnother edit.`;
    await textarea.setValue(draftV2);
    vi.mocked(textDocuments.putMarkdown).mockRejectedValueOnce(
      new ApiError(409, 'Revision mismatch', {
        code: 'revision_mismatch',
        currentRevision: 6,
        currentMarkdown: `${draftV1}\nRemote collaborator line.`,
      }),
    );

    await wrapper.find('[data-text-doc-source-save]').trigger('click');
    await flushPromises();

    expect(textDocuments.putMarkdown).toHaveBeenCalledTimes(1);
    expect(textDocuments.putMarkdown).toHaveBeenCalledWith('doc-1', {
      markdown: draftV2,
      expectedRevision: 5,
    });
    expect(wrapper.find('[data-text-doc-source-conflict]').exists()).toBe(true);

    wrapper.unmount();
  });
});

function firstElCleanup(root: HTMLElement) {
  root.querySelectorAll('.mock-bubble-menu').forEach((el) => el.remove());
}
