/** Pictures on the tiles: Smart Frame (whole panoramas/docs, clean 4:3 cover, sharp at every tile size) + T-045 full-bleed format tiles. Mocked API; screenshots only with SHOT_DIR. */
import { expect, test, type Page } from '@playwright/test';
import { FOLDER_FILES, serveDashboard } from './support/fake-dashboard-server';

const SHOTS = process.env.SHOT_DIR;
const API = 'http://localhost:3001/api';
/** What the hub keeps: a photo's or a video's shorter side is 250 (thumbnail) or 1440 (preview). */
const DEFAULT_SHAPES: Record<string, [number, number]> = {
  'f-sea': [3, 2],
  'f-cat': [2, 3],
  'f-huge': [4, 1],
  'f-clip': [9, 16],
  'f-pdf': [210, 297],
};
const hashOf = (id: string) => [...id].map((c) => c.charCodeAt(0).toString(16)).join('').padEnd(64, '0');

/** A ring in the middle shows a distortion, the coloured corners show what is cut. */
const picture = (w: number, h: number, page = false) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" fill="${page ? '#fff' : '#3b7ea1'}"/>
  <circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) * 0.3}" fill="none" stroke="${page ? '#333' : '#fff'}" stroke-width="${Math.min(w, h) * 0.03}"/>
  ${[[0, 0, 'red'], [1, 0, 'gold'], [0, 1, 'lime'], [1, 1, 'magenta']].map(([x, y, c]) => `<rect x="${Number(x) * (w - Math.min(w, h) * 0.12)}" y="${Number(y) * (h - Math.min(w, h) * 0.12)}" width="${Math.min(w, h) * 0.12}" height="${Math.min(w, h) * 0.12}" fill="${c}"/>`).join('')}
</svg>`;

async function open(page: Page, cols: number | null, shapes: Record<string, [number, number]> = DEFAULT_SHAPES) {
  const idOfHash = (hash: string) => Object.keys(shapes).find((id) => hashOf(id) === hash)!;
  await serveDashboard(page, { theme: 'dark' });
  if (cols) await page.addInitScript((n) => localStorage.setItem('qspace:mobileTileCols', String(n)), cols);
  const withHash = (item: any) => (item.kind === 'photo' || item.kind === 'video' ? { ...item, hash: hashOf(item.id), mediaProcessed: true } : item);
  await page.route(/\/api\/drive\/folders\/folder-a\/items/, (route) => {
    const slice = new URL(route.request().url()).searchParams.get('slice');
    const { media, files } = FOLDER_FILES['folder-a']!;
    return route.fulfill({ json: { items: (slice === 'media' ? media : slice === 'files' ? files : [...media, ...files]).map(withHash), nextCursor: null } });
  });
  await page.route(`${API}/media/tokens`, (route) => route.fulfill({ json: { tokens: Object.fromEntries(route.request().postDataJSON().hashes.map((h: string) => [h, 'ok'])), expiresAt: new Date(Date.now() + 3_600_000).toISOString() } }));
  await page.route(/\/api\/media\/[^/]+\/rendition/, (route) => {
    const url = new URL(route.request().url());
    const [w, h] = shapes[idOfHash(url.pathname.split('/')[3]!)]!;
    const k = (url.searchParams.get('size') === 'preview' ? 1440 : 250) / Math.min(w, h);
    return route.fulfill({ contentType: 'image/svg+xml', body: picture(Math.round(w * k), Math.round(h * k)) });
  });
  await page.route(`${API}/drive/thumbs/links`, (route) => route.fulfill({ json: { links: Object.fromEntries(route.request().postDataJSON().fileIds.map((id: string) => [id, id === 'f-zip' ? { status: 'none' } : { status: 'ready', url: `/api/drive/thumbs/${id}?t=ok` }])) } }));
  await page.route(/\/api\/drive\/thumbs\/[^/]+\?t=/, (route) => {
    const url = new URL(route.request().url());
    const [w, h] = shapes[url.pathname.split('/').pop()!] ?? [3, 2];
    // A folder's cover is a photo: the hub has its larger picture behind the same link.
    if (url.searchParams.get('size') === 'preview' && h < w) return route.fulfill({ contentType: 'image/svg+xml', body: picture(2160, 1440) });
    return route.fulfill({ contentType: 'image/svg+xml', body: picture(480, Math.round((480 * h) / w), true) });
  });
  await page.route(/\/api\/thumbnails\//, (route) => {
    const w = new URL(route.request().url()).searchParams.get('size') === 'og' ? 1200 : 600;
    return route.fulfill({ contentType: 'image/svg+xml', body: picture(w, w * 0.525, true) });
  });
  await page.goto('/files/folder-a');
  await page.waitForLoadState('domcontentloaded');
  await expect(page.locator('.q-tile img').first()).toBeVisible();
  await page.waitForTimeout(600);
}

/** How the best picture of each tile is drawn: the part of it that is seen, and picture pixels per screen pixel. */
const drawn = (page: Page) => page.locator('.q-tile').evaluateAll((tiles) => tiles.flatMap((tile) => {
  const img = [...tile.querySelectorAll<HTMLImageElement>('.q-tile-view img')].filter((el) => el.naturalWidth && getComputedStyle(el).opacity === '1').pop();
  if (!img) return [];
  const { offsetWidth: width, offsetHeight: height } = img;
  const fit = getComputedStyle(img).objectFit;
  const kx = width / img.naturalWidth;
  const ky = height / img.naturalHeight;
  const k = fit === 'cover' ? Math.max(kx, ky) : fit === 'contain' ? Math.min(kx, ky) : NaN;
  return [{
    name: tile.querySelector('.q-tile-name')?.textContent?.trim() ?? '',
    fit,
    hasBackdrop: tile.querySelector('.q-tile-back') !== null,
    box: `${width}x${height}`,
    natural: `${img.naturalWidth}x${img.naturalHeight}`,
    seen: Math.min(1, width / (img.naturalWidth * k)) * Math.min(1, height / (img.naturalHeight * k)),
    density: 1 / (k * devicePixelRatio),
  }];
}));

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true } as const;
for (const [name, cols, use] of [
  ['desktop', null, { viewport: { width: 1440, height: 900 } }],
  ['desktop, double pixels', null, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }],
  ['phone, one in a row', 1, PHONE],
  ['phone, two in a row', 2, PHONE],
  ['phone, four in a row', 4, PHONE],
] as const) {
  test.describe(name, () => {
    test.use(use);
    test('pictures are whole, undistorted and sharp, and non-raster files show vector tiles', async ({ page }) => {
      await open(page, cols);
      const seen = new Map<string, Awaited<ReturnType<typeof drawn>>[number]>();
      // One in a row: the lower ones load on the way down.
      for (let i = 0; i < await page.locator('.q-tile').count(); i += 1) {
        await page.locator('.q-tile').nth(i).scrollIntoViewIfNeeded();
        await page.waitForTimeout(cols === 1 ? 700 : 100);
        if (SHOTS && (i === 0 || (cols === 1 && i % 2))) await page.screenshot({ path: `${SHOTS}/${name.replaceAll(/\W+/g, '-')}-${i}.png` });
      }
      for (const one of await drawn(page)) seen.set(one.name, one);
      if (SHOTS) console.log([...seen.values()].map((one) => JSON.stringify(one)).join('\n'));
      expect(seen.size).toBe(8);
      for (const one of seen.values()) {
        expect(one.seen, `${one.name} is cut: ${JSON.stringify(one)}`).toBeGreaterThan(0.99);
        expect(one.density, `${one.name} is soft: ${JSON.stringify(one)}`).toBeGreaterThanOrEqual(0.6);
      }
      const zipTile = page.locator('.q-tile', { hasText: 'backup-2026-10' });
      await expect(zipTile.locator('[data-format-preview] .format-blueprint-art')).toBeVisible();
      await expect(zipTile.locator('[data-file-placeholder-text]')).toHaveText('ZIP');
    });
  });
}

test.describe('Smart Frame camera proportions', () => {
  test.use(PHONE);
  test('keeps 4:3 photos full-bleed cover without backdrop while keeping panoramas whole', async ({ page }) => {
    await open(page, 1, { ...DEFAULT_SHAPES, 'f-sea': [4, 3] });
    for (let i = 0; i < await page.locator('.q-tile').count(); i += 1) {
      await page.locator('.q-tile').nth(i).scrollIntoViewIfNeeded();
      await page.waitForTimeout(450);
    }
    const items = await drawn(page);
    const sea = items.find((i) => i.name.includes('Море'));
    const pano = items.find((i) => i.name.includes('Панорама'));
    expect(sea).toBeDefined();
    expect(sea!.fit).toBe('cover');
    expect(sea!.hasBackdrop).toBe(false);
    expect(sea!.density).toBeGreaterThanOrEqual(0.6);
    expect(pano).toBeDefined();
    expect(pano!.fit).toBe('contain');
    expect(pano!.hasBackdrop).toBe(true);
    expect(pano!.seen).toBeGreaterThan(0.99);
    expect(pano!.density).toBeGreaterThanOrEqual(0.6);
  });
});
