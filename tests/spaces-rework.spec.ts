/**
 * «Spaces», one Space and «Доступные мне» with a lot in them: previews through signed
 * links, ordinary cards (select, right click), the scrubber, the folder tree, the Space row in
 * Files and Media, tags inside a Space. Mocked API. Screenshots only when SHOT_DIR is set.
 */
import { expect, test, type Page } from '@playwright/test';
import { serveDashboard } from './support/fake-dashboard-server';

const SHOTS = process.env.SHOT_DIR;
const API = 'http://localhost:3001/api';
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const picture = (seed: string) => {
  const hue = [...seed].reduce((sum, ch) => sum + ch.charCodeAt(0) * 37, 0) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="hsl(${hue} 60% 62%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360} 55% 34%)"/></linearGradient></defs><rect width="480" height="300" fill="url(#g)"/><circle cx="360" cy="80" r="34" fill="#fff8"/><path d="M0 300 150 150 260 240 350 170 480 300Z" fill="#0004"/></svg>`;
};

const SPACES = ['Семья', 'Работа', 'Дача', 'Рецепты'].map((name, i) => ({
  id: `00000000-0000-4000-8000-00000000000${i + 1}`, name,
  role: 'owner', ownerId: 'user-1', memberCount: i, sourceCount: i === 0 ? 1 : 0, itemCount: 24, mediaCount: 16,
  coverFileIds: [`f-${i}-0`], updatedAt: ago(i),
}));
const PEOPLE = [{ id: 'user-2', name: 'Аня' }, { id: 'user-3', name: 'Борис' }];

const overviewItems = SPACES.flatMap((space, s) => Array.from({ length: 24 }, (_, i) => {
  const media = i % 3 !== 2;
  const id = `f-${s}-${i}`;
  const link = i % 5 === 0;
  const people = i % 4 === 0 ? [PEOPLE[i % 2]!] : [];
  return {
    key: `file:${id}`, targetType: 'file', targetId: id, kind: 'file', templateType: null,
    mime: media ? 'image/jpeg' : 'application/pdf', sizeBytes: 200_000 + i * 41_000,
    title: media ? `Снимок ${space.name} ${i + 1}.jpg` : `Договор ${i + 1}.pdf`,
    // The old hub's dead address: the client must not put it into <img>.
    previewUrl: media ? `/api/drive/files/${id}/thumb` : null,
    openUrl: `/dashboard?file=${id}`, publicUrl: link ? `/s/tok-${id}` : null,
    updatedAt: ago(i * 4 + s), addedAt: ago(i * 4 + s),
    spaces: i === 23 ? [] : [{ id: space.id, name: space.name }],
    isShared: link || people.length > 0, hasPublicLink: link, hasAccountShares: people.length > 0, grantCount: people.length,
    topRole: people.length ? 'editor' : link ? 'viewer' : 'private',
    recipients: people.map((p) => ({ ...p, email: null, handle: null, telegramUsername: null, role: 'editor' })),
  };
}));

const incoming = Array.from({ length: 40 }, (_, i) => ({
  key: `file:in-${i}`, targetType: 'file', targetId: `in-${i}`, kind: 'file', mime: 'image/jpeg', title: `Поход ${i + 1}.jpg`,
  previewUrl: `/api/drive/files/in-${i}/thumb`, openUrl: `/dashboard?file=in-${i}`, sizeBytes: 900_000, role: i % 2 ? 'viewer' : 'editor',
  status: 'active', via: 'grant', updatedAt: ago(i * 3), addedAt: ago(i * 3), albums: [], mountId: null, canRemoveMount: false, canLeaveGrant: false,
  shareToken: null, owner: { ...PEOPLE[i % 2]!, handle: null, telegramUsername: null, isContact: true },
}));

const spaceFeed = [
  { key: 'q:text-document:doc-1', sourceId: 'src-q', kind: 'text-document', id: 'doc-1', name: 'План поездки', mime: 'text/html', size: null, updatedAt: ago(1) },
  { key: 'q:canvas:c-1', sourceId: 'src-q', kind: 'canvas', id: 'c-1', name: 'Маршрут', mime: null, size: null, updatedAt: ago(2) },
  ...Array.from({ length: 30 }, (_, i) => ({ key: `q:file:f-0-${i}`, sourceId: i % 2 ? 'src-q' : null, kind: 'file', id: `f-0-${i}`, name: `Снимок ${i + 1}.jpg`, mime: 'image/jpeg', size: 500_000 + i, updatedAt: ago(i * 9) })),
].map((item) => ({ ...item, origin: 'qspace', path: null, mediaType: item.kind === 'file' ? 'image' : null, previewUrl: null, addedBy: { id: 'user-1', name: 'Me' }, owner: { id: 'user-1', name: 'Me' } }));

async function open(page: Page, path: string, opts: { theme?: 'light' | 'dark'; phone?: boolean; layout?: 'feed' | 'tree'; view?: 'grid' | 'table' } = {}) {
  const bad: string[] = [];
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => { if (/\/drive\/files\/[^/]+\/thumb$/.test(new URL(request.url()).pathname)) bad.push(request.url()); });
  await page.setViewportSize(opts.phone ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await serveDashboard(page, { theme: opts.theme ?? 'dark' });
  await page.addInitScript(({ layout, view }) => {
    localStorage.setItem('qcanva:locale', 'ru');
    if (layout) localStorage.setItem('qspace:spacesLayout', layout);
    if (view) localStorage.setItem('qspace:viewMode', view);
  }, { layout: opts.layout, view: opts.view });
  await page.route(`${API}/drive/thumbs/links`, (route) => {
    const { fileIds } = route.request().postDataJSON() as { fileIds: string[] };
    return route.fulfill({ json: { links: Object.fromEntries(fileIds.map((id) => [id, { status: 'ready', url: `/api/drive/thumbs/${id}?t=ok` }])) } });
  });
  await page.route(/\/api\/drive\/thumbs\/[^/]+\?t=/, (route) => route.fulfill({ contentType: 'image/svg+xml', body: picture(route.request().url()) }));
  await page.route(`${API}/shares/incoming`, (route) => route.fulfill({ json: { items: incoming, pendingItems: [], truncated: false } }));
  await page.route(/\/api\/spaces(\/|\?|$)/, (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname.replace(/^\/api/, '');
    const json = (body: unknown) => route.fulfill({ json: body });
    if (p === '/spaces') return json({ spaces: SPACES });
    if (p === '/spaces/overview') {
      return json({ spaces: SPACES.map((s, i) => ({ ...s, isOwner: true, hasPublicLink: i === 1, hasAccountShares: i > 0, recipients: [] })), items: overviewItems, truncated: false });
    }
    if (p === '/spaces/memberships') return json({ albums: [] });
    if (p === '/spaces/feed-types') return json({ types: [] });
    const match = /^\/spaces\/([^/]+)(\/feed)?$/.exec(p);
    const space = SPACES.find((s) => s.id === match?.[1]);
    if (space && match?.[2]) return json({ items: spaceFeed, offset: 0, limit: 200, nextOffset: null, typeCounts: { canva: 2, image: 30 } });
    if (space) {
      return json({
        ...space, owner: { id: 'user-1', name: 'Me', email: 'me@example.com' }, owners: [{ id: 'user-1', name: 'Me' }],
        members: [{ id: 'user-2', name: 'Аня', email: 'anya@example.com', role: 'editor' }],
        sources: [{ id: 'src-q', kind: 'qspace', title: 'Поездки', folderId: 'folder-a', yandexPath: null, addedBy: { id: 'user-1', name: 'Me' }, syncedAt: null, syncError: null, itemCount: 17 }],
        createdAt: ago(60),
      });
    }
    return json({});
  });
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  return { bad, errors };
}

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const SPACE_URL = `/spaces/${SPACES[0]!.id}`;
const cards = '[data-feed-view] article[data-select-key]';

for (const theme of ['dark', 'light'] as const) {
  test(`«Spaces»: cards, previews, selection and the scrubber (${theme})`, async ({ page }) => {
    const { bad, errors } = await open(page, '/spaces', { theme });
    await expect(page.locator(cards).first()).toBeVisible();
    await expect.poll(() => page.locator(`${cards} img`).first().evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    expect(bad).toEqual([]);
    await expect(page.locator('[data-tree-add-album-btn]')).toHaveCount(0);
    await expect(page.locator('[data-testid="scrubber"]')).toBeVisible();
    await shot(page, `overview-${theme}`);

    await page.locator(cards).nth(0).click();
    await expect(page).toHaveURL(/\/spaces$/);
    await expect(page.locator(`${cards}[data-selected]`)).toHaveCount(1);
    await page.locator(cards).nth(2).click({ modifiers: ['Control'] });
    await expect(page.locator(`${cards}[data-selected]`)).toHaveCount(2);
    await shot(page, `overview-selected-${theme}`);

    await page.locator(cards).nth(1).click({ button: 'right' });
    await expect(page.locator('[data-explorer-context-menu]')).toBeVisible();
    await shot(page, `overview-menu-${theme}`);
    await page.keyboard.press('Escape');

    const scroller = page.locator('main.app-main.dashboard');
    const rail = (await page.locator('[data-testid="scrubber"]').boundingBox())!;
    await page.mouse.click(rail.x + rail.width / 2, rail.y + rail.height * 0.8);
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(600);
    await shot(page, `overview-scrolled-${theme}`);
    expect(errors).toEqual([]);
  });

  test(`one Space: its row, feed and tree (${theme})`, async ({ page }) => {
    const { errors } = await open(page, SPACE_URL, { theme });
    await expect(page.locator('[data-space-info-bar]')).toContainText('Семья');
    await expect(page.locator('[data-headroom-space-members]')).toHaveCount(0);
    await shot(page, `space-feed-${theme}`);
    await page.locator('[data-feed-layout-toggle]').click();
    await page.locator('[data-feed-tree-tiles] [data-tree-node]').first().dblclick();
    await expect.poll(() => page.locator('[data-feed-tree-tiles] [data-tree-node]').count()).toBeGreaterThan(5);
    await page.waitForTimeout(400);
    await shot(page, `space-tree-${theme}`);
    expect(errors).toEqual([]);
  });

  test(`«Доступные мне»: feed and tree (${theme})`, async ({ page }) => {
    const { bad, errors } = await open(page, '/shared', { theme });
    await expect(page.locator(cards).first()).toBeVisible();
    await shot(page, `shared-${theme}`);
    await page.locator('[data-feed-layout-toggle]').click();
    await expect(page.locator('[data-feed-tree-tiles] [data-tree-node]').first()).toBeVisible();
    await shot(page, `shared-tree-${theme}`);
    expect(bad).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('tags narrow the opened Space', async ({ page }) => {
  await open(page, SPACE_URL);
  const items = page.locator('[data-space-view] article[data-select-key]');
  await expect.poll(() => items.count()).toBeGreaterThan(10);
  await page.locator('[data-testid="s2-filter-toggle"]').first().click();
  await shot(page, 'space-filters');
  await page.locator('[data-s2-facet-option="tags:отпуск"]').click();
  await expect(items).toHaveCount(2);
  await page.keyboard.press('Escape');
  await shot(page, 'space-tag-filtered');
});

test('the tree of all Spaces opens level by level', async ({ page }) => {
  await open(page, '/spaces', { layout: 'tree', view: 'table' });
  await expect(page.locator('[data-tree-node]').first()).toBeVisible();
  await page.locator('[data-tree-node]').first().dblclick();
  await page.waitForTimeout(500);
  await expect.poll(() => page.locator('[data-tree-node]').count()).toBeGreaterThan(6);
  await shot(page, 'overview-tree');
});

test('phone: every section fits', async ({ page }) => {
  for (const [name, path] of [['overview', '/spaces'], ['space', SPACE_URL], ['shared', '/shared']] as const) {
    await open(page, path, { phone: true });
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await shot(page, `phone-${name}`);
  }
});

test('table layout keeps the scrubber and selects rows', async ({ page }) => {
  await open(page, '/spaces');
  await page.locator('[data-view-toggle="table"]').click();
  const rows = page.locator('[data-feed-view] [data-explorer-table] [data-row-key]');
  await expect(rows.first()).toBeVisible();
  await expect(page.locator('[data-testid="scrubber"]')).toBeVisible();
  await rows.nth(1).click();
  await expect(page).toHaveURL(/\/spaces$/);
  await shot(page, 'overview-table');
});

test('Media: an opened Space has the same row, the top bar has no crumb', async ({ page }) => {
  await open(page, SPACE_URL);
  await page.evaluate((id) => {
    const state = (document.querySelector('.app-layout') as any).__vueParentComponent.setupState;
    state.onSwitchSidebarMode('media');
    state.onGallerySelectAlbum(id);
  }, SPACES[0]!.id);
  const bar = page.locator('[data-drive-photos] [data-space-info-bar]');
  await expect(bar).toContainText('Семья');
  await expect(page.locator('[data-testid="gallery-album-crumb"], [data-testid="gallery-album-members"]')).toHaveCount(0);
  await page.waitForTimeout(600);
  await shot(page, 'media-space');
  await expect(page).toHaveURL(/\/media\/spaces\//);
  // A page of its own: no «all media» cross, the round «+» adds, «up» leaves.
  await expect(page.locator('[data-drive-photos] [data-space-info-close]')).toHaveCount(0);
  await expect(page.locator('[data-explorer-fab]')).toBeVisible();
  await page.locator('[data-drive-photos] [data-nav-up]').click();
  await expect(bar).toHaveCount(0);
  await expect(page).toHaveURL(/\/media$/);
});
