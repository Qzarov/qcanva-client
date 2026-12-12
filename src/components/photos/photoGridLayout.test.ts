import { describe, it, expect } from 'vitest';
import type { FeedItem } from '../../api/photos';
import {
  computeLayout as computeChunkedLayout,
  FEED_CHUNK_SIZE,
  unitFromList,
  type LayoutInput,
  type UnitData,
  visibleRows,
  anchorAt,
  restoreAnchor,
  shareKey,
  H1_HEIGHT,
  H2_HEIGHT,
  MAX_TILES_PER_ROW,
  minRowHeightForWidth,
} from './photoGridLayout';

function mkItem(i: number, opts?: Partial<FeedItem>): FeedItem {
  const baseDate = new Date(Date.UTC(2025, 0, 1, 0, 0, 0, 0));
  baseDate.setUTCMinutes(baseDate.getUTCMinutes() + i * 10);
  const iso = baseDate.toISOString();

  return {
    fileId: `file_${i}`,
    hash: `hash_${i}`,
    name: `photo_${i}.jpg`,
    mime: 'image/jpeg',
    kind: 'photo',
    processed: true,
    takenAt: iso,
    localTakenAt: iso,
    width: 1000,
    height: 1000,
    durationSec: null,
    bytes: 1024,
    folderId: null,
    favorite: false,
    albumIds: [],
    thumbhash: null,
    share: null,
    ...opts,
  };
}

/** Legacy-shaped entry: fully loaded lists (or undefined) per unit key. */
function computeLayout(
  input: Omit<LayoutInput, 'units'> & { items: Map<string, FeedItem[] | undefined> }
) {
  const { items, ...rest } = input;
  const units = new Map<string, UnitData | undefined>();
  for (const [k, list] of items) units.set(k, list ? unitFromList(list) : undefined);
  return computeChunkedLayout({ ...rest, units });
}

/** Unit with `count` items of which only the listed chunks are loaded. */
function partialUnit(count: number, loaded: number[], opts?: (i: number) => Partial<FeedItem>): UnitData {
  const chunks = new Map<number, FeedItem[]>();
  for (const c of loaded) {
    const from = c * FEED_CHUNK_SIZE;
    const to = Math.min(count, from + FEED_CHUNK_SIZE);
    chunks.set(c, Array.from({ length: to - from }, (_, k) => mkItem(from + k, opts?.(from + k))));
  }
  return { count, chunks };
}

describe('photoGridLayout', () => {
  it('justified rows fill width within 1px', () => {
    const items = Array.from({ length: 30 }, (_, i) => {
      const ratios = [0.75, 1.0, 1.333, 1.5, 0.6, 1.777];
      const r = ratios[i % ratios.length]!;
      return mkItem(i, { width: Math.round(1000 * r), height: 1000 });
    });
    const itemsMap = new Map<string, FeedItem[]>([['g1', items]]);
    const layout = computeLayout({
      groups: [{ key: 'g1', title: 'Group 1', count: items.length }],
      items: itemsMap,
      width: 1000,
      rowHeight: 170,
      collapsedShares: new Set(),
    });

    const tileRows = layout.rows.filter((r) => r.kind === 'tiles');
    expect(tileRows.length).toBeGreaterThan(1);
    const nonLastRows = tileRows.slice(0, -1);

    for (const row of nonLastRows) {
      const tiles = row.tiles!;
      expect(tiles.length).toBeGreaterThan(0);
      const lastTile = tiles[tiles.length - 1]!;
      expect(Math.abs(lastTile.left + lastTile.width - 1000)).toBeLessThanOrEqual(1);

      for (let j = 0; j < tiles.length; j++) {
        expect(tiles[j]!.width).toBeGreaterThan(0);
        if (j > 0) {
          const prev = tiles[j - 1]!;
          expect(tiles[j]!.left - (prev.left + prev.width)).toBeCloseTo(4, 5);
          expect(tiles[j]!.left).toBeGreaterThanOrEqual(prev.left + prev.width);
        }
      }
    }
  });

  it('last row not stretched beyond 1.6x', () => {
    const items = [
      mkItem(0, { width: 400, height: 1000 }),
      mkItem(1, { width: 500, height: 1000 }),
      mkItem(2, { width: 400, height: 1000 }),
    ];
    const itemsMap = new Map<string, FeedItem[]>([['g1', items]]);
    const rowHeight = 170;
    const layout = computeLayout({
      groups: [{ key: 'g1', title: 'Group 1', count: items.length }],
      items: itemsMap,
      width: 1000,
      rowHeight,
      collapsedShares: new Set(),
    });

    const tileRows = layout.rows.filter((r) => r.kind === 'tiles');
    expect(tileRows.length).toBe(1);
    const row = tileRows[0]!;
    expect(row.height).toBeLessThanOrEqual(rowHeight * 1.6 + 0.001);
    const lastTile = row.tiles![row.tiles!.length - 1]!;
    expect(lastTile.left + lastTile.width).toBeLessThan(1000);
  });

  it('two-level headers nest', () => {
    const sub1Items = [mkItem(0), mkItem(1)];
    const sub2Items = [mkItem(2), mkItem(3)];
    const itemsMap = new Map<string, FeedItem[]>([
      ['g1|s1', sub1Items],
      ['g1|s2', sub2Items],
    ]);
    const layout = computeLayout({
      groups: [
        {
          key: 'g1',
          title: 'Group 1',
          count: 4,
          subs: [
            { key: 's1', title: 'Sub 1', count: 2 },
            { key: 's2', title: 'Sub 2', count: 2 },
          ],
        },
      ],
      items: itemsMap,
      width: 1000,
      rowHeight: 150,
      collapsedShares: new Set(),
    });

    const kinds = layout.rows.map((r) => r.kind);
    expect(kinds).toEqual(['h1', 'h2', 'tiles', 'h2', 'tiles']);
    expect(layout.rows[0]!.height).toBe(H1_HEIGHT);
    expect(layout.rows[1]!.height).toBe(H2_HEIGHT);
    expect(layout.rows[3]!.height).toBe(H2_HEIGHT);

    expect(layout.groupTops.get('g1')).toBe(layout.rows[0]!.top);
    expect(layout.groupTops.get('g1|s1')).toBe(layout.rows[1]!.top);
    expect(layout.groupTops.get('g1|s2')).toBe(layout.rows[3]!.top);
  });

  it('shared items form a block after own items', () => {
    const ownItems = [mkItem(0), mkItem(1)];
    const rootAItems = [
      mkItem(2, {
        share: {
          rootFolderId: 'rootA',
          rootName: 'Trip to Paris',
          ownerId: 'u1',
          ownerName: 'Alice',
        },
      }),
      mkItem(3, {
        share: {
          rootFolderId: 'rootA',
          rootName: 'Trip to Paris',
          ownerId: 'u1',
          ownerName: 'Alice',
        },
      }),
    ];
    const rootBItems = [
      mkItem(4, {
        share: {
          rootFolderId: 'rootB',
          rootName: 'Rome 2024',
          ownerId: 'u2',
          ownerName: 'Bob',
        },
      }),
      mkItem(5, {
        share: {
          rootFolderId: 'rootB',
          rootName: 'Rome 2024',
          ownerId: 'u2',
          ownerName: 'Bob',
        },
      }),
    ];

    const allItems = [...ownItems, ...rootAItems, ...rootBItems];
    const itemsMap = new Map<string, FeedItem[]>([['g1', allItems]]);
    const layout = computeLayout({
      groups: [{ key: 'g1', title: 'Group 1', count: allItems.length }],
      items: itemsMap,
      width: 1000,
      rowHeight: 150,
      collapsedShares: new Set(),
    });

    const kinds = layout.rows.map((r) => r.kind);
    expect(kinds).toEqual(['h1', 'tiles', 'share', 'tiles', 'share', 'tiles']);

    const shareRowA = layout.rows[2]!;
    expect(shareRowA.count).toBe(2);
    expect(shareRowA.share?.count).toBe(2);
    expect(shareRowA.share?.rootName).toBe('Trip to Paris');
    expect(shareRowA.share?.ownerName).toBe('Alice');
    expect(shareRowA.share?.collapsed).toBe(false);

    const shareRowB = layout.rows[4]!;
    expect(shareRowB.count).toBe(2);
    expect(shareRowB.share?.count).toBe(2);
    expect(shareRowB.share?.rootName).toBe('Rome 2024');
    expect(shareRowB.share?.ownerName).toBe('Bob');
    expect(shareRowB.share?.collapsed).toBe(false);
  });

  it('collapsed share block has only header', () => {
    const ownItems = [mkItem(0), mkItem(1)];
    const rootAItems = [
      mkItem(2, {
        share: {
          rootFolderId: 'rootA',
          rootName: 'Trip to Paris',
          ownerId: 'u1',
          ownerName: 'Alice',
        },
      }),
    ];
    const rootBItems = [
      mkItem(3, {
        share: {
          rootFolderId: 'rootB',
          rootName: 'Rome 2024',
          ownerId: 'u2',
          ownerName: 'Bob',
        },
      }),
    ];

    const allItems = [...ownItems, ...rootAItems, ...rootBItems];
    const itemsMap = new Map<string, FeedItem[]>([['g1', allItems]]);
    const keyA = shareKey('g1', undefined, 'rootA');

    const layout = computeLayout({
      groups: [{ key: 'g1', title: 'Group 1', count: allItems.length }],
      items: itemsMap,
      width: 1000,
      rowHeight: 150,
      collapsedShares: new Set([keyA]),
    });

    const kinds = layout.rows.map((r) => r.kind);
    expect(kinds).toEqual(['h1', 'tiles', 'share', 'share', 'tiles']);

    const shareRowA = layout.rows[2]!;
    expect(shareRowA.share?.rootFolderId).toBe('rootA');
    expect(shareRowA.share?.collapsed).toBe(true);

    const shareRowB = layout.rows[3]!;
    expect(shareRowB.share?.rootFolderId).toBe('rootB');
    expect(shareRowB.share?.collapsed).toBe(false);
  });

  it('unloaded group estimates height from count', () => {
    const count = 25;
    const width = 1000;
    const rowHeight = 170;
    const gap = 4;
    const layout = computeLayout({
      groups: [{ key: 'g1', title: 'Group 1', count }],
      items: new Map(),
      width,
      rowHeight,
      gap,
      collapsedShares: new Set(),
    });

    expect(layout.rows.length).toBe(2);
    expect(layout.rows[0]!.kind).toBe('h1');
    const placeholder = layout.rows[1]!;
    expect(placeholder.kind).toBe('placeholder');

    const perRow = Math.max(1, Math.floor((width + gap) / (rowHeight + gap)));
    const rows = Math.ceil(count / perRow);
    const expectedHeight = rows * (rowHeight + gap) - gap;

    expect(placeholder.height).toBe(expectedHeight);
    expect(layout.totalHeight).toBe(placeholder.top + placeholder.height);
  });

  it('visibleRows binary search', () => {
    const items = Array.from({ length: 2000 }, (_, i) =>
      mkItem(i, { width: 1000, height: 1000 })
    );
    const itemsMap = new Map<string, FeedItem[]>([['g1', items]]);
    const layout = computeLayout({
      groups: [{ key: 'g1', title: 'Group 1', count: items.length }],
      items: itemsMap,
      width: 1000,
      rowHeight: 150,
      collapsedShares: new Set(),
    });

    expect(layout.rows.length).toBeGreaterThan(100);

    const scrollTop = 10000;
    const viewport = 800;
    const overscan = 600;
    const lo = scrollTop - overscan;
    const hi = scrollTop + viewport + overscan;

    const visible = visibleRows(layout.rows, scrollTop, viewport, overscan);
    expect(visible.length).toBeGreaterThan(0);

    for (const r of visible) {
      expect(r.top + r.height).toBeGreaterThanOrEqual(lo);
      expect(r.top).toBeLessThanOrEqual(hi);
    }

    const rowAtScroll = layout.rows.find(
      (r) => r.top <= scrollTop && r.top + r.height >= scrollTop
    );
    if (rowAtScroll) {
      expect(visible).toContain(rowAtScroll);
    }

    expect(visible).not.toContain(layout.rows[0]);
    expect(visible).not.toContain(layout.rows[layout.rows.length - 1]);

    const atZero = visibleRows(layout.rows, 0, viewport, overscan);
    expect(atZero[0]).toBe(layout.rows[0]);

    const beyondEnd = visibleRows(
      layout.rows,
      layout.totalHeight + 5000,
      viewport,
      overscan
    );
    expect(beyondEnd).toEqual([]);
  });

  it('anchor survives relayout with different width', () => {
    const items = Array.from({ length: 50 }, (_, i) =>
      mkItem(i, { width: 2000, height: 1000 })
    );
    const itemsMap = new Map<string, FeedItem[]>([['g1', items]]);

    const layout1 = computeLayout({
      groups: [{ key: 'g1', title: 'Group 1', count: items.length }],
      items: itemsMap,
      width: 1000,
      rowHeight: 170,
      collapsedShares: new Set(),
    });

    const stickyOffset = 50;
    const initialScrollTop = 1500;
    const anchor = anchorAt(layout1.rows, initialScrollTop, stickyOffset);
    expect(anchor).not.toBeNull();
    expect(anchor!.fileId).toBeDefined();

    const layout2 = computeLayout({
      groups: [{ key: 'g1', title: 'Group 1', count: items.length }],
      items: itemsMap,
      width: 640,
      rowHeight: 140,
      collapsedShares: new Set(),
    });

    const restoredScrollTop = restoreAnchor(
      layout2.rows,
      anchor!,
      items,
      stickyOffset
    );

    const newAnchor = anchorAt(layout2.rows, restoredScrollTop, stickyOffset);
    expect(newAnchor).not.toBeNull();

    const targetRow = layout2.rows.find(
      (r) =>
        r.kind === 'tiles' &&
        r.tiles?.some((t) => t.item.fileId === anchor!.fileId)
    );
    expect(targetRow).toBeDefined();
    const screenDelta = targetRow!.top - restoredScrollTop - stickyOffset;
    expect(Math.abs(screenDelta - anchor!.delta)).toBeLessThanOrEqual(2);
  });

  it('anchor falls back to nearest date when file gone', () => {
    const items = Array.from({ length: 10 }, (_, i) => {
      const d = new Date(Date.UTC(2025, 0, 1, 12, i * 10, 0));
      return mkItem(i, {
        fileId: `file_${i}`,
        localTakenAt: d.toISOString(),
        width: 1000,
        height: 1000,
      });
    });

    const d4 = new Date(Date.UTC(2025, 0, 1, 12, 31, 0));
    items[4]!.localTakenAt = d4.toISOString();

    const fileX = items[3]!;
    const anchor = {
      fileId: fileX.fileId,
      delta: -15,
      localTakenAt: fileX.localTakenAt,
    };

    const newItems = items.filter((it) => it.fileId !== fileX.fileId);
    const newItemsMap = new Map<string, FeedItem[]>([['g1', newItems]]);
    const layout = computeLayout({
      groups: [{ key: 'g1', title: 'Group 1', count: newItems.length }],
      items: newItemsMap,
      width: 1000,
      rowHeight: 150,
      collapsedShares: new Set(),
    });

    const stickyOffset = 50;
    const restoredScrollTop = restoreAnchor(
      layout.rows,
      anchor,
      items,
      stickyOffset
    );

    const nearestRow = layout.rows.find(
      (r) =>
        r.kind === 'tiles' &&
        r.tiles?.some((t) => t.item.fileId === 'file_4')
    );
    expect(nearestRow).toBeDefined();
    const expectedScrollTop = Math.max(
      0,
      nearestRow!.top - anchor.delta - stickyOffset
    );
    expect(restoredScrollTop).toBe(expectedScrollTop);
  });

  it('unprocessed and sizeless items are laid out as 1:1', () => {
    const items = [
      mkItem(0, { processed: false, width: 2000, height: 1000 }),
      mkItem(1, { processed: true, width: null, height: null }),
      mkItem(2, { processed: true, width: 0, height: 1000 }),
    ];
    const itemsMap = new Map<string, FeedItem[]>([['g1', items]]);
    const layout = computeLayout({
      groups: [{ key: 'g1', title: 'Group 1', count: items.length }],
      items: itemsMap,
      width: 1000,
      rowHeight: 200,
      collapsedShares: new Set(),
    });

    const tileRows = layout.rows.filter((r) => r.kind === 'tiles');
    expect(tileRows.length).toBe(1);
    const tiles = tileRows[0]!.tiles!;
    expect(tiles.length).toBe(3);
    expect(tiles[0]!.width).toBeCloseTo(tiles[1]!.width, 5);
    expect(tiles[1]!.width).toBeCloseTo(tiles[2]!.width, 5);
  });

  it('anchorAt returns null for empty layout', () => {
    expect(anchorAt([], 100, 50)).toBeNull();

    const emptyLayout = computeLayout({
      groups: [{ key: 'g1', title: 'Group 1', count: 0 }],
      items: new Map(),
      width: 1000,
      rowHeight: 150,
      collapsedShares: new Set(),
    });
    expect(anchorAt(emptyLayout.rows, 0, 50)).toBeNull();
  });

  it('anchor restore prefers the copy in its own group when a file repeats', () => {
    const shared = [mkItem(0), mkItem(1), mkItem(2), mkItem(3)];
    const mk = (width: number) =>
      computeLayout({
        groups: [
          { key: 'albumA', title: 'A', count: 4 },
          { key: 'albumB', title: 'B', count: 4 },
        ],
        items: new Map<string, FeedItem[]>([
          ['albumA', shared],
          ['albumB', shared],
        ]),
        width,
        rowHeight: 170,
        collapsedShares: new Set(),
      });
    const l1 = mk(1000);
    const rowsB = l1.rows.filter((r) => r.kind === 'tiles' && r.groupKey === 'albumB');
    const scrollTop = rowsB[0]!.top - 50 + 20;
    const anchor = anchorAt(l1.rows, scrollTop, 50);
    expect(anchor?.groupKey).toBe('albumB');
    const l2 = mk(700);
    const restored = restoreAnchor(l2.rows, anchor!, shared, 50);
    const copyB = l2.rows.find(
      (r) => r.kind === 'tiles' && r.groupKey === 'albumB' && r.tiles!.some((t) => t.item.fileId === anchor!.fileId),
    )!;
    expect(copyB.top - restored - 50).toBeCloseTo(anchor!.delta, 5);
  });

  it('extreme ratios are clamped and every row stays under the 1.6x cap', () => {
    const rowHeight = 170;
    const items = [
      mkItem(0, { width: 1000, height: 100 }),
      mkItem(1, { width: 100, height: 1000 }),
      mkItem(2, { width: 100, height: 1000 }),
      mkItem(3, { width: 1000, height: 100 }),
      mkItem(4, { width: 100, height: 1000 }),
    ];
    const layout = computeLayout({
      groups: [{ key: 'g1', title: 'G', count: items.length }],
      items: new Map<string, FeedItem[]>([['g1', items]]),
      width: 1000,
      rowHeight,
      collapsedShares: new Set(),
    });
    const tileRows = layout.rows.filter((r) => r.kind === 'tiles');
    expect(tileRows.length).toBeGreaterThan(0);
    for (const row of tileRows) {
      expect(row.height).toBeLessThanOrEqual(rowHeight * 1.6 + 0.001);
      expect(row.height).toBeGreaterThanOrEqual(rowHeight / 1.6);
      for (const t of row.tiles!) {
        expect(t.left + t.width).toBeLessThanOrEqual(1000 + 0.001);
      }
    }
  });

  it('a lone tall tile is capped instead of filling the row', () => {
    const layout = computeLayout({
      groups: [{ key: 'g1', title: 'G', count: 2 }],
      items: new Map<string, FeedItem[]>([['g1', [mkItem(0, { width: 100, height: 1000 }), mkItem(1, { width: 100, height: 1000 })]]]),
      width: 1000,
      rowHeight: 170,
      collapsedShares: new Set(),
    });
    const row = layout.rows.find((r) => r.kind === 'tiles')!;
    expect(row.height).toBeLessThanOrEqual(170 * 1.6 + 0.001);
    const last = row.tiles![row.tiles!.length - 1]!;
    expect(last.left + last.width).toBeLessThan(1000);
  });

  it('width 0 or negative returns an empty layout', () => {
    for (const width of [0, -10, NaN]) {
      const layout = computeLayout({
        groups: [{ key: 'g1', title: 'G', count: 1 }],
        items: new Map<string, FeedItem[]>([['g1', [mkItem(0)]]]),
        width,
        rowHeight: 170,
        collapsedShares: new Set(),
      });
      expect(layout.rows).toEqual([]);
      expect(layout.totalHeight).toBe(0);
    }
  });

  it('width smaller than one tile shrinks the tile to fit', () => {
    const layout = computeLayout({
      groups: [{ key: 'g1', title: 'G', count: 2 }],
      items: new Map<string, FeedItem[]>([['g1', [mkItem(0, { width: 2000, height: 1000 }), mkItem(1)]]]),
      width: 100,
      rowHeight: 170,
      collapsedShares: new Set(),
    });
    for (const row of layout.rows.filter((r) => r.kind === 'tiles')) {
      expect(row.height).toBeGreaterThan(0);
      for (const t of row.tiles!) expect(t.left + t.width).toBeLessThanOrEqual(100 + 0.001);
    }
  });

  it('null width/height is laid out 1:1', () => {
    const layout = computeLayout({
      groups: [{ key: 'g1', title: 'G', count: 1 }],
      items: new Map<string, FeedItem[]>([['g1', [mkItem(0, { width: null, height: null })]]]),
      width: 1000,
      rowHeight: 170,
      collapsedShares: new Set(),
    });
    const row = layout.rows.find((r) => r.kind === 'tiles')!;
    expect(row.tiles![0]!.width).toBeCloseTo(row.height, 5);
  });

  it('overlayH1 keeps continuous gap between groups without h1 block-row break', () => {
    const layout = computeLayout({
      groups: [
        { key: '2026-10', title: 'Oct 2026', count: 2 },
        { key: '2026-09', title: 'Sep 2026', count: 2 },
      ],
      items: new Map<string, FeedItem[]>([
        ['2026-10', [mkItem(0), mkItem(1)]],
        ['2026-09', [mkItem(2), mkItem(3)]],
      ]),
      width: 600,
      rowHeight: 150,
      gap: 2,
      collapsedShares: new Set(),
      overlayH1: true,
    });
    const tileRows = layout.rows.filter((r) => r.kind === 'tiles');
    expect(tileRows).toHaveLength(2);
    expect(tileRows[0]!.top).toBe(0);
    expect(tileRows[1]!.top - (tileRows[0]!.top + tileRows[0]!.height)).toBeCloseTo(2, 5);
    expect(layout.groupTops.get('2026-10')).toBe(0);
    expect(layout.groupTops.get('2026-09')).toBe(tileRows[1]!.top);
  });

  it('#18: caps max zoomed-out rows to MAX_TILES_PER_ROW (14) in both square and ratio modes on wide viewports', () => {
    expect(MAX_TILES_PER_ROW).toBe(14);
    expect(minRowHeightForWidth(1620, 2)).toBeCloseTo((1620 - 2 * 13) / 14, 4);

    const manySquare = Array.from({ length: 40 }, (_, i) => mkItem(i, { width: 1000, height: 1000 }));
    for (const width of [1620, 1920, 3400]) {
      const sq = computeLayout({
        groups: [{ key: 'g1', title: 'G', count: manySquare.length }],
        items: new Map([['g1', manySquare]]),
        width,
        rowHeight: 72,
        gap: 2,
        collapsedShares: new Set(),
        aspectMode: 'square',
      });
      const tileRows = sq.rows.filter((r) => r.kind === 'tiles');
      expect(tileRows[0]!.tiles!.length).toBe(14);
      for (const row of tileRows) {
        expect(row.tiles!.length).toBeLessThanOrEqual(14);
      }
    }

    // Ratio mode with narrow portraits also never exceeds 14 tiles per row
    const narrowPortraits = Array.from({ length: 40 }, (_, i) => mkItem(i, { width: 500, height: 1000 }));
    const ratio = computeLayout({
      groups: [{ key: 'g1', title: 'G', count: narrowPortraits.length }],
      items: new Map([['g1', narrowPortraits]]),
      width: 1920,
      rowHeight: 72,
      gap: 2,
      collapsedShares: new Set(),
      aspectMode: 'ratio',
    });
    const ratioRows = ratio.rows.filter((r) => r.kind === 'tiles');
    expect(ratioRows.length).toBeGreaterThan(1);
    for (const row of ratioRows) {
      expect(row.tiles!.length).toBeLessThanOrEqual(14);
    }
  });

  describe('chunked skeleton', () => {
    const base = { width: 1000, rowHeight: 100, gap: 0, collapsedShares: new Set<string>() };
    // width 1000 / rowHeight 100 / gap 0 => 10 columns, tile 100px (10 divides the chunk size)
    const groups = (count: number) => [
      { key: 'g1', title: 'G1', count },
      { key: 'g2', title: 'G2', count: 3 },
    ];
    const g2 = unitFromList([mkItem(900), mkItem(901), mkItem(902)]);
    const sq = (count: number, loaded: number[]) =>
      computeChunkedLayout({
        ...base,
        groups: groups(count),
        units: new Map([
          ['g1', partialUnit(count, loaded)],
          ['g2', g2],
        ]),
        aspectMode: 'square',
      });

    it('square: unit height depends only on count', () => {
      const a = sq(450, [0]);
      const b = sq(450, [0, 1, 2]);
      expect(a.groupTops.get('g2')).toBe(b.groupTops.get('g2'));
      expect(a.totalHeight).toBe(b.totalHeight);
    });

    it('square: loading a chunk never moves already placed tiles', () => {
      const a = sq(450, [0]);
      const b = sq(450, [0, 1]);
      const pos = (l: ReturnType<typeof sq>) =>
        new Map(
          l.rows.flatMap((r) =>
            (r.tiles ?? []).map((t) => [t.item.fileId, `${r.top}:${t.left}`] as const)
          )
        );
      const pa = pos(a);
      const pb = pos(b);
      expect(pa.size).toBeGreaterThanOrEqual(200);
      for (const [id, where] of pa) expect(pb.get(id)).toBe(where);
    });

    it('square: boundaries 0/200/201', () => {
      const zero = sq(0, []);
      expect(zero.rows.filter((r) => r.groupKey === 'g1' && r.kind !== 'h1')).toHaveLength(0);
      const full = sq(200, [0]);
      expect(full.rows.some((r) => r.kind === 'placeholder')).toBe(false);
      const over = sq(201, [0]);
      const ph = over.rows.filter((r) => r.kind === 'placeholder');
      expect(ph).toHaveLength(1);
      expect(ph[0]!.chunkIndexes).toEqual([1]);
      expect(ph[0]!.height).toBe(100);
    });

    it('placeholder lists missing chunks', () => {
      const l = sq(1000, [2]);
      const ph = l.rows.filter((r) => r.kind === 'placeholder');
      expect(ph.map((r) => r.chunkIndexes)).toEqual([[0, 1], [3, 4]]);
    });

    it('square: partial row keeps exact lefts and reports the missing chunk', () => {
      const l = computeChunkedLayout({
        ...base,
        width: 700,
        rowHeight: 100,
        groups: [{ key: 'g1', title: 'G1', count: 201 }],
        units: new Map([['g1', partialUnit(201, [0])]]),
        aspectMode: 'square',
      });
      // 7 columns: row 28 spans indices 196..202; 196..199 loaded, 200 is missing
      const partial = l.rows.filter((r) => r.kind === 'tiles').pop()!;
      expect(partial.tiles).toHaveLength(4);
      expect(partial.tiles![3]!.left).toBeCloseTo(3 * 100);
      expect(partial.chunkIndexes).toEqual([1]);
    });

    it('ratio: chunk boundary breaks row', () => {
      const l = computeChunkedLayout({
        ...base,
        width: 1000,
        rowHeight: 130, // 7 tiles of ratio 1 per row; 200 % 7 != 0
        groups: [{ key: 'g1', title: 'G1', count: 400 }],
        units: new Map([['g1', partialUnit(400, [0, 1])]]),
        aspectMode: 'ratio',
      });
      const idx = (id: string) => Number(id.split('_')[1]);
      for (const r of l.rows.filter((x) => x.kind === 'tiles')) {
        const chunks = new Set(r.tiles!.map((t) => Math.floor(idx(t.item.fileId) / FEED_CHUNK_SIZE)));
        expect(chunks.size).toBe(1);
      }
    });

    it('ratio: missing chunk becomes an estimated placeholder', () => {
      const l = computeChunkedLayout({
        ...base,
        groups: [{ key: 'g1', title: 'G1', count: 400 }],
        units: new Map([['g1', partialUnit(400, [1])]]),
        aspectMode: 'ratio',
      });
      const ph = l.rows.find((r) => r.kind === 'placeholder')!;
      expect(ph.chunkIndexes).toEqual([0]);
      expect(ph.height).toBe(Math.ceil(200 / 10) * 100 - 0);
    });

    it('placeholder anchor in [7..14] keeps unitIndex at the line when chunk 7 loads', () => {
      const stickyOffset = H1_HEIGHT;
      const before = sq(3000, [0, 1, 2, 3, 4, 5, 6]);
      const ph = before.rows.find((r) => r.kind === 'placeholder' && r.groupKey === 'g1')!;
      expect(ph.chunkIndexes).toEqual([7, 8, 9, 10, 11, 12, 13, 14]);

      // Case 1: anchor inside chunk 7 (near top of placeholder [7..14]) -> chunk 7 loads into tiles
      const scrollInChunk7 = ph.top - stickyOffset + 350; // row 3.5 of chunk 7 -> unitIndex ~1435
      const anchor7 = anchorAt(before.rows, scrollInChunk7, stickyOffset);
      expect(anchor7).not.toBeNull();
      expect(anchor7!.fileId).toBe('');
      expect(anchor7!.unitIndex).toBeGreaterThanOrEqual(1430);
      expect(anchor7!.unitIndex).toBeLessThan(1440);

      const after = sq(3000, [0, 1, 2, 3, 4, 5, 6, 7]);
      const restored7 = restoreAnchor(after.rows, anchor7!, [], stickyOffset);
      const targetRow = after.rows.find(
        (r) => r.kind === 'tiles' && r.tiles?.some((t) => t.item.fileId === `file_${anchor7!.unitIndex}`),
      )!;
      expect(targetRow).toBeDefined();
      expect(Math.abs(restored7 + stickyOffset - targetRow.top)).toBeLessThanOrEqual(100);
      expect(Math.abs(restored7 - scrollInChunk7)).toBeLessThanOrEqual(100);

      // Case 2: anchor inside chunk 9 of placeholder [7..14] -> chunk 7 loads, placeholder becomes [8..14]
      const scrollInChunk9 = ph.top - stickyOffset + 4350; // ~4350px into [7..14] -> chunk 9
      const anchor9 = anchorAt(before.rows, scrollInChunk9, stickyOffset);
      expect(anchor9).not.toBeNull();
      expect(Math.floor(anchor9!.unitIndex! / FEED_CHUNK_SIZE)).toBe(9);

      const restored9 = restoreAnchor(after.rows, anchor9!, [], stickyOffset);
      expect(Math.abs(restored9 - scrollInChunk9)).toBeLessThanOrEqual(100);
    });

    it('segments (ratio): boundary inside chunk 1 never mixes own and share tiles in a row', () => {
      const shareObj = { rootFolderId: 'root', rootName: 'Shared Root', ownerId: 'u-alice', ownerName: 'Alice' };
      const segments = [
        { key: 'own', count: 250 },
        { key: 'root', count: 3, share: { rootFolderId: 'root', rootName: 'Shared Root', ownerName: 'Alice' } },
      ];
      const chunk0 = Array.from({ length: FEED_CHUNK_SIZE }, (_, i) => mkItem(i));
      const chunk1 = [
        ...Array.from({ length: 50 }, (_, i) => mkItem(FEED_CHUNK_SIZE + i)),
        ...Array.from({ length: 3 }, (_, i) => mkItem(250 + i, { share: shareObj })),
      ];
      const res = computeChunkedLayout({
        groups: [{ key: '2026-10', title: '2026-10', count: 253 }],
        units: new Map([
          ['2026-10', { count: 253, chunks: new Map([[0, chunk0], [1, chunk1]]), segments }],
        ]),
        width: 800,
        rowHeight: 160,
        gap: 4,
        collapsedShares: new Set(),
        aspectMode: 'ratio',
      });
      const shareIdx = res.rows.findIndex((r) => r.kind === 'share');
      expect(shareIdx).toBeGreaterThan(0);
      for (let i = 0; i < res.rows.length; i++) {
        const r = res.rows[i]!;
        if (r.kind !== 'tiles') continue;
        const shared = (r.tiles ?? []).map((t) => Boolean(t.item.share));
        expect(new Set(shared).size).toBeLessThanOrEqual(1);
        if (i < shareIdx) expect(shared.every((x) => !x)).toBe(true);
        if (i > shareIdx) expect(shared.every((x) => x)).toBe(true);
      }
      const ownTiles = res.rows.slice(0, shareIdx).flatMap((r) => r.tiles ?? []);
      const shareTiles = res.rows.slice(shareIdx + 1).flatMap((r) => r.tiles ?? []);
      expect(ownTiles).toHaveLength(250);
      expect(shareTiles).toHaveLength(3);
    });

    it('segments: unit with no chunk loaded still places the share bar and requests chunk 0', () => {
      const segments = [
        { key: 'own', count: 250 },
        { key: 'root', count: 3, share: { rootFolderId: 'root', rootName: 'Shared Root', ownerName: 'Alice' } },
      ];
      const res = computeChunkedLayout({
        groups: [{ key: '2026-10', title: '2026-10', count: 253 }],
        units: new Map([['2026-10', { count: 253, chunks: new Map(), segments }]]),
        width: 800,
        rowHeight: 160,
        gap: 4,
        collapsedShares: new Set(),
        aspectMode: 'square',
      });
      const share = res.rows.find((r) => r.kind === 'share');
      expect(share).toBeDefined();
      expect(share!.count).toBe(3);
      const requested = new Set(
        res.rows.flatMap((r) => (r.kind === 'placeholder' || r.kind === 'tiles' ? (r.chunkIndexes ?? []) : [])),
      );
      expect(requested.has(0)).toBe(true);
    });

    it('anchor on a loaded tile stays unchanged when a later chunk loads', () => {
      const stickyOffset = H1_HEIGHT;
      const before = sq(3000, [0, 1, 2]);
      const scrollTop = 2550;
      const anchor = anchorAt(before.rows, scrollTop, stickyOffset);
      expect(anchor).not.toBeNull();
      expect(anchor!.fileId).not.toBe('');

      const after = sq(3000, [0, 1, 2, 3, 4]);
      const restored = restoreAnchor(after.rows, anchor!, [], stickyOffset);
      expect(restored).toBe(scrollTop);
    });

    it('segments: share bar is placed before its items arrive', () => {
      const segments = [
        { key: 'own', count: 250 },
        {
          key: 'root',
          count: 3,
          share: { rootFolderId: 'root', rootName: 'Shared Root', ownerName: 'Alice' },
        },
      ];
      const shareObj = {
        rootFolderId: 'root',
        rootName: 'Shared Root',
        ownerId: 'u-alice',
        ownerName: 'Alice',
      };

      const chunk0 = Array.from({ length: FEED_CHUNK_SIZE }, (_, i) => mkItem(i));
      const chunk1 = [
        ...Array.from({ length: 50 }, (_, i) => mkItem(FEED_CHUNK_SIZE + i)),
        ...Array.from({ length: 3 }, (_, i) => mkItem(250 + i, { share: shareObj })),
      ];

      const before = computeChunkedLayout({
        groups: [{ key: '2026-10', title: '2026-10', count: 253 }],
        units: new Map([
          ['2026-10', { count: 253, chunks: new Map([[0, chunk0]]), segments }],
        ]),
        width: 800,
        rowHeight: 160,
        gap: 4,
        collapsedShares: new Set(),
        aspectMode: 'square',
      });

      const shareBefore = before.rows.find((r) => r.kind === 'share');
      expect(shareBefore).toBeDefined();
      expect(shareBefore!.share?.rootFolderId).toBe('root');
      expect(shareBefore!.count).toBe(3);

      const after = computeChunkedLayout({
        groups: [{ key: '2026-10', title: '2026-10', count: 253 }],
        units: new Map([
          [
            '2026-10',
            {
              count: 253,
              chunks: new Map([
                [0, chunk0],
                [1, chunk1],
              ]),
              segments,
            },
          ],
        ]),
        width: 800,
        rowHeight: 160,
        gap: 4,
        collapsedShares: new Set(),
        aspectMode: 'square',
      });

      const shareAfter = after.rows.find((r) => r.kind === 'share');
      expect(shareAfter).toBeDefined();
      expect(shareAfter!.top).toBe(shareBefore!.top);
      expect(after.totalHeight).toBe(before.totalHeight);
    });
  });
});
