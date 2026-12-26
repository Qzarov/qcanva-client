import { describe, expect, it } from 'vitest';
import { moveId, packTiles, placeAt, type Tile } from './wishlistBoard';

const tile = (id: string, card: number): Tile => ({ id, card, slot: card + 20 });
const phone = { columns: 1, columnWidth: 300, columnGap: 0 };
const desktop = { columns: 3, columnWidth: 300, columnGap: 20 };

describe('packTiles', () => {
  it('fills columns left to right, then the first one that gets free', () => {
    expect(packTiles([100, 300, 200, 50, 50], 3)).toEqual([
      { column: 0, top: 0 }, { column: 1, top: 0 }, { column: 2, top: 0 }, { column: 0, top: 100 }, { column: 0, top: 150 },
    ]);
  });

  it('never goes back up to a hole it has passed', () => {
    expect(packTiles([100, 50, 100, 10], 2)).toEqual([
      { column: 0, top: 0 }, { column: 1, top: 0 }, { column: 1, top: 50 }, { column: 0, top: 100 },
    ]);
  });
});

describe('placeAt', () => {
  it('stays while the point is over the own tile', () => {
    expect(placeAt([tile('a', 100), tile('b', 100)], 'a', 150, 90, phone)).toBe(0);
  });

  it('passes a tall neighbour only when the tile would really lie nearer to the point', () => {
    const tiles = [tile('a', 100), tile('tall', 400)];
    expect(placeAt(tiles, 'a', 150, 180, phone)).toBe(0);
    expect(placeAt(tiles, 'a', 150, 400, phone)).toBe(1);
  });

  it('takes the last place for a point below the list', () => {
    expect(placeAt([tile('a', 100), tile('b', 100), tile('c', 100)], 'a', 150, 5000, phone)).toBe(2);
  });

  it('settles at once under a still point, whatever the heights', () => {
    const heights = [160, 420, 90, 260, 510, 120, 330, 75, 200];
    for (const grid of [phone, desktop]) {
      for (let x = 10; x < grid.columns * 320; x += 45) {
        for (let y = 0; y < 1200; y += 35) {
          let tiles = heights.map((height, i) => tile(String(i), height));
          const go = () => {
            const index = placeAt(tiles, '4', x, y, grid);
            const order = moveId(tiles.map((t) => t.id), '4', tiles[index]!.id);
            tiles = order.map((id) => tiles.find((t) => t.id === id)!);
            return order.join();
          };
          expect(go(), `${x}:${y}`).toBe(go());
        }
      }
    }
  });
});
