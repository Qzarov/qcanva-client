/** What only a real browser shows on a wish card: the guest badge next to the title, the fire after a lost WebGL context. */
import { expect, test } from '@playwright/test';
import { open } from './support/wishlist-dnd';

const PHOTO = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="260"><rect width="400" height="260" fill="#478"/></svg>');
const mine = (id: string, title: string, imageUrl: string | null = null) => ({
  id, title, description: 'Короткое описание', url: null, imageUrl, priority: 'normal', allowMultiple: false, order: Number(id.slice(2)),
  reservations: [{ id: `r-${id}`, guestName: 'Маша', guestNote: null, isMine: true }],
});
const BADGE = '.wl-tag-pill.is-mine:not(.wl-booker)';
const BOOKED = [
  mine('w-0', 'Беспроводные наушники с шумоподавлением и чехлом для поездок'),
  mine('w-1', 'Чай'),
  mine('w-2', 'Оченьдлинноеслововназваниикотороенеразбиваетсяпробелами'),
  mine('w-3', 'Настольная лампа с тёплым светом для чтения', PHOTO),
];

for (const [name, viewport] of [['phone', { width: 360, height: 800 }], ['desktop', { width: 1440, height: 900 }]] as const) {
  for (const locale of ['ru', 'en']) {
    test(`«Ваша бронь» never covers the title (${name}, ${locale})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await open(page, { role: 'read', viewerMode: 'guest', items: BOOKED });
      if (locale === 'en') {
        await page.addInitScript(() => localStorage.setItem('qcanva:locale', 'en'));
        await page.reload();
      }
      await expect(page.locator(BADGE)).toHaveCount(BOOKED.length);
      if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/badge-${name}-${locale}.png` });
      const covered = await page.locator('.wl-card').evaluateAll((cards, badgeSelector) => cards.flatMap((card) => {
        const badge = card.querySelector(badgeSelector)!.getBoundingClientRect();
        const text = document.createRange();
        text.selectNodeContents(card.querySelector('.wl-card-title')!.lastChild!);
        // The box of a font is a bit taller than its letters, so 2px of it may touch the badge.
        const hit = Array.from(text.getClientRects()).some((line) => line.left < badge.right && line.right > badge.left && line.top + 2 < badge.bottom && line.bottom - 2 > badge.top);
        const box = card.getBoundingClientRect();
        const outside = badge.right > box.right || badge.left < box.left;
        return hit || outside ? [(card as HTMLElement).dataset.itemId] : [];
      }), BADGE);
      expect(covered).toEqual([]);
    });
  }
}

test('the fire comes back by itself after the browser takes the WebGL context away', async ({ page }) => {
  // Force the shader fallback even after the shared flame atlas would have loaded.
  await page.route('**/bauble-flame*.webp*', route => route.request().resourceType() === 'image' ? route.abort() : route.fallback());
  await page.addInitScript(() => {
    const contexts: WebGLRenderingContext[] = [];
    (window as any).__gl = contexts;
    const real = HTMLCanvasElement.prototype.getContext as (...args: unknown[]) => unknown;
    (HTMLCanvasElement.prototype as any).getContext = function getContext(...args: unknown[]) {
      const context = real.apply(this, args);
      if (args[0] === 'webgl' && context) contexts.push(context as WebGLRenderingContext);
      return context;
    };
  });
  await open(page, { role: 'owner', viewerMode: 'owner', items: [{ ...BOOKED[1], priority: 'high', fulfilled: false, archivedAt: null, reservations: undefined }] });
  const contexts = () => page.evaluate(() => ((window as any).__gl as WebGLRenderingContext[]).map((gl) => gl.isContextLost()));
  const flame = () => page.locator('.wl-card .wl-flame-canvas').evaluate((el) => {
    const canvas = el as HTMLCanvasElement;
    return canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.some((value, i) => i % 4 === 3 && value > 12);
  });
  await expect.poll(contexts).toEqual([false]);
  await expect.poll(flame).toBe(true);
  for (const lost of [1, 2]) {
    await page.evaluate(() => ((window as any).__gl as WebGLRenderingContext[]).at(-1)!.getExtension('WEBGL_lose_context')!.loseContext());
    await expect.poll(contexts, { timeout: 8000 }).toEqual([...Array(lost).fill(true), false]);
    await expect.poll(flame).toBe(true);
  }
});
