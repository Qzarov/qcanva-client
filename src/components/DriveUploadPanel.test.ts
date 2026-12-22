// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import DriveUploadPanel, { type DriveUploadItem } from './DriveUploadPanel.vue';
import { useI18n } from '../composables/useI18n';

const uploads: DriveUploadItem[] = [
  { id: 'up-1', file: new File(['a'], 'a.txt'), name: 'a.txt', size: 1, progress: 40, status: 'uploading' },
  { id: 'up-2', file: new File(['b'], 'b.txt'), name: 'b.txt', size: 1, progress: 100, status: 'done' },
];

describe('DriveUploadPanel', () => {
  beforeEach(() => {
    useI18n().setLocale('en');
  });
  it('renders progress and emits cancellation from the presentation layer', async () => {
    const wrapper = mount(DriveUploadPanel, { props: { uploads } });

    expect(wrapper.get('[data-upload-panel]').attributes('aria-label')).toBe('Uploads panel');
    expect(wrapper.get('[data-upload-item="up-1"]').text()).toContain('40%');
    expect(wrapper.get('[data-upload-item="up-2"]').text()).toContain('Done');

    await wrapper.get('[data-upload-cancel="up-1"]').trigger('click');
    expect(wrapper.emitted('cancel')).toEqual([[uploads[0]]]);
  });

  it('offers hiding only after all uploads finish', async () => {
    const wrapper = mount(DriveUploadPanel, { props: { uploads: [{ ...uploads[1]! }] } });
    await wrapper.get('[data-upload-hide]').trigger('click');
    expect(wrapper.emitted('hide')).toHaveLength(1);
  });
});

describe('DriveUploadPanel retry', () => {
  it('offers a retry only for a failed file that can be retried', async () => {
    useI18n().setLocale('en');
    const retry = vi.fn();
    const wrapper = mount(DriveUploadPanel, { props: { uploads: [
      { ...uploads[0]!, status: 'error' as const, errorMessage: 'busy', retry },
      { ...uploads[1]!, status: 'error' as const, errorMessage: 'no' },
    ] } });
    expect(wrapper.find('[data-upload-retry="up-2"]').exists()).toBe(false);
    await wrapper.get('[data-upload-retry="up-1"]').trigger('click');
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
