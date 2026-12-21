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

describe('hiveLayout', () => {
  for (const count of [2, 3, 4, 5, 6, 7]) {
    it(`${count} places: no overlaps, everything inside the board`, () => {
      const width = 900;
      const { points, height, cell } = hiveLayout(count, width);
      expect(points).toHaveLength(count);
      for (let i = 0; i < count; i += 1) {
        for (let j = i + 1; j < count; j += 1) {
          expect(hexOverlap(points[i]!, points[j]!, cell.h), `${i} vs ${j}`).toBe(false);
        }
        const p = points[i]!;
        expect(p.x - cell.w / 2).toBeGreaterThanOrEqual(0);
        expect(p.x + cell.w / 2).toBeLessThanOrEqual(width);
        expect(p.y - cell.h / 2).toBeGreaterThanOrEqual(0);
        expect(p.y + cell.h / 2).toBeLessThanOrEqual(height);
      }
    });
  }

  it('the height comes from the occupied rows', () => {
    const two = hiveLayout(2, 900);
    const four = hiveLayout(4, 900);
    const seven = hiveLayout(7, 900);
    expect(two.height).toBeLessThan(four.height + 1);
    expect(four.height).toBeLessThan(seven.height);
    // 2 places: two half-steps; 7 places: a column of three cells.
    expect(two.height).toBeLessThan(two.cell.h * 2);
    expect(seven.height).toBeGreaterThan(seven.cell.h * 2.5);
    expect(seven.height).toBeLessThan(seven.cell.h * 3.4);
  });

  it('Q Hub is the first point and sits in the middle of 7', () => {
    const { points } = hiveLayout(7, 900);
    const xs = points.map((p) => p.x);
    expect(points[0]!.x).toBeCloseTo((Math.min(...xs) + Math.max(...xs)) / 2, 0);
  });

  it('cells shrink on a narrow board and stay inside it', () => {
    const wide = hiveLayout(7, 1200);
    const narrow = hiveLayout(7, 700);
    expect(narrow.cell.w).toBeLessThan(wide.cell.w);
    for (const p of narrow.points) {
      expect(p.x - narrow.cell.w / 2).toBeGreaterThanOrEqual(0);
      expect(p.x + narrow.cell.w / 2).toBeLessThanOrEqual(700);
    }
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
