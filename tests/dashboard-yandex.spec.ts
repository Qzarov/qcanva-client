/**
 * Spaces → Yandex Disk in the dashboard: connecting through Yandex ID, then
 * the Disk's folders and files shown and handled like a dashboard folder
 * (open, rename, tick and delete, upload). Mocked API, no backend needed.
 */

import { expect, test, type Page } from '@playwright/test';
import { PNG, serveDashboard } from './support/fake-dashboard-server';

const SHOTS = process.env.SHOT_DIR;

// The texts checked here are the English ones; the app starts in Russian unless told otherwise.
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('qcanva:locale', 'en')));

type Call = { method: string; path: string; query: Record<string, string>; body?: string };
type Item = { path: string; name: string; type: 'dir' | 'file'; size?: number; mediaType?: string; preview?: boolean };

const TREE: Record<string, Item[]> = {
  '/': [
    { path: '/Фото', name: 'Фото', type: 'dir' },
    { path: '/Работа', name: 'Работа', type: 'dir' },
    { path: '/море.jpg', name: 'море.jpg', type: 'file', size: 2_400_000, mediaType: 'image', preview: true },
    { path: '/договор.pdf', name: 'договор.pdf', type: 'file', size: 350_000, mediaType: 'document' },
  ],
  '/Фото': [{ path: '/Фото/IMG_1.jpg', name: 'IMG_1.jpg', type: 'file', size: 1_000_000, mediaType: 'image' }],
  '/Работа': [],
};

const asItem = (item: Item) => ({
  path: item.path,
  name: item.name,
  type: item.type,
  size: item.size ?? null,
  mime: null,
  mediaType: item.mediaType ?? null,
  md5: null,
  createdAt: '2026-11-01T10:00:00Z',
  modifiedAt: '2026-11-02T10:00:00Z',
  publicUrl: null,
  previewUrl: item.preview ? `/api/yandex-disk/preview?path=${encodeURIComponent(item.path)}&size=L&t=tok` : null,
});

async function serveYandex(page: Page, state: { connected: boolean; reconnect?: boolean }) {
  const calls: Call[] = [];
  await page.route(/\/api\/(integrations\/yandex|yandex-disk|drive\/yandex-upload)(\/|\?|$)/, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api/, '');
    const query = Object.fromEntries(url.searchParams.entries());
    calls.push({ method: request.method(), path, query, body: request.postData() ?? undefined });
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });

    if (path === '/integrations/yandex' && request.method() === 'GET') {
      return json({
        enabled: true,
        connected: state.connected,
        reconnectRequired: Boolean(state.reconnect),
        login: 'ivan',
        displayName: 'Иван Петров',
        email: 'ivan@yandex.ru',
        avatarUrl: 'https://avatars.yandex.net/get-yapic/12345/abc/islands-68',
      });
    }
    if (path === '/integrations/yandex/connect') {
      state.connected = true;
      return json({ url: '/dashboard?space=yandex&yandex=connected' });
    }
    if (!state.connected) return json({ statusCode: 409, code: 'yandex_not_connected', message: 'not connected' }, 409);
    if (path === '/yandex-disk/preview') return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    if (path === '/yandex-disk/items' && request.method() === 'GET') {
      const items = TREE[query.path ?? '/'];
      if (!items) return json({ statusCode: 404, code: 'yandex_DiskNotFoundError', message: 'not found' }, 404);
      return json({ item: asItem({ path: query.path ?? '/', name: 'disk', type: 'dir' }), items: items.map(asItem), total: items.length, offset: 0, limit: 200 });
    }
    if (path === '/yandex-disk/items' && request.method() === 'DELETE') return json({ status: 'done' });
    if (path === '/yandex-disk/download') {
      return json({ href: `https://downloader.disk.yandex.ru/disk/test?filename=${encodeURIComponent(query.path!.slice(1))}&disposition=attachment` });
    }
    if (path === '/yandex-disk/rename') {
      const body = JSON.parse(request.postData() || '{}');
      return json({ status: 'done', path: `/${body.name}` });
    }
    if (path === '/drive/yandex-upload' && request.method() === 'PUT') {
      return json(asItem({ path: query.path!, name: query.path!.slice(1), type: 'file', size: 5 }));
    }
    return json({});
  });
  return calls;
}

async function openDashboard(page: Page, state: { connected: boolean; reconnect?: boolean }) {
  await page.setViewportSize({ width: 1280, height: 860 });
  await serveDashboard(page);
  const calls = await serveYandex(page, state);
  await page.goto('/dashboard');
  return calls;
}

const yandexRow = (page: Page) => page.locator('[data-space="yandex"]');

test('the sidebar holds Yandex Disk under Clouds without a separate Q Space row; connecting comes back to the Disk', async ({ page }) => {
  const calls = await openDashboard(page, { connected: false });
  await expect(page.getByRole('treeitem', { name: 'Clouds' })).toBeVisible();
  await expect(page.getByRole('treeitem', { name: 'Spaces', exact: true })).toBeVisible();
  await expect(yandexRow(page)).toContainText('Yandex Disk');
  await expect(page.locator('[data-space="q"]')).toHaveCount(0);
  await expect(page.locator('[data-dashboard-section="drive"]')).toHaveCount(0);

  await yandexRow(page).click();
  const connect = page.locator('[data-yandex-connect]');
  await expect(connect).toContainText('Yandex Disk is not connected');
  await connect.getByRole('button', { name: 'Connect' }).click();

  await expect(page).toHaveURL(/\/clouds\/yandex$/);
  expect(calls.find((call) => call.path === '/integrations/yandex/connect')?.body).toContain('"returnTo":"/dashboard?space=yandex"');
  await expect(page.locator('[data-yandex-file="/море.jpg"]')).toBeVisible();
  await expect(page.getByText('Yandex Disk connected')).toBeVisible();
});

test('the Disk reads like a folder: subfolders, files with previews, the tree in the sidebar', async ({ page }) => {
  await openDashboard(page, { connected: true });
  await yandexRow(page).click();
  await expect(page.locator('[data-yandex-title]')).toHaveText('Yandex Disk');
  await expect(page.locator('[data-yandex-subfolder]')).toHaveCount(2);
  await expect(page.locator('[data-yandex-file]')).toHaveCount(2);
  await expect(page.locator('[data-yandex-file="/море.jpg"] [data-tile-preview]')).toBeVisible();
  // A photo shows when, not how big; the size and the rest come up on hover.
  const sea = page.locator('[data-yandex-file="/море.jpg"]');
  await expect(sea.locator('[data-tile-meta]')).not.toContainText('MB');
  await expect(sea.locator('[data-file-date]')).not.toHaveText(/\d{1,2}:\d{2}/);
  // A PDF: a picture square too (Yandex's preview, else the drawn one); no size on any card.
  await expect(page.locator('[data-yandex-file="/договор.pdf"] .q-tile-view')).toBeVisible();
  await expect(page.locator('[data-yandex-file="/договор.pdf"] [data-tile-meta]')).not.toContainText('KB');
  await page.locator('[data-yandex-file="/договор.pdf"]').hover();
  await expect(page.locator('[data-file-info]')).toHaveClass(/visible/);
  await expect(page.locator('[data-file-info]')).toContainText('договор.pdf');
  await expect(page.locator('[data-file-info]')).toContainText('341.8 KB');
  await page.mouse.move(5, 800);
  // A folder tile, as on the dashboard: how many items and the last change, on one line.
  await expect(page.locator('[data-yandex-subfolder="/Фото"] [data-tile-meta]')).toHaveText(/^1 item · Nov 2/);
  await expect(page.locator('[data-yandex-subfolder="/Работа"] [data-tile-meta]')).toContainText('Empty');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/yandex-root.png` });

  await page.locator('[data-yandex-subfolder="/Фото"]').dblclick();
  await expect(page.locator('[data-yandex-title]')).toHaveText('Фото');
  await expect(page.locator('[data-yandex-file="/Фото/IMG_1.jpg"]')).toBeVisible();
  await page.locator('[data-headroom-bar] [data-nav-up]').click();
  await expect(page.locator('[data-yandex-title]')).toHaveText('Yandex Disk');

  await page.locator('[data-yandex-toggle="/"]').click();
  await expect(page.locator('[data-yandex-folder="/Фото"]')).toBeVisible();
  await expect(page.locator('[data-yandex-file="/договор.pdf"]').first()).toBeVisible();
  await page.locator('[data-yandex-folder="/Работа"]').click();
  await expect(page.locator('[data-yandex-title]')).toHaveText('Работа');
  await expect(page.locator('[data-yandex-folder="/Работа"]')).toHaveAttribute('aria-current', 'page');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/yandex-tree.png` });
});

test('on a phone the Disk is a folder too, and Spaces are in the drawer', async ({ page }) => {
  await serveDashboard(page);
  await serveYandex(page, { connected: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dashboard?space=yandex');
  await expect(page.locator('[data-yandex-file="/море.jpg"]')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/yandex-phone.png` });
  await page.locator('[data-sidebar-expand-btn]').click();
  await expect(page.locator('[data-space="yandex"]')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/yandex-phone-drawer.png` });
});

test('a file is renamed from its menu; ticked files go to the trash together', async ({ page }) => {
  const calls = await openDashboard(page, { connected: true });
  await yandexRow(page).click();
  const sea = page.locator('[data-yandex-file="/море.jpg"]');
  await sea.hover();
  await page.locator('[data-yandex-file-menu="/море.jpg"]').click();
  await page.locator('[data-ctx-action="rename"]').click();
  const prompt = page.getByRole('dialog');
  await prompt.locator('input').fill('пляж.jpg');
  await prompt.getByRole('button', { name: 'Rename' }).click();
  await expect.poll(() => calls.find((call) => call.path === '/yandex-disk/rename')?.body).toBe('{"path":"/море.jpg","name":"пляж.jpg"}');

  // The menu selected its file; Escape drops that before ticking both.
  await page.keyboard.press('Escape');
  await expect(sea).not.toHaveAttribute('data-selected', 'true');
  await page.locator('[data-yandex-file="/море.jpg"]').click({ modifiers: ['ControlOrMeta'] });
  await page.locator('[data-yandex-file="/договор.pdf"]').click({ modifiers: ['ControlOrMeta'] });
  const bar = page.locator('[data-floating-multiselect-bar]');
  await expect(bar.locator('[data-multiselect-count]')).toHaveText('2');
  await expect(bar.locator('[data-selection-size]')).toHaveText('2.6 MB');
  await bar.locator('[data-testid="multiselect-delete"]').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(bar).toHaveCount(0);
  expect(calls.filter((call) => call.method === 'DELETE').map((call) => call.query.path).sort()).toEqual(['/договор.pdf', '/море.jpg']);
});

test('files are uploaded into the open Disk folder and show in the activity journal', async ({ page }) => {
  const calls = await openDashboard(page, { connected: true });
  await yandexRow(page).click();
  await page.locator('[data-yandex-subfolder="/Работа"]').dblclick();
  await page.locator('[data-yandex-file-input]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  // The finished upload is a pill; opened, it names the file.
  await page.locator('[data-activity-pill]').click();
  await expect(page.locator('[data-activity-journal]')).toContainText('notes.txt');
  await expect.poll(() => calls.find((call) => call.method === 'PUT')?.query.path).toBe('/Работа/notes.txt');
  expect(calls.find((call) => call.method === 'PUT')?.body).toBe('hello');
});

test('a photo opens full screen; the original and the download come from Yandex without our Referer', async ({ page }) => {
  await openDashboard(page, { connected: true });
  // Yandex's downloader answers 403 to a request with another site's Referer.
  const downloaderHits: Array<{ referer: string | undefined; kind: string }> = [];
  await page.route('https://downloader.disk.yandex.ru/**', async (route) => {
    const request = route.request();
    downloaderHits.push({ referer: (await request.headerValue('referer')) ?? undefined, kind: request.resourceType() });
    if (await request.headerValue('referer')) return route.fulfill({ status: 403, body: 'Forbidden' });
    await route.fulfill({ status: 200, contentType: 'image/png', body: PNG, headers: { 'Content-Disposition': 'attachment; filename="sea.png"' } });
  });
  await yandexRow(page).click();
  await page.locator('[data-yandex-file="/море.jpg"]').dblclick();

  const viewer = page.locator('[data-photo-viewer]');
  await expect(viewer).toBeVisible();
  await expect(viewer.locator('[data-viewer-name]')).toHaveText('море.jpg');
  // The preview shows at once, the original takes its place once loaded.
  await expect(viewer.locator('[data-viewer-image]')).toHaveAttribute('src', /downloader\.disk\.yandex\.ru/);
  await expect.poll(() => viewer.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  // A dark scrim in both themes, whatever is behind it.
  const [r, g, b, alpha = 1] = await viewer.evaluate((el) => getComputedStyle(el).backgroundColor.match(/[\d.]+/g)!.map(Number));
  expect(Math.max(r!, g!, b!)).toBeLessThan(32);
  expect(alpha).toBeGreaterThan(0.5);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/yandex-viewer.png` });

  const download = page.waitForEvent('download');
  await viewer.locator('[data-viewer-download]').click();
  await download;
  expect(downloaderHits.length).toBeGreaterThanOrEqual(2);
  expect(downloaderHits.every((hit) => hit.referer === undefined)).toBe(true);

  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
});

test('a video plays full screen, fetched from Yandex without our Referer', async ({ page }) => {
  // For this test only: a video in /Фото (other tests count that folder).
  const clip: Item = { path: '/Фото/clip.mp4', name: 'clip.mp4', type: 'file', size: 9_000_000, mediaType: 'video' };
  TREE['/Фото']!.push(clip);
  try {
    await openDashboard(page, { connected: true });
    const hits: Array<{ referer: string | undefined; kind: string }> = [];
    await page.route('https://downloader.disk.yandex.ru/**', async (route) => {
      const request = route.request();
      const referer = (await request.headerValue('referer')) ?? undefined;
      hits.push({ referer, kind: request.resourceType() });
      if (referer) return route.fulfill({ status: 403, body: 'Forbidden' });
      await route.fulfill({ status: 200, contentType: 'video/mp4', body: PNG });
    });
    await yandexRow(page).click();
    await page.locator('[data-yandex-subfolder="/Фото"]').dblclick();
    await page.locator('[data-yandex-file="/Фото/clip.mp4"]').dblclick();

    const viewer = page.locator('[data-photo-viewer]');
    await expect(viewer.locator('[data-viewer-name]')).toHaveText('clip.mp4');
    // The player asked Yandex for it - a media request, with no Referer; the bytes are not a video, so it says so.
    await expect.poll(() => hits.some((hit) => hit.kind === 'media')).toBe(true);
    expect(hits.every((hit) => hit.referer === undefined)).toBe(true);
    await expect(viewer.locator('[data-viewer-video-unavailable]')).toContainText('Unsupported codec');
    await expect(viewer.locator('[data-viewer-download-fallback]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
    // The page's one rule (index.html): the Referer goes to our own address only.
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'same-origin');
  } finally {
    TREE['/Фото']!.splice(TREE['/Фото']!.indexOf(clip), 1);
  }
});

test('a document that is not a picture still downloads on a double click', async ({ page }) => {
  await openDashboard(page, { connected: true });
  await page.route('https://downloader.disk.yandex.ru/**', (route) => route.fulfill({
    status: 200, contentType: 'application/pdf', body: 'PDF', headers: { 'Content-Disposition': 'attachment; filename="doc.pdf"' },
  }));
  await yandexRow(page).click();
  const download = page.waitForEvent('download');
  await page.locator('[data-yandex-file="/договор.pdf"]').dblclick();
  await download;
  await expect(page.locator('[data-photo-viewer]')).toHaveCount(0);
});

for (const width of [1280, 390]) {
  test(`the account pill opens the account menu - avatar, name, e-mail, open at Yandex, disconnect (${width}px)`, async ({ page }) => {
    await page.route('https://avatars.yandex.net/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
    await serveDashboard(page);
    await serveYandex(page, { connected: true });
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/dashboard?space=yandex');
    await expect(page.locator('[data-yandex-file="/море.jpg"]')).toBeVisible();
    // The login moved into the card; the header keeps the count.
    await expect(page.locator('.folder-manager-count')).toHaveText('4 items');

    const trigger = page.locator('[data-yandex-account-trigger]');
    await trigger.click();
    const menu = page.locator('[data-yandex-account-menu]');
    await expect(menu.locator('[data-yandex-account-name]')).toHaveText('Иван Петров');
    await expect(menu.locator('[data-yandex-account-email]')).toHaveText('ivan@yandex.ru');
    await expect(menu.locator('[data-yandex-account-avatar]')).toHaveAttribute('src', /avatars\.yandex\.net/);
    await expect.poll(() => menu.locator('[data-yandex-account-avatar]').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await expect(menu.locator('[data-yandex-open-web]')).toBeVisible();
    await expect(menu.locator('[data-yandex-disconnect]')).toBeVisible();

    // The menu opens under the account pill.
    await expect.poll(() => menu.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    const triggerBox = (await trigger.boundingBox())!;
    const menuBox = (await menu.boundingBox())!;
    expect(menuBox.y).toBeGreaterThan(triggerBox.y + triggerBox.height - 1);
    expect(menuBox.y).toBeLessThan(triggerBox.y + triggerBox.height + 24);
    // A phone: the pill sits in the middle of the bar, and its menu hangs under the middle of the screen.
    if (width <= 720) expect(Math.abs(menuBox.x + menuBox.width / 2 - width / 2)).toBeLessThan(4);
    expect(menuBox.x).toBeGreaterThanOrEqual(0);
    expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(width);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/yandex-account-menu-${width}.png` });
  });
}

test('without a name, e-mail or avatar the card shows the login and its first letter', async ({ page }) => {
  await serveDashboard(page);
  await serveYandex(page, { connected: true });
  // Answer the status first, as a hub without the Yandex ID scopes would.
  await page.route(/\/api\/integrations\/yandex$/, (route) => route.fulfill({
    json: { enabled: true, connected: true, reconnectRequired: false, login: 'ivan', displayName: null, email: null, avatarUrl: null },
  }));
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/dashboard?space=yandex');
  await page.locator('[data-yandex-account-trigger]').click();
  const card = page.locator('[data-yandex-account]');
  await expect(card.locator('[data-yandex-account-name]')).toHaveText('ivan');
  await expect(card.locator('[data-yandex-account-email]')).toHaveCount(0);
  await expect(card.locator('.yandex-account-avatar-letter')).toHaveText('I');
});

test('access revoked at Yandex: the Disk asks to connect again', async ({ page }) => {
  await openDashboard(page, { connected: false, reconnect: true });
  await yandexRow(page).click();
  await expect(page.locator('[data-yandex-connect]')).toContainText('Access to Yandex Disk was revoked');
  await expect(page.locator('[data-yandex-connect]').getByRole('button', { name: 'Connect again' })).toBeVisible();
});
