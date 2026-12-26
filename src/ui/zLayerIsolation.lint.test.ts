import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { POPUP_LAYER_SELECTOR } from './topLayerGuard';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function collectStyleAndVueFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectStyleAndVueFiles(full));
      continue;
    }
    if (!entry.name.endsWith('.css') && !entry.name.endsWith('.vue')) continue;
    results.push(full);
  }
  return results;
}

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

describe('z-layer scale & decorative stacking-context isolation lint', () => {
  it('imports ./styles/z-layers.css in src/main.ts', () => {
    const mainContent = fs.readFileSync(path.join(SRC_ROOT, 'main.ts'), 'utf8');
    expect(mainContent).toMatch(/['"]\.\/styles\/z-layers\.css['"]/);
  });

  it('maintains a strictly monotonic --z-* layer ladder in src/styles/z-layers.css', () => {
    const zLayersCss = stripCssComments(
      fs.readFileSync(path.join(SRC_ROOT, 'styles/z-layers.css'), 'utf8'),
    );

    const tokens = new Map<string, number>();
    const tokenRe = /(--z-[a-z-]+)\s*:\s*(-?\d+)\s*;/g;
    let match: RegExpExecArray | null;
    while ((match = tokenRe.exec(zLayersCss)) !== null) {
      tokens.set(match[1]!, Number.parseInt(match[2]!, 10));
    }

    const orderedChain = [
      '--z-surface-frost',
      '--z-surface-decor',
      '--z-sticky-sidebar',
      '--z-sticky-sash',
      '--z-sticky-chrome',
      '--z-sticky-fab',
      '--z-raised-card',
      '--z-ambient-fx',
      '--z-mobile-drawer',
      '--z-floating-dock',
      '--z-popover',
      '--z-viewer',
      '--z-modal',
      '--z-modal-nested',
      '--z-context-menu',
      '--z-modal-popover',
      '--z-confirm-modal',
      '--z-tooltip',
      '--z-toast',
    ];

    for (const name of orderedChain) {
      expect(tokens.has(name), `Missing canonical token ${name} in z-layers.css`).toBe(true);
    }

    for (let i = 1; i < orderedChain.length; i++) {
      const prevName = orderedChain[i - 1]!;
      const currName = orderedChain[i]!;
      const prevVal = tokens.get(prevName)!;
      const currVal = tokens.get(currName)!;
      expect(
        currVal,
        `Expected ${currName} (${currVal}) > ${prevName} (${prevVal})`,
      ).toBeGreaterThan(prevVal);
    }
  });

  it('seals [data-winter-snowdrift] and [data-winter-frost] inside isolation: isolate so snow/frost z-index never leaks', () => {
    const winterCss = stripCssComments(
      fs.readFileSync(path.join(SRC_ROOT, 'styles/winter.css'), 'utf8'),
    );
    const zLayersCss = stripCssComments(
      fs.readFileSync(path.join(SRC_ROOT, 'styles/z-layers.css'), 'utf8'),
    );

    for (const attr of ['[data-winter-frost]', '[data-winter-snowdrift]']) {
      const escaped = attr.replace(/[[\]-]/g, '\\$&');
      const blockRe = new RegExp(`${escaped}[^{]*\\{([^}]*)\\}`);
      const winterBlock = winterCss.match(blockRe)?.[1] ?? '';
      const zLayerBlock = zLayersCss.match(blockRe)?.[1] ?? '';
      expect(
        /isolation\s*:\s*isolate/.test(winterBlock) && /isolation\s*:\s*isolate/.test(zLayerBlock),
        `${attr} must enforce isolation: isolate in both winter.css and z-layers.css`,
      ).toBe(true);
    }
  });

  it('keeps ambient viewport FX (.winter-world-canvas, .winter-frost-burst) strictly below drawers, docks, popovers, and modals', () => {
    const winterCss = stripCssComments(
      fs.readFileSync(path.join(SRC_ROOT, 'styles/winter.css'), 'utf8'),
    );
    const frostShakeTs = fs.readFileSync(
      path.join(SRC_ROOT, 'composables/useFrostShake.ts'),
      'utf8',
    );

    const worldBlock = winterCss.match(/\.winter-world-canvas\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(worldBlock).toContain('--z-ambient-fx');
    expect(worldBlock).not.toMatch(/z-index\s*:\s*(?:[3-9]\d{2,}|\d{4,})\b/);

    expect(frostShakeTs).toContain('--z-ambient-fx');
    expect(frostShakeTs).not.toMatch(/z-index\s*:\s*(?:[3-9]\d{2,}|\d{4,})\b/);
  });

  it('forbids trapping popup trigger wrappers inside low resting z-index (< 100) and requires :has() elevation in z-layers.css', () => {
    const zLayersCss = stripCssComments(
      fs.readFileSync(path.join(SRC_ROOT, 'styles/z-layers.css'), 'utf8'),
    );

    // Must elevate sidebar, headers, and trigger wrappers when an inline popup is open:
    expect(zLayersCss).toContain('.dashboard-sidebar');
    expect(zLayersCss).toContain('.account-menu');
    expect(zLayersCss).toContain(':has(');
    expect(zLayersCss).toContain('.account-menu-popover');

    // No stylesheet may trap popup wrappers or :has(...) host elevations at z-index 1..99:
    const triggerWrapperRe =
      /(?:^|[}\s,])(?:\.[a-z0-9_-]+\s+)*\.(?:account-menu|theme-menu|ui-menu|text-doc-export|drive-create-dropdown-container|drive-item-menu-container|board-label-manager|sync-menu-wrap)\s*\{([^}]*)\}/g;
    const lowHasElevationRe = /(?:^|[}\s,])([^{};]*:has\([^{};]*\)[^{};]*)\{([^}]*)\}/g;
    const violations: string[] = [];

    for (const fullPath of collectStyleAndVueFiles(SRC_ROOT)) {
      const rel = `src/${path.relative(SRC_ROOT, fullPath).replace(/\\/g, '/')}`;
      const raw = stripCssComments(fs.readFileSync(fullPath, 'utf8'));
      triggerWrapperRe.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = triggerWrapperRe.exec(raw)) !== null) {
        const body = match[1] ?? '';
        const zMatch = body.match(/z-index\s*:\s*(\d+)\b/);
        if (zMatch) {
          const zVal = Number.parseInt(zMatch[1]!, 10);
          if (zVal > 0 && zVal < 100) {
            violations.push(`${rel} traps popup wrapper at z-index: ${zVal} -> ${match[0].trim()}`);
          }
        }
      }

      lowHasElevationRe.lastIndex = 0;
      while ((match = lowHasElevationRe.exec(raw)) !== null) {
        const selector = (match[1] ?? '').trim();
        const body = match[2] ?? '';
        const zMatch = body.match(/z-index\s*:\s*(\d+)\b/);
        if (zMatch) {
          const zVal = Number.parseInt(zMatch[1]!, 10);
          if (zVal > 0 && zVal < 100) {
            violations.push(`${rel} traps :has() elevation at z-index: ${zVal} -> ${selector}`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('ensures every class-based floating popup in POPUP_LAYER_SELECTOR has an explicit popover/context-menu/modal z-index and no file overrides it below 350', () => {
    const files = collectStyleAndVueFiles(SRC_ROOT).map((fullPath) => ({
      rel: `src/${path.relative(SRC_ROOT, fullPath).replace(/\\/g, '/')}`,
      css: stripCssComments(fs.readFileSync(fullPath, 'utf8')),
    }));

    // In-flow static panels (not positioned overlays) explicitly excluded from z-index requirement:
    const IN_FLOW_PANELS = new Set(['pp-menu']);

    const classSelectors = Array.from(
      new Set(
        POPUP_LAYER_SELECTOR.split(',')
          .map((s) => s.trim())
          .filter((s) => s.startsWith('.'))
          .map((s) => s.replace(/^\./, '').replace(/[:[\s].*$/, '')),
      ),
    ).filter((cls) => cls && !IN_FLOW_PANELS.has(cls));

    const violations: string[] = [];

    for (const cls of classSelectors) {
      const escaped = cls.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
      const ruleRe = new RegExp(`\\.${escaped}\\b[^{]*\\{([^}]*)\\}`, 'g');
      let hasValidZ = false;

      for (const { rel, css } of files) {
        ruleRe.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = ruleRe.exec(css)) !== null) {
          const body = m[1] ?? '';
          const zDecl = body.match(/z-index\s*:\s*([^;}\n]+)/);
          if (!zDecl) continue;
          const rawVal = zDecl[1]!.trim();
          if (/^(?:var\(--z-|calc\(var\(--z-)/.test(rawVal)) {
            hasValidZ = true;
            continue;
          }
          const numMatch = rawVal.match(/^(\d+)\b/);
          if (numMatch) {
            const num = Number.parseInt(numMatch[1]!, 10);
            if (num >= 350) {
              hasValidZ = true;
            } else {
              violations.push(`${rel}: .${cls} assigns low raw z-index: ${num} (< 350)`);
            }
          }
        }
      }

      if (!hasValidZ) {
        violations.push(`.${cls}: missing explicit z-index >= 350 or var(--z-*)`);
      }
    }

    expect(violations).toEqual([]);
  });
});
