// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';

const { showMock, addMock } = vi.hoisted(() => ({ showMock: vi.fn(), addMock: vi.fn() }));
vi.mock('../../composables/useToast', () => ({ useToast: () => ({ show: showMock }) }));
vi.mock('../photos/usePhotoSelectionActions', () => ({
  addGalleryAlbumItems: addMock,
  createGalleryAlbum: vi.fn().mockResolvedValue({ id: 'sp-new' }),
  listGalleryAlbums: vi.fn().mockResolvedValue([{ id: 'sp-1', name: 'Trip' }]),
  albumRemoveErrorKey: () => 'photosAlbumRemoveFailedToast',
  removeGalleryAlbumItems: vi.fn(),
}));

import DashboardMediaViewer from './DashboardMediaViewer.vue';

enableAutoUnmount(afterEach);

async function open() {
  addMock.mockReset().mockRejectedValue(new ApiError(409, 'Q Hub rule', { code: 'hub_rule_active' }));
  showMock.mockReset();
  const wrapper = mount(DashboardMediaViewer, {
    props: {
      start: 0,
      items: [{ key: 'a', name: 'a.jpg', fileId: 'f1', canAlbum: true, preview: null, loadFull: async () => null, download: () => {} }],
    },
    global: { stubs: { teleport: true, transition: true } },
  });
  await wrapper.get('[data-viewer-album]').trigger('click');
  await flushPromises();
  return wrapper;
}

describe('DashboardMediaViewer: the hub refuses to add to a Space', () => {
  it('says why when a Space is ticked', async () => {
    const wrapper = await open();
    await wrapper.get('[data-viewer-album-choice="sp-1"]').trigger('click');
    await flushPromises();
    expect(showMock).toHaveBeenCalledWith(expect.stringContaining('Q Hub'), 'error');
  });

  it('says why when a new Space is created from the viewer', async () => {
    const wrapper = await open();
    await wrapper.get('.mv-album-menu-sep ~ button').trigger('click');
    await wrapper.get('[data-viewer-new-album-input]').setValue('New');
    await wrapper.get('.mv-album-new-form').trigger('submit');
    await flushPromises();
    expect(showMock).toHaveBeenCalledWith(expect.stringMatching(/(created but is empty|но он пуст)\. Q Hub rule$/), 'error');
  });
});
