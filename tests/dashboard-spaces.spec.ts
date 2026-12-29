/**
 * Shared spaces in the dashboard: one feed of the folders people added (QCanva
 * documents and files, Yandex Disk files), a folder at its own address, what a
 * viewer may do, where a folder is added from. Mocked API, no backend.
 * Screenshots only when SHOT_DIR is set.
 */

import { expect, test, type Page } from '@playwright/test';
import { PNG, serveDashboard } from './support/fake-dashboard-server';

const SHOTS = process.env.SHOT_DIR;

type Call = { method: string; path: string; query: Record<string, string>; body?: unknown };

function spaceDetails(role: 'owner' | 'editor' | 'viewer', sources = defaultSources()) {
  return {
    id: 'space-1',
    name: 'Семья',
    role,
    owner: { id: role === 'owner' ? 'user-1' : 'user-9', name: 'Me', email: 'me@example.com' },
    members: [{ id: 'user-2', name: 'Аня', email: 'anya@example.com', role: 'editor' }],
    sources,
    createdAt: '2026-11-01T10:00:00Z',
    updatedAt: '2026-11-07T10:00:00Z',
  };
}
function defaultSources() {
  return [
    { id: 'src-q', kind: 'qspace', title: 'Поездки', folderId: 'folder-a', yandexPath: null, addedBy: { id: 'user-1', name: 'Me' }, syncedAt: null, syncError: null, itemCount: null },
    { id: 'src-y', kind: 'yandex', title: 'Фото', folderId: null, yandexPath: '/Фото', addedBy: { id: 'user-2', name: 'Аня' }, syncedAt: '2026-11-07T10:00:00Z', syncError: null, itemCount: 1 },
  ];
}
const FEED = [
  { key: 'y:src-y:/Фото/sea.jpg', sourceId: 'src-y', origin: 'yandex', kind: 'file', id: null, path: '/Фото/sea.jpg', name: 'sea.jpg', mime: 'image/jpeg', mediaType: 'image', size: 2000, updatedAt: '2026-11-07T10:00:00Z', addedBy: { id: 'user-2', name: 'Аня' }, previewUrl: '/api/yandex-disk/preview?path=%2F%D0%A4%D0%BE%D1%82%D0%BE%2Fsea.jpg&size=L&t=tok' },
  { key: 'q:text-document:doc-1', sourceId: 'src-q', origin: 'qspace', kind: 'text-document', id: 'doc-1', path: null, name: 'План поездки', mime: 'text/html', mediaType: null, size: null, updatedAt: '2026-11-06T10:00:00Z', addedBy: { id: 'user-1', name: 'Me' }, previewUrl: null },
  { key: 'q:file:f-pdf', sourceId: 'src-q', origin: 'qspace', kind: 'file', id: 'f-pdf', path: null, name: 'Договор аренды.pdf', mime: 'application/pdf', mediaType: null, size: 350000, updatedAt: '2026-11-05T10:00:00Z', addedBy: { id: 'user-1', name: 'Me' }, previewUrl: null },
];

async function serveSpaces(page: Page, opts: { role?: 'owner' | 'editor' | 'viewer'; spaces?: boolean; empty?: boolean } = {}) {
  const calls: Call[] = [];
  const role = opts.role ?? 'owner';
  let list = opts.empty ? [{ id: 'space-2', name: 'Работа', role: 'owner', ownerId: 'user-1', memberCount: 0, sourceCount: 0, updatedAt: '2026-11-08T10:00:00Z' }] : opts.spaces === false ? [] : [{ id: 'space-1', name: 'Семья', role, ownerId: 'user-1', memberCount: 1, sourceCount: 2, updatedAt: '2026-11-07T10:00:00Z' }];
  await page.route(/\/api\/spaces(\/|\?|$)/, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api/, '');
    const body = request.postData() ? JSON.parse(request.postData()!) : undefined;
    calls.push({ method: request.method(), path, query: Object.fromEntries(url.searchParams.entries()), body });
    const json = (data: unknown, status = 200) => route.fulfill({ status, json: data });
    if (path === '/spaces' && request.method() === 'GET') return json({ spaces: list });
    if (path === '/spaces' && request.method() === 'POST') {
      list = [...list, { id: 'space-2', name: body.name, role: 'owner', ownerId: 'user-1', memberCount: 0, sourceCount: 0, updatedAt: '2026-11-08T10:00:00Z' }];
      return json({ ...spaceDetails('owner', []), id: 'space-2', name: body.name, members: [] });
    }
    if (path === '/spaces/space-2' && request.method() === 'GET') return json({ ...spaceDetails('owner', []), id: 'space-2', name: list.at(-1)!.name, members: [] });
    if (path === '/spaces/space-2/feed') return json({ items: [], offset: 0, limit: 60, nextOffset: null });
    // A viewer adds no folders: every one in the space is someone else's.
    const sources = role === 'viewer' ? defaultSources().map((source) => ({ ...source, addedBy: { id: 'user-2', name: 'Аня' } })) : defaultSources();
    if (path === '/spaces/feed-types') return json({ types: [
      { type: 'canva', extensions: [] }, { type: 'document', extensions: ['pdf', 'docx', 'txt'] }, { type: 'book', extensions: ['epub', 'djvu', 'pdf'] },
      { type: 'image', extensions: ['jpg', 'png'] }, { type: 'video', extensions: ['mp4'] }, { type: 'audio', extensions: ['mp3'] }, { type: 'other', extensions: [] },
    ] });
    if (path === '/spaces/space-1' && request.method() === 'GET') return json({ ...spaceDetails(role, sources), owners: [{ id: 'user-1', name: 'Me' }, { id: 'user-2', name: 'Аня' }] });
    if (path === '/spaces/space-1/feed') {
      const list = (name: string) => (url.searchParams.get(name) || '').split(',').filter(Boolean);
      const [sources, types, adders, exts, owners] = [list('sourceIds'), list('types'), list('addedBy'), list('exts'), list('owners')];
      const isPdf = (item: (typeof FEED)[number]) => item.kind === 'file' && (item.name.toLowerCase().endsWith('.pdf') || item.mime === 'application/pdf');
      const typeOf = (item: (typeof FEED)[number]) => (item.kind !== 'file' ? 'canva' : isPdf(item) ? 'document' : item.mime.startsWith('image/') ? 'image' : 'other');
      const matchesTypes = (item: (typeof FEED)[number]) => types.includes(typeOf(item)) || (types.includes('book') && isPdf(item));
      const extOf = (item: (typeof FEED)[number]) => (item.kind === 'file' ? item.name.split('.').pop()!.toLowerCase() : '');
      const others = FEED.filter((item) => (!sources.length || sources.includes(item.sourceId))
        && (!owners.length || owners.includes(item.addedBy.id))
        && (!adders.length || adders.includes(item.addedBy.id)));
      const items = others.filter((item) => (!types.length && !exts.length) || matchesTypes(item) || exts.includes(extOf(item)));
      // As the hub: each kind's count under the other filters, the kinds aside.
      const typeCounts: Record<string, number> = {};
      for (const item of others) {
        const kind = typeOf(item);
        typeCounts[kind] = (typeCounts[kind] ?? 0) + 1;
        if (kind !== 'book' && isPdf(item)) typeCounts.book = (typeCounts.book ?? 0) + 1;
      }
      return json({ items, offset: 0, limit: 60, nextOffset: null, typeCounts });
    }
    if (path === '/spaces/space-1/sources' && request.method() === 'POST') return json(spaceDetails(role));
    if (path === '/spaces/space-1/members' && request.method() === 'POST') {
      const details = spaceDetails(role);
      details.members.push({ id: 'user-3', name: null, email: body.email, role: body.role });
      return json(details);
    }
    if (path.startsWith('/spaces/space-1/sources/src-y/download')) return json({ href: 'https://downloader.disk.yandex.ru/disk/sea.jpg' });
    return json({});
  });
  await page.route('http://localhost:3001/api/yandex-disk/preview**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await page.route('https://downloader.disk.yandex.ru/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  return calls;
}

async function openDashboard(page: Page, opts: Parameters<typeof serveSpaces>[1] & { yandex?: boolean; phone?: boolean; at?: string } = {}) {
  await page.setViewportSize(opts.phone ? { width: 390, height: 844 } : { width: 1280, height: 860 });
  await serveDashboard(page);
  if (opts.yandex !== undefined) {
    await page.route('http://localhost:3001/api/integrations/yandex', (route) => route.fulfill({ json: {
      enabled: true, connected: opts.yandex, reconnectRequired: false, login: 'me', displayName: 'Me', email: 'me@yandex.ru', avatarUrl: null,
    } }));
  }
  // The share menus' contacts: one saved, one potential, one already in the space.
  await page.route('http://localhost:3001/api/contacts', (route) => route.fulfill({ json: { contacts: [
    { id: 'c-1', email: 'boris@example.com', name: 'Борис', userName: 'Boris', createdAt: '2026-11-01T10:00:00Z' },
    { id: 'c-2', email: 'anya@example.com', name: null, userName: 'Аня', createdAt: '2026-11-01T10:00:00Z' },
  ] } }));
  await page.route('http://localhost:3001/api/contacts/suggestions', (route) => route.fulfill({ json: { suggestions: [
    { email: 'olga@example.com', userName: 'Ольга', reasons: ['shared-by-me'] },
  ] } }));
  const calls = await serveSpaces(page, opts);
  await page.goto(opts.at ?? '/home');
  await page.waitForSelector(opts.at ? '[data-space-view]' : '[data-dashboard-view="recent"]', { timeout: 20000 });
  return calls;
}

const SPACE = '/spaces/space-1';
const feedOf = (page: Page) => page.locator('[data-space-item]');
const pathOf = (page: Page) => decodeURIComponent(new URL(page.url()).pathname);

test('a space is one feed of its folders; pictures open full screen, documents open', async ({ page }) => {
  await openDashboard(page, { at: SPACE });
  await expect(page.locator('[data-space-info-name]')).toHaveText('Семья');
  await expect(feedOf(page)).toHaveCount(3);
  await expect(page.locator('[data-space-item="y:src-y:/Фото/sea.jpg"] img').first()).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/space-feed.png` });

  await page.locator('[data-space-item="y:src-y:/Фото/sea.jpg"]').dblclick();
  await expect(page.getByText('sea.jpg').last()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-space-info-name]')).toBeVisible();

  await page.locator('[data-space-item="q:text-document:doc-1"]').dblclick();
  await expect(page).toHaveURL(/\/docs\/doc-1/);
});

test('the home feed has a tile for a space, which opens it', async ({ page }) => {
  await openDashboard(page);
  const tile = page.locator('[data-recent-space-tile="space-1"]');
  await expect(tile).toContainText('Семья');
  await tile.dblclick();
  await expect(page.locator('[data-space-info-name]')).toHaveText('Семья');
  await expect.poll(() => pathOf(page)).toBe('/spaces/Семья');
});

test('a Yandex folder of a space has its own address: reload stays in it, Back leaves it', async ({ page }) => {
  await openDashboard(page, { at: '/spaces/Семья' });
  await expect(feedOf(page)).toHaveCount(3);
  await page.locator('[data-space-folder="src-y"]').dblclick();
  await expect(feedOf(page)).toHaveCount(1);
  await expect.poll(() => pathOf(page)).toBe('/spaces/Семья/Фото~srcy');

  await page.reload();
  await expect(feedOf(page)).toHaveCount(1, { timeout: 20000 });
  expect(pathOf(page)).toBe('/spaces/Семья/Фото~srcy');

  await page.goBack();
  await expect(feedOf(page)).toHaveCount(3);
  expect(pathOf(page)).toBe('/spaces/Семья');
});

test('a viewer sees the feed and adds nothing', async ({ page }) => {
  await openDashboard(page, { role: 'viewer', at: SPACE });
  await expect(feedOf(page)).toHaveCount(3);
  await expect(page.locator('[data-space-top-add], [data-space-info-add]')).toHaveCount(0);
  await expect(page.locator('[data-space-info-leave]').first()).toBeVisible();
});

for (const phone of [false, true]) {
  test(`${phone ? 'phone' : 'computer'}: an empty space offers where a folder comes from`, async ({ page }) => {
    await openDashboard(page, { yandex: true, phone, at: '/spaces/space-2', empty: true });
    await page.locator('[data-space-empty]').click();
    const menu = page.locator('[data-space-add-menu]');
    await expect(menu.locator('[data-space-add-qspace]')).toBeVisible();
    await expect(menu.locator('[data-space-add-yandex]')).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/space-add-${phone ? 'phone' : 'desktop'}.png` });
    if (phone) {
      const box = (await menu.boundingBox())!;
      expect(box.y + box.height).toBeGreaterThan(844 - 80);
    }
  });
}

test('a Yandex folder still being read brings its files in by itself once read', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await serveDashboard(page);
  let opened = 0;
  const yandexSource = (read: boolean) => ({ id: 'src-y', kind: 'yandex', title: 'Фото', folderId: null, yandexPath: '/Фото', addedBy: { id: 'user-1', name: 'Me' }, syncedAt: read ? '2026-11-08T10:00:00Z' : null, syncError: null, itemCount: read ? 1 : 0 });
  await page.route(/\/api\/spaces(\/|\?|$)/, async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api/, '');
    if (path === '/spaces') return route.fulfill({ json: { spaces: [{ id: 'space-1', name: 'Семья', role: 'owner', ownerId: 'user-1', memberCount: 0, sourceCount: 1, updatedAt: '2026-11-07T10:00:00Z' }] } });
    const read = opened > 0 && Date.now() - opened > 3000;
    if (path === '/spaces/space-1') {
      opened ||= Date.now();
      return route.fulfill({ json: { ...spaceDetails('owner', [yandexSource(read)] as any), members: [] } });
    }
    if (path === '/spaces/space-1/feed') return route.fulfill({ json: { items: read ? [FEED[0]] : [], offset: 0, limit: 60, nextOffset: null } });
    return route.fulfill({ json: {} });
  });
  await page.route('http://localhost:3001/api/yandex-disk/preview**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await page.goto(SPACE);
  await expect(page.locator('[data-space-folder="src-y"]')).toBeVisible({ timeout: 20000 });
  await expect(feedOf(page)).toHaveCount(0);
  // Looked at again on its own, without the page reloading.
  await expect(feedOf(page)).toHaveCount(1, { timeout: 15000 });
});
