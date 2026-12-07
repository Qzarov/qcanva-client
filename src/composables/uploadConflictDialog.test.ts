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

  it('deduplicates case-colliding intra-batch filenames (Draft.md + draft.md) so only the first replaces and later ones keep-both', async () => {
    const wrapper = mount(UploadConflictDialogHost, { attachTo: document.body });
    const first = new File(['v1'], 'Draft.md', { type: 'text/markdown' });
    const second = new File(['v2'], 'draft.md', { type: 'text/markdown' });
    const freshA = new File(['a'], 'Note.txt', { type: 'text/plain' });
    const freshB = new File(['b'], 'note.txt', { type: 'text/plain' });

    // (a) With server conflict on draft.md + user chooses Replace
    checkSpy.mockResolvedValueOnce({
      conflicts: [makeConflict({ name: 'draft.md', existingName: 'draft.md', kind: 'text-document', resourceId: 'doc-1' })],
    });
    const replacePromise = resolveUploadConflicts('folder-1', [first, second, freshA, freshB]);
    await flushPromises();
    await wrapper.get('[data-upload-conflict-replace]').trigger('click');
    await flushPromises();

    await expect(replacePromise).resolves.toEqual({
      cancelled: false,
      plan: [
        { file: first, onConflict: 'replace', replacedDoc: true },
        { file: second, onConflict: 'keep-both' },
        { file: freshA },
        { file: freshB, onConflict: 'keep-both' },
      ],
    });

    // (b) Without server conflicts, 2nd intra-batch case-colliding file still gets keep-both
    checkSpy.mockResolvedValueOnce({ conflicts: [] });
    await expect(resolveUploadConflicts('folder-1', [first, second])).resolves.toEqual({
      cancelled: false,
      plan: [
        { file: first },
        { file: second, onConflict: 'keep-both' },
      ],
    });

    wrapper.unmount();
  });

  it('handles Escape and Tab focus trapping from document.body after clicking non-interactive text', async () => {
    const wrapper = mount(UploadConflictDialogHost, { attachTo: document.body });
    const file = new File(['x'], 'report.pdf');
    checkSpy.mockResolvedValue({
      conflicts: [makeConflict({ name: 'report.pdf', kind: 'file' })],
    });

    const promise = resolveUploadConflicts('folder-1', [file]);
    await flushPromises();

    // Simulate focus dropping back to document.body after clicking non-interactive text
    (document.activeElement as HTMLElement | null)?.blur?.();
    document.body.focus();

    // Tab from document.body must pull focus back inside the dialog
    const tabEvent = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
    window.dispatchEvent(tabEvent);
    expect(tabEvent.defaultPrevented).toBe(true);
    expect(wrapper.get('[data-upload-conflict-dialog]').element.contains(document.activeElement)).toBe(true);

    // Drop focus to document.body again and press Escape -> cancels dialog cleanly in capture phase
    (document.activeElement as HTMLElement | null)?.blur?.();
    const bubbleEscapeSpy = vi.fn();
    window.addEventListener('keydown', bubbleEscapeSpy);
    const escEvent = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
    window.dispatchEvent(escEvent);
    window.removeEventListener('keydown', bubbleEscapeSpy);
    await flushPromises();

    expect(escEvent.defaultPrevented).toBe(true);
    expect(bubbleEscapeSpy).not.toHaveBeenCalled();
    await expect(promise).resolves.toEqual({ cancelled: true, plan: [] });

    wrapper.unmount();
  });
});
