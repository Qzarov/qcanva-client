// @vitest-environment jsdom

import { mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import UiModal from './UiModal.vue';
import WinterDialogDecor from '../dashboard/WinterDialogDecor.vue';
import { useWinterTheme } from '../../composables/useWinterTheme';

const { winterEnabled } = useWinterTheme();
const initialWinter = winterEnabled.value;
const mounted: VueWrapper[] = [];

interface ModalTestProps {
  label?: string;
  backdropClass?: string;
  dismissible?: boolean;
  winterDecor?: boolean;
}

function mountModal(props: ModalTestProps = {}, slots: Record<string, string> = { default: '<p>Modal body</p>' }) {
  const wrapper = mount(UiModal, {
    props: { label: 'Test dialog', ...props },
    slots,
  });
  mounted.push(wrapper);
  return wrapper;
}

describe('UiModal', () => {
  beforeEach(() => {
    winterEnabled.value = true;
  });

  afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    winterEnabled.value = initialWinter;
  });

  it('embeds WinterDialogDecor and has-winter-decor by default when winter is visible', async () => {
    const wrapper = mountModal({ backdropClass: 'custom-backdrop' });

    expect(wrapper.get('.ui-modal-backdrop').classes()).toContain('custom-backdrop');
    expect(wrapper.get('.ui-modal').classes()).toContain('has-winter-decor');
    expect(wrapper.findComponent(WinterDialogDecor).exists()).toBe(true);
    expect(wrapper.get('.ui-modal-body').text()).toBe('Modal body');

    winterEnabled.value = false;
    await nextTick();
    expect(wrapper.findComponent(WinterDialogDecor).exists()).toBe(false);
    expect(wrapper.get('.ui-modal').classes()).not.toContain('has-winter-decor');
  });

  it('omits WinterDialogDecor when winterDecor is false', () => {
    const wrapper = mountModal({ winterDecor: false });

    expect(wrapper.findComponent(WinterDialogDecor).exists()).toBe(false);
    expect(wrapper.get('.ui-modal').classes()).not.toContain('has-winter-decor');
    expect(wrapper.get('.ui-modal-body').text()).toBe('Modal body');
  });

  it('emits close on backdrop click and Escape when dismissible', async () => {
    const wrapper = mountModal();

    expect(wrapper.find('[data-sheet-handle]').exists()).toBe(true);
    await wrapper.get('.ui-modal-backdrop').trigger('click');
    await wrapper.get('[role="dialog"]').trigger('keydown.esc');
    expect(wrapper.emitted('close')).toHaveLength(2);
  });

  it('blocks backdrop click and Escape close and hides grabber when dismissible is false', async () => {
    const wrapper = mountModal({ dismissible: false });

    expect(wrapper.find('[data-sheet-handle]').exists()).toBe(false);
    await wrapper.get('.ui-modal-backdrop').trigger('click');
    await wrapper.get('[role="dialog"]').trigger('keydown.esc');
    expect(wrapper.emitted('close')).toBeUndefined();
  });
});
