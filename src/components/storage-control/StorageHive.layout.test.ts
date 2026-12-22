import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { hiveLayout } from '../../storage-control/hiveLayout';

const dir = path.dirname(fileURLToPath(import.meta.url));
const hive = fs.readFileSync(path.join(dir, 'StorageHive.vue'), 'utf8');
const rule = (src: string, selector: string): string => {
  const m = new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(src);
  return m?.[1] ?? '';
};

/** jsdom has no layout: the guarantees that keep the hive from widening Settings are checked on the CSS and the layout maths. */
describe('the hive does not widen its parent', () => {
  it('the wrapper has zero intrinsic width and full available width', () => {
    const css = rule(hive, '.hv');
    expect(css).toMatch(/width:\s*0\b/);
    expect(css).toMatch(/min-width:\s*100%/);
  });

  it('the board scrolls inside its own box and the wrapper does not carry the board width', () => {
    expect(rule(hive, '.board')).toMatch(/overflow-x:\s*auto/);
    expect(rule(hive, '.canvas')).toMatch(/min-width:\s*100%/);
  });

  it('D6: the tray is limited to two rows and the full list scrolls', () => {
    expect(hive).toMatch(/data-tray-more/);
    expect(rule(hive, '.tray')).toMatch(/max-height:/);
    expect(rule(hive, '.tray')).toMatch(/overflow:\s*hidden/);
    expect(rule(hive, '.layer')).toMatch(/overflow:\s*auto/);
  });

  it('cells shrink to the 200 px minimum before the board needs to scroll', () => {
    for (const container of [1100, 800, 700, 640]) {
      const l = hiveLayout(7, container);
      if (l.cell.w > 200) expect(l.width, String(container)).toBe(container);
    }
    // Only below that does the board get wider than its container (and scroll).
    expect(hiveLayout(7, 700).cell.w).toBeGreaterThan(200);
    expect(hiveLayout(7, 700).width).toBe(700);
    expect(hiveLayout(7, 400).cell.w).toBe(200);
    expect(hiveLayout(7, 400).width).toBeGreaterThan(400);
  });
});
