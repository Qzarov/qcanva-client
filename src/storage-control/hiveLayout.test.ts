import { describe, expect, it } from 'vitest';
import { hiveLayout, hiveMode } from './hiveLayout';

type Pt = { x: number; y: number };

/** Two flat-top hexagons of width w and height h overlap unless some edge normal separates them. */
function hexOverlap(a: Pt, b: Pt, h: number): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const c = Math.cos(Math.PI / 6);
  const s = Math.sin(Math.PI / 6);
  const axes: Array<[number, number]> = [[0, 1], [c, s], [c, -s]];
  return !axes.some(([ax, ay]) => Math.abs(dx * ax + dy * ay) >= h - 0.5);
}

/** Distance between two hexagons along the edge normal that separates them best. */
function edgeSeparation(a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const c = Math.cos(Math.PI / 6);
  const s = Math.sin(Math.PI / 6);
  return Math.max(Math.abs(dy), Math.abs(dx * c + dy * s), Math.abs(dx * c - dy * s));
}

describe('hiveLayout', () => {
  for (const count of [2, 3, 4, 5, 6, 7]) {
    it(`${count} places: no overlaps, and no outline touches the border`, () => {
      const width = 900;
      const { points, height, cell, pad } = hiveLayout(count, width);
      expect(points).toHaveLength(count);
      for (let i = 0; i < count; i += 1) {
        for (let j = i + 1; j < count; j += 1) {
          expect(hexOverlap(points[i]!, points[j]!, cell.h), `${i} vs ${j}`).toBe(false);
        }
        const p = points[i]!;
        expect(p.x - cell.w / 2).toBeGreaterThanOrEqual(pad - 1);
        expect(p.x + cell.w / 2).toBeLessThanOrEqual(width - pad + 1);
        expect(p.y - cell.h / 2).toBeGreaterThanOrEqual(pad - 1);
        expect(p.y + cell.h / 2).toBeLessThanOrEqual(height - pad + 1);
      }
    });

    it(`${count} places: every neighbour of Q Hub shares an edge with a small gap`, () => {
      const { points, cell, gap } = hiveLayout(count, 900);
      for (let i = 1; i < count; i += 1) {
        const sep = edgeSeparation(points[0]!, points[i]!);
        // For the first neighbours: the cell height plus the gap, give or take rounding.
        expect(sep, `hub vs ${i}`).toBeGreaterThanOrEqual(cell.h);
        expect(sep, `hub vs ${i}`).toBeLessThanOrEqual(cell.h + gap + 3);
      }
    });
  }

  it('the grid is centred in the container', () => {
    for (const count of [2, 4, 7]) {
      const { points, cell, width } = hiveLayout(count, 1000);
      const left = Math.min(...points.map((p) => p.x)) - cell.w / 2;
      const right = width - (Math.max(...points.map((p) => p.x)) + cell.w / 2);
      expect(Math.abs(left - right)).toBeLessThanOrEqual(2);
    }
  });

  it('the height comes from the occupied rows', () => {
    const two = hiveLayout(2, 900);
    const four = hiveLayout(4, 900);
    const seven = hiveLayout(7, 900);
    expect(two.height).toBeLessThan(four.height + 1);
    expect(four.height).toBeLessThan(seven.height);
    // 2 places: a cell and a half-step; 7 places: a column of three cells and the padding.
    expect(two.height).toBe(Math.round(two.cell.h + (two.cell.h + two.gap) / 2 + 2 * two.pad));
    expect(seven.height).toBe(Math.round(3 * seven.cell.h + 2 * seven.gap + 2 * seven.pad));
  });

  it('Q Hub is the first point and sits in the middle of 7', () => {
    const { points } = hiveLayout(7, 900);
    const xs = points.map((p) => p.x);
    expect(points[0]!.x).toBeCloseTo((Math.min(...xs) + Math.max(...xs)) / 2, 0);
  });

  it('cells shrink on a narrower board and stay inside it', () => {
    const wide = hiveLayout(7, 1200);
    const narrow = hiveLayout(7, 700);
    expect(narrow.cell.w).toBeLessThan(wide.cell.w);
    for (const p of narrow.points) {
      expect(p.x - narrow.cell.w / 2).toBeGreaterThanOrEqual(narrow.pad - 1);
      expect(p.x + narrow.cell.w / 2).toBeLessThanOrEqual(700 - narrow.pad + 1);
    }
  });

  it('a very narrow container makes the board wider than it, never overlapping', () => {
    const l = hiveLayout(7, 400);
    expect(l.width).toBeGreaterThan(400);
    expect(Math.min(...l.points.map((p) => p.x)) - l.cell.w / 2).toBeGreaterThanOrEqual(l.pad - 1);
  });

  it('is deterministic', () => {
    expect(hiveLayout(5, 800)).toEqual(hiveLayout(5, 800));
  });
});

describe('hiveMode', () => {
  it('one place: a card that offers connecting a device', () => {
    expect(hiveMode(1, 1200)).toBe('single');
    expect(hiveMode(0, 1200)).toBe('single');
  });
  it('2–7 places on a wide screen: the hive', () => {
    expect(hiveMode(2, 1200)).toBe('hive');
    expect(hiveMode(7, 640)).toBe('hive');
  });
  it('more than 7 places, or below 640 px: the table only', () => {
    expect(hiveMode(8, 1600)).toBe('table');
    expect(hiveMode(4, 639)).toBe('table');
  });
});
