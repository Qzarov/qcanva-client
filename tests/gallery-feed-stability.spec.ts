/**
 * Unified gallery feed stability test (390×844, square tiles mode):
 * 10,000 own Q Space photos + 20,000 Yandex Disk photos spread over 3 years,
 * with every API and thumbnail response delayed by 300 ms.
 *
 * Opens the gallery through `/dashboard?activity=gallery`, which mounts
 * `DrivePhotos` directly without requiring `VITE_PHOTOS_ENABLED` or changing
 * `playwright.config.ts`. All hub endpoints are mocked via `page.route`.
 */

import { expect, test, type Page, type Route } from '@playwright/test';

const VIEWPORT = { width: 390, height: 844 } as const;
const API_DELAY_MS = 300;
const SCROLL_IDLE_SETTLE_MS = 120; // > PhotosFeed.vue SCROLL_IDLE_DEBOUNCE_MS (80 ms)
const OWN_TOTAL = 10_000;
const YANDEX_TOTAL = 20_000;
const MONTHS_COUNT = 36; // 2026-12 down to 2024-01 (~3 years)
const DEFAULT_CHUNK_LIMIT = 200;

// Tiny 2×2 PNG returned for every mocked thumbnail after API_DELAY_MS.
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR4nGP4z8DwnwEIGBkZGRkZAQAkCwQBXV2gvQAAAABJRU5ErkJggg==',
  'base64',
);

// Varied aspect ratios to exercise metadata diversity even in square mode.
const DIMENSIONS: ReadonlyArray<readonly [number, number]> = [
  [4000, 3000],
  [3000, 4000],
  [1920, 1080],
  [1080, 1920],
  [2048, 2048],
  [4032, 2268],
  [2400, 3600],
  [3840, 2160],
];

interface MonthBucket {
  key: string;
  year: number;
  month: number;
  ownCount: number;
  yandexCount: number;
}

function buildMonthBuckets(): MonthBucket[] {
  const baseOwn = Math.floor(OWN_TOTAL / MONTHS_COUNT);
  const remOwn = OWN_TOTAL - baseOwn * MONTHS_COUNT;
  const baseYandex = Math.floor(YANDEX_TOTAL / MONTHS_COUNT);
  const remYandex = YANDEX_TOTAL - baseYandex * MONTHS_COUNT;

  const buckets: MonthBucket[] = [];
  for (let i = 0; i < MONTHS_COUNT; i++) {
    const totalMonths = 2026 * 12 + 11 - i; // 2026-12 descending
    const year = Math.floor(totalMonths / 12);
    const month = (totalMonths % 12) + 1;
    const key = `${year}-${String(month).padStart(2, '0')}`;
    buckets.push({
      key,
      year,
      month,
      ownCount: baseOwn + (i < remOwn ? 1 : 0),
      yandexCount: baseYandex + (i < remYandex ? 1 : 0),
    });
  }
  return buckets;
}

const MONTH_BUCKETS = buildMonthBuckets();
const MONTH_BY_KEY = new Map(MONTH_BUCKETS.map((b) => [b.key, b]));

function encodeOffsetCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ o: Math.max(0, Math.floor(offset)) }), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function decodeOffsetCursor(cursor: string | null): number {
  if (!cursor) return 0;
  try {
    const padded = cursor.replace(/-/g, '+').replace(/_/g, '/');
    const parsed = JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as { o?: unknown };
    return typeof parsed.o === 'number' && Number.isFinite(parsed.o) ? Math.max(0, Math.floor(parsed.o)) : 0;
  } catch {
    return 0;
  }
}

function bucketCountForSources(bucket: MonthBucket, sources: Set<string>): number {
  let count = 0;
  if (sources.has('qspace')) count += bucket.ownCount;
  if (sources.has('yandex')) count += bucket.yandexCount;
  return count;
}

/**
 * Deterministically picks whether slot `index` in a unified month is `qspace`
 * or `yandex` (interleaving ~1 own : 2 yandex across the whole month).
 */
function slotSource(bucket: MonthBucket, index: number, sources: Set<string>): { source: 'qspace' | 'yandex'; localIndex: number } {
  const hasOwn = sources.has('qspace');
  const hasYandex = sources.has('yandex');
  if (hasOwn && !hasYandex) return { source: 'qspace', localIndex: index };
  if (!hasOwn && hasYandex) return { source: 'yandex', localIndex: index };

  const total = bucket.ownCount + bucket.yandexCount;
  // Deterministic 1:2 interleave until either pool is exhausted.
  const triplet = Math.floor(index / 3);
  const rem = index % 3;
  const maxBalancedTriplets = Math.min(bucket.ownCount, Math.floor(bucket.yandexCount / 2));
  if (triplet < maxBalancedTriplets) {
    if (rem === 0) return { source: 'qspace', localIndex: triplet };
    return { source: 'yandex', localIndex: triplet * 2 + (rem - 1) };
  }
  const tailOffset = index - maxBalancedTriplets * 3;
  const ownRemaining = bucket.ownCount - maxBalancedTriplets;
  if (tailOffset < ownRemaining) {
    return { source: 'qspace', localIndex: maxBalancedTriplets + tailOffset };
  }
  const yandexIdx = Math.min(
    bucket.yandexCount - 1,
    maxBalancedTriplets * 2 + (tailOffset - ownRemaining),
  );
  return { source: 'yandex', localIndex: Math.min(total - 1, yandexIdx) };
}

function makeFeedItem(bucket: MonthBucket, index: number, sources: Set<string>) {
  const { source, localIndex } = slotSource(bucket, index, sources);
  const [width, height] = DIMENSIONS[(index + bucket.month) % DIMENSIONS.length]!;
  const day = Math.max(1, 28 - (index % 28));
  const hour = (index * 7) % 24;
  const minute = (index * 13) % 60;
  const second = (index * 19) % 60;
  const takenAt = `${bucket.key}-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}.000Z`;

  if (source === 'yandex') {
    const path = `/Фото/${bucket.key}/Y_${String(localIndex).padStart(4, '0')}.jpg`;
    return {
      fileId: `yandex:${path}`,
      hash: `yh-${bucket.key}-${localIndex}`,
      name: `Y_${String(localIndex).padStart(4, '0')}.jpg`,
      mime: 'image/jpeg',
      kind: 'photo' as const,
      processed: true,
      takenAt,
      localTakenAt: takenAt,
      uploadedAt: takenAt,
      modifiedAt: takenAt,
      dateSource: 'exif' as const,
      width,
      height,
      durationSec: null,
      bytes: 1_800_000 + (localIndex % 500) * 1024,
      folderId: null,
      favorite: false,
      albumIds: [],
      thumbhash: null,
      share: null,
      source: 'yandex' as const,
      previewSrc: `/api/yandex-disk/thumb?path=${encodeURIComponent(path)}&size=M&t=stable-ytok`,
    };
  }

  const hash = `qh-${bucket.key}-${localIndex}`;
  return {
    fileId: `q-${bucket.key}-${localIndex}`,
    hash,
    name: `IMG_${String(localIndex).padStart(4, '0')}.jpg`,
    mime: 'image/jpeg',
    kind: 'photo' as const,
    processed: true,
    takenAt,
    localTakenAt: takenAt,
    uploadedAt: takenAt,
    modifiedAt: takenAt,
    dateSource: 'exif' as const,
    width,
    height,
    durationSec: null,
    bytes: 1_500_000 + (localIndex % 400) * 1024,
    folderId: 'folder-a',
    favorite: false,
    albumIds: [],
    thumbhash: null,
    share: null,
    source: 'qspace' as const,
    thumbUrl: `/api/media/${encodeURIComponent(hash)}/rendition?size=thumbnail&t=stable-qtok`,
  };
}

function parseSourcesParam(raw: string | null): Set<string> {
  if (!raw) return new Set(['qspace']);
  const parsed = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parsed.length > 0 ? new Set(parsed) : new Set(['qspace']);
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface MockTracker {
  unifiedSummaryServed: boolean;
  itemsRequestsCount: number;
  hasPendingItems: () => boolean;
  waitForPendingItems: () => Promise<void>;
}

async function setupGalleryMock(page: Page): Promise<MockTracker> {
  let pendingItems = 0;
  let itemsIdleResolvers: Array<() => void> = [];

  const tracker: MockTracker = {
    unifiedSummaryServed: false,
    itemsRequestsCount: 0,
    hasPendingItems: () => pendingItems > 0,
    waitForPendingItems: async () => {
      if (pendingItems === 0) return;
      await new Promise<void>((resolve) => {
        itemsIdleResolvers.push(resolve);
      });
    },
  };

  const notifyIfItemsIdle = () => {
    if (pendingItems === 0 && itemsIdleResolvers.length > 0) {
      const resolvers = itemsIdleResolvers;
      itemsIdleResolvers = [];
      for (const resolve of resolvers) resolve();
    }
  };

  await page.addInitScript(() => {
    localStorage.setItem('qcanva:theme:v1', 'light');
    localStorage.setItem('token', 'gallery-stability-token');
    localStorage.setItem('userRole', 'user');
    localStorage.setItem(
      'currentUser',
      JSON.stringify({ id: 'user-1', email: 'me@example.com', name: 'Me', role: 'user' }),
    );
    localStorage.setItem('qspace:galleryAspectMode', 'square');
  });

  await page.route(/^https?:\/\/(?:localhost:3001|127\.0\.0\.1:4175)\/api\//, async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api/, '');
    const isItemsReq = path === '/photos/feed/items';

    if (isItemsReq) {
      pendingItems += 1;
      tracker.itemsRequestsCount += 1;
    }

    try {
      await delay(API_DELAY_MS);

      const safeFulfill = async (options: Parameters<Route['fulfill']>[0]) => {
        try {
          await route.fulfill(options);
        } catch {
          // Request may have been aborted (e.g. thumbScheduler cancelling off-screen <img>) or page closed.
        }
      };
      const json = (body: unknown, status = 200) => safeFulfill({ status, json: body });

      if (path === '/auth/me') {
        return await json({ id: 'user-1', email: 'me@example.com', name: 'Me', role: 'user' });
      }
      if (path === '/integrations/yandex') {
        return await json({
          enabled: true,
          connected: true,
          reconnectRequired: false,
          login: 'testuser',
          displayName: 'Test User',
          email: 'test@yandex.ru',
          avatarUrl: null,
        });
      }
      if (path === '/photos/feed/summary') {
        const sources = parseSourcesParam(url.searchParams.get('sources'));
        const filter = url.searchParams.get('filter') ?? 'all';
        const groups =
          filter === 'video' || filter === 'fav'
            ? []
            : MONTH_BUCKETS.map((bucket) => ({
                key: bucket.key,
                count: bucketCountForSources(bucket, sources),
              })).filter((g) => g.count > 0);
        if (filter === 'all' && sources.has('qspace') && sources.has('yandex')) {
          tracker.unifiedSummaryServed = true;
        }
        return await json({
          groups,
          yandex: {
            state: 'ready',
            indexed: YANDEX_TOTAL,
            lastFullAt: '2026-12-12T10:00:00.000Z',
          },
        });
      }
      if (path === '/photos/feed/items') {
        const sources = parseSourcesParam(url.searchParams.get('sources'));
        const groupKey = url.searchParams.get('group') ?? '';
        const bucket = MONTH_BY_KEY.get(groupKey);
        if (!bucket) {
          return await json({ items: [], nextCursor: null });
        }
        const total = bucketCountForSources(bucket, sources);
        const offset = decodeOffsetCursor(url.searchParams.get('cursor'));
        const rawLimit = Number(url.searchParams.get('limit'));
        const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(500, Math.floor(rawLimit)) : DEFAULT_CHUNK_LIMIT;
        const end = Math.min(total, offset + limit);
        const items = [];
        for (let idx = offset; idx < end; idx++) {
          items.push(makeFeedItem(bucket, idx, sources));
        }
        const nextCursor = end < total ? encodeOffsetCursor(end) : null;
        return await json({ items, nextCursor });
      }
      if (path === '/media/tokens' && req.method() === 'POST') {
        const body = (req.postDataJSON() ?? {}) as { hashes?: string[] };
        const tokens: Record<string, string> = {};
        for (const h of body.hashes ?? []) tokens[h] = `tok-${h}`;
        return await json({
          tokens,
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        });
      }
      if (
        /^\/media\/[^/]+\/rendition$/.test(path) ||
        path === '/yandex-disk/thumb' ||
        path === '/yandex-disk/preview'
      ) {
        return await safeFulfill({
          status: 200,
          contentType: 'image/png',
          body: TINY_PNG,
        });
      }
      if (path === '/photos/albums') return await json({ albums: [] });
      if (path.startsWith('/me/preferences/')) {
        return await json(req.method() === 'PUT' ? {} : { value: null });
      }
      if (path === '/spaces') return await json({ spaces: [] });
      if (path === '/canvas') return await json({ own: [], shared: [], public: [], welcome: null });
      if (path === '/resource-folders') return await json({ own: [], shared: [] });
      if (path === '/text-documents' || path === '/text-documents/public' || path === '/html-documents/public') {
        return await json({ documents: [] });
      }
      if (path === '/html-documents') return await json({ groups: [], documents: [] });
      if (path === '/interactive-templates') return await json({ templates: [] });
      if (path === '/access-requests/incoming') return await json([]);
      if (path === '/tags') return await json({ tags: [] });
      if (path.startsWith('/recent-resources')) return await json([]);
      if (path === '/drive/trash') return await json({ items: [], nextCursor: null });
      if (path === '/drive/folders/root/items') return await json({ items: [], nextCursor: null });
      if (path === '/yandex-disk/items') {
        return await json({
          item: { path: '/', name: 'disk', type: 'dir' },
          items: [],
          total: 0,
          offset: 0,
          limit: 200,
        });
      }
      if (path === '/drive/safety' || path === '/drive/devices') return await json({}, 404);
      return await json({});
    } finally {
      if (isItemsReq) {
        pendingItems = Math.max(0, pendingItems - 1);
        notifyIfItemsIdle();
      }
    }
  });

  return tracker;
}

async function waitTwoFrames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

interface TileSnapshot {
  id: string;
  top: number;
  left: number;
}

async function readVisibleTilePositions(page: Page): Promise<TileSnapshot[]> {
  return page.evaluate(() => {
    const scroller = document.querySelector<HTMLElement>('[data-testid="photos-feed"] .pf-scroller');
    if (!scroller) return [];
    const scrollerRect = scroller.getBoundingClientRect();
    const scrollTop = scroller.scrollTop;
    const scrollLeft = scroller.scrollLeft;
    const tiles = scroller.querySelectorAll<HTMLElement>('[data-file-id]');
    const result: Array<{ id: string; top: number; left: number }> = [];
    for (const el of tiles) {
      const id = el.getAttribute('data-file-id');
      if (!id) continue;
      const rect = el.getBoundingClientRect();
      // Snap to Blink LayoutUnit (1/64 px) to avoid IEEE-754 noise while keeping 0 px tolerance.
      const top = Math.round((rect.top - scrollerRect.top + scrollTop) * 64) / 64;
      const left = Math.round((rect.left - scrollerRect.left + scrollLeft) * 64) / 64;
      result.push({ id, top, left });
    }
    return result;
  });
}

async function countVisibleSkeletons(page: Page): Promise<number> {
  return page.evaluate(() => {
    const scroller = document.querySelector<HTMLElement>('[data-testid="photos-feed"] .pf-scroller');
    if (!scroller) return -1;
    const sr = scroller.getBoundingClientRect();
    let count = 0;
    for (const el of scroller.querySelectorAll<HTMLElement>('.pf-skeleton')) {
      const r = el.getBoundingClientRect();
      if (
        r.width > 0 &&
        r.height > 0 &&
        r.bottom > sr.top &&
        r.top < sr.bottom &&
        r.right > sr.left &&
        r.left < sr.right
      ) {
        count += 1;
      }
    }
    return count;
  });
}

test('tiles never move once visible', async ({ page }) => {
  test.setTimeout(120_000);

  await page.setViewportSize(VIEWPORT);
  const tracker = await setupGalleryMock(page);

  await page.goto('/dashboard?activity=gallery');

  const feed = page.locator('[data-testid="photos-feed"]');
  const scroller = feed.locator('.pf-scroller');
  await expect(scroller).toBeVisible({ timeout: 15_000 });

  // Wait until Yandex status resolved and the unified qspace+yandex feed is active and rendered.
  await expect.poll(() => tracker.unifiedSummaryServed, { timeout: 15_000 }).toBe(true);
  await expect(scroller.locator('[data-file-id^="yandex:"]').first()).toBeVisible({ timeout: 15_000 });
  await tracker.waitForPendingItems();
  await waitTwoFrames(page);

  const seen = new Map<string, { top: number; left: number }>();
  let yandexSeen = 0;
  let ownSeen = 0;

  const sampleAndAssert = async (phase: string) => {
    const tiles = await readVisibleTilePositions(page);
    for (const tile of tiles) {
      const prev = seen.get(tile.id);
      if (prev) {
        expect(
          { top: tile.top, left: tile.left },
          `tile ${tile.id} moved during ${phase}: was (${prev.left}, ${prev.top}), now (${tile.left}, ${tile.top})`,
        ).toEqual(prev);
      } else {
        seen.set(tile.id, { top: tile.top, left: tile.left });
        if (tile.id.startsWith('yandex:')) yandexSeen += 1;
        else ownSeen += 1;
      }
    }
  };

  await sampleAndAssert('initial');
  expect(
    await countVisibleSkeletons(page),
    'visible .pf-skeleton placeholder remained in viewport after initial load',
  ).toBe(0);

  const stepPx = Math.round(VIEWPORT.height / 3);
  const downSteps = 50 * 3;
  const upSteps = 10 * 3;
  let maxScrollReached = 0;

  const scrollStep = async (delta: number, label: string) => {
    const currentTop = await scroller.evaluate((el, d) => {
      const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
      const next = Math.max(0, Math.min(maxTop, Math.round(el.scrollTop + d)));
      el.scrollTop = next;
      return el.scrollTop;
    }, delta);
    if (currentTop > maxScrollReached) maxScrollReached = currentTop;

    await waitTwoFrames(page);
    await sampleAndAssert(`${label}:before-load`);

    // Wait past PhotosFeed's 80 ms scroll-idle debounce before checking pending chunk requests.
    await page.waitForTimeout(SCROLL_IDLE_SETTLE_MS);
    while (tracker.hasPendingItems()) {
      await tracker.waitForPendingItems();
      await waitTwoFrames(page);
      await sampleAndAssert(`${label}:after-load`);
    }

    await waitTwoFrames(page);
    await sampleAndAssert(`${label}:settled`);
    expect(
      await countVisibleSkeletons(page),
      `visible .pf-skeleton placeholder remained in viewport after ${label}`,
    ).toBe(0);
  };

  for (let i = 1; i <= downSteps; i++) {
    await scrollStep(stepPx, `down-${i}`);
  }
  for (let i = 1; i <= upSteps; i++) {
    await scrollStep(-stepPx, `up-${i}`);
  }

  expect(maxScrollReached).toBeGreaterThanOrEqual(45 * VIEWPORT.height);
  expect(tracker.itemsRequestsCount).toBeGreaterThan(1);
  expect(seen.size).toBeGreaterThan(100);
  expect(ownSeen).toBeGreaterThan(0);
  expect(yandexSeen).toBeGreaterThan(0);
});
