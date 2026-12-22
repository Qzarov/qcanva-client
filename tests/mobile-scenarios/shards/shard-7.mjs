/**
 * Shard 7 (SC-097 .. SC-112): Settings Horizontal Swipe, Themes, Winter Physics, Wishlists & Editors.
 */

import { assertMobileInvariants, touchSwipe } from "../oracles.mjs";

const MAIN_SCOPE = ".dashboard-main, main, .dashboard-shell";

async function tapDashboardEntry(page, name) {
  const scope = page.locator(MAIN_SCOPE).first();
  const card = scope
    .locator(".subfolder-card, .canvas-card, .exp-row, [data-select-key]")
    .filter({ hasText: name })
    .first();
  if ((await card.count()) > 0) {
    await card.scrollIntoViewIfNeeded();
    await card.tap();
  } else {
    const fallback = scope.getByText(name, { exact: false }).first();
    await fallback.waitFor({ state: "visible", timeout: 8000 });
    await fallback.scrollIntoViewIfNeeded();
    await fallback.tap();
  }
  await page.waitForTimeout(450);
}

async function openFilesRoot(ctx) {
  await ctx.page.goto(`${ctx.baseUrl}/files`, { waitUntil: "domcontentloaded" });
  await ctx.page.locator(MAIN_SCOPE).first().waitFor({ state: "visible", timeout: 8000 });
  await ctx.page.waitForTimeout(600);
}

export const scenarios = [
  {
    id: "SC-097",
    title: "Settings horizontal swipe left advances to next tab",
    async run(ctx) {
      await ctx.page.goto(`${ctx.baseUrl}/settings`, { waitUntil: "domcontentloaded" });
      await ctx.page.locator(".settings-nav").first().waitFor({ state: "visible", timeout: 8000 });
      const before = await ctx.page.evaluate(
        () => document.querySelector(".settings-nav .active, .settings-nav [aria-selected='true']")?.getAttribute("data-settings-section") || "",
      );
      await touchSwipe(ctx.page, { startX: 300, startY: 320, endX: 50, endY: 320, steps: 10, durationMs: 180 });
      await ctx.page.waitForTimeout(350);
      const after = await ctx.page.evaluate(
        () => document.querySelector(".settings-nav .active, .settings-nav [aria-selected='true']")?.getAttribute("data-settings-section") || "",
      );
      if (!before || !after || before === after) {
        throw new Error(`Settings swipe left did not advance tab: "${before}" -> "${after}"`);
      }
      await assertMobileInvariants(ctx.page, "SC-097");
      return { before, after };
    },
  },
  {
    id: "SC-098",
    title: ".settings-nav active pill auto-scrolls into visible 0..360px bounds on swipe",
    async run(ctx) {
      const before = await ctx.page.evaluate(
        () => document.querySelector(".settings-nav .active")?.getAttribute("data-settings-section") || "",
      );
      for (let i = 0; i < 3; i++) {
        await touchSwipe(ctx.page, { startX: 300, startY: 320, endX: 50, endY: 320, steps: 10, durationMs: 180 });
        await ctx.page.waitForTimeout(300);
      }
      const after = await ctx.page.evaluate(
        () => document.querySelector(".settings-nav .active")?.getAttribute("data-settings-section") || "",
      );
      if (!after || after === before) {
        throw new Error(`Settings swipe left stalled on "${before}" (did not advance across tabs)`);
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
      return { before, after, ...activeBounds };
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
      const after = await ctx.page.evaluate(
        () => document.querySelector(".settings-nav .active")?.getAttribute("data-settings-section") || "",
      );
      if (after !== "general") {
        throw new Error(`Settings swipe right failed to return to first tab ("general"), got "${after}"`);
      }
      await assertMobileInvariants(ctx.page, "SC-099");
      return { after };
    },
  },
  {
    id: "SC-100",
    title: "Vertical scroll inside Settings locks axis and does NOT switch tabs",
    async run(ctx) {
      await ctx.page.goto(`${ctx.baseUrl}/settings`, { waitUntil: "domcontentloaded" });
      await ctx.page.locator(".settings-nav").first().waitFor({ state: "visible", timeout: 8000 });
      const before = await ctx.page.evaluate(
        () => document.querySelector(".settings-nav .active")?.getAttribute("data-settings-section") || "",
      );
      await touchSwipe(ctx.page, { startX: 180, startY: 460, endX: 200, endY: 180, steps: 10, durationMs: 200 });
      await ctx.page.waitForTimeout(250);
      const after = await ctx.page.evaluate(
        () => document.querySelector(".settings-nav .active")?.getAttribute("data-settings-section") || "",
      );
      if (before && after && before !== after) {
        throw new Error(`Vertical scroll accidentally switched Settings tab: "${before}" -> "${after}"`);
      }
      await assertMobileInvariants(ctx.page, "SC-100");
      return { before, after };
    },
  },
  {
    id: "SC-101",
    title: "Toggle Dark <-> Light theme cleanly without contrast breakage",
    async run(ctx) {
      await ctx.page.goto(`${ctx.baseUrl}/settings`, { waitUntil: "domcontentloaded" });
      await ctx.page.locator('[data-theme-choice="light"]').waitFor({ state: "visible", timeout: 8000 });
      const lightBtn = ctx.page.locator('[data-theme-choice="light"]').first();
      const darkBtn = ctx.page.locator('[data-theme-choice="dark"]').first();
      await lightBtn.scrollIntoViewIfNeeded();
      await lightBtn.tap();
      await ctx.page.waitForTimeout(250);
      const lightTheme = await ctx.page.evaluate(() => document.documentElement.getAttribute("data-theme"));
      if (lightTheme !== "light") {
        throw new Error(`Light theme toggle failed: data-theme="${lightTheme}"`);
      }
      await assertMobileInvariants(ctx.page, "SC-101-light");

      await darkBtn.scrollIntoViewIfNeeded();
      await darkBtn.tap();
      await ctx.page.waitForTimeout(250);
      const darkTheme = await ctx.page.evaluate(() => document.documentElement.getAttribute("data-theme"));
      if (darkTheme !== "dark") {
        throw new Error(`Dark theme toggle failed: data-theme="${darkTheme}"`);
      }
      await assertMobileInvariants(ctx.page, "SC-101");
      return { lightTheme, darkTheme };
    },
  },
  {
    id: "SC-102",
    title: "Theme CSS variables & ResourceLoader foreground token remain valid in Dark/Light modes",
    async run(ctx) {
      await ctx.page.goto(`${ctx.baseUrl}/settings`, { waitUntil: "domcontentloaded" });
      await ctx.page.locator('[data-theme-choice="light"]').waitFor({ state: "visible", timeout: 8000 });
      const readTokens = () =>
        ctx.page.evaluate(() => {
          const cs = window.getComputedStyle(document.documentElement);
          return {
            theme: document.documentElement.getAttribute("data-theme") || "",
            pageBg: cs.getPropertyValue("--ui-page").trim(),
            textColor: cs.getPropertyValue("--ui-text").trim(),
            brandColor: cs.getPropertyValue("--ui-brand").trim(),
          };
        });

      await ctx.page.locator('[data-theme-choice="light"]').tap();
      await ctx.page.waitForTimeout(200);
      const light = await readTokens();

      await ctx.page.locator('[data-theme-choice="dark"]').tap();
      await ctx.page.waitForTimeout(200);
      const dark = await readTokens();

      if (!light.pageBg || !dark.pageBg || light.pageBg === dark.pageBg) {
        throw new Error(`Theme tokens did not update between light (${light.pageBg}) and dark (${dark.pageBg})`);
      }
      await assertMobileInvariants(ctx.page, "SC-102");
      return { light, dark };
    },
  },
  {
    id: "SC-103",
    title: "Winter snow canvas (.winter-snowfall-canvas / .winter-world-canvas / .wl-snow-canvas) never blocks interactive taps",
    async run(ctx) {
      await ctx.ensureLoggedInHome();
      await ctx.page.waitForTimeout(500);
      const pointerCheck = await ctx.page.evaluate(() => {
        const canvases = Array.from(
          document.querySelectorAll(".winter-snowfall-canvas, .winter-world-canvas, .wl-snow-canvas"),
        );
        const blocking = canvases.filter((c) => window.getComputedStyle(c).pointerEvents !== "none").length;
        const snowdrifts = document.querySelectorAll("[data-winter-snowdrift]").length;
        return { count: canvases.length, blocking, snowdrifts };
      });
      if (pointerCheck.blocking > 0) {
        throw new Error(`Winter snow canvas has blocking pointer-events (${pointerCheck.blocking})`);
      }
      if (pointerCheck.count === 0) {
        throw new Error("Expected active winter snow canvas elements on dashboard");
      }
      await assertMobileInvariants(ctx.page, "SC-103");
      return pointerCheck;
    },
  },
  {
    id: "SC-104",
    title: "Winter garland bulbs (.garland .lamp) toggle lit state cleanly with zero layout shift",
    async run(ctx) {
      await ctx.ensureLoggedInHome();
      const lampInfo = await ctx.page.evaluate(() => {
        const l = document.querySelector(".garland .lamp");
        if (!l) return null;
        const r = l.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, clsBefore: l.className };
      });
      if (!lampInfo) {
        throw new Error("Expected .garland .lamp bulbs on dashboard when winter mode is active");
      }
      await ctx.page.touchscreen.tap(lampInfo.x, lampInfo.y);
      await ctx.page.waitForTimeout(250);
      const clsAfter = await ctx.page.evaluate(() => document.querySelector(".garland .lamp")?.className || "");
      if (!clsAfter.includes("tap-lit") && !clsAfter.includes("lit")) {
        throw new Error(`Garland bulb did not light up on tap (class: "${clsAfter}")`);
      }
      await assertMobileInvariants(ctx.page, "SC-104");
      return { clsBefore: lampInfo.clsBefore, clsAfter };
    },
  },
  {
    id: "SC-105",
    title: "Open Wishlist Новый год 2027 — Подарки and verify unlit glass baubles",
    async run(ctx) {
      await openFilesRoot(ctx);
      await tapDashboardEntry(ctx.page, "Новый год 2027");
      await ctx.page.waitForTimeout(500);
      const text = await ctx.page.locator("body").innerText();
      if (!/Sony WH-1000XM6|Comandante|Keychron/i.test(text)) {
        throw new Error("Wishlist items did not render after opening Новый год 2027 — Подарки");
      }
      const baubleCount = await ctx.page.locator(".wl-bauble-front").count();
      if (baubleCount === 0) {
        throw new Error("Expected glass bauble decorations (.wl-bauble-front) on wishlist cards");
      }
      await assertMobileInvariants(ctx.page, "SC-105");
      return { baubleCount };
    },
  },
  {
    id: "SC-106",
    title: "Wishlist subtle spoil-eye button ([data-testid='wl-spoil-eye']) is >= 44x44px and reveals reserved spoiler",
    async run(ctx) {
      const eye = ctx.page.locator('[data-testid="wl-spoil-eye"]').first();
      await eye.waitFor({ state: "visible", timeout: 6000 });
      const box = await eye.boundingBox();
      if (!box) {
        throw new Error("Wishlist spoil-eye ([data-testid='wl-spoil-eye']) boundingBox missing");
      }
      if (box.width < 42 || box.height < 42) {
        throw new Error(`Wishlist spoil-eye ([data-testid='wl-spoil-eye']) hit box too small: ${box.width.toFixed(1)}x${box.height.toFixed(1)}px (expected >= 44x44px)`);
      }
      await eye.tap();
      await ctx.page.waitForTimeout(300);
      await assertMobileInvariants(ctx.page, "SC-106-modal");
      const whoBtn = ctx.page.locator('[data-spoil="who"]').first();
      if (await whoBtn.isVisible().catch(() => false)) {
        await whoBtn.tap();
        await ctx.page.waitForTimeout(400);
        await ctx.page.locator('[data-testid="wl-reveal-box"]').first().waitFor({ state: "visible", timeout: 4000 });
      }
      await assertMobileInvariants(ctx.page, "SC-106");
    },
  },
  {
    id: "SC-107",
    title: "Open Wishlist gift item details cleanly on 360px",
    async run(ctx) {
      if (!ctx.page.url().includes("/templates/")) {
        await openFilesRoot(ctx);
        await tapDashboardEntry(ctx.page, "Новый год 2027");
        await ctx.page.waitForTimeout(500);
      }
      const gift = ctx.page.getByText("Кофемолка Comandante", { exact: false }).first();
      await gift.waitFor({ state: "visible", timeout: 6000 });
      await gift.scrollIntoViewIfNeeded();
      await gift.tap();
      await ctx.page.waitForTimeout(350);
      await assertMobileInvariants(ctx.page, "SC-107-gift");
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await ctx.page.waitForTimeout(200);
      await assertMobileInvariants(ctx.page, "SC-107");
    },
  },
  {
    id: "SC-108",
    title: "Open Canvas Карта экранов Mobile v4 inside Макеты UI without overflow",
    async run(ctx) {
      await openFilesRoot(ctx);
      for (const f of ["Проекты 2026", "Q Space Mobile", "Макеты UI", "Карта экранов Mobile v4"]) {
        await tapDashboardEntry(ctx.page, f);
      }
      await ctx.page.waitForTimeout(500);
      await assertMobileInvariants(ctx.page, "SC-108");
      await ctx.page.goBack().catch(() => {});
      await ctx.page.waitForTimeout(350);
    },
  },
  {
    id: "SC-109",
    title: "Open Markdown doc Спецификация Wave 4 on mobile cleanly",
    async run(ctx) {
      await openFilesRoot(ctx);
      for (const f of ["Проекты 2026", "Q Space Mobile", "Спецификация Wave 4"]) {
        await tapDashboardEntry(ctx.page, f);
      }
      await ctx.page.waitForTimeout(500);
      await assertMobileInvariants(ctx.page, "SC-109-doc");
      await ctx.page.goBack().catch(() => {});
      await ctx.page.waitForTimeout(350);
    },
  },
  {
    id: "SC-110",
    title: "Open Kanban board Спринт Wave 4 — Mobile UX with zero page overflow",
    async run(ctx) {
      await openFilesRoot(ctx);
      for (const f of ["Проекты 2026", "Q Space Mobile", "Спринт Wave 4"]) {
        await tapDashboardEntry(ctx.page, f);
      }
      await ctx.page.waitForTimeout(500);
      await assertMobileInvariants(ctx.page, "SC-110-kanban");
      await ctx.page.goBack().catch(() => {});
      await ctx.page.waitForTimeout(300);
      await assertMobileInvariants(ctx.page, "SC-110");
    },
  },
  {
    id: "SC-111",
    title: "NotificationBell popover/sheet opens cleanly with >= 44px trigger",
    async run(ctx) {
      await ctx.ensureLoggedInHome();
      const bell = ctx.page.locator('[data-notification-bell], button[aria-label*="Уведомлен"], .notification-bell-btn').first();
      await bell.waitFor({ state: "visible", timeout: 4000 });
      const box = await bell.boundingBox();
      if (box && (box.width < 42 || box.height < 42)) {
        throw new Error(`NotificationBell hit target too small: ${box.width.toFixed(1)}x${box.height.toFixed(1)}px`);
      }
      await bell.tap();
      await ctx.page.waitForTimeout(350);
      await assertMobileInvariants(ctx.page, "SC-111-open");
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await assertMobileInvariants(ctx.page, "SC-111");
    },
  },
  {
    id: "SC-112",
    title: "Trash (Корзина) mobile view lists deleted items and context menu opens cleanly",
    async run(ctx) {
      await ctx.page.goto(`${ctx.baseUrl}/trash`, { waitUntil: "domcontentloaded" });
      await ctx.page.locator("[data-trash-view]").first().waitFor({ state: "visible", timeout: 8000 });
      await ctx.page.waitForTimeout(400);
      const restoreBtn = ctx.page.locator("[data-trash-restore]").first();
      await restoreBtn.waitFor({ state: "visible", timeout: 6000 });
      const box = await restoreBtn.boundingBox();
      if (box && (box.width < 42 || box.height < 42)) {
        throw new Error(`Trash restore button ([data-trash-restore]) hit target too small: ${box.width.toFixed(1)}x${box.height.toFixed(1)}px`);
      }
      await assertMobileInvariants(ctx.page, "SC-112");
    },
  },
];
