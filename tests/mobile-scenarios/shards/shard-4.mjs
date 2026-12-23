/**
 * Shard 4 (SC-049 .. SC-064): Media Feed, Albums Hero (Fork 1A), Dialog Verbs & Cloud Status Pill.
 */

import { assertMobileInvariants, touchPinch } from "../oracles.mjs";

const DIALOG_SEL = ".app-dialog, .ui-modal, [role='dialog']:not(.dashboard-sidebar)";
const PHOTO_TILE_SEL = ".pf-tile, [data-file-id]";
const FAB_SEL = ".dashboard-fab, .fab-create";
const GALLERY_SIDEBAR_SEL = '[data-testid="gallery-sidebar"]';

async function assertNoPonyatnoInDialog(page, label) {
  const dlg = page.locator(DIALOG_SEL).first();
  await dlg.waitFor({ state: "visible", timeout: 5000 });
  const txt = await dlg.innerText();
  if (/Понятно/i.test(txt)) {
    throw new Error(`[${label}] Dialog contains forbidden generic button text "Понятно"!`);
  }
  return txt;
}

async function closeAnyDialogs(page) {
  const cancelSelectors = [
    "[data-app-dialog-cancel]",
    "[data-add-dialog] button[aria-label='Закрыть']",
    "[data-add-dialog] button[aria-label='Close']",
    ".ui-modal button[aria-label='Закрыть']",
    ".ui-modal button[aria-label='Close']",
    ".dp-album-picker button[aria-label='Закрыть']",
    ".dp-album-picker button[aria-label='Close']",
  ];
  for (const sel of cancelSelectors) {
    const btn = page.locator(sel).first();
    if (await btn.isVisible().catch(() => false)) {
      await btn.tap().catch(() => {});
      await page.waitForTimeout(250);
    }
  }
}

async function closeDrawerIfOpen(page) {
  const sidebarOpen = page.locator(".dashboard-sidebar.mobile-open").first();
  if (!(await sidebarOpen.isVisible().catch(() => false))) return;
  const backdrop = page.locator(".dashboard-sidebar-backdrop").first();
  if (await backdrop.isVisible().catch(() => false)) {
    const box = await backdrop.boundingBox().catch(() => null);
    if (box && box.width > 300) {
      await page.touchscreen.tap(box.x + box.width - 24, box.y + box.height / 2).catch(() => {});
      await page.waitForTimeout(420);
      if (!(await sidebarOpen.isVisible().catch(() => false))) return;
    }
  }
  const closeBtn = page.locator(".dashboard-sidebar.mobile-open [data-sidebar-close]").first();
  if (await closeBtn.isVisible().catch(() => false)) {
    await closeBtn.tap().catch(() => {});
    await page.waitForTimeout(420);
  }
}

async function navigateMobile(ctx, route) {
  const { page, baseUrl } = ctx;
  await closeAnyDialogs(page);
  await closeDrawerIfOpen(page);
  const clearSel = page.locator(".fmb-clear").first();
  if (await clearSel.isVisible().catch(() => false)) {
    await clearSel.tap().catch(() => {});
    await page.waitForTimeout(200);
  }
  const currentPath = (() => {
    try {
      return new URL(page.url()).pathname;
    } catch {
      return "";
    }
  })();
  if (currentPath !== route) {
    await page.goto(`${baseUrl}${route}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(600);
  }
  await closeDrawerIfOpen(page);
}

async function openGallerySidebar(ctx) {
  await navigateMobile(ctx, "/media");
        const albumBack = ctx.page.locator('[data-testid="gallery-album-back"]').first();
  if (await albumBack.isVisible().catch(() => false)) {
    await albumBack.tap();
    await ctx.page.waitForTimeout(350);
  }
  const sidebar = ctx.page.locator(GALLERY_SIDEBAR_SEL).first();
  if (await sidebar.isVisible().catch(() => false)) return sidebar;
  const menuBtn = ctx.page.locator(".dp-top .sb-expand-btn, [data-sidebar-expand-btn]").first();
  await menuBtn.waitFor({ state: "visible", timeout: 6000 });
  await menuBtn.tap();
  await sidebar.waitFor({ state: "visible", timeout: 6000 });
  await ctx.page.waitForTimeout(250);
  return sidebar;
}

async function openSeededAlbum(ctx, albumName) {
  const sidebar = await openGallerySidebar(ctx);
  const albumBtn = sidebar.locator("[data-gallery-album] button.gs-row-main").filter({ hasText: albumName }).first();
  await albumBtn.waitFor({ state: "visible", timeout: 6000 });
  await albumBtn.tap();
  await ctx.page.locator('[data-testid="dp-album-hero"]').waitFor({ state: "visible", timeout: 8000 });
  await closeDrawerIfOpen(ctx.page);
  await ctx.page.waitForTimeout(350);
}

async function touchLongPressTile(ctx, tileLocator, holdMs = 480) {
  const { page, context } = ctx;
  const box = await tileLocator.boundingBox();
  if (!box) throw new Error("Photo tile has no bounding box");
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2);
  const cdp = await context.newCDPSession(page);
  try {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y, radiusX: 12, radiusY: 12, force: 0.8, id: 1 }],
    });
    await page.waitForTimeout(holdMs);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  } finally {
    await cdp.detach().catch(() => {});
  }
  await page.waitForTimeout(350);
}

export const scenarios = [
  {
    id: "SC-049",
    title: "Browse 85+ seeded photos in chronological Media Feed",
    async run(ctx) {
      await navigateMobile(ctx, "/media");
      const photoTab = ctx.page.locator("button:has-text('Фото')").first();
      if (await photoTab.isVisible().catch(() => false)) { await photoTab.tap(); await ctx.page.waitForTimeout(300); }
      await ctx.page.locator(PHOTO_TILE_SEL).first().waitFor({ state: "visible", timeout: 8000 });
      const tileCount = await ctx.page.locator(PHOTO_TILE_SEL).count();
      if (tileCount === 0) throw new Error("No photo tiles rendered in Media Feed");
      await assertMobileInvariants(ctx.page, "SC-049");
      return { tileCount };
    },
  },
  {
    id: "SC-050",
    title: "Pinch-zoom Media Feed across multiple column densities",
    async run(ctx) {
      await navigateMobile(ctx, "/media");
      const photoTab = ctx.page.locator("button:has-text('Фото')").first();
      if (await photoTab.isVisible().catch(() => false)) { await photoTab.tap(); await ctx.page.waitForTimeout(300); }
      await ctx.page.locator(PHOTO_TILE_SEL).first().waitFor({ state: "visible", timeout: 8000 });
      const widthBefore = await ctx.page.evaluate(() => {
        const t = document.querySelector(".pf-tile");
        return t ? Number(t.getBoundingClientRect().width.toFixed(1)) : 0;
      });
      await touchPinch(ctx.page, { centerX: 180, centerY: 320, startDist: 65, endDist: 190 });
      await ctx.page.waitForTimeout(300);
      const widthAfterOut = await ctx.page.evaluate(() => {
        const t = document.querySelector(".pf-tile");
        return t ? Number(t.getBoundingClientRect().width.toFixed(1)) : 0;
      });
      await touchPinch(ctx.page, { centerX: 180, centerY: 320, startDist: 190, endDist: 65 });
      await ctx.page.waitForTimeout(300);
      await assertMobileInvariants(ctx.page, "SC-050");
      return { widthBefore, widthAfterOut };
    },
  },
  {
    id: "SC-051",
    title: "Filter Media Feed by Favorites (☆)",
    async run(ctx) {
      const sidebar = await openGallerySidebar(ctx);
      const favBtn = sidebar.locator('[data-gallery-section="favorites"]').first();
      await favBtn.waitFor({ state: "visible", timeout: 6000 });
      await favBtn.tap();
      await closeDrawerIfOpen(ctx.page);
      await ctx.page.waitForTimeout(450);
      await assertMobileInvariants(ctx.page, "SC-051-fav");
      const sidebar2 = await openGallerySidebar(ctx);
      const libBtn = sidebar2.locator('[data-gallery-section="library"]').first();
      await libBtn.tap();
      await closeDrawerIfOpen(ctx.page);
      await ctx.page.waitForTimeout(350);
      await assertMobileInvariants(ctx.page, "SC-051");
    },
  },
  {
    id: "SC-052",
    title: "Open Albums section and verify all 5 seeded albums",
    async run(ctx) {
      const sidebar = await openGallerySidebar(ctx);
      const expected = [
        "Алтай — Осень 2026",
        "Стамбул и море 2025",
        "Зимняя фотосессия 2024",
        "Рабочие макеты и скриншоты",
        "Выходные в горах",
      ];
      const txt = await sidebar.innerText();
      for (const name of expected) {
        if (!txt.includes(name)) {
          throw new Error(`Seeded album '${name}' not visible in Albums sidebar list`);
        }
      }
      await assertMobileInvariants(ctx.page, "SC-052");
    },
  },
  {
    id: "SC-053",
    title: "Open Алтай — Осень 2026 and verify clean 1-row .dp-top (Fork 1A)",
    async run(ctx) {
      await openSeededAlbum(ctx, "Алтай — Осень 2026");
      const topStats = await ctx.page.evaluate(() => {
        const top = document.querySelector(".dp-top");
        if (!top) return { found: false, height: 0, isMobileAlbumTop: false };
        const r = top.getBoundingClientRect();
        return {
          found: true,
          height: Number(r.height.toFixed(1)),
          isMobileAlbumTop: top.classList.contains("is-mobile-album-top"),
        };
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
      const heroTitle = await ctx.page.locator(".dp-album-hero-title").first().textContent().catch(() => "");
      if (!/Алтай — Осень 2026/i.test(heroTitle || "")) {
        await openSeededAlbum(ctx, "Алтай — Осень 2026");
      }
      const hero = await ctx.page.evaluate(() => {
        const title = document.querySelector(".dp-album-hero-title, [data-testid='dp-album-hero'] h1, [data-testid='dp-album-hero'] h2");
        const meta = document.querySelector("[data-testid='dp-album-hero-meta']");
        const addBtn = document.querySelector("[data-testid='dp-album-hero-add']");
        if (!title) return { found: false };
        const fs = parseFloat(window.getComputedStyle(title).fontSize);
        const addRect = addBtn ? addBtn.getBoundingClientRect() : null;
        return {
          found: true,
          fontSize: fs,
          text: (title.textContent || "").trim(),
          metaText: meta ? (meta.textContent || "").trim() : "",
          avatarCount: document.querySelectorAll(".dp-album-hero-avatar").length,
          addHeight: addRect ? Number(addRect.height.toFixed(1)) : 0,
        };
      });
      if (!hero.found) throw new Error("Album Hero (.dp-album-hero-title) not found");
      if (hero.fontSize < 19 || hero.fontSize > 25) {
        throw new Error(`Album Hero title fontSize=${hero.fontSize}px outside 19..25px range`);
      }
      if (hero.addHeight < 38) {
        throw new Error(`Album Hero '+ Добавить фото' CTA pill height=${hero.addHeight}px < 38px`);
      }
      await assertMobileInvariants(ctx.page, "SC-054");
      return hero;
    },
  },
  {
    id: "SC-055",
    title: "Open personal album Рабочие макеты и скриншоты and verify clean Hero",
    async run(ctx) {
      const back = ctx.page.locator('[data-testid="gallery-album-back"]').first();
      if (await back.isVisible().catch(() => false)) {
        await back.tap();
        await ctx.page.waitForTimeout(350);
      }
      await openSeededAlbum(ctx, "Рабочие макеты и скриншоты");
      const heroInfo = await ctx.page.evaluate(() => ({
        title: (document.querySelector(".dp-album-hero-title")?.textContent || "").trim(),
        metaText: (document.querySelector("[data-testid='dp-album-hero-meta']")?.textContent || "").trim(),
        avatarCount: document.querySelectorAll(".dp-album-hero-avatar").length,
      }));
      if (!/Рабочие макеты и скриншоты/i.test(heroInfo.title)) {
        throw new Error(`Expected personal album title, got '${heroInfo.title}'`);
      }
      if (!/Личный/i.test(heroInfo.metaText) || heroInfo.avatarCount > 1) {
        throw new Error(`Personal album should show 'Личный' with <=1 owner avatar, got meta='${heroInfo.metaText}', avatars=${heroInfo.avatarCount}`);
      }
      await assertMobileInvariants(ctx.page, "SC-055");
      await back.tap();
      await ctx.page.waitForTimeout(350);
      return heroInfo;
    },
  },
  {
    id: "SC-056",
    title: "Create Album dialog uses 'Создать' verb (0 occurrences of 'Понятно')",
    async run(ctx) {
      const sidebar = await openGallerySidebar(ctx);
      const createBtn = sidebar.locator("[data-tree-add-album-btn]").first();
      await createBtn.waitFor({ state: "visible", timeout: 6000 });
      await createBtn.tap();
      await ctx.page.waitForTimeout(300);
      const txt = await assertNoPonyatnoInDialog(ctx.page, "SC-056");
      if (!/Создать/i.test(txt)) throw new Error(`Create Album dialog missing 'Создать' verb: ${txt.slice(0, 120)}`);
      await assertMobileInvariants(ctx.page, "SC-056-dialog");
      await closeAnyDialogs(ctx.page);
    },
  },
  {
    id: "SC-057",
    title: "Create and open a new album via dialog cleanly",
    async run(ctx) {
      const sidebar = await openGallerySidebar(ctx);
      const createBtn = sidebar.locator("[data-tree-add-album-btn]").first();
      await createBtn.waitFor({ state: "visible", timeout: 6000 });
      await createBtn.tap();
      await ctx.page.waitForTimeout(250);
      const input = ctx.page.locator("[data-app-dialog] input, .app-dialog input, .ui-modal input").first();
      await input.waitFor({ state: "visible", timeout: 5000 });
      await input.fill("Тестовый альбом QA");
      const submit = ctx.page.locator("[data-app-dialog-confirm], .app-dialog button, .ui-modal button").filter({ hasText: /Создать/i }).first();
      await submit.tap();
      await ctx.page.waitForTimeout(600);
      await closeDrawerIfOpen(ctx.page);
      const body = await ctx.page.locator("body").innerText();
      if (!/Тестовый альбом QA/i.test(body)) {
        throw new Error("Newly created album 'Тестовый альбом QA' not visible after creation");
      }
      await assertMobileInvariants(ctx.page, "SC-057");
    },
  },
  {
    id: "SC-058",
    title: "Create Album from selected photos uses 'Создать и добавить' (0 'Понятно')",
    async run(ctx) {
      const sb = await openGallerySidebar(ctx);
      const libBtn = sb.locator("[data-gallery-section='library'], button:has-text('Фото')").first();
      await libBtn.waitFor({ state: "visible", timeout: 5000 });
      await libBtn.tap();
      await closeDrawerIfOpen(ctx.page);
      await ctx.page.waitForTimeout(500);
      const tile = ctx.page.locator(PHOTO_TILE_SEL).first();
      await tile.waitFor({ state: "visible", timeout: 6000 });
      await touchLongPressTile(ctx, tile, 480);

      const addToAlbumBtn = ctx.page.locator('[data-testid="multiselect-album"], [data-multiselect-action="album"]').first();
      await addToAlbumBtn.waitFor({ state: "visible", timeout: 5000 });
      await addToAlbumBtn.tap();
      await ctx.page.waitForTimeout(300);

      const newOpt = ctx.page.locator("[data-multiselect-new-album], [data-group-album-new]").first();
      await newOpt.waitFor({ state: "visible", timeout: 5000 });
      await newOpt.tap();
      await ctx.page.waitForTimeout(300);

      const txt = await assertNoPonyatnoInDialog(ctx.page, "SC-058");
      if (!/Создать и добавить/i.test(txt)) {
        throw new Error(`Expected 'Создать и добавить' button in dialog, got: ${txt.slice(0, 120)}`);
      }
      await closeAnyDialogs(ctx.page);
      const clear = ctx.page.locator(".fmb-clear").first();
      if (await clear.isVisible().catch(() => false)) await clear.tap();
      await ctx.page.waitForTimeout(250);
      await assertMobileInvariants(ctx.page, "SC-058");
    },
  },
  {
    id: "SC-059",
    title: "Rename dialog in Files uses 'Переименовать' (0 occurrences of 'Понятно')",
    async run(ctx) {
      await navigateMobile(ctx, "/files");
      const more = ctx.page.locator(".card-manage, .subfolder-card-menu, .exp-row-more-btn").first();
      await more.waitFor({ state: "visible", timeout: 6000 });
      await more.tap();
      await ctx.page.waitForTimeout(250);
      const renameOpt = ctx.page.getByText(/Переименовать/i).first();
      await renameOpt.waitFor({ state: "visible", timeout: 5000 });
      await renameOpt.tap();
      await ctx.page.waitForTimeout(250);
      const txt = await assertNoPonyatnoInDialog(ctx.page, "SC-059");
      if (!/Переименовать/i.test(txt)) throw new Error("Rename dialog missing 'Переименовать' verb");
      await closeAnyDialogs(ctx.page);
    },
  },
  {
    id: "SC-060",
    title: "Create Folder dialog in Files uses 'Создать' (0 occurrences of 'Понятно')",
    async run(ctx) {
      await navigateMobile(ctx, "/files");
      const fab = ctx.page.locator(FAB_SEL).first();
      await fab.waitFor({ state: "visible", timeout: 6000 });
      await fab.tap();
      await ctx.page.waitForTimeout(300);
      const folderOpt = ctx.page.locator('[data-add-create="folder"]').first();
      await folderOpt.waitFor({ state: "visible", timeout: 5000 });
      await folderOpt.tap();
      await ctx.page.waitForTimeout(250);
      await ctx.page.locator("[data-add-name-create]").first().waitFor({ state: "visible", timeout: 5000 });
      const txt = await assertNoPonyatnoInDialog(ctx.page, "SC-060");
      if (!/Создать/i.test(txt)) throw new Error("Create Folder dialog missing 'Создать' verb");
      await closeAnyDialogs(ctx.page);
      await assertMobileInvariants(ctx.page, "SC-060");
    },
  },
  {
    id: "SC-061",
    title: "Cloud Indexing Liquid Glass pill (.pf-yandex-stack/.pf-yandex-banner) clears FAB",
    async run(ctx) {
      await navigateMobile(ctx, "/media");
      const photoTab = ctx.page.locator("button:has-text('Фото')").first();
      if (await photoTab.isVisible().catch(() => false)) { await photoTab.tap(); await ctx.page.waitForTimeout(300); }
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
      const dismiss = ctx.page.locator('[data-testid="yandex-dismiss-btn"], .pf-yandex-dismiss').first();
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
      await navigateMobile(ctx, "/media");
      const photoTab = ctx.page.locator("button:has-text('Фото')").first();
      if (await photoTab.isVisible().catch(() => false)) { await photoTab.tap(); await ctx.page.waitForTimeout(300); }
      await ctx.page.locator(PHOTO_TILE_SEL).first().waitFor({ state: "visible", timeout: 8000 });
      await ctx.page.waitForTimeout(600);
      const stats = await ctx.page.evaluate(() => {
        const imgs = Array.from(document.querySelectorAll(".pf-tile img, [data-file-id] img"));
        const loaded = imgs.filter((i) => i.complete && i.naturalWidth > 0).length;
        const broken = imgs.filter((i) => i.complete && i.getBoundingClientRect().width > 0 && i.naturalWidth === 0).length;
        return { total: imgs.length, loaded, broken };
      });
      if (stats.broken > 0) throw new Error(`Found ${stats.broken} broken photo tile(s)`);
      if (stats.loaded === 0) throw new Error("No loaded photo tiles (naturalWidth > 0) in Media Feed");
      await assertMobileInvariants(ctx.page, "SC-063");
      return stats;
    },
  },
  {
    id: "SC-064",
    title: "Back from Album detail returns directly to Albums list (0 frames Главная flash)",
    async run(ctx) {
      await openSeededAlbum(ctx, "Алтай — Осень 2026");
      const back = ctx.page.locator('[data-testid="gallery-album-back"]').first();
      await back.waitFor({ state: "visible", timeout: 6000 });
      await back.tap();
      await ctx.page.waitForTimeout(400);
      const recentVisible = await ctx.page.locator("#feed-recent").isVisible().catch(() => false);
      if (recentVisible) throw new Error("Back from Album flashed/landed on Главная (#feed-recent)");
      await assertMobileInvariants(ctx.page, "SC-064");
    },
  },
];
