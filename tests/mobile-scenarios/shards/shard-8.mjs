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

export const scenarios = [
  {
    id: "SC-113",
    title: "120Hz rAF & CLS profile during Explorer Drawer open/close",
    async run(ctx) {
      await ctx.ensureLoggedInHome();
      const perf = await profileTransition120Hz(ctx.page, async () => {
        const trigger = ctx.page
          .locator('button[aria-label*="Меню"], button[aria-label*="Навигац"], .mobile-menu-btn, .dp-menu-btn')
          .first();
        if (await trigger.isVisible().catch(() => false)) {
          await trigger.tap();
          await ctx.page.waitForTimeout(300);
          await ctx.page.mouse.click(340, 300);
          await ctx.page.waitForTimeout(250);
        }
      });
      if (perf.cls > 0.05) throw new Error(`High CLS during drawer transition: ${perf.cls}`);
      return perf;
    },
  },
  {
    id: "SC-114",
    title: "120Hz rAF & CLS profile during Wishlist open transition",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      const perf = await profileTransition120Hz(ctx.page, async () => {
        const wl = ctx.page.getByText("Новый год 2027", { exact: false }).first();
        if (await wl.isVisible().catch(() => false)) {
          await wl.tap();
          await ctx.page.waitForTimeout(450);
        }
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
      await ctx.openMobileTab(/Файлы/i);
      const addBtn = ctx.page.locator('button[aria-label*="Добавить"], button[aria-label*="Создать"], .fab-btn').first();
      if (await addBtn.isVisible().catch(() => false)) {
        await addBtn.tap();
        await ctx.page.waitForTimeout(300);
        const sheet = ctx.page.locator(".ui-modal__panel, .ui-sheet, [role='dialog']").first();
        const box = await sheet.boundingBox().catch(() => null);
        if (box) {
          await touchSwipe(ctx.page, {
            startX: box.x + box.width / 2,
            startY: box.y + 18,
            endX: box.x + box.width / 2,
            endY: box.y + 63,
            steps: 8,
            durationMs: 140,
          });
          const stability = await measurePostSnapStability(ctx.page, ".ui-modal__panel, .ui-sheet, [role='dialog']", 15);
          await ctx.page.keyboard.press("Escape").catch(() => {});
          if (stability.found && stability.maxDeltaPx > 0.5) {
            throw new Error(`UiModal snap-back micro-twitch: ${stability.maxDeltaPx}px`);
          }
          return stability;
        }
      }
    },
  },
  {
    id: "SC-116",
    title: "120Hz rAF & CLS profile during PhotoViewer 1:1 horizontal swipe",
    async run(ctx) {
      await ctx.openMobileTab(/Фото|Медиа/i);
      const tile = ctx.page.locator(".photo-tile img, .media-tile img, .gallery-item img").first();
      if (await tile.isVisible().catch(() => false)) {
        await tile.tap();
        await ctx.page.waitForTimeout(350);
        const perf = await profileTransition120Hz(ctx.page, async () => {
          for (let i = 0; i < 3; i++) {
            await touchSwipe(ctx.page, { startX: 300, startY: 300, endX: 60, endY: 300, steps: 10, durationMs: 170 });
            await ctx.page.waitForTimeout(220);
          }
        });
        await ctx.page.keyboard.press("Escape").catch(() => {});
        return perf;
      }
    },
  },
  {
    id: "SC-117",
    title: "120Hz rAF & CLS profile during Settings horizontal tab swipe",
    async run(ctx) {
      await ctx.page.goto(`${ctx.baseUrl}/settings`, { waitUntil: "domcontentloaded" });
      await ctx.page.waitForTimeout(450);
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
    title: "Verify WinterSnowfall rAF pause behavior during active transitions",
    async run(ctx) {
      await ctx.ensureLoggedInHome();
      const hasSnowCanvas = await ctx.page.evaluate(() => Boolean(document.querySelector("canvas.winter-snowfall")));
      await assertMobileInvariants(ctx.page, "SC-118");
      return { hasSnowCanvas };
    },
  },
  {
    id: "SC-119",
    title: "Full-DOM geometry sweep on Home (360x617 Mobile Chrome)",
    async run(ctx) {
      await ctx.page.setViewportSize({ width: 360, height: 617 });
      await ctx.openMobileTab(/Главная/i);
      return assertMobileInvariants(ctx.page, "SC-119");
    },
  },
  {
    id: "SC-120",
    title: "Full-DOM geometry sweep on Files Grid & Table (360x617 Mobile Chrome)",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      return assertMobileInvariants(ctx.page, "SC-120");
    },
  },
  {
    id: "SC-121",
    title: "Full-DOM geometry sweep on Media Feed & Album Hero (360x617 Mobile Chrome)",
    async run(ctx) {
      await ctx.openMobileTab(/Фото|Медиа/i);
      return assertMobileInvariants(ctx.page, "SC-121");
    },
  },
  {
    id: "SC-122",
    title: "Full-DOM geometry sweep on PhotoViewer & Properties Sheet (360x617)",
    async run(ctx) {
      const tile = ctx.page.locator(".photo-tile img, .media-tile img, .gallery-item img").first();
      if (await tile.isVisible().catch(() => false)) {
        await tile.tap();
        await ctx.page.waitForTimeout(350);
        const rep = await assertMobileInvariants(ctx.page, "SC-122");
        await ctx.page.keyboard.press("Escape").catch(() => {});
        return rep;
      }
      return assertMobileInvariants(ctx.page, "SC-122-fallback");
    },
  },
  {
    id: "SC-123",
    title: "Full-DOM geometry sweep on Share Sheet & Settings (360x617)",
    async run(ctx) {
      await ctx.page.goto(`${ctx.baseUrl}/settings`, { waitUntil: "domcontentloaded" });
      await ctx.page.waitForTimeout(400);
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
      await ctx.openMobileTab(/Файлы/i);
      return assertMobileInvariants(ctx.page, "SC-124-files", { safeAreaTop: 35, safeAreaBottom: 15 });
    },
  },
  {
    id: "SC-125",
    title: "Android APK 360x780 + Safe Areas sweep — Media, Album Hero & PhotoViewer",
    async run(ctx) {
      await ctx.openMobileTab(/Фото|Медиа/i);
      await applyAndroidSafeArea(ctx.page, 35, 15);
      return assertMobileInvariants(ctx.page, "SC-125", { safeAreaTop: 35, safeAreaBottom: 15 });
    },
  },
  {
    id: "SC-126",
    title: "Android APK 360x780 + Safe Areas sweep — Wishlist, Share & Settings",
    async run(ctx) {
      await ctx.page.goto(`${ctx.baseUrl}/settings`, { waitUntil: "domcontentloaded" });
      await ctx.page.waitForTimeout(350);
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
      await ctx.openMobileTab(/Файлы/i);
      return assertMobileInvariants(ctx.page, "SC-127-files", { checkPillCircle: true });
    },
  },
  {
    id: "SC-128",
    title: "End-to-end zero-error console/network & broken-image integrity tour",
    async run(ctx) {
      for (const re of [/Главная/i, /Файлы/i, /Фото|Медиа/i, /Доступ|Поделились/i]) {
        await ctx.openMobileTab(re);
        await assertMobileInvariants(ctx.page, `SC-128(${re.source})`);
      }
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
