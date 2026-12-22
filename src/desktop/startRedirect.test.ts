import { describe, expect, it } from 'vitest';
import { desktopStartRedirect } from './startRedirect';

describe('desktopStartRedirect', () => {
  it('redirects landing to login when signed out', () => {
    expect(desktopStartRedirect({ name: 'landing' }, false)).toEqual({ name: 'login' });
  });

  it('redirects landing to dashboard when signed in', () => {
    expect(desktopStartRedirect({ name: 'landing' }, true)).toEqual({ name: 'dashboard' });
  });

  it('leaves /s/:token, /register, login and other routes alone', () => {
    for (const name of ['shared-link', 'shared', 'register', 'login', 'dashboard', 'home', 'files', 'drive']) {
      expect(desktopStartRedirect({ name }, false)).toBeUndefined();
      expect(desktopStartRedirect({ name }, true)).toBeUndefined();
    }
    expect(desktopStartRedirect({ name: undefined }, false)).toBeUndefined();
    expect(desktopStartRedirect({ name: undefined }, true)).toBeUndefined();
  });
});
