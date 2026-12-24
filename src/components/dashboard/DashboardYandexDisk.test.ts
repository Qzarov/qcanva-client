// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import DashboardYandexDisk from './DashboardYandexDisk.vue';
import ExplorerContextMenu from './ExplorerContextMenu.vue';
import { yandexDisk } from '../../api/yandexDisk';
import { useI18n } from '../../composables/useI18n';

vi.mock('../../api/yandexDisk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/yandexDisk')>();
  return {
    ...actual,
    yandexDisk: {
      ...actual.yandexDisk,
      list: vi.fn(),
      downloadLink: vi.fn().mockResolvedValue({ href: 'https://disk.yandex.ru/d/test' }),
      publish: vi.fn().mockResolvedValue({ publicUrl: 'https://yadi.sk/i/test' }),
      rename: vi.fn().mockResolvedValue({ path: '/renamed.pdf' }),
      remove: vi.fn().mockResolvedValue({}),
    },
  };
});

vi.mock('../../composables/useYandexDisk', () => ({
  useYandexDisk: () => ({
    status: ref({ enabled: true, connected: true, reconnectRequired: false, displayName: 'Vlad', login: 'vlad', email: null, avatarUrl: null }),
    load: vi.fn().mockResolvedValue(null),
    noteError: vi.fn(),
  }),
}));

enableAutoUnmount(afterEach);

describe('DashboardYandexDisk', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useI18n().setLocale('en');
    vi.mocked(yandexDisk.list).mockResolvedValue({
      item: {
        path: '/',
        name: 'Yandex Disk',
        type: 'dir',
        size: null,
        mime: null,
        mediaType: null,
        md5: null,
        createdAt: null,
        modifiedAt: null,
        publicUrl: null,
        previewUrl: null,
      },
      total: 2,
      offset: 0,
      limit: 50,
      items: [
        {
          path: '/Docs',
          name: 'Docs',
          type: 'dir',
          size: null,
          mime: null,
          mediaType: null,
          md5: null,
          createdAt: '2026-11-20T10:00:00Z',
          modifiedAt: '2026-11-20T10:00:00Z',
          publicUrl: null,
          previewUrl: null,
        },
        {
          path: '/report.pdf',
          name: 'report.pdf',
          type: 'file',
          size: 4096,
          mime: 'application/pdf',
          mediaType: null,
          md5: 'abc',
          createdAt: '2026-11-21T10:00:00Z',
          modifiedAt: '2026-11-21T10:00:00Z',
          publicUrl: null,
          previewUrl: null,
        },
      ],
    });
  });

  it('leaves uploading and adding to the dashboard «+»: the bar gets only the account', async () => {
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    const wrapper = mount(DashboardYandexDisk, { attachTo: document.body, props: { path: '/', viewMode: 'grid', selectedKeys: [], hideViewToggle: true, actionsTo: slot } });
    await flushPromises();
    expect(slot.querySelectorAll('button')).toHaveLength(1);
    expect(slot.querySelector('[data-yandex-account-trigger]')).not.toBeNull();
    expect(wrapper.find('[data-yandex-upload-btn], [data-yandex-add]').exists()).toBe(false);
    (slot.querySelector('[data-yandex-account-trigger]') as HTMLButtonElement).click();
    await flushPromises();
    expect(slot.querySelector('[data-yandex-disconnect]')).not.toBeNull();
    wrapper.unmount();
    slot.remove();
  });

  it('omits .card-select, removes top-right folder ⋯ (#4), and opens unified ExplorerContextMenu on ПКМ and single-card ⋯ (#2, #3)', async () => {
    const wrapper = mount(DashboardYandexDisk, {
      attachTo: document.body,
      props: {
        path: '/',
        viewMode: 'grid',
        selectedKeys: [],
      },
    });
    await flushPromises();

    // #4: top-right folder ⋯ button is removed, while account trigger remains accessible
    expect(wrapper.find('[data-yandex-folder-menu]').exists()).toBe(false);
    await wrapper.get('[data-yandex-account-trigger]').trigger('click');
    expect(wrapper.find('[data-yandex-account-menu]').exists()).toBe(true);
    expect(wrapper.find('[data-yandex-disconnect]').exists()).toBe(true);

    // No .card-select or [data-select-box] anywhere in Yandex Disk cards
    expect(wrapper.find('.card-select, [data-select-box]').exists()).toBe(false);
    expect(wrapper.find('[data-yandex-file] .q-tile-body').exists()).toBe(true);

    // #2: clicking ⋯ on a single card opens the EXACT same ExplorerContextMenu as ПКМ (no .card-menu)
    await wrapper.get('[data-yandex-file-menu="/report.pdf"]').trigger('click');
    expect(wrapper.find('.card-menu').exists()).toBe(false);
    expect(wrapper.find('[data-explorer-context-menu]').exists()).toBe(true);
    expect(wrapper.find('[data-ctx-action="move-unified"]').exists()).toBe(true);
    expect(wrapper.find('[data-ctx-action="rename"]').exists()).toBe(true);
    expect(wrapper.find('[data-ctx-action="download"]').exists()).toBe(true);
    expect(wrapper.find('[data-ctx-action="delete"]').exists()).toBe(true);

    // Clicking unified Move in context menu emits move and unified-move with file path
    await wrapper.get('[data-ctx-action="move-unified"]').trigger('click');
    expect(wrapper.emitted('move')?.[0]).toEqual([['/report.pdf']]);
    expect(wrapper.emitted('unified-move')?.[0]?.[0]).toMatchObject({ paths: ['/report.pdf'] });

    // Right-click folder card opens ExplorerContextMenu (identical actions to Sidebar Tree #15)
    await wrapper.get('[data-yandex-subfolder="/Docs"]').trigger('contextmenu');
    expect(wrapper.find('[data-explorer-context-menu]').exists()).toBe(true);
    expect(wrapper.find('[data-ctx-action="download"]').exists()).toBe(true);
    await wrapper.get('[data-ctx-action="open"]').trigger('click');
    expect(wrapper.emitted('navigate')?.[0]).toEqual(['/Docs']);

    // #3: when >1 items are selected, card ⋯ button is hidden and right-click emits show-multiselect-bar
    await wrapper.setProps({ selectedKeys: ['yandex:/Docs', 'yandex:/report.pdf'] });
    expect(wrapper.find('[data-yandex-file-menu="/report.pdf"]').exists()).toBe(false);
    await wrapper.get('[data-yandex-file="/report.pdf"]').trigger('contextmenu');
    expect(wrapper.emitted('show-multiselect-bar')?.[0]?.[0]).toMatchObject({
      keys: ['yandex:/Docs', 'yandex:/report.pdf'],
    });
    // And ExplorerContextMenu stays hidden on multi-select (#1)
    expect(wrapper.find('[data-explorer-context-menu]').exists()).toBe(false);
  });

  it('renders ExplorerTableView in table mode (#17) with resolved album names (#16) and row interactions', async () => {
    const wrapper = mount(DashboardYandexDisk, {
      attachTo: document.body,
      props: {
        path: '/',
        viewMode: 'table',
        selectedKeys: [],
        albumMemberships: {
          albums: [
            {
              id: 'alb-1',
              name: 'Work Docs',
              sourceFolderIds: [],
              coveredFolderIds: [],
              itemFileIds: [],
              itemResourceKeys: [],
              yandexSourcePaths: ['/Docs'],
              yandexItemPaths: ['/report.pdf'],
            },
          ],
        },
      },
    });
    await flushPromises();

    // Renders ExplorerTableView instead of grid cards
    expect(wrapper.find('[data-explorer-table]').exists()).toBe(true);
    expect(wrapper.find('[data-yandex-file="/report.pdf"]').exists()).toBe(false);

    const docsRow = wrapper.get('[data-row-key="yandex:/Docs"]');
    const fileRow = wrapper.get('[data-row-key="yandex:/report.pdf"]');
    expect(docsRow.text()).toContain('Work Docs');
    expect(fileRow.text()).toContain('Work Docs');

    // Click selects, dblclick navigates/opens
    await docsRow.trigger('click');
    const selectedEmits = wrapper.emitted('update:selectedKeys') ?? [];
    expect(selectedEmits[selectedEmits.length - 1]).toEqual([['yandex:/Docs']]);
    await docsRow.trigger('dblclick');
    expect(wrapper.emitted('navigate')?.[0]).toEqual(['/Docs']);

    // Row ⋯ button opens unified context menu
    await fileRow.get('[data-row-menu-btn="yandex:/report.pdf"]').trigger('click');
    expect(wrapper.find('[data-explorer-context-menu]').exists()).toBe(true);
    expect(wrapper.find('[data-ctx-action="download"]').exists()).toBe(true);

    // When >1 selected, row ⋯ button hides
    await wrapper.setProps({ selectedKeys: ['yandex:/Docs', 'yandex:/report.pdf'] });
    expect(wrapper.find('[data-row-menu-btn="yandex:/report.pdf"]').exists()).toBe(false);
  });

  it('has no upload button of its own and targets the right-clicked subfolder on Create -> Upload files', async () => {
    const wrapper = mount(DashboardYandexDisk, {
      attachTo: document.body,
      props: {
        path: '/',
        viewMode: 'grid',
        selectedKeys: [],
      },
    });
    await flushPromises();

    const inputEl = wrapper.get('[data-yandex-file-input]').element as HTMLInputElement;
    const clickSpy = vi.spyOn(inputEl, 'click').mockImplementation(() => {});

    // 1. The dashboard «+» asks for files through pickFiles(): the current path '/'
    (wrapper.vm as unknown as { pickFiles: () => void }).pickFiles();
    expect(clickSpy).toHaveBeenCalledTimes(1);

    const rootFile = new File(['hello'], 'clip.mp4', { type: 'video/mp4' });
    Object.defineProperty(inputEl, 'files', { value: [rootFile], configurable: true });
    await wrapper.get('[data-yandex-file-input]').trigger('change');
    expect(wrapper.emitted('upload')?.[0]).toEqual([[rootFile], '/']);

    // 2. Right-click subfolder '/Docs' -> Create -> Upload files targets '/Docs'
    await wrapper.get('[data-yandex-subfolder="/Docs"]').trigger('contextmenu');
    await wrapper.get('[data-ctx-action="create-submenu"]').trigger('click');
    await flushPromises();
    const uploadOption = document.body.querySelector('[data-ctx-create-option="upload"]') as HTMLElement | null;
    expect(uploadOption).not.toBeNull();
    expect(uploadOption?.textContent).toContain('Upload files');
    uploadOption?.click();
    await flushPromises();
    expect(clickSpy).toHaveBeenCalledTimes(2);

    const subFile = new File(['sub'], 'notes.txt', { type: 'text/plain' });
    Object.defineProperty(inputEl, 'files', { value: [subFile], configurable: true });
    await wrapper.get('[data-yandex-file-input]').trigger('change');
    expect(wrapper.emitted('upload')?.[1]).toEqual([[subFile], '/Docs']);

    // 3. The next pick is back at the current path '/'
    (wrapper.vm as unknown as { pickFiles: () => void }).pickFiles();
    const backRootFile = new File(['back'], 'root.txt', { type: 'text/plain' });
    Object.defineProperty(inputEl, 'files', { value: [backRootFile], configurable: true });
    await wrapper.get('[data-yandex-file-input]').trigger('change');
    expect(wrapper.emitted('upload')?.[2]).toEqual([[backRootFile], '/']);
  });

  it('renders unified move-unified action in ExplorerContextMenu when canExportToYandex is true', async () => {
    const items = [{ key: 'canvas:c1', id: 'c1', name: 'Board', kind: 'canvas' }];
    const menu = mount(ExplorerContextMenu, {
      attachTo: document.body,
      props: {
        open: true,
        x: 20,
        y: 20,
        items,
        canExportToYandex: true,
      },
    });
    await flushPromises();

    const moveBtn = menu.get('[data-ctx-action="move-unified"]');
    await moveBtn.trigger('click');
    expect(menu.emitted('move-unified')?.[0]).toEqual([items]);
  });
});
