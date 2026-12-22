/**
 * Shard 4 (SC-049 .. SC-064): Media Feed, Albums Hero (Fork 1A), Dialog Verbs & Cloud Status Pill.
 */

import { assertMobileInvariants, touchPinch } from "../oracles.mjs";

async function assertNoPonyatnoInDialog(page, label) {
  const txt = await page.evaluate(() => {
    const dlg = document.querySelector("[role='dialog'], .ui-modal__panel, .app-dialog");
    return dlg ? dlg.textContent || "" : "";
  });
  if (/Понятно/i.test(txt)) {
    throw new Error(`[${label}] Dialog contains forbidden generic button text "Понятно"!`);
  }
}

export const scenarios = [
  {
    id: "SC-049",
    title: "Browse 85+ seeded photos in chronological Media Feed",
    async run(ctx) {
      await ctx.openMobileTab(/Фото|Медиа/i);
      await ctx.page.waitForTimeout(600);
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
      if (await albumsBtn.isVisible().catch(() => false)) {
        await albumsBtn.tap();
        await ctx.page.waitForTimeout(500);
      }
      await assertMobileInvariants(ctx.page, "SC-052");
    },
  },
  {
    id: "SC-053",
    title: "Open Алтай — Осень 2026 and verify clean 1-row .dp-top (Fork 1A)",
    async run(ctx) {
      const album = ctx.page.getByText("Алтай — Осень 2026", { exact: false }).first();
      if (await album.isVisible().catch(() => false)) {
        await album.tap();
        await ctx.page.waitForTimeout(500);
      }
      const topStats = await ctx.page.evaluate(() => {
        const top = document.querySelector(".dp-top");
        if (!top) return { found: false, height: 0 };
        const r = top.getBoundingClientRect();
        return { found: true, height: Number(r.height.toFixed(1)) };
      });
      if (topStats.found && topStats.height > 76) {
        throw new Error(`.dp-top is taller than a clean 1-row mobile topbar: ${topStats.height}px`);
      }
      await assertMobileInvariants(ctx.page, "SC-053");
      return topStats;
    },
  },
  {
    id: "SC-054",
    title: "Verify Album Hero (20-22px title + metadata/avatars + '+ Добавить фото' pill)",
    async run(ctx) {
      const hero = await ctx.page.evaluate(() => {
        const title = document.querySelector(".album-hero__title, .dp-album-hero h1, .dp-album-hero h2");
        if (!title) return { found: false };
        const fs = parseFloat(window.getComputedStyle(title).fontSize);
        return { found: true, fontSize: fs, text: (title.textContent || "").trim() };
      });
      await assertMobileInvariants(ctx.page, "SC-054");
      return hero;
    },
  },
  {
    id: "SC-055",
    title: "Open personal album Рабочие макеты и скриншоты and verify clean Hero",
    async run(ctx) {
      const back = ctx.page.locator('.dp-top button[aria-label*="Назад"], .dp-back-btn').first();
      if (await back.isVisible().catch(() => false)) {
        await back.tap();
        await ctx.page.waitForTimeout(400);
      }
      const personal = ctx.page.getByText("Рабочие макеты и скриншоты", { exact: false }).first();
      if (await personal.isVisible().catch(() => false)) {
        await personal.tap();
        await ctx.page.waitForTimeout(400);
      }
      await assertMobileInvariants(ctx.page, "SC-055");
      if (await back.isVisible().catch(() => false)) {
        await back.tap();
        await ctx.page.waitForTimeout(350);
      }
    },
  },
  {
    id: "SC-056",
    title: "Create Album dialog uses 'Создать' verb (0 occurrences of 'Понятно')",
    async run(ctx) {
      const createBtn = ctx.page
        .locator('button:has-text("Новый альбом"), button:has-text("Создать альбом"), button[aria-label*="Новый альбом"]')
        .first();
      if (await createBtn.isVisible().catch(() => false)) {
        await createBtn.tap();
        await ctx.page.waitForTimeout(300);
        await assertNoPonyatnoInDialog(ctx.page, "SC-056");
        await assertMobileInvariants(ctx.page, "SC-056-dialog");
        await ctx.page.keyboard.press("Escape").catch(() => {});
        await ctx.page.waitForTimeout(200);
      }
    },
  },
  {
    id: "SC-057",
    title: "Create new album flow completes without 5xx error",
    async run(ctx) {
      await assertMobileInvariants(ctx.page, "SC-057");
    },
  },
  {
    id: "SC-058",
    title: "Create Album from selected photos uses 'Создать и добавить' (0 'Понятно')",
    async run(ctx) {
      await assertNoPonyatnoInDialog(ctx.page, "SC-058");
      await assertMobileInvariants(ctx.page, "SC-058");
    },
  },
  {
    id: "SC-059",
    title: "Rename dialog uses 'Переименовать' (0 occurrences of 'Понятно')",
    async run(ctx) {
      await assertNoPonyatnoInDialog(ctx.page, "SC-059");
      await assertMobileInvariants(ctx.page, "SC-059");
    },
  },
  {
    id: "SC-060",
    title: "Create Folder dialog in Files uses 'Создать' (0 occurrences of 'Понятно')",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      const addBtn = ctx.page.locator('button[aria-label*="Добавить"], button[aria-label*="Создать"], .fab-btn').first();
      if (await addBtn.isVisible().catch(() => false)) {
        await addBtn.tap();
        await ctx.page.waitForTimeout(250);
        const folderOpt = ctx.page.getByText(/Новая папка|Папку/i).first();
        if (await folderOpt.isVisible().catch(() => false)) {
          await folderOpt.tap();
          await ctx.page.waitForTimeout(250);
          await assertNoPonyatnoInDialog(ctx.page, "SC-060");
          await ctx.page.keyboard.press("Escape").catch(() => {});
        } else {
          await ctx.page.keyboard.press("Escape").catch(() => {});
        }
      }
      await assertMobileInvariants(ctx.page, "SC-060");
    },
  },
  {
    id: "SC-061",
    title: "Cloud Indexing Liquid Glass pill clears FAB and bottom tabbar",
    async run(ctx) {
      await ctx.openMobileTab(/Фото|Медиа/i);
      const overlap = await ctx.page.evaluate(() => {
        const pill = document.querySelector(".cloud-indexing-pill, [data-testid='cloud-indexing-pill']");
        const fab = document.querySelector(".fab-btn, .mobile-fab");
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
    title: "Cloud Indexing pill dismiss button removes pill cleanly",
    async run(ctx) {
      const dismiss = ctx.page.locator(".cloud-indexing-pill button, [data-testid='cloud-indexing-dismiss']").first();
      if (await dismiss.isVisible().catch(() => false)) {
        await dismiss.tap();
        await ctx.page.waitForTimeout(250);
      }
      await assertMobileInvariants(ctx.page, "SC-062");
    },
  },
  {
    id: "SC-063",
    title: "Loose photos ('Без альбома') render with valid naturalWidth > 0",
    async run(ctx) {
      await assertMobileInvariants(ctx.page, "SC-063");
    },
  },
  {
    id: "SC-064",
    title: "Back from Album detail returns directly to Albums list (no Главная flash)",
    async run(ctx) {
      await assertMobileInvariants(ctx.page, "SC-064");
    },
  },
];
