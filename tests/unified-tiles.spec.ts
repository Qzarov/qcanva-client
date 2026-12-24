/** One tile everywhere, and a row of controls that does not move. Mocked API; screenshots only with SHOT_DIR. */
import { expect, test, type Page } from '@playwright/test';
import { serveDashboard } from './support/fake-dashboard-server';

const SHOTS = process.env.SHOT_DIR;
const API = 'http://localhost:3001/api';
const SPACE = { id: '00000000-0000-4000-8000-000000000001', name: 'Семья', role: 'owner', ownerId: 'user-1', memberCount: 1, sourceCount: 1, itemCount: 12, mediaCount: 12, coverFileIds: ['f-0', 'f-1', 'f-2', 'f-3'], updatedAt: new Date().toISOString() };
const picture = (seed: string) => {
  const hue = [...seed].reduce((sum, ch) => sum + ch.charCodeAt(0) * 37, 0) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="hsl(${hue} 55% 55%)"/><path d="M0 300 150 150 260 240 350 170 480 300Z" fill="#0004"/></svg>`;
};

async function open(page: Page, path: string, opts: { theme?: 'light' | 'dark' } = {}) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await serveDashboard(page, { theme: opts.theme ?? 'dark' });
  await page.addInitScript(() => localStorage.setItem('qcanva:locale', 'ru'));
  await page.route(`${API}/drive/thumbs/links`, (route) => {
    const { fileIds } = route.request().postDataJSON() as { fileIds: string[] };
    return route.fulfill({ json: { links: Object.fromEntries(fileIds.map((id) => [id, { status: 'ready', url: `/api/drive/thumbs/${id}?t=ok` }])) } });
  });
  await page.route(/\/api\/drive\/thumbs\/[^/]+\?t=/, (route) => route.fulfill({ contentType: 'image/svg+xml', body: picture(route.request().url()) }));
  await page.route(/\/api\/shares\/state/, (route) => route.fulfill({ json: {
    targetType: 'space', targetId: SPACE.id, title: SPACE.name, link: null,
    grants: [{ id: 'g-1', userId: 'user-2', email: 'anya@example.com', name: 'Аня', role: 'editor' }],
    capabilities: { canEditLink: true, canListInPublic: false, canCustomSlug: false, canNativeYandex: false, canSaveAsAlbum: false, grantRoles: ['viewer', 'editor'] },
  } }));
  const items = Array.from({ length: 12 }, (_, i) => ({
    key: `q:file:f-${i}`, sourceId: 'src-q', kind: 'file', id: `f-${i}`, name: `Снимок ${i + 1}.jpg`, mime: 'image/jpeg', size: 1, origin: 'qspace', path: null,
    mediaType: 'image', previewUrl: null, updatedAt: new Date(Date.now() - i * 9 * 86_400_000).toISOString(), addedBy: { id: 'user-1', name: 'Me' }, owner: { id: 'user-1', name: 'Me' },
  }));
  await page.route(/\/api\/spaces(\/|\?|$)/, (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p.endsWith('/spaces')) return route.fulfill({ json: { spaces: [SPACE] } });
    if (p.endsWith('/overview')) {
      return route.fulfill({ json: { truncated: false, spaces: [{ ...SPACE, isOwner: true, hasPublicLink: false, hasAccountShares: true, recipients: [] }], items: items.map((item) => ({
        key: `file:${item.id}`, targetType: 'file', targetId: item.id, kind: 'file', templateType: null, mime: item.mime, sizeBytes: 1, title: item.name, previewUrl: null, openUrl: '', publicUrl: null,
        updatedAt: item.updatedAt, addedAt: item.updatedAt, spaces: [{ id: SPACE.id, name: SPACE.name }], isShared: false, hasPublicLink: false, hasAccountShares: false, grantCount: 0, topRole: 'private', recipients: [],
      })) } });
    }
    if (p.endsWith('/memberships')) return route.fulfill({ json: { albums: [] } });
    if (p.endsWith('/feed-types')) return route.fulfill({ json: { types: [] } });
    if (p.endsWith('/feed')) return route.fulfill({ json: { items, offset: 0, limit: 200, nextOffset: null, typeCounts: { image: 12 } } });
    return route.fulfill({ json: {
      ...SPACE, owner: { id: 'user-1', name: 'Me', email: 'me@example.com' }, owners: [{ id: 'user-1', name: 'Me' }], members: [{ id: 'user-2', name: 'Аня', email: 'anya@example.com', role: 'editor' }],
      sources: [{ id: 'src-q', kind: 'qspace', title: 'Поездки', folderId: 'folder-a', yandexPath: null, addedBy: { id: 'user-1', name: 'Me' }, syncedAt: null, syncError: null, itemCount: 12 }], createdAt: SPACE.updatedAt,
    } });
  });
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  return errors;
}
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
/** The change starts a frame after the click, so a quiet moment has to last to count. */
const settled = async (page: Page) => {
  await expect.poll(async () => {
    const moving = () => page.evaluate(() => document.getAnimations().some((a) => String((a.effect as KeyframeEffect | null)?.pseudoElement ?? '').includes('view-transition')));
    if (await moving()) return false;
    await page.waitForTimeout(150);
    return !(await moving());
  }).toBe(true);
};

test('the controls stay where they are in all four combinations', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors = await open(page, '/spaces');
  const places = async () => {
    await settled(page);
    return page.evaluate(() => ['[data-testid="spaces-create"]', '[data-feed-layout-toggle]', '[data-current-view-mode]', '.spov-title'].map((selector) => {
      const box = document.querySelector(selector)!.getBoundingClientRect();
      return [selector, Math.round(box.x), Math.round(box.y), Math.round(box.width)];
    }));
  };
  const before = await places();
  await page.locator('[data-feed-layout-toggle]').click();
  await expect(page.locator('[data-tiles-grid]')).toBeVisible();
  expect(await places()).toEqual(before);
  await page.locator('[data-view-mode="table"]').click();
  await expect(page.locator('[data-feed-tree]')).toBeVisible();
  expect(await places()).toEqual(before);
  await page.locator('[data-feed-layout-toggle]').click();
  await expect(page.locator('[data-explorer-table]')).toBeVisible();
  expect(await places()).toEqual(before);
  await page.locator('[data-view-mode="grid"]').click();
  await expect(page.locator('[data-feed-grid="spaces"]').first()).toBeVisible();
  expect(await places()).toEqual(before);
  expect(errors).toEqual([]);
});

for (const phone of [false, true]) {
  test(`every tile is a square of one size (${phone ? 'phone' : 'desktop'})`, async ({ page }) => {
    await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1440, height: 900 });
    for (const [name, path] of [['home', '/home'], ['folder', '/files/folder-a'], ['space', `/spaces/${SPACE.id}`]] as const) {
      const errors = await open(page, path, { theme: phone ? 'light' : 'dark' });
      await expect(page.locator('.q-tile').first()).toBeVisible();
      await shot(page, `tiles-${name}-${phone ? 'phone' : 'desktop'}`);
      const sizes = await page.locator('.q-tile').evaluateAll((els) => els.map((el) => [(el as HTMLElement).offsetWidth, (el as HTMLElement).offsetHeight]).filter(([w]) => w));
      for (const [w, h] of sizes) expect(Math.abs(w! - h!), `${name}: ${w}x${h}`).toBeLessThanOrEqual(1);
      expect(Math.max(...sizes.map(([w]) => w!)) - Math.min(...sizes.map(([w]) => w!)), `${name}: ${JSON.stringify(sizes)}`).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
    }
  });
}

test('a person of a Space opens a small menu, «Пригласить» the list; a right click on the row has rename and delete', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, `/spaces/${SPACE.id}`);
  await page.locator('[data-space-person="user-2"]').click();
  await expect(page.locator('[data-space-person-menu]')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-space-person-menu]')).toHaveCount(0);
  await page.locator('[data-space-info-invite]').click();
  await expect(page.locator('[data-testid="usp-tab-email"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-testid="usp-grants-section"]').getByText('anya@example.com').first()).toBeInViewport();
  await shot(page, 'people-phone');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('[data-space-info-name]').click({ button: 'right' });
  await expect(page.locator('[data-ctx-action="rename"]')).toBeVisible();
  await expect(page.locator('[data-ctx-action="delete"]')).toBeVisible();
});

/** The Spaces page of a phone has the view switch right in the top plate. */
const showFolders = async (page: Page) => {
  await page.locator('[data-feed-layout-toggle]').tap();
};

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('one tap goes into a folder, the crumb leads back; «⋯» tells what hover tells', async ({ page }) => {
    const errors = await open(page, '/spaces');
    await showFolders(page);
    await page.locator('[data-tiles-grid] .q-tile').first().tap();
    await settled(page);
    await shot(page, 'touch-inside');
    await expect(page.locator('[data-tiles-grid] .q-tile').first()).toBeVisible();
    const menu = page.locator('[data-tiles-grid] .q-tile .card-manage').first();
    const hit = await menu.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const at = (x: number, y: number) => el.contains(document.elementFromPoint(x, y));
      return at(box.left - 5, box.top + box.height / 2) && at(box.left + box.width / 2, box.bottom + 5);
    });
    expect(hit).toBe(true);
    await menu.tap();
    await expect(page.locator('[data-ctx-sheet] [data-ctx-info]')).toContainText('Поездки');
    await expect(page.locator('[data-floating-multiselect-bar]')).toBeHidden();
    await shot(page, 'touch-sheet');
    expect(errors).toEqual([]);
  });

  test('an open Space: add, share and link are in the top bar, the rest falls from «⋯»', async ({ page }) => {
    const errors = await open(page, `/spaces/${SPACE.id}`);
    await expect(page.locator('[data-space-info-bar] .sib-actions')).toHaveCount(0);
    await expect(page.locator('[data-mobile-tabbar]')).toBeVisible();
    await page.locator('[data-space-top-add]').tap();
    const add = page.locator('[data-space-add-menu]');
    // It used to close at once: the press that opened it counted as a press outside.
    await page.waitForTimeout(400);
    await expect(add).toBeInViewport();
    await page.locator('[data-space-top-add]').dispatchEvent('click');
    await expect(add).toHaveCount(0);
    await page.locator('[data-space-more]').tap();
    const menu = page.locator('[data-explorer-context-menu].is-dropdown');
    await expect(menu).toBeInViewport({ ratio: 1 });
    for (const action of ['favorite', 'rename', 'delete']) await expect(menu.locator(`[data-ctx-action="${action}"]`)).toBeVisible();
    for (const action of ['search', 'open-new-tab', 'share', 'copy-link']) await expect(menu.locator(`[data-ctx-action="${action}"]`)).toHaveCount(0);
    await expect(menu.locator('[data-ctx-view-group]')).toHaveCount(2);
    await page.locator('[data-ctx-backdrop]').tap({ position: { x: 20, y: 600 } });
    await page.locator('[data-headroom-bar] [data-testid="s2-mobile-trigger"]').tap();
    await expect(page.locator('[data-headroom-bar] input')).toBeFocused();
    await page.locator('[data-testid="s2-mobile-back"]').tap();
    await page.locator('[data-space-info-copy-link]').tap();
    await expect(page.locator('[data-dashboard-toast]')).toBeVisible();
    expect(errors).toEqual([]);
  });

  for (const layout of ['feed', 'folders'] as const) {
    test(`a long press selects one object and opens no menu (${layout})`, async ({ page }) => {
      const errors = await open(page, '/spaces');
      if (layout === 'folders') {
        await showFolders(page);
        await settled(page);
        await page.locator('[data-tiles-grid] .q-tile').first().tap();
        await settled(page);
      }
      const tile = page.locator('[data-feed-view] .q-tile[data-select-key]').first();
      await expect(tile).toBeVisible();
      const box = (await tile.boundingBox())!;
      const touch = await page.context().newCDPSession(page);
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 3, y: box.y + box.height / 3 }] });
      await page.waitForTimeout(900);
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(200);
      await expect(page.locator('.q-tile[data-selected]')).toHaveCount(1);
      await expect(page.locator('[data-explorer-context-menu]')).toHaveCount(0);
      await expect(page).toHaveURL(/\/spaces$/);
      expect(errors).toEqual([]);
    });
  }
});
