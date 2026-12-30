// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isFacesEnabled } from '../../api/photos';
import { parseExplorerPath } from '../../navigation/resourceUrls';

vi.mock('../../api/spaces', () => ({
  spacesApi: { list: vi.fn().mockResolvedValue({ spaces: [] }) },
}));

vi.mock('../../api/yandexDisk', () => ({
  yandexDisk: {
    status: vi.fn().mockResolvedValue({ enabled: false, connected: false, reconnectRequired: false }),
    items: vi.fn().mockResolvedValue({ items: [], total: 0 }),
  },
}));

vi.mock('../../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/client')>();
  return {
    ...actual,
    resourceFolders: {
      list: vi.fn().mockResolvedValue({ own: [], shared: [] }),
    },
  };
});

describe('T-039 Faces feature flag, routing & FAB gating', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reads VITE_QSPACE_FACES_ENABLED strictly as === "1"', () => {
    vi.stubEnv('VITE_QSPACE_FACES_ENABLED', '0');
    expect(isFacesEnabled()).toBe(false);
    vi.stubEnv('VITE_QSPACE_FACES_ENABLED', '1');
    expect(isFacesEnabled()).toBe(true);
  });

  it('enables People row in GallerySidebar when VITE_QSPACE_FACES_ENABLED=1 and keeps it soon/disabled when 0', async () => {
    const { default: GallerySidebar } = await import('./GallerySidebar.vue');

    vi.stubEnv('VITE_QSPACE_FACES_ENABLED', '0');
    const wOff = mount(GallerySidebar, {
      props: {
        activeSection: 'library',
        counts: { library: 10, photos: 10, people: 5, favorites: 2, recent: 10, videos: 0, trash: 0 },
        folders: [],
      },
    });
    await flushPromises();
    const rowOff = wOff.get('[data-gallery-section="people"]');
    expect(rowOff.attributes('aria-disabled')).toBe('true');
    expect(rowOff.find('.gs-soon-pill').exists()).toBe(true);
    await rowOff.trigger('click');
    expect(wOff.emitted('select-section')).toBeUndefined();
    wOff.unmount();

    vi.stubEnv('VITE_QSPACE_FACES_ENABLED', '1');
    const wOn = mount(GallerySidebar, {
      props: {
        activeSection: 'library',
        counts: { library: 10, photos: 10, people: 5, favorites: 2, recent: 10, videos: 0, trash: 0 },
        folders: [],
      },
    });
    await flushPromises();
    const rowOn = wOn.get('[data-gallery-section="people"]');
    expect(rowOn.attributes('aria-disabled')).toBeUndefined();
    expect(rowOn.find('.gs-soon-pill').exists()).toBe(false);
    expect(rowOn.text()).toContain('5');
    await rowOn.trigger('click');
    expect(wOn.emitted('select-section')).toEqual([['people']]);
    wOn.unmount();
  });

  it('parses /media/people and /media/people/:personId via resourceUrls', () => {
    const peopleRoot = parseExplorerPath('/media/people');
    expect(peopleRoot).toMatchObject({
      namespace: 'media',
      mediaSection: 'people',
    });
    expect(peopleRoot?.personId ?? null).toBeNull();
    expect(parseExplorerPath('/media/people/p-anya')).toMatchObject({
      namespace: 'media',
      mediaSection: 'people',
      personId: 'p-anya',
    });
  });

  it('excludes gallerySection === "people" from showFolderFab in DashboardView.vue', () => {
    const src = readFileSync(resolve(__dirname, '../../views/DashboardView.vue'), 'utf8');
    const fabBlock = /const showFolderFab = computed\([\s\S]*?\)\);/.exec(src)?.[0] ?? '';
    expect(fabBlock).toContain("gallerySection.value !== 'trash'");
    expect(fabBlock).toContain("gallerySection.value !== 'people'");
  });
});
