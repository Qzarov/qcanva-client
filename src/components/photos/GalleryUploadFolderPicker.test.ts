// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useI18n } from '../../composables/useI18n';
import GalleryUploadFolderPicker from './GalleryUploadFolderPicker.vue';

vi.mock('../../api/yandexDisk', () => ({
  yandexDisk: {
    list: vi.fn().mockResolvedValue({ items: [], total: 0 }),
  },
}));

describe('GalleryUploadFolderPicker B-069 UiModal migration & overflow guard', () => {
  beforeEach(() => {
    useI18n().setLocale('en');
  });

  it('wraps picker inside UiModal with canonical dashboard-modal surface classes', async () => {
    const wrapper = mount(GalleryUploadFolderPicker, {
      props: {
        folders: [
          { id: 'f-1', name: 'Camera Roll', parentId: null, role: 'owner' },
          { id: 'f-ro', name: 'Shared Read Only', parentId: null, role: 'read', shared: true },
        ],
        initialFolderId: 'f-1',
      },
    });
    await flushPromises();

    expect(wrapper.find('.ui-modal-backdrop.gufp-backdrop').exists()).toBe(true);
    const modal = wrapper.get('.ui-modal.dashboard-modal.gufp-dialog[data-gallery-upload-folder-picker]');
    expect(modal.attributes('role')).toBe('dialog');
    expect(modal.attributes('aria-modal')).toBe('true');
    expect(modal.find('.ui-modal-body').exists()).toBe(true);
    expect(modal.find('.ui-modal-grabber').exists()).toBe(true);

    // Writable folder is shown, read-only folder is filtered out
    expect(wrapper.find('[data-upload-folder-option="qspace:f-1"]').exists()).toBe(true);
    expect(wrapper.find('[data-upload-folder-option="qspace:f-ro"]').exists()).toBe(false);

    wrapper.unmount();
  });

  it('emits confirm with selected folder and close on cancel, close button, backdrop click, and Escape', async () => {
    const wrapper = mount(GalleryUploadFolderPicker, {
      attachTo: document.body,
      props: {
        folders: [
          { id: 'f-1', name: 'Trips', parentId: null, role: 'owner' },
          { id: 'f-2', name: 'Summer', parentId: 'f-1', role: 'owner' },
        ],
        initialFolderId: 'f-2',
      },
    });
    await flushPromises();

    // Pre-selected nested folder is auto-expanded and confirmed
    await wrapper.get('[data-confirm-upload-folder]').trigger('click');
    expect(wrapper.emitted('confirm')).toEqual([[{ kind: 'qspace', folderId: 'f-2', label: 'Summer' }]]);

    // Cancel button emits close
    await wrapper.get('[data-gufp-cancel]').trigger('click');
    // Header close button emits close
    await wrapper.get('[data-gufp-close]').trigger('click');
    // Backdrop click emits close via UiModal
    await wrapper.get('.ui-modal-backdrop').trigger('click');
    // Window Escape emits close once
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushPromises();

    expect(wrapper.emitted('close')).toHaveLength(4);
    wrapper.unmount();
  });

  it('guards deeply nested folder rows against horizontal overflow', async () => {
    const deepFolders = [
      { id: 'd1', name: 'Level 1', parentId: null, role: 'owner' as const },
      { id: 'd2', name: 'Level 2', parentId: 'd1', role: 'owner' as const },
      { id: 'd3', name: 'Level 3', parentId: 'd2', role: 'owner' as const },
      { id: 'd4', name: 'Level 4 Very Long Folder Name That Must Ellipsize Cleanly Without Horizontal Scroll', parentId: 'd3', role: 'owner' as const },
    ];

    const wrapper = mount(GalleryUploadFolderPicker, {
      props: {
        folders: deepFolders,
        initialFolderId: 'd4',
      },
    });
    await flushPromises();

    const deepRow = wrapper.get('[data-upload-folder-option="qspace:d4"]');
    expect(deepRow.attributes('style')).toContain('padding-left: 80px');
    expect(deepRow.get('.gufp-name').text()).toContain('Level 4 Very Long Folder Name');

    const sfcSource = readFileSync(resolve(__dirname, './GalleryUploadFolderPicker.vue'), 'utf8');
    expect(sfcSource).toMatch(/\.gufp-body\s*\{[^}]*overflow-x:\s*hidden/);
    expect(sfcSource).toMatch(/\.gufp-row\s*\{[^}]*min-width:\s*0[^}]*overflow:\s*hidden/s);
    expect(sfcSource).toMatch(/\.gufp-name\s*\{[^}]*min-width:\s*0[^}]*overflow:\s*hidden[^}]*text-overflow:\s*ellipsis/s);

    wrapper.unmount();
  });
});
