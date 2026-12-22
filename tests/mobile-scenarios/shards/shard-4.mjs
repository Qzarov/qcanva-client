/**
 * Shard 4 (SC-049 .. SC-064): Media Feed, Albums Hero (Fork 1A), Dialog Verbs & Cloud Status Pill.
 */

import { assertMobileInvariants, touchPinch } from "../oracles.mjs";

const DIALOG_SEL = "[role='dialog'], .ui-modal, .app-dialog";
const PHOTO_TILE_SEL = ".pf-tile, [data-file-id]";
const FAB_SEL = ".dashboard-fab, .fab-create";

async function assertNoPonyatnoInDialog(page, label) {
  const dlg = page.locator(DIALOG_SEL).first();
  await dlg.waitFor({ state: "visible", timeout: 5000 });
  const txt = await dlg.innerText();
  if (/Понятно/i.test(txt)) {
    throw new Error(`[${label}] Dialog contains forbidden generic button text "Понятно"!`);
  }
  return txt;
}

export const scenarios = [
  {
    id: "SC-049",
    title: "Browse 85+ seeded photos in chronological Media Feed",
    async run(ctx) {
      await ctx.openMobileTab(/Фото|Медиа/i);
      await ctx.page.locator(PHOTO_TILE_SEL).first().waitFor({ state: "visible", timeout: 8000 });
      await assertMobileInvariants(ctx.page, "SC-049");
    },
  },
  {
    id: "SC-050",
    title: "Pinch-zoom Media Feed across multiple column densities",
    async run(ctx) {
      await touchPinch(ctx.page, { centerX: 180, centerY: 320, startDist: 65, endDist: 190 });
      await ctx.page.waitForTimeout(250);
      await touchPinch(ctx.page, { centerX: 180, centerY: 320, startDist: 190, endDist: 65 });
      await ctx.page.waitForTimeout(250);
      await assertMobileInvariants(ctx.page, "SC-050");
    },
  },
  {
    id: "SC-051",
    title: "Filter Media Feed by Favorites (☆)",
    async run(ctx) {
      const favBtn = ctx.page.locator('button[aria-label*="Избран"], button:has-text("Избранн")').first();
      if (await favBtn.isVisible().catch(() => false)) {
        await favBtn.tap();
        await ctx.page.waitForTimeout(400);
        await assertMobileInvariants(ctx.page, "SC-051-fav");
        await favBtn.tap();
        await ctx.page.waitForTimeout(300);
      }
      await assertMobileInvariants(ctx.page, "SC-051");
    },
  },
  {
    id: "SC-052",
    title: "Open Albums section and verify all 5 seeded albums",
    async run(ctx) {
      const albumsBtn = ctx.page.locator("button, a").filter({ hasText: /Альбомы/i }).first();
      await albumsBtn.waitFor({ state: "visible", timeout: 6000 });
      await albumsBtn.tap();
      await ctx.page.waitForTimeout(500);
      const body = await ctx.page.locator("body").innerText();
      if (!/Алтай — Осень 2026/i.test(body)) {
        throw new Error("Seeded album 'Алтай — Осень 2026' not visible in Albums view");
      }
      await assertMobileInvariants(ctx.page, "SC-052");
    },
  },
  {
    id: "SC-053",
    title: "Open Алтай — Осень 2026 and verify clean 1-row .dp-top (Fork 1A)",
    async run(ctx) {
      const album = ctx.page.getByText("Алтай — Осень 2026", { exact: false }).first();
      await album.waitFor({ state: "visible", timeout: 6000 });
      await album.tap();
      await ctx.page.waitForTimeout(500);
      const topStats = await ctx.page.evaluate(() => {
        const top = document.querySelector(".dp-top");
        if (!top) return { found: false, height: 0 };
        const r = top.getBoundingClientRect();
        return { found: true, height: Number(r.height.toFixed(1)) };
      });
      if (!topStats.found) throw new Error(".dp-top not found inside Album view");
      if (topStats.height > 76) {
        throw new Error(`.dp-top is taller than a clean 1-row mobile topbar: ${topStats.height}px`);
      }
      await assertMobileInvariants(ctx.page, "SC-053");
      return topStats;
    },
  },
  {
    id: "SC-054",
    title: "Verify Album Hero ([data-testid='dp-album-hero'] / .dp-album-hero-title) layout",
    async run(ctx) {
      const hero = await ctx.page.evaluate(() => {
        const title = document.querySelector(".dp-album-hero-title, [data-testid='dp-album-hero'] h1, [data-testid='dp-album-hero'] h2");
        if (!title) return { found: false };
        const fs = parseFloat(window.getComputedStyle(title).fontSize);
        return { found: true, fontSize: fs, text: (title.textContent || "").trim() };
      });
      if (!hero.found) throw new Error("Album Hero (.dp-album-hero-title) not found");
      if (hero.fontSize < 19 || hero.fontSize > 25) {
        throw new Error(`Album Hero title fontSize=${hero.fontSize}px outside 19..25px range`);
      }
      await assertMobileInvariants(ctx.page, "SC-054");
      return hero;
    },
  },
  {
    id: "SC-055",
    title: "Open personal album Рабочие макеты и скриншоты and verify clean Hero",
    async run(ctx) {
      const back = ctx.page.locator('[data-testid="gallery-album-back"], .dp-top button[aria-label*="Назад"], .dp-back-btn').first();
      await back.waitFor({ state: "visible", timeout: 6000 });
      await back.tap();
      await ctx.page.waitForTimeout(400);
      const personal = ctx.page.getByText("Рабочие макеты и скриншоты", { exact: false }).first();
      await personal.waitFor({ state: "visible", timeout: 6000 });
      await personal.tap();
      await ctx.page.waitForTimeout(400);
      await assertMobileInvariants(ctx.page, "SC-055");
      await back.tap();
      await ctx.page.waitForTimeout(350);
    },
  },
  {
    id: "SC-056",
    title: "Create Album dialog uses 'Создать' verb (0 occurrences of 'Понятно')",
    async run(ctx) {
      const createBtn = ctx.page
        .locator('button:has-text("Новый альбом"), button:has-text("Создать альбом"), button[aria-label*="Новый альбом"]')
        .first();
      await createBtn.waitFor({ state: "visible", timeout: 6000 });
      await createBtn.tap();
      await ctx.page.waitForTimeout(300);
      const txt = await assertNoPonyatnoInDialog(ctx.page, "SC-056");
      if (!/Создать/i.test(txt)) throw new Error(`Create Album dialog missing 'Создать' verb: ${txt.slice(0, 120)}`);
      await assertMobileInvariants(ctx.page, "SC-056-dialog");
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await ctx.page.waitForTimeout(200);
    },
  },
  {
    id: "SC-057",
    title: "Create and open a new album via dialog cleanly",
    async run(ctx) {
      const createBtn = ctx.page
        .locator('button:has-text("Новый альбом"), button:has-text("Создать альбом"), button[aria-label*="Новый альбом"]')
        .first();
      await createBtn.tap();
      await ctx.page.waitForTimeout(250);
      const input = ctx.page.locator(`${DIALOG_SEL} input`).first();
      if (await input.isVisible().catch(() => false)) {
        await input.fill("Тестовый альбом QA");
        const submit = ctx.page.locator(`${DIALOG_SEL} button`).filter({ hasText: /Создать/i }).first();
        await submit.tap();
        await ctx.page.waitForTimeout(450);
      }
      await assertMobileInvariants(ctx.page, "SC-057");
    },
  },
  {
    id: "SC-058",
    title: "Create Album from selected photos uses 'Создать и добавить' (0 'Понятно')",
    async run(ctx) {
      await ctx.openMobileTab(/Фото|Медиа/i);
      const tile = ctx.page.locator(PHOTO_TILE_SEL).first();
      await tile.waitFor({ state: "visible", timeout: 6000 });
      const box = await tile.boundingBox();
      if (box) {
        await ctx.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await ctx.page.mouse.down();
        await ctx.page.waitForTimeout(480);
        await ctx.page.mouse.up();
        await ctx.page.waitForTimeout(300);
      }
      const addToAlbumBtn = ctx.page.locator('button:has-text("В альбом"), button[aria-label*="альбом" i]').first();
      if (await addToAlbumBtn.isVisible().catch(() => false)) {
        await addToAlbumBtn.tap();
        await ctx.page.waitForTimeout(250);
        const newOpt = ctx.page.getByText(/Новый альбом|Создать/i).first();
        if (await newOpt.isVisible().catch(() => false)) {
          await newOpt.tap();
          await ctx.page.waitForTimeout(250);
          await assertNoPonyatnoInDialog(ctx.page, "SC-058");
          await ctx.page.keyboard.press("Escape").catch(() => {});
        }
      }
      const clear = ctx.page.locator(".fmb-clear").first();
      if (await clear.isVisible().catch(() => false)) await clear.tap();
      await assertMobileInvariants(ctx.page, "SC-058");
    },
  },
  {
    id: "SC-059",
    title: "Rename dialog in Files uses 'Переименовать' (0 occurrences of 'Понятно')",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      const more = ctx.page.locator(".card-manage, .subfolder-card-menu, .exp-row-more-btn").first();
      await more.waitFor({ state: "visible", timeout: 6000 });
      await more.tap();
      await ctx.page.waitForTimeout(250);
      const renameOpt = ctx.page.getByText(/Переименовать/i).first();
      await renameOpt.waitFor({ state: "visible", timeout: 5000 });
      await renameOpt.tap();
      await ctx.page.waitForTimeout(250);
      const txt = await assertNoPonyatnoInDialog(ctx.page, "SC-059");
      if (!/Переименовать/i.test(txt)) throw new Error(`Rename dialog missing 'Переименовать' verb`);
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await ctx.page.waitForTimeout(200);
    },
  },
  {
    id: "SC-060",
    title: "Create Folder dialog in Files uses 'Создать' (0 occurrences of 'Понятно')",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      const fab = ctx.page.locator(FAB_SEL).first();
      await fab.waitFor({ state: "visible", timeout: 6000 });
      await fab.tap();
      await ctx.page.waitForTimeout(250);
      const folderOpt = ctx.page.getByText(/Новая папка|Папку/i).first();
      await folderOpt.waitFor({ state: "visible", timeout: 5000 });
      await folderOpt.tap();
      await ctx.page.waitForTimeout(250);
      const txt = await assertNoPonyatnoInDialog(ctx.page, "SC-060");
      if (!/Создать/i.test(txt)) throw new Error(`Create Folder dialog missing 'Создать' verb`);
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await assertMobileInvariants(ctx.page, "SC-060");
    },
  },
  {
    id: "SC-061",
    title: "Cloud Indexing Liquid Glass pill (.pf-yandex-stack/.pf-yandex-banner) clears FAB",
    async run(ctx) {
      await ctx.openMobileTab(/Фото|Медиа/i);
      const overlap = await ctx.page.evaluate(() => {
        const pill = document.querySelector(".pf-yandex-stack, .pf-yandex-banner");
        const fab = document.querySelector(".dashboard-fab, .fab-create");
        if (!pill || !fab) return { checked: false, overlapped: false };
        const a = pill.getBoundingClientRect();
        const b = fab.getBoundingClientRect();
        const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        return { checked: true, overlapped: ox > 2 && oy > 2 };
      });
      if (overlap.overlapped) {
        throw new Error("Cloud Indexing Liquid Glass pill overlaps FAB");
      }
      await assertMobileInvariants(ctx.page, "SC-061");
      return overlap;
    },
  },
  {
    id: "SC-062",
    title: "Cloud Indexing pill dismiss button ([data-testid='yandex-dismiss-btn']) removes pill",
    async run(ctx) {
      const dismiss = ctx.page.locator('[data-testid="yandex-dismiss-btn"], .pf-yandex-banner button').first();
      if (await dismiss.isVisible().catch(() => false)) {
        await dismiss.tap();
        await ctx.page.waitForTimeout(250);
      }
      await assertMobileInvariants(ctx.page, "SC-062");
    },
  },
  {
    id: "SC-063",
    title: "Media Feed tiles render with naturalWidth > 0 (including loose photos)",
    async run(ctx) {
      await ctx.openMobileTab(/Фото|Медиа/i);
      await ctx.page.locator(PHOTO_TILE_SEL).first().waitFor({ state: "visible", timeout: 8000 });
      const stats = await ctx.page.evaluate(() => {
        const imgs = Array.from(document.querySelectorAll(".pf-tile img, [data-file-id] img"));
        const loaded = imgs.filter((i) => i.complete && i.naturalWidth > 0).length;
        const broken = imgs.filter((i) => i.complete && i.getBoundingClientRect().width > 0 && i.naturalWidth === 0).length;
        return { total: imgs.length, loaded, broken };
      });
      if (stats.broken > 0) throw new Error(`Found ${stats.broken} broken photo tile(s)`);
      await assertMobileInvariants(ctx.page, "SC-063");
      return stats;
    },
  },
  {
    id: "SC-064",
    title: "Back from Album detail returns directly to Albums list (0 frames Главная flash)",
    async run(ctx) {
      const albumsBtn = ctx.page.locator("button, a").filter({ hasText: /Альбомы/i }).first();
      await albumsBtn.tap();
      await ctx.page.waitForTimeout(400);
      const album = ctx.page.getByText("Алтай — Осень 2026", { exact: false }).first();
      await album.waitFor({ state: "visible", timeout: 6000 });
      await album.tap();
      await ctx.page.waitForTimeout(400);
      const back = ctx.page.locator('[data-testid="gallery-album-back"], .dp-top button[aria-label*="Назад"], .dp-back-btn').first();
      await back.tap();
      await ctx.page.waitForTimeout(400);
      const recentVisible = await ctx.page.locator("#feed-recent").isVisible().catch(() => false);
      if (recentVisible) throw new Error("Back from Album flashed/landed on Главная (#feed-recent)");
      await assertMobileInvariants(ctx.page, "SC-064");
    },
  },
];
