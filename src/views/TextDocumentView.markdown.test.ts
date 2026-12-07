// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, textDocuments } from '../api/client';
import { confirmDialog } from '../composables/appDialog';
import { useI18n } from '../composables/useI18n';
import TextDocumentView from './TextDocumentView.vue';

const push = vi.fn();
const replace = vi.fn();
const showToastMock = vi.hoisted(() => vi.fn());
const resyncMock = vi.hoisted(() => vi.fn());

const tiptapMock = vi.hoisted(() => ({
  editorRef: null as any,
}));

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { id: 'doc-1' }, fullPath: '/docs/doc-1', query: {} }),
  useRouter: () => ({ push, replace }),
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
    EditorContent: { props: ['editor'], template: '<div class="mock-editor" />' },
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
    putMarkdown: vi.fn(),
  },
}));

vi.mock('../composables/appDialog', () => ({
  confirmDialog: vi.fn(),
  confirmRestoreRevision: vi.fn(),
}));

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
    global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
  });
  await flushPromises();
  await wrapper.vm.$nextTick();
  return wrapper;
}

describe('TextDocumentView Markdown source mode', () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
});
