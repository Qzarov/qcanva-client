// @vitest-environment jsdom

import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardSpace from './DashboardSpace.vue';
import { spacesApi } from '../../api/spaces';
import { driveApi } from '../../api/drive';

vi.mock('../../api/spaces', () => ({
  spacesApi: {
    get: vi.fn(),
    feed: vi.fn(),
    feedTypes: vi.fn().mockResolvedValue({ types: [] }),
    removeItems: vi.fn().mockResolvedValue({ removed: 1 }),
    yandexDownload: vi.fn(),
  },
}));

vi.mock('../../api/drive', async () => {
  const actual = await vi.importActual<typeof import('../../api/drive')>('../../api/drive');
  return {
    ...actual,
    driveApi: {
      ...actual.driveApi,
      getThumbLinks: vi.fn().mockResolvedValue({ links: {} }),
    },
    downloadDriveFile: vi.fn(),
  };
});

vi.mock('../../composables/useYandexDisk', () => ({
  useYandexDisk: () => ({
    status: { value: { enabled: false, connected: false } },
    load: vi.fn().mockResolvedValue(null),
  }),
}));

vi.mock('../../composables/useSpaces', () => ({
  useSpaces: () => ({
    spaces: { value: [] },
    loaded: { value: true },
    load: vi.fn().mockResolvedValue([]),
  }),
}));

enableAutoUnmount(afterEach);

describe('DashboardSpace selection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(spacesApi.get).mockResolvedValue({
      id: 'space-1',
      name: 'Team',
      role: 'owner',
      owner: { id: 'user-1', name: 'Me', email: 'me@example.com' },
      members: [],
      sources: [
        { id: 'src-q', kind: 'qspace', title: 'Work', folderId: 'folder-a', yandexPath: null, addedBy: { id: 'user-1', name: 'Me' }, syncedAt: null, syncError: null, itemCount: 2 },
      ],
      createdAt: '2026-11-01T10:00:00Z',
      updatedAt: '2026-11-07T10:00:00Z',
    });
    vi.mocked(spacesApi.feed).mockResolvedValue({
      items: [
        {
          key: 'q:text-document:doc-1',
          sourceId: 'src-q',
          origin: 'qspace',
          kind: 'text-document',
          id: 'doc-1',
          path: null,
          name: 'Plan',
          mime: 'text/html',
          mediaType: null,
          size: null,
          updatedAt: '2026-11-06T10:00:00Z',
          addedBy: { id: 'user-1', name: 'Me' },
          owner: { id: 'user-1', name: 'Me' },
          previewUrl: null,
        },
        {
          key: 'q:file:f-pdf',
          sourceId: 'src-q',
          origin: 'qspace',
          kind: 'file',
          id: 'f-pdf',
          path: null,
          name: 'Spec.pdf',
          mime: 'application/pdf',
          mediaType: null,
          size: 350000,
          updatedAt: '2026-11-05T10:00:00Z',
          addedBy: { id: 'user-1', name: 'Me' },
          owner: { id: 'user-1', name: 'Me' },
          previewUrl: null,
        },
      ],
      offset: 0,
      limit: 60,
      nextOffset: null,
    });
    vi.mocked(driveApi.getThumbLinks).mockResolvedValue({ links: {} });
  });

  it('renders selection attributes without hover checkboxes, handles modifier click & contextmenu, and supports hideHeader', async () => {
    const wrapper = mount(DashboardSpace, {
      props: {
        spaceId: 'space-1',
        viewMode: 'grid',
        meId: 'user-1',
        folderOptions: [{ id: 'folder-a', name: 'Work', depth: 0, path: '' }],
        selectedKeys: ['q:text-document:doc-1'],
      },
    });
    await flushPromises();

    expect(wrapper.find('.card-select, [data-select-box]').exists()).toBe(false);
    expect(wrapper.find('.folder-manager-top').exists()).toBe(true);

    const docCard = wrapper.get('[data-space-item="q:text-document:doc-1"]');
    const fileCard = wrapper.get('[data-space-item="q:file:f-pdf"]');

    expect(docCard.attributes('data-select-key')).toBe('q:text-document:doc-1');
    expect(docCard.attributes('data-selected')).toBe('true');

    expect(fileCard.attributes('data-select-key')).toBe('q:file:f-pdf');
    expect(fileCard.attributes('data-selected')).toBeUndefined();

    // Ctrl+Click toggles selection without opening the item
    await fileCard.trigger('click', { ctrlKey: true });
    expect(wrapper.emitted('update:selectedKeys')?.[0]).toEqual([['q:text-document:doc-1', 'q:file:f-pdf']]);
    expect(wrapper.emitted('open')).toBeUndefined();

    // Shift+Click selects range
    await fileCard.trigger('click', { shiftKey: true });
    expect(wrapper.emitted('update:selectedKeys')?.[1]).toEqual([['q:text-document:doc-1', 'q:file:f-pdf']]);

    // Right-click unselected item selects ONLY it first, then opens ExplorerContextMenu
    await fileCard.trigger('contextmenu');
    expect(wrapper.emitted('update:selectedKeys')?.[2]).toEqual([['q:file:f-pdf']]);
    expect(wrapper.find('[data-explorer-context-menu]').exists()).toBe(true);
    expect(wrapper.find('[data-ctx-header]').exists()).toBe(false);

    // Single-select right-click opens unified ExplorerContextMenu with move-unified & delete
    expect(wrapper.find('[data-ctx-action="move-unified"]').exists()).toBe(true);
    expect(wrapper.find('[data-ctx-action="delete"]').exists()).toBe(true);
    await wrapper.get('[data-ctx-action="move-unified"]').trigger('click');
    expect(wrapper.emitted('move')?.[0]).toEqual([['q:file:f-pdf']]);

    await fileCard.trigger('contextmenu');
    await wrapper.get('[data-ctx-action="delete"]').trigger('click');
    expect(wrapper.emitted('delete')?.[0]).toEqual([['q:file:f-pdf']]);

    // Right-click already-selected item in multi-selection (> 1) suppresses vertical menu and emits show-multiselect-bar
    await wrapper.setProps({ selectedKeys: ['q:text-document:doc-1', 'q:file:f-pdf'] });
    await docCard.trigger('contextmenu', { clientX: 220, clientY: 180 });
    expect(wrapper.find('[data-explorer-context-menu]').exists()).toBe(false);
    expect(wrapper.emitted('show-multiselect-bar')?.[0]?.[0]).toMatchObject({
      x: 220,
      y: 180,
      keys: ['q:text-document:doc-1', 'q:file:f-pdf'],
    });

    // hideHeader omits .folder-manager-top and exposes header/action methods
    await wrapper.setProps({ hideHeader: true });
    expect(wrapper.find('.folder-manager-top').exists()).toBe(false);
    const vm = wrapper.vm as unknown as Record<string, unknown>;
    for (const key of ['startAdd', 'openMembers', 'rename', 'removeSpace', 'leave', 'reload', 'space', 'countLabel', 'canAdd', 'filterMenuOpen', 'toggleFilters']) {
      expect(vm[key]).toBeDefined();
    }

    const emittedItems = wrapper.emitted('items');
    expect(emittedItems?.[emittedItems.length - 1]?.[0]).toHaveLength(2);
    const emittedSpace = wrapper.emitted('space');
    expect(emittedSpace?.[emittedSpace.length - 1]?.[0]).toMatchObject({ id: 'space-1', role: 'owner' });
  });

  it('offers an editor to take out only what they added', async () => {
    const [space, feed] = [await spacesApi.get('space-1'), await spacesApi.feed('space-1', {})];
    vi.mocked(spacesApi.get).mockResolvedValue({ ...space, role: 'editor', owner: { id: 'user-2', name: 'Vera', email: 'vera@example.com' }, sources: [] });
    vi.mocked(spacesApi.feed).mockResolvedValue({
      ...feed,
      items: [
        { ...feed.items[0]!, sourceId: null, addedBy: { id: 'user-2', name: 'Vera' }, owner: { id: 'user-2', name: 'Vera' } },
        { ...feed.items[1]!, sourceId: null },
      ],
    });
    const wrapper = mount(DashboardSpace, { props: { spaceId: 'space-1', viewMode: 'grid', meId: 'user-1', folderOptions: [], selectedKeys: [] } });
    await flushPromises();
    const remove = () => wrapper.find('[data-ctx-action="remove-from-album"]');

    await wrapper.get('[data-space-item="q:text-document:doc-1"]').trigger('contextmenu');
    expect(wrapper.find('[data-explorer-context-menu]').exists()).toBe(true);
    expect(remove().exists()).toBe(false);

    await wrapper.get('[data-space-item="q:file:f-pdf"]').trigger('contextmenu');
    expect(remove().exists()).toBe(true);

    const vm = wrapper.vm as unknown as { canRemoveKeysFromAlbum: (keys: string[]) => boolean; removeKeysFromAlbum: (keys: string[]) => Promise<void> };
    expect(vm.canRemoveKeysFromAlbum(['q:text-document:doc-1'])).toBe(false);
    // A mixed selection: only one's own goes to the hub, which would refuse the whole request otherwise.
    await vm.removeKeysFromAlbum(['q:text-document:doc-1', 'q:file:f-pdf']);
    expect(spacesApi.removeItems).toHaveBeenCalledExactlyOnceWith('space-1', ['f-pdf']);
  });

  it('opens wishlist items in a new tab via /templates/:id', async () => {
    vi.mocked(spacesApi.feed).mockResolvedValueOnce({
      items: [
        {
          key: 'q:wishlist:wl-1',
          sourceId: 'src-q',
          origin: 'qspace',
          kind: 'wishlist',
          id: 'wl-1',
          path: null,
          name: 'Мой вишлист',
          mime: null,
          mediaType: null,
          size: null,
          updatedAt: '2026-11-06T10:00:00Z',
          addedBy: { id: 'user-1', name: 'Me' },
          owner: { id: 'user-1', name: 'Me' },
          previewUrl: null,
        },
      ],
      offset: 0,
      limit: 60,
      nextOffset: null,
    });
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    try {
      const wrapper = mount(DashboardSpace, {
        props: {
          spaceId: 'space-1',
          viewMode: 'grid',
          meId: 'user-1',
          folderOptions: [{ id: 'folder-a', name: 'Work', depth: 0, path: '' }],
          selectedKeys: [],
        },
      });
      await flushPromises();

      await wrapper.get('[data-space-item="q:wishlist:wl-1"]').trigger('contextmenu');
      const openNewTabBtn = wrapper.find('[data-ctx-action="open-new-tab"]');
      expect(openNewTabBtn.exists()).toBe(true);
      await openNewTabBtn.trigger('click');
      expect(openSpy).toHaveBeenCalledWith('/templates/wl-1', '_blank', 'noopener');

      // Sharing a single wishlist delegates to the dedicated /w/:token wishlist share flow
      await wrapper.get('[data-space-item="q:wishlist:wl-1"]').trigger('contextmenu');
      await wrapper.get('[data-ctx-action="share"]').trigger('click');
      expect(wrapper.emitted('share-wishlist')?.[0]).toEqual(['wl-1']);
    } finally {
      openSpy.mockRestore();
    }
  });
});
