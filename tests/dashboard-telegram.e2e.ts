// Run using playwright.telegram.config.ts. The app, API mocks and worker are all local.
import { expect, test, type Page } from '@playwright/test';
import { serveDashboard } from './support/fake-dashboard-server';
import { code, installTelegramWorker, peers, phone } from './support/telegram-worker';

const root = '[data-cloud="telegram"]';
const galleryRoot = '[data-gallery-cloud="telegram"]';
const photos = '[data-testid="photos-feed"] .pf-tile';
const api = 'http://localhost:3001/api';
const flag = api + '/integrations/telegram';

async function dashboard(page: Page, enabled: boolean, mobile = false) {
  const problems: string[] = [];
  const flags: string[] = [];
  const markers = [phone.slice(1), code, ...peers.flatMap(p => [String(p.id), p.title]),
    '7710200', '6600200', 'QA-Visitor', 'authorizationState', 'phone_number', 'chat_id', 'api_hash'];
  page.on('pageerror', error => problems.push(error.name + ': ' + error.message));
  const context = page.context();
  // Catch requests that are not handled by the dashboard fixture, including new windows.
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === 'http://127.0.0.1:5270' && !url.pathname.startsWith('/api/')) return route.continue();
    // The app preloads web fonts. Never resolve or fetch them during this test.
    if (url.hostname !== 'fonts.googleapis.com' && url.hostname !== 'fonts.gstatic.com') {
      problems.push('Unexpected outbound request: ' + url.origin);
    }
    return route.abort();
  });
  await context.routeWebSocket('**/*', socket => {
    // Leave Vite HMR and the dashboard socket disconnected.
    socket.onMessage(message => {
      if (markers.some(value => message.toString().includes(value))) problems.push('Telegram data in WebSocket');
    });
  });
  await serveDashboard(page, { theme: mobile ? 'dark' : 'light' });
  await installTelegramWorker(page);
  await page.route(api + '/**', async route => {
    const request = route.request();
    const url = request.url();
    const contents = [url, request.postData() ?? '', JSON.stringify(request.headers())].join(' ');
    if (markers.some(value => contents.includes(value))) problems.push('Telegram data in hub request');
    if (url === flag) {
      flags.push(request.method());
      if (request.postData()) problems.push('Unexpected flag payload');
      return route.fulfill({ json: { enabled } });
    }
    if (/telegram|tdweb|tdlib/i.test(contents)) problems.push('Unexpected Telegram API request');
    return route.fallback();
  });
  const checked = page.waitForResponse(flag);
  await page.goto('/dashboard');
  await checked;
  if (mobile) await page.locator('[data-mobile-sidebar-open]:visible, [data-sidebar-expand-btn]:visible').first().tap();
  await expect(page.locator(root)).toBeVisible();
  return async (selected: number, workers = selected ? 1 : 0) => {
    const log = await page.evaluate(() => window.tdTest);
    expect(log.unexpected).toEqual([]);
    expect(log.workers).toBe(workers);
    expect([...new Set(log.history)].sort()).toEqual(peers.slice(0, selected).map(p => p.id));
    expect(flags).toEqual(['GET']);
    const stored = await page.evaluate(values => {
      const contents = JSON.stringify([localStorage, sessionStorage, location.href]);
      return values.some(value => contents.includes(value));
    }, markers);
    expect(stored, 'Telegram data in web storage or the URL').toBe(false);
    expect(problems).toEqual([]);
  };
}

async function signIn(page: Page, count: number, media = false) {
  if (media) await page.locator('[data-mode-btn="media"]').click();
  const source = page.locator(media ? galleryRoot + ' .gs-row-main' : root);
  await expect(source).toBeEnabled();
  await source.click();
  const dialog = page.locator('.tg-dialog');
  await expect(dialog.locator('[data-tg-connect]')).toBeVisible();
  expect(await page.evaluate(() => window.tdTest.workers)).toBe(0);
  await dialog.locator('[data-tg-connect]').click();
  const tel = dialog.locator('input[type="tel"]');
  await tel.fill(phone);
  await tel.press('Enter');
  const otp = dialog.locator('input[autocomplete="one-time-code"]');
  await expect(otp).toHaveValue('');
  await otp.fill(code);
  await otp.press('Enter');
  await expect(dialog.locator('[data-peer-id="700020"]')).toContainText('Избранное');
  await expect(dialog.locator('[data-peer-id]')).toHaveCount(peers.length + 1);
  expect(await page.evaluate(() => window.tdTest.history)).toEqual([]);
  for (const peer of peers.slice(0, count)) await dialog.locator('[data-peer-id="' + peer.id + '"]').click();
  if (count) await dialog.getByRole('button', { name: 'Применить · ' + count }).click();
  else await dialog.getByRole('button', { name: 'Отмена' }).click();
  await expect(dialog).toHaveCount(0);
}

async function shot(page: Page, name: string) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: process.env.SHOT_DIR + '/' + name + '.png', animations: 'disabled' });
  }
}

async function swipe(page: Page, left: boolean) {
  const cdp = await page.context().newCDPSession(page);
  const width = page.viewportSize()!.width;
  const touch = (x: number) => [{ x, y: 490, id: 1 }];
  const from = left ? width - 65 : 85;
  const to = left ? 85 : width - 65;
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: touch(from) });
    for (let i = 1; i <= 10; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: touch(from + (to - from) * i / 10) });
    }
    await expect(page.locator('.tg-track')).toHaveAttribute('data-phase', 'dragging');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('.tg-track')).toHaveAttribute('data-phase', 'idle');
    if (left) await expect(page.locator('.tg-chat')).toBeInViewport({ ratio: 0.95 });
    else await expect(page.locator('.tg-chat')).not.toBeInViewport();
  } finally { await cdp.detach(); }
}

test('off keeps both Telegram entries disabled and never starts TDLib', async ({ page }) => {
  const verify = await dashboard(page, false);
  await expect(page.locator(root)).toBeDisabled();
  await page.locator('[data-mode-btn="media"]').click();
  await expect(page.locator(galleryRoot)).toBeDisabled();
  await expect(page.locator('.tg-dialog')).toHaveCount(0);
  await verify(0);
});

test('cancelling initial chat selection releases the session without reading history', async ({ page }) => {
  const verify = await dashboard(page, true);
  await signIn(page, 0);
  await expect.poll(() => page.evaluate(() => window.tdTest.terminated)).toBe(1);
  await expect(page.locator('.tg-source')).toHaveCount(0);
  await verify(0, 1);
});

test('two local folders, shared timeline, viewer, source message and return to Files', async ({ page }) => {
  const verify = await dashboard(page, true);
  await signIn(page, 2);
  await expect(page.locator('main.dashboard')).toContainText(peers[0]!.title);
  await expect(page.locator('main.dashboard')).not.toContainText(peers[2]!.title);
  await expect(page.locator('main.dashboard')).toContainText(peers[1]!.title);
  await expect(page.locator('[data-sidebar-home-btn].active')).toHaveCount(0);
  await shot(page, 'desktop-files');
  await page.locator('[data-mode-btn="media"]').click();
  await expect(page.locator(photos)).toHaveCount(2);
  await expect(page.locator(photos + ' img[src^="blob:"]')).toHaveCount(2);
  await expect(page.locator('.tg-dialog')).toHaveCount(0);
  await expect(page.locator('[data-gallery-section].active')).toHaveCount(0);
  await shot(page, 'desktop-media');
  await page.locator(photos).first().press('Enter');
  await expect(page.locator('[data-viewer-meta]')).toContainText('QA-Orbit');
  await expect(page.locator('[data-viewer-image]')).toHaveAttribute('src', /^blob:/);
  await page.locator('[data-tg-message]:visible').click();
  await expect(page.locator('.tg-chat')).toContainText('QA-Orbit message');
  await expect(page.locator('.tg-chat')).not.toContainText('QA-Comet message');
  await expect(page.locator('.tg-chat textarea, .tg-chat [contenteditable="true"]')).toHaveCount(0);
  await expect(page.locator('.tg-chat')).toHaveCSS('opacity', '1');
  await expect(page.locator('.tg-chat')).toBeInViewport({ ratio: 0.97 });
  await expect(page.locator('.tg-chat .tg-attachments .target')).toHaveCount(1);
  await shot(page, 'desktop-source');
  await page.locator('.tg-chat header button').last().click();
  await expect(page.locator('.tg-chat')).toHaveCount(0);
  await expect(page.locator('[data-viewer-meta]')).toContainText('QA-Orbit');
  await page.locator('[data-viewer-close]').click();
  await expect(page.locator(photos)).toHaveCount(2);
  await page.locator('[data-mode-btn="files"]').click();
  await expect(page.locator('main.dashboard')).toContainText('QA-Comet');
  await expect(page.locator(photos)).toHaveCount(0);
  await verify(2);
});

test('the attachment menu returns to the same file and photo without publishing either', async ({ page }) => {
  const verify = await dashboard(page, true);
  await signIn(page, 1);
  const item = page.locator('.tg-chat .tg-attachments [data-attachment]').first();
  await item.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Показать в ленте' }).click();
  await expect(page.locator(photos)).toHaveCount(1);
  await expect(page.locator('.tg-chat')).toHaveCount(0);
  await page.locator('[data-tg-chat]').click();
  await page.locator('.tg-attachment-date button').first().click();
  await page.getByRole('menuitem', { name: 'Показать в Файлах' }).click();
  await expect(page.locator('[data-select-key^="tg-file:"][data-selected="true"]')).toHaveCount(1);
  await verify(1);
});

test('Media opens directly, filters one chat, restores both and disconnects locally', async ({ page }) => {
  const verify = await dashboard(page, true);
  await signIn(page, 2, true);
  const choice = page.locator('[data-tg-choice]:visible');
  const dialog = page.locator('.tg-dialog');
  await expect(page.locator(photos)).toHaveCount(2);
  await expect(choice).toContainText('Все чаты');
  await choice.click();
  await dialog.locator('[data-peer-id="870020002"]').click();
  await expect(choice).toContainText('QA-Comet');
  await expect(page.locator(photos)).toHaveCount(1);
  await expect(page.locator(photos)).toHaveAttribute('data-file-id', /870020002/);
  await expect(page.locator('.tg-chat')).toContainText('QA-Comet message');
  await choice.click();
  await dialog.getByRole('button', { name: 'Все чаты' }).click();
  await expect(page.locator(photos)).toHaveCount(2);
  await expect(page.locator('.tg-chat')).toHaveCount(0);
  await choice.click();
  await dialog.getByRole('button', { name: 'Подключение Telegram' }).click();
  await dialog.getByRole('button', { name: 'Отключить' }).click();
  await expect(page.locator('.tg-source')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.tdTest.terminated)).toBe(1);
  await expect(page.getByText(/QA-Orbit|QA-Comet/)).toHaveCount(0);
  await verify(2);
});

test.describe('mobile', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  test('swiping the folder and feed opens the selected conversation and returns', async ({ page }) => {
    const verify = await dashboard(page, true, true);
    await signIn(page, 1);
    await expect(page.locator('[data-select-key^="tg-file:"]')).toHaveCount(1);
    await expect(page.locator('[data-tg-choice]:visible')).toContainText('QA-Orbit');
    await shot(page, 'phone-files');
    await swipe(page, true);
    await expect(page.locator('.tg-chat')).toContainText('QA-Orbit message');
    await shot(page, 'phone-conversation');
    await swipe(page, false);
    await page.locator('[data-mobile-tab="gallery"]').tap();
    await expect(page.locator(photos)).toHaveCount(1);
    await shot(page, 'phone-media');
    await swipe(page, true);
    await expect(page.locator('.tg-chat')).toContainText('QA-Orbit message');
    await swipe(page, false);
    await page.locator(photos).first().tap();
    await expect(page.locator('[data-viewer-image]')).toHaveAttribute('src', /^blob:/);
    await page.locator('[data-viewer-mobile-more]').tap();
    await page.locator('[data-tg-message]:visible').tap();
    await expect(page.locator('.tg-chat .tg-attachments .target')).toBeInViewport();
    await expect(page.locator('.tg-track')).toHaveAttribute('data-phase', 'idle');
    await swipe(page, false);
    await expect(page.locator('[data-viewer-image]')).toHaveAttribute('src', /^blob:/);
    await shot(page, 'phone-return');
    await page.locator('[data-viewer-close]').tap();
    await page.locator('[data-mobile-tab="explorer"]').tap();
    await expect(page.locator(photos)).toHaveCount(0);
    await expect(page.locator('[data-tg-choice]:visible')).toContainText('QA-Orbit');
    await verify(1);
  });
});
