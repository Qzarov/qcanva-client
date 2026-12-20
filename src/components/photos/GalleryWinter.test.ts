// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick } from 'vue';
import { resetExplorerLayoutPrefs, useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { resetSpaces } from '../../composables/useSpaces';
import { useWinterTheme } from '../../composables/useWinterTheme';
import DashboardSidebar from '../dashboard/DashboardSidebar.vue';
import WinterGarland from '../dashboard/WinterGarland.vue';
import DrivePhotos from './DrivePhotos.vue';
import GalleryPeopleGrid from './GalleryPeopleGrid.vue';
import GallerySidebar from './GallerySidebar.vue';

vi.mock('../../api/photos', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/photos')>();
  return {
    ...actual,
    isPhotosMock: () => false,
    renditionUrl: vi.fn().mockResolvedValue(''),
    photosApi: {
      ...actual.photosApi,
      albums: vi.fn().mockResolvedValue({ albums: [] }),
      details: vi.fn().mockResolvedValue(null),
      summary: vi.fn().mockResolvedValue({ groups: [] }),
      items: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
      edit: vi.fn().mockResolvedValue(undefined),
      getPreference: vi.fn().mockResolvedValue(null),
      putPreference: vi.fn().mockResolvedValue(undefined),
    },
  };
});

vi.mock('../../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/client')>();
  return {
    ...actual,
    isAuthenticated: () => true,
    getCurrentUser: () => ({ id: 'u1', email: 'u1@example.com', name: 'User' }),
    resourceFolders: {
      ...actual.resourceFolders,
      list: vi.fn().mockResolvedValue({ own: [], shared: [] }),
    },
  };
});

vi.mock('../../api/drive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/drive')>();
  return {
    ...actual,
    driveApi: {
      ...actual.driveApi,
      getFolderItems: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
      getFolder: vi.fn().mockResolvedValue({ folder: { name: 'Root' }, path: [] }),
    },
  };
});

vi.mock('../../api/spaces', () => ({
  spacesApi: {
    list: vi.fn().mockResolvedValue({ spaces: [] }),
    addItems: vi.fn().mockResolvedValue(undefined),
    addYandexFolder: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('../../api/yandexDisk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/yandexDisk')>();
  return {
    ...actual,
    yandexDisk: {
      ...actual.yandexDisk,
      status: vi.fn().mockResolvedValue({ enabled: false, connected: false }),
      list: vi.fn().mockResolvedValue({ items: [] }),
    },
  };
});

describe('Gallery winter parity', () => {
  const { winterEnabled } = useWinterTheme();
  const initialWinter = winterEnabled.value;

  beforeEach(() => {
    resetExplorerLayoutPrefs();
    resetSpaces();
    winterEnabled.value = true;
  });

  afterEach(() => {
    winterEnabled.value = initialWinter;
    resetExplorerLayoutPrefs();
  });

  it('renders headroom snowdrift and WinterGarland in DrivePhotos topbar and hides garland when winter is off or top chrome hides', async () => {
    const prefs = useExplorerLayoutPrefs();
    const wrapper = mount(DrivePhotos, {
      global: {
        stubs: {
          ExplorerInlineSearch: true,
          PhotosFeed: {
            template: '<div data-photos-feed-stub />',
            methods: {
              orderedItems: () => [],
            },
          },
          PhotosViewBar: true,
          PhotoPanel: true,
          PhotoViewer: true,
          DashboardTrash: true,
          FolderPickerDialog: true,
        },
      },
    });
    await flushPromises();

    try {
      const topbar = wrapper.get('header.dp-top');
      const snow = topbar.find('.headroom-snow.dp-top-snow');
      expect(snow.exists()).toBe(true);
      expect(snow.attributes('data-winter-snowdrift')).toBe('bottom');

      const garland = topbar.findComponent(WinterGarland);
      expect(garland.exists()).toBe(true);
      expect(garland.props('header')).toBe(true);
      expect(garland.classes()).toContain('headroom-garland');
      expect(garland.classes()).toContain('dp-top-garland');

      prefs.setHeadroomHidden(true);
      await nextTick();
      expect(topbar.classes()).toContain('is-hidden');
      expect(topbar.findComponent(WinterGarland).exists()).toBe(false);

      prefs.setHeadroomHidden(false);
      await nextTick();
      expect(topbar.findComponent(WinterGarland).exists()).toBe(true);

      winterEnabled.value = false;
      await nextTick();
      expect(topbar.findComponent(WinterGarland).exists()).toBe(false);
    } finally {
      wrapper.unmount();
    }
  });

  it('preserves sidebar winter decor (.sidebar-ice, .sidebar-sprig, mode switch snowdrift) when GallerySidebar is active in media mode', async () => {
    const Host = defineComponent({
      setup() {
        return () =>
          h('div', { class: 'winter-dashboard' }, [
            h(
              DashboardSidebar,
              {
                activeSection: { kind: 'gallery' },
                mode: 'media',
                mobileOpen: false,
                folders: [],
              },
              {
                'gallery-sidebar': () =>
                  h(GallerySidebar, {
                    activeSection: 'library',
                    folders: [],
                    albums: [],
                  }),
              },
            ),
          ]);
      },
    });

    const wrapper = mount(Host, {
      global: {
        stubs: {
          AccountMenu: true,
        },
      },
    });
    await flushPromises();

    try {
      expect(wrapper.find('[data-testid="gallery-sidebar"]').exists()).toBe(true);
      expect(wrapper.find('.sidebar-ice').exists()).toBe(true);
      expect(wrapper.find('.sidebar-sprig').exists()).toBe(true);
      const modeSwitchWrap = wrapper.find('.sb-mode-switch-wrap');
      expect(modeSwitchWrap.exists()).toBe(true);
      expect(modeSwitchWrap.attributes('data-winter-snowdrift')).toBeDefined();
    } finally {
      wrapper.unmount();
    }
  });

  it('adds data-winter-frost and data-winter-snowdrift attributes to GalleryPeopleGrid person cards', () => {
    const wrapper = mount(GalleryPeopleGrid, {
      props: {
        people: [
          { id: 'p1', name: 'Alice', count: 12 },
          { id: 'p2', name: 'Bob', count: 4 },
        ],
      },
    });

    try {
      const cards = wrapper.findAll('.gpg-card');
      expect(cards).toHaveLength(2);
      for (const card of cards) {
        expect(card.attributes('data-winter-frost')).toBeDefined();
        expect(card.attributes('data-winter-snowdrift')).toBeDefined();
      }
    } finally {
      wrapper.unmount();
    }
  });
});
