// @vitest-environment jsdom

import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import UiAddTile from './UiAddTile.vue';

describe('UiAddTile', () => {
  it('renders snowdrift/frost attributes, ice rime, orb icon, title, and optional subtitle', () => {
    const base = mount(UiAddTile, { props: { title: 'Add item' } });

    const btn = base.get('button.ui-add-tile');
    expect(btn.attributes('type')).toBe('button');
    expect(btn.attributes('data-winter-frost')).toBe('');
    expect(btn.attributes('data-winter-snowdrift')).toBe('');
    expect(btn.find('.wl-ice-rime').attributes('aria-hidden')).toBe('true');
    expect(btn.find('.ui-add-tile-orb svg').exists()).toBe(true);
    expect(btn.get('.ui-add-tile-title').text()).toBe('Add item');
    expect(btn.find('.ui-add-tile-sub').exists()).toBe(false);

    const withSubtitle = mount(UiAddTile, {
      props: { title: 'Add wish', subtitle: 'Link or photo' },
    });
    expect(withSubtitle.get('.ui-add-tile-sub').text()).toBe('Link or photo');
  });

  it('emits click when enabled and blocks click when disabled', async () => {
    const enabled = mount(UiAddTile, { props: { title: 'Add' } });
    await enabled.get('button.ui-add-tile').trigger('click');
    expect(enabled.emitted('click')).toHaveLength(1);
    expect(enabled.emitted('click')?.[0]?.[0]).toBeInstanceOf(MouseEvent);

    const disabled = mount(UiAddTile, { props: { title: 'Add', disabled: true } });
    const btn = disabled.get('button.ui-add-tile');
    expect(btn.attributes('disabled')).toBeDefined();
    await btn.trigger('click');
    expect(disabled.emitted('click')).toBeUndefined();
  });
});
