// @vitest-environment jsdom

import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardView from './DashboardView.vue';
import { ApiError, isAuthenticated, resourceFolders } from '../api/client';
import { resolveUploadConflicts } from '../composables/uploadConflictDialog';
import { driveApi, parseUploadAnswer } from '../api/drive';
import { plansApi } from '../api/plans';
import { spacesApi } from '../api/spaces';
import { useI18n } from '../composables/useI18n';
import { useToast } from '../composables/useToast';
import { useActivityJournal } from '../composables/useActivityJournal';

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

vi.mock('../api/spaces', async () => {
  const actual = await vi.importActual<typeof import('../api/spaces')>('../api/spaces');
  return {
    ...actual,
    spacesApi: {
      ...actual.spacesApi,
      list: vi.fn().mockResolvedValue({ spaces: [{ id: 'sp-1', name: 'Trip', role: 'owner', itemCount: 0 }] }),
      create: vi.fn().mockResolvedValue({ id: 'sp-new', name: 'Fresh' }),
      addItems: vi.fn(),
      addQspaceFolder: vi.fn(),
      addYandexFolder: vi.fn(),
    },
  };
});

vi.mock('../composables/uploadConflictDialog', async () => {
  const actual = await vi.importActual<typeof import('../composables/uploadConflictDialog')>('../composables/uploadConflictDialog');
  return { ...actual, resolveUploadConflicts: vi.fn(actual.resolveUploadConflicts) };
});

vi.mock('../composables/appDialog', async () => ({
  ...(await vi.importActual<typeof import('../composables/appDialog')>('../composables/appDialog')),
  promptDialog: vi.fn().mockResolvedValue('Fresh'),
}));

enableAutoUnmount(afterEach);

const SENTENCE = 'A folder that is not stored on Q Hub is involved, so this cannot be shared or moved. First switch on “Keep on Q Hub” for the folder that has this rule';
/** What the hub answers, turned into the error the client throws for it. */
function hubError(status: number, code: string): Error {
  try {
    parseUploadAnswer(status, JSON.stringify({ code, message: 'raw' }));
  } catch (err) {
    return err as Error;
  }
  throw new Error('expected an error');
}
const refuse = () => Promise.reject(hubError(409, 'hub_rule_active'));
const busy = () => ({
  promise: (async () => parseUploadAnswer(503, JSON.stringify({ code: 'hub_drop_in_progress', message: 'raw' })))(),
  abort: vi.fn(),
});

async function mountDashboard() {
  const wrapper = mount(DashboardView, { global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } } } as any);
  await flushPromises();
  return { wrapper, vm: wrapper.vm as any };
}

const drag = (items: Array<{ key: string; id: string; kind: string }>) => ({
  source: 'feed', items, keys: items.map((item) => item.key), count: items.length,
});
const fileEntry = { key: 'drive-file:file-1', id: 'file-1', kind: 'drive-file' };
const folderEntry = { key: 'folder:folder-target', id: 'folder-target', kind: 'folder' };
const png = (name = 'diagram.png') => new File(['png'], name, { type: 'image/png' });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isAuthenticated).mockReturnValue(true);
  vi.mocked(spacesApi.addItems).mockReset().mockResolvedValue({ added: 1 } as never);
  vi.mocked(spacesApi.addQspaceFolder).mockReset().mockResolvedValue({} as never);
  useI18n().setLocale('en');
  useToast().toasts.value = [];
  const journal = useActivityJournal();
  for (const task of [...journal.tasks.value]) journal.removeTask(task.id);
});

const toastTexts = () => useToast().toasts.value.map((toast) => toast.message);
const journalErrors = () => useActivityJournal().tasks.value.filter((task) => task.status === 'error').map((task) => task.detail);
/** «Saved, not added to the Space», said where it stays and everywhere in the app. */
function expectNotAdded(reason: string) {
  const text = `The file is saved but was not added to “Trip”: ${reason}`;
  expect(toastTexts()).toContain(text);
  expect(journalErrors()).toContain(text);
}

describe('DashboardView: the hub refuses to add to a Space', () => {
  it.each([
    ['a file', [fileEntry], 'addItems' as const],
    ['a folder', [folderEntry], 'addQspaceFolder' as const],
  ])('says why when %s is dragged onto a Space', async (_what, items, method) => {
    vi.mocked(spacesApi[method]).mockImplementation(refuse);
    const { vm } = await mountDashboard();
    await vm.onDropGroupToAlbum('sp-1', drag(items));
    await flushPromises();
    expect(vm.feedback).toMatchObject({ type: 'error' });
    expect(JSON.stringify(vm.feedback)).toContain(SENTENCE);
  });

  it('keeps the refusal on screen when the rest of the drag was added', async () => {
    vi.mocked(spacesApi.addQspaceFolder).mockImplementation(refuse);
    const { vm } = await mountDashboard();
    await vm.onDropGroupToAlbum('sp-1', drag([fileEntry, folderEntry]));
    await flushPromises();
    expect(vm.feedback).toMatchObject({ type: 'error' });
    expect(JSON.stringify(vm.feedback)).toContain(SENTENCE);
  });

  it('says why for the gallery sidebar drop, also when part of it was added', async () => {
    vi.mocked(spacesApi.addQspaceFolder).mockImplementation(refuse);
    const { vm } = await mountDashboard();
    await vm.onGalleryDropAlbum('sp-1', ['file-1'], ['folder-target']);
    await flushPromises();
    expect(vm.feedback).toMatchObject({ type: 'error' });
    expect(JSON.stringify(vm.feedback)).toContain(SENTENCE);
  });

  it.each([
    ['dropped on the open Space', async (vm: any) => vm.onGalleryUploadFilesToTarget({ files: [png()], target: { kind: 'qspace', folderId: 'root' } })],
    ['picked with «+»', async (vm: any) => vm.onGalleryFabUploadInputChange({ target: { files: [png()], value: '' } })],
  ])('says why when a file %s uploads but the Space refuses it', async (_how, upload) => {
    vi.mocked(spacesApi.addItems).mockImplementation(refuse);
    const { vm } = await mountDashboard();
    vm.galleryAlbumId = 'sp-1';
    await upload(vm);
    await flushPromises();
    expectNotAdded(SENTENCE);
  });

  it.each([
    [404, 'space_not_found'],
    [403, 'forbidden'],
  ])('says the Space is gone or closed (%i) in its own words, never the hub\'s', async (status, code) => {
    vi.mocked(spacesApi.addItems).mockRejectedValue(new ApiError(status, 'raw hub text', { code }));
    const { vm } = await mountDashboard();
    vm.galleryAlbumId = 'sp-1';
    await vm.onGalleryUploadFilesToTarget({ files: [png()], target: { kind: 'qspace', folderId: 'root' } });
    await flushPromises();
    expectNotAdded('The Space was deleted or you no longer have access to it');
    expect(JSON.stringify([toastTexts(), journalErrors()])).not.toContain('raw hub text');
  });

  it('keeps the first refusal when a later part fails for another reason or succeeds', async () => {
    vi.mocked(spacesApi.addItems).mockImplementation(refuse);
    vi.mocked(spacesApi.addQspaceFolder).mockRejectedValueOnce(new ApiError(409, 'raw', { code: 'space_source_exists' }));
    const { vm } = await mountDashboard();
    await vm.onGalleryDropAlbum('sp-1', ['file-1'], ['folder-target', 'folder-archive']);
    await flushPromises();
    expect(vm.feedback).toMatchObject({ type: 'error', message: `Added to the Space: 1, not added: 2. ${SENTENCE}` });
  });

  it.each([
    ['the tiles', (vm: any) => vm.onDropGroupToAlbum('sp-1', drag([fileEntry, folderEntry]))],
    ['the sidebar', (vm: any) => vm.onGalleryDropAlbum('sp-1', ['file-1'], ['folder-target'])],
  ])('tells what went in and what was refused after a drag from %s', async (_where, run) => {
    vi.mocked(spacesApi.addQspaceFolder).mockImplementation(refuse);
    const { vm } = await mountDashboard();
    await run(vm);
    await flushPromises();
    expect(vm.feedback).toMatchObject({ type: 'error', message: `Added to the Space: 1, not added: 1. ${SENTENCE}` });
  });
});

describe('DashboardView: «new Space» from the context menu, refused', () => {
  it('says the new Space was created but is empty', async () => {
    vi.spyOn(plansApi, 'mine').mockResolvedValue({ plan: { canCreateSpaces: true } } as never);
    vi.mocked(spacesApi.addItems).mockImplementation(refuse);
    const { vm } = await mountDashboard();
    const entry = { key: 'drive-file:file-1', id: 'file-1', kind: 'file', name: 'a.png' };
    await vm.onCtxMenuAddToAlbum(undefined, [entry]);
    await flushPromises();
    expect(vm.feedback).toMatchObject({ type: 'error', message: `The new Space was created but is empty. ${SENTENCE}` });
    expect(spacesApi.addItems).toHaveBeenLastCalledWith('sp-new', ['file-1']);
  });
});

describe('DashboardView upload panel: «Retry» after Q Hub was busy', () => {
  const drop = async (wrapper: any, file: File) => {
    await wrapper.get('[data-dashboard-dropzone]').trigger('drop', { dataTransfer: { types: ['Files'], files: [file] } });
    await flushPromises();
  };

  it('is offered only on a row the busy hub refused, and sends the file again', async () => {
    vi.mocked(driveApi.uploadFile).mockImplementationOnce(busy);
    const { wrapper, vm } = await mountDashboard();
    await drop(wrapper, png());
    const retry = wrapper.get('[data-upload-retry="diagram.png"]');
    expect(retry.text()).toBe(useI18n().t('retry'));
    await retry.trigger('click');
    await flushPromises();
    expect(driveApi.uploadFile).toHaveBeenCalledTimes(2);
    expect(vm.uploads.map((row: { status: string }) => row.status)).toEqual(['done']);
    expect(wrapper.find('[data-upload-retry]').exists()).toBe(false);
  });

  it('is absent while uploading, when done, after cancelling and after other errors', async () => {
    vi.mocked(driveApi.uploadFile).mockImplementationOnce(() => ({ promise: new Promise(() => {}), abort: vi.fn() }));
    const { wrapper, vm } = await mountDashboard();
    void vm.onDropExternalFilesToFolder('folder-target', [png('running.png')]);
    await flushPromises();
    expect(wrapper.get('[data-upload-item="running.png"]').text()).not.toContain(useI18n().t('driveUploadStatusCancelled'));
    expect(wrapper.find('[data-upload-retry]').exists()).toBe(false);

    vm.cancelUpload(vm.uploads[0].id);
    await flushPromises();
    expect(wrapper.get('[data-upload-item="running.png"]').text()).toContain(useI18n().t('driveUploadStatusCancelled'));
    expect(wrapper.find('[data-upload-retry]').exists()).toBe(false);

    await drop(wrapper, png('fine.png'));
    expect(wrapper.get('[data-upload-item="fine.png"]').text()).not.toContain(useI18n().t('driveUploadStatusCancelled'));
    vi.mocked(driveApi.uploadFile).mockImplementationOnce(() => ({
      promise: (async () => parseUploadAnswer(409, JSON.stringify({ code: 'hub_rule_device_only' })))(),
      abort: vi.fn(),
    }));
    await drop(wrapper, png('ruled.png'));
    expect(wrapper.get('[data-upload-item="ruled.png"]').text()).not.toContain(useI18n().t('driveUploadStatusCancelled'));
    expect(wrapper.find('[data-upload-retry]').exists()).toBe(false);
  });

  it('sends the retried file to the same folder once, however many times it is pressed', async () => {
    vi.mocked(driveApi.uploadFile).mockImplementationOnce(busy);
    const { wrapper, vm } = await mountDashboard();
    await vm.onDropExternalFilesToFolder('folder-target', [png()]);
    await flushPromises();
    const button = wrapper.get('[data-upload-retry="diagram.png"]').element as HTMLButtonElement;
    button.click();
    button.click();
    await flushPromises();
    expect(driveApi.uploadFile).toHaveBeenCalledTimes(2);
    expect(vi.mocked(driveApi.uploadFile).mock.calls.map((call) => call[0])).toEqual(['folder-target', 'folder-target']);
  });

  it('retries from the journal after the dashboard is gone and shows how it ended', async () => {
    vi.mocked(driveApi.uploadFile).mockImplementationOnce(busy);
    vi.mocked(spacesApi.addItems).mockImplementation(refuse);
    const { wrapper, vm } = await mountDashboard();
    vm.galleryAlbumId = 'sp-1';
    await vm.onGalleryFabUploadInputChange({ target: { files: [png()], value: '' } });
    await flushPromises();
    const task = useActivityJournal().tasks.value.find((item) => item.status === 'error' && item.retry)!;
    wrapper.unmount();
    task.retry!();
    await flushPromises();
    expect(useActivityJournal().tasks.value.some((item) => item.title === 'diagram.png' && item.status === 'done')).toBe(true);
    expectNotAdded(SENTENCE);
  });

  it('adds a first upload to the Space it was started from, not to the one open when it ends', async () => {
    let finish!: () => void;
    vi.mocked(driveApi.uploadFile).mockImplementationOnce(() => ({
      promise: new Promise((resolve) => { finish = () => resolve({ items: [{ id: 'late', name: 'diagram.png', kind: 'file' }] } as never); }),
      abort: vi.fn(),
    }));
    const { vm } = await mountDashboard();
    vm.galleryAlbumId = 'sp-1';
    const done = vm.onGalleryUploadFilesToTarget({ files: [png()], target: { kind: 'qspace', folderId: 'root' } });
    await flushPromises();
    vm.galleryAlbumId = 'sp-2';
    finish();
    await done;
    expect(spacesApi.addItems).toHaveBeenCalledWith('sp-1', ['late']);
    expect(spacesApi.addItems).toHaveBeenCalledTimes(1);
  });

  it('reloads the lists after a retried upload that replaced a text document', async () => {
    vi.mocked(driveApi.uploadFile).mockImplementationOnce(busy);
    const { wrapper } = await mountDashboard();
    const file = new File(['# Notes'], 'notes.md', { type: 'text/markdown' });
    vi.mocked(resolveUploadConflicts).mockResolvedValueOnce({ cancelled: false, plan: [{ file, replacedDoc: true }] } as never);
    await drop(wrapper, file);
    vi.mocked(resourceFolders.list).mockClear();
    await wrapper.get('[data-upload-retry="notes.md"]').trigger('click');
    await flushPromises();
    expect(resourceFolders.list).toHaveBeenCalled();
  });

  it('keeps the retried file in the Space the upload was started from, even after leaving it', async () => {
    vi.mocked(driveApi.uploadFile).mockImplementationOnce(busy);
    const { wrapper, vm } = await mountDashboard();
    vm.galleryAlbumId = 'sp-1';
    await vm.onGalleryUploadFilesToTarget({ files: [png()], target: { kind: 'qspace', folderId: 'root' } });
    await flushPromises();
    expect(spacesApi.addItems).not.toHaveBeenCalled();
    vm.galleryAlbumId = null;
    await wrapper.get('[data-upload-retry="diagram.png"]').trigger('click');
    await flushPromises();
    expect(spacesApi.addItems).toHaveBeenCalledWith('sp-1', ['uploaded-diagram.png']);
  });

  it('says why when the retried file uploads but the Space refuses it', async () => {
    vi.mocked(driveApi.uploadFile).mockImplementationOnce(busy);
    vi.mocked(spacesApi.addItems).mockImplementation(refuse);
    const { wrapper, vm } = await mountDashboard();
    vm.galleryAlbumId = 'sp-1';
    await vm.onGalleryFabUploadInputChange({ target: { files: [png()], value: '' } });
    await flushPromises();
    await wrapper.get('[data-upload-retry="diagram.png"]').trigger('click');
    await flushPromises();
    expectNotAdded(SENTENCE);
  });
});
