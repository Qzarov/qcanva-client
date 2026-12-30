// @vitest-environment jsdom

import { nextTick } from 'vue';
import { enableAutoUnmount, flushPromises, mount, type MountingOptions } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardView from './DashboardView.vue';
import { canvas, isAuthenticated, resourceFolders } from '../api/client';
import { driveApi, parseUploadAnswer } from '../api/drive';
import { yandexDisk } from '../api/yandexDisk';
import { useI18n } from '../composables/useI18n';

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useRoute: () => ({ query: {} }),
}));

vi.mock('../api/client', async () => ({
  ApiError: (await vi.importActual<typeof import('../api/client')>('../api/client')).ApiError,
  onAuthCleared: vi.fn(),
  accessRequests: { incoming: vi.fn().mockResolvedValue([]) },
  canvas: {
    create: vi.fn(),
    list: vi.fn().mockResolvedValue({ own: [], shared: [], public: [], welcome: null }),
    update: vi.fn(),
  },
  clearToken: vi.fn(),
  getCurrentUser: vi.fn(() => ({ id: 'user-1', email: 'admin@example.com', name: 'Admin' })),
  htmlDocuments: {
    create: vi.fn(),
    delete: vi.fn(),
    duplicate: vi.fn(),
    list: vi.fn().mockResolvedValue({ documents: [] }),
    publicList: vi.fn().mockResolvedValue({ documents: [] }),
    transferOwnership: vi.fn(),
    update: vi.fn(),
  },
  interactiveTemplates: {
    list: vi.fn().mockResolvedValue({ templates: [] }),
    create: vi.fn(),
    delete: vi.fn(),
  },
  recentResources: {
    list: vi.fn().mockResolvedValue([]),
    markOpened: vi.fn().mockResolvedValue({}),
  },
  textDocuments: {
    create: vi.fn(),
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
    create: vi.fn().mockResolvedValue({ id: 'folder-created', name: 'Unsorted', role: 'owner', items: { canvases: [], htmlDocuments: [], textDocuments: [] } }),
    moveFolder: vi.fn(),
    delete: vi.fn(),
    list: vi.fn().mockResolvedValue({
      own: [
        { id: 'folder-unsorted', name: 'Unsorted', role: 'owner', parentId: null, canvases: [], htmlDocuments: [], textDocuments: [] },
        { id: 'folder-target', name: 'Target', role: 'owner', parentId: null, canvases: [{ id: 'canvas-1', title: 'Canvas 1', folderId: 'folder-target' }], htmlDocuments: [], textDocuments: [] },
        { id: 'folder-archive', name: 'Archive', role: 'owner', parentId: null, canvases: [], htmlDocuments: [], textDocuments: [] },
      ],
      shared: [
        { id: 'folder-shared', name: 'SharedRead', role: 'read', parentId: null, canvases: [], htmlDocuments: [], textDocuments: [] },
        { id: 'folder-shared-edit', name: 'SharedEdit', role: 'edit', parentId: null, canvases: [], htmlDocuments: [], textDocuments: [] },
        { id: 'folder-shared-edit-sub', name: 'SharedEditSub', role: 'edit', parentId: 'folder-shared-edit', canvases: [], htmlDocuments: [], textDocuments: [] },
      ],
    }),
    move: vi.fn().mockResolvedValue({ id: 'canvas-1', folderId: 'folder-archive' }),
    permissions: vi.fn().mockResolvedValue([]),
    rename: vi.fn(),
    reorder: vi.fn().mockResolvedValue({ updated: 3 }),
    revoke: vi.fn(),
    share: vi.fn(),
  },
  tags: { list: vi.fn().mockResolvedValue({ tags: [] }) },
}));

vi.mock('../api/drive', async () => {
  const actual = await vi.importActual<typeof import('../api/drive')>('../api/drive');
  return {
    ...actual,
    driveApi: {
      ...actual.driveApi,
      getFolderItems: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
      getTrash: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
      moveFile: vi.fn().mockResolvedValue({ id: 'file-1', folderId: 'folder-shared-edit' }),
      uploadFile: vi.fn((_folderId, file, onProgress) => {
        if (typeof onProgress === 'function') onProgress(100);
        return {
          promise: Promise.resolve({ items: [{ id: `uploaded-${file.name}`, name: file.name, kind: 'file' }] }),
          abort: vi.fn(),
        };
      }),
    },
  };
});

vi.mock('../api/yandexDisk', async () => {
  const actual = await vi.importActual<typeof import('../api/yandexDisk')>('../api/yandexDisk');
  return {
    ...actual,
    yandexDisk: {
      ...actual.yandexDisk,
      importToQspace: vi.fn().mockResolvedValue({ importedFiles: 1, importedFolders: 0 }),
    },
  };
});

enableAutoUnmount(afterEach);

function mountDashboard(options: MountingOptions<any> = {}) {
  return mount(DashboardView, {
    ...options,
    global: {
      ...options.global,
      stubs: { RouterLink: { template: '<a><slot /></a>' }, ...options.global?.stubs },
    },
  } as any);
}

describe('DashboardView external drag-and-drop file upload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isAuthenticated).mockReturnValue(true);
    useI18n().setLocale('en');
  });

  it.each([
    [503, 'hub_drop_in_progress', 'Q Hub is freeing this file\'s space right now. This takes up to 30 minutes, try again later'],
    [409, 'hub_rule_device_only', 'This folder is not stored on Q Hub, so files can be added to it only from a device'],
  ])('a %i %s upload ends as a readable error on the panel, not as done', async (status, code, text) => {
    vi.mocked(driveApi.uploadFile).mockImplementationOnce(() => ({
      promise: (async () => parseUploadAnswer(status, JSON.stringify({ code, message: 'raw' })))(),
      abort: vi.fn(),
    }));
    const wrapper = mountDashboard();
    await flushPromises();
    const dropzone = wrapper.get('[data-dashboard-dropzone]');
    const file = new File(['png'], 'diagram.png', { type: 'image/png' });
    await dropzone.trigger('drop', { dataTransfer: { types: ['Files'], files: [file] } });
    await flushPromises();

    expect(wrapper.get('[data-upload-error]').text()).toContain(text);
    expect(wrapper.get('[data-upload-item="diagram.png"]').classes()).toContain('is-error');
    expect(wrapper.find('.dashboard-upload-status.is-done').exists()).toBe(false);
    expect(driveApi.uploadFile).toHaveBeenCalledTimes(1);
  });

  it('shows overlay on Home root and uploads single & multiple files (including .md) directly to Unsorted', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    // Even if a previous dialog action remembered another folder, Home drop uploads to Home root (Unsorted).
    vm.newItemFolderId = 'folder-target';

    const dropzone = wrapper.get('[data-dashboard-dropzone]');
    await dropzone.trigger('dragenter', { dataTransfer: { types: ['Files'] } });
    expect(wrapper.find('[data-drop-overlay]').exists()).toBe(true);
    expect(wrapper.get('[data-drop-overlay]').text()).toContain(useI18n().t('driveDropFilesHere'));

    const mdFile = new File(['# Notes'], 'notes.md', { type: 'text/markdown' });
    const pngFile = new File(['png'], 'diagram.png', { type: 'image/png' });
    await dropzone.trigger('drop', { dataTransfer: { types: ['Files'], files: [mdFile, pngFile] } });
    await flushPromises();

    expect(wrapper.find('[data-drop-overlay]').exists()).toBe(false);
    expect(driveApi.uploadFile).toHaveBeenCalledTimes(2);
    expect(driveApi.uploadFile).toHaveBeenNthCalledWith(1, 'folder-unsorted', mdFile, expect.any(Function));
    expect(driveApi.uploadFile).toHaveBeenNthCalledWith(2, 'folder-unsorted', pngFile, expect.any(Function));
    expect(vm.uploads.map((item: { name: string; status: string }) => [item.name, item.status])).toEqual([
      ['notes.md', 'done'],
      ['diagram.png', 'done'],
    ]);
  });

  it('creates Unsorted automatically if missing when dropping a file on Home root', async () => {
    vi.mocked(resourceFolders.list).mockResolvedValueOnce({
      own: [
        { id: 'folder-target', name: 'Target', role: 'owner', parentId: null, canvases: [], htmlDocuments: [], textDocuments: [] },
      ],
      shared: [],
    } as never);

    const wrapper = mountDashboard();
    await flushPromises();

    const mdFile = new File(['# Hello'], 'hello.md', { type: 'text/markdown' });
    await wrapper.get('[data-dashboard-dropzone]').trigger('drop', {
      dataTransfer: { types: ['Files'], files: [mdFile] },
    });
    await flushPromises();

    expect(resourceFolders.create).toHaveBeenCalledWith('Unsorted');
    expect(driveApi.uploadFile).toHaveBeenCalledWith('folder-created', mdFile, expect.any(Function));
  });

  it('shows folder name in overlay inside an owned folder and uploads directly into that folder', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    vm.selectFolder('folder-target');
    await flushPromises();
    await nextTick();

    const refreshBefore = vm.folderFilesRefreshKey;
    const dropzone = wrapper.get('[data-dashboard-dropzone]');
    await dropzone.trigger('dragenter', { dataTransfer: { types: ['Files'] } });
    expect(wrapper.find('[data-drop-overlay]').exists()).toBe(true);
    expect(wrapper.get('[data-drop-overlay]').text()).toContain('Target');

    const mdFile = new File(['# Spec'], 'spec.md', { type: 'text/markdown' });
    await dropzone.trigger('drop', { dataTransfer: { types: ['Files'], files: [mdFile] } });
    await flushPromises();

    expect(wrapper.find('[data-drop-overlay]').exists()).toBe(false);
    expect(driveApi.uploadFile).toHaveBeenCalledTimes(1);
    expect(driveApi.uploadFile).toHaveBeenCalledWith('folder-target', mdFile, expect.any(Function));
    expect(vm.folderFilesRefreshKey).toBe(refreshBefore + 1);
  });

  it('does not activate upload dropzone in read-only shared folders, Trash, Yandex Disk, or public mode', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    const dropzone = wrapper.get('[data-dashboard-dropzone]');
    const file = new File(['# ReadOnly'], 'ro.md', { type: 'text/markdown' });

    // Shared read-only folder
    vm.selectFolder('folder-shared');
    await flushPromises();
    await dropzone.trigger('dragenter', { dataTransfer: { types: ['Files'] } });
    expect(wrapper.find('[data-drop-overlay]').exists()).toBe(false);
    await dropzone.trigger('drop', { dataTransfer: { types: ['Files'], files: [file] } });
    await flushPromises();

    // Trash section
    vm.selectDashboardSection({ kind: 'trash' });
    await flushPromises();
    await dropzone.trigger('dragenter', { dataTransfer: { types: ['Files'] } });
    expect(wrapper.find('[data-drop-overlay]').exists()).toBe(false);
    await dropzone.trigger('drop', { dataTransfer: { types: ['Files'], files: [file] } });
    await flushPromises();

    // Yandex Disk section
    vm.selectDashboardSection({ kind: 'yandex', path: '/' });
    await flushPromises();
    await dropzone.trigger('dragenter', { dataTransfer: { types: ['Files'] } });
    expect(wrapper.find('[data-drop-overlay]').exists()).toBe(false);

    expect(driveApi.uploadFile).not.toHaveBeenCalled();

    // Unauthenticated public mode
    wrapper.unmount();
    vi.mocked(isAuthenticated).mockReturnValue(false);
    const publicWrapper = mountDashboard();
    await flushPromises();
    const publicDropzone = publicWrapper.get('[data-dashboard-dropzone]');
    await publicDropzone.trigger('dragenter', { dataTransfer: { types: ['Files'] } });
    expect(publicWrapper.find('[data-drop-overlay]').exists()).toBe(false);
    await publicDropzone.trigger('drop', { dataTransfer: { types: ['Files'], files: [file] } });
    await flushPromises();
    expect(driveApi.uploadFile).not.toHaveBeenCalled();
  });

  it('does not hijack internal folder reorder or card/item drag-and-drop between folders', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    const dropzone = wrapper.get('[data-dashboard-dropzone]');

    // Internal folder reorder drag passing over central shell
    const folderTransfer = {
      types: [] as string[],
      effectAllowed: '',
      setData(type: string) {
        this.types.push(type);
      },
      getData: (type: string) => (type === 'application/x-qcanva-folder' ? 'folder-archive' : ''),
    };
    if (wrapper.get('[data-home-disclosure]').attributes('aria-expanded') === 'false') {
      await wrapper.get('[data-home-disclosure]').trigger('click');
    }
    await wrapper.get('[data-dashboard-folder="folder-archive"]').trigger('dragstart', { dataTransfer: folderTransfer });
    await dropzone.trigger('dragenter', { dataTransfer: folderTransfer });
    await dropzone.trigger('dragover', { dataTransfer: folderTransfer });
    expect(wrapper.find('[data-drop-overlay]').exists()).toBe(false);

    await wrapper.get('[data-dashboard-folder="folder-target"]').trigger('drop', { dataTransfer: folderTransfer });
    await flushPromises();
    expect(resourceFolders.moveFolder).toHaveBeenCalledWith('folder-archive', 'folder-target');
    expect(driveApi.uploadFile).not.toHaveBeenCalled();

    // Internal card/resource drag between folders
    vm.startCanvasDrag(
      { dataTransfer: { setData: vi.fn(), effectAllowed: '' }, preventDefault: vi.fn() },
      { id: 'canvas-1', folderId: 'folder-target' },
    );
    await dropzone.trigger('dragenter', { dataTransfer: { types: ['text/plain'] } });
    expect(wrapper.find('[data-drop-overlay]').exists()).toBe(false);
    await vm.dropResourceToFolder(vm.folderSummaries.find((folder: { id: string }) => folder.id === 'folder-archive'));
    expect(resourceFolders.move).toHaveBeenCalledWith('folder-archive', 'canvas', 'canvas-1');
    expect(driveApi.uploadFile).not.toHaveBeenCalled();

    // Plain text / link drag without Files
    await dropzone.trigger('dragenter', { dataTransfer: { types: ['text/plain', 'text/uri-list'] } });
    expect(wrapper.find('[data-drop-overlay]').exists()).toBe(false);
  });

  it('allows OS file drop into an opened shared edit folder and blocks shared read folder', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    const dropzone = wrapper.get('[data-dashboard-dropzone]');
    const file = new File(['# Shared'], 'shared.md', { type: 'text/markdown' });

    vm.selectFolder('folder-shared-edit');
    await flushPromises();
    await nextTick();

    await dropzone.trigger('dragenter', { dataTransfer: { types: ['Files'] } });
    expect(wrapper.find('[data-drop-overlay]').exists()).toBe(true);
    expect(wrapper.get('[data-drop-overlay]').text()).toContain('SharedEdit');

    await dropzone.trigger('drop', { dataTransfer: { types: ['Files'], files: [file] } });
    await flushPromises();

    expect(driveApi.uploadFile).toHaveBeenCalledTimes(1);
    expect(driveApi.uploadFile).toHaveBeenCalledWith('folder-shared-edit', file, expect.any(Function));

    vi.mocked(driveApi.uploadFile).mockClear();
    await vm.onDropExternalFilesToFolder('folder-shared-edit', [file]);
    expect(driveApi.uploadFile).toHaveBeenCalledWith('folder-shared-edit', file, expect.any(Function));

    vi.mocked(driveApi.uploadFile).mockClear();
    await vm.onDropExternalFilesToFolder('folder-shared', [file]);
    expect(driveApi.uploadFile).not.toHaveBeenCalled();
  });

  it('lists shared edit folder in UnifiedMovePickerModal for drive files, excludes it for Q Space resources, and never lists shared read folder', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    // Moving drive files -> shared 'edit' folder is offered, shared 'read' is never offered
    vm.openUnifiedMoveModal({
      sourceOrigin: 'qspace',
      resources: [],
      fileIds: ['file-1'],
      folderIds: [],
      yandexPaths: [],
    });
    await nextTick();

    const modalForFiles = document.body.querySelector('[data-unified-move-picker]') as HTMLElement | null;
    expect(modalForFiles).not.toBeNull();
    expect(modalForFiles!.querySelector('[data-move-folder-option="qspace:folder-target"]')).not.toBeNull();
    expect(modalForFiles!.querySelector('[data-move-folder-option="qspace:folder-shared-edit"]')).not.toBeNull();
    expect(modalForFiles!.querySelector('[data-move-folder-option="qspace:folder-shared"]')).toBeNull();

    vm.closeUnifiedMoveModal();
    await nextTick();

    // Selection containing a Q Space resource -> shared 'edit' folder is NOT offered (hub requireOwnedFolder -> 403)
    vm.openUnifiedMoveModal({
      sourceOrigin: 'qspace',
      resources: [{ type: 'canvas', id: 'canvas-1', folderId: 'folder-target' }],
      fileIds: ['file-1'],
      folderIds: [],
      yandexPaths: [],
    });
    await nextTick();

    const modalForResources = document.body.querySelector('[data-unified-move-picker]') as HTMLElement | null;
    expect(modalForResources).not.toBeNull();
    expect(modalForResources!.querySelector('[data-move-folder-option="qspace:folder-target"]')).not.toBeNull();
    expect(modalForResources!.querySelector('[data-move-folder-option="qspace:folder-shared-edit"]')).toBeNull();
    expect(modalForResources!.querySelector('[data-move-folder-option="qspace:folder-shared"]')).toBeNull();

    vm.closeUnifiedMoveModal();
  });

  it('allows group drop of drive files onto shared edit folder, blocks resources and shared read folder', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    await vm.onDropGroupToFolder('folder-shared-edit', {
      source: 'feed',
      items: [{ key: 'drive-file:file-1', id: 'file-1', kind: 'drive-file' }],
      keys: ['drive-file:file-1'],
      count: 1,
    });
    expect(driveApi.moveFile).toHaveBeenCalledWith('file-1', 'folder-shared-edit');

    vi.mocked(driveApi.moveFile).mockClear();
    await vm.onDropGroupToFolder('folder-shared', {
      source: 'feed',
      items: [{ key: 'drive-file:file-1', id: 'file-1', kind: 'drive-file' }],
      keys: ['drive-file:file-1'],
      count: 1,
    });
    expect(driveApi.moveFile).not.toHaveBeenCalled();

    await vm.onDropGroupToFolder('folder-shared-edit', {
      source: 'feed',
      items: [{ key: 'canvas:canvas-1', id: 'canvas-1', kind: 'canvas' }],
      keys: ['canvas:canvas-1'],
      count: 1,
    });
    expect(canvas.update).not.toHaveBeenCalled();
    expect(driveApi.moveFile).not.toHaveBeenCalled();
  });

  it('drops OS files onto a sub-folder card inside an opened shared edit folder without bubbling to parent or extra folder refresh', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;
    const file = new File(['# Sub'], 'sub.md', { type: 'text/markdown' });

    vm.selectFolder('folder-shared-edit');
    await flushPromises();
    await nextTick();
    vi.mocked(resourceFolders.list).mockClear();

    const subCard = wrapper.get('[data-select-key="folder:folder-shared-edit-sub"]');
    await subCard.trigger('dragover', { dataTransfer: { types: ['Files'], dropEffect: '', getData: () => '' } });
    expect(subCard.classes()).toContain('is-drop-target');

    await subCard.trigger('drop', { dataTransfer: { types: ['Files'], files: [file], getData: () => '' } });
    await flushPromises();

    expect(driveApi.uploadFile).toHaveBeenCalledTimes(1);
    expect(driveApi.uploadFile).toHaveBeenCalledWith('folder-shared-edit-sub', file, expect.any(Function));
    expect(resourceFolders.list).not.toHaveBeenCalled();
  });

  it('confirms moving drive files into a shared edit folder via UnifiedMovePickerModal', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    vm.openUnifiedMoveModal({
      sourceOrigin: 'qspace',
      resources: [],
      fileIds: ['file-1'],
      folderIds: [],
      yandexPaths: [],
    });
    await nextTick();

    const modal = document.body.querySelector('[data-unified-move-picker]') as HTMLElement;
    expect(modal).not.toBeNull();
    modal.querySelector<HTMLElement>('[data-move-folder-option="qspace:folder-shared-edit"]')?.click();
    await nextTick();
    modal.querySelector<HTMLButtonElement>('[data-ump-confirm]')?.click();
    await flushPromises();

    expect(driveApi.moveFile).toHaveBeenCalledWith('file-1', 'folder-shared-edit');
  });

  it('allows Yandex files into shared edit folders but restricts Yandex folders to own folders in move modal and drop', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    // Yandex file in move dialog -> shared edit folder IS offered
    vm.onYandexUnifiedMove({
      items: [{ name: 'pic.jpg', path: '/pic.jpg', type: 'file' }],
      paths: ['/pic.jpg'],
    });
    await nextTick();
    const modalFile = document.body.querySelector('[data-unified-move-picker]') as HTMLElement;
    expect(modalFile.querySelector('[data-move-folder-option="qspace:folder-shared-edit"]')).not.toBeNull();
    vm.closeUnifiedMoveModal();
    await nextTick();

    // Yandex folder in move dialog -> shared edit folder is NOT offered
    vm.onYandexUnifiedMove({
      items: [{ name: 'Photos', path: '/Photos', type: 'dir' }],
      paths: ['/Photos'],
    });
    await nextTick();
    const modalDir = document.body.querySelector('[data-unified-move-picker]') as HTMLElement;
    expect(modalDir.querySelector('[data-move-folder-option="qspace:folder-target"]')).not.toBeNull();
    expect(modalDir.querySelector('[data-move-folder-option="qspace:folder-shared-edit"]')).toBeNull();
    vm.closeUnifiedMoveModal();
    await nextTick();

    // Drop Yandex folder onto shared edit folder -> blocked
    await vm.onDropGroupToFolder('folder-shared-edit', {
      source: 'sidebar',
      items: [{ key: 'yandex-folder:/Photos', id: '/Photos', kind: 'yandex-folder', path: '/Photos' }],
      keys: ['yandex-folder:/Photos'],
      count: 1,
    });
    expect(yandexDisk.importToQspace).not.toHaveBeenCalled();

    // Drop Yandex file onto shared edit folder -> allowed
    await vm.onDropGroupToFolder('folder-shared-edit', {
      source: 'sidebar',
      items: [{ key: 'yandex-file:/pic.jpg', id: '/pic.jpg', kind: 'yandex-file', path: '/pic.jpg' }],
      keys: ['yandex-file:/pic.jpg'],
      count: 1,
    });
    expect(yandexDisk.importToQspace).toHaveBeenCalledWith(['/pic.jpg'], 'folder-shared-edit');
  });

  it('restricts unknown or folder Yandex items to own folders (fail-safe) and allows known Yandex files into shared edit folders', async () => {
    const wrapper = mountDashboard();
    await flushPromises();
    const vm = wrapper.vm as any;

    // Open Yandex section so DashboardYandexDisk is mounted
    vm.selectDashboardSection({ kind: 'yandex', path: '/' });
    await flushPromises();
    await nextTick();

    const yandexView = wrapper.findComponent({ name: 'DashboardYandexDisk' });
    expect(yandexView.exists()).toBe(true);

    // Report only visible Yandex files (a selected folder hidden by search is NOT in any list)
    yandexView.vm.$emit('items', [{ name: 'pic.jpg', path: '/pic.jpg', type: 'file' }]);
    await nextTick();

    // 1. Context menu import-to-qspace with a Yandex folder -> only own folders offered
    yandexView.vm.$emit('import-to-qspace', ['/Photos'], [{ name: 'Photos', path: '/Photos', type: 'dir' }]);
    await nextTick();
    let modal = document.body.querySelector('[data-unified-move-picker]') as HTMLElement;
    expect(modal.querySelector('[data-move-folder-option="qspace:folder-target"]')).not.toBeNull();
    expect(modal.querySelector('[data-move-folder-option="qspace:folder-shared-edit"]')).toBeNull();
    vm.closeUnifiedMoveModal();
    await nextTick();

    // 2. Context menu import-to-qspace with a known Yandex file -> shared edit folder IS offered
    yandexView.vm.$emit('import-to-qspace', ['/pic.jpg'], [{ name: 'pic.jpg', path: '/pic.jpg', type: 'file' }]);
    await nextTick();
    modal = document.body.querySelector('[data-unified-move-picker]') as HTMLElement;
    expect(modal.querySelector('[data-move-folder-option="qspace:folder-shared-edit"]')).not.toBeNull();
    vm.closeUnifiedMoveModal();
    await nextTick();

    // 3. Multiselect move with a folder hidden by search (not in yandexFiles) -> fail-safe: own folders only
    vm.openUnifiedMoveForKeys(['yandex:/HiddenFolder']);
    await nextTick();
    modal = document.body.querySelector('[data-unified-move-picker]') as HTMLElement;
    expect(modal.querySelector('[data-move-folder-option="qspace:folder-target"]')).not.toBeNull();
    expect(modal.querySelector('[data-move-folder-option="qspace:folder-shared-edit"]')).toBeNull();
    vm.closeUnifiedMoveModal();
    await nextTick();

    // 4. Multiselect move with a known Yandex file -> shared edit folder IS offered
    vm.openUnifiedMoveForKeys(['yandex:/pic.jpg']);
    await nextTick();
    modal = document.body.querySelector('[data-unified-move-picker]') as HTMLElement;
    expect(modal.querySelector('[data-move-folder-option="qspace:folder-shared-edit"]')).not.toBeNull();
    vm.closeUnifiedMoveModal();
    await nextTick();

    // 5. openYandexMove / openDirectYandexMove with a path not in any list -> fail-safe: own folders only
    vm.openYandexMove(['/UnknownPath']);
    await nextTick();
    modal = document.body.querySelector('[data-unified-move-picker]') as HTMLElement;
    expect(modal.querySelector('[data-move-folder-option="qspace:folder-shared-edit"]')).toBeNull();
    vm.closeUnifiedMoveModal();
    await nextTick();

    vm.openDirectYandexMove(['/UnknownPath']);
    await nextTick();
    modal = document.body.querySelector('[data-unified-move-picker]') as HTMLElement;
    expect(modal.querySelector('[data-move-folder-option="qspace:folder-shared-edit"]')).toBeNull();
    vm.closeUnifiedMoveModal();
    await nextTick();

    // 6. Leaving Yandex section clears yandexFiles cache -> stale path is treated as unknown (own folders only)
    vm.selectDashboardSection({ kind: 'home' });
    await flushPromises();
    await nextTick();
    vm.openYandexMove(['/pic.jpg']);
    await nextTick();
    modal = document.body.querySelector('[data-unified-move-picker]') as HTMLElement;
    expect(modal.querySelector('[data-move-folder-option="qspace:folder-shared-edit"]')).toBeNull();
    vm.closeUnifiedMoveModal();
  });
});
