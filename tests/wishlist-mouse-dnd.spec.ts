/** Reordering wishes with a mouse in the masonry grid: tiles of different heights, in a real browser. */
import { expect, test, type Page } from '@playwright/test';
import { middle, open, order } from './support/wishlist-dnd';

test.use({ viewport: { width: 1440, height: 900 } });

/**
 * How far the tile stands from the cursor, and how near the browser's own grid could put it at best:
 * every place in the list is tried for real (`order` moves grid items without touching the DOM).
 */
const distances = (page: Page, id: string, at: { x: number; y: number }) => page.evaluate(([own, x, y]) => {
  const grid = document.querySelector<HTMLElement>('.wl-grid')!;
  const slots = Array.from(grid.querySelectorAll<HTMLElement>('.wl-slot'));
  const tile = slots.find((slot) => slot.dataset.slotId === own)!;
  const rest = slots.filter((slot) => slot !== tile);
  const away = () => {
    const box = grid.getBoundingClientRect();
    const card = tile.firstElementChild as HTMLElement;
    const [left, top] = [box.left + tile.offsetLeft, box.top + tile.offsetTop];
    return Math.hypot(Math.max(left - x, 0, x - left - card.offsetWidth), Math.max(top - y, 0, y - top - card.offsetHeight));
  };
  const now = away();
  const best = Math.min(...rest.map((_, index) => {
    rest.forEach((slot, i) => { slot.style.order = String(i < index ? i : i + 1); });
    tile.style.order = String(index);
    return away();
  }));
  slots.forEach((slot) => { slot.style.order = ''; });
  return { now, best };
}, [id, at.x, at.y] as const);

async function drag(page: Page, path: Array<{ x: number; y: number }>, pause = 16) {
  const orders: string[] = [(await order(page)).join()];
  await page.mouse.move(path[0]!.x, path[0]!.y);
  await page.mouse.down();
  for (let leg = 1; leg < path.length; leg += 1) {
    const [a, b] = [path[leg - 1]!, path[leg]!];
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 9);
    for (let i = 1; i <= steps; i += 1) {
      await page.mouse.move(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
      await page.waitForTimeout(pause);
      const now = (await order(page)).join();
      if (orders.at(-1) !== now) orders.push(now);
    }
  }
  return orders;
}

test('a tile goes where the cursor is, without swapping back and forth on the way', async ({ page }) => {
  const { saved, errors } = await open(page);
  const from = await middle(page, 'w-0');
  const to = await middle(page, 'w-3');
  const orders = await drag(page, [from, to]);
  expect(new Set(orders).size, orders.join('\n')).toBe(orders.length);
  await page.mouse.up();
  await expect(page.locator('.wl-drag-proxy')).toHaveCount(0);
  const { now, best } = await distances(page, 'w-0', to);
  expect(now).toBeLessThanOrEqual(best + 10);
  expect(saved).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('a still cursor gets the tile even when it stops right after entering', async ({ page }) => {
  await open(page);
  const from = await middle(page, 'w-0');
  const to = await middle(page, 'w-2');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y);
  const mid = await middle(page, 'w-1');
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.move(to.x, to.y);
  await page.waitForTimeout(600);
  expect((await order(page)).indexOf('w-0')).toBe(2);
  await page.mouse.up();
});

test('neighbours glide to their new places from where they are, even when the glide is interrupted', async ({ page }) => {
  await open(page);
  const path = [];
  for (const id of ['w-0', 'w-1', 'w-2', 'w-5', 'w-4', 'w-3']) path.push(await middle(page, id));
  // Almost frozen animations: whatever still moves far between two frames is a jump, not a glide.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Animation.enable');
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.005 });
  await page.evaluate(() => {
    const jumps: string[] = [];
    (window as any).__jumps = jumps;
    let before = new Map<string, DOMRect>();
    const tick = () => {
      const now = new Map(Array.from(document.querySelectorAll<HTMLElement>('.wl-slot[data-slot-id^="w-"]'), (el) => [el.dataset.slotId!, el.getBoundingClientRect()] as const));
      now.forEach((box, id) => {
        const was = before.get(id);
        const far = was ? Math.hypot(box.left - was.left, box.top - was.top) : 0;
        if (far > 40) jumps.push(`${id}: ${Math.round(far)}px`);
      });
      before = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const orders = await drag(page, path);
  expect(orders.length).toBeGreaterThan(3);
  expect(await page.evaluate(() => (window as any).__jumps)).toEqual([]);
});

test('the dropped tile lands exactly in its slot', async ({ page }) => {
  await open(page);
  const from = await middle(page, 'w-0');
  const to = await middle(page, 'w-4');
  await drag(page, [from, to], 8);
  await page.evaluate(() => {
    const proxy = document.querySelector('.wl-drag-proxy')!;
    new MutationObserver((_, self) => {
      if (proxy.isConnected) return;
      self.disconnect();
    }).observe(document.body, { childList: true });
    const last = { left: 0, top: 0 };
    (window as any).__last = last;
    const tick = () => {
      if (!proxy.isConnected) return;
      const m = new DOMMatrix(getComputedStyle(proxy).transform);
      last.left = m.m41;
      last.top = m.m42;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.mouse.up();
  await expect(page.locator('.wl-drag-proxy')).toHaveCount(0);
  await page.waitForTimeout(400);
  const landed = await page.evaluate(() => (window as any).__last as { left: number; top: number });
  const slot = (await page.locator('.wl-slot[data-slot-id="w-0"]').boundingBox())!;
  expect(Math.hypot(landed.left - slot.x, landed.top - slot.y)).toBeLessThan(25);
});
