import { expect, test } from '@playwright/test';
import { serveDashboard } from './support/fake-dashboard-server';

test.use({ viewport: { width: 1280, height: 1160 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });

test('dense file grid has gaps and a fast stroke cuts only the snowy side', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await serveDashboard(page, { theme: 'dark' });
  await page.addInitScript(() => {
    localStorage.setItem('qspace:desktopTileCols', '7');
    localStorage.setItem('qspace:sidebarCollapsed', 'true');
    localStorage.setItem('qspace:viewMode', 'grid');
  });
  const items = Array.from({ length: 36 }, (_, i) => ({
    id: 'tile-' + i,
    name: 'Заметка ' + i + '.txt',
    kind: 'file',
    mime: 'text/plain',
    sizeBytes: 2048,
    folderId: 'folder-a',
    ownerId: 'user-1',
    updatedAt: new Date().toISOString(),
    sortDate: new Date().toISOString(),
  }));
  await page.route('**/api/drive/folders/folder-a/items**', (route) => {
    const media = new URL(route.request().url()).searchParams.get('slice') === 'media';
    return route.fulfill({ json: { items: media ? [] : items, nextCursor: null } });
  });
  await page.goto('/files/folder-a');
  const tiles = page.locator('.q-tile > canvas[data-cover]');
  await expect(tiles.nth(35)).toBeAttached();
  const count = await tiles.count();
  const full = await page.locator('.q-tile > canvas[data-cover="full"]').count();
  expect(full).toBeGreaterThan(0);
  expect(full).toBeLessThan(count / 4);
  const banks = page.locator('.q-tile > canvas[data-cover="edge"]');
  // Locate an actual strip of opaque snow well below the old horizontal hit band.
  const bank = await banks.evaluateAll((elements) => {
    for (const [index, el] of elements.entries()) {
      const c = el as HTMLCanvasElement,
        { width: w } = c;
      const rect = c.getBoundingClientRect();
      if (rect.top < 100 || rect.top + 70 >= innerHeight) continue;
      for (const sign of [1, -1]) {
        const data = c.getContext('2d')!.getImageData(sign === 1 ? 0 : w - 12, 46, 12, 8).data;
        if (data.filter((v, i) => i % 4 === 3 && v > 128).length > 18)
          return { index, sign, x: rect.left + (sign === 1 ? 5 : w - 5), y: rect.top + 50 };
      }
    }
    return null;
  });
  if (!bank) throw Error('No visible snow bank to brush');
  const target = banks.nth(bank.index);
  const coverage = () =>
    target.evaluate((el, sign) => {
      const c = el as HTMLCanvasElement;
      const area = (x: number, y: number, w: number, h: number) =>
        c
          .getContext('2d')!
          .getImageData(x, y, w, h)
          .data.reduce((n, v, i) => n + (i % 4 === 3 ? v : 0), 0);
      return { side: area(sign === 1 ? 0 : c.width - 12, 46, 12, 8), top: area(20, 0, c.width - 40, 28) };
    }, bank.sign);
  await page.mouse.move(bank.x + 28 * bank.sign, bank.y);
  const before = await coverage();
  expect(before.side).toBeGreaterThan(0);
  expect(before.top).toBeGreaterThan(0);
  await page.mouse.move(bank.x - 7 * bank.sign, bank.y);
  await expect.poll(async () => (await coverage()).side).toBeLessThan(before.side * 0.4);
  expect((await coverage()).top).toBeGreaterThan(before.top * 0.9);
  await expect.poll(async () => (await coverage()).side, { timeout: 11500 }).toBeGreaterThan(before.side * 0.9);
  if (process.env.SHOT_DIR) await page.screenshot({ path: process.env.SHOT_DIR + '/snow-grid.png' });
  expect(errors).toEqual([]);
});
