import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * Full-screen media/document viewers and the mobile sidebar drawer intentionally
 * manage their own full-viewport overlay surfaces instead of using `UiModal.vue`.
 * Every popup modal dialog in `src/` MUST use `src/components/ui/UiModal.vue` so
 * it inherits theme tokens, winter decorations, ambient backdrop snowfall,
 * canonical translucent scrollbars, mobile bottom-sheet physics, and Back handling.
 */
const FULLSCREEN_OVERLAY_ALLOWLIST = new Set([
  'src/components/ui/UiModal.vue',
  'src/components/photos/PhotoViewer.vue',
  'src/components/dashboard/DashboardMediaViewer.vue',
  'src/components/CanvasFullscreenTextEditor.vue',
  'src/components/SharedSidebarShell.vue',
  'src/views/SharedView.vue',
]);

const ARIA_MODAL_TRUE_RE = /(?<!:)\baria-modal\s*=\s*["']true["']/;

function collectVueFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectVueFiles(full));
      continue;
    }
    if (!entry.name.endsWith('.vue')) continue;
    results.push(full);
  }
  return results;
}

describe('modal primitives single source of truth lint', () => {
  it('forbids raw aria-modal="true" outside UiModal.vue and fullscreen viewer/sidebar allowlist', () => {
    const violations: string[] = [];

    for (const fullPath of collectVueFiles(SRC_ROOT)) {
      const relFromSrc = path.relative(SRC_ROOT, fullPath).replace(/\\/g, '/');
      const relFromRepo = `src/${relFromSrc}`;

      if (FULLSCREEN_OVERLAY_ALLOWLIST.has(relFromRepo)) continue;

      const content = fs.readFileSync(fullPath, 'utf8');
      const lines = content.split(/\r?\n/);
      lines.forEach((line, index) => {
        if (ARIA_MODAL_TRUE_RE.test(line)) {
          violations.push(`${relFromRepo}:${index + 1} -> ${line.trim()}`);
        }
      });
    }

    expect(violations).toEqual([]);
  });
});
