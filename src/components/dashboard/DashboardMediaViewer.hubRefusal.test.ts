// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';

const { showMock, addMock, createMock } = vi.hoisted(() => ({ showMock: vi.fn(), addMock: vi.fn(), createMock: vi.fn() }));
vi.mock('../../composables/useToast', () => ({ useToast: () => ({ show: showMock }) }));
vi.mock('../photos/usePhotoSelectionActions', () => ({
  addGalleryAlbumItems: addMock,
  createGalleryAlbum: createMock.mockResolvedValue({ id: 'sp-new' }),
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

  it('a second submit after the refusal reuses the empty Space', async () => {
    const wrapper = await open();
    createMock.mockClear();
    await wrapper.get('.mv-album-menu-sep ~ button').trigger('click');
    await wrapper.get('[data-viewer-new-album-input]').setValue('Again');
    await wrapper.get('.mv-album-new-form').trigger('submit');
    await flushPromises();
    await wrapper.get('.mv-album-new-form').trigger('submit');
    await flushPromises();
    expect(createMock).toHaveBeenCalledTimes(1);
    expect(addMock).toHaveBeenCalledTimes(2);
  });

  it('a closed and reopened input creates a new Space', async () => {
    const wrapper = await open();
    createMock.mockClear();
    const submit = async () => {
      await wrapper.get('.mv-album-menu-sep ~ button').trigger('click');
      await wrapper.get('[data-viewer-new-album-input]').setValue('Again');
      await wrapper.get('.mv-album-new-form').trigger('submit');
      await flushPromises();
    };
    await submit();
    await wrapper.get('[data-viewer-album]').trigger('click');
    await wrapper.get('[data-viewer-album]').trigger('click');
    await flushPromises();
    await submit();
    expect(createMock).toHaveBeenCalledTimes(2);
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
