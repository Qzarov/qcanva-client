/**
 * Dashboard folders with files, and the filter and sort menus (the sidebar's
 * folder tree: dashboard-cleanup.spec.ts). Mocked API (tests/support/fake-dashboard-server.ts), no
 * backend needed. Screenshots only when SHOT_DIR is set.
 */

import { expect, test, type Page } from '@playwright/test';
import { openDashboardFolder, PNG, serveDashboard } from './support/fake-dashboard-server';

const SHOTS = process.env.SHOT_DIR;

// The texts checked here are the English ones; the app starts in Russian unless told otherwise.
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('qcanva:locale', 'en')));

async function openDashboard(page: Page, options: Parameters<typeof serveDashboard>[1] & { width?: number } = {}) {
  await page.setViewportSize({ width: options.width ?? 1280, height: 860 });
  const server = await serveDashboard(page, options);
  await page.goto('/dashboard');
  await page.waitForSelector('[data-dashboard-view="recent"]', { timeout: 15000 });
  await page.waitForLoadState('networkidle');
  return server;
}

async function openFolder(page: Page, options: Parameters<typeof openDashboard>[1] = {}) {
  const server = await openDashboard(page, options);
  await openDashboardFolder(page, 'folder-a');
  await expect(page.locator('[data-dashboard-view="folder"]')).toBeVisible();
  return server;
}

/** A real 800×600 picture for the viewer's originals (the fake hub's PNG is a speck). */
async function serveBigPictures(page: Page) {
  const dataUrl = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 800, height: 600 });
    const ctx = canvas.getContext('2d')!;
    const gradient = ctx.createLinearGradient(0, 0, 800, 600);
    gradient.addColorStop(0, '#2b6cb0');
    gradient.addColorStop(1, '#f6ad55');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 800, 600);
    return canvas.toDataURL('image/png');
  });
  const body = Buffer.from(dataUrl.split(',')[1]!, 'base64');
  await page.route(/\/api\/test-bytes\/f-(cat|huge|sea)$/, (route) => route.fulfill({ status: 200, contentType: 'image/png', body }));
}

/** The folder with the hub's card pictures ready: for every file (a video's frame among them), or only for `ready`. */
async function openFolderWithPictures(page: Page, options: Parameters<typeof openDashboard>[1] & { ready?: string[] } = {}) {
  const server = await openDashboard(page, options);
  await page.route('http://localhost:3001/api/drive/thumbs/links', async (route) => {
    const { fileIds } = JSON.parse(route.request().postData() || '{}') as { fileIds: string[] };
    const ready = options.ready ?? fileIds;
    await route.fulfill({ json: { links: Object.fromEntries(fileIds.filter((id) => ready.includes(id)).map((id) => [id, { status: 'ready', url: `/api/test-thumb/${id}` }])) } });
  });
  await page.route('http://localhost:3001/api/test-thumb/**', (route) => route.fulfill({ status: 200, contentType: 'image/webp', body: PNG }));
  await openDashboardFolder(page, 'folder-a');
  await expect(page.locator(`[data-folder-file="${options.ready?.[0] ?? 'f-clip'}"] [data-tile-preview]`)).toHaveAttribute('src', /test-thumb/);
  return server;
}

const files = (page: Page) => page.locator('[data-folder-file]');
/** The top bar: the filters live in its search box, the order behind the icon beside it. */
const bar = (page: Page) => page.locator('[data-headroom-bar]');
const filterButton = (page: Page) => bar(page).locator('[data-testid="s2-filter-toggle"]');
const filterCount = (page: Page) => bar(page).locator('[data-testid="s2-filter-count"]').first();
const sortButton = (page: Page) => bar(page).locator('[data-sort-menu-trigger]');

test.describe('a folder\'s files', () => {
  test('come after the documents as the same cards, newest first, pictures with a preview', async ({ page }) => {
    const { linkRequests } = await openFolderWithPictures(page, { ready: ['f-sea', 'f-cat'] });
    await expect(files(page)).toHaveCount(6);
    expect(await page.locator('[data-folder-file] .q-tile-text').allInnerTexts())
      .toEqual(['Море', 'Отпуск', 'Кот на окне', 'Договор аренды', 'Панорама', 'backup-2026-10']);
    expect(await page.locator('[data-folder-file] .q-tile-text').evaluateAll((els) => els.map((el) => el.getAttribute('title'))))
      .toEqual(['Море.jpg', 'Отпуск.mp4', 'Кот на окне.png', 'Договор аренды.pdf', 'Панорама.png', 'backup-2026-10.zip']);
    // The same glass card as a document, in the same grid, after it.
    await expect(files(page).first()).toHaveClass(/canvas-card/);
    const grid = page.locator('.folder-manager-body .dash-grid').last();
    await expect(grid.locator('[data-folder-file]')).toHaveCount(6);
    const doc = (await grid.getByText('План поездки').boundingBox())!;
    const firstFile = (await files(page).first().boundingBox())!;
    expect(firstFile.y > doc.y || firstFile.x > doc.x).toBe(true);
    // A picture the hub made fills its tile; the rest keep a drawn page or the kind's icon.
    for (const id of ['f-sea', 'f-cat']) {
      const picture = page.locator(`[data-folder-file="${id}"] [data-tile-preview]`);
      await expect(picture).toBeVisible();
      const card = (await page.locator(`[data-folder-file="${id}"]`).boundingBox())!;
      const thumb = (await picture.boundingBox())!;
      expect(Math.abs(thumb.width - card.width)).toBeLessThan(card.width * 0.05);
      expect(Math.abs(thumb.height - card.height)).toBeLessThan(card.height * 0.05);
    }
    await expect.poll(() => page.locator('[data-folder-file="f-sea"] img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(2);
    // Every file without its picture is the same page in the colour of its kind, with the extension.
    for (const [id, ext] of [['f-huge', 'PNG'], ['f-clip', 'MP4'], ['f-pdf', 'PDF'], ['f-zip', 'ZIP']] as const) {
      await expect(page.locator(`[data-folder-file="${id}"] img`)).toHaveCount(0);
      await expect(page.locator(`[data-folder-file="${id}"] [data-file-placeholder-text]`)).toHaveText(ext);
    }
    // The cards never fetch the originals.
    expect(linkRequests).toEqual([]);
    const zipMeta = page.locator('[data-folder-file="f-zip"] [data-tile-meta]');
    await expect(zipMeta).not.toContainText('ZIP');
    await expect(zipMeta).not.toContainText('KB');
    await expect(zipMeta).not.toContainText('MB');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/folder-grid.png` });
  });

  test('a photo or video card shows when, not how big; hovering a file tells its name, size, type and dates', async ({ page }) => {
    await openFolder(page);
    const sea = page.locator('[data-folder-file="f-sea"]');
    // Media: a short date; the exact time is in the hover card.
    await expect(sea.locator('[data-tile-meta]')).not.toContainText('MB');
    await expect(sea.locator('[data-file-date]')).not.toHaveText(/\d{1,2}:\d{2}/);
    await expect(page.locator('[data-folder-file="f-clip"] [data-tile-meta]')).not.toContainText('MB');
    // Nor anything else: the size is in the hover panel.
    await expect(page.locator('[data-folder-file="f-zip"] [data-tile-meta]')).not.toContainText('KB');

    // Any scroll puts the card away, so finish scrolling before the pointer arrives.
    await page.locator('[data-folder-file="f-pdf"]').scrollIntoViewIfNeeded();
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
    await page.locator('[data-folder-file="f-pdf"]').hover();
    const info = page.locator('[data-file-info]');
    await expect(info).toHaveClass(/visible/);
    await expect(info).toContainText('Договор аренды.pdf');
    await expect(info).toContainText('Size');
    await expect(info).toContainText('341.8 KB');
    await expect(info).toContainText('PDF · application/pdf');
    await expect(info).toContainText('Modified');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/file-info.png` });
    await page.mouse.move(5, 500);
    await expect(info).not.toHaveClass(/visible/);
  });

  test('videos and big or unusual pictures get the card picture the hub made; one still being made comes a moment later', async ({ page }) => {
    await openDashboard(page);
    const asked: string[][] = [];
    let catAsks = 0;
    await page.route('http://localhost:3001/api/drive/thumbs/links', async (route) => {
      const { fileIds } = JSON.parse(route.request().postData() || '{}') as { fileIds: string[] };
      asked.push(fileIds);
      const links: Record<string, unknown> = {};
      for (const id of fileIds) {
        if (id === 'f-cat') links[id] = ++catAsks > 1 ? { status: 'ready', url: `/api/test-thumb/${id}` } : { status: 'pending' };
        else links[id] = { status: 'ready', url: `/api/test-thumb/${id}` };
      }
      await route.fulfill({ json: { links } });
    });
    await page.route('http://localhost:3001/api/test-thumb/**', (route) => route.fulfill({ status: 200, contentType: 'image/webp', body: PNG }));
    await openDashboardFolder(page, 'folder-a');
    await expect(page.locator('[data-dashboard-view="folder"]')).toBeVisible();

    // A video: a frame, with a play mark.
    const clip = page.locator('[data-folder-file="f-clip"]');
    await expect(clip.locator('[data-tile-preview]')).toHaveAttribute('src', /test-thumb\/f-clip/);
    await expect(clip.locator('.q-tile-play')).toBeVisible();
    // A 40 MB picture, too big to load as it is: the small one.
    await expect(page.locator('[data-folder-file="f-huge"] [data-tile-preview]')).toHaveAttribute('src', /test-thumb\/f-huge/);
    // Still being made: the original meanwhile, then the card picture.
    await expect(page.locator('[data-folder-file="f-cat"] [data-tile-preview]')).toHaveAttribute('src', /test-thumb\/f-cat/, { timeout: 10000 });
    // Asked in batches, for pictures, videos and documents the hub draws - not for a zip.
    expect(asked.flat()).toContain('f-pdf');
    expect(asked.flat()).not.toContain('f-zip');
    expect(asked[0]!.length).toBeGreaterThan(1);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/drive-thumbs.png` });
  });

  test('a double click downloads the file', async ({ page }) => {
    const { downloads } = await openFolder(page);
    await page.locator('[data-folder-file="f-pdf"]').dblclick();
    await expect.poll(() => downloads.includes('f-pdf')).toBe(true);
  });

  test('a double click on a picture opens it full screen; the arrows go through the folder\'s pictures and videos', async ({ page }) => {
    const { downloads } = await openFolder(page);
    await page.locator('[data-folder-file="f-cat"]').dblclick();
    const viewer = page.locator('[data-photo-viewer]');
    await expect(viewer.locator('[data-viewer-name]')).toHaveText('Кот на окне.png');
    await expect(viewer.locator('[data-viewer-image]')).toHaveAttribute('src', /\/api\/test-bytes\/f-cat/);
    // Pictures and videos, in the folder's order: Море, Отпуск (a video), Кот, Панорама; a PDF or a zip is not among them.
    await page.keyboard.press('ArrowRight');
    await expect(viewer.locator('[data-viewer-name]')).toHaveText('Панорама.png');
    await expect(viewer.locator('[data-viewer-next]')).toHaveCount(0);
    await viewer.locator('[data-viewer-prev]').click();
    await viewer.locator('[data-viewer-prev]').click();
    await expect(viewer.locator('[data-viewer-name]')).toHaveText('Отпуск.mp4');
    await expect(viewer.locator('[data-viewer-image]')).toHaveCount(0);
    await viewer.locator('[data-viewer-prev]').click();
    await expect(viewer.locator('[data-viewer-name]')).toHaveText('Море.jpg');
    await viewer.locator('[data-viewer-close]').click();
    await expect(viewer).toHaveCount(0);

    // Last: the fake hub serves the bytes inline, so the browser goes to them.
    await page.locator('[data-folder-file="f-sea"]').dblclick();
    const before = downloads.filter((id) => id === 'f-sea').length;
    await viewer.locator('[data-viewer-download]').click();
    await expect.poll(() => downloads.filter((id) => id === 'f-sea').length).toBeGreaterThan(before);
  });

  test('a video plays in the viewer, its frame the poster, and stops when left', async ({ page }) => {
    const { downloads } = await openFolderWithPictures(page);
    // A real one-second WebM, made by the browser itself (no video tools here).
    const webm = await page.evaluate(async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 48 });
      const ctx = canvas.getContext('2d')!;
      const recorder = new MediaRecorder(canvas.captureStream(25), { mimeType: 'video/webm' });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => chunks.push(event.data);
      const stopped = new Promise((resolve) => { recorder.onstop = resolve; });
      recorder.start();
      const started = performance.now();
      await new Promise<void>((resolve) => {
        const draw = () => {
          ctx.fillStyle = `hsl(${(performance.now() - started) / 4}, 80%, 50%)`;
          ctx.fillRect(0, 0, 64, 48);
          if (performance.now() - started < 1000) requestAnimationFrame(draw);
          else resolve();
        };
        draw();
      });
      recorder.stop();
      await stopped;
      const bytes = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer());
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return btoa(binary);
    });
    await page.route('http://localhost:3001/api/test-bytes/f-clip', (route) =>
      route.fulfill({ status: 200, contentType: 'video/webm', body: Buffer.from(webm, 'base64') }));

    // Its card picture is there: the viewer takes it as the poster.
    await page.locator('[data-folder-file="f-clip"]').dblclick();
    const viewer = page.locator('[data-photo-viewer]');
    await expect(viewer.locator('[data-viewer-name]')).toHaveText('Отпуск.mp4');
    const video = viewer.locator('[data-viewer-video]');
    await expect(video).toHaveAttribute('src', /\/api\/test-bytes\/f-clip$/);
    await expect(video).toHaveAttribute('poster', /test-thumb\/f-clip/);
    // It plays: the browser read it and the clock moves.
    await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState)).toBeGreaterThanOrEqual(2);
    await video.evaluate((el: HTMLVideoElement) => { el.muted = true; return el.play(); });
    await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(0);
    // Played, not downloaded: nothing went through the download path.
    expect(downloads).not.toContain('f-clip');
    // The player is fitted into the stage, as large as its shape allows.
    const stage = (await viewer.locator('.pv-stage').boundingBox())!;
    const box = (await video.boundingBox())!;
    expect(Math.max(box.width / stage.width, box.height / stage.height)).toBeGreaterThan(0.8);
    expect(box.width).toBeLessThanOrEqual(stage.width);
    expect(box.height).toBeLessThanOrEqual(stage.height);
    if (SHOTS) {
      await expect.poll(() => viewer.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
      await page.screenshot({ path: `${SHOTS}/media-viewer-video.png` });
    }

    // On to the next file: the player goes, and its sound with it.
    await viewer.locator('[data-viewer-next]').click();
    await expect(viewer.locator('[data-viewer-name]')).toHaveText('Кот на окне.png');
    await expect(viewer.locator('[data-viewer-video]')).toHaveCount(0);
  });

  test('a picture zooms: double click, Ctrl+wheel, dragged when closer; the next file starts unzoomed', async ({ page }) => {
    await openFolder(page);
    await serveBigPictures(page);
    await page.locator('[data-folder-file="f-cat"]').dblclick();
    const viewer = page.locator('[data-photo-viewer]');
    const image = viewer.locator('[data-viewer-image]');
    await expect(image).toHaveAttribute('src', /\/api\/test-bytes\/f-cat/);
    await expect.poll(() => viewer.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    const box = (await image.boundingBox())!;
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

    // A double click: closer, around the point clicked.
    await page.mouse.dblclick(centre.x + 20, centre.y + 10);
    await expect(image).toHaveAttribute('data-viewer-zoom', '2.50');
    await expect(image).toHaveClass(/is-zoomed/);
    // Dragged: the picture follows the mouse, within its edges.
    const before = await image.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).e);
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.down();
    await page.mouse.move(centre.x - 40, centre.y, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => image.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).e)).toBeLessThan(before);
    // Zoomed, the viewer stays open after a drag, and a double click goes back.
    await expect(viewer).toBeVisible();
    await page.mouse.dblclick(centre.x, centre.y);
    await expect(image).toHaveAttribute('data-viewer-zoom', '1.00');

    // Ctrl+wheel: up closer, down back to the whole picture, never smaller.
    await page.mouse.move(centre.x, centre.y);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -400);
    await expect.poll(async () => Number(await image.getAttribute('data-viewer-zoom'))).toBeGreaterThan(1.5);
    await page.mouse.wheel(0, 4000);
    await page.keyboard.up('Control');
    await expect(image).toHaveAttribute('data-viewer-zoom', '1.00');

    // Zoomed and on to the next file: it starts whole.
    await page.mouse.dblclick(centre.x, centre.y);
    await expect(image).toHaveAttribute('data-viewer-zoom', '2.50');
    await page.keyboard.press('ArrowRight');
    await expect(viewer.locator('[data-viewer-name]')).toHaveText('Панорама.png');
    await expect(viewer.locator('[data-viewer-image]')).toHaveAttribute('data-viewer-zoom', '1.00');
  });

  test('a video that cannot be played says so, and downloads from there', async ({ page }) => {
    const { downloads } = await openFolderWithPictures(page);
    // The fake hub hands back a PNG: no browser plays that as a video.
    await page.locator('[data-folder-file="f-clip"]').dblclick();
    const viewer = page.locator('[data-photo-viewer]');
    const note = viewer.locator('[data-viewer-video-unavailable]');
    await expect(note).toContainText(/video/i);
    await expect(note.locator('img')).toHaveAttribute('src', /test-thumb\/f-clip/);
    const before = downloads.filter((id) => id === 'f-clip').length;
    await note.locator('[data-viewer-download-fallback]').click();
    await expect.poll(() => downloads.filter((id) => id === 'f-clip').length).toBeGreaterThan(before);
  });

  test('table view: one row per file, its icon on the left', async ({ page }) => {
    await openFolder(page, { list: true });
    const rows = page.locator('[data-explorer-table] [data-row-key^="drive-file:"]');
    await expect(rows).toHaveCount(6);
    for (const height of await rows.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))) {
      expect(height).toBeLessThan(64);
    }
    const sea = page.locator('[data-explorer-table] [data-row-key="drive-file:f-sea"]');
    await expect(sea).toContainText('Море.jpg');
    await expect(sea).toContainText('2.3 MB');
    const row = (await sea.boundingBox())!;
    const icon = (await sea.locator('[role="gridcell"] svg').first().boundingBox())!;
    expect(icon.width).toBeLessThanOrEqual(33);
    expect(icon.x - row.x).toBeLessThan(40);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/folder-list.png` });
  });

  test('a hub without the Drive shows the documents, no files and no error', async ({ page }) => {
    await openFolder(page, { driveMissing: true });
    await expect(page.locator('.folder-manager-body').getByText('План поездки')).toBeVisible();
    await expect(files(page)).toHaveCount(0);
    await expect(page.locator('[data-folder-files-error]')).toHaveCount(0);
  });
});

test.describe('folder counts', () => {
  test('count the files and subfolders too: on the home tiles and on a subfolder', async ({ page }) => {
    await openDashboard(page);
    // "Поездки": a canvas and a document, six files, and its subfolder "Фото" as one item.
    const meta = (id: string) => page.locator(`[data-recent-folder-tile="${id}"] [data-tile-meta]`);
    await expect(meta('folder-a')).toHaveText(/^9 \S+ · .*\d/);
    await expect(meta('folder-b')).toHaveText(/^2 \S+/);
    // Under the name, inside the tile.
    const nameBox = (await page.locator('[data-recent-folder-tile="folder-a"] .q-tile-name').boundingBox())!;
    const tileBox = (await page.locator('[data-recent-folder-tile="folder-a"]').boundingBox())!;
    const metaBox = (await meta('folder-a').boundingBox())!;
    expect(metaBox.y).toBeGreaterThanOrEqual(nameBox.y + nameBox.height - 1);
    expect(metaBox.y + metaBox.height).toBeLessThanOrEqual(tileBox.y + tileBox.height + 1);
    // A tag filter leaves the files out: they carry no tags.
    await filterButton(page).click();
    await page.locator('[data-s2-tag-chip="отпуск"]').click();
    await expect(meta('folder-a')).toHaveText(/^2 \S+/);
    await page.locator('[data-testid="s2-filter-reset"]').click();
    await expect(meta('folder-a')).toHaveText(/^9 \S+/);
    await page.keyboard.press('Escape');
    // A subfolder that holds only files is not "Empty".
    await openDashboardFolder(page, 'folder-a');
    await expect(page.locator('.subfolder-card', { hasText: 'Фото' }).locator('[data-tile-meta]')).toContainText('2 ');
  });
});

test.describe('filters and sort', () => {
  test('several types at once, Files among them in a folder; a badge counts what is on', async ({ page }) => {
    await openFolder(page);
    await expect(files(page)).toHaveCount(6);
    await filterButton(page).click();
    const menu = page.locator('[data-s2-popover]');
    await expect(menu).toBeVisible();
    const chip = (type: string) => menu.locator(`[data-s2-type-chip="${type}"]`);
    await expect(chip('file')).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/filter-menu.png` });

    const body = page.locator('.folder-manager-body');
    await chip('canvas').click();
    await chip('file').click();
    await expect(filterCount(page)).toHaveText('2');
    await expect(body.getByText('Маршрут')).toBeVisible();
    await expect(body.getByText('План поездки')).toHaveCount(0);
    // Pictures, videos and PDFs are types of their own: «Files» is the rest.
    await expect(files(page)).toHaveCount(1);
    await expect(page.locator('[data-folder-file="f-zip"]')).toBeVisible();
    for (const type of ['photo', 'video', 'pdf']) await chip(type).click();
    // A filter looks through the subfolders too: the folder's six files and two of «Фото».
    await expect(files(page)).toHaveCount(8);
    await expect(filterCount(page)).toHaveText('5');

    // Files alone.
    await chip('canvas').click();
    await expect(body.getByText('Маршрут')).toHaveCount(0);
    await expect(files(page)).toHaveCount(8);
    // Without them, the files go.
    for (const type of ['photo', 'video', 'pdf', 'file']) await chip(type).click();
    await chip('doc').click();
    await expect(files(page)).toHaveCount(0);
    await expect(body.getByText('План поездки')).toBeVisible();

    // A click elsewhere closes the menu; the filter stays.
    await page.mouse.click(700, 820);
    await expect(menu).toHaveCount(0);
    await expect(filterCount(page)).toHaveText('1');
  });

  test('the order from the sort icon: names A to Z puts the files in that order', async ({ page }) => {
    await openFolder(page);
    await expect(files(page)).toHaveCount(6);
    await sortButton(page).click();
    await expect(page.locator('[data-sort-menu]')).toBeVisible();
    await page.locator('[data-sort-option="title-asc"]').click();
    await expect(page.locator('[data-sort-menu]')).toHaveCount(0);
    await expect.poll(() => page.locator('[data-folder-file] .q-tile-text').allInnerTexts())
      .toEqual(['backup-2026-10', 'Договор аренды', 'Кот на окне', 'Море', 'Отпуск', 'Панорама']);
  });

  for (const width of [320, 390]) {
    test(`on a phone the search and the sort sit in the bar, and filters and order open as sheets in the screen (${width}px)`, async ({ page }) => {
      await openDashboard(page, { width });
      const search = bar(page).locator('[data-testid="s2-mobile-trigger"]');
      for (const button of [search, sortButton(page)]) {
        const box = (await button.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
      await search.click();
      await filterButton(page).click();
      const sheet = page.locator('[data-s2-popover]');
      await expect(sheet).toBeVisible();
      await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
      const box = (await sheet.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(860);
      expect(box.y + box.height).toBeGreaterThan(860 - 40);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-filter-${width}.png` });
      await sheet.locator('[data-s2-tag-chip="работа"]').click();
      await expect(filterCount(page)).toHaveText('1');
      await page.mouse.click(width / 2, 120);
      await expect(sheet).toHaveCount(0);
      await bar(page).locator('[data-testid="s2-mobile-back"]').click();

      await sortButton(page).click();
      const sortMenu = page.locator('[data-sort-menu]');
      await expect(sortMenu).toBeVisible();
      await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
      const sortBox = (await sortMenu.boundingBox())!;
      expect(sortBox.y + sortBox.height).toBeLessThanOrEqual(860);
      expect(sortBox.x + sortBox.width).toBeLessThanOrEqual(width);
    });
  }

  test('on a phone the files fit two columns, names readable beside a preview', async ({ page }) => {
    await openFolderWithPictures(page, { width: 390 });
    await expect(files(page)).toHaveCount(6);
    await expect(page.locator('[data-folder-file="f-sea"] [data-tile-preview]')).toBeVisible();
    // The layout at rest: the folder slides in, so wait for that to finish.
    await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
    const boxes = await files(page).evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right })));
    for (const box of boxes) {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(390);
    }
    expect(new Set(boxes.map((box) => Math.round(box.left))).size).toBe(2);
    const name = page.locator('[data-folder-file="f-sea"] .q-tile-text');
    expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-folder.png`, fullPage: true });
  });
});

test.describe('zoom with the fingers', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  /** Two fingers at once, through the browser's own touch input (Playwright's touchscreen has one). */
  async function pinch(page: Page, centre: { x: number; y: number }, from: number, to: number) {
    const cdp = await page.context().newCDPSession(page);
    const points = (half: number) => [
      { x: centre.x - half, y: centre.y, id: 1 },
      { x: centre.x + half, y: centre.y, id: 2 },
    ];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(from / 2) });
    for (let step = 1; step <= 8; step += 1) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points((from + ((to - from) * step) / 8) / 2) });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  test('a pinch zooms a picture without paging; a double tap zooms and comes back; a swipe still pages when whole', async ({ page }) => {
    await openFolder(page);
    await serveBigPictures(page);
    await page.locator('[data-folder-file="f-cat"]').tap();
    const viewer = page.locator('[data-photo-viewer]');
    const image = viewer.locator('[data-viewer-image]');
    await expect(image).toHaveAttribute('src', /\/api\/test-bytes\/f-cat/);
    await expect.poll(() => viewer.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    const box = (await image.boundingBox())!;
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

    // Fingers apart: closer - and still the same picture, not the next one.
    await pinch(page, centre, 60, 180);
    await expect.poll(async () => Number(await image.getAttribute('data-viewer-zoom'))).toBeGreaterThan(2);
    await expect(viewer.locator('[data-viewer-name]')).toHaveText('Кот на окне.png');
    // Together again: whole, never smaller.
    await pinch(page, centre, 180, 20);
    await expect(image).toHaveAttribute('data-viewer-zoom', '1.00');

    // A double tap: closer; again: whole.
    await page.touchscreen.tap(centre.x, centre.y);
    await page.touchscreen.tap(centre.x, centre.y);
    await expect(image).toHaveAttribute('data-viewer-zoom', '2.50');
    if (SHOTS) {
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${SHOTS}/media-viewer-zoom-phone.png` });
    }
    await page.waitForTimeout(400);
    await page.touchscreen.tap(centre.x, centre.y);
    await page.touchscreen.tap(centre.x, centre.y);
    await expect(image).toHaveAttribute('data-viewer-zoom', '1.00');

    // Whole: a swipe goes on to the next file, as before.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: centre.x + 120, y: centre.y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: centre.x - 60, y: centre.y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(viewer.locator('[data-viewer-name]')).toHaveText('Панорама.png');
  });
});
