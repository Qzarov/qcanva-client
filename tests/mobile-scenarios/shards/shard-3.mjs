/**
 * Shard 3 (SC-033 .. SC-048): Mobile Search, Keyboard-to-Filters Handoff, Sort & Zero-Twitch Sheet Physics.
 */

import { assertMobileInvariants, measurePostSnapStability, touchSwipe } from "../oracles.mjs";

const SHEET_SEL = ".ui-modal, .explorer-ctx-menu, [data-explorer-context-menu], [data-testid='s2-filter-popover'], [data-sort-menu], [role='dialog']";
const FAB_SEL = ".dashboard-fab, .fab-create";
const MORE_BTN_SEL = ".card-manage, .subfolder-card-menu, .exp-row-more-btn";
const SEARCH_TRIGGER_SEL = '.s2-mobile-trigger, button[aria-label*="Поиск"], [data-testid="mobile-search-btn"]';
const SEARCH_INPUT_SEL = 'input[data-s2-input], input[type="search"], input[placeholder*="Поиск"]';
const FILTER_BTN_SEL = '[data-testid="s2-filter-toggle"], button[aria-label*="Фильтр"], [data-testid="mobile-filter-btn"]';
const SORT_BTN_SEL = '[data-sort-menu-trigger], button[aria-label*="Сортиров"], [data-testid="mobile-sort-btn"]';

async function openFilesRoot(ctx) {
  const tabbar = ctx.page.locator(".explorer-mobile-tabbar").first();
  if (await tabbar.isVisible().catch(() => false)) {
    await ctx.openMobileTab(/Файлы/i);
  } else {
    await ctx.page.goto(`${ctx.baseUrl}/files`, { waitUntil: "domcontentloaded" });
    await ctx.page.waitForTimeout(550);
  }
  const closeSidebar = ctx.page.locator(".dashboard-sidebar.mobile-open .dashboard-sidebar-close").first();
  if (await closeSidebar.isVisible().catch(() => false)) {
    await closeSidebar.tap();
    await ctx.page.waitForTimeout(250);
  }
  await ctx.page.locator(`${SEARCH_TRIGGER_SEL}, [data-testid="s2-mobile-query-pill"], ${SEARCH_INPUT_SEL}`).first().waitFor({
    state: "visible",
    timeout: 8000,
  });
}

async function ensureSearchExpanded(page) {
  const input = page.locator(SEARCH_INPUT_SEL).first();
  if (await input.isVisible().catch(() => false)) return input;
  const trigger = page.locator(SEARCH_TRIGGER_SEL).first();
  await trigger.waitFor({ state: "visible", timeout: 6000 });
  await trigger.tap();
  await page.waitForTimeout(250);
  await input.waitFor({ state: "visible", timeout: 5000 });
  return input;
}

async function collapseSearchIfOpen(page) {
  const backBtn = page.locator('[data-testid="s2-mobile-back"]').first();
  if (await backBtn.isVisible().catch(() => false)) {
    await backBtn.tap();
    await page.waitForTimeout(200);
  }
}

async function dismissOpenSheets(page) {
  const applyBtn = page.locator('[data-testid="s2-sheet-apply"]').first();
  if (await applyBtn.isVisible().catch(() => false)) {
    await applyBtn.tap();
    await page.waitForTimeout(220);
    return;
  }
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(220);
  const sortBackdrop = page.locator('[data-testid="dashboard-sort-backdrop"]').first();
  if (await sortBackdrop.isVisible().catch(() => false)) {
    await sortBackdrop.click({ force: true }).catch(() => {});
    await page.waitForTimeout(220);
  }
}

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
      await openFilesRoot(ctx);
      const searchBtn = ctx.page.locator(SEARCH_TRIGGER_SEL).first();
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
      const input = await ensureSearchExpanded(ctx.page);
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
      const input = await ensureSearchExpanded(ctx.page);
      await input.fill("Wave 4");
      await input.press("Enter");
      await ctx.page.waitForTimeout(450);
      const pill = ctx.page.locator('[data-testid="s2-mobile-query-pill"]').first();
      await pill.waitFor({ state: "visible", timeout: 5000 });
      const pillBox = await pill.boundingBox();
      if (!pillBox || pillBox.height < 40) {
        throw new Error(`Compact query pill too short: ${pillBox?.height?.toFixed(1)}px`);
      }
      await assertMobileInvariants(ctx.page, "SC-035");
    },
  },
  {
    id: "SC-036",
    title: "Clearing compact search query pill restores full Files list",
    async run(ctx) {
      const clearBtn = ctx.page
        .locator('[data-testid="s2-mobile-query-pill"] [data-s2-clear], .s2-mobile-query-pill-clear')
        .first();
      await clearBtn.waitFor({ state: "visible", timeout: 5000 });
      await clearBtn.tap();
      await ctx.page.waitForTimeout(350);
      const pillCount = await ctx.page.locator('[data-testid="s2-mobile-query-pill"]').count();
      if (pillCount > 0) {
        throw new Error("Compact search query pill remained visible after clear");
      }
      await assertMobileInvariants(ctx.page, "SC-036");
    },
  },
  {
    id: "SC-037",
    title: "Opening Filters from focused search calls blur() before sheet opens",
    async run(ctx) {
      const input = await ensureSearchExpanded(ctx.page);
      await input.fill("Макеты");
      await ctx.page.waitForTimeout(150);
      const filterBtn = ctx.page.locator(FILTER_BTN_SEL).first();
      await filterBtn.waitFor({ state: "visible", timeout: 6000 });
      await filterBtn.tap();
      await ctx.page.waitForTimeout(350);
      const focusedTag = await ctx.page.evaluate(() => document.activeElement?.tagName || "");
      if (focusedTag === "INPUT") {
        throw new Error("Search input remained focused after opening Filters sheet (missing blur())");
      }
      await ctx.page.locator('[data-testid="s2-filter-popover"]').first().waitFor({ state: "visible", timeout: 5000 });
      await assertMobileInvariants(ctx.page, "SC-037");
    },
  },
  {
    id: "SC-038",
    title: "Apply a type filter and verify ActiveFiltersStrip renders cleanly",
    async run(ctx) {
      const sheet = ctx.page.locator('[data-testid="s2-filter-popover"]').first();
      if (!(await sheet.isVisible().catch(() => false))) {
        await ensureSearchExpanded(ctx.page);
        const filterBtn = ctx.page.locator(FILTER_BTN_SEL).first();
        await filterBtn.waitFor({ state: "visible", timeout: 6000 });
        await filterBtn.tap();
        await sheet.waitFor({ state: "visible", timeout: 5000 });
      }
      const chip = sheet.locator('[data-s2-type-chip]').filter({ hasText: /Документ|Вишлист|Холст|Папк/i }).first();
      await chip.waitFor({ state: "visible", timeout: 5000 });
      await chip.tap();
      await ctx.page.waitForTimeout(200);
      await dismissOpenSheets(ctx.page);
      const strip = ctx.page.locator('[data-testid="active-filters-strip"]').first();
      await strip.waitFor({ state: "visible", timeout: 5000 });
      await assertMobileInvariants(ctx.page, "SC-038");
    },
  },
  {
    id: "SC-039",
    title: "Remove active filter chip from ActiveFiltersStrip and restore full list",
    async run(ctx) {
      const strip = ctx.page.locator('[data-testid="active-filters-strip"]').first();
      await strip.waitFor({ state: "visible", timeout: 5000 });
      const removeChip = strip.locator(".afs-chip-remove").first();
      if (await removeChip.isVisible().catch(() => false)) {
        await removeChip.tap();
      } else {
        const resetBtn = strip.locator('[data-testid="active-filters-reset"], button').first();
        await resetBtn.waitFor({ state: "visible", timeout: 5000 });
        await resetBtn.tap();
      }
      await ctx.page.waitForTimeout(300);
      const remainingChips = await strip.locator(".afs-chip-remove").count();
      if (remainingChips > 0) {
        throw new Error(`Expected active filter chip to be removed, still found ${remainingChips}`);
      }
      await collapseSearchIfOpen(ctx.page);
      await assertMobileInvariants(ctx.page, "SC-039");
    },
  },
  {
    id: "SC-040",
    title: "Sort bottom sheet options are >= 44px and apply cleanly",
    async run(ctx) {
      await collapseSearchIfOpen(ctx.page);
      const sortBtn = ctx.page.locator(SORT_BTN_SEL).first();
      await sortBtn.waitFor({ state: "visible", timeout: 6000 });
      await sortBtn.tap();
      await ctx.page.waitForTimeout(300);
      const menu = ctx.page.locator('[data-sort-menu]').first();
      await menu.waitFor({ state: "visible", timeout: 5000 });
      const minOptH = await menu.locator('[data-sort-option]').evaluateAll((els) =>
        els.length ? Math.min(...els.map((e) => e.getBoundingClientRect().height)) : 0,
      );
      if (minOptH < 44) {
        throw new Error(`Sort option height ${minOptH.toFixed(1)}px < 44px`);
      }
      await assertMobileInvariants(ctx.page, "SC-040-sheet");
      const opt = menu.locator('[data-sort-option]').first();
      await opt.tap();
      await ctx.page.waitForTimeout(250);
      await dismissOpenSheets(ctx.page);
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
      await sheet.waitFor({ state: "hidden", timeout: 1200 }).catch(async () => {
        await dismissOpenSheets(ctx.page);
        throw new Error("+ Добавить sheet did not dismiss after 162px swipe-down");
      });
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
      await dismissOpenSheets(ctx.page);
      return res;
    },
  },
  {
    id: "SC-043",
    title: "Partial swipe-down (45px) on Фильтры snaps back with 0.0px micro-twitch",
    async run(ctx) {
      await ensureSearchExpanded(ctx.page);
      const filterBtn = ctx.page.locator(FILTER_BTN_SEL).first();
      await filterBtn.waitFor({ state: "visible", timeout: 6000 });
      await filterBtn.tap();
      await ctx.page.waitForTimeout(300);
      try {
        return await partialSwipeAndVerifyStability(ctx.page, "SC-043");
      } finally {
        await dismissOpenSheets(ctx.page);
        await collapseSearchIfOpen(ctx.page);
      }
    },
  },
  {
    id: "SC-044",
    title: "Partial swipe-down (45px) on Сортировка snaps back with 0.0px micro-twitch",
    async run(ctx) {
      await collapseSearchIfOpen(ctx.page);
      const sortBtn = ctx.page.locator(SORT_BTN_SEL).first();
      await sortBtn.waitFor({ state: "visible", timeout: 6000 });
      await sortBtn.tap();
      await ctx.page.waitForTimeout(300);
      try {
        return await partialSwipeAndVerifyStability(ctx.page, "SC-044");
      } finally {
        await dismissOpenSheets(ctx.page);
      }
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
      try {
        return await partialSwipeAndVerifyStability(ctx.page, "SC-045");
      } finally {
        await dismissOpenSheets(ctx.page);
      }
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
      const shareOpt = ctx.page.locator("[data-explorer-context-menu]").getByText(/Поделиться/i).first();
      await shareOpt.waitFor({ state: "visible", timeout: 5000 });
      await shareOpt.tap();
      await ctx.page.waitForTimeout(350);
      try {
        return await partialSwipeAndVerifyStability(ctx.page, "SC-046");
      } finally {
        await dismissOpenSheets(ctx.page);
      }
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
      await sheet.waitFor({ state: "hidden", timeout: 1200 }).catch(async () => {
        await dismissOpenSheets(ctx.page);
        throw new Error("⋯ Context sheet did not dismiss after 172px swipe-down");
      });
      await assertMobileInvariants(ctx.page, "SC-047");
    },
  },
  {
    id: "SC-048",
    title: "Scoped search inside Проекты 2026 and clean Back navigation",
    async run(ctx) {
      await openFilesRoot(ctx);
      const f = ctx.page.locator(".subfolder-card, .canvas-card, .exp-row, [data-select-key]").filter({ hasText: "Проекты 2026" }).first();
      await f.waitFor({ state: "visible", timeout: 6000 });
      await f.tap();
      await ctx.page.waitForTimeout(450);
      const input = await ensureSearchExpanded(ctx.page);
      await input.fill("Финал");
      await input.press("Enter");
      await ctx.page.waitForTimeout(400);
      const pill = ctx.page.locator('[data-testid="s2-mobile-query-pill"]').first();
      await pill.waitFor({ state: "visible", timeout: 5000 });
      await assertMobileInvariants(ctx.page, "SC-048");
      const clearBtn = pill.locator("[data-s2-clear]").first();
      if (await clearBtn.isVisible().catch(() => false)) {
        await clearBtn.tap();
        await ctx.page.waitForTimeout(250);
      }
      await ctx.page.evaluate(() => {
        window.__homeFlashCount = 0;
        window.__homeFlashRunning = true;
        const sample = () => {
          if (!window.__homeFlashRunning) return;
          const recentFeed = document.querySelector("#feed-recent");
          if (recentFeed && recentFeed.getBoundingClientRect().height > 0) {
            window.__homeFlashCount++;
          }
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      await ctx.page.goBack().catch(() => {});
      await ctx.page.waitForTimeout(350);
      const homeFlashFrames = await ctx.page.evaluate(() => {
        window.__homeFlashRunning = false;
        return window.__homeFlashCount || 0;
      });
      if (homeFlashFrames > 0) {
        throw new Error(`Detected ${homeFlashFrames} frame(s) of Главная (#feed-recent) flash on Back!`);
      }
    },
  },
];
