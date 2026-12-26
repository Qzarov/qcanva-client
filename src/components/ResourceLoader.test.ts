// @vitest-environment jsdom

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { GRAPHITE_ACCENTS, THEME_PALETTES } from '../theme/palettes';
import ResourceLoader from './ResourceLoader.vue';

const COMPONENT_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'ResourceLoader.vue');

describe('ResourceLoader', () => {
  it('renders the rotating Q Space mark with theme-driven SVG gradients instead of hardcoded jade hexes', () => {
    const wrapper = mount(ResourceLoader);

    expect(wrapper.find('.q-loading-screen.resource-loader').exists()).toBe(true);
    expect(wrapper.get('.resource-loader').attributes('role')).toBe('status');
    expect(wrapper.find('.startup-word').attributes('aria-label')).toBe('QSpace');

    const svg = wrapper.find('svg.startup-vortex');
    expect(svg.exists()).toBe(true);
    expect(svg.find('#resource-brand-body').exists()).toBe(true);
    expect(svg.find('#resource-brand-glint').exists()).toBe(true);
    expect(svg.findAll('.startup-blade')).toHaveLength(3);

    const svgHtml = svg.html();
    expect(svgHtml).not.toMatch(/#0a584a|#129575|#4df691|#087851|#0c443e|#0ab180|#003e35|#92ffbd|#14d781/i);
    expect(svg.findAll('[class^="loader-body-stop-"]')).toHaveLength(5);
    expect(svg.findAll('[class^="loader-glint-stop-"]')).toHaveLength(4);

    wrapper.unmount();
  });

  it('defines adaptive theme, palette, graphite accent, and reduced-motion styles', () => {
    const source = fs.readFileSync(COMPONENT_PATH, 'utf8');

    // Uses core theme tokens and beats public/startup.css specificity (0,3,0) in both dark & light themes.
    expect(source).toContain('var(--ui-brand');
    expect(source).toContain('var(--ui-accent-strong');
    expect(source).toContain('var(--ui-glass-accent-text');
    expect(source).toContain(":root[data-theme='dark'] .q-loading-screen.resource-loader");
    expect(source).toContain(":root[data-theme='light'] .q-loading-screen.resource-loader");

    // Standalone light-theme fallbacks when --ui-* tokens are unset.
    expect(source).toContain('var(--ui-brand, #20cf45)');
    expect(source).toContain('var(--ui-page, #e4eae5)');
    expect(source).toContain('var(--ui-text, #172019)');

    // Covers every non-default palette and every Graphite accent.
    for (const palette of THEME_PALETTES) {
      if (palette === 'emerald') continue;
      expect(source).toContain(`[data-palette='${palette}']`);
    }
    for (const accent of GRAPHITE_ACCENTS) {
      expect(source).toContain(`[data-accent='${accent}']`);
    }

    // Respects prefers-reduced-motion.
    expect(source).toContain('@media (prefers-reduced-motion: reduce)');
  });
});
