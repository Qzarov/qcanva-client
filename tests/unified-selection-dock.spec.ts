/**
 * Unified horizontal selection dock E2E verification across "Файлы" (Explorer)
 * and "Галерея" (Gallery): identical bottom-center placement over active
 * workspace column, zero layout shift on multi-select, ПКМ spring pulse without
 * teleporting, origin-aware album popover in both modes, light/dark themes,
 * narrow desktop icon-only adaptation, and 390px mobile thumb-zone parity.
 */

import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { PNG, serveDashboard } from './support/fake-dashboard-server';

test.use({
  channel: '',
  launchOptions: {
    args: ['--js-flags=--max-old-space-size=1024'],
  },
});

const SHOT_DIR = process.env.SHOT_DIR || '';

async function maybeShot(page: Page, name: string): Promise<void> {
  if (!SHOT_DIR) return;
  await mkdir(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, name) });
}

const PHOTO_COLORS = ['#1d4d3e', '#26466d', '#6d3b26', '#4a3568', '#2d5c48', '#5c4b2d'];

function makePhotoSvg(index: number): Buffer {
  const c1 = PHOTO_COLORS[index % PHOTO_COLORS.length]!;
  const c2 = PHOTO_COLORS[(index + 2) % PHOTO_COLORS.length]!;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs>
      <rect width="400" height="300" fill="url(#g)"/>
      <circle cx="${120 + (index % 4) * 50}" cy="110" r="46" fill="rgba(255,255,255,0.2)"/>
      <path d="M0 240 L110 150 L220 220 L310 135 L400 210 L400 300 L0 300 Z" fill="rgba(0,0,0,0.28)"/>
    </svg>`,
    'utf8',
  );
}

async function mockGalleryEndpoints(page: Page): Promise<void> {
  const nowIso = '2026-12-18T12:00:00.000Z';
  const items = Array.from({ length: 12 }, (_, i) => {
    const hash = `photo-hash-${i + 1}`;
    return {
      fileId: `photo-${i + 1}`,
      hash,
      name: `IMG_${1000 + i}.jpg`,
      mime: 'image/jpeg',
      kind: 'photo' as const,
      processed: true,
      takenAt: nowIso,
      localTakenAt: nowIso,
      uploadedAt: nowIso,
      modifiedAt: nowIso,
      dateSource: 'exif' as const,
      width: i % 2 === 0 ? 1600 : 1200,
      height: i % 2 === 0 ? 1200 : 1600,
      durationSec: null,
      bytes: 1_500_000 + i * 100_000,
      folderId: 'folder-a',
      favorite: i === 0,
      albumIds: ['alb-1'],
      thumbhash: null,
      share: null,
      source: 'qspace' as const,
      thumbUrl: `/api/media/${hash}/rendition?size=thumbnail&t=tok-${i + 1}`,
    };
  });

  await page.route(/\/api\/(photos|media|spaces)/, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname.replace(/^\/api/, '');
    if (/^\/media\/[^/]+\/rendition$/.test(p)) {
      const m = p.match(/photo-hash-(\d+)/);
      const idx = m ? Math.max(0, Number(m[1]) - 1) : 0;
      return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: makePhotoSvg(idx) });
    }
    if (p === '/media/tokens' && req.method() === 'POST') {
      const body = (req.postDataJSON() ?? {}) as { hashes?: string[] };
      const tokens: Record<string, string> = {};
      for (const h of body.hashes ?? []) tokens[h] = `tok-${h}`;
      return route.fulfill({
        status: 200,
        json: { tokens, expiresAt: new Date(Date.now() + 3_600_000).toISOString() },
      });
    }
    if (p.startsWith('/photos/thumb/') || p.startsWith('/photos/preview/')) {
      return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    }
    if (p === '/photos/feed/summary') {
      const filter = url.searchParams.get('filter') ?? 'all';
      return route.fulfill({
        status: 200,
        json: {
          groups: filter === 'all' ? [{ key: '2026-12', count: items.length }] : [],
          yandex: { state: 'ready', indexed: 0, lastFullAt: nowIso },
        },
      });
    }
    if (p === '/photos/feed/items') {
      const groupKey = url.searchParams.get('group') ?? '';
      return route.fulfill({
        status: 200,
        json: {
          items: groupKey === '2026-12' ? items : [],
          nextCursor: null,
        },
      });
    }
    if (p === '/photos/albums') {
      return route.fulfill({
        status: 200,
        json: {
          albums: [
            { id: 'alb-1', name: 'Отпуск 2026', itemCount: 4 },
            { id: 'alb-2', name: 'Семья', itemCount: 8 },
          ],
        },
      });
    }
    if (p === '/spaces') {
      return route.fulfill({
        status: 200,
        json: {
          spaces: [
            { id: 'alb-1', name: 'Отпуск 2026', role: 'owner', itemCount: 4 },
            { id: 'alb-2', name: 'Семья', role: 'owner', itemCount: 8 },
          ],
        },
      });
    }
    if (p === '/photos/people') {
      return route.fulfill({ status: 200, json: { people: [] } });
    }
    if (p === '/photos/tags') {
      return route.fulfill({ status: 200, json: { tags: [] } });
    }
    return route.fallback();
  });
}

test('Desktop Dark & Light: Files and Gallery share identical workspace-centered bottom dock, zero CLS, ПКМ pulse, and album popover', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('pageerror', (err) => consoleErrors.push(err.message));

  await page.setViewportSize({ width: 1440, height: 900 });
  await serveDashboard(page, { theme: 'dark' });
  await mockGalleryEndpoints(page);
  await page.addInitScript(() => {
    localStorage.setItem('qcanva:locale', 'ru');
    localStorage.setItem('qspace:sidebarCollapsed', '0');
  });

  await page.goto('/dashboard');
  await page.getByRole('treeitem', { name: 'Поездки' }).click();
  await page.waitForSelector('[data-dashboard-view="folder"] [data-select-key]', { timeout: 15000 });

  const cards = page.locator('[data-dashboard-view="folder"] [data-select-key]');
  const firstCardBefore = await cards.nth(0).boundingBox();
  expect(firstCardBefore).not.toBeNull();

  // Select 2 items in Files
  await cards.nth(0).click();
  await cards.nth(1).click({ modifiers: ['Control'] });

  const filesBar = page.locator('[data-floating-multiselect-bar]');
  await expect(filesBar).toBeVisible();
  await page.waitForTimeout(420); // wait for 230ms enter transition to finish cleanly

  // 1. ZERO layout shift: first card did not move vertically
  const firstCardAfter = await cards.nth(0).boundingBox();
  expect(Math.abs((firstCardAfter?.y ?? 0) - (firstCardBefore?.y ?? 0))).toBeLessThanOrEqual(1);

  // 2. Centered over .dashboard-central-shell (NOT 100vw/2)
  const shellBox = await page.locator('.dashboard-central-shell').boundingBox();
  const filesBarBox = await filesBar.boundingBox();
  expect(shellBox).not.toBeNull();
  expect(filesBarBox).not.toBeNull();
  const shellCenterX = shellBox!.x + shellBox!.width / 2;
  const filesBarCenterX = filesBarBox!.x + filesBarBox!.width / 2;
  expect(Math.abs(filesBarCenterX - shellCenterX)).toBeLessThanOrEqual(3);
  expect(Math.abs(filesBarCenterX - 720)).toBeGreaterThan(40); // sidebar open -> NOT 100vw center!

  // 3. Hover sliding pill activates over action button
  await filesBar.locator('[data-multiselect-action="share"]').hover();
  await expect(filesBar.locator('.fmb-hover-pill.is-visible')).toBeVisible();
  await maybeShot(page, '01-files-dark-desktop.png');

  // 4. Right-click selected item pulses bar WITHOUT moving it and without vertical menu
  await cards.nth(1).click({ button: 'right' });
  await expect(page.locator('[data-explorer-context-menu]')).toHaveCount(0);
  await expect(filesBar).toHaveClass(/is-pulsing/);
  await page.waitForTimeout(360);
  const filesBarAfterRmb = await filesBar.boundingBox();
  expect(Math.abs(filesBarAfterRmb!.x - filesBarBox!.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(filesBarAfterRmb!.y - filesBarBox!.y)).toBeLessThanOrEqual(2);

  // 5. Hovering "В альбом" opens album popover immediately ABOVE the dock (no click needed),
  //    and moving onto a sibling action closes it cleanly
  await filesBar.locator('[data-multiselect-action="album"]').hover();
  const filesAlbumMenu = page.locator('[data-multiselect-album-menu]');
  await expect(filesAlbumMenu).toBeVisible();
  await page.waitForTimeout(280);
  const albumMenuBox = await filesAlbumMenu.boundingBox();
  expect(albumMenuBox!.y + albumMenuBox!.height).toBeLessThanOrEqual(filesBarBox!.y);
  await maybeShot(page, '02-files-dark-album-popover.png');
  // Move into popover -> stays open
  await filesAlbumMenu.locator('[data-multiselect-album="alb-1"]').hover();
  await page.waitForTimeout(220);
  await expect(filesAlbumMenu).toBeVisible();
  // Move onto sibling button -> closes immediately
  await filesBar.locator('[data-multiselect-action="share"]').hover();
  await expect(filesAlbumMenu).toHaveCount(0);

  // 6. Switch to Gallery mode
  await page.goto('/dashboard?activity=gallery');
  await page.waitForSelector('[data-drive-photos] [data-file-id]', { timeout: 15000 });
  const tiles = page.locator('[data-drive-photos] [data-file-id]');
  await tiles.nth(0).click();
  await tiles.nth(1).click({ modifiers: ['Control'] });

  const galleryBar = page.locator('[data-floating-multiselect-bar][data-testid="gallery-multiselect-bar"]');
  await expect(galleryBar).toBeVisible();
  await page.waitForTimeout(420); // wait for 230ms enter transition to finish cleanly

  // 7. PIXEL-EXACT vertical & height parity between Files and Gallery!
  const dpMainBox = await page.locator('.dp-main').boundingBox();
  const galleryBarBox = await galleryBar.boundingBox();
  expect(dpMainBox).not.toBeNull();
  expect(galleryBarBox).not.toBeNull();

  const filesBottom = filesBarBox!.y + filesBarBox!.height;
  const galleryBottom = galleryBarBox!.y + galleryBarBox!.height;
  expect(Math.abs(galleryBottom - filesBottom)).toBeLessThanOrEqual(1.5);
  expect(Math.abs(galleryBarBox!.height - filesBarBox!.height)).toBeLessThanOrEqual(1.5);

  // Centered over .dp-main
  const dpMainCenterX = dpMainBox!.x + dpMainBox!.width / 2;
  const galleryBarCenterX = galleryBarBox!.x + galleryBarBox!.width / 2;
  expect(Math.abs(galleryBarCenterX - dpMainCenterX)).toBeLessThanOrEqual(3);

  await maybeShot(page, '03-gallery-dark-desktop.png');

  // 8. Gallery "В альбом" also opens the EXACT SAME inline popover immediately on hover (NOT modal backdrop!)
  await galleryBar.locator('[data-multiselect-action="album"]').hover();
  await expect(page.locator('[data-multiselect-album-menu]')).toBeVisible();
  await expect(page.locator('[data-multiselect-album="alb-1"]')).toBeVisible();
  await expect(page.locator('.dp-album-picker-backdrop')).toHaveCount(0);
  await page.waitForTimeout(280);
  await maybeShot(page, '04-gallery-dark-album-popover.png');
  await galleryBar.locator('[data-multiselect-action="share"]').hover();
  await expect(page.locator('[data-multiselect-album-menu]')).toHaveCount(0);
  await page.waitForTimeout(180);

  // 9. Switch to Light theme over photos & verify dark crisp button text
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
    document.documentElement.style.colorScheme = 'light';
    (document.activeElement as HTMLElement | null)?.blur?.();
  });
  await page.waitForTimeout(240);
  await galleryBar.locator('[data-multiselect-action="share"]').hover();
  await page.waitForTimeout(120);
  const lightBtnColor = await galleryBar.locator('[data-multiselect-action="move"]').evaluate(
    (el) => getComputedStyle(el).color,
  );
  expect(lightBtnColor).toBe('rgb(23, 32, 25)');
  await maybeShot(page, '05-gallery-light-desktop.png');

  // 10. Narrow desktop (900px with 264px sidebar -> 636px .dp-main) -> icon-only mode, zero clipping
  await page.setViewportSize({ width: 900, height: 800 });
  await page.waitForTimeout(240);
  await expect(galleryBar).toHaveClass(/is-icon-only/);
  const narrowBarBox = await galleryBar.boundingBox();
  const narrowMainBox = await page.locator('.dp-main').boundingBox();
  expect(narrowBarBox!.x).toBeGreaterThanOrEqual(narrowMainBox!.x);
  expect(narrowBarBox!.x + narrowBarBox!.width).toBeLessThanOrEqual(narrowMainBox!.x + narrowMainBox!.width + 1);
  await maybeShot(page, '06-gallery-light-narrow.png');

  expect(consoleErrors).toEqual([]);
});

test('Mobile 390x844 touch: compact thumb-zone dock with >=44px targets and zero horizontal overflow', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await serveDashboard(page, { theme: 'dark' });
  await mockGalleryEndpoints(page);
  await page.addInitScript(() => {
    localStorage.setItem('qcanva:locale', 'ru');
  });

  await page.goto('/dashboard?activity=gallery');
  await page.waitForSelector('[data-drive-photos] [data-file-id]', { timeout: 15000 });

  // Trigger multi-select on mobile via long-press simulation
  await page.locator('[data-drive-photos] [data-file-id]').nth(0).dispatchEvent('pointerdown', {
    pointerType: 'touch',
    pointerId: 1,
    clientX: 100,
    clientY: 220,
    isPrimary: true,
  });
  await page.waitForTimeout(500);
  await page.locator('[data-drive-photos] [data-file-id]').nth(0).dispatchEvent('pointerup', {
    pointerType: 'touch',
    pointerId: 1,
    clientX: 100,
    clientY: 220,
    isPrimary: true,
  });

  const bar = page.locator('[data-floating-multiselect-bar]');
  await expect(bar).toBeVisible();
  await page.waitForTimeout(260);
  await expect(bar).toHaveClass(/is-compact/);

  // Verify >=44x44 touch targets and zero horizontal overflow
  const clearBtn = await bar.locator('[data-multiselect-clear]').boundingBox();
  expect(clearBtn!.width).toBeGreaterThanOrEqual(44);
  expect(clearBtn!.height).toBeGreaterThanOrEqual(44);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);

  await maybeShot(page, '07-gallery-mobile-390.png');
  await context.close();
});
