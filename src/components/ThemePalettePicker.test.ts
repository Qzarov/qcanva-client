// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ThemePalettePicker from './ThemePalettePicker.vue';
import { useTheme } from '../composables/useTheme';
import { useI18n } from '../composables/useI18n';
import { GRAPHITE_ACCENTS, THEME_PALETTES } from '../theme/palettes';

vi.hoisted(() => { vi.stubEnv('VITE_QSPACE_PULSAR_ENABLED', '1'); });

describe('ThemePalettePicker', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv('VITE_QSPACE_MULTI_THEMES_ENABLED', '1');
    useI18n().setLocale('en');
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-palette');
    document.documentElement.removeAttribute('data-accent');
    const theme = useTheme();
    theme.setPreference('dark');
    theme.setPalette('emerald');
    theme.setAccent('sapphire');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('renders all palette buttons inside role="group" without adding role="radio"', async () => {
    const wrapper = mount(ThemePalettePicker);
    expect(wrapper.findAll('[role="radio"]')).toHaveLength(0);
    expect(wrapper.get('[data-palette-group]').attributes('role')).toBe('group');

    const buttons = wrapper.findAll('[data-palette-choice]');
    expect(buttons).toHaveLength(THEME_PALETTES.length);
    await wrapper.get('[data-palette-choice="pulsar"]').trigger('click');
    expect(document.documentElement.dataset.palette).toBe('pulsar');
    await wrapper.get('[data-palette-choice="emerald"]').trigger('click');
    expect(wrapper.get('[data-palette-choice="emerald"]').attributes('aria-pressed')).toBe('true');
    expect(wrapper.get('[data-palette-choice="twilight"]').attributes('aria-pressed')).toBe('false');
    expect(wrapper.find('[data-graphite-accents]').exists()).toBe(false);
  });

  it('switches palette and reveals 6 graphite accents only when graphite is active', async () => {
    const wrapper = mount(ThemePalettePicker);

    await wrapper.get('[data-palette-choice="twilight"]').trigger('click');
    expect(useTheme().palette.value).toBe('twilight');
    expect(document.documentElement.dataset.palette).toBe('twilight');
    expect(wrapper.get('[data-palette-choice="twilight"]').attributes('aria-pressed')).toBe('true');
    expect(wrapper.find('[data-graphite-accents]').exists()).toBe(false);

    await wrapper.get('[data-palette-choice="graphite"]').trigger('click');
    expect(useTheme().palette.value).toBe('graphite');
    expect(document.documentElement.dataset.palette).toBe('graphite');
    expect(wrapper.find('[data-graphite-accents]').exists()).toBe(true);

    const accentButtons = wrapper.findAll('[data-accent-choice]');
    expect(accentButtons).toHaveLength(GRAPHITE_ACCENTS.length);
    expect(wrapper.get('[data-accent-choice="sapphire"]').attributes('aria-pressed')).toBe('true');

    await wrapper.get('[data-accent-choice="lavender"]').trigger('click');
    expect(useTheme().accent.value).toBe('lavender');
    expect(document.documentElement.dataset.accent).toBe('lavender');
    expect(wrapper.get('[data-accent-choice="lavender"]').attributes('aria-pressed')).toBe('true');
    expect(wrapper.get('[data-accent-choice="lavender"]').attributes('aria-label')).toBe('Lavender');

    await wrapper.get('[data-palette-choice="hearth"]').trigger('click');
    expect(wrapper.find('[data-graphite-accents]').exists()).toBe(false);
  });

  it('renders cards variant with mini-previews, descriptions, and adaptive polarity class', async () => {
    const wrapper = mount(ThemePalettePicker, { props: { variant: 'cards' } });
    expect(wrapper.classes()).toContain('palette-picker--cards');
    expect(wrapper.classes()).toContain('palette-picker--dark');
    expect(wrapper.findAll('.palette-preview')).toHaveLength(THEME_PALETTES.length);
    expect(wrapper.text()).toContain('Lilac accents and electric blue');
    expect(wrapper.text()).toContain('Signature Q Space look');
    expect(wrapper.text()).toContain('Indigo-lilac dusk with calm cards');

    useTheme().setPreference('light');
    await wrapper.vm.$nextTick();
    expect(wrapper.classes()).toContain('palette-picker--light');
  });

  it('localizes palette and accent labels in Russian', async () => {
    useI18n().setLocale('ru');
    useTheme().setPalette('graphite');
    const wrapper = mount(ThemePalettePicker, { props: { variant: 'cards' } });

    expect(wrapper.text()).toContain('Изумруд');
    expect(wrapper.text()).toContain('Вечернее небо');
    expect(wrapper.text()).toContain('Графит');
    expect(wrapper.text()).toContain('Тёплая бумага');
    expect(wrapper.text()).toContain('Контрастный акцент');
    expect(wrapper.get('[data-accent-choice="amber"]').attributes('aria-label')).toBe('Янтарь');
  });
});
