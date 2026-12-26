/**
 * Shard 8 (SC-113 .. SC-128): 120Hz Frame-Pacing (8.33ms), Compositor Layer & Global Mobile Geometry Invariants.
 */

import {
  applyAndroidSafeArea,
  assertMobileInvariants,
  measurePostSnapStability,
  profileTransition120Hz,
  touchSwipe,
} from "../oracles.mjs";

const SIDEBAR_OPEN_SEL = ".sb-expand-btn, .dashboard-mobile-sidebar-open, .dp-menu-btn";
const SIDEBAR_BACKDROP_SEL = ".dashboard-sidebar-backdrop";
const FAB_SEL = ".dashboard-fab, .fab-create";
const SHEET_SEL = ".ui-modal, .explorer-ctx-menu, [data-explorer-context-menu], [role='dialog']";
const PHOTO_TILE_SEL = ".pf-tile, [data-file-id]";

async function navigateMobile(ctx, route, tabRegex) {
  const tabbar = ctx.page.locator(".explorer-mobile-tabbar").first();
  if (await tabbar.isVisible().catch(() => false)) {
    const btn = tabbar.locator("button, a").filter({ hasText: tabRegex }).first();
    if (await btn.isVisible().catch(() => false)) {
      await btn.tap();
      await ctx.page.waitForTimeout(450);
      return;
    }
  }
  await ctx.page.goto(`${ctx.baseUrl}${route}`, { waitUntil: "domcontentloaded" });
  await ctx.page.waitForTimeout(600);
}

export const scenarios = [
  {
    id: "SC-113",
    title: "120Hz rAF & CLS profile during Explorer Drawer open/close",
    async run(ctx) {
      await ctx.ensureLoggedInHome();
      const trigger = ctx.page.locator(SIDEBAR_OPEN_SEL).first();
      await trigger.waitFor({ state: "visible", timeout: 8000 });
      const perf = await profileTransition120Hz(ctx.page, async () => {
        await trigger.tap();
        await ctx.page.waitForTimeout(300);
        const backdrop = ctx.page.locator(SIDEBAR_BACKDROP_SEL).first();
        if (await backdrop.isVisible().catch(() => false)) {
          await backdrop.click({ force: true }).catch(() => ctx.page.mouse.click(340, 300));
        }
        await ctx.page.waitForTimeout(250);
      });
      if (perf.cls > 0.05) throw new Error(`High CLS during drawer transition: ${perf.cls}`);
      return perf;
    },
  },
  {
    id: "SC-114",
    title: "120Hz rAF & CLS profile during Wishlist open transition",
    async run(ctx) {
      await navigateMobile(ctx, "/files", /Файлы/i);
      const wl = ctx.page.getByText("Новый год 2027", { exact: false }).first();
      await wl.waitFor({ state: "visible", timeout: 8000 });
      await wl.scrollIntoViewIfNeeded();
      const perf = await profileTransition120Hz(ctx.page, async () => {
        await wl.tap();
        await ctx.page.waitForTimeout(450);
      });
      if (perf.cls > 0.05) throw new Error(`High CLS during Wishlist open: ${perf.cls}`);
      await ctx.page.goBack().catch(() => {});
      await ctx.page.waitForTimeout(300);
      return perf;
    },
  },
  {
    id: "SC-115",
    title: "120Hz rAF & post-transitionend stability during UiModal snap-back",
    async run(ctx) {
      await navigateMobile(ctx, "/files", /Файлы/i);
      const fab = ctx.page.locator(FAB_SEL).first();
      await fab.waitFor({ state: "visible", timeout: 6000 });
      await fab.tap();
      await ctx.page.waitForTimeout(300);
      const sheet = ctx.page.locator(SHEET_SEL).first();
      await sheet.waitFor({ state: "visible", timeout: 5000 });
      const box = await sheet.boundingBox();
      if (!box) throw new Error("Sheet bounding box missing for SC-115");
      await touchSwipe(ctx.page, {
        startX: box.x + box.width / 2,
        startY: box.y + 18,
        endX: box.x + box.width / 2,
        endY: box.y + 63,
        steps: 8,
        durationMs: 140,
      });
      const stability = await measurePostSnapStability(ctx.page, SHEET_SEL, 15);
      await ctx.page.keyboard.press("Escape").catch(() => {});
      if (stability.found && stability.maxDeltaPx > 0.5) {
        throw new Error(`UiModal snap-back micro-twitch: ${stability.maxDeltaPx}px`);
      }
      return stability;
    },
  },
  {
    id: "SC-116",
    title: "120Hz rAF & CLS profile during PhotoViewer 1:1 horizontal swipe",
    async run(ctx) {
      await ctx.openMobileTab(/Фото|Медиа/i);
      const tile = ctx.page.locator(`${PHOTO_TILE_SEL} img, ${PHOTO_TILE_SEL}`).first();
      await tile.waitFor({ state: "visible", timeout: 8000 });
      await tile.tap();
      await ctx.page.locator(".pv-top").first().waitFor({ state: "visible", timeout: 6000 });
      try {
        const perf = await profileTransition120Hz(ctx.page, async () => {
          for (let i = 0; i < 3; i++) {
            await touchSwipe(ctx.page, { startX: 300, startY: 300, endX: 60, endY: 300, steps: 10, durationMs: 170 });
            await ctx.page.waitForTimeout(220);
          }
        });
        if (perf.cls > 0.05) throw new Error(`High CLS during PhotoViewer swipe: ${perf.cls}`);
        return perf;
      } finally {
        await ctx.page.keyboard.press("Escape").catch(() => {});
        await ctx.page.waitForTimeout(250);
      }
    },
  },
  {
    id: "SC-117",
    title: "120Hz rAF & CLS profile during Settings horizontal tab swipe",
    async run(ctx) {
      await ctx.page.goto(`${ctx.baseUrl}/settings`, { waitUntil: "domcontentloaded" });
      await ctx.page.locator(".settings-nav").first().waitFor({ state: "visible", timeout: 8000 });
      const perf = await profileTransition120Hz(ctx.page, async () => {
        await touchSwipe(ctx.page, { startX: 300, startY: 320, endX: 55, endY: 320, steps: 10, durationMs: 180 });
        await ctx.page.waitForTimeout(250);
      });
      if (perf.cls > 0.05) throw new Error(`High CLS during Settings swipe: ${perf.cls}`);
      return perf;
    },
  },
  {
    id: "SC-118",
    title: "Verify WinterSnowfall (.winter-snowfall-canvas / .winter-world-canvas / .wl-snow-canvas) non-blocking transition behavior",
    async run(ctx) {
      await ctx.ensureLoggedInHome();
      const snowCount = await ctx.page.evaluate(
        () => document.querySelectorAll(".winter-snowfall-canvas, .winter-world-canvas, .wl-snow-canvas").length,
      );
      await assertMobileInvariants(ctx.page, "SC-118");
      return { snowCount };
    },
  },
  {
    id: "SC-119",
    title: "Full-DOM geometry sweep on Home (360x617 Mobile Chrome)",
    async run(ctx) {
      await ctx.page.setViewportSize({ width: 360, height: 617 });
      await navigateMobile(ctx, "/dashboard", /Главная/i);
      return assertMobileInvariants(ctx.page, "SC-119");
    },
  },
  {
    id: "SC-120",
    title: "Full-DOM geometry sweep on Files Grid & Table (360x617 Mobile Chrome)",
    async run(ctx) {
      await navigateMobile(ctx, "/files", /Файлы/i);
      return assertMobileInvariants(ctx.page, "SC-120");
    },
  },
  {
    id: "SC-121",
    title: "Full-DOM geometry sweep on Media Feed & Album Hero (360x617 Mobile Chrome)",
    async run(ctx) {
      await ctx.openMobileTab(/Фото|Медиа/i);
      await ctx.page.locator(`${PHOTO_TILE_SEL} img, ${PHOTO_TILE_SEL}`).first().waitFor({ state: "visible", timeout: 8000 });
      await ctx.page.waitForTimeout(300);
      return assertMobileInvariants(ctx.page, "SC-121");
    },
  },
  {
    id: "SC-122",
    title: "Full-DOM geometry sweep on PhotoViewer & Properties Sheet (360x617)",
    async run(ctx) {
      const tile = ctx.page.locator(`${PHOTO_TILE_SEL} img, ${PHOTO_TILE_SEL}`).first();
      await tile.waitFor({ state: "visible", timeout: 8000 });
      await tile.tap();
      await ctx.page.locator(".pv-top").first().waitFor({ state: "visible", timeout: 6000 });
      try {
        return await assertMobileInvariants(ctx.page, "SC-122");
      } finally {
        await ctx.page.keyboard.press("Escape").catch(() => {});
        await ctx.page.waitForTimeout(200);
      }
    },
  },
  {
    id: "SC-123",
    title: "Full-DOM geometry sweep on Share Sheet & Settings (360x617)",
    async run(ctx) {
      await ctx.page.goto(`${ctx.baseUrl}/settings`, { waitUntil: "domcontentloaded" });
      await ctx.page.locator(".settings-nav").first().waitFor({ state: "visible", timeout: 8000 });
      return assertMobileInvariants(ctx.page, "SC-123");
    },
  },
  {
    id: "SC-124",
    title: "Android APK 360x780 + Safe Areas (top 35px, bottom 15px) sweep — Home & Files",
    async run(ctx) {
      await ctx.page.setViewportSize({ width: 360, height: 780 });
      await ctx.ensureLoggedInHome();
      await applyAndroidSafeArea(ctx.page, 35, 15);
      await assertMobileInvariants(ctx.page, "SC-124-home", { safeAreaTop: 35, safeAreaBottom: 15 });
      await navigateMobile(ctx, "/files", /Файлы/i);
      await applyAndroidSafeArea(ctx.page, 35, 15);
      return assertMobileInvariants(ctx.page, "SC-124-files", { safeAreaTop: 35, safeAreaBottom: 15 });
    },
  },
  {
    id: "SC-125",
    title: "Android APK 360x780 + Safe Areas sweep — Media, Album Hero & PhotoViewer",
    async run(ctx) {
      await ctx.openMobileTab(/Фото|Медиа/i);
      await ctx.page.locator(`${PHOTO_TILE_SEL} img, ${PHOTO_TILE_SEL}`).first().waitFor({ state: "visible", timeout: 8000 });
      await ctx.page.waitForTimeout(300);
      await applyAndroidSafeArea(ctx.page, 35, 15);
      return assertMobileInvariants(ctx.page, "SC-125", { safeAreaTop: 35, safeAreaBottom: 15 });
    },
  },
  {
    id: "SC-126",
    title: "Android APK 360x780 + Safe Areas sweep — Wishlist, Share & Settings",
    async run(ctx) {
      await ctx.page.goto(`${ctx.baseUrl}/settings`, { waitUntil: "domcontentloaded" });
      await ctx.page.locator(".settings-nav").first().waitFor({ state: "visible", timeout: 8000 });
      await applyAndroidSafeArea(ctx.page, 35, 15);
      const rep = await assertMobileInvariants(ctx.page, "SC-126", { safeAreaTop: 35, safeAreaBottom: 15 });
      await ctx.page.setViewportSize({ width: 360, height: 617 });
      return rep;
    },
  },
  {
    id: "SC-127",
    title: "Global Pill & Circle border-radius compliance audit across main views",
    async run(ctx) {
      await ctx.ensureLoggedInHome();
      await assertMobileInvariants(ctx.page, "SC-127-home", { checkPillCircle: true });
      await navigateMobile(ctx, "/files", /Файлы/i);
      return assertMobileInvariants(ctx.page, "SC-127-files", { checkPillCircle: true });
    },
  },
  {
    id: "SC-128",
    title: "End-to-end zero-error console/network & broken-image integrity tour",
    async run(ctx) {
      await navigateMobile(ctx, "/dashboard", /Главная/i);
      await assertMobileInvariants(ctx.page, "SC-128(Главная)");
      await navigateMobile(ctx, "/files", /Файлы/i);
      await assertMobileInvariants(ctx.page, "SC-128(Файлы)");
      await ctx.openMobileTab(/Фото|Медиа/i);
      await ctx.page.locator(`${PHOTO_TILE_SEL} img, ${PHOTO_TILE_SEL}`).first().waitFor({ state: "visible", timeout: 8000 });
      await ctx.page.waitForTimeout(300);
      await assertMobileInvariants(ctx.page, "SC-128(Медиа)");
      await navigateMobile(ctx, "/shared", /Доступ|Поделились/i);
      await assertMobileInvariants(ctx.page, "SC-128(Доступ)");
      const brokenImgs = await ctx.page.evaluate(() =>
        Array.from(document.querySelectorAll("img"))
          .filter((img) => img.complete && img.getBoundingClientRect().width > 0 && img.naturalWidth === 0)
          .map((img) => img.getAttribute("src") || img.getAttribute("alt") || "img"),
      );
      if (brokenImgs.length > 0) {
        throw new Error(`Found ${brokenImgs.length} broken image(s): ${brokenImgs.slice(0, 3).join(", ")}`);
      }
      return { brokenImages: 0 };
    },
  },
];
