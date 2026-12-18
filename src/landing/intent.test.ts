// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({ signedIn: false }));
vi.mock('../api/client', () => ({ isAuthenticated: () => session.signedIn }));
vi.mock('../tabs/flag', () => ({ tabsEnabled: () => false }));
vi.mock('../tabs/registry', () => ({}));
vi.mock('../views/LoginView.vue', () => ({ default: { name: 'Login' } }));
vi.mock('../views/DashboardView.vue', () => ({ default: { name: 'Dashboard' } }));
vi.mock('../views/ProductLanding.vue', () => ({ default: { name: 'ProductLanding' } }));

async function setup(enabled: boolean) {
  vi.resetModules();
  vi.stubEnv('VITE_QSPACE_LANDINGS_ENABLED', enabled ? '1' : '');
  const { default: router } = await import('../router');
  return { router, ...await import('./intent') };
}

afterEach(() => {
  session.signedIn = false;
  vi.unstubAllEnvs();
});

describe('product landings', () => {
  it('keeps new pages and registration routing off by default', async () => {
    const { router, registrationTarget, switchAuthLink } = await setup(false);
    expect(router.hasRoute('landing-photos')).toBe(false);
    expect(router.hasRoute('landing-workspace')).toBe(false);
    expect(router.hasRoute('landing-drive')).toBe(false);
    await router.push('/drive');
    expect(router.currentRoute.value.name).toBe('login');
    expect(registrationTarget({ intent: 'drive' })).toBe('/dashboard');
    expect(switchAuthLink({ intent: 'photos' }, 'login')).toBe('/login');
  });

  it('preserves the current page title when the same link is clicked again', async () => {
    const { router } = await setup(true);
    await router.push('/photos');
    document.title = 'Фото · QSpace';
    await router.push('/photos');
    expect(document.title).toBe('Фото · QSpace');
    await router.push('/login');
    expect(document.title).toBe('QCanva');
  });

  it('exposes product routes while protecting drive deep links', async () => {
    const { router } = await setup(true);
    for (const [path, intent] of Object.entries({
      '/': 'photos', '/photos': 'photos', '/workspace': 'workspace', '/for/drive': 'drive',
    })) {
      await router.push(path);
      expect(router.currentRoute.value.matched[0]?.props.default).toEqual({ intent });
    }
    for (const path of ['/drive', '/drive?utm_source=test']) {
      await router.push(path);
      expect(router.currentRoute.value.name).toBe('drive');
    }
    for (const path of ['/drive/folder-id', '/drive?view=photos']) {
      await router.push(path);
      expect(router.currentRoute.value).toMatchObject({ name: 'login', query: { redirect: path } });
    }
    session.signedIn = true;
    await router.push('/drive?view=photos');
    expect(router.currentRoute.value.fullPath).toBe('/dashboard?activity=gallery');
    await router.push('/drive');
    expect(router.currentRoute.value.name).toBe('drive');
  });

  it('retains only known destinations across both forms', async () => {
    const { router, authLink, registrationTarget, switchAuthLink } = await setup(true);
    for (const intent of ['photos', 'workspace', 'drive'] as const) {
      const redirect = { photos: '/dashboard?activity=gallery', workspace: '/dashboard', drive: '/drive' }[intent];
      const login = router.resolve(authLink(intent, 'login'));
      expect(login.query).toEqual({ intent, redirect });
      const register = router.resolve(switchAuthLink(login.query, 'register'));
      expect(register.path).toBe('/register');
      expect(registrationTarget(register.query)).toBe(redirect);
      expect(router.resolve(switchAuthLink(register.query, 'login')).fullPath).toBe(login.fullPath);
    }
    expect(registrationTarget({ intent: 'drive', redirect: '//example.org' })).toBe('/drive');
    expect(registrationTarget({ intent: ['drive', 'photos'], redirect: '//example.org' })).toBe('/dashboard');
    expect(registrationTarget({ intent: 'constructor' })).toBe('/dashboard');
  });
});
