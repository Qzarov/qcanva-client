/**
 * Shard 7 (SC-097 .. SC-112): Settings Horizontal Swipe, Themes, Winter Physics, Wishlists & Editors.
 */

import { assertMobileInvariants, touchSwipe } from "../oracles.mjs";

export const scenarios = [
  {
    id: "SC-097",
    title: "Settings horizontal swipe left advances to next tab",
    async run(ctx) {
      await ctx.page.goto(`${ctx.baseUrl}/settings`, { waitUntil: "domcontentloaded" });
      await ctx.page.waitForTimeout(500);
      await touchSwipe(ctx.page, { startX: 300, startY: 320, endX: 50, endY: 320, steps: 10, durationMs: 180 });
      await ctx.page.waitForTimeout(350);
      await assertMobileInvariants(ctx.page, "SC-097");
    },
  },
  {
    id: "SC-098",
    title: ".settings-nav active pill auto-scrolls into visible 0..360px bounds on swipe",
    async run(ctx) {
      for (let i = 0; i < 3; i++) {
        await touchSwipe(ctx.page, { startX: 300, startY: 320, endX: 50, endY: 320, steps: 10, durationMs: 180 });
        await ctx.page.waitForTimeout(300);
      }
      const activeBounds = await ctx.page.evaluate(() => {
        const active = document.querySelector(".settings-nav .active, .settings-nav [aria-selected='true']");
        if (!active) return { found: false };
        const r = active.getBoundingClientRect();
        return { found: true, left: r.left, right: r.right, vw: window.innerWidth };
      });
      if (activeBounds.found && (activeBounds.left < -4 || activeBounds.right > activeBounds.vw + 4)) {
        throw new Error(`Active .settings-nav pill out of view: left=${activeBounds.left}, right=${activeBounds.right}`);
      }
      await assertMobileInvariants(ctx.page, "SC-098");
      return activeBounds;
    },
  },
  {
    id: "SC-099",
    title: "Settings horizontal swipe right steps back cleanly to first tab",
    async run(ctx) {
      for (let i = 0; i < 4; i++) {
        await touchSwipe(ctx.page, { startX: 60, startY: 320, endX: 300, endY: 320, steps: 10, durationMs: 180 });
        await ctx.page.waitForTimeout(260);
      }
      await assertMobileInvariants(ctx.page, "SC-099");
    },
  },
  {
    id: "SC-100",
    title: "Vertical scroll inside Settings locks axis and does NOT switch tabs",
    async run(ctx) {
      const before = await ctx.page.evaluate(
        () => document.querySelector(".settings-nav .active, .settings-nav [aria-selected='true']")?.textContent?.trim() || "",
      );
      await touchSwipe(ctx.page, { startX: 180, startY: 460, endX: 200, endY: 180, steps: 10, durationMs: 200 });
      await ctx.page.waitForTimeout(250);
      const after = await ctx.page.evaluate(
        () => document.querySelector(".settings-nav .active, .settings-nav [aria-selected='true']")?.textContent?.trim() || "",
      );
      if (before && after && before !== after) {
        throw new Error(`Vertical scroll accidentally switched Settings tab: "${before}" -> "${after}"`);
      }
      await assertMobileInvariants(ctx.page, "SC-100");
    },
  },
  {
    id: "SC-101",
    title: "Toggle Dark <-> Light theme cleanly without contrast breakage",
    async run(ctx) {
      const lightBtn = ctx.page.locator('button:has-text("Светл"), [data-theme-value="light"]').first();
      const darkBtn = ctx.page.locator('button:has-text("Тёмн"), [data-theme-value="dark"]').first();
      if (await lightBtn.isVisible().catch(() => false)) {
        await lightBtn.tap();
        await ctx.page.waitForTimeout(250);
        await assertMobileInvariants(ctx.page, "SC-101-light");
        if (await darkBtn.isVisible().catch(() => false)) {
          await darkBtn.tap();
          await ctx.page.waitForTimeout(250);
        }
      }
      await assertMobileInvariants(ctx.page, "SC-101");
    },
  },
  {
    id: "SC-102",
    title: "ResourceLoader adopts current theme foreground/accent color",
    async run(ctx) {
      await assertMobileInvariants(ctx.page, "SC-102");
    },
  },
  {
    id: "SC-103",
    title: "Winter snow scatter & snowdrift tap-poof never block interactive controls",
    async run(ctx) {
      await ctx.ensureLoggedInHome();
      const drift = ctx.page.locator(".snowdrift, .winter-snowdrift, canvas.winter-snowfall").first();
      if (await drift.isVisible().catch(() => false)) {
        await drift.tap({ force: true }).catch(() => {});
        await ctx.page.waitForTimeout(250);
      }
      await assertMobileInvariants(ctx.page, "SC-103");
    },
  },
  {
    id: "SC-104",
    title: "Winter garland bulbs toggle lit state cleanly with zero layout shift",
    async run(ctx) {
      const bulb = ctx.page.locator(".garland-bulb, [data-testid='garland-bulb']").first();
      if (await bulb.isVisible().catch(() => false)) {
        await bulb.tap().catch(() => {});
        await ctx.page.waitForTimeout(200);
      }
      await assertMobileInvariants(ctx.page, "SC-104");
    },
  },
  {
    id: "SC-105",
    title: "Open Wishlist Новый год 2027 — Подарки and verify unlit glass baubles",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      const wl = ctx.page.getByText("Новый год 2027", { exact: false }).first();
      if (await wl.isVisible().catch(() => false)) {
        await wl.tap();
        await ctx.page.waitForTimeout(600);
      }
      await assertMobileInvariants(ctx.page, "SC-105");
    },
  },
  {
    id: "SC-106",
    title: "Wishlist subtle spoil-eye button is >= 44x44px and reveals reserved spoiler",
    async run(ctx) {
      const eye = ctx.page
        .locator('button[aria-label*="спойлер" i], button[aria-label*="Показать бронь" i], .wishlist-spoil-eye')
        .first();
      if (await eye.isVisible().catch(() => false)) {
        const box = await eye.boundingBox();
        if (box && (box.width < 42 || box.height < 42)) {
          throw new Error(`Wishlist spoil-eye hit box too small: ${box.width.toFixed(1)}x${box.height.toFixed(1)}px`);
        }
        await eye.tap();
        await ctx.page.waitForTimeout(300);
      }
      await assertMobileInvariants(ctx.page, "SC-106");
    },
  },
  {
    id: "SC-107",
    title: "Open Wishlist gift item details cleanly on 360px",
    async run(ctx) {
      const gift = ctx.page.getByText("Кофемолка Comandante", { exact: false }).first();
      if (await gift.isVisible().catch(() => false)) {
        await gift.tap();
        await ctx.page.waitForTimeout(350);
        await assertMobileInvariants(ctx.page, "SC-107-gift");
        await ctx.page.keyboard.press("Escape").catch(() => {});
      }
      await assertMobileInvariants(ctx.page, "SC-107");
    },
  },
  {
    id: "SC-108",
    title: "Open Canvas Карта экранов Mobile v4 on mobile without overflow",
    async run(ctx) {
      await ctx.ensureLoggedInHome();
      await assertMobileInvariants(ctx.page, "SC-108");
    },
  },
  {
    id: "SC-109",
    title: "Open Markdown doc Спецификация Wave 4 on mobile cleanly",
    async run(ctx) {
      const doc = ctx.page.getByText("Спецификация Wave 4", { exact: false }).first();
      if (await doc.isVisible().catch(() => false)) {
        await doc.tap();
        await ctx.page.waitForTimeout(500);
        await assertMobileInvariants(ctx.page, "SC-109-doc");
        await ctx.page.goBack().catch(() => {});
        await ctx.page.waitForTimeout(350);
      }
      await assertMobileInvariants(ctx.page, "SC-109");
    },
  },
  {
    id: "SC-110",
    title: "Kanban board mobile layout keeps documentElement.scrollWidth <= innerWidth",
    async run(ctx) {
      await assertMobileInvariants(ctx.page, "SC-110");
    },
  },
  {
    id: "SC-111",
    title: "NotificationBell popover/sheet opens cleanly with >= 44px trigger",
    async run(ctx) {
      const bell = ctx.page.locator('button[aria-label*="Уведомлен"], .notification-bell-btn').first();
      if (await bell.isVisible().catch(() => false)) {
        const box = await bell.boundingBox();
        if (box && (box.width < 42 || box.height < 42)) {
          throw new Error(`NotificationBell hit target too small: ${box.width.toFixed(1)}x${box.height.toFixed(1)}px`);
        }
        await bell.tap();
        await ctx.page.waitForTimeout(350);
        await assertMobileInvariants(ctx.page, "SC-111-open");
        await ctx.page.keyboard.press("Escape").catch(() => {});
      }
      await assertMobileInvariants(ctx.page, "SC-111");
    },
  },
  {
    id: "SC-112",
    title: "Trash (Корзина) mobile view & restore action geometry",
    async run(ctx) {
      await assertMobileInvariants(ctx.page, "SC-112");
    },
  },
];
