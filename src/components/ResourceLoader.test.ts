// @vitest-environment jsdom

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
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

describe('planet identity', () => {
  it('keeps moving while a wishlist or another resource is still loading', () => {
    const webp = fs.readFileSync(path.resolve(path.dirname(COMPONENT_PATH), '../../public/q-photon.webp'))
    // WebP ANIM stores a little-endian loop count after its four-byte background.
    const anim = webp.indexOf('ANIM')
    expect(anim).toBeGreaterThan(0)
    expect(webp.readUInt16LE(anim + 12)).toBe(0)
  })

  it('covers a slow Photon download when a direct link takes over from startup', async () => {
    vi.stubEnv('VITE_QSPACE_PLANET_ENABLED', '1')
    const startup = document.createElement('div')
    startup.id = 'q-startup'
    document.body.appendChild(startup)
    const loader = mount(ResourceLoader)
    try {
      const picture = loader.get('picture.startup-planet')
      expect(startup.classList.contains('is-ready')).toBe(true)
      expect(picture.classes()).toContain('photon-pending')
      await picture.get('img').trigger('load')
      expect(picture.classes()).not.toContain('photon-pending')
    } finally {
      loader.unmount()
      startup.remove()
      vi.unstubAllEnvs()
    }
  })

  it('switches the loader, compact mark and approval animation together', async () => {
    vi.stubEnv('VITE_QSPACE_PLANET_ENABLED', '1')
    try {
      const mark = (await import('./QSpaceMark.vue')).default
      const success = (await import('./McpConsentSuccess.vue')).default
      const loader = mount(ResourceLoader)
      const badge = mount(mark, { attrs: { class: 'sb-brand-logo' } })
      const approval = mount(success, { props: { title: 'OK', subtitle: 'Ready' } })
      const motion = loader.get('picture.startup-planet')
      expect(motion.get('source').attributes('media')).toBe('(prefers-reduced-motion: no-preference)')
      expect(motion.get('source').attributes('srcset')).toBe('/q-photon.webp')
      expect(motion.get('img').attributes('src')).toBe('/q-orbit.webp')
      expect(loader.find('.startup-vortex').exists()).toBe(false)
      expect(loader.get('[role="status"]').attributes('aria-label')).toBeTruthy()
      expect(badge.get('img.sb-brand-logo').attributes('src')).toBe('/q-planet.png')
      expect(approval.get('.startup-planet source').attributes('srcset')).toBe('/q-orbit-motion.webp?v=2')
      expect(approval.find('.facet').exists()).toBe(false)
      for (const w of [loader, badge, approval]) w.unmount()
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
