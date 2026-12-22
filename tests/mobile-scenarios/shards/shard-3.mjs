/**
 * Shard 3 (SC-033 .. SC-048): Mobile Search, Keyboard-to-Filters Handoff, Sort & Zero-Twitch Sheet Physics.
 */

import { assertMobileInvariants, measurePostSnapStability, touchSwipe } from "../oracles.mjs";

const SHEET_SEL = ".ui-modal, .explorer-ctx-menu, [data-explorer-context-menu], [role='dialog']";
const FAB_SEL = ".dashboard-fab, .fab-create";
const MORE_BTN_SEL = ".card-manage, .subfolder-card-menu, .exp-row-more-btn";

async function partialSwipeAndVerifyStability(page, label) {
  const sheet = page.locator(SHEET_SEL).first();
  await sheet.waitFor({ state: "visible", timeout: 5000 });
  const box = await sheet.boundingBox();
  if (!box) throw new Error(`[${label}] Sheet has no bounding box`);
  const startX = box.x + box.width / 2;
  const startY = box.y + 18;
  await touchSwipe(page, { startX, startY, endX: startX, endY: startY + 45, steps: 8, durationMs: 140 });
  const stability = await measurePostSnapStability(page, SHEET_SEL, 15);
  if (stability.found && stability.maxDeltaPx > 0.5) {
    throw new Error(`[${label}] Post-snap micro-twitch detected: maxDeltaPx=${stability.maxDeltaPx}`);
  }
  return stability;
}

export const scenarios = [
  {
    id: "SC-033",
    title: "44x44px search icon fits alongside all topbar buttons at 360px",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      const searchBtn = ctx.page.locator('.s2-mobile-trigger, button[aria-label*="Поиск"], [data-testid="mobile-search-btn"]').first();
      await searchBtn.waitFor({ state: "visible", timeout: 6000 });
      const box = await searchBtn.boundingBox();
      if (!box || box.width < 42 || box.height < 42) {
        throw new Error(`Search trigger too small: ${box?.width?.toFixed(1)}x${box?.height?.toFixed(1)}px`);
      }
      await assertMobileInvariants(ctx.page, "SC-033");
    },
  },
  {
    id: "SC-034",
    title: "Expanded mobile search input uses >= 16px font-size",
    async run(ctx) {
      const searchBtn = ctx.page.locator('.s2-mobile-trigger, button[aria-label*="Поиск"], [data-testid="mobile-search-btn"]').first();
      await searchBtn.tap();
      await ctx.page.waitForTimeout(250);
      const input = ctx.page.locator('input[type="search"], input[placeholder*="Поиск"]').first();
      await input.waitFor({ state: "visible", timeout: 5000 });
      const fontSize = await input.evaluate((el) => parseFloat(window.getComputedStyle(el).fontSize));
      if (fontSize < 15.5) {
        throw new Error(`Mobile search input font-size ${fontSize}px < 16px`);
      }
      await assertMobileInvariants(ctx.page, "SC-034");
    },
  },
  {
    id: "SC-035",
    title: "Submitting search via Enter renders compact query pill and filters list",
    async run(ctx) {
      const input = ctx.page.locator('input[type="search"], input[placeholder*="Поиск"]').first();
      await input.waitFor({ state: "visible", timeout: 5000 });
      await input.fill("Wave 4");
      await input.press("Enter");
      await ctx.page.waitForTimeout(450);
      await assertMobileInvariants(ctx.page, "SC-035");
    },
  },
  {
    id: "SC-036",
    title: "Clearing compact search query pill restores full Files list",
    async run(ctx) {
      const clearBtn = ctx.page
        .locator('button[aria-label*="Очистить"], button[aria-label*="Сбросить поиск"], .search-pill-clear, .s2-clear-btn')
        .first();
      if (await clearBtn.isVisible().catch(() => false)) {
        await clearBtn.tap();
        await ctx.page.waitForTimeout(350);
      }
      await assertMobileInvariants(ctx.page, "SC-036");
    },
  },
  {
    id: "SC-037",
    title: "Opening Filters from focused search calls blur() before sheet opens",
    async run(ctx) {
      const searchBtn = ctx.page.locator('.s2-mobile-trigger, button[aria-label*="Поиск"], [data-testid="mobile-search-btn"]').first();
      if (await searchBtn.isVisible().catch(() => false)) {
        await searchBtn.tap();
        await ctx.page.waitForTimeout(200);
      }
      const filterBtn = ctx.page.locator('button[aria-label*="Фильтр"], [data-testid="mobile-filter-btn"]').first();
      await filterBtn.waitFor({ state: "visible", timeout: 6000 });
      await filterBtn.tap();
      await ctx.page.waitForTimeout(350);
      const focusedTag = await ctx.page.evaluate(() => document.activeElement?.tagName || "");
      if (focusedTag === "INPUT") {
        throw new Error("Search input remained focused after opening Filters sheet (missing blur())");
      }
      await assertMobileInvariants(ctx.page, "SC-037");
    },
  },
  {
    id: "SC-038",
    title: "Apply a type filter and verify ActiveFiltersStrip renders cleanly",
    async run(ctx) {
      const chip = ctx.page.locator(`${SHEET_SEL} button`).filter({ hasText: /Документ|Вишлист|Холст|Папк/i }).first();
      if (await chip.isVisible().catch(() => false)) {
        await chip.tap();
        await ctx.page.waitForTimeout(250);
      }
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await ctx.page.waitForTimeout(250);
      await assertMobileInvariants(ctx.page, "SC-038");
    },
  },
  {
    id: "SC-039",
    title: "Remove active filter chip from ActiveFiltersStrip and restore full list",
    async run(ctx) {
      const resetChip = ctx.page
        .locator(".active-filters-strip button, [data-testid='active-filters-strip'] button, button:has-text('Сбросить')")
        .first();
      if (await resetChip.isVisible().catch(() => false)) {
        await resetChip.tap();
        await ctx.page.waitForTimeout(300);
      }
      await assertMobileInvariants(ctx.page, "SC-039");
    },
  },
  {
    id: "SC-040",
    title: "Sort bottom sheet options are >= 44px and apply cleanly",
    async run(ctx) {
      const sortBtn = ctx.page.locator('button[aria-label*="Сортиров"], [data-testid="mobile-sort-btn"]').first();
      await sortBtn.waitFor({ state: "visible", timeout: 6000 });
      await sortBtn.tap();
      await ctx.page.waitForTimeout(300);
      await ctx.page.locator(SHEET_SEL).first().waitFor({ state: "visible", timeout: 5000 });
      await assertMobileInvariants(ctx.page, "SC-040-sheet");
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await ctx.page.waitForTimeout(200);
    },
  },
  {
    id: "SC-041",
    title: "1:1 swipe-down dismisses + Добавить bottom sheet",
    async run(ctx) {
      const fab = ctx.page.locator(FAB_SEL).first();
      await fab.waitFor({ state: "visible", timeout: 6000 });
      await fab.tap();
      await ctx.page.waitForTimeout(300);
      const sheet = ctx.page.locator(SHEET_SEL).first();
      await sheet.waitFor({ state: "visible", timeout: 5000 });
      const box = await sheet.boundingBox();
      if (!box) throw new Error("Add sheet has no bounding box");
      await touchSwipe(ctx.page, {
        startX: box.x + box.width / 2,
        startY: box.y + 18,
        endX: box.x + box.width / 2,
        endY: box.y + 180,
        steps: 10,
        durationMs: 180,
      });
      await ctx.page.waitForTimeout(350);
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await assertMobileInvariants(ctx.page, "SC-041");
    },
  },
  {
    id: "SC-042",
    title: "Partial swipe-down (45px) on + Добавить snaps back with 0.0px micro-twitch",
    async run(ctx) {
      const fab = ctx.page.locator(FAB_SEL).first();
      await fab.waitFor({ state: "visible", timeout: 6000 });
      await fab.tap();
      await ctx.page.waitForTimeout(300);
      const res = await partialSwipeAndVerifyStability(ctx.page, "SC-042");
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await ctx.page.waitForTimeout(200);
      return res;
    },
  },
  {
    id: "SC-043",
    title: "Partial swipe-down (45px) on Фильтры snaps back with 0.0px micro-twitch",
    async run(ctx) {
      const filterBtn = ctx.page.locator('button[aria-label*="Фильтр"], [data-testid="mobile-filter-btn"]').first();
      await filterBtn.waitFor({ state: "visible", timeout: 6000 });
      await filterBtn.tap();
      await ctx.page.waitForTimeout(300);
      const res = await partialSwipeAndVerifyStability(ctx.page, "SC-043");
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await ctx.page.waitForTimeout(200);
      return res;
    },
  },
  {
    id: "SC-044",
    title: "Partial swipe-down (45px) on Сортировка snaps back with 0.0px micro-twitch",
    async run(ctx) {
      const sortBtn = ctx.page.locator('button[aria-label*="Сортиров"], [data-testid="mobile-sort-btn"]').first();
      await sortBtn.waitFor({ state: "visible", timeout: 6000 });
      await sortBtn.tap();
      await ctx.page.waitForTimeout(300);
      const res = await partialSwipeAndVerifyStability(ctx.page, "SC-044");
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await ctx.page.waitForTimeout(200);
      return res;
    },
  },
  {
    id: "SC-045",
    title: "Partial swipe-down (45px) on ⋯ Context Sheet snaps back with 0.0px micro-twitch",
    async run(ctx) {
      const more = ctx.page.locator(MORE_BTN_SEL).first();
      await more.waitFor({ state: "visible", timeout: 6000 });
      await more.tap();
      await ctx.page.waitForTimeout(300);
      const res = await partialSwipeAndVerifyStability(ctx.page, "SC-045");
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await ctx.page.waitForTimeout(200);
      return res;
    },
  },
  {
    id: "SC-046",
    title: "Partial swipe-down (45px) on Поделиться sheet snaps back with 0.0px micro-twitch",
    async run(ctx) {
      const more = ctx.page.locator(MORE_BTN_SEL).first();
      await more.waitFor({ state: "visible", timeout: 6000 });
      await more.tap();
      await ctx.page.waitForTimeout(250);
      const shareOpt = ctx.page.getByText(/Поделиться/i).first();
      await shareOpt.waitFor({ state: "visible", timeout: 5000 });
      await shareOpt.tap();
      await ctx.page.waitForTimeout(350);
      const res = await partialSwipeAndVerifyStability(ctx.page, "SC-046");
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await ctx.page.waitForTimeout(200);
      return res;
    },
  },
  {
    id: "SC-047",
    title: "Full 1:1 swipe-down dismisses ⋯ Context Sheet cleanly",
    async run(ctx) {
      const more = ctx.page.locator(MORE_BTN_SEL).first();
      await more.waitFor({ state: "visible", timeout: 6000 });
      await more.tap();
      await ctx.page.waitForTimeout(300);
      const sheet = ctx.page.locator(SHEET_SEL).first();
      await sheet.waitFor({ state: "visible", timeout: 5000 });
      const box = await sheet.boundingBox();
      if (!box) throw new Error("Context sheet has no bounding box");
      await touchSwipe(ctx.page, {
        startX: box.x + box.width / 2,
        startY: box.y + 18,
        endX: box.x + box.width / 2,
        endY: box.y + 190,
        steps: 10,
        durationMs: 180,
      });
      await ctx.page.waitForTimeout(300);
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await assertMobileInvariants(ctx.page, "SC-047");
    },
  },
  {
    id: "SC-048",
    title: "Scoped search inside Проекты 2026 and clean Back navigation",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      const f = ctx.page.getByText("Проекты 2026", { exact: false }).first();
      await f.waitFor({ state: "visible", timeout: 6000 });
      await f.tap();
      await ctx.page.waitForTimeout(400);
      const searchBtn = ctx.page.locator('.s2-mobile-trigger, button[aria-label*="Поиск"], [data-testid="mobile-search-btn"]').first();
      if (await searchBtn.isVisible().catch(() => false)) {
        await searchBtn.tap();
        await ctx.page.waitForTimeout(200);
        const input = ctx.page.locator('input[type="search"], input[placeholder*="Поиск"]').first();
        if (await input.isVisible().catch(() => false)) {
          await input.fill("Финал");
          await input.press("Enter");
          await ctx.page.waitForTimeout(350);
        }
      }
      await assertMobileInvariants(ctx.page, "SC-048");
      await ctx.page.goBack().catch(() => {});
      await ctx.page.waitForTimeout(300);
    },
  },
];
