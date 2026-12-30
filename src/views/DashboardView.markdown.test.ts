// @vitest-environment jsdom

import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardView from './DashboardView.vue';
import { textDocuments } from '../api/client';
import { driveApi } from '../api/drive';
import { fetchYandexContent, uploadYandexFile, yandexDisk } from '../api/yandexDisk';
import { currentUploadConflictDialog, resetUploadConflictDialogs } from '../composables/uploadConflictDialog';
import { promptDialog } from '../composables/appDialog';
import { useI18n } from '../composables/useI18n';
import { clearMarkdownFileSourcesForTests, encodeFileSourceKey, getMarkdownFileSource } from '../composables/useMarkdownFileSource';
import { setShowFilesInTree } from '../composables/useExplorerLayoutPrefs';

enableAutoUnmount(afterEach);

const push = vi.fn();
const currentRoute = { value: { query: {}, fullPath: '/dashboard' } };

vi.mock('vue-router', () => ({
  useRouter: () => ({ push, replace: vi.fn(), currentRoute }),
  useRoute: () => ({ query: {} }),
}));

vi.mock('../api/client', () => ({
  onAuthCleared: vi.fn(),
  API_BASE: '/api',
  accessRequests: { incoming: vi.fn().mockResolvedValue([]) },
  canvas: { create: vi.fn(), list: vi.fn().mockResolvedValue({ own: [], shared: [], public: [], welcome: null }), update: vi.fn() },
  clearToken: vi.fn(),
  getCurrentUser: vi.fn(() => ({ id: 'user-1', email: 'me@example.com', name: 'Me' })),
  htmlDocuments: { create: vi.fn(), delete: vi.fn(), duplicate: vi.fn(), list: vi.fn().mockResolvedValue({ documents: [] }), publicList: vi.fn().mockResolvedValue({ documents: [] }), transferOwnership: vi.fn(), update: vi.fn() },
  interactiveTemplates: { list: vi.fn().mockResolvedValue({ templates: [] }), create: vi.fn(), delete: vi.fn() },
  recentResources: { list: vi.fn().mockResolvedValue([]), markOpened: vi.fn().mockResolvedValue({}) },
  textDocuments: {
    create: vi.fn(),
    replaceContent: vi.fn(),
    getMarkdown: vi.fn().mockResolvedValue({ markdown: '---\nqspace_id: doc-1\n---\n\n# Plan\n', revision: 1, title: 'Plan' }),
    delete: vi.fn(),
    duplicate: vi.fn(),
    list: vi.fn().mockResolvedValue({ documents: [] }),
    publicList: vi.fn().mockResolvedValue({ documents: [] }),
    transferOwnership: vi.fn(),
    update: vi.fn(),
  },
  isAdmin: vi.fn(() => false),
  refreshCurrentUserRole: vi.fn().mockResolvedValue(false),
  isAuthenticated: vi.fn(() => true),
  MAX_DESCRIPTION_LENGTH: 2000,
  resourceFolders: {
    create: vi.fn(),
    moveFolder: vi.fn(),
    delete: vi.fn(),
    list: vi.fn().mockResolvedValue({
      own: [
        { id: 'folder-unsorted', name: 'Unsorted', role: 'owner', parentId: null, canvases: [], htmlDocuments: [], textDocuments: [] },
        { id: 'folder-own', name: 'My Folder', role: 'owner', parentId: null, canvases: [], htmlDocuments: [], textDocuments: [] },
      ],
      shared: [
        { id: 'folder-shared', name: 'Shared Folder', role: 'viewer', parentId: null, canvases: [], htmlDocuments: [], textDocuments: [] },
      ],
    }),
    move: vi.fn(),
    permissions: vi.fn().mockResolvedValue([]),
    rename: vi.fn(),
    reorder: vi.fn(),
    revoke: vi.fn(),
    share: vi.fn(),
  },
  tags: { list: vi.fn().mockResolvedValue({ tags: [] }) },
}));

vi.mock('../api/drive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/drive')>();
  return {
    ...actual,
    driveApi: {
      ...actual.driveApi,
      getFolder: vi.fn().mockResolvedValue({ folder: { id: 'folder-shared' }, path: [], counts: { media: 0, files: 1, docs: 0, folders: 0 } }),
      getFolderItems: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
      getDownloadLink: vi.fn().mockResolvedValue({ url: '/api/drive/files/f-shared-md?token=tok', expiresAt: '' }),
      getFileMeta: vi.fn().mockResolvedValue({ hash: 'sha-meta-1', replicas: [] }),
      checkUploadConflicts: vi.fn().mockResolvedValue({ conflicts: [] }),
      uploadFile: vi.fn(() => ({ promise: Promise.resolve({ items: [] }), abort: vi.fn() })),
      renameFile: vi.fn().mockResolvedValue({}),
      updateDriveFileText: vi.fn(),
      bindDriveFileToTextDocument: vi.fn(),
    },
  };
});

vi.mock('../composables/appDialog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../composables/appDialog')>();
  return {
    ...actual,
    promptDialog: vi.fn(),
  };
});

vi.mock('../api/yandexDisk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/yandexDisk')>();
  return {
    ...actual,
    fetchYandexContent: vi.fn(),
    uploadYandexFile: vi.fn(),
    yandexDisk: {
      ...actual.yandexDisk,
      status: vi.fn().mockResolvedValue({ enabled: true, connected: true, reconnectRequired: false, login: 'me', displayName: 'Me' }),
      list: vi.fn().mockResolvedValue({ item: { path: '/', name: 'Disk', type: 'dir' }, items: [], total: 0, offset: 0, limit: 200 }),
      bindMarkdown: vi.fn(),
    },
  };
});

vi.mock('../api/spaces', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/spaces')>();
  return {
    ...actual,
    spacesApi: {
      ...actual.spacesApi,
      list: vi.fn().mockResolvedValue({ spaces: [] }),
    },
  };
});

describe('DashboardView Markdown viewer integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentRoute.value.fullPath = '/dashboard';
    clearMarkdownFileSourcesForTests();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('# Shared Note\n\nContent', { status: 200 }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('registers import file source and navigates to markdown-file for a .md file in a shared folder, falling back to Unsorted on import', async () => {
    vi.mocked(textDocuments.create).mockResolvedValue({ id: 'new-doc-1', title: 'Shared Note' });
    vi.mocked(textDocuments.replaceContent).mockResolvedValue({ id: 'new-doc-1' } as any);

    const wrapper = mount(DashboardView, {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    await flushPromises();

    const vm = wrapper.vm as any;
    vm.selectFolder('folder-shared');
    await flushPromises();

    vm.openDriveMarkdown({ id: 'f-shared-md', name: 'Shared Note.md', folderId: 'folder-shared' });
    await flushPromises();

    expect(push).toHaveBeenCalledWith({ name: 'markdown-file', params: { key: encodeFileSourceKey('drive-file:f-shared-md') } });
    const source = getMarkdownFileSource('drive-file:f-shared-md');
    expect(source).not.toBeNull();
    expect(source?.openAsDocumentMode).toBe('import');

    const text = await source!.loadText();
    expect(text).toContain('# Shared Note');
    await source!.openAsDocument!(text, 'Shared Note');
    await flushPromises();

    expect(driveApi.getDownloadLink).toHaveBeenCalledWith('f-shared-md');
    expect(textDocuments.create).toHaveBeenCalledWith({ title: 'Shared Note', folderId: 'folder-unsorted' });
    expect(push).toHaveBeenCalledWith('/docs/new-doc-1');

    wrapper.unmount();
  });

  it('binds an owned Q Disk .md file directly in place via bindDriveFileToTextDocument without opening markdown-file', async () => {
    vi.mocked(driveApi.bindDriveFileToTextDocument).mockResolvedValue({
      id: 'bound-doc-own',
      slug: 'owned-note',
      title: 'Owned Note',
      revision: 1,
      alreadyBound: false,
    });

    const wrapper = mount(DashboardView, {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    await flushPromises();

    const vm = wrapper.vm as any;
    const prevRefreshKey = vm.folderFilesRefreshKey;
    await vm.openDriveMarkdown({ id: 'f-own-md', name: 'Owned Note.md', folderId: 'folder-own', hash: 'sha-own-1' });
    await flushPromises();

    expect(driveApi.bindDriveFileToTextDocument).toHaveBeenCalledWith('f-own-md');
    expect(textDocuments.create).not.toHaveBeenCalled();
    expect(textDocuments.replaceContent).not.toHaveBeenCalled();
    expect(getMarkdownFileSource('drive-file:f-own-md')).toBeNull();
    expect(vm.folderFilesRefreshKey).toBeGreaterThan(prevRefreshKey);
    expect(push).toHaveBeenCalledWith('/docs/owned-note');

    wrapper.unmount();
  });

  it('keeps Import available when binding a writable-looking .md is refused with 403', async () => {
    useI18n().setLocale('ru');
    vi.mocked(driveApi.bindDriveFileToTextDocument).mockRejectedValueOnce(Object.assign(new Error('Forbidden'), { status: 403 }));
    const wrapper = mount(DashboardView, {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    await flushPromises();
    await (wrapper.vm as any).openDriveMarkdown({ id: 'f-403-md', name: 'Shared.md', folderId: 'folder-own' });
    await flushPromises();
    const source = getMarkdownFileSource('drive-file:f-403-md');
    expect(source?.openAsDocumentMode).toBe('import');
    expect(source?.openAsDocument).toBeTypeOf('function');
  });

  it('guards double-clicks on writable drive .md while bind is in flight and falls back to read-only markdown-file with toast on bind failure', async () => {
    useI18n().setLocale('ru');
    let resolveBind!: (val: any) => void;
    vi.mocked(driveApi.bindDriveFileToTextDocument).mockImplementationOnce(
      () => new Promise((resolve) => { resolveBind = resolve; }),
    );

    const wrapper = mount(DashboardView, {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    await flushPromises();

    const vm = wrapper.vm as any;
    const first = vm.openDriveMarkdown({ id: 'f-inflight-md', name: 'Inflight.md', folderId: 'folder-own' });
    const second = vm.openDriveMarkdown({ id: 'f-inflight-md', name: 'Inflight.md', folderId: 'folder-own' });
    expect(driveApi.bindDriveFileToTextDocument).toHaveBeenCalledTimes(1);

    resolveBind({ id: 'doc-inflight', slug: 'inflight', title: 'Inflight', revision: 1, alreadyBound: false });
    await Promise.all([first, second]);
    await flushPromises();
    expect(push).toHaveBeenCalledWith('/docs/inflight');

    // Generic bind failure -> read-only markdown-file + markdownBindFailed toast
    vi.mocked(driveApi.bindDriveFileToTextDocument).mockRejectedValueOnce(new Error('Network down'));
    await vm.openDriveMarkdown({ id: 'f-fail-md', name: 'Broken.md', folderId: 'folder-own' });
    await flushPromises();

    expect(push).toHaveBeenCalledWith({ name: 'markdown-file', params: { key: encodeFileSourceKey('drive-file:f-fail-md') } });
    const failSource = getMarkdownFileSource('drive-file:f-fail-md');
    expect(failSource).not.toBeNull();
    expect(failSource?.openAsDocument).toBeUndefined();
    expect('save' in failSource!).toBe(false);
    expect(wrapper.get('[data-dashboard-toast]').text()).toContain('Не удалось открыть как документ — показываю только просмотр');

    // 409 file_bytes_unavailable -> read-only markdown-file + markdownBytesUnavailable toast
    const bytesErr = Object.assign(new Error('File bytes unavailable'), {
      status: 409,
      body: { code: 'file_bytes_unavailable' },
    });
    vi.mocked(driveApi.bindDriveFileToTextDocument).mockRejectedValueOnce(bytesErr);
    await vm.openDriveMarkdown({ id: 'f-bytes-md', name: 'Pending.md', folderId: 'folder-own' });
    await flushPromises();

    expect(push).toHaveBeenCalledWith({ name: 'markdown-file', params: { key: encodeFileSourceKey('drive-file:f-bytes-md') } });
    const bytesSource = getMarkdownFileSource('drive-file:f-bytes-md');
    expect(bytesSource).not.toBeNull();
    expect(bytesSource?.openAsDocument).toBeUndefined();
    expect('save' in bytesSource!).toBe(false);
    expect(wrapper.get('[data-dashboard-toast]').text()).toContain('Файл ещё не загружен на хаб с устройства — открыт только просмотр');

    wrapper.unmount();
  });

  it('renames drive and Yandex files with extension hidden in input and re-appends extension when omitted', async () => {
    const wrapper = mount(DashboardView, {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    await flushPromises();

    const vm = wrapper.vm as any;
    vi.mocked(promptDialog).mockResolvedValueOnce('Новый план');
    await vm.onCtxMenuRename({ key: 'drive-file:f-ren-1', id: 'f-ren-1', kind: 'drive-file', name: 'Старый план.md' });
    await flushPromises();

    expect(promptDialog).toHaveBeenCalledWith(expect.objectContaining({ value: 'Старый план' }));
    expect(driveApi.renameFile).toHaveBeenCalledWith('f-ren-1', 'Новый план.md');

    vi.mocked(promptDialog).mockResolvedValueOnce('notes.txt');
    await vm.onCtxMenuRename({ key: 'drive-file:f-ren-2', id: 'f-ren-2', kind: 'drive-file', name: 'Spec.md' });
    await flushPromises();
    expect(driveApi.renameFile).toHaveBeenCalledWith('f-ren-2', 'notes.txt');

    vi.mocked(promptDialog).mockResolvedValueOnce('Contract v2');
    await vm.onCtxMenuRename({ key: 'drive-file:f-ren-3', id: 'f-ren-3', kind: 'drive-file', name: 'Contract.pdf' });
    await flushPromises();
    expect(promptDialog).toHaveBeenCalledWith(expect.objectContaining({ value: 'Contract' }));
    expect(driveApi.renameFile).toHaveBeenCalledWith('f-ren-3', 'Contract v2.pdf');

    wrapper.unmount();
  });

  it('uses unified Документ/Document create entry and exports/downloads text documents as .md with frontmatter', async () => {
    useI18n().setLocale('ru');
    vi.mocked(textDocuments.list).mockResolvedValue({
      documents: [{ id: 'doc-dl-1', title: 'Architecture', updatedAt: '2026-12-07T00:00:00Z', folderId: 'folder-own' }],
    });
    vi.mocked(textDocuments.getMarkdown).mockResolvedValue({
      markdown: '---\nqspace_id: doc-dl-1\n---\n\n# Architecture\n',
      revision: 1,
      metaRevision: 1,
      frontmatterYaml: null,
      title: 'Architecture',
    });

    const wrapper = mount(DashboardView, {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    await flushPromises();

    const vm = wrapper.vm as any;
    expect(vm.qspaceCreateOptions.find((o: any) => o.id === 'markdown')?.label).toBe('Документ');
    expect(vm.yandexCreateOptions.find((o: any) => o.id === 'markdown')?.label).toBe('Документ');

    // Legacy .qdoc does not expose import-qdoc in ExplorerContextMenu
    vm.onGridDriveFileContextMenu(
      { clientX: 120, clientY: 120 } as MouseEvent,
      {
        kind: 'file',
        id: 'f-qdoc-9',
        name: 'Legacy Note.qdoc',
        mime: 'application/octet-stream',
        sizeBytes: 512,
        sortDate: '2026-12-07T00:00:00Z',
        updatedAt: '2026-12-07T00:00:00Z',
        ownerId: 'user-1',
        folderId: 'folder-own',
      },
    );
    await flushPromises();
    expect(wrapper.find('[data-ctx-action="import-qdoc"]').exists()).toBe(false);

    // archiveFileOf produces <title>.md with getMarkdown frontmatter body
    const taken = new Set<string>();
    const archived = await vm.archiveFileOf({ type: 'text-document', id: 'doc-dl-1', title: 'Architecture' }, taken);
    expect(archived).toEqual({
      name: 'Architecture.md',
      content: '---\nqspace_id: doc-dl-1\n---\n\n# Architecture\n',
    });
    const archivedDup = await vm.archiveFileOf({ type: 'text-document', id: 'doc-dl-1', title: 'Architecture' }, taken);
    expect(archivedDup.name).toBe('Architecture (2).md');

    // Single-item download of a text document downloads .md blob directly (not a zip)
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/single-md');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    let downloadedName = '';
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloadedName = this.download;
    });

    for (const phase of ['idle', 'collect', 'pack']) {
      vm.downloadStatus.phase = phase;
      downloadedName = '';
      await vm.onCtxMenuDownload([{ key: 'text-document:doc-dl-1', id: 'doc-dl-1', kind: 'text-document', name: 'Architecture' }]);
      await flushPromises();
      expect(downloadedName, phase).toBe('Architecture.md');
      expect(textDocuments.getMarkdown).toHaveBeenCalledWith('doc-dl-1');
      expect(vm.downloadStatus.phase).toBe(phase);
    }

    clickSpy.mockRestore();
    createUrlSpy.mockRestore();
    wrapper.unmount();
  });

  const yandexMd = (path = '/notes.md') => ({
    path,
    name: path.split('/').pop()!,
    type: 'file',
    size: 13,
    mime: 'text/markdown',
    mediaType: 'document',
    md5: null,
    createdAt: null,
    modifiedAt: null,
    publicUrl: null,
    previewUrl: null,
  });
  const mountDashboard = async () => {
    const wrapper = mount(DashboardView, {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    await flushPromises();
    return { wrapper, vm: wrapper.vm as any };
  };

  it('binds an own Yandex Disk .md file and opens it as a document, once per double click', async () => {
    vi.mocked(yandexDisk.bindMarkdown).mockResolvedValue({ id: 'doc-ya', slug: 'notes', title: 'notes', alreadyBound: false });
    const { wrapper, vm } = await mountDashboard();

    const first = vm.openYandexMarkdown(yandexMd());
    const second = vm.openYandexMarkdown(yandexMd());
    await Promise.all([first, second]);
    await flushPromises();

    expect(yandexDisk.bindMarkdown).toHaveBeenCalledTimes(1);
    expect(yandexDisk.bindMarkdown).toHaveBeenCalledWith('/notes.md');
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith('/docs/notes');
    expect(getMarkdownFileSource('yandex:/notes.md')).toBeNull();

    wrapper.unmount();
  });

  it.each([
    [new Error('Network down'), 'Не удалось открыть как документ — показываю только просмотр'],
    [Object.assign(new Error('x'), { status: 413, body: { code: 'yandex_md_too_large' } }), 'Файл больше 2 МБ — открыт только просмотр'],
    [Object.assign(new Error('x'), { status: 409, body: { code: 'yandex_reconnect_required' } }), 'Доступ к Яндекс Диску отозван'],
  ])('falls back to the read-only view with a toast when a Yandex .md cannot be bound (%#)', async (error, toast) => {
    vi.mocked(yandexDisk.bindMarkdown).mockRejectedValueOnce(error);
    vi.mocked(fetchYandexContent).mockResolvedValue(new TextEncoder().encode('# Yandex Note'));
    const { wrapper, vm } = await mountDashboard();

    await vm.openYandexMarkdown(yandexMd());
    await flushPromises();

    expect(push).toHaveBeenCalledWith({ name: 'markdown-file', params: { key: encodeFileSourceKey('yandex:/notes.md') } });
    const source = getMarkdownFileSource('yandex:/notes.md');
    expect(await source!.loadText()).toBe('# Yandex Note');
    expect('save' in source!).toBe(false);
    expect(uploadYandexFile).not.toHaveBeenCalled();
    expect(wrapper.get('[data-dashboard-toast]').text()).toContain(toast);

    wrapper.unmount();
  });

  it('opens only the last clicked Yandex .md, and none after leaving the dashboard', async () => {
    const pending: Record<string, (value: any) => void> = {};
    vi.mocked(yandexDisk.bindMarkdown).mockImplementation((path) => new Promise((resolve) => { pending[path] = resolve; }));
    const { wrapper, vm } = await mountDashboard();

    const a = vm.openYandexMarkdown(yandexMd('/a.md'));
    const b = vm.openYandexMarkdown(yandexMd('/b.md'));
    // A query-only change (the dashboard tidying a deep link) is not leaving.
    currentRoute.value.fullPath = '/dashboard?space=yandex';
    pending['/b.md']!({ id: 'b', slug: null, title: 'b', alreadyBound: true });
    pending['/a.md']!({ id: 'a', slug: null, title: 'a', alreadyBound: true });
    await Promise.all([a, b]);
    expect(push.mock.calls).toEqual([['/docs/b']]);

    const c = vm.openYandexMarkdown(yandexMd('/c.md'));
    currentRoute.value.fullPath = '/canvas/other';
    pending['/c.md']!({ id: 'c', slug: null, title: 'c', alreadyBound: true });
    await c;
    expect(push).toHaveBeenCalledTimes(1);

    wrapper.unmount();
  });

  it('keeps Yandex-bound documents out of the Q Disk root but in recents', async () => {
    const doc = (id: string, extra = {}) => ({ id, title: id, ownerId: 'user-1', folderId: null, updatedAt: '2026-12-15T00:00:00Z', tags: [], visibility: 'private', ...extra });
    vi.mocked(textDocuments.list).mockResolvedValueOnce({
      documents: [doc('plain'), doc('bound', { externalSource: { kind: 'yandex', path: '/bound.md', status: 'ok', lastError: null } })],
    });
    const { wrapper, vm } = await mountDashboard();

    const ids = (items: Array<{ id: string }>) => items.map((item) => item.id);
    expect(ids(vm.homeRootItems)).toContain('plain');
    expect(ids(vm.homeRootItems)).not.toContain('bound');
    // Recents resolve a document through the same list: opening one records it.
    vm.openTextDocument('bound');
    expect(vm.recentResourceHistory.map((item: { id: string }) => item.id)).toContain('bound');

    wrapper.unmount();
  });

  it('opens own root .md from sidebar as writable even when a read-only shared folder is active', async () => {
    vi.mocked(driveApi.bindDriveFileToTextDocument).mockResolvedValueOnce({
      id: 'doc-root-md',
      slug: 'root-note',
      title: 'Root Note',
      revision: 1,
      alreadyBound: false,
    });
    const wrapper = mount(DashboardView, {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    await flushPromises();

    const vm = wrapper.vm as any;
    vm.selectFolder('folder-shared');
    await flushPromises();

    await vm.openSidebarFile({
      kind: 'file',
      key: 'root/drive-file:f-root-md',
      id: 'f-root-md',
      folderId: 'root',
      type: 'drive-file',
      fileKind: 'markdown',
      title: 'Root Note.md',
      depth: 0,
    });
    await flushPromises();

    expect(driveApi.bindDriveFileToTextDocument).toHaveBeenCalledWith('f-root-md');
    expect(push).toHaveBeenCalledWith('/docs/root-note');
    expect(getMarkdownFileSource('drive-file:f-root-md')).toBeNull();

    wrapper.unmount();
  });

  it('evicts stale sidebar drive-file cache after bindAsDocument', async () => {
    setShowFilesInTree(false);
    const rootMdFile = {
      kind: 'file' as const,
      id: 'f-root-bind',
      name: 'Root Bind.md',
      mime: 'text/markdown',
      sizeBytes: 120,
      sortDate: '2026-12-07T00:00:00Z',
      updatedAt: '2026-12-07T00:00:00Z',
      ownerId: 'user-1',
      folderId: null,
    };

    vi.mocked(driveApi.getFolderItems).mockImplementation(async (folderId, params) => {
      if (folderId === 'root' && params?.slice === 'files') {
        return { items: [rootMdFile], nextCursor: null };
      }
      return { items: [], nextCursor: null };
    });
    vi.mocked(driveApi.bindDriveFileToTextDocument).mockResolvedValue({
      id: 'bound-root-doc',
      slug: 'root-bind',
      title: 'Root Bind',
      revision: 1,
      alreadyBound: false,
    });

    const wrapper = mount(DashboardView, {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    await flushPromises();
    await flushPromises();

    // Populate sidebarDriveFiles.files.root after initial load()
    setShowFilesInTree(true);
    await flushPromises();
    await flushPromises();

    const vm = wrapper.vm as any;
    expect(vm.sidebarFolders.some((entry: any) => entry.kind === 'file' && entry.id === 'f-root-bind')).toBe(true);

    // Also populate homeRootDriveFiles to ensure stale root cache is dropped when another folder is active
    vm.homeRootDriveFiles = [rootMdFile];
    vm.selectFolder('folder-own');
    await flushPromises();

    // Bind .md -> sidebar cache for root is evicted and refreshed from server
    vi.mocked(driveApi.getFolderItems).mockResolvedValue({ items: [], nextCursor: null });
    await vm.openDriveMarkdown({ id: 'f-root-bind', name: 'Root Bind.md', folderId: 'root', ownerId: 'user-1' });
    await flushPromises();
    await flushPromises();

    expect(vm.sidebarFolders.some((entry: any) => entry.kind === 'file' && entry.type === 'drive-file' && entry.id === 'f-root-bind')).toBe(false);

    setShowFilesInTree(false);
    wrapper.unmount();
  });

  it('resolves upload name conflicts in DashboardView.uploadFiles, forwards onConflict, refreshes text docs on replace, and aborts on cancel', async () => {
    resetUploadConflictDialogs();
    const wrapper = mount(DashboardView, {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    await flushPromises();

    const vm = wrapper.vm as any;
    vm.selectFolder('folder-own');
    await flushPromises();

    const mdFile = new File(['# Updated'], 'Spec.md', { type: 'text/markdown' });
    vi.mocked(driveApi.checkUploadConflicts).mockResolvedValue({
      conflicts: [
        {
          name: 'Spec.md',
          existingId: 'f-spec',
          existingName: 'Spec.md',
          kind: 'text-document',
          resourceId: 'doc-spec',
          sizeBytes: 42,
          updatedAt: '2026-12-07T00:00:00.000Z',
        },
      ],
    });
    vi.mocked(driveApi.uploadFile).mockReturnValue({
      promise: Promise.resolve({
        items: [{ id: 'f-spec', name: 'Spec.md', kind: 'file', mime: 'text/markdown', sizeBytes: 9, sortDate: '2026-12-07T00:00:00.000Z', updatedAt: '2026-12-07T00:00:00.000Z', ownerId: 'user-1', folderId: 'folder-own', placed: true }],
      }),
      abort: vi.fn(),
    });

    const dropzone = wrapper.get('[data-dashboard-dropzone]');

    // 1. Cancelled upload does not call driveApi.uploadFile
    await dropzone.trigger('drop', { dataTransfer: { types: ['Files'], files: [mdFile] } });
    await flushPromises();
    expect(currentUploadConflictDialog.value).not.toBeNull();
    currentUploadConflictDialog.value!.settle('cancel');
    await flushPromises();
    expect(driveApi.uploadFile).not.toHaveBeenCalled();

    // 2. Replace text-document forwards onConflict: 'replace' and refreshes text documents list
    vi.mocked(textDocuments.list).mockClear();
    await dropzone.trigger('drop', { dataTransfer: { types: ['Files'], files: [mdFile] } });
    await flushPromises();
    expect(currentUploadConflictDialog.value).not.toBeNull();
    currentUploadConflictDialog.value!.settle('replace');
    await flushPromises();
    await flushPromises();

    expect(driveApi.uploadFile).toHaveBeenCalledWith(
      'folder-own',
      mdFile,
      expect.objectContaining({ onProgress: expect.any(Function), onConflict: 'replace' }),
    );
    expect(textDocuments.list).toHaveBeenCalled();

    resetUploadConflictDialogs();
    wrapper.unmount();
  });

  it('skips router.push after bind if route changed while bind was in flight, still refreshing lists', async () => {
    let resolveBind!: (val: any) => void;
    vi.mocked(driveApi.bindDriveFileToTextDocument).mockImplementationOnce(
      () => new Promise((resolve) => { resolveBind = resolve; }),
    );

    const wrapper = mount(DashboardView, {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    await flushPromises();

    const vm = wrapper.vm as any;
    const prevRefreshKey = vm.folderFilesRefreshKey;
    const pending = vm.openDriveMarkdown({ id: 'f-stale-md', name: 'Stale.md', folderId: 'folder-own' });
    currentRoute.value.fullPath = '/canvas/other';

    resolveBind({ id: 'doc-stale', slug: 'stale', title: 'Stale', revision: 1, alreadyBound: false });
    await pending;
    await flushPromises();

    expect(vm.folderFilesRefreshKey).toBeGreaterThan(prevRefreshKey);
    expect(push).not.toHaveBeenCalled();

    wrapper.unmount();
  });
});
