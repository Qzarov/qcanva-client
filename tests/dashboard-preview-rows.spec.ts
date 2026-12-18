import { expect, test } from '@playwright/test';
import { openDashboardFolder, PNG, serveDashboard } from './support/fake-dashboard-server';

test('folder previews adapt to large file previews in their own row after resize', async ({ page }) => {
  test.skip(process.env.VITE_QSPACE_ALIGN_ROW_PREVIEWS_ENABLED !== '1', 'Row alignment is disabled');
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

  const grid = page.locator('.folder-manager-body .dash-grid').last();
  const resources = grid.locator('.resource-thumb-loaded');
  const file = grid.locator('[data-folder-file="f-sea"] .folder-file-thumb');
  await expect(resources).toHaveCount(2);
  await expect(file.locator('img')).toHaveAttribute('src', /test-thumb\/f-sea/);

  async function checkRow(mixed: boolean) {
    await expect(async () => {
      const large = (await file.boundingBox())!;
      expect(large.height).toBeGreaterThan(large.width * 0.85);
      const first = (await resources.first().boundingBox())!;
      for (const thumb of await resources.all()) {
        const box = (await thumb.boundingBox())!;
        expect(Math.abs(box.y - first.y)).toBeLessThanOrEqual(2);
        if (mixed) {
          for (const key of ['width', 'height', 'y'] as const) {
            expect(Math.abs(box[key] - large[key])).toBeLessThanOrEqual(2);
          }
        } else {
          expect(large.y).toBeGreaterThan(box.y + box.height);
          expect(Math.abs(box.height - box.width * 630 / 1200)).toBeLessThanOrEqual(2);
        }
      }
    }).toPass({ timeout: 5000 });
  }

  await checkRow(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await checkRow(false);
  await page.setViewportSize(desktop);
  await checkRow(true);
});
