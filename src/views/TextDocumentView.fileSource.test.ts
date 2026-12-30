// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { textDocuments } from '../api/client';
import { driveApi } from '../api/drive';
import { useI18n } from '../composables/useI18n';
import {
  clearMarkdownFileSourcesForTests,
  encodeFileSourceKey,
  registerMarkdownFileSource,
  type MarkdownViewerItem,
} from '../composables/useMarkdownFileSource';
import { yandexDisk } from '../api/yandexDisk';
import { markResourceOpened } from '../composables/useRecentResource';
import TextDocumentView from './TextDocumentView.vue';

const push = vi.fn();
const replace = vi.fn();
const beforeEachGuards: Array<(to: any, from: any) => unknown> = [];
const showToastMock = vi.hoisted(() => vi.fn());
const socketConnectMock = vi.hoisted(() => vi.fn());
const socketSendUpdateMock = vi.hoisted(() => vi.fn());

const routeState = reactive({
  name: 'markdown-file' as string,
  params: { key: 'drive-file:md-1' } as Record<string, string>,
  fullPath: '/docs/file/drive-file%3Amd-1',
  query: {} as Record<string, string>,
});

const tiptapMock = vi.hoisted(() => ({
  editorRef: null as any,
  setContent: vi.fn(),
  setEditable: vi.fn(),
  destroy: vi.fn(),
}));

vi.mock('vue-router', () => ({
  useRoute: () => routeState,
  useRouter: () => ({
    push,
    replace,
    beforeEach: (guard: (to: any, from: any) => unknown) => {
      beforeEachGuards.push(guard);
      return () => {
        const idx = beforeEachGuards.indexOf(guard);
        if (idx >= 0) beforeEachGuards.splice(idx, 1);
      };
    },
  }),
}));

vi.mock('@tiptap/vue-3', async () => {
  const vue = await vi.importActual<typeof import('vue')>('vue');
  tiptapMock.editorRef = vue.shallowRef({
    isActive: () => false,
    isEditable: false,
    isDestroyed: false,
    isFocused: false,
    can: () => ({ undo: () => false, redo: () => false }),
    chain: () => ({ focus: () => ({ undo: () => ({ run: vi.fn() }), redo: () => ({ run: vi.fn() }), run: vi.fn() }) }),
    commands: {
      blur: vi.fn(),
      setContent: tiptapMock.setContent,
    },
    state: { doc: { childCount: 1, forEach: () => {}, descendants: () => {} }, selection: { anchor: 0, head: 0, empty: true } },
    setEditable: tiptapMock.setEditable,
    destroy: tiptapMock.destroy,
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
  API_BASE: '/api',
  accessRequests: { create: vi.fn() },
  ApiError: class ApiError extends Error {
    status: number;
    body: any;
    constructor(status: number, message = 'API error', body: any = {}) {
      super(message);
      this.status = status;
      this.body = body;
    }
  },
  auth: { resourcePasswordLogin: vi.fn() },
  getAccessToken: vi.fn(() => 'tok'),
  getCurrentUser: vi.fn(() => ({ id: 'user-1', email: 'owner@example.com' })),
  isAuthenticated: vi.fn(() => true),
  onAuthCleared: vi.fn(() => () => {}),
  request: vi.fn(),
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

vi.mock('../api/yandexDisk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/yandexDisk')>();
  return { ...actual, yandexDisk: { ...actual.yandexDisk, downloadLink: vi.fn() } };
});

vi.mock('../api/drive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/drive')>();
  return {
    ...actual,
    downloadDriveFile: vi.fn().mockResolvedValue('http://localhost:3001/api/drive/files/md-1?token=t'),
    driveApi: {
      ...actual.driveApi,
      getFileMeta: vi.fn(),
      getDownloadLink: vi.fn(),
    },
  };
});

vi.mock('../composables/useRecentResource', () => ({
  markResourceOpened: vi.fn(),
}));

vi.mock('../composables/useTextDocumentSocket', async () => {
  const vue = await vi.importActual<typeof import('vue')>('vue');
  return {
    useTextDocumentSocket: () => ({
      connected: vue.ref(false),
      currentRevision: vue.ref(0),
      pendingUpdatesCount: vue.ref(0),
      connect: socketConnectMock,
      disconnect: vi.fn(),
      sendUpdate: socketSendUpdateMock,
      sendAwareness: vi.fn(),
      onRemoteUpdate: vi.fn(),
      onRoomState: vi.fn(),
      resync: vi.fn(),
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

async function mountFileView(item?: MarkdownViewerItem, keyOverride?: string) {
  const key = item ? registerMarkdownFileSource(item) : (keyOverride ?? 'unknown:missing');
  routeState.name = 'markdown-file';
  const encoded = encodeFileSourceKey(key);
  routeState.params = { key: encoded };
  routeState.fullPath = `/docs/file/${encoded}`;
  routeState.query = {};

  const wrapper = mount(TextDocumentView, {
    attachTo: document.body,
    global: { stubs: { RouterLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' } } },
  });
  await flushPromises();
  await wrapper.vm.$nextTick();
  return wrapper;
}

describe('TextDocumentView file mode (markdown-file)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    beforeEachGuards.length = 0;
    clearMarkdownFileSourcesForTests();
    useI18n().setLocale('ru');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads markdown without connecting socket or hub document endpoints, strips .md title, keeps rich editor read-only, and hides hub chrome', async () => {
    const loadText = vi.fn().mockResolvedValue('# Введение\n\nТекст документа с **форматированием**.');
    const wrapper = await mountFileView({
      key: 'drive-file:md-1',
      name: 'Архитектура Q Space.md',
      loadText,
      download: vi.fn(),
    });

    expect(loadText).toHaveBeenCalledTimes(1);
    expect(wrapper.get('.text-doc-title-page-readonly').text()).toBe('Архитектура Q Space');
    expect(document.title).toBe('Архитектура Q Space · QCanva');

    // No hub document calls or socket connection
    expect(textDocuments.get).not.toHaveBeenCalled();
    expect(textDocuments.backlinks).not.toHaveBeenCalled();
    expect(textDocuments.permissions).not.toHaveBeenCalled();
    expect(textDocuments.mentions).not.toHaveBeenCalled();
    expect(markResourceOpened).not.toHaveBeenCalled();
    expect(socketConnectMock).not.toHaveBeenCalled();
    expect(socketSendUpdateMock).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();

    // Rich editor populated via marked and stays read-only
    expect(tiptapMock.setContent).toHaveBeenCalledWith(expect.stringContaining('<strong>форматированием</strong>'), false);
    expect(tiptapMock.setEditable).toHaveBeenCalledWith(false);
    expect(tiptapMock.setEditable).not.toHaveBeenCalledWith(true);

    // Hub-only chrome and source mode UI hidden; back, download, outline/fullscreen kept
    expect(wrapper.find('.text-doc-title-page-input').exists()).toBe(false);
    expect(wrapper.find('.text-doc-access-btn').exists()).toBe(false);
    expect(wrapper.find('.text-doc-history-btn').exists()).toBe(false);
    expect(wrapper.find('.text-doc-sync').exists()).toBe(false);
    expect(wrapper.find('.text-doc-backlinks').exists()).toBe(false);
    expect(wrapper.find('header .back-btn').exists()).toBe(true);
    expect(wrapper.find('[data-text-doc-mode]').exists()).toBe(false);
    expect(wrapper.find('[data-text-doc-source-pane]').exists()).toBe(false);
    expect(wrapper.find('[data-text-doc-file-download]').exists()).toBe(true);

    wrapper.unmount();
  });

  it('renders file mode with a Yandex source as read-only with no mode toggle, no source pane, and no save capability', async () => {
    const source: MarkdownViewerItem = {
      key: 'yandex:/notes.md',
      name: 'notes.md',
      loadText: vi.fn().mockResolvedValue('# Yandex Read Only'),
      download: vi.fn(),
    };
    const wrapper = await mountFileView(source);

    expect('save' in source).toBe(false);
    expect(wrapper.find('[data-text-doc-mode]').exists()).toBe(false);
    expect(wrapper.find('[data-text-doc-source-pane]').exists()).toBe(false);
    expect(wrapper.find('.text-doc-title-page-input').exists()).toBe(false);
    expect(tiptapMock.setEditable).toHaveBeenCalledWith(false);
    expect(tiptapMock.setEditable).not.toHaveBeenCalledWith(true);

    wrapper.unmount();
  });

  it('calls download and import (openAsDocument) buttons in the top bar', async () => {
    const download = vi.fn();
    const openAsDocument = vi.fn().mockResolvedValue(undefined);
    const wrapper = await mountFileView({
      key: 'yandex:/notes.md',
      name: 'notes.md',
      loadText: vi.fn().mockResolvedValue('# Initial'),
      download,
      openAsDocumentMode: 'import',
      openAsDocument,
    });

    await wrapper.get('[data-text-doc-file-download]').trigger('click');
    expect(download).toHaveBeenCalledTimes(1);

    const importBtn = wrapper.get('[data-text-doc-file-import]');
    expect(importBtn.text()).toContain('Импортировать в Q Space');

    useI18n().setLocale('en');
    await flushPromises();
    expect(importBtn.text()).toContain('Import to Q Space');

    await importBtn.trigger('click');
    await flushPromises();
    expect(openAsDocument).toHaveBeenCalledWith('# Initial', 'notes');

    wrapper.unmount();
  });

  it('previews a REST snapshot read-only and imports its untouched YAML and revision', async () => {
    const source = [
      '---', '# qspace_meta_revision: 7', 'qspace_id: 12fee222-aaaa-4ccc-8ddd-0123456789ab',
      'author: Marina', '---', '', '# Agenda',
    ].join('\r\n');
    const openAsDocument = vi.fn().mockResolvedValue(undefined);
    const wrapper = await mountFileView({
      key: 'drive-file:agenda',
      name: 'agenda.md',
      loadText: vi.fn().mockResolvedValue(source),
      download: vi.fn(),
      openAsDocumentMode: 'import',
      openAsDocument,
    });
    expect(tiptapMock.setContent).toHaveBeenCalledWith(expect.stringContaining('Agenda'), false);
    expect(tiptapMock.setContent).not.toHaveBeenCalledWith(expect.stringContaining('qspace_meta_revision'), false);
    expect(tiptapMock.setEditable).not.toHaveBeenCalledWith(true);
    await wrapper.get('[data-text-doc-file-import]').trigger('click');
    await flushPromises();
    expect(openAsDocument).toHaveBeenCalledWith(source, 'agenda');
    expect(socketSendUpdateMock).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('shows unavailable state with markdownFileUnavailable and back button when source cannot be found or restored', async () => {
    const wrapper = await mountFileView(undefined, 'unknown:missing');

    const errorEl = wrapper.get('[data-text-doc-file-error]');
    expect(errorEl.text()).toContain('Файл недоступен');
    expect(wrapper.find('header .back-btn').exists()).toBe(true);
    expect(wrapper.find('[data-text-doc-file-back]').exists()).toBe(true);
    expect(wrapper.find('[data-text-doc-mode]').exists()).toBe(false);
    expect(textDocuments.get).not.toHaveBeenCalled();

    wrapper.unmount();
  });

  it('restores a drive-file source on direct load / page reload when registry is empty', async () => {
    vi.mocked(driveApi.getFileMeta).mockResolvedValue({
      id: 'md-reloaded',
      name: 'Reloaded Note.md',
      updatedAt: '2026-12-01T10:00:00Z',
      createdAt: '2026-12-01T10:00:00Z',
      deletedAt: null,
      folderId: 'f-1',
      hash: 'sha-r',
      hubCopy: true,
      mime: 'text/markdown',
      ownerId: 'u-1',
      replicas: [],
      sizeBytes: 50,
      availableFrom: ['hub'],
    });
    vi.mocked(driveApi.getDownloadLink).mockResolvedValue({
      url: '/api/drive/files/md-reloaded?token=tok',
      expiresAt: '',
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('# Restored Content', { status: 200 }));

    const wrapper = await mountFileView(undefined, 'drive-file:md-reloaded');

    expect(wrapper.find('[data-text-doc-file-error]').exists()).toBe(false);
    expect(wrapper.get('.text-doc-title-page-readonly').text()).toBe('Reloaded Note');
    expect(tiptapMock.setContent).toHaveBeenCalledWith(expect.stringContaining('<h1>Restored Content</h1>'), false);
    expect(wrapper.find('[data-text-doc-mode]').exists()).toBe(false);
    expect(wrapper.find('[data-text-doc-source-pane]').exists()).toBe(false);

    wrapper.unmount();
  });

  it('restores a Q Space drive file from a q:file key', async () => {
    vi.mocked(driveApi.getFileMeta).mockResolvedValue({
      id: 'sp-1',
      name: 'Space Note.md',
      updatedAt: '2026-12-01T10:00:00Z',
    } as never);
    vi.mocked(driveApi.getDownloadLink).mockResolvedValue({ url: '/api/drive/files/sp-1?token=tok', expiresAt: '' });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('# From Space', { status: 200 }));

    const wrapper = await mountFileView(undefined, 'q:file:sp-1');

    expect(driveApi.getFileMeta).toHaveBeenCalledWith('sp-1');
    expect(wrapper.find('[data-text-doc-file-error]').exists()).toBe(false);
    expect(wrapper.get('.text-doc-title-page-readonly').text()).toBe('Space Note');
    expect(tiptapMock.setContent).toHaveBeenCalledWith(expect.stringContaining('<h1>From Space</h1>'), false);

    wrapper.unmount();
  });

  it('restores an encoded yandex key containing slashes', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('# Yandex Body', { status: 200 }));
    vi.mocked(yandexDisk.downloadLink).mockResolvedValue({ href: 'https://downloader.example/file' } as never);

    const wrapper = await mountFileView(undefined, 'yandex:/a/b.md');

    expect(routeState.params.key).not.toMatch(/[/:]/);
    expect(yandexDisk.downloadLink).toHaveBeenCalledWith('/a/b.md');
    expect(wrapper.find('[data-text-doc-file-error]').exists()).toBe(false);
    expect(wrapper.get('.text-doc-title-page-readonly').text()).toBe('b');
    expect(tiptapMock.setContent).toHaveBeenCalledWith(expect.stringContaining('<h1>Yandex Body</h1>'), false);

    wrapper.unmount();
  });

  it('renders error state with retry and download fallback when loadText fails', async () => {
    const loadText = vi.fn()
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce('# Recovered');
    const download = vi.fn();

    const wrapper = await mountFileView({
      key: 'yandex:/retry.md',
      name: 'retry.md',
      loadText,
      download,
    });

    const errBox = wrapper.get('[data-text-doc-file-error]');
    expect(errBox.text()).toContain('Network error');
    await wrapper.get('[data-text-doc-file-error-download]').trigger('click');
    expect(download).toHaveBeenCalledTimes(1);

    await wrapper.get('[data-text-doc-file-retry]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-text-doc-file-error]').exists()).toBe(false);
    expect(tiptapMock.setContent).toHaveBeenCalledWith(expect.stringContaining('<h1>Recovered</h1>'), false);

    wrapper.unmount();
  });
});
