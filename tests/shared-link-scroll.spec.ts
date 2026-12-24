/**
 * The page of a share link (/s/:token) scrolls inside itself: #app is as tall as the window and hides
 * what does not fit, so without its own scroller only the first rows could be reached. Mocked API.
 */

import { expect, test } from '@playwright/test';

const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const photos = Array.from({ length: 72 }, (_, i) => ({
  id: `f-${i + 1}`,
  name: `photo-${i + 1}.jpg`,
  mediaKind: 'image',
  isMedia: true,
  size: 1000,
  previewUrl: PIXEL,
}));

for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1360, height: 820 }]] as const) {
  test(`${name}: the last photo of a share link can be reached by scrolling`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.route('http://localhost:3001/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('http://localhost:3001/api/s/tok-1*', (route) => route.fulfill({
      json: {
        locked: null, token: 'tok-1', targetType: 'space', targetId: 'sp-1', title: 'Поход', role: 'viewer',
        viewHint: 'media', expiresAt: null, authRequired: false, downloadUrl: '/api/s/tok-1/download', items: photos,
      },
    }));
    await page.goto('/s/tok-1');
    const items = page.locator('[data-testid="shared-media-item"]');
    await expect(items).toHaveCount(72);
    await expect(items.last()).not.toBeInViewport();

    await page.mouse.move(viewport.width / 2, viewport.height / 2);
    await expect(async () => {
      await page.mouse.wheel(0, 4000);
      await expect(items.last()).toBeInViewport({ timeout: 300 });
    }).toPass({ timeout: 8000 });

    // The bar with the name and the buttons stays on top while the page moves under it.
    await expect(page.locator('[data-testid="shared-topbar"]')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}
