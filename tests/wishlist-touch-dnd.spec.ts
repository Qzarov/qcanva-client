/** Reordering wishes with a finger. Real browser touches (CDP), because jsdom has neither native panning nor `pointercancel`. */
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { middle, open as openWishlist, order, scrollTop, seen } from './support/wishlist-dnd';

const open = async (page: Page) => ({ ...(await openWishlist(page)), touch: await page.context().newCDPSession(page) });
const finger = {
  down: (cdp: CDPSession, x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }),
  move: (cdp: CDPSession, x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }),
  up: (cdp: CDPSession) => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
};
async function glide(page: Page, cdp: CDPSession, x: number, from: number, to: number, steps = 24) {
  for (let i = 1; i <= steps; i += 1) {
    await finger.move(cdp, x, from + ((to - from) * i) / steps);
    await page.waitForTimeout(16);
  }
}

test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

test('a held card follows the finger past its neighbour and the list stays still', async ({ page }) => {
  const { saved, errors, touch } = await open(page);
  const from = await middle(page, 'w-0');
  const to = await middle(page, 'w-1');
  const y0 = from.top + 20;
  await finger.down(touch, from.x, y0);
  // A real finger trembles while it waits.
  await finger.move(touch, from.x + 3, y0 + 5);
  await finger.move(touch, from.x, y0);
  await page.waitForTimeout(450);
  await expect(page.locator('.wl-drag-proxy')).toHaveCount(1);
  await glide(page, touch, from.x, y0, to.y);
  await expect(page.locator('.wl-drag-proxy')).toHaveCount(1);
  expect((await seen(page)).filter((e) => e === 'pointercancel')).toEqual([]);
  expect(await scrollTop(page)).toBe(0);
  const proxyTop = await page.locator('.wl-drag-proxy').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m42);
  expect(Math.abs(proxyTop - (to.y - 20))).toBeLessThanOrEqual(2);
  await finger.up(touch);
  await expect(page.locator('.wl-drag-proxy')).toHaveCount(0);
  expect((await order(page)).slice(0, 3)).toEqual(['w-1', 'w-0', 'w-2']);
  expect(saved).toHaveLength(1);
  await expect(page.locator('.wl-modal')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a quick swipe over a card scrolls the page and moves nothing', async ({ page }) => {
  const { saved, touch } = await open(page);
  const from = await middle(page, 'w-1');
  await finger.down(touch, from.x, from.y);
  await glide(page, touch, from.x, from.y, from.y - 250, 12);
  await finger.up(touch);
  await page.waitForTimeout(300);
  expect(await scrollTop(page)).toBeGreaterThan(100);
  await expect(page.locator('.wl-drag-proxy')).toHaveCount(0);
  expect(saved).toEqual([]);
});

test('the list scrolls at once after a drop, while the card is still landing', async ({ page }) => {
  const { touch } = await open(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Animation.enable');
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.05 });
  const from = await middle(page, 'w-0');
  const to = await middle(page, 'w-1');
  await finger.down(touch, from.x, from.y);
  await page.waitForTimeout(450);
  await glide(page, touch, from.x, from.y, to.bottom - 20);
  await finger.up(touch);
  await expect(page.locator('.wl-drag-proxy.is-landing')).toHaveCount(1);
  await finger.down(touch, from.x, 700);
  await glide(page, touch, from.x, 700, 400, 12);
  await finger.up(touch);
  await expect(page.locator('.wl-drag-proxy.is-landing')).toHaveCount(1);
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(100);
});

test('a finger resting at the bottom edge keeps scrolling and carries the card along', async ({ page }) => {
  const { saved, touch } = await open(page);
  const from = await middle(page, 'w-0');
  await finger.down(touch, from.x, from.y);
  await page.waitForTimeout(450);
  await glide(page, touch, from.x, from.y, 815);
  const before = await scrollTop(page);
  await page.waitForTimeout(900);
  expect(await scrollTop(page)).toBeGreaterThan(before + 200);
  await finger.up(touch);
  await expect(page.locator('.wl-drag-proxy')).toHaveCount(0);
  expect((await order(page)).indexOf('w-0')).toBeGreaterThan(2);
  expect(saved).toHaveLength(1);
});

test('holding the description lifts the card instead of selecting its text', async ({ page }) => {
  const { touch } = await open(page);
  const box = (await page.locator('.wl-slot[data-slot-id="w-1"] .wl-card-desc').boundingBox())!;
  await finger.down(touch, box.x + 60, box.y + 12);
  await page.waitForTimeout(1100);
  await expect(page.locator('.wl-drag-proxy')).toHaveCount(1);
  expect(await page.evaluate(() => String(getSelection()))).toBe('');
  expect((await seen(page)).filter((e) => e === 'contextmenu' || e === 'pointercancel')).toEqual([]);
  await finger.up(touch);
  await expect(page.locator('.wl-drag-proxy')).toHaveCount(0);
});

test('cards of different heights do not swap back and forth under a still finger', async ({ page }) => {
  const { touch } = await open(page);
  const from = await middle(page, 'w-0');
  const tall = await middle(page, 'w-1');
  const y0 = from.top + 20;
  await finger.down(touch, from.x, y0);
  await page.waitForTimeout(450);
  const orders: string[] = [];
  for (let y = y0; y <= tall.bottom + 40; y += 6) {
    await finger.move(touch, from.x, y);
    await page.waitForTimeout(40);
    const now = (await order(page)).join();
    if (orders.at(-1) !== now) orders.push(now);
  }
  expect(new Set(orders).size, orders.join('\n')).toBe(orders.length);
  expect(orders.length).toBeGreaterThan(1);
  await finger.up(touch);
});

test('B-145: mobile touch reorder includes fulfilled items in order payload and passes strict hub active-item check', async ({ page }) => {
  const activeWishes = [
    { id: 'w-0', title: 'Желание 0', description: 'Первое', url: null, imageUrl: null, priority: 'normal', allowMultiple: false, fulfilled: false, archivedAt: null, order: 0 },
    { id: 'w-1', title: 'Желание 1', description: 'Второе', url: null, imageUrl: null, priority: 'high', allowMultiple: false, fulfilled: false, archivedAt: null, order: 1 },
    { id: 'w-done', title: 'Уже подарили', description: 'Исполнено', url: null, imageUrl: null, priority: 'normal', allowMultiple: false, fulfilled: true, archivedAt: null, order: 2 },
  ];
  const { saved, errors } = await openWishlist(page, { role: 'owner', viewerMode: 'owner', items: activeWishes });
  const touch = await page.context().newCDPSession(page);

  await page.route('http://localhost:3001/api/interactive-templates/wl-1/wishlist/order', (route) => {
    const { itemIds } = route.request().postDataJSON() as { itemIds: string[] };
    const unique = new Set(itemIds);
    if (
      unique.size !== itemIds.length ||
      itemIds.length !== activeWishes.length ||
      !activeWishes.every((w) => unique.has(w.id))
    ) {
      return route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'itemIds must list every active item exactly once' }),
      });
    }
    saved.push(itemIds);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ itemIds }) });
  });

  const from = await middle(page, 'w-0');
  const to = await middle(page, 'w-1');
  const y0 = from.top + 20;
  await finger.down(touch, from.x, y0);
  await page.waitForTimeout(420);
  await expect(page.locator('.wl-drag-proxy')).toHaveCount(1);
  await glide(page, touch, from.x, y0, to.y);
  await finger.up(touch);
  await expect(page.locator('.wl-drag-proxy')).toHaveCount(0);

  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toEqual(['w-1', 'w-0', 'w-done']);
  expect(await order(page)).toEqual(['w-1', 'w-0']);
  await expect(page.locator('.toast-error, [role="alert"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});
