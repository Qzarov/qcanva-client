// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import DriveSidebar from './DriveSidebar.vue';
import type { DriveTreeNode } from './DriveFolderTree.vue';
import { GRAPHITE_ACCENTS, THEME_PALETTES, type GraphiteAccent, type ThemePalette } from '../theme/palettes';

const globalCss = readFileSync(resolve(process.cwd(), 'src/styles/01-global.css'), 'utf8');
const driveSidebarSfc = readFileSync(resolve(process.cwd(), 'src/components/DriveSidebar.vue'), 'utf8');
const driveFolderTreeSfc = readFileSync(resolve(process.cwd(), 'src/components/DriveFolderTree.vue'), 'utf8');

function extractStyleBlock(sfc: string): string {
  return sfc.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] ?? '';
}

function extractCssVarNames(cssText: string): string[] {
  const names = new Set<string>();
  for (const match of cssText.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)) {
    names.add(match[1]!);
  }
  return [...names];
}

function parseBlockTokens(selector: string): Record<string, string> {
  const pattern = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const block = globalCss.match(new RegExp(`${pattern}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
  const map: Record<string, string> = {};
  for (const match of block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/gi)) {
    map[match[1]!] = match[2]!.trim();
  }
  return map;
}

function resolveToken(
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
    throw new Error(`Missing token --${name} for ${palette}/${theme}/${accent ?? 'default'}`);
  }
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

function luminance(hex: string): number {
  const channels = hex.slice(1).match(/../g)!.map((v) => parseInt(v, 16) / 255);
  const [r, g, b] = channels.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(fg: string, bg: string): number {
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const sampleNodes: DriveTreeNode[] = [
  {
    id: 'folder-1',
    name: 'Projects',
    depth: 0,
    expanded: true,
    loaded: true,
    children: [
      { id: 'folder-2', name: 'Archive', depth: 1, expanded: false, loaded: false, children: null },
    ],
  },
];

describe('DriveSidebar (B-108)', () => {
  it('renders brand, tabs, root/trash/devices navigation, and folder tree without dropping controls', async () => {
    const wrapper = mount(DriveSidebar, {
      props: {
        photosEnabled: true,
        activeTab: 'files',
        currentFolderId: 'folder-2',
        rootActive: false,
        treeFolders: sampleNodes,
      },
      global: {
        stubs: {
          RouterLink: {
            props: ['to'],
            template: '<a :href="typeof to === \'string\' ? to : String(to)"><slot /></a>',
          },
        },
      },
    });

    expect(wrapper.find('.drive-sidebar').exists()).toBe(true);
    expect(wrapper.find('.drive-brand-badge').text()).toBe('Q');
    expect(wrapper.find('.drive-brand-name').text()).toBe('Q Space');
    expect(wrapper.find('[data-tab="files"]').classes()).toContain('active');
    expect(wrapper.find('[data-sidebar-root]').exists()).toBe(true);
    expect(wrapper.find('[data-sidebar-trash]').exists()).toBe(true);
    expect(wrapper.find('[data-sidebar-devices]').exists()).toBe(true);
    expect(wrapper.find('[data-tree-folder="folder-2"]').exists()).toBe(true);

    await wrapper.get('[data-tab="photos"]').trigger('click');
    expect(wrapper.emitted('tab')).toEqual([['photos']]);

    await wrapper.get('[data-tree-folder="folder-2"]').trigger('click');
    expect(wrapper.emitted('navigate')).toEqual([['folder-2']]);

    await wrapper.get('[data-folder-expand="folder-1"]').trigger('click');
    expect(wrapper.emitted('toggle-tree')).toEqual([[sampleNodes[0]]]);

    wrapper.unmount();
  });

  it('uses only defined canonical --ui-* tokens matching DashboardSidebar and never references --ui-surface-sidebar or hardcoded #131714', () => {
    const sidebarStyle = extractStyleBlock(driveSidebarSfc);
    const treeStyle = extractStyleBlock(driveFolderTreeSfc);

    expect(sidebarStyle).not.toContain('--ui-surface-sidebar');
    expect(sidebarStyle).not.toContain('#131714');
    expect(sidebarStyle).toContain('var(--ui-glass-bg, var(--ui-surface-solid))');
    expect(sidebarStyle).toContain('var(--ui-glass-tint, none)');
    expect(sidebarStyle).toContain('var(--ui-glass-border, var(--ui-border))');
    expect(sidebarStyle).toContain('color: var(--ui-text)');

    expect(treeStyle).not.toContain('rgba(255, 255, 255, 0.06)');
    expect(treeStyle).toContain('var(--ui-glass-accent-bg, var(--ui-brand-soft))');

    const definedTokens = new Set(
      [...globalCss.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]!),
    );
    for (const tokenName of [...extractCssVarNames(sidebarStyle), ...extractCssVarNames(treeStyle)]) {
      expect(definedTokens.has(tokenName), `Undefined CSS token ${tokenName} used in DriveSidebar/DriveFolderTree`).toBe(true);
    }
  });

  const paletteThemes = THEME_PALETTES.flatMap((palette) =>
    (['dark', 'light'] as const).map((theme) => [palette, theme] as const),
  );

  it.each(paletteThemes)(
    'maintains light/dark polarity and WCAG AA contrast on DriveSidebar glass surface for %s (%s)',
    (palette, theme) => {
      const pageBg = resolveToken(theme, palette, 'ui-page');
      const sidebarBg = composite(resolveToken(theme, palette, 'ui-glass-bg'), pageBg);

      // Light theme sidebar must actually be light (never stuck dark like #131714)
      if (theme === 'light') {
        expect(luminance(sidebarBg)).toBeGreaterThan(0.75);
      } else {
        expect(luminance(sidebarBg)).toBeLessThan(0.1);
      }

      for (const fgToken of ['ui-text', 'ui-text-secondary', 'ui-text-muted', 'ui-accent-strong']) {
        const fg = resolveToken(theme, palette, fgToken);
        expect(
          contrast(fg, sidebarBg),
          `${palette}/${theme}: --${fgToken} (${fg}) on sidebar (${sidebarBg})`,
        ).toBeGreaterThanOrEqual(4.5);
      }

      const activeBg = composite(resolveToken(theme, palette, 'ui-glass-accent-bg'), sidebarBg);
      const activeText = resolveToken(theme, palette, 'ui-glass-accent-text');
      expect(
        contrast(activeText, activeBg),
        `${palette}/${theme}: active item contrast`,
      ).toBeGreaterThanOrEqual(4.5);

      const brand = resolveToken(theme, palette, 'ui-brand');
      const brandOn = resolveToken(theme, palette, 'ui-brand-on');
      expect(contrast(brandOn, brand)).toBeGreaterThanOrEqual(4.5);
    },
  );

  const graphiteVariants = GRAPHITE_ACCENTS.flatMap((accent) =>
    (['dark', 'light'] as const).map((theme) => [accent, theme] as const),
  );

  it.each(graphiteVariants)(
    'maintains WCAG AA contrast on DriveSidebar for graphite accent %s (%s)',
    (accent, theme) => {
      const pageBg = resolveToken(theme, 'graphite', 'ui-page', accent);
      const sidebarBg = composite(resolveToken(theme, 'graphite', 'ui-glass-bg', accent), pageBg);
      const activeBg = composite(resolveToken(theme, 'graphite', 'ui-glass-accent-bg', accent), sidebarBg);
      const activeText = resolveToken(theme, 'graphite', 'ui-glass-accent-text', accent);
      const accentStrong = resolveToken(theme, 'graphite', 'ui-accent-strong', accent);
      const brand = resolveToken(theme, 'graphite', 'ui-brand', accent);
      const brandOn = resolveToken(theme, 'graphite', 'ui-brand-on', accent);

      expect(contrast(activeText, activeBg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(accentStrong, sidebarBg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(brandOn, brand)).toBeGreaterThanOrEqual(4.5);
    },
  );
});
