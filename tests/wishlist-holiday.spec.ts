import { test, expect, type Locator } from '@playwright/test';
import { open } from './support/wishlist-dnd';

const items = ['Книга «Ночной сад»', 'Поездка в горы', 'Ёлочные игрушки', 'Лыжи'].map((title, order) => ({
  id: 'w-' + order, order, title, priority: order === 0 || order === 3 ? 'normal' : 'high',
  description: 'Желание на Новый год', url: null, imageUrl: null, archivedAt: null,
  allowMultiple: false, fulfilled: false,
}));

const painted = (target: Locator) => target.evaluateAll(elements => elements.length > 0 && elements.every(element => {
  const c = element as HTMLCanvasElement;
  return c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 130);
}));

for (const phone of [false, true]) {
  test.describe(phone ? 'phone' : 'desktop', () => {
    test.use({
      viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 920 },
      isMobile: phone, hasTouch: phone, reducedMotion: phone ? 'reduce' : 'no-preference',
    });
    test('winter cards, bauble and both letter forms', async ({ page }) => {
      const { errors } = await open(page, { role: 'owner', viewerMode: 'owner', items });
      await page.route('**/api/interactive-templates/wl-1/wishlist/items/w-0', route =>
        route.fulfill({ json: { ...items[0], ...route.request().postDataJSON() } }));
      if (phone) {
        await page.addInitScript(() => localStorage.setItem('qcanva:theme:v1', 'light'));
        await page.reload();
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
      }
      const card = page.getByTestId('wl-card').first();
      const filter = page.locator('[data-filter="hot"] .wl-flame-canvas');
      await expect.poll(() => painted(filter)).toBe(true);
      for (const plant of ['rowan', 'spruce']) {
        const branches = page.locator('.wl-card.is-hot [data-plant="' + plant + '"]');
        await expect(branches).toHaveCount(2);
        await expect.poll(() => painted(branches)).toBe(true);
      }
      const toggle = card.getByTestId('wl-hot-toggle');
      if (phone) await toggle.tap();
      else { await card.hover(); await toggle.click(); }
      if (!phone) {
        await expect(card).toHaveAttribute('data-gathering', /out|flying/);
        await expect(card.locator('[data-growing]')).toHaveCount(2);
        await expect(card).toHaveCSS('--bauble-lit', '0.000');
      }
      await expect(card.locator('.star-bud')).toHaveCount(10);
      await expect(card).not.toHaveAttribute('data-gathering', /.+/, { timeout: 7500 });
      await expect(card.locator('[data-growing]')).toHaveCount(0);
      await expect.poll(() => painted(card.locator('.wl-flame-canvas'))).toBe(true);
      await expect.poll(() => painted(card.locator('.twig-growth'))).toBe(true);
      await expect(card).not.toHaveAttribute('data-wave-phase', /.+/);
      if (process.env.SHOT_DIR) await page.screenshot({ path: process.env.SHOT_DIR + '/board-' + phone + '.png' });
      const title = card.locator('.wl-card-title');
      if (!phone) {
        const box = (await card.boundingBox())!;
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 22, y + 16, { steps: 4 });
        await expect(page.locator('.wl-drag-proxy .wl-flame-canvas')).toHaveCSS('width', '48px');
        await page.mouse.up();
        await expect(page.locator('.wl-drag-proxy')).toHaveCount(0);
      }
      if (phone) await title.tap();
      else await title.dblclick();
      const dialog = page.getByRole('dialog');
      const envelope = dialog.locator('.wl-addressed-envelope');
      if (phone) {
        await expect(dialog.getByTestId('modal-close')).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await expect(dialog.getByTestId('item-save')).toBeFocused();
      }
      await expect(dialog).toHaveAttribute('data-wish-mode', 'edit');
      await expect(envelope).toBeVisible();
      await envelope.evaluate(el => (el as HTMLImageElement).decode());
      await expect(dialog.getByTestId('item-title')).toHaveValue(items[0]!.title);
      if (process.env.SHOT_DIR) await dialog.screenshot({ path: process.env.SHOT_DIR + '/editor-' + phone + '.png' });
      await dialog.getByTestId('item-title').fill('Книга о путешествиях');
      await dialog.getByTestId('item-save').click();
      await expect(title).toHaveText('Книга о путешествиях');
      await page.getByTestId('wl-top-add').click();
      await expect(dialog).toHaveAttribute('data-wish-mode', 'create');
      await expect(envelope).toBeVisible();
      await dialog.getByTestId('modal-close').click();
      await page.getByTestId('wl-winter-toggle').click();
      await expect(page.locator('.twig-growth,.rime-glint')).toHaveCount(0);
      await expect(card).toHaveClass(/is-hot/);
      expect(errors).toEqual([]);
    });
  });
}
