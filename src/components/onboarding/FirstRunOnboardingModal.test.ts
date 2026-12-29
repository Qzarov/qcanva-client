// @vitest-environment jsdom
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prefMocks = vi.hoisted(() => ({
  getPreference: vi.fn().mockResolvedValue(null),
  putPreference: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../api/preferences', () => ({
  getPreference: prefMocks.getPreference,
  putPreference: prefMocks.putPreference,
}));

import { useExplorerLayoutPrefs } from '../../composables/useExplorerLayoutPrefs';
import { useI18n } from '../../composables/useI18n';
import { useTheme } from '../../composables/useTheme';
import { ACCENT_STORAGE_KEY, PALETTE_STORAGE_KEY } from '../../theme/palettes';
import { THEME_STORAGE_KEY } from '../../theme/theme';
import {
  __resetFirstRunOnboardingForTests,
  openFirstRunOnboarding,
  useFirstRunOnboarding,
} from '../../onboarding/useFirstRunOnboarding';
import FirstRunOnboardingModal from './FirstRunOnboardingModal.vue';

const UiModalStub = {
  inheritAttrs: false,
  emits: ['close'],
  template: '<section class="ui-modal" v-bind="$attrs"><slot /></section>',
};

function stubViewport(width: number, coarse = false) {
  const mobile = width <= 768;
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  });
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: (mobile && query.includes('max-width: 768px')) || (coarse && query.includes('pointer: coarse')),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

enableAutoUnmount(afterEach);

describe('FirstRunOnboardingModal', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv('VITE_QSPACE_MULTI_THEMES_ENABLED', '1');
    localStorage.clear();
    localStorage.setItem('token', 'tok-1');
    localStorage.setItem('accessMode', 'user');
    localStorage.setItem('currentUser', JSON.stringify({ id: 'u1', email: 'u1@qspace.local', name: 'Test', accessMode: 'user' }));
    prefMocks.putPreference.mockClear();
    __resetFirstRunOnboardingForTests();
    useI18n().setLocale('ru');
    useTheme().setPreference('dark', { persist: false });
    useTheme().setPalette('emerald', { persist: false });
    useTheme().setAccent('sapphire', { persist: false });
  });

  afterEach(() => {
    __resetFirstRunOnboardingForTests();
    vi.unstubAllEnvs();
  });

  it('renders 2 steps, 4 desktop presets, neutral graphite, localized units, and zero-persist Step 2 preview until finish', async () => {
    stubViewport(1440);
    openFirstRunOnboarding(false);

    const wrapper = mount(FirstRunOnboardingModal, {
      global: { stubs: { UiModal: UiModalStub } },
    });

    expect(wrapper.findAll('[data-onboarding-step]')).toHaveLength(2);
    const presetIds = wrapper.findAll('[data-onboarding-preset]').map((el) => el.attributes('data-onboarding-preset'));
    expect(presetIds).toEqual(['classic', 'engineer', 'photo', 'focus']);
    expect(wrapper.find('[data-onboarding-desktop-preview]').exists()).toBe(true);
    expect(wrapper.find('[data-onboarding-mobile-preview]').exists()).toBe(false);
    expect(useTheme().palette.value).toBe('graphite');
    expect(useTheme().accent.value).toBe('sapphire');

    // Selecting Engineer updates Explorer layout while preserving neutral graphite
    await wrapper.get('[data-onboarding-preset="engineer"]').trigger('click');
    expect(useExplorerLayoutPrefs().viewMode.value).toBe('table');
    expect(useExplorerLayoutPrefs().showFilesInTree.value).toBe(true);
    expect(useTheme().palette.value).toBe('graphite');
    expect(useTheme().accent.value).toBe('sapphire');

    // Switching language to EN updates copy AND sample file size units live
    await wrapper.get('[data-onboarding-lang="en"]').trigger('click');
    expect(useI18n().locale.value).toBe('en');
    expect(wrapper.get('#first-run-onboarding-title').text()).toBe('Choose interface style');
    expect(wrapper.text()).toContain('48 KB');
    expect(wrapper.text()).not.toContain('48 КБ');
    await wrapper.get('[data-onboarding-lang="ru"]').trigger('click');
    expect(wrapper.get('#first-run-onboarding-title').text()).toBe('Выберите стиль интерфейса');
    expect(wrapper.text()).toContain('48 КБ');

    // Advance to Step 2 -> ThemeSelector + ThemePalettePicker update live WITHOUT premature persistence
    await wrapper.get('[data-onboarding-next]').trigger('click');
    expect(wrapper.find('[data-theme-palette-picker]').exists()).toBe(true);
    expect(wrapper.findAll('[data-palette-choice]')).toHaveLength(4);
    expect(wrapper.findAll('[data-accent-choice]')).toHaveLength(6);

    await wrapper.get('[data-theme-choice="light"]').trigger('click');
    await wrapper.get('[data-accent-choice="lavender"]').trigger('click');
    expect(useTheme().preference.value).toBe('light');
    expect(useTheme().palette.value).toBe('graphite');
    expect(useTheme().accent.value).toBe('lavender');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(ACCENT_STORAGE_KEY)).toBeNull();
    expect(prefMocks.putPreference).not.toHaveBeenCalled();

    // Back returns to Step 1
    await wrapper.get('[data-onboarding-back]').trigger('click');
    expect(wrapper.findAll('[data-onboarding-preset]')).toHaveLength(4);

    // Advance again & finish -> persists theme + onboarding atomically
    await wrapper.get('[data-onboarding-next]').trigger('click');
    await wrapper.get('[data-onboarding-finish]').trigger('click');
    expect(useFirstRunOnboarding().open.value).toBe(false);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(localStorage.getItem(PALETTE_STORAGE_KEY)).toBe('graphite');
    expect(localStorage.getItem(ACCENT_STORAGE_KEY)).toBe('lavender');
  });

  it('aligns JS breakpoint strictly to <= 768px (landscape 850px coarse uses desktop layout, 390px uses 3 mobile presets)', async () => {
    // 850px coarse landscape matches desktop CSS (> 768px) -> 4 desktop presets
    stubViewport(850, true);
    openFirstRunOnboarding(false);
    const landscape = mount(FirstRunOnboardingModal, {
      global: { stubs: { UiModal: UiModalStub } },
    });
    expect(landscape.findAll('[data-onboarding-preset]').map((el) => el.attributes('data-onboarding-preset'))).toEqual([
      'classic',
      'engineer',
      'photo',
      'focus',
    ]);
    landscape.unmount();
    useFirstRunOnboarding().skipFirstRunOnboarding();
    expect(useTheme().palette.value).toBe('emerald');

    // 390px mobile -> ONLY 3 mobile presets + mobile preview
    __resetFirstRunOnboardingForTests();
    localStorage.clear();
    localStorage.setItem('token', 'tok-1');
    localStorage.setItem('accessMode', 'user');
    localStorage.setItem('currentUser', JSON.stringify({ id: 'u1', email: 'u1@qspace.local', name: 'Test', accessMode: 'user' }));
    stubViewport(390, true);
    openFirstRunOnboarding(true);

    const wrapper = mount(FirstRunOnboardingModal, {
      global: { stubs: { UiModal: UiModalStub } },
    });

    const presetIds = wrapper.findAll('[data-onboarding-preset]').map((el) => el.attributes('data-onboarding-preset'));
    expect(presetIds).toEqual(['mobile-cards', 'mobile-compact', 'mobile-list']);
    expect(wrapper.find('[data-onboarding-preset="engineer"]').exists()).toBe(false);
    expect(wrapper.find('[data-onboarding-preset="focus"]').exists()).toBe(false);
    expect(wrapper.find('[data-onboarding-mobile-preview]').exists()).toBe(true);
    expect(wrapper.find('[data-onboarding-desktop-preview]').exists()).toBe(false);
    expect(wrapper.findAll('.ob-step-chip')).toHaveLength(2);
    expect(wrapper.findAll('.ob-lang-chip')).toHaveLength(2);

    await wrapper.get('[data-onboarding-preset="mobile-compact"]').trigger('click');
    expect(useExplorerLayoutPrefs().mobileTileCols.value).toBe(3);
    expect(useTheme().palette.value).toBe('graphite');

    await wrapper.get('[data-onboarding-skip]').trigger('click');
    expect(useFirstRunOnboarding().open.value).toBe(false);
    expect(useTheme().palette.value).toBe('emerald');
  });
});
