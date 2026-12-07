// @vitest-environment jsdom

import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it } from 'vitest';
import { useI18n } from '../../composables/useI18n';
import DashboardAddDialog from './DashboardAddDialog.vue';

describe('DashboardAddDialog wishlist tile', () => {
  beforeEach(() => {
    useI18n().setLocale('en');
  });

  it('offers a wishlist among the templates and creates it in the chosen folder', async () => {
    const wrapper = mount(DashboardAddDialog, {
      props: { folders: [{ id: 'folder-1', name: 'Docs', depth: 0 }], initialFolderId: 'folder-1' },
    });
    await wrapper.findAll('.dashboard-add-grid-6 .dashboard-add-option').find((b) => b.text() === 'Template')!.trigger('click');

    const tile = wrapper.get('[data-add-expand="template"] [data-template-type="wishlist"]');
    expect(tile.text()).toBe('Wishlist');
    await tile.trigger('click');
    expect(wrapper.emitted('create-template')).toEqual([['wishlist', 'folder-1']]);
  });
});
