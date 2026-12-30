// @vitest-environment jsdom
import { THEME_PALETTES } from '../theme/palettes';
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ThemeMenu from './ThemeMenu.vue';
import { useTheme } from '../composables/useTheme';
import { useI18n } from '../composables/useI18n';

describe('ThemeMenu', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    useI18n().setLocale('en');
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-palette');
    document.documentElement.removeAttribute('data-accent');
    document.body.innerHTML = '';
    useTheme().setPreference('system');
    vi.stubEnv('VITE_QSPACE_MULTI_THEMES_ENABLED', '1');
    useTheme().setPalette('emerald');
    useTheme().setAccent('sapphire');
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('opens from a labelled button and closes on Escape', async () => {
    const wrapper = mount(ThemeMenu, { attachTo: document.body });
    expect(wrapper.get('[data-theme-menu-trigger]').attributes()).toMatchObject({
      'aria-expanded': 'false',
      'aria-haspopup': 'dialog',
      'aria-label': 'Theme',
    });
    const trigger = wrapper.get('[data-theme-menu-trigger]');
    (trigger.element as HTMLButtonElement).focus();
    await trigger.trigger('click');
    expect(wrapper.get('[data-theme-menu-trigger]').attributes('aria-expanded')).toBe('true');
    expect(wrapper.find('[data-theme-menu]').exists()).toBe(true);
    await wrapper.trigger('keydown', { key: 'Escape' });
    expect(wrapper.find('[data-theme-menu]').exists()).toBe(false);
    expect(document.activeElement).toBe(trigger.element);
  });

  it('shows a recognizable icon for the selected theme', async () => {
    useTheme().setPreference('light');
    const wrapper = mount(ThemeMenu);
    expect(wrapper.get('[data-theme-menu-trigger]').text()).toBe('☀');
    expect(wrapper.get('[data-theme-menu-trigger]').attributes('title')).toBe('Theme');

    useTheme().setPreference('dark');
    await wrapper.vm.$nextTick();
    expect(wrapper.get('[data-theme-menu-trigger]').text()).toBe('☾');
  });

  it('closes from its backdrop', async () => {
    const wrapper = mount(ThemeMenu);
    await wrapper.get('[data-theme-menu-trigger]').trigger('click');
    await wrapper.get('[data-theme-menu-backdrop]').trigger('click');
    expect(wrapper.find('[data-theme-menu]').exists()).toBe(false);
  });

  it('opens from ArrowDown and focuses the first theme choice', async () => {
    const wrapper = mount(ThemeMenu, { attachTo: document.body });
    const trigger = wrapper.get('[data-theme-menu-trigger]');

    (trigger.element as HTMLButtonElement).focus();
    await trigger.trigger('keydown', { key: 'ArrowDown' });

    const firstChoice = wrapper.get('[data-theme-choice="system"]');
    expect(wrapper.find('[data-theme-menu]').attributes('role')).toBe('dialog');
    expect(wrapper.get('[data-theme-menu-trigger]').attributes('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(firstChoice.element);
  });

  it('hides palette picker when experimental multi-themes flag is off', async () => {
    const wrapper = mount(ThemeMenu, { attachTo: document.body });
    await wrapper.get('[data-theme-menu-trigger]').trigger('click');

    expect(wrapper.findAll('[role="radio"]')).toHaveLength(3);
    expect(wrapper.findAll('[data-palette-choice]')).toHaveLength(0);
    expect(wrapper.get('[data-theme-menu]').classes()).not.toContain('theme-menu-popover--multi');
  });

  it('renders compact palette picker inside the popover when flag is on and switches palette and accent', async () => {
    vi.stubEnv('VITE_QSPACE_MULTI_THEMES_ENABLED', '1');
    const wrapper = mount(ThemeMenu, { attachTo: document.body });
    await wrapper.get('[data-theme-menu-trigger]').trigger('click');

    expect(wrapper.findAll('[role="radio"]')).toHaveLength(3);
    expect(wrapper.get('[data-theme-menu]').classes()).toContain('theme-menu-popover--multi');
    expect(wrapper.findAll('[data-palette-choice]')).toHaveLength(THEME_PALETTES.length);

    await wrapper.get('[data-palette-choice="graphite"]').trigger('click');
    expect(useTheme().palette.value).toBe('graphite');
    expect(wrapper.findAll('[data-accent-choice]')).toHaveLength(6);

    await wrapper.get('[data-accent-choice="coral"]').trigger('click');
    expect(useTheme().accent.value).toBe('coral');
  });

  it('closes on outside pointerdown even when backdrop is clipped by a backdrop-filter topbar', async () => {
    const outside = document.createElement('div');
    document.body.appendChild(outside);

    const wrapper = mount(ThemeMenu, { attachTo: document.body });
    await wrapper.get('[data-theme-menu-trigger]').trigger('click');
    expect(wrapper.find('[data-theme-menu]').exists()).toBe(true);

    // Pointerdown inside popover keeps it open.
    const popoverEl = wrapper.get('[data-theme-menu]').element;
    popoverEl.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await wrapper.vm.$nextTick();
    expect(wrapper.find('[data-theme-menu]').exists()).toBe(true);

    // Pointerdown outside closes it via document capture listener.
    outside.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await wrapper.vm.$nextTick();
    expect(wrapper.find('[data-theme-menu]').exists()).toBe(false);

    wrapper.unmount();
  });
});
