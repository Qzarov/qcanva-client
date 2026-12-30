/// <reference types="node" />
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { readGlobalCss } from '../../tests/helpers/read-global-css';
import { GRAPHITE_ACCENTS, THEME_PALETTES, type GraphiteAccent, type ThemePalette } from './palettes';

const css = readGlobalCss();

function token(selector: string, name: string): string {
  const pattern = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const block = css.match(new RegExp(`${pattern}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
  const value = block.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1];
  if (!value) throw new Error(`Missing solid color --${name} in ${selector}`);
  return value;
}

function luminance(hex: string): number {
  const channels = hex.slice(1).match(/../g)!.map((value) => parseInt(value, 16) / 255);
  const [r, g, b] = channels.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(foreground: string, background: string): number {
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function rawToken(selector: string, name: string): string {
  const pattern = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const block = css.match(new RegExp(`${pattern}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
  const value = block.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1]?.trim();
  if (!value) throw new Error(`Missing color --${name} in ${selector}`);
  return value;
}

function parseRgba(str: string): [number, number, number, number] {
  const m = str.match(/rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?\s*\)/);
  if (m) {
    return [parseFloat(m[1]!), parseFloat(m[2]!), parseFloat(m[3]!), m[4] !== undefined ? parseFloat(m[4]) : 1];
  }
  const hex = str.replace('#', '');
  return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16), 1];
}

function composite(fgStr: string, bgStr: string): string {
  const [fr, fg, fb, fa] = parseRgba(fgStr);
  const [br, bg, bb] = parseRgba(bgStr);
  const r = Math.round(fr * fa + br * (1 - fa)).toString(16).padStart(2, '0');
  const g = Math.round(fg * fa + bg * (1 - fa)).toString(16).padStart(2, '0');
  const b = Math.round(fb * fa + bb * (1 - fa)).toString(16).padStart(2, '0');
  return `#${r}${g}${b}`;
}

function alphaContrast(foreground: string, background: string): number {
  return contrast(composite(foreground, background), background);
}

describe('light semantic text contrast', () => {
  it.each([
    ['ui-accent-strong', 'ui-surface'],
    ['ui-accent-strong', 'ui-page'],
    ['ui-text-secondary', 'ui-surface'],
    ['ui-text-secondary', 'ui-page'],
    ['ui-success-foreground', 'ui-success-soft'],
    ['ui-warning-foreground', 'ui-warning-soft'],
    ['ui-info-foreground', 'ui-info-soft'],
    ['ui-danger-foreground', 'ui-danger-soft'],
    ['ui-focus-on', 'ui-focus'],
  ])('%s on %s is at least WCAG AA', (foreground, background) => {
    expect(contrast(
      token(":root[data-theme='light']", foreground),
      token(":root[data-theme='light']", background),
    )).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps fixed preview microcopy readable on the darkest preview tile', () => {
    expect(contrast(token(':root', 'content-preview-muted'), '#234636')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('document content follows the application theme without losing contrast', () => {
  const selectors = [":root, :root[data-theme='dark']", ":root[data-theme='light']"];

  it.each(selectors)('%s keeps document text and links at WCAG AA', (selector) => {
    const paper = token(selector, 'content-document-surface');
    for (const foreground of ['content-document-text', 'content-document-text-muted', 'content-document-link']) {
      expect(contrast(token(selector, foreground), paper)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(selectors)('%s keeps syntax colours at WCAG AA', (selector) => {
    const paper = token(selector, 'content-document-surface');
    for (const name of [
      'content-code-comment',
      'content-code-keyword',
      'content-code-string',
      'content-code-number',
      'content-code-function',
      'content-code-punctuation',
    ]) {
      expect(contrast(token(selector, name), paper)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(selectors)('%s keeps slash-query text readable', (selector) => {
    const paper = token(selector, 'content-document-surface');
    const queryBg = rawToken(selector, 'content-document-slash-query-bg');
    const queryText = token(selector, 'content-document-slash-query-text');
    expect(contrast(queryText, composite(queryBg, paper))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('light content surfaces', () => {
  it('uses a light paper and a light default canvas node', () => {
    expect(token(":root[data-theme='light']", 'content-document-surface')).toBe('#ffffff');
    expect(token(":root[data-theme='light']", 'content-canvas-node-surface')).toBe('#ffffff');
  });

  it('keeps toast status text readable on an elevated light surface', () => {
    const surface = token(":root[data-theme='light']", 'ui-surface-elevated');
    for (const foreground of ['ui-success-foreground', 'ui-danger-foreground', 'ui-info-foreground']) {
      expect(contrast(token(":root[data-theme='light']", foreground), surface)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps interactive-card text readable on both themes', () => {
    for (const selector of [":root, :root[data-theme='dark']", ":root[data-theme='light']"]) {
      const surface = token(selector, 'content-interactive-surface');
      expect(contrast(token(selector, 'content-interactive-text'), surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token(selector, 'content-interactive-text-muted'), surface)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('canvas infrastructure and minimap contrast across themes', () => {
  it.each([
    [":root[data-theme='light']", 'ui-canvas', 'content-canvas-edge', 3],
    [":root[data-theme='light']", 'ui-canvas', 'content-canvas-edge-arrow', 3],
    [":root[data-theme='light']", 'ui-canvas', 'content-canvas-group-border', 3],
    [":root[data-theme='light']", 'ui-canvas', 'content-canvas-group-label', 4.5],
    [":root, :root[data-theme='dark']", 'ui-canvas', 'content-canvas-edge', 3],
    [":root, :root[data-theme='dark']", 'ui-canvas', 'content-canvas-edge-arrow', 3],
    [":root, :root[data-theme='dark']", 'ui-canvas', 'content-canvas-group-border', 3],
    [":root, :root[data-theme='dark']", 'ui-canvas', 'content-canvas-group-label', 4.5],
  ])('%s: %s on %s meets WCAG threshold (%s:1)', (selector, bgToken, fgToken, threshold) => {
    const bg = token(selector, bgToken);
    const fg = rawToken(selector, fgToken);
    expect(alphaContrast(fg, bg)).toBeGreaterThanOrEqual(threshold);
  });

  it('minimap elements maintain sufficient contrast on elevated surface', () => {
    const lightBg = token(":root[data-theme='light']", 'ui-surface-elevated');
    const lightNode = rawToken(":root[data-theme='light']", 'ui-minimap-node');
    const lightVp = rawToken(":root[data-theme='light']", 'ui-minimap-viewport-stroke');
    expect(alphaContrast(lightNode, lightBg)).toBeGreaterThanOrEqual(3);
    expect(alphaContrast(lightVp, lightBg)).toBeGreaterThanOrEqual(3);

    const darkElev = rawToken(":root, :root[data-theme='dark']", 'ui-surface-elevated');
    const darkCanvas = token(":root, :root[data-theme='dark']", 'ui-canvas');
    const darkBg = composite(darkElev, darkCanvas);
    const darkNode = rawToken(":root, :root[data-theme='dark']", 'ui-minimap-node');
    const darkVp = rawToken(":root, :root[data-theme='dark']", 'ui-minimap-viewport-stroke');
    expect(alphaContrast(darkNode, darkBg)).toBeGreaterThanOrEqual(3);
    expect(alphaContrast(darkVp, darkBg)).toBeGreaterThanOrEqual(3);
  });

  // Note: dark colored group borders intentionally retain legacy Obsidian colors (rgba(..., 0.45)),
  // which test below 3:1 (1.94:1 - 3.5:1). Calibrating dark group borders is out of scope for this light-theme fix.
  it.each([1, 2, 3, 4, 5, 6])('group-color-%d border meets 3:1 on light canvas', (n) => {
    const lightCanvas = token(":root[data-theme='light']", 'ui-canvas');
    const lightBorder = rawToken(":root[data-theme='light']", `content-canvas-group-${n}-border`);
    expect(alphaContrast(lightBorder, lightCanvas)).toBeGreaterThanOrEqual(3);
  });

  it.each([1, 2, 3, 4, 5, 6])('group-color-%d label meets 4.5:1 on light and dark canvas', (n) => {
    const lightCanvas = token(":root[data-theme='light']", 'ui-canvas');
    const lightLabel = rawToken(":root[data-theme='light']", `content-canvas-group-${n}-label`);
    expect(alphaContrast(lightLabel, lightCanvas)).toBeGreaterThanOrEqual(4.5);

    const darkCanvas = token(":root, :root[data-theme='dark']", 'ui-canvas');
    const darkLabel = rawToken(":root, :root[data-theme='dark']", `content-canvas-group-${n}-label`);
    expect(alphaContrast(darkLabel, darkCanvas)).toBeGreaterThanOrEqual(4.5);
  });
});

function parseBlockTokens(selector: string): Record<string, string> {
  const pattern = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const block = css.match(new RegExp(`${pattern}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
  const map: Record<string, string> = {};
  for (const match of block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/gi)) {
    map[match[1]!] = match[2]!.trim();
  }
  return map;
}

function resolveRawColorToken(
  theme: 'dark' | 'light',
  palette: ThemePalette,
  name: string,
  accent?: GraphiteAccent,
): string {
  const merged: Record<string, string> = {
    ...parseBlockTokens(theme === 'dark' ? ":root, :root[data-theme='dark']" : ":root[data-theme='light']"),
    ...(palette === 'emerald' ? {} : parseBlockTokens(`:root[data-palette='${palette}'][data-theme='${theme}']`)),
    ...(palette === 'graphite' && accent
      ? parseBlockTokens(`:root[data-palette='graphite'][data-theme='${theme}'][data-accent='${accent}']`)
      : {}),
  };

  let value = merged[name];
  for (let depth = 0; depth < 6 && value; depth++) {
    const varMatch = value.match(/^var\(\s*--([a-z0-9-]+)(?:\s*,\s*([^)]+))?\s*\)$/i);
    if (!varMatch) break;
    value = merged[varMatch[1]!] ?? varMatch[2]?.trim();
  }
  if (!value) {
    throw new Error(`Missing color --${name} for ${palette}/${theme}/${accent ?? 'default'}`);
  }
  return value;
}

function resolveColorToken(
  theme: 'dark' | 'light',
  palette: ThemePalette,
  name: string,
  accent?: GraphiteAccent,
): string {
  const value = resolveRawColorToken(theme, palette, name, accent);
  if (!/^#[0-9a-fA-F]{6}$/.test(value)) {
    throw new Error(`Missing solid hex --${name} for ${palette}/${theme}/${accent ?? 'default'} (got ${String(value)})`);
  }
  return value;
}

describe('multi-layer palette and accent WCAG AA contrast', () => {
  it('preserves the dark emerald invariant tokens', () => {
    expect(token(":root, :root[data-theme='dark']", 'ui-page')).toBe('#1f2128');
    expect(token(":root, :root[data-theme='dark']", 'ui-text')).toBe('#f8fff8');
    expect(token(":root, :root[data-theme='dark']", 'ui-brand')).toBe('#00ff00');
  });

  const combinations = THEME_PALETTES.flatMap((palette) =>
    (['dark', 'light'] as const).map((theme) => [palette, theme] as const),
  );

  it.each(combinations)('%s (%s) keeps text, muted text, accents, and documents at WCAG AA', (palette, theme) => {
    const page = resolveColorToken(theme, palette, 'ui-page');
    const surface = resolveColorToken(theme, palette, 'ui-surface-solid');

    for (const fg of ['ui-text', 'ui-text-secondary', 'ui-text-muted', 'ui-accent-strong']) {
      const color = resolveColorToken(theme, palette, fg);
      expect(contrast(color, page)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(color, surface)).toBeGreaterThanOrEqual(4.5);
    }

    const brand = resolveColorToken(theme, palette, 'ui-brand');
    const brandOn = resolveColorToken(theme, palette, 'ui-brand-on');
    expect(contrast(brandOn, brand)).toBeGreaterThanOrEqual(4.5);

    const modalCtaBg = resolveColorToken(theme, palette, 'ui-modal-cta-bg');
    const modalCtaOn = resolveColorToken(theme, palette, 'ui-modal-cta-on');
    expect(contrast(modalCtaOn, modalCtaBg)).toBeGreaterThanOrEqual(4.5);

    const glassAccentText = resolveColorToken(theme, palette, 'ui-glass-accent-text');
    const glassAccentBg = resolveRawColorToken(theme, palette, 'ui-glass-accent-bg');
    expect(contrast(glassAccentText, composite(glassAccentBg, page))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(glassAccentText, composite(glassAccentBg, surface))).toBeGreaterThanOrEqual(4.5);

    const docPaper = resolveColorToken(theme, palette, 'content-document-surface');
    for (const fg of ['content-document-text', 'content-document-text-muted', 'content-document-link']) {
      expect(contrast(resolveColorToken(theme, palette, fg), docPaper)).toBeGreaterThanOrEqual(4.5);
    }

    const interactiveSurface = resolveColorToken(theme, palette, 'content-interactive-surface');
    expect(contrast(resolveColorToken(theme, palette, 'content-interactive-text'), interactiveSurface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(resolveColorToken(theme, palette, 'content-interactive-text-muted'), interactiveSurface)).toBeGreaterThanOrEqual(4.5);
  });

  const graphiteAccents = GRAPHITE_ACCENTS.flatMap((accent) =>
    (['dark', 'light'] as const).map((theme) => [accent, theme] as const),
  );

  it.each(graphiteAccents)('graphite accent %s (%s) meets WCAG AA on page, surface, and CTA', (accent, theme) => {
    const page = resolveColorToken(theme, 'graphite', 'ui-page', accent);
    const surface = resolveColorToken(theme, 'graphite', 'ui-surface-solid', accent);
    const accentStrong = resolveColorToken(theme, 'graphite', 'ui-accent-strong', accent);
    const glassAccentText = resolveColorToken(theme, 'graphite', 'ui-glass-accent-text', accent);
    const brand = resolveColorToken(theme, 'graphite', 'ui-brand', accent);
    const brandOn = resolveColorToken(theme, 'graphite', 'ui-brand-on', accent);

    const glassAccentBg = resolveRawColorToken(theme, 'graphite', 'ui-glass-accent-bg', accent);
    const modalCtaBg = resolveColorToken(theme, 'graphite', 'ui-modal-cta-bg', accent);
    const modalCtaOn = resolveColorToken(theme, 'graphite', 'ui-modal-cta-on', accent);

    expect(contrast(accentStrong, page)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(accentStrong, surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(glassAccentText, composite(glassAccentBg, page))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(glassAccentText, composite(glassAccentBg, surface))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brandOn, brand)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(modalCtaOn, modalCtaBg)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('Pulsar neutral surfaces and snow', () => {
  for (const mode of ['light', 'dark']) {
    const root = `:root[data-palette='pulsar'][data-theme='${mode}']`;
    it(`keeps the ${mode} snow white with cool neutral shadows`, () => {
      expect(token(root, 'winter-snow-top')).toBe('#ffffff');
      for (const level of ['mid', 'bot']) {
        const [r, g, b] = parseRgba(token(root, 'winter-snow-' + level));
        expect(r).toBeLessThanOrEqual(g);
        expect(g).toBeLessThanOrEqual(b);
        expect(b - r).toBeLessThanOrEqual(28);
      }
    });
    it(`keeps real whites and readable text on ${mode} surfaces`, () => {
      const whites = mode === 'dark'
        ? ['ui-text', 'content-document-text', 'content-interactive-text']
        : ['ui-surface', 'ui-modal-surface', 'content-document-surface', 'content-document-surface-readonly', 'content-interactive-input'];
      for (const key of whites) expect(token(root, key)).toBe('#ffffff');
      for (const surface of ['ui-page', 'ui-surface-solid', 'ui-modal-surface']) {
        for (const fg of ['ui-text', 'ui-text-muted', 'ui-text-secondary', 'ui-brand']) {
          expect(contrast(token(root, fg), token(root, surface)), fg + ' on ' + surface).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  }
});
