/// <reference types="node" />
// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const bootstrapPath = resolve(process.cwd(), 'public/theme-bootstrap.js');
const indexPath = resolve(process.cwd(), 'index.html');

function executeBootstrap(browser: Record<string, unknown>, multiThemes = false, pulsar = false, planet = false) {
  const source = readFileSync(bootstrapPath, 'utf8');
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-palette');
  document.documentElement.removeAttribute('data-accent');
  if (multiThemes) document.documentElement.setAttribute('data-multi-themes', '1');
  else document.documentElement.removeAttribute('data-multi-themes');
  document.documentElement.setAttribute('data-pulsar', pulsar ? '1' : '0');
  document.documentElement.setAttribute('data-planet', planet ? '1' : '0');
  document.documentElement.style.colorScheme = '';
  document.head.innerHTML = '<meta name="theme-color" content="#071307">';
  Function('window', 'document', source)(browser, document);
}

describe('synchronous first-paint theme bootstrap', () => {
  it.each([
    ['light', true, 'light', '#e4eae5'],
    ['dark', false, 'dark', '#071307'],
    ['system', true, 'dark', '#071307'],
    ['invalid', false, 'light', '#e4eae5'],
  ])('applies %s with system-dark=%s before the app starts', (stored, matches, effective, themeColor) => {
    executeBootstrap({
      localStorage: {
        getItem: (key: string) => (key === 'qcanva:theme:v1' ? stored : null),
      },
      matchMedia: vi.fn(() => ({ matches })),
    });

    expect(document.documentElement.dataset.theme).toBe(effective);
    expect(document.documentElement.dataset.palette).toBe('emerald');
    expect(document.documentElement.dataset.accent).toBe('sapphire');
    expect(document.documentElement.style.colorScheme).toBe(effective);
    expect(document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content).toBe(themeColor);
  });

  it.each([
    ['twilight', 'sapphire', 'dark', '#0c1021'],
    ['twilight', 'sapphire', 'light', '#e4e6ee'],
    ['graphite', 'coral', 'dark', '#111216'],
    ['graphite', 'teal', 'light', '#e4e5e9'],
    ['hearth', 'amber', 'dark', '#141210'],
    ['hearth', 'amber', 'light', '#e8e4dd'],
    ['pulsar', 'sapphire', 'dark', '#10101b'],
    ['pulsar', 'sapphire', 'light', '#f6f7f9'],
  ])('applies palette=%s accent=%s theme=%s synchronously', (palette, accent, theme, themeColor) => {
    const store: Record<string, string> = {
      'qcanva:theme:v1': theme,
      'qcanva:palette:v1': palette,
      'qcanva:accent:v1': accent,
    };
    executeBootstrap({
      localStorage: { getItem: (key: string) => store[key] ?? null },
      matchMedia: vi.fn(() => ({ matches: false })),
    }, true, true);

    expect(document.documentElement.dataset.theme).toBe(theme);
    expect(document.documentElement.dataset.palette).toBe(palette);
    expect(document.documentElement.dataset.accent).toBe(accent);
    expect(document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content).toBe(themeColor);
  });

  it('ignores saved Pulsar when only the existing palette set is enabled', () => {
    executeBootstrap({
      localStorage: { getItem: (key: string) => key === 'qcanva:palette:v1' ? 'pulsar' : 'dark' },
      matchMedia: vi.fn(() => ({ matches: true })),
    }, true, false);
    expect(document.documentElement.dataset.palette).toBe('emerald');
    expect(document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content).toBe('#071307');
  });

  it('ignores stored non-default palette and accent when experimental multi-themes flag is off', () => {
    const store: Record<string, string> = {
      'qcanva:theme:v1': 'dark',
      'qcanva:palette:v1': 'twilight',
      'qcanva:accent:v1': 'coral',
    };
    executeBootstrap({
      localStorage: { getItem: (key: string) => store[key] ?? null },
      matchMedia: vi.fn(() => ({ matches: false })),
    }, false);

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.dataset.palette).toBe('emerald');
    expect(document.documentElement.dataset.accent).toBe('sapphire');
    expect(document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content).toBe('#071307');
  });

  it('falls back to default palette and accent for invalid or prototype-key stored values', () => {
    for (const [badPalette, badAccent] of [
      ['neon', 'ultraviolet'],
      ['toString', 'constructor'],
      ['__proto__', 'valueOf'],
    ] as const) {
      const store: Record<string, string> = {
        'qcanva:theme:v1': 'dark',
        'qcanva:palette:v1': badPalette,
        'qcanva:accent:v1': badAccent,
      };
      executeBootstrap({
        localStorage: { getItem: (key: string) => store[key] ?? null },
        matchMedia: vi.fn(() => ({ matches: false })),
      }, true);

      expect(document.documentElement.dataset.palette).toBe('emerald');
      expect(document.documentElement.dataset.accent).toBe('sapphire');
      expect(document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content).toBe('#071307');
    }
  });

  it('survives throwing browser APIs with a deterministic light fallback', () => {
    const browser = Object.defineProperty({
      matchMedia: () => { throw new Error('media denied'); },
    }, 'localStorage', {
      get: () => { throw new Error('storage denied'); },
    });

    expect(() => executeBootstrap(browser)).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.style.colorScheme).toBe('light');
  });

  it('loads the classic bootstrap in head before render-blocking styles', () => {
    const parsed = new DOMParser().parseFromString(readFileSync(indexPath, 'utf8'), 'text/html');
    const bootstrap = parsed.querySelector('head script[src="/theme-bootstrap.js"]');
    const firstStylesheet = parsed.querySelector('head link[rel="stylesheet"]');

    expect(bootstrap).not.toBeNull();
    expect(bootstrap!.getAttribute('data-multi-themes')).toBe('__QSPACE_MULTI_THEMES_ENABLED__');
    expect(bootstrap!.getAttribute('data-pulsar')).toBe('__QSPACE_PULSAR_ENABLED__');
    expect(firstStylesheet).not.toBeNull();
    expect(bootstrap!.compareDocumentPosition(firstStylesheet!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

it.each(['emerald', 'twilight', 'graphite', 'hearth', 'pulsar', 'invalid'])(
  'preloads only the selected startup animation and icon before Vue for %s', (stored) => {
    const supports = vi.spyOn(DOMTokenList.prototype, 'supports').mockImplementation((rel) => rel === 'preload');
    try {
      executeBootstrap({
        localStorage: { getItem: (key: string) => key === 'qcanva:palette:v1' ? stored : null },
      }, true, true, true);
    } finally {
      supports.mockRestore();
    }
    const base = '/planet/' + (stored === 'invalid' ? 'emerald' : stored) + '/';
    const preload = document.querySelector('link[rel=preload]');
    expect(preload?.getAttribute('href')).toBe(base + 'q-orbit-motion.webp');
    expect(preload?.getAttribute('media')).toBe('(prefers-reduced-motion: no-preference)');
    expect(document.querySelector('link[rel=icon]')?.getAttribute('href')).toBe(base + 'q-planet.png');
    const rootStyle = document.documentElement.style;
    expect(rootStyle.getPropertyValue('--planet-motion')).toContain(base + 'q-orbit-motion.webp');
    expect(rootStyle.getPropertyValue('--planet-still')).toContain(base + 'q-orbit.webp');
    expect(rootStyle.getPropertyValue('--planet-cover')).toContain(base + 'q-orbit-start.webp');
    preload?.dispatchEvent(new Event('load'));
    expect(rootStyle.getPropertyValue('--planet-cover')).toBe('');
  },
);

it('retains the selected cloud until its own preload finishes during startup', async () => {
  vi.stubEnv('VITE_QSPACE_PLANET_ENABLED', '1');
  const supports = vi.spyOn(DOMTokenList.prototype, 'supports').mockImplementation((rel) => rel === 'preload');
  const startup = document.createElement('div');
  startup.id = 'q-startup';
  document.body.append(startup);
  try {
    executeBootstrap({}, true, true, true);
    const old = document.querySelector('link[rel=preload]')!;
    const { applyPlanetPalette } = await import('../brand/planet');
    applyPlanetPalette('hearth');
    const current = document.querySelector('link[rel=preload]')!;
    expect(current.getAttribute('href')).toBe('/planet/hearth/q-orbit-motion.webp');
    expect(current.getAttribute('media')).toBe('(prefers-reduced-motion: no-preference)');
    old.dispatchEvent(new Event('load'));
    const style = document.documentElement.style;
    expect(style.getPropertyValue('--planet-cover')).toContain('/planet/hearth/q-orbit-start.webp');
    current.dispatchEvent(new Event('load'));
    expect(style.getPropertyValue('--planet-cover')).toBe('');
  } finally {
    startup.remove();
    supports.mockRestore();
    vi.unstubAllEnvs();
  }
});
