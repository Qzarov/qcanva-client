/** A wishlist of nine wishes (every third one is tall) on a mocked API, for the reorder specs. */
import { expect, type Page } from '@playwright/test';
import { serveDashboard } from './fake-dashboard-server';

const API = 'http://localhost:3001/api';
const LONG = 'Подробное описание желания, которое занимает несколько строк на телефоне и делает карточку заметно выше соседних. '.repeat(3);
const WISHES = Array.from({ length: 9 }, (_, i) => ({
  id: `w-${i}`, title: `Желание ${i}`, description: i % 3 === 1 ? LONG : 'Короткое описание', url: null, imageUrl: null,
  priority: 'normal', allowMultiple: false, fulfilled: false, archivedAt: null, order: i,
}));

export async function open(page: Page, as: { role: string; viewerMode: string; items: unknown[] } = { role: 'owner', viewerMode: 'owner', items: WISHES }) {
  const saved: string[][] = [];
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await serveDashboard(page, { theme: 'dark' });
  await page.addInitScript(() => {
    localStorage.setItem('qcanva:locale', 'ru');
    const seen: string[] = [];
    (window as any).__seen = seen;
    for (const type of ['pointercancel', 'contextmenu']) {
      window.addEventListener(type, (e) => setTimeout(() => seen.push(`${type}${e.defaultPrevented ? ':prevented' : ''}`)), true);
    }
  });
  await page.route(`${API}/interactive-templates/wl-1`, (route) => route.fulfill({ json: {
    id: 'wl-1', title: 'Мой ДР', templateType: 'wishlist', role: as.role, data: {}, updatedAt: new Date().toISOString(),
  } }));
  await page.route(`${API}/interactive-templates/wl-1/wishlist`, (route) => route.fulfill({ json: {
    ...as, title: 'Мой ДР', eventDate: null, description: '', imageToken: null, imageTokenExpiresAt: null,
  } }));
  await page.route(`${API}/interactive-templates/wl-1/wishlist/order`, (route) => {
    saved.push((route.request().postDataJSON() as { itemIds: string[] }).itemIds);
    return route.fulfill({ status: 204 });
  });
  await page.goto('/templates/wl-1');
  // The first page of a run waits for the dev server to compile the app.
  await expect(page.locator('.wl-card').first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(500);
  return { saved, errors };
}

export const order = (page: Page) => page.locator('.wl-grid .wl-slot[data-slot-id^="w-"]').evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.slotId));
export const scrollTop = (page: Page) => page.locator('.wl-page').evaluate((el) => el.scrollTop);
export const seen = (page: Page) => page.evaluate(() => (window as any).__seen as string[]);
export const middle = async (page: Page, id: string) => {
  const box = (await page.locator(`.wl-slot[data-slot-id="${id}"] .wl-card`).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, top: box.y, bottom: box.y + box.height };
};
