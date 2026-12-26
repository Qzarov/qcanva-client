// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import ExplorerContextMenu from './ExplorerContextMenu.vue';
import DashboardFolderHeader from './DashboardFolderHeader.vue';
import DashboardFilterMenu from './DashboardFilterMenu.vue';
import { useI18n } from '../../composables/useI18n';

let wrapper: VueWrapper | null = null;

describe('ExplorerContextMenu & unified popup polish', () => {
  beforeEach(() => {
    useI18n().setLocale('ru');
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
  });

  it('as the top «⋯» falls from its button: one plain row per view switch first, no sheet', async () => {
    const icon = { render: () => null };
    wrapper = mount(ExplorerContextMenu, {
      props: {
        open: true,
        x: 380,
        y: 56,
        dropdown: true,
        viewGroups: [{ id: 'view', label: 'Вид', value: 'grid', options: [{ value: 'grid', label: 'Плитки', action: 'Показать плитками', icon }, { value: 'table', label: 'Таблица', action: 'Показать таблицей', icon }] }],
      },
      global: { stubs: { Teleport: true } },
    });
    const menu = wrapper.get('[data-explorer-context-menu]');
    expect(menu.classes()).toContain('is-dropdown');
    expect(menu.classes()).not.toContain('is-sheet');
    expect(menu.find('[data-ctx-action="delete"]').exists()).toBe(false);
    const rows = wrapper.findAll('[data-ctx-view-group="view"]');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.text()).toBe('Показать таблицей');
    expect(menu.find('[data-ctx-action="search"]').exists()).toBe(false);
    await rows[0]!.trigger('click');
    expect(wrapper.emitted('pick-view')).toEqual([['view', 'table']]);
    expect(wrapper.emitted('close')).toHaveLength(1);
    await wrapper.setProps({ viewGroups: [{ id: 'view', label: 'Вид', value: 'table', options: [{ value: 'grid', label: 'Плитки', action: 'Показать плитками', icon }, { value: 'table', label: 'Таблица', action: 'Показать таблицей', icon }] }] });
    expect(wrapper.get('[data-ctx-view-group="view"]').text()).toBe('Показать плитками');
    await wrapper.get('[data-ctx-backdrop]').trigger('click');
    expect(wrapper.emitted('close')).toHaveLength(2);
  });

  it('does NOT render vertical menu when more than 1 item is selected (#1 guard)', () => {
    wrapper = mount(ExplorerContextMenu, {
      props: {
        open: true,
        x: 100,
        y: 120,
        items: [
          { key: 'canvas:1', id: '1', name: 'One', kind: 'canvas' },
          { key: 'canvas:2', id: '2', name: 'Two', kind: 'canvas' },
        ],
      },
      global: { stubs: { Teleport: true } },
    });

    expect(wrapper.find('[data-explorer-context-menu]').exists()).toBe(false);
  });

  it('unifies move/import/export into ONE move-unified menu item and puts SVG icons on every item including submenus (#3, #11)', async () => {
    wrapper = mount(ExplorerContextMenu, {
      props: {
        open: true,
        x: 80,
        y: 80,
        items: [{ key: 'drive-file:f1', id: 'f1', name: 'Photo.jpg', kind: 'drive-file' }],
        canCreate: true,
        createOptions: [
          { id: 'folder', label: 'Папка', icon: 'folder' },
          { id: 'markdown', label: 'Документ', icon: 'markdown' },
        ],
        canMove: true,
        canImportToQspace: true,
        canExportToYandex: true,
        canAlbum: true,
        albums: [
          { id: 'alb-1', name: 'Семья', color: '#44cf6e', active: true },
        ],
      },
      global: { stubs: { Teleport: true } },
    });

    // Only ONE unified move button, never old separate import/export/move duplicates
    expect(wrapper.findAll('[data-ctx-action="move-unified"]')).toHaveLength(1);
    expect(wrapper.find('[data-ctx-action="import-to-qspace"]').exists()).toBe(false);
    expect(wrapper.find('[data-ctx-action="export-to-yandex"]').exists()).toBe(false);
    expect(wrapper.find('[data-ctx-action="move"]').exists()).toBe(false);

    // Every main menu item has an SVG icon + text
    for (const item of wrapper.findAll('[data-explorer-context-menu] [role="menuitem"]')) {
      expect(item.find('svg').exists()).toBe(true);
      expect(item.text().trim().length).toBeGreaterThan(0);
    }

    // Open Create flyout -> every option has SVG icon
    await wrapper.get('[data-ctx-action="create-submenu"]').trigger('click');
    for (const opt of wrapper.findAll('[data-ctx-create-list] [role="menuitem"]')) {
      expect(opt.find('svg').exists()).toBe(true);
    }

    // Open Album flyout -> every album & new-album item has SVG icon
    await wrapper.get('[data-ctx-action="add-to-album"]').trigger('click');
    for (const opt of wrapper.findAll('[data-ctx-album-list] [role="menuitem"]')) {
      expect(opt.find('svg').exists()).toBe(true);
    }

    // Clicking unified Move emits move-unified with items
    await wrapper.get('[data-ctx-action="move-unified"]').trigger('click');
    expect(wrapper.emitted('move-unified')?.[0]?.[0]).toEqual([
      { key: 'drive-file:f1', id: 'f1', name: 'Photo.jpg', kind: 'drive-file' },
    ]);
  });

  it('DashboardFolderHeader removes top-right folder ⋯ menu (#4)', () => {
    wrapper = mount(DashboardFolderHeader, {
      props: {
        activeFolder: {
          id: 'folder-1',
          name: 'Проекты',
          role: 'owner',
          canvasCount: 2,
          htmlDocumentCount: 1,
          textDocumentCount: 3,
        },
        activeFolderFileCount: 5,
        recentViewMode: 'grid',
        isBusy: false,
        menuOpen: true,
      },
    });

    expect(wrapper.find('.mobile-action-popover').exists()).toBe(false);
    expect(wrapper.findAll('button').some((b) => b.text().includes('⋯'))).toBe(false);
  });

  it('DashboardFilterMenu strips # prefix from tag chips (#7)', () => {
    wrapper = mount(DashboardFilterMenu, {
      props: {
        open: true,
        types: [],
        tags: ['work', '#travel'],
        selectedTags: [],
      },
    });

    const chipTexts = wrapper.findAll('[data-filter-tag]').map((el) => el.text());
    expect(chipTexts).toEqual(['work', 'travel']);
  });
});

describe('ExplorerContextMenu copy link', () => {
  const items = [{ key: 'canvas:1', id: '1', name: 'One', kind: 'canvas' }];

  it('is absent unless canCopyLink is set', () => {
    wrapper = mount(ExplorerContextMenu, {
      props: { open: true, x: 10, y: 10, items },
      global: { stubs: { Teleport: true } },
    });
    expect(wrapper.find('[data-ctx-action="copy-link"]').exists()).toBe(false);
    wrapper.unmount();
    wrapper = null;
  });

  it('sits right after Share, emits the items and closes', async () => {
    useI18n().setLocale('ru');
    wrapper = mount(ExplorerContextMenu, {
      props: { open: true, x: 10, y: 10, items, canCopyLink: true },
      global: { stubs: { Teleport: true } },
    });
    const actions = wrapper.findAll('[data-ctx-action]').map((el) => el.attributes('data-ctx-action'));
    expect(actions[actions.indexOf('share') + 1]).toBe('copy-link');
    const item = wrapper.get('[data-ctx-action="copy-link"]');
    expect(item.text()).toBe('Скопировать ссылку');
    await item.trigger('click');
    expect(wrapper.emitted('copy-link')?.[0]).toEqual([items]);
    expect(wrapper.emitted('close')).toHaveLength(1);
    wrapper.unmount();
    wrapper = null;
  });
});
