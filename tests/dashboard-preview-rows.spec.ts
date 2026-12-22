import { expect, test } from '@playwright/test';
import { openDashboardFolder, PNG, serveDashboard } from './support/fake-dashboard-server';

test('folders, documents and files are square tiles of one size, on a desktop and on a phone', async ({ page }) => {
  const desktop = { width: 1440, height: 900 };
  await page.setViewportSize(desktop);
  await serveDashboard(page);
  await page.route('**/api/drive/thumbs/links', async (route) => {
    const { fileIds } = route.request().postDataJSON() as { fileIds: string[] };
    const links = Object.fromEntries(fileIds.map(id => [id, { status: 'ready', url: `/api/test-thumb/${id}` }]));
    await route.fulfill({ json: { links } });
  });
  await page.route(/\/api\/(thumbnails|test-thumb)\//, route => route.fulfill({ contentType: 'image/png', body: PNG }));
  await page.goto('/dashboard');
  await page.waitForSelector('[data-dashboard-view="recent"]');
  await openDashboardFolder(page, 'folder-a');

  const tiles = page.locator('.folder-manager-body .q-tile');
  await expect(page.locator('[data-folder-file="f-sea"] [data-tile-preview]')).toHaveAttribute('src', /test-thumb\/f-sea/);

  async function checkSizes() {
    await expect(async () => {
      // Layout sizes: the folder slides in, and a transform must not count.
      const sizes = await tiles.evaluateAll((els) => els.map((el) => [(el as HTMLElement).offsetWidth, (el as HTMLElement).offsetHeight]));
      expect(sizes.length).toBeGreaterThan(6);
      const [width] = sizes[0]!;
      for (const [w, h] of sizes) {
        expect(Math.abs(w! - width!)).toBeLessThanOrEqual(2);
        expect(Math.abs(h! - width!)).toBeLessThanOrEqual(2);
      }
    }).toPass({ timeout: 5000 });
  }

  await checkSizes();
  await page.setViewportSize({ width: 390, height: 844 });
  await checkSizes();
});
