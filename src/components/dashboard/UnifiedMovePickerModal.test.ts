// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';

const { yandexListMock } = vi.hoisted(() => ({
  yandexListMock: vi.fn(),
}));

vi.mock('../../api/yandexDisk', () => ({
  yandexDisk: {
    list: yandexListMock,
  },
}));

import UnifiedMovePickerModal from './UnifiedMovePickerModal.vue';
import { useI18n } from '../../composables/useI18n';

let wrapper: VueWrapper | null = null;

const sampleFolders = [
  { id: 'f-work', name: 'Работа', parentId: null, role: 'owner' },
  { id: 'f-sub', name: 'Отчёты', parentId: 'f-work', role: 'owner' },
  { id: 'f-ro', name: 'Только чтение', parentId: null, role: 'read' },
];

describe('UnifiedMovePickerModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useI18n().setLocale('ru');
    yandexListMock.mockResolvedValue({
      items: [
        { name: 'Фото', path: '/Фото', type: 'dir' },
        { name: 'readme.txt', path: '/readme.txt', type: 'file' },
      ],
    });
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
  });

  it('renders both Q Space and Yandex Disk trees, excludes read-only folders, and expands Yandex lazily', async () => {
    wrapper = mount(UnifiedMovePickerModal, {
      props: {
        open: true,
        sourceOrigin: 'qspace',
        folders: sampleFolders,
        yandexConnected: true,
        teleportDisabled: true,
      },
    });

    expect(wrapper.find('[data-move-folder-option="qspace:root"]').exists()).toBe(true);
    expect(wrapper.find('[data-move-folder-option="qspace:f-work"]').exists()).toBe(true);
    expect(wrapper.find('[data-move-folder-option="qspace:f-ro"]').exists()).toBe(false);
    expect(wrapper.find('[data-move-folder-option="yandex:/"]').exists()).toBe(true);

    // Same storage (qspace -> qspace): CTA says "Переместить сюда"
    expect(wrapper.get('[data-ump-confirm]').text()).toBe('Переместить сюда');

    // Expand Yandex root -> fetches subdirs and skips files
    await wrapper.get('[data-ump-yandex-expand="/"]').trigger('click');
    await flushPromises();
    expect(yandexListMock).toHaveBeenCalledWith('/', { limit: 200 });
    expect(wrapper.find('[data-move-folder-option="yandex:/Фото"]').exists()).toBe(true);
    expect(wrapper.find('[data-move-folder-option="yandex:/readme.txt"]').exists()).toBe(false);

    // Select Yandex subfolder -> crosses storage boundary -> CTA switches to "Скопировать сюда"
    await wrapper.get('[data-move-folder-option="yandex:/Фото"]').trigger('click');
    expect(wrapper.get('[data-ump-confirm]').text()).toBe('Скопировать сюда');

    await wrapper.get('[data-ump-confirm]').trigger('click');
    expect(wrapper.emitted('select-yandex')).toEqual([['/Фото']]);
  });

  it('switches CTA between Move here and Copy here for yandex and mixed origins', async () => {
    wrapper = mount(UnifiedMovePickerModal, {
      props: {
        open: true,
        sourceOrigin: 'yandex',
        folders: sampleFolders,
        yandexConnected: true,
        teleportDisabled: true,
      },
    });
    await flushPromises();

    // Default target for yandex origin is yandex root -> same storage -> "Переместить сюда"
    expect(wrapper.get('[data-ump-confirm]').text()).toBe('Переместить сюда');

    // Picking a Q Space folder crosses storage -> "Скопировать сюда"
    await wrapper.get('[data-move-folder-option="qspace:f-work"]').trigger('click');
    expect(wrapper.get('[data-ump-confirm]').text()).toBe('Скопировать сюда');
    await wrapper.get('[data-ump-confirm]').trigger('click');
    expect(wrapper.emitted('select-qspace')).toEqual([['f-work']]);

    // Mixed origin always shows "Скопировать сюда"
    await wrapper.setProps({ sourceOrigin: 'mixed' });
    expect(wrapper.get('[data-ump-confirm]').text()).toBe('Скопировать сюда');
  });

  it('respects disabledFolderIds and closes on Escape / Cancel', async () => {
    wrapper = mount(UnifiedMovePickerModal, {
      props: {
        open: true,
        sourceOrigin: 'qspace',
        folders: sampleFolders,
        disabledFolderIds: ['f-work'],
        teleportDisabled: true,
      },
    });

    const disabledRow = wrapper.get('[data-move-folder-option="qspace:f-work"]');
    expect(disabledRow.attributes('aria-disabled')).toBe('true');

    // Clicking disabled folder does NOT change selection away from root
    await disabledRow.trigger('click');
    await wrapper.get('[data-ump-confirm]').trigger('click');
    expect(wrapper.emitted('select-qspace')).toEqual([[null]]);

    // Cancel and Escape emit close
    await wrapper.get('[data-ump-cancel]').trigger('click');
    expect(wrapper.emitted('close')).toHaveLength(1);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(wrapper.emitted('close')).toHaveLength(2);
  });

  it('lists shared edit folders (including nested ones without accessible parent) and hides read-only folders', async () => {
    wrapper = mount(UnifiedMovePickerModal, {
      props: {
        open: true,
        sourceOrigin: 'qspace',
        folders: [
          ...sampleFolders,
          { id: 'f-shared-edit', name: 'Общая редактор', parentId: null, role: 'edit' },
          { id: 'f-shared-nested', name: 'Вложенная общая', parentId: 'f-unknown-parent', role: 'edit' },
        ],
        teleportDisabled: true,
      },
    });

    expect(wrapper.find('[data-move-folder-option="qspace:f-shared-edit"]').exists()).toBe(true);
    expect(wrapper.find('[data-move-folder-option="qspace:f-shared-nested"]').exists()).toBe(true);
    expect(wrapper.find('[data-move-folder-option="qspace:f-ro"]').exists()).toBe(false);

    await wrapper.get('[data-move-folder-option="qspace:f-shared-nested"]').trigger('click');
    await wrapper.get('[data-ump-confirm]').trigger('click');
    expect(wrapper.emitted('select-qspace')).toEqual([['f-shared-nested']]);
  });

  it('keeps the source branch collapsed on every open and requires a visible destination', async () => {
    wrapper = mount(UnifiedMovePickerModal, {
      props: { open: true, sourceOrigin: 'qspace', folders: sampleFolders, initialQspaceFolderId: 'f-sub', teleportDisabled: true },
    });
    const parent = '[data-move-folder-option="qspace:f-work"]';
    const child = '[data-move-folder-option="qspace:f-sub"]';
    expect(wrapper.get(parent).attributes('aria-expanded')).toBe('false');
    expect(wrapper.find(child).exists()).toBe(false);
    expect(wrapper.get('[data-ump-confirm]').attributes('disabled')).toBeDefined();
    await wrapper.get(parent).trigger('keydown', { key: 'ArrowRight' });
    await wrapper.get(child).trigger('click');
    await wrapper.get('[data-ump-confirm]').trigger('click');
    expect(wrapper.emitted('select-qspace')).toEqual([['f-sub']]);
    await wrapper.setProps({ open: false });
    await wrapper.setProps({ open: true, initialQspaceFolderId: 'f-work' });
    expect(wrapper.find(child).exists()).toBe(false);
    expect(wrapper.get(parent).attributes('aria-selected')).toBe('true');
  });

  it('does not preselect an invisible nested Yandex destination', async () => {
    wrapper = mount(UnifiedMovePickerModal, {
      props: { open: true, sourceOrigin: 'yandex', folders: sampleFolders, yandexConnected: true,
        initialYandexPath: '/Фото/2026', teleportDisabled: true },
    });
    await flushPromises();
    expect(wrapper.get('[data-move-folder-option="yandex:/Фото"]').attributes('aria-expanded')).toBe('false');
    expect(wrapper.get('[data-ump-confirm]').attributes('disabled')).toBeDefined();
    expect(yandexListMock).toHaveBeenCalledTimes(1);
  });

  it('keeps own nested folders under their parent with proper depth and guards cyclic parentId in initSelectionOnOpen', async () => {
    wrapper = mount(UnifiedMovePickerModal, {
      props: {
        open: true,
        sourceOrigin: 'qspace',
        folders: sampleFolders,
        teleportDisabled: true,
      },
    });

    // Nested own folder is collapsed under f-work initially (not promoted to root)
    expect(wrapper.find('[data-move-folder-option="qspace:f-sub"]').exists()).toBe(false);
    await wrapper.get('[data-move-folder-option="qspace:f-work"] .ump-chev').trigger('click');
    const parentRow = wrapper.get('[data-move-folder-option="qspace:f-work"]');
    const childRow = wrapper.get('[data-move-folder-option="qspace:f-sub"]');
    expect(parentRow.attributes('style')).toContain('padding-left: 26px');
    expect(childRow.attributes('style')).toContain('padding-left: 44px');

    wrapper.unmount();

    // Cyclic parentId must not hang initSelectionOnOpen
    wrapper = mount(UnifiedMovePickerModal, {
      props: {
        open: true,
        sourceOrigin: 'qspace',
        folders: [
          { id: 'cyc-a', name: 'Cycle A', parentId: 'cyc-b', role: 'owner' },
          { id: 'cyc-b', name: 'Cycle B', parentId: 'cyc-a', role: 'owner' },
        ],
        initialQspaceFolderId: 'cyc-a',
        teleportDisabled: true,
      },
    });
    await flushPromises();
    expect(wrapper.find('[data-unified-move-picker]').exists()).toBe(true);
  });
});
