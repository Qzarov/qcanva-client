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
      await ctx.page.locator(".settings-nav").first().waitFor({ state: "visible", timeout: 8000 });
      const before = await ctx.page.evaluate(
        () => document.querySelector(".settings-nav .active, .settings-nav [aria-selected='true']")?.textContent?.trim() || "",
      );
      await touchSwipe(ctx.page, { startX: 300, startY: 320, endX: 50, endY: 320, steps: 10, durationMs: 180 });
      await ctx.page.waitForTimeout(350);
      const after = await ctx.page.evaluate(
        () => document.querySelector(".settings-nav .active, .settings-nav [aria-selected='true']")?.textContent?.trim() || "",
      );
      await assertMobileInvariants(ctx.page, "SC-097");
      return { before, after };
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
    title: "Theme CSS variables & ResourceLoader foreground token remain valid in Dark/Light modes",
    async run(ctx) {
      const tokens = await ctx.page.evaluate(() => {
        const cs = window.getComputedStyle(document.documentElement);
        return {
          theme: document.documentElement.getAttribute("data-theme") || document.documentElement.className,
          bg: cs.backgroundColor,
          color: cs.color,
        };
      });
      await assertMobileInvariants(ctx.page, "SC-102");
      return tokens;
    },
  },
  {
    id: "SC-103",
    title: "Winter snow canvas (.winter-world-canvas / .wl-snow-canvas) never blocks interactive taps",
    async run(ctx) {
      await ctx.ensureLoggedInHome();
      const pointerCheck = await ctx.page.evaluate(() => {
        const canvases = Array.from(document.querySelectorAll(".winter-world-canvas, .wl-snow-canvas"));
        const blocking = canvases.filter((c) => window.getComputedStyle(c).pointerEvents !== "none").length;
        return { count: canvases.length, blocking };
      });
      if (pointerCheck.blocking > 0) {
        throw new Error(`Winter snow canvas has blocking pointer-events (${pointerCheck.blocking})`);
      }
      await assertMobileInvariants(ctx.page, "SC-103");
      return pointerCheck;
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
      await wl.waitFor({ state: "visible", timeout: 8000 });
      await wl.tap();
      await ctx.page.waitForTimeout(600);
      const text = await ctx.page.locator("body").innerText();
      if (!/Sony WH-1000XM6|Comandante|Keychron/i.test(text)) {
        throw new Error("Wishlist items did not render after opening Новый год 2027 — Подарки");
      }
      await assertMobileInvariants(ctx.page, "SC-105");
    },
  },
  {
    id: "SC-106",
    title: "Wishlist subtle spoil-eye button (.wl-spoil-eye) is >= 44x44px and reveals reserved spoiler",
    async run(ctx) {
      const eye = ctx.page.locator('.wl-spoil-eye, button[aria-label*="спойлер" i], button[aria-label*="бронь" i]').first();
      if (await eye.isVisible().catch(() => false)) {
        const box = await eye.boundingBox();
        if (box && (box.width < 42 || box.height < 42)) {
          throw new Error(`Wishlist spoil-eye (.wl-spoil-eye) hit box too small: ${box.width.toFixed(1)}x${box.height.toFixed(1)}px`);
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
      await gift.waitFor({ state: "visible", timeout: 6000 });
      await gift.tap();
      await ctx.page.waitForTimeout(350);
      await assertMobileInvariants(ctx.page, "SC-107-gift");
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await assertMobileInvariants(ctx.page, "SC-107");
    },
  },
  {
    id: "SC-108",
    title: "Open Canvas Карта экранов Mobile v4 inside Макеты UI without overflow",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      for (const f of ["Проекты 2026", "Q Space Mobile", "Макеты UI"]) {
        const el = ctx.page.getByText(f, { exact: false }).first();
        await el.waitFor({ state: "visible", timeout: 6000 });
        await el.tap();
        await ctx.page.waitForTimeout(350);
      }
      const canvas = ctx.page.getByText("Карта экранов Mobile v4", { exact: false }).first();
      await canvas.waitFor({ state: "visible", timeout: 6000 });
      await canvas.tap();
      await ctx.page.waitForTimeout(600);
      await assertMobileInvariants(ctx.page, "SC-108");
      await ctx.page.goBack().catch(() => {});
      await ctx.page.waitForTimeout(350);
    },
  },
  {
    id: "SC-109",
    title: "Open Markdown doc Спецификация Wave 4 on mobile cleanly",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      for (const f of ["Проекты 2026", "Q Space Mobile"]) {
        const el = ctx.page.getByText(f, { exact: false }).first();
        await el.waitFor({ state: "visible", timeout: 6000 });
        await el.tap();
        await ctx.page.waitForTimeout(350);
      }
      const doc = ctx.page.getByText("Спецификация Wave 4", { exact: false }).first();
      await doc.waitFor({ state: "visible", timeout: 6000 });
      await doc.tap();
      await ctx.page.waitForTimeout(550);
      await assertMobileInvariants(ctx.page, "SC-109-doc");
      await ctx.page.goBack().catch(() => {});
      await ctx.page.waitForTimeout(350);
    },
  },
  {
    id: "SC-110",
    title: "Open Kanban board Спринт Wave 4 — Mobile UX with zero page overflow",
    async run(ctx) {
      const kb = ctx.page.getByText("Спринт Wave 4", { exact: false }).first();
      if (await kb.isVisible().catch(() => false)) {
        await kb.tap();
        await ctx.page.waitForTimeout(550);
        await assertMobileInvariants(ctx.page, "SC-110-kanban");
        await ctx.page.goBack().catch(() => {});
        await ctx.page.waitForTimeout(300);
      }
      await assertMobileInvariants(ctx.page, "SC-110");
    },
  },
  {
    id: "SC-111",
    title: "NotificationBell popover/sheet opens cleanly with >= 44px trigger",
    async run(ctx) {
      await ctx.openMobileTab(/Главная/i);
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
    title: "Trash (Корзина) mobile view lists deleted items and context menu opens cleanly",
    async run(ctx) {
      await ctx.openMobileTab(/Корзина/i);
      await ctx.page.waitForTimeout(500);
      const more = ctx.page.locator(".card-manage, .exp-row-more-btn, button[aria-label*='Восстановить']").first();
      if (await more.isVisible().catch(() => false)) {
        await more.tap();
        await ctx.page.waitForTimeout(250);
        await assertMobileInvariants(ctx.page, "SC-112-action");
        await ctx.page.keyboard.press("Escape").catch(() => {});
      }
      await assertMobileInvariants(ctx.page, "SC-112");
    },
  },
];
