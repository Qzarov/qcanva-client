// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { driveApi, type UploadConflictInfo } from '../api/drive';
import { useI18n } from './useI18n';
import {
  currentUploadConflictDialog,
  dismissUploadConflictDialog,
  resetUploadConflictDialogs,
  resolveUploadConflicts,
} from './uploadConflictDialog';
import UploadConflictDialogHost from '../components/UploadConflictDialogHost.vue';

function makeConflict(overrides: Partial<UploadConflictInfo> & { name: string }): UploadConflictInfo {
  return {
    existingId: `id-${overrides.name}`,
    existingName: overrides.name,
    kind: 'file',
    resourceId: null,
    sizeBytes: 128,
    updatedAt: '2026-12-07T00:00:00.000Z',
    ...overrides,
  };
}

describe('uploadConflictDialog & UploadConflictDialogHost', () => {
  let checkSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resetUploadConflictDialogs();
    useI18n().setLocale('ru');
    checkSpy = vi.spyOn(driveApi, 'checkUploadConflicts');
  });

  afterEach(() => {
    resetUploadConflictDialogs();
    vi.restoreAllMocks();
  });

  it('skips modal and returns default plan when there are no conflicts', async () => {
    checkSpy.mockResolvedValue({ conflicts: [] });
    const file = new File(['hello'], 'notes.md', { type: 'text/markdown' });

    const res = await resolveUploadConflicts('folder-1', [file]);

    expect(checkSpy).toHaveBeenCalledWith('folder-1', ['notes.md']);
    expect(currentUploadConflictDialog.value).toBeNull();
    expect(res).toEqual({ cancelled: false, plan: [{ file }] });
  });

  it('renders single-file conflict dialog and handles replace, keep-both, and cancel', async () => {
    const wrapper = mount(UploadConflictDialogHost, { attachTo: document.body });
    const file = new File(['v2'], 'DRAFT.MD', { type: 'text/markdown' });
    checkSpy.mockResolvedValue({
      conflicts: [makeConflict({ name: 'draft.md', existingName: 'draft.md', kind: 'text-document', resourceId: 'doc-1' })],
    });

    // 1. Replace (case-insensitive match on file.name)
    const replacePromise = resolveUploadConflicts('folder-1', [file]);
    await flushPromises();

    expect(wrapper.find('[data-upload-conflict-dialog]').exists()).toBe(true);
    expect(wrapper.find('#upload-conflict-title').text()).toBe('Файл уже существует');
    expect(wrapper.find('#upload-conflict-body').text()).toContain('draft.md');
    expect(wrapper.find('[data-upload-conflict-history-note]').exists()).toBe(true);

    await wrapper.get('[data-upload-conflict-replace]').trigger('click');
    await flushPromises();

    await expect(replacePromise).resolves.toEqual({
      cancelled: false,
      plan: [{ file, onConflict: 'replace', replacedDoc: true }],
    });

    // 2. Keep both
    const keepBothPromise = resolveUploadConflicts('folder-1', [file]);
    await flushPromises();
    await wrapper.get('[data-upload-conflict-keep-both]').trigger('click');
    await flushPromises();

    await expect(keepBothPromise).resolves.toEqual({
      cancelled: false,
      plan: [{ file, onConflict: 'keep-both' }],
    });

    // 3. Cancel via Escape / backdrop
    const cancelPromise = resolveUploadConflicts('folder-1', [file]);
    await flushPromises();
    await wrapper.get('[data-upload-conflict-backdrop]').trigger('click');
    await flushPromises();

    await expect(cancelPromise).resolves.toEqual({ cancelled: true, plan: [] });

    wrapper.unmount();
  });

  it('disables Replace when all conflicts are read-only-doc and allows Keep both', async () => {
    const wrapper = mount(UploadConflictDialogHost, { attachTo: document.body });
    const file = new File(['{}'], 'Board.qcanvas', { type: 'application/json' });
    checkSpy.mockResolvedValue({
      conflicts: [makeConflict({ name: 'Board.qcanvas', kind: 'read-only-doc', resourceId: 'canvas-1' })],
    });

    const promise = resolveUploadConflicts('folder-1', [file]);
    await flushPromises();

    const replaceBtn = wrapper.get('[data-upload-conflict-replace]');
    expect((replaceBtn.element as HTMLButtonElement).disabled).toBe(true);
    expect(wrapper.find('[data-upload-conflict-history-note]').exists()).toBe(false);

    await wrapper.get('[data-upload-conflict-keep-both]').trigger('click');
    await flushPromises();

    await expect(promise).resolves.toEqual({
      cancelled: false,
      plan: [{ file, onConflict: 'keep-both' }],
    });

    wrapper.unmount();
  });

  it('shows mixed read-only note and keeps read-only items as copies while replacing writable items', async () => {
    const wrapper = mount(UploadConflictDialogHost, { attachTo: document.body });
    const roFile = new File(['{}'], 'diagram.qcanvas');
    const mdFile = new File(['# doc'], 'spec.md');
    const binFile = new File(['123'], 'archive.zip');
    const freshFile = new File(['ok'], 'brand-new.txt');

    checkSpy.mockResolvedValue({
      conflicts: [
        makeConflict({ name: 'diagram.qcanvas', kind: 'read-only-doc', resourceId: 'c-1' }),
        makeConflict({ name: 'spec.md', kind: 'text-document', resourceId: 'd-1' }),
        makeConflict({ name: 'archive.zip', kind: 'file' }),
      ],
    });

    const promise = resolveUploadConflicts('folder-1', [roFile, mdFile, binFile, freshFile]);
    await flushPromises();

    expect(wrapper.find('[data-upload-conflict-history-note]').exists()).toBe(true);
    expect(wrapper.find('[data-upload-conflict-mixed-readonly-note]').exists()).toBe(true);
    expect((wrapper.get('[data-upload-conflict-replace]').element as HTMLButtonElement).disabled).toBe(false);

    await wrapper.get('[data-upload-conflict-replace]').trigger('click');
    await flushPromises();

    await expect(promise).resolves.toEqual({
      cancelled: false,
      plan: [
        { file: roFile, onConflict: 'keep-both' },
        { file: mdFile, onConflict: 'replace', replacedDoc: true },
        { file: binFile, onConflict: 'replace', replacedDoc: false },
        { file: freshFile },
      ],
    });

    wrapper.unmount();
  });

  it('caps multi-file list at 5 visible entries and renders overflow counter', async () => {
    const wrapper = mount(UploadConflictDialogHost, { attachTo: document.body });
    const files = Array.from({ length: 7 }, (_, idx) => new File(['x'], `file-${idx + 1}.txt`));
    checkSpy.mockResolvedValue({
      conflicts: files.map((file) => makeConflict({ name: file.name })),
    });

    const promise = resolveUploadConflicts('folder-1', files);
    await flushPromises();

    expect(wrapper.find('#upload-conflict-title').text()).toBe('Найдены совпадения имён (7)');
    expect(wrapper.findAll('[data-conflict-kind]')).toHaveLength(5);
    expect(wrapper.get('[data-upload-conflict-more]').text()).toBe('и ещё 2');

    expect(dismissUploadConflictDialog()).toBe(true);
    await flushPromises();
    await expect(promise).resolves.toEqual({ cancelled: true, plan: [] });

    wrapper.unmount();
  });

  it('falls back gracefully to uploading when checkUploadConflicts rejects', async () => {
    checkSpy.mockRejectedValue(new Error('503 service unavailable'));
    const file = new File(['abc'], 'fallback.md');

    const res = await resolveUploadConflicts('folder-1', [file]);

    expect(currentUploadConflictDialog.value).toBeNull();
    expect(res).toEqual({ cancelled: false, plan: [{ file }] });
  });
});
