// @vitest-environment jsdom

import { mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, nextTick, ref } from 'vue';
import UiModal from './UiModal.vue';
import WinterDialogDecor from '../dashboard/WinterDialogDecor.vue';
import WinterSnowfall from '../dashboard/WinterSnowfall.vue';
import { useWinterTheme } from '../../composables/useWinterTheme';

const { winterEnabled } = useWinterTheme();
const initialWinter = winterEnabled.value;
const mounted: VueWrapper[] = [];

interface ModalTestProps {
  label?: string;
  ariaLabelledby?: string;
  ariaDescribedby?: string;
  role?: 'dialog' | 'alertdialog';
  backdropClass?: string;
  backdropAttrs?: Record<string, unknown>;
  dismissible?: boolean;
  closeOnEscape?: boolean;
  winterDecor?: boolean;
  teleport?: boolean;
  teleportDisabled?: boolean;
  bodyScroll?: boolean;
  showGrabber?: boolean;
}

function mountModal(
  props: ModalTestProps = {},
  slots: Record<string, string> = { default: '<p>Modal body</p>' },
  attrs: Record<string, unknown> = {},
) {
  const wrapper = mount(UiModal, {
    props: { label: 'Test dialog', ...props },
    attrs,
    slots,
    attachTo: document.body,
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

  it('defers ambient backdrop snow by 260ms and renders WinterDialogDecor when winter is visible', async () => {
    vi.useFakeTimers();
    try {
      const wrapper = mountModal({ backdropClass: 'custom-backdrop' });

      const backdrop = wrapper.get('.ui-modal-backdrop');
      expect(backdrop.classes()).toContain('custom-backdrop');
      expect(wrapper.get('.ui-modal').classes()).toContain('has-winter-decor');
      expect(wrapper.findComponent(WinterDialogDecor).exists()).toBe(true);
      // Frame 1: ambient snowfall is deferred so modal open animation stays at 120Hz
      expect(wrapper.find('.ui-modal-backdrop > .ui-modal-ambient-snow').exists()).toBe(false);
      expect(wrapper.get('.ui-modal-body').text()).toBe('Modal body');

      vi.advanceTimersByTime(260);
      await nextTick();
      expect(wrapper.find('.ui-modal-backdrop > .ui-modal-ambient-snow').exists()).toBe(true);
      expect(wrapper.findAllComponents(WinterSnowfall)).toHaveLength(2);

      winterEnabled.value = false;
      await nextTick();
      expect(wrapper.findComponent(WinterDialogDecor).exists()).toBe(false);
      expect(wrapper.find('.ui-modal-ambient-snow').exists()).toBe(false);
      expect(wrapper.findComponent(WinterSnowfall).exists()).toBe(false);
      expect(wrapper.get('.ui-modal').classes()).not.toContain('has-winter-decor');
    } finally {
      vi.useRealTimers();
    }
  });

  it('omits WinterDialogDecor and ambient snow when winterDecor is false', () => {
    const wrapper = mountModal({ winterDecor: false });

    expect(wrapper.findComponent(WinterDialogDecor).exists()).toBe(false);
    expect(wrapper.find('.ui-modal-ambient-snow').exists()).toBe(false);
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

  it('supports alertdialog role, aria-labelledby, aria-describedby, backdropAttrs, bodyScroll=false, showGrabber=false', () => {
    const wrapper = mountModal(
      {
        label: undefined,
        role: 'alertdialog',
        ariaLabelledby: 'dlg-title',
        ariaDescribedby: 'dlg-desc',
        backdropAttrs: { 'data-custom-backdrop': '' },
        bodyScroll: false,
        showGrabber: false,
      },
      { default: '<header id="dlg-title">Title</header><p id="dlg-desc">Desc</p>' },
      { class: 'custom-panel', 'data-testid': 'custom-dialog' },
    );

    const backdrop = wrapper.get('.ui-modal-backdrop');
    expect(backdrop.attributes('data-custom-backdrop')).toBe('');
    const dialog = wrapper.get('[role="alertdialog"]');
    expect(dialog.classes()).toContain('custom-panel');
    expect(dialog.classes()).toContain('ui-modal--no-body-scroll');
    expect(dialog.attributes('data-testid')).toBe('custom-dialog');
    expect(dialog.attributes('aria-label')).toBeUndefined();
    expect(dialog.attributes('aria-labelledby')).toBe('dlg-title');
    expect(dialog.attributes('aria-describedby')).toBe('dlg-desc');
    expect(wrapper.find('.ui-modal-body').exists()).toBe(false);
    expect(wrapper.find('[data-sheet-handle]').exists()).toBe(false);
    expect(dialog.get('#dlg-title').text()).toBe('Title');
  });

  it('teleports to document.body when teleport=true and teleportDisabled=false', () => {
    const wrapper = mountModal({ teleport: true, teleportDisabled: false }, { default: '<p>Teleported</p>' }, { 'data-testid': 'tp-modal' });

    expect(document.body.querySelector('[data-testid="tp-modal"]')).not.toBeNull();
    wrapper.unmount();
    expect(document.body.querySelector('[data-testid="tp-modal"]')).toBeNull();
  });

  it('renders a direct element root when teleport is false so <Transition> works without warnings', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onAfterLeave = vi.fn();
    const visible = ref(true);

    const Host = defineComponent({
      components: { UiModal },
      setup: () => ({ visible, onAfterLeave }),
      template: '<Transition name="fade" @after-leave="onAfterLeave"><UiModal v-if="visible" label="Animated"><p>Hi</p></UiModal></Transition>',
    });

    const wrapper = mount(Host, {
      attachTo: document.body,
      global: { stubs: { transition: false } },
    });
    mounted.push(wrapper);

    expect(wrapper.find('.ui-modal-backdrop').exists()).toBe(true);
    visible.value = false;
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(onAfterLeave).toHaveBeenCalledTimes(1);
    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('clears one-shot is-sheet-entering class after animationend so entrance animation cannot replay', async () => {
    const wrapper = mountModal();
    const dialog = wrapper.get('.ui-modal');
    const backdrop = wrapper.get('.ui-modal-backdrop');

    expect(dialog.classes()).toContain('is-sheet-entering');
    expect(backdrop.classes()).toContain('is-sheet-entering');

    dialog.element.dispatchEvent(new Event('animationend', { bubbles: true }));
    await nextTick();

    expect(dialog.classes()).not.toContain('is-sheet-entering');
    expect(backdrop.classes()).not.toContain('is-sheet-entering');
  });
});
