// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import DriveItemActionsMenu from './DriveItemActionsMenu.vue';

const item = {
  id: 'file-1',
  kind: 'file' as const,
  name: 'notes.txt',
  sizeBytes: 10,
  mime: 'text/plain',
  updatedAt: '2026-11-09T12:00:00.000Z',
  sortDate: '2026-11-09T12:00:00.000Z',
  ownerId: 'user-1',
  folderId: 'root',
};

describe('DriveItemActionsMenu', () => {
  it('renders the shared file actions and emits the chosen action', async () => {
    const wrapper = mount(DriveItemActionsMenu, {
      props: { item, active: true, phoneActive: false, phonePathAvailable: false },
    });

    expect(wrapper.findAll('[role="menuitem"]').map((entry) => entry.attributes('data-action'))).toEqual([
      'share', 'download', 'rename', 'properties', 'trash',
    ]);
    await wrapper.get('[data-action="share"]').trigger('click');
    expect(wrapper.emitted('share')).toHaveLength(1);
    await wrapper.get('[data-action="rename"]').trigger('click');
    expect(wrapper.emitted('rename')).toHaveLength(1);
  });

  it('shows phone actions only when the path is available', () => {
    const wrapper = mount(DriveItemActionsMenu, {
      props: { item, active: true, phoneActive: true, phonePathAvailable: true },
    });

    expect(wrapper.find('[data-action="phone-fetch"]').exists()).toBe(true);
    expect(wrapper.find('[data-action="phone-evict"]').exists()).toBe(true);
  });

  it('exposes share and download for text-document and treats .qdoc as a normal file without import-qdoc', async () => {
    const docWrapper = mount(DriveItemActionsMenu, {
      props: { item: { ...item, id: 'doc-1', kind: 'text-document', name: 'Plan' }, active: true, phoneActive: false, phonePathAvailable: false },
    });
    expect(docWrapper.findAll('[role="menuitem"]').map((entry) => entry.attributes('data-action'))).toEqual([
      'share', 'download',
    ]);
    await docWrapper.get('[data-action="download"]').trigger('click');
    expect(docWrapper.emitted('download')).toHaveLength(1);

    const qdocWrapper = mount(DriveItemActionsMenu, {
      props: { item: { ...item, id: 'qdoc-1', name: 'legacy.qdoc' }, active: true, phoneActive: false, phonePathAvailable: false },
    });
    expect(qdocWrapper.find('[data-action="import-qdoc"]').exists()).toBe(false);
    expect(qdocWrapper.findAll('[role="menuitem"]').map((entry) => entry.attributes('data-action'))).toEqual([
      'share', 'download', 'rename', 'properties', 'trash',
    ]);
  });
});
