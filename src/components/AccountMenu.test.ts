// @vitest-environment jsdom
import { THEME_PALETTES } from '../theme/palettes';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearToken } from '../api/client';
import AccountMenu from './AccountMenu.vue';
import { useWinterTheme } from '../composables/useWinterTheme';
import { useTheme } from '../composables/useTheme';
import { useI18n } from '../composables/useI18n';
import { runBackHandlers } from '../composables/useBackHandler';

const push = vi.fn();
const resetPlugins = vi.hoisted(() => vi.fn());
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }));
vi.mock('../api/client', () => ({
  clearToken: vi.fn(),
  getCurrentUser: vi.fn(() => ({ id: 'u1', name: 'Ada', email: 'ada@example.com' })),
}));
vi.mock('../composables/usePlugins', () => ({
  usePlugins: () => ({ reset: resetPlugins }),
}));

enableAutoUnmount(afterEach);

describe('AccountMenu', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    useI18n().setLocale('en');
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-palette');
    document.documentElement.removeAttribute('data-accent');
    vi.stubEnv('VITE_QSPACE_MULTI_THEMES_ENABLED', '1');
    useTheme().setPalette('emerald');
    useTheme().setAccent('sapphire');
    vi.unstubAllEnvs();
    document.body.innerHTML = '';
    push.mockClear();
    resetPlugins.mockClear();
    vi.mocked(clearToken).mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('opens theme choices from the user icon', async () => {
    const wrapper = mount(AccountMenu, { global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } } });
    expect(wrapper.get('[data-account-menu-trigger]').attributes('aria-label')).toContain('Ada');
    await wrapper.get('[data-account-menu-trigger]').trigger('click');
    expect(wrapper.findAll('[role="radio"]')).toHaveLength(3);
  });

  it.each([
    ['ru', 'Новогодняя тема', 'Системная'],
    ['en', 'New Year theme', 'System'],
  ] as const)('keeps the %s winter switch separate from the three theme choices', async (locale, label, system) => {
    useI18n().setLocale(locale);
    const { winterEnabled } = useWinterTheme();
    const initial = winterEnabled.value;
    const wrapper = mount(AccountMenu, {
      props: { glass: true },
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    try {
      await wrapper.get('[data-account-menu-trigger]').trigger('click');
      const toggle = wrapper.get('.account-theme-heading button');
      expect(toggle.text()).toBe('');
      expect(toggle.get('svg').attributes('aria-hidden')).toBe('true');
      expect(toggle.attributes('aria-label')).toBe(label);
      expect(toggle.attributes('title')).toBe(label);
      expect(toggle.attributes('aria-pressed')).toBe(String(initial));
      const choices = wrapper.get('[role="radiogroup"]');
      expect(choices.findAll('button')).toHaveLength(3);
      expect(choices.get('[data-theme-choice="system"]').text()).toContain(system);
      const active = choices.get('[aria-checked="true"]').element;
      await toggle.trigger('click');
      expect(winterEnabled.value).toBe(!initial);
      expect(toggle.attributes('aria-pressed')).toBe(String(!initial));
      expect(choices.get('[aria-checked="true"]').element).toBe(active);
      await toggle.trigger('click');
      expect(winterEnabled.value).toBe(initial);
    } finally {
      wrapper.unmount();
      winterEnabled.value = initial;
    }
  });

  it('clears plugin and authentication state before returning to the landing page', async () => {
    const wrapper = mount(AccountMenu, { global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } } });
    await wrapper.get('[data-account-menu-trigger]').trigger('click');
    await wrapper.get('[data-account-menu-sign-out]').trigger('click');
    expect(resetPlugins).toHaveBeenCalledOnce();
    expect(clearToken).toHaveBeenCalledOnce();
    expect(push).toHaveBeenCalledWith({ name: 'landing' });
    expect(resetPlugins.mock.invocationCallOrder[0]!).toBeLessThan(vi.mocked(clearToken).mock.invocationCallOrder[0]!);
    expect(vi.mocked(clearToken).mock.invocationCallOrder[0]!).toBeLessThan(push.mock.invocationCallOrder[0]!);
  });

  it('supports compact sidebar placement without changing its menu', async () => {
    const wrapper = mount(AccountMenu, {
      props: { compact: true, placement: 'sidebar' },
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    expect(wrapper.classes()).toContain('account-menu--sidebar');
    expect(wrapper.classes()).toContain('account-menu--compact');
    await wrapper.get('[data-account-menu-trigger]').trigger('click');
    expect(wrapper.text()).toContain('Plugins');
    expect(wrapper.text()).toContain('Settings');
  });

  it('can leave out Plugins (dashboard sidebar, text documents) while keeping the rest', async () => {
    const wrapper = mount(AccountMenu, {
      props: { placement: 'sidebar', showPlugins: false },
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    await wrapper.get('[data-account-menu-trigger]').trigger('click');
    expect(wrapper.text()).not.toContain('Plugins');
    expect(wrapper.text()).toContain('Download apps');
    expect(wrapper.text()).toContain('Settings');
    expect(wrapper.find('[data-account-menu-downloads]').exists()).toBe(true);
    expect(wrapper.find('[data-account-menu-sign-out]').exists()).toBe(true);
  });

  it('opens from ArrowDown and focuses the theme choices with dialog semantics', async () => {
    const wrapper = mount(AccountMenu, {
      attachTo: document.body,
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });

    const trigger = wrapper.get('[data-account-menu-trigger]');
    expect(trigger.attributes('aria-haspopup')).toBe('dialog');

    (trigger.element as HTMLButtonElement).focus();
    await trigger.trigger('keydown', { key: 'ArrowDown' });

    const firstChoice = wrapper.get('[data-theme-choice="system"]');
    expect(wrapper.get('[data-account-menu]').attributes('role')).toBe('dialog');
    expect(wrapper.get('[data-account-menu-trigger]').attributes('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(firstChoice.element);
  });

  it('restores focus to the trigger after closing with Escape', async () => {
    const wrapper = mount(AccountMenu, {
      attachTo: document.body,
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });

    const trigger = wrapper.get('[data-account-menu-trigger]');
    await trigger.trigger('click');
    expect(wrapper.find('[data-account-menu]').exists()).toBe(true);

    await wrapper.trigger('keydown', { key: 'Escape' });
    await wrapper.vm.$nextTick();

    expect(wrapper.find('[data-account-menu]').exists()).toBe(false);
    expect(document.activeElement).toBe(trigger.element);
  });

  it('includes LanguageToggle inside the AccountMenu popover and switches locale', async () => {
    const { useI18n } = await import('../composables/useI18n');
    useI18n().setLocale('en');
    const wrapper = mount(AccountMenu, {
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    await wrapper.get('[data-account-menu-trigger]').trigger('click');
    const langSection = wrapper.get('[data-account-menu-language]');
    const toggleBtn = langSection.get('.language-toggle');
    expect(toggleBtn.text()).toBe('РУ');
    await toggleBtn.trigger('click');
    expect(useI18n().locale.value).toBe('ru');
    useI18n().setLocale('en');
  });

  it('hides palette picker when experimental multi-themes flag is off', async () => {
    const wrapper = mount(AccountMenu, {
      props: { glass: true },
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    await wrapper.get('[data-account-menu-trigger]').trigger('click');

    expect(wrapper.findAll('[role="radio"]')).toHaveLength(3);
    expect(wrapper.findAll('[data-palette-choice]')).toHaveLength(0);
  });

  it('switches palette and reveals 6 graphite accents when flag is on while keeping 3 polarity radios', async () => {
    vi.stubEnv('VITE_QSPACE_MULTI_THEMES_ENABLED', '1');
    const wrapper = mount(AccountMenu, {
      props: { glass: true },
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });
    await wrapper.get('[data-account-menu-trigger]').trigger('click');

    expect(wrapper.findAll('[role="radio"]')).toHaveLength(3);
    expect(wrapper.findAll('[data-palette-choice]')).toHaveLength(THEME_PALETTES.length);
    expect(wrapper.find('[data-graphite-accents]').exists()).toBe(false);

    await wrapper.get('[data-palette-choice="twilight"]').trigger('click');
    expect(useTheme().palette.value).toBe('twilight');
    expect(document.documentElement.dataset.palette).toBe('twilight');

    await wrapper.get('[data-palette-choice="graphite"]').trigger('click');
    expect(wrapper.find('[data-graphite-accents]').exists()).toBe(true);
    expect(wrapper.findAll('[data-accent-choice]')).toHaveLength(6);

    await wrapper.get('[data-accent-choice="teal"]').trigger('click');
    expect(useTheme().accent.value).toBe('teal');
    expect(document.documentElement.dataset.accent).toBe('teal');
    expect(wrapper.findAll('[role="radio"]')).toHaveLength(3);
  });

  it('closes on Android Back via LIFO back handler when open and ignores Back when closed', async () => {
    const wrapper = mount(AccountMenu, {
      props: { placement: 'sidebar', glass: true },
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    });

    expect(runBackHandlers()).toBe(false);

    await wrapper.get('[data-account-menu-trigger]').trigger('click');
    expect(wrapper.find('[data-account-menu]').exists()).toBe(true);

    expect(runBackHandlers()).toBe(true);
    await wrapper.vm.$nextTick();
    expect(wrapper.find('[data-account-menu]').exists()).toBe(false);
    expect(runBackHandlers()).toBe(false);

    wrapper.unmount();
  });
});
