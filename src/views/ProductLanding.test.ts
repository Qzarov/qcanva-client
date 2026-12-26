// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import ProductLanding from './ProductLanding.vue';
import { useTheme } from '../composables/useTheme';
import { THEME_STORAGE_KEY } from '../theme/theme';

vi.mock('../api/client', () => ({ isAuthenticated: () => false }));
vi.mock('vue-router', () => ({ useRoute: () => ({ path: '/photos', fullPath: '/photos' }) }));

const render = () => mount(ProductLanding, {
  props: { intent: 'photos' },
  global: { stubs: { RouterLink: true, LandingScene: true } },
});

afterEach(() => {
  useTheme().setPreference('system');
  localStorage.clear();
  vi.unstubAllEnvs();
});

it('keeps the original light landing when theme selection is disabled', () => {
  vi.stubEnv('VITE_QSPACE_LANDING_THEME_ENABLED', '0');
  useTheme().setPreference('dark');
  const page = render();
  expect(page.find('[data-theme-menu-trigger]').exists()).toBe(false);
  expect(page.classes()).not.toContain('dark');
  page.unmount();
});

it('shares the app theme across product pages and their interactive scenes', async () => {
  vi.stubEnv('VITE_QSPACE_LANDING_THEME_ENABLED', '1');
  const page = render();
  await page.get('[data-theme-menu-trigger]').trigger('click');
  await page.get('[data-theme-choice="dark"]').trigger('click');
  expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  for (const intent of ['photos', 'workspace', 'drive'] as const) {
    await page.setProps({ intent });
    expect(page.classes()).toContain('dark');
    expect(page.get('landing-scene-stub').classes()).toContain('landing-dark');
  }
  await page.get('[data-theme-choice="light"]').trigger('click');
  expect(page.classes()).not.toContain('dark');
  await page.get('[data-theme-choice="system"]').trigger('click');
  expect(useTheme().preference.value).toBe('system');
  page.unmount();
});
