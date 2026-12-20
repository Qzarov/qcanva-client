// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it } from 'vitest';
import { useI18n } from '../../composables/useI18n';
import DashboardAddDialog from './DashboardAddDialog.vue';

function createDragPayload(
  overrides: Partial<{
    types: string[];
    files: File[];
    items: Array<{ kind: string }>;
    dropEffect: string;
  }> = {},
) {
  return {
    types: [] as string[],
    files: [] as File[],
    items: [] as Array<{ kind: string }>,
    dropEffect: 'none',
    ...overrides,
  };
}

describe('DashboardAddDialog B-002 dropzone & immediate upload', () => {
  beforeEach(() => {
    useI18n().setLocale('en');
  });

  it('sets copy dropEffect, prevents dragleave flicker on inner children, and immediately emits import on drop/pick', async () => {
    const wrapper = mount(DashboardAddDialog, {
      props: {
        folders: [{ id: 'folder-1', name: 'Docs', depth: 0 }],
        initialFolderId: 'folder-1',
      },
    });

    const dropzone = wrapper.get('[data-add-drop]');
    const innerHint = dropzone.get('.dashboard-add-drop-hint');

    const dt = createDragPayload({ types: ['Files'] });
    await dropzone.trigger('dragenter', { dataTransfer: dt });
    expect(dropzone.classes()).toContain('over');
    expect(dt.dropEffect).toBe('copy');

    await dropzone.trigger('dragover', { dataTransfer: dt });
    expect(dropzone.classes()).toContain('over');

    // Moving from dropzone onto its child span must NOT clear .over
    await dropzone.trigger('dragleave', { relatedTarget: innerHint.element });
    expect(dropzone.classes()).toContain('over');

    // Leaving the dropzone to outside clears .over
    await dropzone.trigger('dragleave', { relatedTarget: null });
    expect(dropzone.classes()).not.toContain('over');

    // Dropping a file immediately emits import('file', [file], 'folder-1') without staging
    const dropped = new File(['hello'], 'report.pdf', { type: 'application/pdf' });
    await dropzone.trigger('drop', {
      dataTransfer: createDragPayload({ types: ['Files'], files: [dropped] }),
    });
    await flushPromises();

    expect(dropzone.classes()).not.toContain('over');
    expect(wrapper.find('[data-add-files]').exists()).toBe(false);
    expect(wrapper.emitted('import')).toEqual([['file', [dropped], 'folder-1']]);

    // Picking files via hidden <input> also immediately emits import('file', ...)
    const picked = new File(['img'], 'photo.png', { type: 'image/png' });
    const input = wrapper.get('[data-add-input]').element as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      value: [picked],
      configurable: true,
    });
    await wrapper.get('[data-add-input]').trigger('change');

    expect(wrapper.emitted('import')?.[1]).toEqual(['file', [picked], 'folder-1']);
  });

  it('accepts OS file drops anywhere on the dialog modal card for default file mode and ignores non-file drags', async () => {
    const wrapper = mount(DashboardAddDialog, {
      props: {
        folders: [{ id: 'folder-1', name: 'Docs', depth: 0 }],
        initialFolderId: 'folder-1',
      },
    });

    const modalCard = wrapper.get('[data-add-dialog]');
    const dropzone = wrapper.get('[data-add-drop]');

    // Non-file drag over modal card does not activate dropzone
    const textDrag = createDragPayload({ types: ['text/plain'] });
    await modalCard.trigger('dragover', { dataTransfer: textDrag });
    expect(dropzone.classes()).not.toContain('over');
    expect(textDrag.dropEffect).toBe('none');

    // OS file drag over modal card activates dropzone and drop uploads immediately
    const fileDrag = createDragPayload({ types: ['Files'] });
    await modalCard.trigger('dragenter', { dataTransfer: fileDrag });
    expect(dropzone.classes()).toContain('over');
    expect(fileDrag.dropEffect).toBe('copy');

    const dropped = new File(['data'], 'archive.zip', { type: 'application/zip' });
    await modalCard.trigger('drop', {
      dataTransfer: createDragPayload({ types: ['Files'], files: [dropped] }),
    });

    expect(dropzone.classes()).not.toContain('over');
    expect(wrapper.emitted('import')).toEqual([['file', [dropped], 'folder-1']]);
  });

  it('keeps staged validation list when initialImport is explicitly markdown/canvas/html', async () => {
    const wrapper = mount(DashboardAddDialog, {
      props: {
        folders: [{ id: 'folder-1', name: 'Docs', depth: 0 }],
        initialFolderId: 'folder-1',
        initialImport: 'markdown',
      },
    });

    const mdFile = new File(['# Heading'], 'guide.md', { type: 'text/markdown' });
    await wrapper.get('[data-add-drop]').trigger('drop', {
      dataTransfer: createDragPayload({ types: ['Files'], files: [mdFile] }),
    });
    await flushPromises();

    expect(wrapper.emitted('import')).toBeUndefined();
    expect(wrapper.find('[data-add-file="guide.md"]').exists()).toBe(true);

    await wrapper.get('[data-add-submit]').trigger('click');
    expect(wrapper.emitted('import')).toEqual([['markdown', [mdFile], 'folder-1']]);
  });

  it('B-074: disables creation tiles and upload dropzone via disabledItems, renders reasons, and blocks clicks/drops', async () => {
    const wrapper = mount(DashboardAddDialog, {
      props: {
        folders: [{ id: 'folder-1', name: 'Docs', depth: 0 }],
        initialFolderId: 'folder-1',
        disabledItems: {
          canvas: 'Not supported on Yandex Disk',
          doc: 'Not supported on Yandex Disk',
          html: 'Not supported on Yandex Disk',
          board: 'Not supported on Yandex Disk',
          album: 'Only in Q Space',
          upload: 'Read-only folder',
        },
      },
    });

    const canvasTile = wrapper.get('[data-add-create="canvas"]');
    expect(canvasTile.classes()).toContain('is-disabled');
    expect(canvasTile.attributes('disabled')).toBeDefined();
    expect(canvasTile.attributes('aria-disabled')).toBe('true');
    expect(canvasTile.attributes('title')).toBe('Not supported on Yandex Disk');
    expect(canvasTile.get('[data-add-disabled-reason]').text()).toBe('Not supported on Yandex Disk');

    const docTile = wrapper.get('[data-add-create="text-document"]');
    expect(docTile.classes()).toContain('is-disabled');
    expect(docTile.attributes('disabled')).toBeDefined();

    const htmlTile = wrapper.get('[data-add-create="html-document"]');
    expect(htmlTile.classes()).toContain('is-disabled');

    const boardTile = wrapper.get('[data-add-create="interactive-template"]');
    expect(boardTile.classes()).toContain('is-disabled');

    const albumTile = wrapper.get('[data-add-create="album"]');
    expect(albumTile.classes()).toContain('is-disabled');
    expect(albumTile.get('[data-add-disabled-reason]').text()).toBe('Only in Q Space');

    // Clicking a disabled tile must NOT expand the inline step or emit
    await canvasTile.trigger('click');
    expect(wrapper.find('[data-add-expand]').exists()).toBe(false);
    expect(wrapper.emitted('create')).toBeUndefined();

    // Non-disabled folder tile still expands and submits normally
    const folderTile = wrapper.get('[data-add-create="folder"]');
    expect(folderTile.classes()).not.toContain('is-disabled');
    expect(folderTile.attributes('disabled')).toBeUndefined();
    expect(folderTile.find('[data-add-disabled-reason]').exists()).toBe(false);

    await folderTile.trigger('click');
    await wrapper.get('[data-add-name]').setValue('Vacation');
    await wrapper.get('form[data-add-expand="folder"]').trigger('submit');
    expect(wrapper.emitted('create-folder')).toEqual([['Vacation', 'folder-1']]);

    // Upload dropzone disabled state blocks drag highlight and drop emit
    const dropzone = wrapper.get('[data-add-drop]');
    expect(dropzone.classes()).toContain('is-disabled');
    expect(dropzone.attributes('aria-disabled')).toBe('true');
    expect(dropzone.attributes('title')).toBe('Read-only folder');
    expect(dropzone.get('[data-add-disabled-reason]').text()).toBe('Read-only folder');

    const blockedFile = new File(['x'], 'blocked.txt', { type: 'text/plain' });
    await dropzone.trigger('dragenter', {
      dataTransfer: createDragPayload({ types: ['Files'] }),
    });
    expect(dropzone.classes()).not.toContain('over');

    await dropzone.trigger('drop', {
      dataTransfer: createDragPayload({ types: ['Files'], files: [blockedFile] }),
    });
    expect(wrapper.emitted('import')).toBeUndefined();
  });

  it('B-069: renders header inside UiModal body without conflicting grid/margin cascade rules', () => {
    const wrapper = mount(DashboardAddDialog, {
      props: {
        folders: [],
      },
    });

    const modal = wrapper.get('.ui-modal.dashboard-modal.dashboard-add-dialog[data-add-dialog]');
    const body = modal.get('.ui-modal-body');
    const addBody = body.get('.dashboard-add-body');
    const head = addBody.find('header.dashboard-modal-head.dashboard-add-head');
    expect(head.exists()).toBe(true);

    const actionsCss = readFileSync(resolve(__dirname, '../../styles/13-dashboard-actions.css'), 'utf8');
    const dialogsCss = readFileSync(resolve(__dirname, '../../styles/14-dashboard-dialogs.css'), 'utf8');

    // .dashboard-add-dialog must not declare display: grid (which would gap UiModal's grabber)
    const dialogBlockMatch = actionsCss.match(/\.dashboard-add-dialog\s*\{[^}]*\}/);
    expect(dialogBlockMatch).not.toBeNull();
    expect(dialogBlockMatch![0]).not.toMatch(/display:\s*grid/);

    // 14-dashboard-dialogs.css preserves zero margin-bottom on .dashboard-add-head
    expect(dialogsCss).toMatch(/\.dashboard-modal-head\.dashboard-add-head\s*\{[^}]*margin-bottom:\s*0/);
  });
});
