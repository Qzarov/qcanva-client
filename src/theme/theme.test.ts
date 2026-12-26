// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  THEME_STORAGE_KEY,
  applyEffectiveTheme,
  applyGraphiteAccent,
  applyThemePalette,
  bootstrapAppearance,
  bootstrapTheme,
  parseThemePreference,
  readGraphiteAccent,
  readThemePalette,
  readThemePreference,
  resolveEffectiveTheme,
} from './theme';
import {
  ACCENT_STORAGE_KEY,
  DEFAULT_ACCENT,
  DEFAULT_PALETTE,
  PALETTE_STORAGE_KEY,
  getPageBackgroundHex,
  getThemeColorMeta,
  parseGraphiteAccent,
  parseThemePalette,
} from './palettes';

describe('theme model', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-palette');
    document.documentElement.removeAttribute('data-accent');
    document.documentElement.style.colorScheme = '';
  });

  it.each(['system', 'light', 'dark'] as const)('accepts %s', (value) => {
    expect(parseThemePreference(value)).toBe(value);
  });

  it('falls back to system for missing and invalid values', () => {
    expect(parseThemePreference(null)).toBe('system');
    expect(parseThemePreference('sepia')).toBe('system');
  });

  it('survives unavailable storage', () => {
    const storage = { getItem: vi.fn(() => { throw new Error('denied'); }) };
    expect(readThemePreference(storage)).toBe('system');
  });

  it('resolves system through prefers-color-scheme', () => {
    expect(resolveEffectiveTheme('system', true)).toBe('dark');
    expect(resolveEffectiveTheme('system', false)).toBe('light');
    expect(resolveEffectiveTheme('light', true)).toBe('light');
  });

  it('applies both root signals', () => {
    applyEffectiveTheme(document.documentElement, 'light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.style.colorScheme).toBe('light');
  });

  it('bootstraps from storage before Vue starts', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    const media = { matches: false } as MediaQueryList;
    expect(bootstrapTheme(document.documentElement, localStorage, media)).toEqual({ preference: 'dark', effectiveTheme: 'dark' });
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('falls back to light when system preference lookup is unavailable', () => {
    expect(bootstrapTheme(document.documentElement, null, undefined as any)).toEqual({
      preference: 'system',
      effectiveTheme: 'light',
    });
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('falls back to light when reading the media match throws', () => {
    const media = Object.defineProperty({}, 'matches', {
      get: () => { throw new Error('media denied'); },
    }) as MediaQueryList;

    expect(() => bootstrapTheme(document.documentElement, null, media)).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('parses and applies palettes and Graphite accents with safe defaults', () => {
    expect(parseThemePalette('twilight')).toBe('twilight');
    expect(parseThemePalette('unknown')).toBe(DEFAULT_PALETTE);
    expect(parseGraphiteAccent('coral')).toBe('coral');
    expect(parseGraphiteAccent('neon')).toBe(DEFAULT_ACCENT);

    applyThemePalette(document.documentElement, 'hearth');
    applyGraphiteAccent(document.documentElement, 'lavender');
    expect(document.documentElement.dataset.palette).toBe('hearth');
    expect(document.documentElement.dataset.accent).toBe('lavender');

    expect(getThemeColorMeta('dark', 'emerald')).toBe('#071307');
    expect(getThemeColorMeta('light', 'emerald')).toBe('#e4eae5');
    expect(getPageBackgroundHex('dark', 'twilight')).toBe('#0e1326');
    expect(getPageBackgroundHex('light', 'hearth')).toBe('#e8e4dd');
  });

  it('bootstraps palette and accent alongside theme polarity', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    localStorage.setItem(PALETTE_STORAGE_KEY, 'graphite');
    localStorage.setItem(ACCENT_STORAGE_KEY, 'teal');

    expect(bootstrapAppearance(document.documentElement, localStorage, { matches: false })).toEqual({
      preference: 'dark',
      effectiveTheme: 'dark',
      palette: 'graphite',
      accent: 'teal',
    });
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.dataset.palette).toBe('graphite');
    expect(document.documentElement.dataset.accent).toBe('teal');

    const throwingStorage = { getItem: vi.fn(() => { throw new Error('denied'); }) };
    expect(readThemePalette(throwingStorage)).toBe(DEFAULT_PALETTE);
    expect(readGraphiteAccent(throwingStorage)).toBe(DEFAULT_ACCENT);
  });
});
