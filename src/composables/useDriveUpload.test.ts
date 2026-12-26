import { computed, ref } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { driveApi } from '../api/drive';
import * as clientMediaUpload from '../api/clientMediaUpload';
import { currentUploadConflictDialog, resetUploadConflictDialogs } from '../composables/uploadConflictDialog';
import { useDriveUpload } from '../composables/useDriveUpload';

vi.mock('../api/drive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/drive')>();
  return {
    ...actual,
    driveApi: {
      ...actual.driveApi,
      checkUploadConflicts: vi.fn().mockResolvedValue({ conflicts: [] }),
      uploadFile: vi.fn(),
    },
  };
});

describe('useDriveUpload client preview hook', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetUploadConflictDialogs();
    vi.mocked(driveApi.checkUploadConflicts).mockResolvedValue({ conflicts: [] });
  });

  it('triggers best-effort client preview upload using returned hash without failing upload', async () => {
    const hash = 'b'.repeat(64);
    const file = new File([new Uint8Array(16)], 'pic.jpg', { type: 'image/jpeg' });
    const loadCurrentFolder = vi.fn().mockResolvedValue(undefined);
    const previewSpy = vi
      .spyOn(clientMediaUpload, 'uploadClientPreviewForItems')
      .mockRejectedValue(new Error('preview failed'));

    vi.mocked(driveApi.uploadFile).mockReturnValue({
      promise: Promise.resolve({
        items: [
          {
            id: 'f1',
            name: 'pic.jpg',
            kind: 'photo',
            mime: 'image/jpeg',
            sizeBytes: 16,
            sortDate: '2025-01-01T00:00:00.000Z',
            updatedAt: '2025-01-01T00:00:00.000Z',
            ownerId: 'u1',
            folderId: 'folder-1',
            placed: false,
            hash,
          },
        ],
      }),
      abort: vi.fn(),
    });

    const { uploads, handleFilesUpload } = useDriveUpload({
      folderId: computed(() => 'folder-1'),
      loadCurrentFolder,
    });

    await handleFilesUpload([file]);

    expect(previewSpy).toHaveBeenCalledWith(file, [expect.objectContaining({ hash })]);
    expect(uploads.value[0]?.status).toBe('done');
    expect(loadCurrentFolder).toHaveBeenCalledTimes(1);
  });

  it('caps concurrent uploads at 4 workers', async () => {
    let active = 0;
    let peak = 0;
    const resolvers: Array<() => void> = [];

    vi.mocked(driveApi.uploadFile).mockImplementation(() => {
      active += 1;
      peak = Math.max(peak, active);
      return {
        promise: new Promise((resolve) => {
          resolvers.push(() => {
            active -= 1;
            resolve({ items: [] } as any);
          });
        }),
        abort: vi.fn(),
      };
    });

    const loadCurrentFolder = vi.fn().mockResolvedValue(undefined);
    const { uploads, handleFilesUpload } = useDriveUpload({
      folderId: computed(() => 'folder-1'),
      loadCurrentFolder,
    });

    const files = Array.from({ length: 7 }, (_, i) => new File(['x'], `f${i}.txt`, { type: 'text/plain' }));
    const run = handleFilesUpload(files);
    await Promise.resolve();
    await Promise.resolve();

    expect(driveApi.uploadFile).toHaveBeenCalledTimes(4);
    expect(peak).toBe(4);

    while (resolvers.length > 0) {
      resolvers.shift()!();
      await Promise.resolve();
      await Promise.resolve();
    }
    await run;

    expect(driveApi.uploadFile).toHaveBeenCalledTimes(7);
    expect(peak).toBe(4);
    expect(uploads.value.every((u) => u.status === 'done')).toBe(true);
  });

  it('prompts on upload conflict, forwards onConflict to driveApi.uploadFile, and aborts on cancel', async () => {
    const file = new File(['# v2'], 'notes.md', { type: 'text/markdown' });
    const loadCurrentFolder = vi.fn().mockResolvedValue(undefined);
    vi.mocked(driveApi.checkUploadConflicts).mockResolvedValue({
      conflicts: [
        {
          name: 'notes.md',
          existingId: 'f-1',
          existingName: 'notes.md',
          kind: 'text-document',
          resourceId: 'doc-1',
          sizeBytes: 10,
          updatedAt: '2026-12-07T00:00:00.000Z',
        },
      ],
    });
    vi.mocked(driveApi.uploadFile).mockReturnValue({
      promise: Promise.resolve({ items: [] }),
      abort: vi.fn(),
    });

    const { handleFilesUpload } = useDriveUpload({
      folderId: computed(() => 'folder-1'),
      loadCurrentFolder,
    });

    // 1. Cancel -> no uploadFile call, no folder reload
    const cancelRun = handleFilesUpload([file]);
    await Promise.resolve();
    await Promise.resolve();
    expect(currentUploadConflictDialog.value).not.toBeNull();
    currentUploadConflictDialog.value!.settle('cancel');
    await cancelRun;

    expect(driveApi.uploadFile).not.toHaveBeenCalled();
    expect(loadCurrentFolder).not.toHaveBeenCalled();

    // 2. Replace -> forwards { onProgress, onConflict: 'replace' }
    const replaceRun = handleFilesUpload([file]);
    await Promise.resolve();
    await Promise.resolve();
    expect(currentUploadConflictDialog.value).not.toBeNull();
    currentUploadConflictDialog.value!.settle('replace');
    await replaceRun;

    expect(driveApi.uploadFile).toHaveBeenCalledWith(
      'folder-1',
      file,
      expect.objectContaining({ onProgress: expect.any(Function), onConflict: 'replace' }),
    );
    expect(loadCurrentFolder).toHaveBeenCalledTimes(1);
  });

  it('snapshots targetFolderId before conflict modal so navigating folders mid-dialog uploads to the original folder', async () => {
    const folderIdRef = ref('folder-original');
    const file = new File(['# v2'], 'notes.md', { type: 'text/markdown' });
    const loadCurrentFolder = vi.fn().mockResolvedValue(undefined);
    vi.mocked(driveApi.checkUploadConflicts).mockResolvedValue({
      conflicts: [
        {
          name: 'notes.md',
          existingId: 'f-1',
          existingName: 'notes.md',
          kind: 'file',
          resourceId: null,
          sizeBytes: 10,
          updatedAt: '2026-12-07T00:00:00.000Z',
        },
      ],
    });
    vi.mocked(driveApi.uploadFile).mockReturnValue({
      promise: Promise.resolve({ items: [] }),
      abort: vi.fn(),
    });

    const { handleFilesUpload } = useDriveUpload({
      folderId: computed(() => folderIdRef.value),
      loadCurrentFolder,
    });

    const run = handleFilesUpload([file]);
    await Promise.resolve();
    await Promise.resolve();

    expect(currentUploadConflictDialog.value).not.toBeNull();
    // User switches active folder while the modal is open
    folderIdRef.value = 'folder-other';
    currentUploadConflictDialog.value!.settle('replace');
    await run;

    expect(driveApi.checkUploadConflicts).toHaveBeenCalledWith('folder-original', ['notes.md']);
    expect(driveApi.uploadFile).toHaveBeenCalledWith(
      'folder-original',
      file,
      expect.objectContaining({ onProgress: expect.any(Function), onConflict: 'replace' }),
    );
  });
});

describe('useDriveUpload while the hub drops its copy', () => {
  it('shows the sentence with a retry that uploads the same file again', async () => {
    vi.clearAllMocks();
    resetUploadConflictDialogs();
    vi.mocked(driveApi.checkUploadConflicts).mockResolvedValue({ conflicts: [] });
    vi.mocked(driveApi.uploadFile).mockReset();
    const busy = Object.assign(new Error('Q Hub сейчас освобождает место'), { status: 503, body: { code: 'hub_drop_in_progress' } });
    vi.mocked(driveApi.uploadFile)
      .mockImplementationOnce(() => ({ promise: Promise.reject(busy), abort: vi.fn() }))
      .mockImplementationOnce(() => ({ promise: Promise.resolve({ items: [] }), abort: vi.fn() }));
    const loadCurrentFolder = vi.fn().mockResolvedValue(undefined);
    const { uploads, handleFilesUpload } = useDriveUpload({ folderId: computed(() => 'folder-1'), loadCurrentFolder });
    const file = new File(['x'], 'x.txt');

    await handleFilesUpload([file]);
    expect(uploads.value[0]?.status).toBe('error');
    expect(uploads.value[0]?.errorMessage).toBe(busy.message);
    expect(driveApi.uploadFile).toHaveBeenCalledTimes(1);

    uploads.value[0]!.retry!();
    await vi.waitFor(() => expect(uploads.value[0]?.status).toBe('done'));
    expect(uploads.value[0]?.retry).toBeUndefined();
    expect(vi.mocked(driveApi.uploadFile).mock.calls[1]?.slice(0, 2)).toEqual(['folder-1', file]);
    expect(loadCurrentFolder).toHaveBeenCalledTimes(2);
  });
});
