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
    expect(rule(table, '.grid')).toMatch(/overflow(-x)?:\s*auto/);
    expect(rule(table, '.r')).toMatch(/min-width:\s*min-content/);
  });

  it('D6: the table scrolls both ways in its own box, the header row and the first column stay pinned', () => {
    expect(rule(table, '.grid')).toMatch(/overflow:\s*auto/);
    expect(rule(table, '.grid')).toMatch(/max-height:/);
    expect(rule(table, '.grid')).toMatch(/overscroll-behavior:\s*contain/);
    expect(rule(table, '.c.name')).toMatch(/position:\s*sticky/);
    expect(rule(table, '.c.name')).toMatch(/left:\s*0/);
    expect(rule(table, '.r.hd')).toMatch(/position:\s*sticky/);
    expect(rule(table, '.r.hd')).toMatch(/top:\s*0/);
    // the pinned corner is above both the pinned column and the pinned row
    expect(rule(table, '.hd .c.name')).toMatch(/z-index:/);
  });

  it('keeps scrolling text behind an opaque layer in the table and cell popup', () => {
    for (const css of [rule(table, '.c.name'), rule(table, '.r.hd'), rule(read('StorageControl.vue'), '.fp')]) {
      expect(css).toContain('var(--ui-surface-solid)');
    }
  });

  it('D6: no column is narrower than its content can be cut by the box', () => {
    // each row is as wide as its columns need, so the last column is reachable by scrolling
    expect(rule(table, '.r')).toMatch(/min-width:\s*min-content/);
    expect(rule(table, '.r')).toMatch(/grid-template-columns:[^;]*repeat\(var\(--cols\)/);
  });

  it('Q Hub stays in the device chooser and its column is not hidden separately', () => {
    expect(table).not.toMatch(/\.hd \.c\.hub/);
  });

  it('page-level blocks are allowed to shrink', () => {
    expect(rule(read('StorageControl.vue'), '.sc')).toMatch(/min-width:\s*0/);
    expect(rule(read('ThisComputerPanel.vue'), '.pc')).toMatch(/min-width:\s*0/);
  });
});
