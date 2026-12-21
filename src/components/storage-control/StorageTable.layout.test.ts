import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const dir = path.dirname(fileURLToPath(import.meta.url));
const read = (f: string) => fs.readFileSync(path.join(dir, f), 'utf8');
const rule = (src: string, selector: string): string => {
  const m = new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(src);
  return m?.[1] ?? '';
};

/**
 * jsdom has no layout, so the narrow-screen guarantees are checked on the CSS itself:
 * the new screen must not widen the grid track of its parent (Settings content) at 360, 390 and 610 px.
 */
describe('Q Control layout does not widen its parent', () => {
  const table = read('StorageTable.vue');

  it('the table wrapper has zero intrinsic width and full available width', () => {
    const css = rule(table, '.tbl-wrap');
    expect(css).toMatch(/width:\s*0\b/);
    expect(css).toMatch(/min-width:\s*100%/);
  });

  it('the table scrolls inside its own box', () => {
    expect(rule(table, '.grid')).toMatch(/overflow-x:\s*auto/);
    expect(rule(table, '.r')).toMatch(/min-width:\s*min-content/);
  });

  it('Q Hub stays in the device chooser and its column is not hidden separately', () => {
    expect(table).not.toMatch(/\.hd \.c\.hub/);
  });

  it('page-level blocks are allowed to shrink', () => {
    expect(rule(read('StorageControl.vue'), '.sc')).toMatch(/min-width:\s*0/);
    expect(rule(read('ThisComputerPanel.vue'), '.pc')).toMatch(/min-width:\s*0/);
  });
});
