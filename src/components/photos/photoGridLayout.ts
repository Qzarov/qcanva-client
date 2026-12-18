/**
 * Justified-rows feed layout for photos.
 * Replicates flex-basis ratio math with greedy row stretching and sticky header tracking.
 */

import type { FeedItem } from '../../api/photos';

export const GAP = 4,
  H1_HEIGHT = 48,
  H2_HEIGHT = 32,
  SHARE_HEIGHT = 32,
  MAX_STRETCH = 1.6,
  MIN_RATIO = 0.25,
  MAX_RATIO = 4,
  MAX_TILES_PER_ROW = 14;

/** Minimum row height for `width` so maximum zoom-out yields at most `maxTiles` per row. */
export function minRowHeightForWidth(
  width: number,
  gap = GAP,
  maxTiles = MAX_TILES_PER_ROW
): number {
  if (!(width > 0) || !Number.isFinite(width) || maxTiles <= 0) return 0;
  return Math.max(1, (width - gap * (maxTiles - 1)) / maxTiles);
}

export type GroupTitle = string;

export type LayoutGroup = {
  key: string;
  title: GroupTitle;
  count: number;
  subs?: Array<{ key: string; title: GroupTitle; count: number }>;
};

/** Number of feed items per hub chunk (offset range `[i*FEED_CHUNK_SIZE, ...)`). */
export const FEED_CHUNK_SIZE = 200;

export type FeedSegmentLayout = {
  key: string;
  count: number;
  share?: { rootFolderId: string; rootName: string; ownerName: string };
};

export type UnitData = {
  count: number;
  /** `chunks.get(i)` = items at offsets `[i*FEED_CHUNK_SIZE, ...)` in hub order. */
  chunks: ReadonlyMap<number, FeedItem[]>;
  /** Hub-provided segment counts (own + shared roots) in hub item order. */
  segments?: FeedSegmentLayout[];
};

/** Wraps a fully loaded list into a unit: all chunks present. */
export function unitFromList(items: FeedItem[]): UnitData {
  const chunks = new Map<number, FeedItem[]>();
  for (let i = 0; i * FEED_CHUNK_SIZE < items.length; i++) {
    chunks.set(i, items.slice(i * FEED_CHUNK_SIZE, (i + 1) * FEED_CHUNK_SIZE));
  }
  return { count: items.length, chunks };
}

export type LayoutInput = {
  groups: LayoutGroup[];
  units: Map<string, UnitData | undefined>; // key = group.key, or `${group.key}|${sub.key}` for a sub. undefined/missing = nothing loaded
  width: number;
  rowHeight: number;
  gap?: number /* default GAP */;
  collapsedShares: Set<string>;
  aspectMode?: 'square' | 'ratio';
  /** When true, h1 headers float over the first photo row with zero vertical block-row gap. */
  overlayH1?: boolean;
};

export type RowKind = 'h1' | 'h2' | 'share' | 'tiles' | 'placeholder';

export type Row = {
  kind: RowKind;
  top: number;
  height: number;
  groupKey: string;
  subKey?: string;
  title?: string;
  count?: number; // h1/h2: title and count; share: count of items in block; placeholder: item count represented by placeholder
  tiles?: Array<{ item: FeedItem; left: number; width: number }>; // kind 'tiles' (tile height == row.height)
  share?: {
    rootFolderId: string;
    rootName: string;
    ownerName: string;
    count: number;
    collapsed: boolean;
    key: string;
  }; // kind 'share'
  /** Chunks still to load: always set on 'placeholder'; on a partially loaded 'tiles' row only when it misses some. */
  chunkIndexes?: number[];
};

export type Layout = {
  rows: Row[];
  totalHeight: number;
  groupTops: Map<string, number>;
};

export function shareKey(
  groupKey: string,
  subKey: string | null | undefined,
  rootFolderId: string
): string {
  return `${groupKey}|${subKey ?? ''}|${rootFolderId}`;
}

function getItemRatio(item: FeedItem): number {
  const hasExternalPreview = 'previewSrc' in (item as FeedItem & { previewSrc?: unknown });
  if (
    (item.processed || hasExternalPreview) &&
    typeof item.width === 'number' &&
    typeof item.height === 'number' &&
    Number.isFinite(item.width) &&
    Number.isFinite(item.height) &&
    item.width > 0 &&
    item.height > 0
  ) {
    return Math.min(MAX_RATIO, Math.max(MIN_RATIO, item.width / item.height));
  }
  return 1;
}

export function computeLayout(input: LayoutInput): Layout {
  const gap = input.gap ?? GAP;
  const width = input.width;
  if (!(width > 0) || !Number.isFinite(width)) {
    return { rows: [], totalHeight: 0, groupTops: new Map() };
  }
  const minRowH = minRowHeightForWidth(width, gap, MAX_TILES_PER_ROW);
  const rowHeight = Math.max(input.rowHeight, minRowH);
  const collapsedShares = input.collapsedShares;
  const aspectMode = input.aspectMode ?? 'ratio';

  const rows: Row[] = [];
  const groupTops = new Map<string, number>();

  let currentTop = 0;
  let hasRows = false;

  function nextTop(): number {
    return hasRows ? currentTop : 0;
  }

  function addRow(r: Row) {
    rows.push(r);
    currentTop = r.top + r.height + gap;
    hasRows = true;
  }

  const cols = Math.min(
    MAX_TILES_PER_ROW,
    Math.max(1, Math.floor((width + gap) / (rowHeight + gap) + 1e-6))
  );
  const tileSize = Math.max(1, (width - gap * (cols - 1)) / cols);

  function layoutTileRun(runItems: FeedItem[], groupKey: string, subKey?: string) {
    if (runItems.length === 0) return;

    if (aspectMode === 'square') {
      for (let i = 0; i < runItems.length; i += cols) {
        const tiles: Array<{ item: FeedItem; left: number; width: number }> = [];
        const end = Math.min(runItems.length, i + cols);
        for (let j = i; j < end; j++) {
          const item = runItems[j];
          if (!item) continue;
          tiles.push({ item, left: (j - i) * (tileSize + gap), width: tileSize });
        }
        addRow({
          kind: 'tiles',
          top: nextTop(),
          height: tileSize,
          groupKey,
          ...(subKey !== undefined ? { subKey } : {}),
          tiles,
        });
      }
      return;
    }

    const bases = runItems.map((item) => rowHeight * getItemRatio(item));

    let i = 0;
    while (i < runItems.length) {
      const rowStart = i;
      let sumBasis = bases[i] ?? 0;
      i++;
      while (i < runItems.length) {
        const countInRow = i - rowStart + 1;
        if (countInRow > MAX_TILES_PER_ROW) break;
        const nextBasis = bases[i] ?? 0;
        if (sumBasis + nextBasis + gap * (countInRow - 1) <= width) {
          sumBasis += nextBasis;
          i++;
        } else {
          break;
        }
      }

      const countInRow = i - rowStart;
      const availableWidth = width - gap * (countInRow - 1);
      let scale = sumBasis > 0 ? availableWidth / sumBasis : 1;
      // R24: every row (not only the last) is capped like the mockup's
      // `max-width: h*ratio*1.6`; a row that cannot fill the width stays short.
      scale = Math.min(scale, MAX_STRETCH);

      const rowH = rowHeight * scale;
      let currentLeft = 0;
      const tiles: Array<{ item: FeedItem; left: number; width: number }> = [];
      for (let j = rowStart; j < i; j++) {
        const item = runItems[j];
        if (!item) continue;
        const w = (bases[j] ?? 0) * scale;
        tiles.push({ item, left: currentLeft, width: w });
        currentLeft += w + gap;
      }

      addRow({
        kind: 'tiles',
        top: nextTop(),
        height: rowH,
        groupKey,
        ...(subKey !== undefined ? { subKey } : {}),
        tiles,
      });
    }
  }

  function addPlaceholder(
    groupKey: string,
    subKey: string | undefined,
    height: number,
    chunkIndexes: number[],
    count?: number
  ) {
    addRow({
      kind: 'placeholder',
      top: nextTop(),
      height,
      groupKey,
      ...(subKey !== undefined ? { subKey } : {}),
      chunkIndexes,
      ...(count !== undefined ? { count } : {}),
    });
  }

  /** Estimated height of `n` not yet loaded items (ratio mode) / exact (square mode). */
  function placeholderHeight(n: number): number {
    const h = aspectMode === 'square' ? tileSize : rowHeight;
    return Math.ceil(n / cols) * (h + gap) - gap;
  }

  function chunkLen(count: number, c: number): number {
    return Math.min(FEED_CHUNK_SIZE, count - c * FEED_CHUNK_SIZE);
  }

  /** Index-deterministic square grid over `[rangeStart, rangeEnd)`: tile `i` sits at row floor((i-rangeStart) / cols). */
  function layoutSquareRange(
    groupKey: string,
    subKey: string | undefined,
    unit: UnitData,
    rangeStart: number,
    rangeEnd: number
  ) {
    const rangeCount = rangeEnd - rangeStart;
    if (rangeCount <= 0) return;
    const totalRows = Math.ceil(rangeCount / cols);
    let runStart = -1;
    let runChunks = new Set<number>();
    const flush = (endRow: number) => {
      if (runStart < 0) return;
      addPlaceholder(
        groupKey,
        subKey,
        (endRow - runStart) * (tileSize + gap) - gap,
        [...runChunks].sort((x, y) => x - y),
        Math.max(1, Math.min(rangeCount, endRow * cols) - runStart * cols)
      );
      runStart = -1;
      runChunks = new Set();
    };
    for (let r = 0; r < totalRows; r++) {
      const localStart = r * cols;
      const localEnd = Math.min(rangeCount, localStart + cols);
      const start = rangeStart + localStart;
      const end = rangeStart + localEnd;
      const tiles: Array<{ item: FeedItem; left: number; width: number }> = [];
      const missing = new Set<number>();
      for (let idx = start; idx < end; idx++) {
        const c = Math.floor(idx / FEED_CHUNK_SIZE);
        const list = unit.chunks.get(c);
        if (!list) {
          missing.add(c);
          continue;
        }
        const item = list[idx - c * FEED_CHUNK_SIZE];
        if (item) tiles.push({ item, left: (idx - start) * (tileSize + gap), width: tileSize });
      }
      if (tiles.length === 0 && missing.size > 0) {
        if (runStart < 0) runStart = r;
        for (const c of missing) runChunks.add(c);
        continue;
      }
      flush(r);
      if (tiles.length === 0 && missing.size === 0) continue;
      addRow({
        kind: 'tiles',
        top: nextTop(),
        height: tileSize,
        groupKey,
        ...(subKey !== undefined ? { subKey } : {}),
        tiles,
        ...(missing.size > 0 ? { chunkIndexes: [...missing].sort((x, y) => x - y) } : {}),
      });
    }
    flush(totalRows);
  }

  /** Justified layout per loaded chunk slice over `[rangeStart, rangeEnd)`; missing chunks become placeholders. */
  function layoutRatioRange(
    groupKey: string,
    subKey: string | undefined,
    unit: UnitData,
    rangeStart: number,
    rangeEnd: number
  ) {
    if (rangeEnd <= rangeStart) return;
    const firstChunk = Math.floor(rangeStart / FEED_CHUNK_SIZE);
    const lastChunk = Math.floor((rangeEnd - 1) / FEED_CHUNK_SIZE);
    let runItems = 0;
    let runChunks: number[] = [];
    const flush = () => {
      if (runChunks.length === 0) return;
      addPlaceholder(groupKey, subKey, placeholderHeight(runItems), runChunks, runItems);
      runItems = 0;
      runChunks = [];
    };
    for (let c = firstChunk; c <= lastChunk; c++) {
      const sliceStart = Math.max(rangeStart, c * FEED_CHUNK_SIZE) - c * FEED_CHUNK_SIZE;
      const sliceEnd = Math.min(rangeEnd, (c + 1) * FEED_CHUNK_SIZE) - c * FEED_CHUNK_SIZE;
      const sliceLen = sliceEnd - sliceStart;
      if (sliceLen <= 0) continue;
      const list = unit.chunks.get(c);
      if (!list) {
        runItems += sliceLen;
        runChunks.push(c);
        continue;
      }
      flush();
      const slice =
        sliceStart === 0 && sliceEnd >= list.length ? list : list.slice(sliceStart, sliceEnd);
      if (slice.length > 0) layoutTileRun(slice, groupKey, subKey);
    }
    flush();
  }

  /** Places own + share segment bars and ranges from hub summary segments before chunks arrive. */
  function layoutSegmentedUnit(
    groupKey: string,
    subKey: string | undefined,
    u: UnitData
  ) {
    let offset = 0;
    for (const seg of u.segments ?? []) {
      if (seg.count <= 0) continue;
      const segStart = offset;
      const segEnd = offset + seg.count;
      offset = segEnd;

      if (seg.share || seg.key !== 'own') {
        const rootFolderId = seg.share?.rootFolderId ?? seg.key;
        const rootName = seg.share?.rootName ?? '';
        const ownerName = seg.share?.ownerName ?? '';
        const key = shareKey(groupKey, subKey, rootFolderId);
        const collapsed = collapsedShares.has(key);

        addRow({
          kind: 'share',
          top: nextTop(),
          height: SHARE_HEIGHT,
          groupKey,
          ...(subKey !== undefined ? { subKey } : {}),
          count: seg.count,
          share: {
            rootFolderId,
            rootName,
            ownerName,
            count: seg.count,
            collapsed,
            key,
          },
        });

        if (collapsed) continue;
      }

      if (aspectMode === 'square') layoutSquareRange(groupKey, subKey, u, segStart, segEnd);
      else layoutRatioRange(groupKey, subKey, u, segStart, segEnd);
    }
  }

  function layoutUnitContent(
    groupKey: string,
    subKey: string | undefined,
    groupCount: number,
    unit: UnitData | undefined
  ) {
    const u: UnitData = unit ?? { count: groupCount, chunks: new Map() };
    if (u.count <= 0) return;

    if (u.segments && u.segments.length > 0) {
      layoutSegmentedUnit(groupKey, subKey, u);
      return;
    }

    let hasShared = false;
    for (const list of u.chunks.values()) {
      if (list.some((it) => it.share !== null && it.share !== undefined)) {
        hasShared = true;
        break;
      }
    }

    if (!hasShared) {
      if (aspectMode === 'square') layoutSquareRange(groupKey, subKey, u, 0, u.count);
      else layoutRatioRange(groupKey, subKey, u, 0, u.count);
      return;
    }

    // Shared items present (own/shared split by loaded items, C1 limitation): compact
    // layout of what is loaded, placeholders of missing chunks at the end.
    const unitItems: FeedItem[] = [];
    const missingChunks: number[] = [];
    let missingItems = 0;
    const nChunks = Math.ceil(u.count / FEED_CHUNK_SIZE);
    for (let c = 0; c < nChunks; c++) {
      const list = u.chunks.get(c);
      if (list) unitItems.push(...list);
      else {
        missingChunks.push(c);
        missingItems += chunkLen(u.count, c);
      }
    }
    layoutSplitItems(groupKey, subKey, unitItems);
    if (missingChunks.length > 0) {
      addPlaceholder(groupKey, subKey, placeholderHeight(missingItems), missingChunks, missingItems);
    }
  }

  function layoutSplitItems(
    groupKey: string,
    subKey: string | undefined,
    unitItems: FeedItem[]
  ) {
    const ownItems: FeedItem[] = [];
    const sharedItems: FeedItem[] = [];
    for (const item of unitItems) {
      if (item.share !== null && item.share !== undefined) {
        sharedItems.push(item);
      } else {
        ownItems.push(item);
      }
    }

    if (ownItems.length > 0) {
      layoutTileRun(ownItems, groupKey, subKey);
    }

    if (sharedItems.length > 0) {
      const sharedByRoot = new Map<string, FeedItem[]>();
      for (const item of sharedItems) {
        const rootId = item.share?.rootFolderId ?? '';
        let list = sharedByRoot.get(rootId);
        if (!list) {
          list = [];
          sharedByRoot.set(rootId, list);
        }
        list.push(item);
      }

      for (const [rootFolderId, rootItems] of sharedByRoot.entries()) {
        const firstShare = rootItems[0]?.share;
        const rootName = firstShare?.rootName ?? '';
        const ownerName = firstShare?.ownerName ?? '';
        const key = shareKey(groupKey, subKey, rootFolderId);
        const collapsed = collapsedShares.has(key);

        addRow({
          kind: 'share',
          top: nextTop(),
          height: SHARE_HEIGHT,
          groupKey,
          ...(subKey !== undefined ? { subKey } : {}),
          count: rootItems.length,
          share: {
            rootFolderId,
            rootName,
            ownerName,
            count: rootItems.length,
            collapsed,
            key,
          },
        });

        if (!collapsed && rootItems.length > 0) {
          layoutTileRun(rootItems, groupKey, subKey);
        }
      }
    }
  }

  for (const group of input.groups) {
    const h1Top = nextTop();
    groupTops.set(group.key, h1Top);
    const h1Row: Row = {
      kind: 'h1',
      top: h1Top,
      height: H1_HEIGHT,
      groupKey: group.key,
      title: group.title,
      count: group.count,
    };
    if (input.overlayH1) {
      rows.push(h1Row);
    } else {
      addRow(h1Row);
    }

    if (group.subs && group.subs.length > 0) {
      for (const sub of group.subs) {
        const subKeyStr = `${group.key}|${sub.key}`;
        const h2Top = nextTop();
        groupTops.set(subKeyStr, h2Top);
        addRow({
          kind: 'h2',
          top: h2Top,
          height: H2_HEIGHT,
          groupKey: group.key,
          subKey: sub.key,
          title: sub.title,
          count: sub.count,
        });
        layoutUnitContent(group.key, sub.key, sub.count, input.units.get(subKeyStr));
      }
    } else {
      layoutUnitContent(group.key, undefined, group.count, input.units.get(group.key));
    }
  }

  const lastRow = rows[rows.length - 1];
  const totalHeight = lastRow ? lastRow.top + lastRow.height : 0;

  return {
    rows,
    totalHeight,
    groupTops,
  };
}

export function visibleRows(
  rows: Row[],
  scrollTop: number,
  viewport: number,
  overscan = 600
): Row[] {
  if (rows.length === 0) return [];

  const lo = scrollTop - overscan;
  const hi = scrollTop + viewport + overscan;

  let low = 0;
  let high = rows.length - 1;
  let firstIdx = rows.length;

  while (low <= high) {
    const mid = (low + high) >> 1;
    const midRow = rows[mid];
    if (midRow && midRow.top + midRow.height >= lo) {
      firstIdx = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }

  let endIdx = firstIdx;
  while (endIdx < rows.length && (rows[endIdx]?.top ?? Infinity) <= hi) {
    endIdx++;
  }

  if (firstIdx >= endIdx) return [];
  return rows.slice(firstIdx, endIdx);
}

export type Anchor = {
  fileId: string;
  groupKey: string;
  subKey?: string;
  delta: number;
  localTakenAt: string | null;
  /** Item offset within the unit when anchored on a placeholder row (fileId is empty). */
  unitIndex?: number;
  /** Fractional vertical position inside the anchored placeholder row (0..1). */
  placeholderFrac?: number;
  /** First and last chunk index covered by the anchored placeholder row. */
  placeholderRange?: [number, number];
  /** Total item count covered by the anchored placeholder row. */
  placeholderSpan?: number;
};

export function anchorAt(
  rows: Row[],
  scrollTop: number,
  stickyOffset: number
): Anchor | null {
  const line = scrollTop + stickyOffset;
  for (const row of rows) {
    if (row.top + row.height <= line) continue;
    if (row.kind === 'tiles') {
      const tile = row.tiles?.[0];
      if (tile) {
        return {
          fileId: tile.item.fileId,
          groupKey: row.groupKey,
          ...(row.subKey !== undefined ? { subKey: row.subKey } : {}),
          delta: row.top - line,
          localTakenAt: tile.item.localTakenAt,
        };
      }
    } else if (row.kind === 'placeholder') {
      const chunks = row.chunkIndexes ?? [];
      const firstChunk = chunks[0] ?? 0;
      const lastChunk = chunks.length > 0 ? chunks[chunks.length - 1]! : firstChunk;
      const spanItems = row.count ?? Math.max(1, (lastChunk - firstChunk + 1) * FEED_CHUNK_SIZE);
      const frac = row.height > 0 ? Math.min(1, Math.max(0, (line - row.top) / row.height)) : 0;
      const unitIndex = firstChunk * FEED_CHUNK_SIZE + Math.floor(frac * spanItems);
      return {
        fileId: '',
        groupKey: row.groupKey,
        ...(row.subKey !== undefined ? { subKey: row.subKey } : {}),
        delta: row.top - line,
        localTakenAt: null,
        unitIndex,
        placeholderFrac: frac,
        placeholderRange: [firstChunk, lastChunk],
        placeholderSpan: spanItems,
      };
    }
  }
  return null;
}

export function restoreAnchor(
  rows: Row[],
  anchor: {
    fileId: string;
    groupKey?: string;
    subKey?: string;
    delta: number;
    localTakenAt?: string | null;
    unitIndex?: number;
    placeholderFrac?: number;
    placeholderRange?: [number, number];
    placeholderSpan?: number;
  },
  items: FeedItem[],
  stickyOffset: number
): number {
  if (anchor.fileId === '' && anchor.unitIndex !== undefined && anchor.groupKey !== undefined) {
    const targetIdx = anchor.unitIndex;
    const exactIdx =
      anchor.placeholderRange !== undefined &&
      anchor.placeholderFrac !== undefined &&
      anchor.placeholderSpan !== undefined
        ? anchor.placeholderRange[0] * FEED_CHUNK_SIZE + anchor.placeholderFrac * anchor.placeholderSpan
        : targetIdx;
    const targetChunk = Math.floor(targetIdx / FEED_CHUNK_SIZE);
    let unitStartTop = Infinity;
    let unitEndBottom = -Infinity;
    let lastTileRow: Row | null = null;
    const unitRows: Row[] = [];

    for (const row of rows) {
      if (row.groupKey !== anchor.groupKey || row.subKey !== anchor.subKey) continue;
      if (row.kind !== 'tiles' && row.kind !== 'placeholder') continue;
      unitRows.push(row);
      if (row.top < unitStartTop) unitStartTop = row.top;
      if (row.top + row.height > unitEndBottom) unitEndBottom = row.top + row.height;
      if (row.kind === 'tiles') lastTileRow = row;
      // Exact match: the same placeholder span still exists (e.g. a chunk above shifted it).
      if (row.kind === 'placeholder' && anchor.placeholderRange && row.chunkIndexes && row.chunkIndexes.length > 0) {
        const c0 = row.chunkIndexes[0]!;
        const c1 = row.chunkIndexes[row.chunkIndexes.length - 1]!;
        if (c0 === anchor.placeholderRange[0] && c1 === anchor.placeholderRange[1]) {
          return Math.max(0, row.top - anchor.delta - stickyOffset);
        }
      }
    }

    // If the target chunk is still inside a (possibly split) placeholder, interpolate within THAT placeholder.
    for (const row of unitRows) {
      if (row.kind !== 'placeholder' || !row.chunkIndexes || row.chunkIndexes.length === 0) continue;
      if (row.chunkIndexes.includes(targetChunk)) {
        const c0 = row.chunkIndexes[0]!;
        const c1 = row.chunkIndexes[row.chunkIndexes.length - 1]!;
        const spanItems = row.count ?? Math.max(1, (c1 - c0 + 1) * FEED_CHUNK_SIZE);
        const localFrac = Math.min(1, Math.max(0, (exactIdx - c0 * FEED_CHUNK_SIZE) / spanItems));
        return Math.max(0, row.top + localFrac * row.height - stickyOffset);
      }
    }

    // Otherwise the target chunk has loaded into tiles rows; walk unit rows to locate targetIdx.
    let idx = 0;
    for (const row of unitRows) {
      if (row.kind === 'placeholder' && row.chunkIndexes && row.chunkIndexes.length > 0) {
        const c1 = row.chunkIndexes[row.chunkIndexes.length - 1]!;
        idx = (c1 + 1) * FEED_CHUNK_SIZE;
        continue;
      }
      if (row.kind === 'tiles' && row.tiles && row.tiles.length > 0) {
        const len = row.tiles.length;
        if (targetIdx >= idx && targetIdx < idx + len) {
          const rowFrac = Math.min(1, Math.max(0, (exactIdx - idx) / len));
          return Math.max(0, row.top + rowFrac * row.height - stickyOffset);
        }
        idx += len;
      }
    }

    if (unitStartTop < Infinity && unitEndBottom >= unitStartTop) {
      if (anchor.placeholderRange && anchor.placeholderRange[0] === 0) {
        const frac = anchor.placeholderFrac ?? 0;
        return Math.max(0, unitStartTop + frac * (unitEndBottom - unitStartTop) - stickyOffset);
      }
      if (lastTileRow) {
        return Math.max(0, lastTileRow.top - stickyOffset);
      }
    }
    return 0;
  }

  // A file can repeat in several groups (album level): prefer the copy in the
  // anchor's own group/sub, then the same group, then any copy.
  const matchers: Array<(r: Row) => boolean> = [];
  if (anchor.groupKey !== undefined) {
    matchers.push((r) => r.groupKey === anchor.groupKey && r.subKey === anchor.subKey);
    matchers.push((r) => r.groupKey === anchor.groupKey);
  }
  matchers.push(() => true);
  for (const match of matchers) {
    for (const row of rows) {
      if (
        row.kind === 'tiles' &&
        match(row) &&
        row.tiles?.some((t) => t.item.fileId === anchor.fileId)
      ) {
        return Math.max(0, row.top - anchor.delta - stickyOffset);
      }
    }
  }

  let targetDateStr = anchor.localTakenAt;
  if (targetDateStr == null) {
    const foundItem = items.find((i) => i.fileId === anchor.fileId);
    targetDateStr = foundItem?.localTakenAt ?? null;
  }

  if (targetDateStr == null) {
    return 0;
  }

  const targetTime = Date.parse(targetDateStr);
  if (Number.isNaN(targetTime)) {
    return 0;
  }

  let bestRow: Row | null = null;
  let minDiff = Infinity;

  for (const row of rows) {
    if (row.kind !== 'tiles' || !row.tiles) continue;
    for (const tile of row.tiles) {
      const tileDate = tile.item.localTakenAt;
      if (tileDate == null) continue;
      const tileTime = Date.parse(tileDate);
      if (Number.isNaN(tileTime)) continue;
      const diff = Math.abs(tileTime - targetTime);
      if (diff < minDiff) {
        minDiff = diff;
        bestRow = row;
      }
    }
  }

  if (!bestRow) {
    return 0;
  }

  return Math.max(0, bestRow.top - anchor.delta - stickyOffset);
}
