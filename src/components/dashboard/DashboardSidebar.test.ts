// @vitest-environment jsdom
import { version } from '../../../package.json';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { yandexDisk } from '../../api/yandexDisk';
import { resetExplorerGroupDnd, useExplorerGroupDnd } from '../../composables/useExplorerGroupDnd';
import { resetExplorerLayoutPrefs, useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { resetSpaces, useSpaces } from '../../composables/useSpaces';
import { resetSpacesOverviewState, useSpacesOverview } from '../../composables/useSpacesOverview';
import { useI18n } from '../../composables/useI18n';
import type { DashboardFolderNavItem } from '../../dashboard/navigation';
import DashboardSidebar from './DashboardSidebar.vue';

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('../../api/client', () => ({
  clearToken: vi.fn(),
  getCurrentUser: vi.fn(() => ({ id: 'user-1', email: 'admin@example.com', name: 'Admin' })),
  isAuthenticated: vi.fn(() => true),
}));

const folders: DashboardFolderNavItem[] = [
  {
    id: 'default',
    name: 'default',
    parentId: null,
    depth: 0,
    role: 'owner',
    technical: true,
    expanded: true,
    hasChildren: false,
    draggable: false,
    dropActive: false,
    reorderTarget: false,
  },
  {
    id: 'project',
    name: 'Project',
    parentId: null,
    depth: 0,
    role: 'owner',
    technical: false,
    expanded: true,
    hasChildren: true,
    draggable: true,
    dropActive: false,
    reorderTarget: false,
  },
  {
    id: 'project-child',
    name: 'Research',
    parentId: 'project',
    depth: 1,
    role: 'edit',
    technical: false,
    expanded: false,
    hasChildren: false,
    draggable: false,
    dropActive: false,
    reorderTarget: false,
  },
];

function mountSidebar(props: Record<string, unknown> = {}, attachTo?: Element) {
  return mount(DashboardSidebar, {
    attachTo,
    props: {
      activeSection: { kind: 'home' },
      widthState: 'expanded',
      mobileOpen: false,
      folders,
      ...props,
    },
    global: {
      stubs: {
        LanguageToggle: true,
        AccountMenu: true,
        RouterLink: { props: ['to'], template: '<a :href="typeof to === \'string\' ? to : (to?.path || \'\')"><slot /></a>' },
      },
    },
  });
}

function mountSidebarWithAccountMenu(props: Record<string, unknown> = {}, attachTo?: Element) {
  return mount(DashboardSidebar, {
    attachTo,
    props: {
      activeSection: { kind: 'home' },
      widthState: 'expanded',
      mobileOpen: true,
      folders,
      ...props,
    },
    global: {
      stubs: {
        RouterLink: { template: '<a><slot /></a>' },
      },
    },
  });
}

describe('DashboardSidebar', () => {
  beforeEach(() => {
    resetExplorerLayoutPrefs(true);
    resetExplorerGroupDnd();
    useI18n().setLocale('en');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    document.body.innerHTML = '';
  });

  it('links the source code next to the version (AGPL: users of the service can get its source)', () => {
    const wrapper = mountSidebar();
    const link = wrapper.get('[data-source-link]');
    expect(link.attributes('href')).toBe('https://github.com/Qzarov/qcanva-client');
    expect(link.attributes('target')).toBe('_blank');
    expect(link.attributes('rel')).toContain('noopener');
    expect(link.text()).toBe('Source code');
    expect(wrapper.get('.dashboard-sidebar-version').text()).toContain(`QCanva v${version} `);
  });

  describe('collapsible sidebar branches', () => {
    beforeEach(() => {
      vi.stubEnv('VITE_QSPACE_SIDEBAR_NAV_ENABLED', '1');
      vi.stubEnv('VITE_QSPACE_SIDEBAR_MOTION_ENABLED', '1');
      useSpaces().spaces.value = [
        { id: 'family', name: 'Family', role: 'owner', ownerId: 'user-1', memberCount: 2, sourceCount: 1, itemCount: 7, updatedAt: '2026-11-07T10:00:00Z' },
      ];
      useSpaces().loaded.value = true;
    });

    afterEach(() => {
      resetSpaces();
      vi.unstubAllEnvs();
    });

    it('starts with every group closed and toggles each independently without navigation', async () => {
      const wrapper = mountSidebar({ activeSection: { kind: 'recent' } });
      const branches = [
        ['qspace:home', '[data-dashboard-folder="project"]'],
        ['root:clouds', '[data-cloud="telegram"]'],
        ['root:albums', '[data-album-id="family"]'],
      ] as const;
      for (const [key, child] of branches) {
        const arrow = wrapper.get(`[data-tree-toggle="${key}"]`);
        expect(arrow.attributes('aria-expanded')).toBe('false');
        expect(wrapper.find(child).exists()).toBe(false);
        await arrow.trigger('click');
        expect(arrow.attributes('aria-expanded')).toBe('true');
        expect(wrapper.find(child).exists(), key).toBe(true);
        expect(wrapper.find('[data-dashboard-folder="project-child"]').exists()).toBe(false);
        await arrow.trigger('click');
        expect(wrapper.find(child).exists()).toBe(false);
      }
      // Home has nothing under it: no chevron. Shared with me is a top-level row.
      expect(wrapper.find('[data-tree-toggle="root:recent"]').exists()).toBe(false);
      expect(wrapper.find('[data-dashboard-section="shared"]').exists()).toBe(true);
      expect(wrapper.emitted('select')).toBeUndefined();
      wrapper.unmount();
    });

    it('lists «Вне Space» first under Spaces: the section narrowed to what lies in none of them', async () => {
      resetSpacesOverviewState();
      const wrapper = mountSidebar({ activeSection: { kind: 'recent' } });
      await wrapper.get('[data-tree-toggle="root:albums"]').trigger('click');
      const keys = wrapper.findAll('[data-tree-key]').map((el) => el.attributes('data-tree-key'));
      expect(keys.slice(keys.indexOf('root:albums'), keys.indexOf('root:albums') + 3)).toEqual(['root:albums', 'spaces:outside', 'album:family']);
      await wrapper.get('[data-tree-key="spaces:outside"]').trigger('click');
      const { filters } = useSpacesOverview();
      expect(filters.spaces).toEqual(['__none__']);
      expect(wrapper.emitted('select')).toEqual([[{ kind: 'spaces' }]]);

      await wrapper.setProps({ activeSection: { kind: 'spaces' } });
      expect(wrapper.get('[data-tree-key="spaces:outside"]').classes()).toContain('active');
      expect(wrapper.get('[data-tree-key="root:albums"]').classes()).not.toContain('active');
      // «Spaces» itself shows everything again.
      await wrapper.get('[data-tree-key="root:albums"]').trigger('click');
      expect(filters.spaces).toEqual([]);
      wrapper.unmount();
    });

    it('opens the selected folder path without expanding other branches', async () => {
      const wrapper = mountSidebar({ activeSection: { kind: 'recent' } });
      await wrapper.setProps({ activeSection: { kind: 'folder', folderId: 'project-child' } });
      await flushPromises();
      expect(wrapper.get('[data-dashboard-folder="project-child"]').attributes('aria-current')).toBe('page');
      for (const key of ['root:clouds', 'root:albums']) {
        expect(wrapper.get(`[data-tree-toggle="${key}"]`).attributes('aria-expanded')).toBe('false');
      }
      wrapper.unmount();
    });
  });

  describe('sidebar navigation flag', () => {
    afterEach(() => vi.unstubAllEnvs());

    it('keeps the original Q Space tree when disabled', () => {
      vi.stubEnv('VITE_QSPACE_SIDEBAR_NAV_ENABLED', '0');
      vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
      const wrapper = mountSidebar();
      expect(wrapper.find('[data-sidebar-home-disclosure]').exists()).toBe(false);
      expect(wrapper.get('[data-tree-key="root:qspace"]').text()).toContain('Q Space');
      expect(wrapper.get('[data-home-link]').text()).toContain('Home');
      expect(wrapper.get('[data-dashboard-section="public"]').attributes('aria-label')).toBe('Public');
    });

    it('puts the public section after albums and moves folders one level up', async () => {
      vi.stubEnv('VITE_QSPACE_SIDEBAR_NAV_ENABLED', '1');
      vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
      useI18n().setLocale('ru');
      const wrapper = mountSidebar();
      expect(wrapper.find('[data-tree-key="root:qspace"]').exists()).toBe(false);
      const keys = wrapper.findAll('[data-tree-key]').map(el => el.attributes('data-tree-key'));
      expect(keys.filter(key => key?.startsWith('qspace:') || key === 'root:clouds' || key === 'root:albums' || key === 'trash'))
        .toEqual([
          'qspace:home', 'root:clouds', 'qspace:shared', 'root:albums', 'qspace:public', 'trash',
        ]);
      expect(wrapper.get('[data-home-link]').text()).toContain('Q хранилище');
      const depth = (selector: string) => (wrapper.get(selector).element as HTMLElement).style.getPropertyValue('--depth');
      expect(depth('[data-home-link]')).toBe('0');
      expect(depth('[data-dashboard-folder="project"]')).toBe('1');
      expect(depth('[data-dashboard-folder="project-child"]')).toBe('2');
      const publicRow = wrapper.get('[data-dashboard-section="public"]');
      expect(publicRow.text()).toContain('Публичные материалы');
      expect(depth('[data-dashboard-section="public"]')).toBe('0');
      await publicRow.trigger('click');
      expect(wrapper.emitted('select')?.[0]).toEqual([{ kind: 'public' }]);
    });

    it('keeps Home a plain destination and Shared with me beside the published Spaces', async () => {
      vi.stubEnv('VITE_QSPACE_SIDEBAR_NAV_ENABLED', '1');
      vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
      useI18n().setLocale('ru');
      const wrapper = mountSidebar({ mobileOpen: true, activeSection: { kind: 'shared' } });

      expect(wrapper.find('[data-sidebar-home-disclosure]').exists()).toBe(false);
      const home = wrapper.get('[data-sidebar-home-btn]');
      expect(home.attributes('aria-expanded')).toBeUndefined();
      expect(home.classes()).not.toContain('active');

      const shared = wrapper.get('[data-tree-key="qspace:shared"]');
      expect((shared.element as HTMLElement).style.getPropertyValue('--depth')).toBe('0');
      expect(shared.classes()).toContain('is-group-node');
      expect(shared.classes()).toContain('active');
      expect(wrapper.get('[data-tree-key="root:albums"]').text()).toContain('Spaces');
      expect(wrapper.find('[data-tree-add-album-btn]').exists()).toBe(false);

      await wrapper.get('[data-home-disclosure]').trigger('click');
      expect(wrapper.find('[data-dashboard-folder="project"]').exists()).toBe(false);
      expect(wrapper.emitted('select')).toBeUndefined();
      await home.trigger('click');
      await wrapper.get('[data-home-link]').trigger('click');
      await shared.trigger('click');
      expect(wrapper.emitted('select')).toEqual([[{ kind: 'recent' }], [{ kind: 'home' }], [{ kind: 'shared' }]]);
    });
  });

  it('renders unified tree without Storage wrapper or RU button in header', async () => {
    const wrapper = mountSidebar({ activeSection: { kind: 'home' } });

    expect(wrapper.find('[data-sidebar-title]').exists()).toBe(false);
    expect(wrapper.get('[data-sidebar-brand-home]').attributes('aria-label')).toBe('Q Space');
    expect(wrapper.find('[data-sidebar-header] .language-toggle').exists()).toBe(false);
    expect(wrapper.find('[data-tree-key="root:qspace"]').exists()).toBe(true);
    expect(wrapper.find('[data-tree-key="root:clouds"]').exists()).toBe(true);
    expect(wrapper.find('[data-tree-key="root:albums"]').exists()).toBe(true);
    expect(wrapper.find('[data-home-link]').text()).toContain('Home');
    expect(wrapper.get('[data-home-link]').attributes('aria-current')).toBe('page');
    expect(wrapper.get('[data-dashboard-section="shared"]').text()).toContain('Shared with me');
    expect(wrapper.get('[data-dashboard-section="shared"]').attributes('aria-label')).toBe('Shared with me');
    expect(wrapper.find('[data-dashboard-section="public"]').exists()).toBe(false);
    expect(wrapper.findAll('[data-dashboard-folder]')).toHaveLength(3);
    expect(wrapper.get('[data-dashboard-folder="default"]').text()).toContain('default');

    // Collapsing home hides user folders without emitting select
    await wrapper.get('[data-home-disclosure]').trigger('click');
    expect(wrapper.get('[data-home-disclosure]').attributes('aria-expanded')).toBe('false');
    expect(wrapper.findAll('[data-dashboard-folder]')).toHaveLength(0);
    expect(wrapper.emitted('select')).toBeUndefined();
  });

  it('opens Q Space/home from home row without collapsing its folders and keeps recent inactive on home', async () => {
    const recentWrapper = mountSidebar({ activeSection: { kind: 'recent' } });
    expect(recentWrapper.get('[data-home-link]').attributes('aria-current')).toBeUndefined();
    expect(recentWrapper.get('[data-home-link]').classes()).not.toContain('active');

    const wrapper = mountSidebar({ activeSection: { kind: 'shared' } });

    await wrapper.get('[data-home-link]').trigger('click');

    expect(wrapper.emitted('select')?.[0]).toEqual([{ kind: 'home' }]);
    expect(wrapper.get('[data-home-disclosure]').attributes('aria-expanded')).toBe('true');
  });

  it('marks qspace:home active when a child folder is active while home is collapsed, and collapses unrelated folders on home navigation', async () => {
    const wrapper = mountSidebar({ activeSection: { kind: 'folder', folderId: 'project' } });

    await wrapper.get('[data-home-disclosure]').trigger('click');
    expect(wrapper.get('[data-home-link]').classes()).toContain('active');

    await wrapper.setProps({ activeSection: { kind: 'home' } });
    expect(wrapper.get('[data-home-disclosure]').attributes('aria-expanded')).toBe('true');
    expect(wrapper.emitted('toggle-folder')?.some(([id]) => id === 'project')).toBe(true);
  });

  it('emits typed destination selection and exposes the active destination', async () => {
    vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
    const wrapper = mountSidebar({ activeSection: { kind: 'shared' } });

    expect(wrapper.get('[data-dashboard-section="shared"]').attributes('aria-current')).toBe('page');

    await wrapper.get('[data-dashboard-section="public"]').trigger('click');
    expect(wrapper.emitted('select')?.[0]).toEqual([{ kind: 'public' }]);

    await wrapper.get('[data-dashboard-folder="project"]').trigger('click');
    expect(wrapper.emitted('select')?.[1]).toEqual([{ kind: 'folder', folderId: 'project' }]);
  });

  it('reveals Home children when the dashboard opens on an active folder', () => {
    const wrapper = mountSidebar({ activeSection: { kind: 'folder', folderId: 'project' } });

    expect(wrapper.get('[data-home-disclosure]').attributes('aria-expanded')).toBe('true');
    expect(wrapper.get('[data-dashboard-folder="project"]').attributes('aria-current')).toBe('page');
  });

  it('keeps controls keyboard reachable and named in collapsed mode', () => {
    vi.stubEnv('VITE_QSPACE_PUBLIC_SECTION_ENABLED', '1');
    const wrapper = mountSidebar({ widthState: 'collapsed' });

    expect(wrapper.get('.dashboard-sidebar').classes()).toContain('collapsed');
    expect(wrapper.get('[data-sidebar-home-btn]').attributes('aria-label') || wrapper.get('[data-sidebar-home-btn]').text()).toContain('Home');
    expect(wrapper.get('[data-sidebar-trash-btn]').attributes('aria-label')).toBe('Trash');
    expect(wrapper.get('[data-mode-btn="files"]').text()).toContain('Files');
    expect(wrapper.get('[data-mode-btn="media"]').text()).toContain('Media');
    expect(wrapper.find('[data-sidebar-devices-btn]').exists()).toBe(false);
    expect(wrapper.get('[data-dashboard-section="public"]').attributes('aria-label')).toBe('Public');
  });

  it('uses the full account control when a collapsed desktop rail opens as a mobile drawer', () => {
    const wrapper = mountSidebarWithAccountMenu({ widthState: 'collapsed', mobileOpen: true });

    expect(wrapper.get('[data-account-menu-trigger]').text()).toContain('Admin');
  });

  it('removes the backing plate only for the planet without replacing the home button', () => {
    vi.stubEnv('VITE_QSPACE_PLANET_ENABLED', '1');
    try {
      const wrapper = mountSidebar();
      const button = wrapper.get('button[data-sidebar-brand-home]');
      expect(button.classes()).toContain('sb-brand-planet');
      expect(button.get('img.sb-brand-logo').attributes('src')).toBe('/planet/emerald/q-planet.png');
      expect(button.attributes('aria-label')).toBe('Q Space');
      wrapper.unmount();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('keeps clean sidebar header actions (toggle files, collapse) and brand SVG logo without removed clutter buttons', () => {
    const wrapper = mountSidebar({ activeSection: { kind: 'folder', folderId: 'project' } });

    expect(wrapper.find('[data-sidebar-new-folder]').exists()).toBe(false);
    expect(wrapper.find('[data-sidebar-reveal-current]').exists()).toBe(false);
    expect(wrapper.find('[data-sidebar-collapse-focus]').exists()).toBe(false);
    expect(wrapper.find('[data-sidebar-toggle-files]').exists()).toBe(true);
    expect(wrapper.find('[data-sidebar-collapse-btn]').exists()).toBe(true);
    expect(wrapper.find('[data-sidebar-brand-home] svg.sb-brand-logo').exists()).toBe(true);
    expect(wrapper.get('[data-sidebar-brand-home]').text().trim()).toBe('');
  });

  it('lists an opened folder\'s files when showFilesInTree is enabled and "… N more" opens the folder', async () => {
    useExplorerLayoutPrefs().setShowFilesInTree(true);
    const wrapper = mountSidebar({
      folders: [
        folders[1],
        { kind: 'file', key: 'project/canvas:c1', id: 'c1', type: 'canvas', title: 'Board', folderId: 'project', depth: 1 },
        { kind: 'more', key: 'project/more', folderId: 'project', count: 4, depth: 1 },
      ],
    });

    const file = wrapper.get('[data-sidebar-file="project/canvas:c1"]');
    expect(file.text()).toBe('Board');
    expect(file.find('.resource-icon[data-resource-kind="canvas"] svg').exists()).toBe(true);
    await file.trigger('click');
    expect(wrapper.emitted('open-file')?.[0]?.[0]).toMatchObject({ id: 'c1', type: 'canvas' });

    const more = wrapper.get('[data-sidebar-more="project"]');
    expect(more.text()).toBe('… 4 more');
    await more.trigger('click');
    expect(wrapper.emitted('select')?.slice(-1)[0]).toEqual([{ kind: 'folder', folderId: 'project' }]);
  });

  it('emits folder expansion requests without owning folder state', async () => {
    const wrapper = mountSidebar();

    const toggle = wrapper.get('[data-folder-toggle="project"]');
    expect(toggle.attributes('aria-expanded')).toBe('true');
    await toggle.trigger('click');
    expect(wrapper.emitted('toggle-folder')?.[0]).toEqual(['project']);
  });

  it('keeps a collapsed parent expandable when its children are not visible', async () => {
    const wrapper = mountSidebar({
      folders: [
        {
          id: 'collapsed-parent',
          name: 'Collapsed parent',
          parentId: null,
          depth: 0,
          role: 'owner',
          technical: false,
          expanded: false,
          draggable: true,
          dropActive: false,
          reorderTarget: false,
          hasChildren: true,
        },
      ],
    });

    const toggle = wrapper.get('[data-folder-toggle="collapsed-parent"]');
    expect(toggle.attributes('aria-expanded')).toBe('false');

    await toggle.trigger('click');
    expect(wrapper.emitted('toggle-folder')?.[0]).toEqual(['collapsed-parent']);
  });

  it('forwards native drag events together with the folder id', async () => {
    const wrapper = mountSidebar();
    const project = wrapper.get('[data-dashboard-folder="project"]');

    await project.trigger('dragstart');
    await project.trigger('dragenter');
    await project.trigger('dragover');
    await project.trigger('dragleave');
    await project.trigger('drop');
    await project.trigger('dragend');

    for (const eventName of [
      'folder-drag-start',
      'folder-drag-enter',
      'folder-drag-over',
      'folder-drag-leave',
      'folder-drop',
      'folder-drag-end',
    ]) {
      const payload = wrapper.emitted(eventName)?.[0];
      expect(payload?.[0]).toBeInstanceOf(Event);
      expect(payload?.[1]).toBe('project');
    }
  });

  it('closes mobile navigation from every component-owned exit', async () => {
    const wrapper = mountSidebar({ mobileOpen: true }, document.body);

    await wrapper.get('[data-sidebar-backdrop]').trigger('click');
    await wrapper.get('[data-sidebar-close]').trigger('click');
    await wrapper.get('.dashboard-sidebar').trigger('keydown', { key: 'Escape' });
    expect(wrapper.emitted('close-mobile')).toHaveLength(3);
  });

  it('loops focus within the open mobile drawer in both directions', async () => {
    const wrapper = mountSidebar({ mobileOpen: true }, document.body);
    await wrapper.vm.$nextTick();
    const first = wrapper.get('[data-sidebar-brand-home]').element as HTMLButtonElement;
    const last = wrapper.get('[data-source-link]').element as HTMLAnchorElement;

    last.focus();
    await wrapper.get('.dashboard-sidebar').trigger('keydown', { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    first.focus();
    await wrapper.get('.dashboard-sidebar').trigger('keydown', { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('does not trap Tab while the sidebar is in its desktop presentation', async () => {
    const wrapper = mountSidebar({ mobileOpen: false }, document.body);
    const first = wrapper.get('[data-sidebar-brand-home]').element as HTMLButtonElement;
    const last = wrapper.get('[data-source-link]').element as HTMLAnchorElement;

    last.focus();
    await wrapper.get('.dashboard-sidebar').trigger('keydown', { key: 'Tab' });

    expect(document.activeElement).toBe(last);
    expect(document.activeElement).not.toBe(first);
  });

  it('loops focus around real visible account-menu controls and ignores hidden or roving-tabindex controls', async () => {
    const wrapper = mountSidebarWithAccountMenu({}, document.body);
    const first = wrapper.get('[data-sidebar-brand-home]').element as HTMLButtonElement;
    (wrapper.get('[data-source-link]').element as HTMLElement).hidden = true;

    await wrapper.get('[data-account-menu-trigger]').trigger('click');
    await wrapper.vm.$nextTick();
    const signOut = wrapper.get('[data-account-menu-sign-out]').element as HTMLButtonElement;

    signOut.focus();
    await wrapper.get('.dashboard-sidebar').trigger('keydown', { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    first.focus();
    await wrapper.get('.dashboard-sidebar').trigger('keydown', { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(signOut);
  });

  it('does not treat roving tabindex -1 theme options as the end of the mobile focus loop', async () => {
    const wrapper = mountSidebarWithAccountMenu({}, document.body);
    const first = wrapper.get('[data-sidebar-brand-home]').element as HTMLButtonElement;
    (wrapper.get('[data-source-link]').element as HTMLElement).hidden = true;

    await wrapper.get('[data-account-menu-trigger]').trigger('click');
    await wrapper.vm.$nextTick();
    wrapper.findAll('.account-menu-links .account-menu-item').forEach((item) => {
      (item.element as HTMLElement).hidden = true;
    });
    const langWrap = wrapper.find('[data-account-menu-language] button');
    if (langWrap.exists()) (langWrap.element as HTMLElement).hidden = true;
    wrapper.findAll('[data-theme-palette-picker] button').forEach((item) => {
      (item.element as HTMLElement).hidden = true;
    });
    const activeThemeChoice = wrapper.get('[data-theme-choice="system"]').element as HTMLButtonElement;

    expect(wrapper.get('[data-theme-choice="light"]').attributes('tabindex')).toBe('-1');
    expect(wrapper.get('[data-theme-choice="dark"]').attributes('tabindex')).toBe('-1');

    activeThemeChoice.focus();
    await wrapper.get('.dashboard-sidebar').trigger('keydown', { key: 'Tab' });

    expect(document.activeElement).toBe(first);
  });

  it('renders Clouds (Yandex Disk, Telegram soon) and Albums in the unified tree', async () => {
    const { useYandexDisk, resetYandexDiskStatus } = await import('../../composables/useYandexDisk');
    const { useSpaces, resetSpaces } = await import('../../composables/useSpaces');
    resetYandexDiskStatus();
    resetSpaces();
    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'ivan',
      displayName: 'Ivan',
      email: 'ivan@yandex.ru',
      avatarUrl: null,
    };
    useSpaces().spaces.value = [
      { id: 'space-1', name: 'Family', role: 'owner', ownerId: 'user-1', memberCount: 2, sourceCount: 1, itemCount: 7, updatedAt: '2026-11-07T10:00:00Z' },
    ];
    useSpaces().loaded.value = true;

    const wrapper = mountSidebar({ spaces: true });

    expect(wrapper.find('[data-sidebar-spaces]').exists()).toBe(false);
    expect(wrapper.get('[data-space="yandex"]').text()).toContain('Yandex Disk');
    expect(wrapper.get('[data-cloud="telegram"]').text()).toContain('Telegram');
    expect(wrapper.get('[data-cloud="telegram"]').attributes('aria-disabled')).toBe('true');
    expect(wrapper.get('[data-shared-space="space-1"]').text()).toContain('Family');
    expect(wrapper.get('[data-shared-space="space-1"] .tree-meta').text()).toBe('7');

    await wrapper.get('[data-space="yandex"]').trigger('click');
    expect(wrapper.emitted('select')?.[0]).toEqual([{ kind: 'yandex', path: '/' }]);

    resetYandexDiskStatus();
    resetSpaces();
  });

  it('omits Devices & Sync button from the footer while keeping Download apps inside AccountMenu', async () => {
    const expanded = mountSidebar({ devicesOnlineCount: 2 });
    expect(expanded.find('[data-sidebar-devices-btn]').exists()).toBe(false);
    expect(expanded.find('.sb-devices-btn').exists()).toBe(false);

    const withMenu = mount(DashboardSidebar, {
      props: { activeSection: { kind: 'home' }, widthState: 'expanded', mobileOpen: false, folders },
      global: { stubs: { RouterLink: { props: ['to'], template: '<a :href="typeof to === \'string\' ? to : (to?.path || \'\')"><slot /></a>' } } },
    });
    await withMenu.get('[data-account-menu-trigger]').trigger('click');
    expect(withMenu.get('[data-account-menu-downloads]').attributes('href')).toBe('/downloads');
  });

  it('resolves file labels safely with fallback to name or untitled and emits toggle-folder when showFilesInTree turns on', async () => {
    const wrapper = mountSidebar({
      folders: [
        {
          id: 'f-open',
          name: 'OpenFolder',
          parentId: null,
          depth: 0,
          role: 'owner',
          technical: false,
          expanded: true,
          hasChildren: true,
          draggable: true,
          dropActive: false,
          reorderTarget: false,
        },
        { kind: 'file', key: 'f-open/drive-file:1', id: '1', type: 'drive-file', title: '', folderId: 'f-open', depth: 1, name: 'photo.jpg' } as never,
        { kind: 'file', key: 'f-open/drive-file:2', id: '2', type: 'drive-file', title: '   ', folderId: 'f-open', depth: 1 },
        {
          id: 'f-closed',
          name: 'ClosedFolder',
          parentId: null,
          depth: 0,
          role: 'owner',
          technical: false,
          expanded: false,
          hasChildren: true,
          draggable: true,
          dropActive: false,
          reorderTarget: false,
        },
      ],
    });

    await wrapper.get('[data-folder-toggle="f-closed"]').trigger('click');
    expect(wrapper.emitted('toggle-folder')?.[0]).toEqual(['f-closed']);

    await wrapper.get('[data-sidebar-toggle-files]').trigger('click');
    expect(wrapper.get('[data-sidebar-file="f-open/drive-file:1"]').text()).toBe('photo.jpg');
    expect(wrapper.get('[data-sidebar-file="f-open/drive-file:2"]').text()).toBe('Untitled');
    expect(wrapper.emitted('toggle-folder')?.filter(([id]) => id === 'f-closed')).toHaveLength(2);
  });

  it('supports OS file drops on Yandex rows, Q Space -> Yandex DnD, Yandex -> Yandex DnD, and Yandex -> Q Space DnD', async () => {
    const { useYandexDisk, resetYandexDiskStatus } = await import('../../composables/useYandexDisk');
    const { resetSpaces } = await import('../../composables/useSpaces');
    resetYandexDiskStatus();
    resetSpaces();
    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'ivan',
      displayName: 'Ivan',
      email: 'ivan@yandex.ru',
      avatarUrl: null,
    };

    const listSpy = vi.spyOn(yandexDisk, 'list').mockImplementation(async (path: string) => {
      if (path === '/') {
        return {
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
              createdAt: null,
              modifiedAt: null,
              publicUrl: null,
              previewUrl: null,
            },
            {
              path: '/report.pdf',
              name: 'report.pdf',
              type: 'file',
              size: 128,
              mime: 'application/pdf',
              mediaType: null,
              md5: null,
              createdAt: null,
              modifiedAt: null,
              publicUrl: null,
              previewUrl: null,
            },
          ],
        };
      }
      return {
        item: {
          path,
          name: path,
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
        total: 0,
        offset: 0,
        limit: 50,
        items: [],
      };
    });

    try {
      useExplorerLayoutPrefs().setShowFilesInTree(true);
      const wrapper = mountSidebar({
        folders: [
          ...folders,
          { kind: 'file', key: 'project/canvas:c1', id: 'c1', type: 'canvas', title: 'Board', folderId: 'project', depth: 1 },
        ],
      });

      await wrapper.get('[data-yandex-toggle="/"]').trigger('click');
      await flushPromises();

      const yandexRoot = wrapper.get('[data-space="yandex"]');
      const yandexDir = wrapper.get('[data-yandex-folder="/Docs"]');
      const yandexFile = wrapper.get('[data-yandex-file="/report.pdf"]');
      expect(yandexDir.attributes('draggable')).toBe('true');
      expect(yandexFile.attributes('draggable')).toBe('true');

      // 1. OS external files dropped onto Yandex root and Yandex subfolder
      const externalFile = new File(['video'], 'clip.mp4', { type: 'video/mp4' });
      const fileDataTransfer = {
        types: ['Files'],
        files: [externalFile],
        dropEffect: 'none',
        getData: () => '',
        setData: () => {},
      };
      await yandexRoot.trigger('dragover', { dataTransfer: fileDataTransfer });
      expect(yandexRoot.classes()).toContain('drag-over');
      await yandexRoot.trigger('drop', { dataTransfer: fileDataTransfer });
      expect(wrapper.emitted('drop-external-files-yandex')?.[0]).toEqual([
        { path: '/', files: [externalFile] },
      ]);

      await yandexDir.trigger('dragover', { dataTransfer: fileDataTransfer });
      expect(yandexDir.classes()).toContain('drag-over');
      await yandexDir.trigger('drop', { dataTransfer: fileDataTransfer });
      expect(wrapper.emitted('drop-external-files-yandex')?.[1]).toEqual([
        { path: '/Docs', files: [externalFile] },
      ]);

      // 2. Q Space item (canvas & folder) dropped onto Yandex root and Yandex subfolder
      await wrapper.get('[data-sidebar-file="project/canvas:c1"]').trigger('dragstart');
      await yandexRoot.trigger('dragover');
      expect(yandexRoot.classes()).toContain('drag-over');
      await yandexRoot.trigger('drop');
      expect(wrapper.emitted('drop-group-to-yandex')?.[0]).toMatchObject([
        {
          path: '/',
          drag: {
            items: [expect.objectContaining({ id: 'c1', kind: 'canvas' })],
          },
        },
      ]);

      await wrapper.get('[data-dashboard-folder="project"]').trigger('dragstart');
      await yandexDir.trigger('dragover');
      expect(yandexDir.classes()).toContain('drag-over');
      await yandexDir.trigger('drop');
      expect(wrapper.emitted('drop-group-to-yandex')?.[1]).toMatchObject([
        {
          path: '/Docs',
          drag: {
            items: [expect.objectContaining({ id: 'project', kind: 'folder' })],
          },
        },
      ]);

      // 3. Yandex-to-Yandex move works and self-drop is rejected
      await yandexFile.trigger('dragstart');
      await yandexDir.trigger('drop');
      expect(wrapper.emitted('drop-group-to-yandex')?.[2]).toMatchObject([
        {
          path: '/Docs',
          drag: {
            items: [expect.objectContaining({ kind: 'yandex-file', path: '/report.pdf' })],
          },
        },
      ]);

      await yandexDir.trigger('dragstart');
      await yandexDir.trigger('drop');
      expect(wrapper.emitted('drop-group-to-yandex')).toHaveLength(3);
      useExplorerGroupDnd().endGroupDrag();

      // 4. Yandex file -> Q Space Home & Yandex folder -> Q Space folder
      await yandexFile.trigger('dragstart');
      await wrapper.get('[data-home-link]').trigger('drop');
      expect(wrapper.emitted('drop-group-to-folder')?.[0]).toMatchObject([
        {
          folderId: null,
          drag: {
            items: [expect.objectContaining({ kind: 'yandex-file', path: '/report.pdf' })],
          },
        },
      ]);

      await yandexDir.trigger('dragstart');
      await wrapper.get('[data-dashboard-folder="project"]').trigger('drop');
      expect(wrapper.emitted('drop-group-to-folder')?.[1]).toMatchObject([
        {
          folderId: 'project',
          drag: {
            items: [expect.objectContaining({ kind: 'yandex-folder', path: '/Docs' })],
          },
        },
      ]);
    } finally {
      listSpy.mockRestore();
      resetYandexDiskStatus();
      resetSpaces();
    }
  });

  it('#4: renders SVG ⋯ button ([data-tree-folder-more]) on Q Space and Yandex folders (Spaces by right-click only) emitting the exact same tree-contextmenu payload as right-click', async () => {
    const { useYandexDisk, resetYandexDiskStatus } = await import('../../composables/useYandexDisk');
    const { useSpaces, resetSpaces } = await import('../../composables/useSpaces');
    resetYandexDiskStatus();
    resetSpaces();
    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'ivan',
      displayName: 'Ivan',
      email: 'ivan@yandex.ru',
      avatarUrl: null,
    };
    useSpaces().spaces.value = [
      { id: 'alb-1', name: 'Family', role: 'owner', ownerId: 'user-1', memberCount: 2, sourceCount: 1, itemCount: 5, updatedAt: '2026-11-07T10:00:00Z' },
    ];
    useSpaces().loaded.value = true;
    const listSpy = vi.spyOn(yandexDisk, 'list').mockResolvedValue({
      item: { path: '/', name: 'Yandex Disk', type: 'dir', size: null, mime: null, mediaType: null, md5: null, createdAt: null, modifiedAt: null, publicUrl: null, previewUrl: null },
      total: 1,
      offset: 0,
      limit: 100,
      items: [
        { path: '/Trips', name: 'Trips', type: 'dir', size: null, mime: null, mediaType: null, md5: null, createdAt: null, modifiedAt: null, publicUrl: null, previewUrl: null },
      ],
    });

    try {
      const wrapper = mountSidebar({ spaces: true });
      await wrapper.get('[data-yandex-toggle="/"]').trigger('click');
      await flushPromises();

      // Q Space folder ⋯ button uses SVG icon and matches contextmenu
      const folderMore = wrapper.get('[data-dashboard-folder="project"] [data-tree-folder-more]');
      expect(folderMore.find('svg').exists()).toBe(true);
      await folderMore.trigger('click', { clientX: 120, clientY: 80 });
      await wrapper.get('[data-dashboard-folder="project"]').trigger('contextmenu', { clientX: 120, clientY: 80 });

      const emitted = wrapper.emitted('tree-contextmenu') as Array<[{ nodeKey: string; kind: string; targetId: string; selectedKeys: string[] }]>;
      expect(emitted).toHaveLength(2);
      expect(emitted[0]![0]).toMatchObject({ nodeKey: 'folder:project', kind: 'folder', targetId: 'project', selectedKeys: ['folder:project'] });
      expect(emitted[1]![0]).toMatchObject({ nodeKey: 'folder:project', kind: 'folder', targetId: 'project', selectedKeys: ['folder:project'] });

      // Yandex folder ⋯ button
      const yandexMore = wrapper.get('[data-yandex-folder="/Trips"] [data-tree-folder-more]');
      expect(yandexMore.find('svg').exists()).toBe(true);
      await yandexMore.trigger('click', { clientX: 130, clientY: 90 });
      expect(emitted[2]![0]).toMatchObject({ nodeKey: 'yandex:/Trips', kind: 'yandex-dir', targetId: '/Trips' });

      // A Space row carries no buttons: its menu is on the right button, and it says whose it is.
      useI18n().setLocale('ru');
      await flushPromises();
      const album = wrapper.get('[data-album-id="alb-1"]');
      expect(album.find('[data-tree-folder-more]').exists()).toBe(false);
      expect(album.find('[data-share-space]').exists()).toBe(false);
      expect(album.get('[data-space-owner-mark="mine"]').attributes('aria-label')).toBe('Вы владелец');
      expect(album.attributes('aria-label')).toBe('Family, Вы владелец');
      await album.trigger('contextmenu', { clientX: 140, clientY: 100 });
      expect(emitted[3]![0]).toMatchObject({ nodeKey: 'album:alb-1', kind: 'album', targetId: 'alb-1' });
    } finally {
      listSpy.mockRestore();
      resetYandexDiskStatus();
      resetSpaces();
    }
  });

  it('#10: caps displayed files per folder at 8 for both Q Space and Yandex folders and expands in steps on "Показать ещё N…"', async () => {
    useI18n().setLocale('ru');
    useExplorerLayoutPrefs().setShowFilesInTree(true);
    const { useYandexDisk, resetYandexDiskStatus } = await import('../../composables/useYandexDisk');
    resetYandexDiskStatus();
    useYandexDisk().status.value = {
      enabled: true,
      connected: true,
      reconnectRequired: false,
      login: 'ivan',
      displayName: 'Ivan',
      email: 'ivan@yandex.ru',
      avatarUrl: null,
    };

    const manyQspaceFiles = Array.from({ length: 12 }, (_, idx) => ({
      kind: 'file' as const,
      key: `project/drive-file:f${idx + 1}`,
      id: `f${idx + 1}`,
      type: 'drive-file' as const,
      title: `File ${String(idx + 1).padStart(2, '0')}.jpg`,
      folderId: 'project',
      depth: 1,
    }));

    const manyYandexFiles = Array.from({ length: 11 }, (_, idx) => ({
      path: `/yfile-${String(idx + 1).padStart(2, '0')}.jpg`,
      name: `yfile-${String(idx + 1).padStart(2, '0')}.jpg`,
      type: 'file' as const,
      size: 100,
      mime: 'image/jpeg',
      mediaType: 'image',
      md5: null,
      createdAt: null,
      modifiedAt: null,
      publicUrl: null,
      previewUrl: null,
    }));

    const listSpy = vi.spyOn(yandexDisk, 'list').mockResolvedValue({
      item: { path: '/', name: 'Yandex Disk', type: 'dir', size: null, mime: null, mediaType: null, md5: null, createdAt: null, modifiedAt: null, publicUrl: null, previewUrl: null },
      total: manyYandexFiles.length,
      offset: 0,
      limit: 100,
      items: manyYandexFiles,
    });

    try {
      const wrapper = mountSidebar({
        folders: [folders[1], ...manyQspaceFiles],
      });

      // Q Space folder capped at 8 files + "Показать ещё 4…"
      expect(wrapper.findAll('[data-sidebar-file]')).toHaveLength(8);
      const qMore = wrapper.get('[data-tree-show-more="project"]');
      expect(qMore.text()).toContain('Показать ещё 4');
      await qMore.trigger('click');
      expect(wrapper.findAll('[data-sidebar-file]')).toHaveLength(12);
      expect(wrapper.find('[data-tree-show-more="project"]').exists()).toBe(false);

      // Yandex folder capped at 8 files + "Показать ещё 3…"
      await wrapper.get('[data-yandex-toggle="/"]').trigger('click');
      await flushPromises();
      expect(wrapper.findAll('[data-yandex-file]')).toHaveLength(8);
      const yMore = wrapper.get('[data-tree-show-more="/"]');
      expect(yMore.text()).toContain('Показать ещё 3');
      await yMore.trigger('click');
      expect(wrapper.findAll('[data-yandex-file]')).toHaveLength(11);
      expect(wrapper.find('[data-tree-show-more="/"]').exists()).toBe(false);
    } finally {
      listSpy.mockRestore();
      resetYandexDiskStatus();
    }
  });

  it('#13 & #14: removes .is-album-related highlight/auto-expand, highlights workspace-selected folder with minimal branch expansion, collapses unrelated branches, and smooth-scrolls container', async () => {
    const deepFolders: DashboardFolderNavItem[] = [
      { id: 'root-a', name: 'BranchA', parentId: null, depth: 0, role: 'owner', technical: false, expanded: true, hasChildren: true, draggable: true, dropActive: false, reorderTarget: false },
      { id: 'child-a', name: 'LeafA', parentId: 'root-a', depth: 1, role: 'owner', technical: false, expanded: false, hasChildren: false, draggable: true, dropActive: false, reorderTarget: false },
      { id: 'root-b', name: 'BranchB', parentId: null, depth: 0, role: 'owner', technical: false, expanded: false, hasChildren: true, draggable: true, dropActive: false, reorderTarget: false },
      { id: 'child-b', name: 'LeafB', parentId: 'root-b', depth: 1, role: 'owner', technical: false, expanded: false, hasChildren: false, draggable: true, dropActive: false, reorderTarget: false },
    ];

    const wrapper = mountSidebar({
      activeSection: { kind: 'space', spaceId: 'alb-1' },
      folders: deepFolders,
      allFolders: deepFolders.map((f) => ({ id: f.id, name: f.name, parentId: f.parentId, hasChildren: f.hasChildren })),
      albumRelatedFolderIds: new Set(['child-b']),
    }, document.body);

    // #14: Album selection MUST NOT apply .is-album-related or auto-expand album-related folders
    expect(wrapper.find('.is-album-related').exists()).toBe(false);
    expect(wrapper.find('[data-album-related]').exists()).toBe(false);
    expect(wrapper.find('[data-dashboard-folder="child-b"]').exists()).toBe(false);

    // Mock container.scrollTo to verify #13 container-scoped smooth scroll
    const scrollEl = wrapper.get('[data-sidebar-scroll]').element as HTMLElement;
    const scrollToSpy = vi.fn();
    scrollEl.scrollTo = scrollToSpy;

    // Select folder child-b via highlightedFolderId -> expands root-b, collapses unrelated root-a, highlights child-b, scrolls container
    await wrapper.setProps({
      activeSection: { kind: 'home' },
      highlightedFolderId: 'child-b',
    });
    await flushPromises();

    expect(wrapper.find('[data-dashboard-folder="child-b"]').exists()).toBe(true);
    expect(wrapper.get('[data-dashboard-folder="child-b"]').classes()).toContain('active');
    expect(wrapper.find('[data-dashboard-folder="child-a"]').exists()).toBe(false); // unrelated BranchA collapsed!
    expect(scrollToSpy).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'smooth' }));

    // Switching highlightedFolderId to child-a collapses BranchB and expands BranchA
    scrollToSpy.mockClear();
    await wrapper.setProps({ highlightedFolderId: 'child-a' });
    await flushPromises();
    expect(wrapper.find('[data-dashboard-folder="child-a"]').exists()).toBe(true);
    expect(wrapper.get('[data-dashboard-folder="child-a"]').classes()).toContain('active');
    expect(wrapper.find('[data-dashboard-folder="child-b"]').exists()).toBe(false);
    expect(scrollToSpy).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'smooth' }));
  });

  it('does not highlight read-only folders for OS file drops and restricts non-owned folder drop targets to drive/yandex files', async () => {
    const folders: DashboardFolderNavItem[] = [
      { id: 'own-f', name: 'Own', parentId: null, depth: 0, role: 'owner', technical: false, expanded: false, hasChildren: false, draggable: true, dropActive: false, reorderTarget: false },
      { id: 'shared-edit', name: 'SharedEdit', parentId: null, depth: 0, role: 'edit', technical: false, expanded: false, hasChildren: false, draggable: false, dropActive: false, reorderTarget: false },
      { id: 'shared-read', name: 'SharedRead', parentId: null, depth: 0, role: 'read', technical: false, expanded: false, hasChildren: false, draggable: false, dropActive: false, reorderTarget: false },
    ];
    const wrapper = mountSidebar({
      folders,
      allFolders: folders.map((f) => ({ id: f.id, name: f.name, parentId: f.parentId, hasChildren: f.hasChildren })),
    });

    const externalFile = new File(['hello'], 'hello.txt', { type: 'text/plain' });
    const fileDataTransfer = {
      types: ['Files'],
      files: [externalFile],
      dropEffect: 'none',
      getData: () => '',
      setData: () => {},
    };

    // Read-only folder: must NOT highlight or emit drop-external-files
    const readRow = wrapper.get('[data-dashboard-folder="shared-read"]');
    await readRow.trigger('dragover', { dataTransfer: fileDataTransfer });
    expect(readRow.classes()).not.toContain('drag-over');
    await readRow.trigger('drop', { dataTransfer: fileDataTransfer });
    expect(wrapper.emitted('drop-external-files')).toBeUndefined();

    // Shared edit folder: MUST highlight and emit drop-external-files
    const editRow = wrapper.get('[data-dashboard-folder="shared-edit"]');
    await editRow.trigger('dragover', { dataTransfer: fileDataTransfer });
    expect(editRow.classes()).toContain('drag-over');
    await editRow.trigger('drop', { dataTransfer: fileDataTransfer });
    expect(wrapper.emitted('drop-external-files')?.[0]).toEqual([
      { folderId: 'shared-edit', files: [externalFile] },
    ]);

    // Dragging a Q Space resource (canvas) over shared edit folder: must NOT highlight or set dropEffect='move'
    const dnd = useExplorerGroupDnd();
    dnd.startGroupDrag({
      source: 'explorer',
      items: [{ key: 'canvas:c1', id: 'c1', kind: 'canvas', name: 'Board' }],
    });
    const canvasDt = { types: [], dropEffect: 'none', getData: () => '', setData: () => {} };
    await editRow.trigger('dragover', { dataTransfer: canvasDt });
    expect(editRow.classes()).not.toContain('drag-over');
    expect(canvasDt.dropEffect).toBe('none');
    dnd.endGroupDrag();

    // Dragging a drive file over shared edit folder: MUST highlight and set dropEffect='move'
    dnd.startGroupDrag({
      source: 'explorer',
      items: [{ key: 'drive-file:f1', id: 'f1', kind: 'drive-file', name: 'photo.jpg' }],
    });
    const fileDt = { types: [], dropEffect: 'none', getData: () => '', setData: () => {} };
    await editRow.trigger('dragover', { dataTransfer: fileDt });
    expect(editRow.classes()).toContain('drag-over');
    expect(fileDt.dropEffect).toBe('move');
    dnd.endGroupDrag();
  });
});
