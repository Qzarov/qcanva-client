import { describe, expect, it } from 'vitest';
import { nativeStartRedirect } from './nativeStart';

describe('nativeStartRedirect', () => {
  it('sends a signed-in user from the landing to the dashboard', () => {
    expect(nativeStartRedirect({ name: 'landing' }, true)).toEqual({ name: 'dashboard' });
  });

  it('keeps the landing for a signed-out user', () => {
    expect(nativeStartRedirect({ name: 'landing' }, false)).toBeUndefined();
  });

  it('leaves every other route alone', () => {
    expect(nativeStartRedirect({ name: 'drive' }, true)).toBeUndefined();
    expect(nativeStartRedirect({ name: 'login' }, true)).toBeUndefined();
  });
});
