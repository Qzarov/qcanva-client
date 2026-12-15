// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { textDocuments } from '../api/client';
import { useI18n } from '../composables/useI18n';
import * as markdownViewer from '../documents/markdown-viewer';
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
  useRouter: () => ({ push, replace, beforeEach: vi.fn(() => () => {}) }),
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
  },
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
    attachTo: document.body,
    global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
  });
  await flushPromises();
  await wrapper.vm.$nextTick();
  return wrapper;
}

describe('TextDocumentView without Markdown source editor (B-070)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useI18n().setLocale('ru');
  });

  it('renders only the visual editor with no mode toggle and no source pane for owner or viewer', async () => {
    for (const role of ['owner', 'read'] as const) {
      const wrapper = await mountView(role);

      expect(wrapper.find('[data-text-doc-mode]').exists()).toBe(false);
      expect(wrapper.find('[data-text-doc-source-pane]').exists()).toBe(false);
      expect(wrapper.find('.text-doc-editor-pane').exists()).toBe(true);
      expect(textDocuments.getMarkdown).not.toHaveBeenCalled();

      wrapper.unmount();
    }
  });

  it('downloads markdown with frontmatter via getMarkdown', async () => {
    const downloadSpy = vi.spyOn(markdownViewer, 'downloadMarkdownBlob').mockImplementation(() => {});
    const wrapper = await mountView('owner');

    await wrapper.get('[data-text-doc-file-download]').trigger('click');
    await flushPromises();

    expect(textDocuments.getMarkdown).toHaveBeenCalledWith('doc-1');
    expect(downloadSpy).toHaveBeenCalledWith(SAMPLE_MD, 'Project notes');

    downloadSpy.mockRestore();
    wrapper.unmount();
  });
});
