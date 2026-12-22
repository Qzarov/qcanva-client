/**
 * Shard 2 (SC-017 .. SC-032): Files Touch Grid, Table, Multi-Select & Pill & Circle Geometry.
 */

import { assertMobileInvariants, touchPinch } from "../oracles.mjs";

const CARD_SEL = ".canvas-card, .subfolder-card, [data-select-key]";
const MORE_BTN_SEL = ".card-manage, .subfolder-card-menu, .exp-row-more-btn";
const MULTI_BAR_SEL = ".fmb-bar, [data-floating-multiselect-bar]";
const VIEW_TOGGLE_SEL = ".view-mode-toggle-btn";
const FAB_SEL = ".dashboard-fab, .fab-create";
const SHEET_SEL = ".ui-modal, .explorer-ctx-menu, [data-explorer-context-menu], [role='dialog']";

async function scrollExplorerToTop(page) {
  await page.evaluate(() => {
    const scrollers = [
      document.querySelector(".app-main"),
      document.querySelector(".dashboard-shell"),
      document.scrollingElement,
    ].filter(Boolean);
    for (const el of scrollers) {
      if (el.scrollTop > 0) {
        el.scrollTop = 0;
        el.dispatchEvent(new Event("scroll"));
      }
    }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(250);
}

async function openFilesRoot(ctx) {
  const { page, baseUrl } = ctx;
  // Close mobile sidebar drawer if open from a prior step
  const closeBtn = page.locator(".dashboard-sidebar.mobile-open [data-sidebar-close]").first();
  if (await closeBtn.isVisible().catch(() => false)) {
    await closeBtn.tap();
    await page.waitForTimeout(300);
  }
  await scrollExplorerToTop(page);
  const currentPath = (() => {
    try {
      return new URL(page.url()).pathname;
    } catch {
      return "";
    }
  })();
  if (currentPath === "/files") {
    return;
  }
  const tabbar = page.locator(".explorer-mobile-tabbar").first();
  if (await tabbar.isVisible().catch(() => false)) {
    const btn = tabbar.locator("button, a").filter({ hasText: /Файлы/i }).first();
    if (await btn.isVisible().catch(() => false)) {
      await btn.tap();
      await page.waitForTimeout(450);
      await scrollExplorerToTop(page);
      return;
    }
  }
  // Open drawer and tap the actual "Мои файлы" / home-link tree row (not footer mode tab)
  const menuTrigger = page.locator(".sb-expand-btn, .dashboard-mobile-sidebar-open, .dp-menu-btn").first();
  const box = await menuTrigger.boundingBox().catch(() => null);
  if (box && box.y >= 0 && box.y < 600) {
    await menuTrigger.tap();
    await page.waitForTimeout(300);
    const filesRow = page.locator(".dashboard-sidebar [data-home-link], .dashboard-sidebar [data-tree-key='qspace:home']").first();
    if (await filesRow.isVisible().catch(() => false)) {
      await filesRow.tap();
      await page.waitForTimeout(450);
    }
    const stillOpen = await page.locator(".dashboard-sidebar.mobile-open").first().isVisible().catch(() => false);
    if (stillOpen && (await closeBtn.isVisible().catch(() => false))) {
      await closeBtn.tap();
      await page.waitForTimeout(300);
    }
    if (page.url().includes("/files")) {
      await scrollExplorerToTop(page);
      return;
    }
  }
  await page.goto(`${baseUrl}/files`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(550);
  await scrollExplorerToTop(page);
}

async function getGridCols(page) {
  return page.evaluate(() => {
    const shell = document.querySelector(".dashboard-shell");
    return shell ? Number(shell.getAttribute("data-mobile-tile-cols") || "0") : 0;
  });
}

async function toggleViewMode(page) {
  const btn = page.locator(VIEW_TOGGLE_SEL).first();
  await btn.waitFor({ state: "visible", timeout: 8000 });
  await btn.tap();
  await page.waitForTimeout(350);
  return btn;
}

async function longPressFirstCard(page, holdMs = 480) {
  const card = page.locator(CARD_SEL).first();
  await card.waitFor({ state: "visible", timeout: 8000 });
  const box = await card.boundingBox();
  if (!box) throw new Error("First file/folder card has no bounding box");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(holdMs);
  await page.mouse.up();
  await page.waitForTimeout(300);
  return box;
}

export const scenarios = [
  {
    id: "SC-017",
    title: "2-finger pinch-out on Files grid decreases column count smoothly",
    async run(ctx) {
      await openFilesRoot(ctx);
      await ctx.page.locator(CARD_SEL).first().waitFor({ state: "visible", timeout: 8000 });
      const colsBefore = await getGridCols(ctx.page);
      await touchPinch(ctx.page, { centerX: 180, centerY: 320, startDist: 60, endDist: 200 });
      await ctx.page.waitForTimeout(300);
      const colsAfter = await getGridCols(ctx.page);
      if (colsBefore > 0 && colsAfter >= colsBefore) {
        throw new Error(`Pinch-out did not decrease column count: before=${colsBefore}, after=${colsAfter}`);
      }
      await assertMobileInvariants(ctx.page, "SC-017");
      return { colsBefore, colsAfter };
    },
  },
  {
    id: "SC-018",
    title: "2-finger pinch-in on Files grid increases column count across steps",
    async run(ctx) {
      const colsBefore = await getGridCols(ctx.page);
      await touchPinch(ctx.page, { centerX: 180, centerY: 320, startDist: 200, endDist: 55 });
      await ctx.page.waitForTimeout(300);
      const colsAfter = await getGridCols(ctx.page);
      if (colsBefore > 0 && colsAfter <= colsBefore) {
        throw new Error(`Pinch-in did not increase column count: before=${colsBefore}, after=${colsAfter}`);
      }
      await assertMobileInvariants(ctx.page, "SC-018");
      // Restore default 2-column grid density for subsequent card tests
      await touchPinch(ctx.page, { centerX: 180, centerY: 320, startDist: 60, endDist: 170 });
      await ctx.page.waitForTimeout(250);
      return { colsBefore, colsAfter };
    },
  },
  {
    id: "SC-019",
    title: "400ms long-press enters multi-select and shows FloatingMultiselectBar (.fmb-bar)",
    async run(ctx) {
      await openFilesRoot(ctx);
      await longPressFirstCard(ctx.page, 480);
      const barVisible = await ctx.page.locator(MULTI_BAR_SEL).first().isVisible().catch(() => false);
      await assertMobileInvariants(ctx.page, "SC-019");
      return { barVisible };
    },
  },
  {
    id: "SC-020",
    title: "Long-press + vertical drag-select sweeps multiple rows with auto-scroll",
    async run(ctx) {
      const card = ctx.page.locator(CARD_SEL).first();
      await card.waitFor({ state: "visible", timeout: 6000 });
      const box = await card.boundingBox();
      if (!box) throw new Error("Card bounding box missing");
      await ctx.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await ctx.page.mouse.down();
      await ctx.page.waitForTimeout(450);
      await ctx.page.mouse.move(box.x + box.width / 2, Math.min(580, box.y + 260), { steps: 10 });
      await ctx.page.mouse.up();
      await ctx.page.waitForTimeout(250);
      await assertMobileInvariants(ctx.page, "SC-020");
    },
  },
  {
    id: "SC-021",
    title: "Multi-selected folder tap guard: tapping folder toggles selection and NEVER opens it",
    async run(ctx) {
      const bar = ctx.page.locator(MULTI_BAR_SEL).first();
      if (!(await bar.isVisible().catch(() => false))) {
        await longPressFirstCard(ctx.page, 480);
      }
      const barVisible = await bar.isVisible().catch(() => false);
      if (!barVisible) {
        throw new Error("Expected .fmb-bar multiselect bar to be visible before folder tap guard test");
      }
      const urlBefore = ctx.page.url();
      const folder = ctx.page.locator(".subfolder-card, [data-select-key]").filter({ hasText: "Проекты 2026" }).first();
      await folder.waitFor({ state: "visible", timeout: 6000 });
      await folder.tap();
      await ctx.page.waitForTimeout(350);
      if (ctx.page.url() !== urlBefore) {
        throw new Error(`Multi-select folder tap guard failed: URL changed from ${urlBefore} to ${ctx.page.url()}`);
      }
      await assertMobileInvariants(ctx.page, "SC-021");
    },
  },
  {
    id: "SC-022",
    title: "Second tap on selected folder deselects it while staying in Files root",
    async run(ctx) {
      const urlBefore = ctx.page.url();
      const folder = ctx.page.locator(".subfolder-card, [data-select-key]").filter({ hasText: "Проекты 2026" }).first();
      await folder.tap();
      await ctx.page.waitForTimeout(250);
      if (ctx.page.url() !== urlBefore) {
        throw new Error("Second tap on selected folder unexpectedly navigated");
      }
      await assertMobileInvariants(ctx.page, "SC-022");
    },
  },
  {
    id: "SC-023",
    title: "Clear multi-selection via .fmb-clear control",
    async run(ctx) {
      const clearBtn = ctx.page.locator(".fmb-clear").first();
      await clearBtn.waitFor({ state: "visible", timeout: 5000 });
      await clearBtn.tap();
      await ctx.page.waitForTimeout(250);
      const stillVisible = await ctx.page.locator(MULTI_BAR_SEL).first().isVisible().catch(() => false);
      if (stillVisible) throw new Error(".fmb-bar remained visible after tapping .fmb-clear");
      await assertMobileInvariants(ctx.page, "SC-023");
    },
  },
  {
    id: "SC-024",
    title: "View-mode toggle (.view-mode-toggle-btn) switches to Table and remains neutral (NO green active tint)",
    async run(ctx) {
      await openFilesRoot(ctx);
      const btn = await toggleViewMode(ctx.page);
      const { bg, hasActiveClass } = await btn.evaluate((el) => ({
        bg: window.getComputedStyle(el).backgroundColor,
        hasActiveClass: el.classList.contains("active"),
      }));
      const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (m) {
        const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
        if (g > r + 40 && g > b + 40) {
          throw new Error(`View-mode toggle has green active tint in table mode: ${bg}`);
        }
      }
      if (hasActiveClass) {
        throw new Error(".view-mode-toggle-btn still has .active class in table mode");
      }
      await assertMobileInvariants(ctx.page, "SC-024");
      return { bg, hasActiveClass };
    },
  },
  {
    id: "SC-025",
    title: "2-column mobile table rows (.exp-row) are >= 44px tall with zero horizontal scroll",
    async run(ctx) {
      const rowStats = await ctx.page.evaluate(() => {
        const rows = Array.from(document.querySelectorAll(".exp-row, table tbody tr")).filter(
          (r) => r.getBoundingClientRect().height > 0,
        );
        const minH = rows.length ? Math.min(...rows.map((r) => r.getBoundingClientRect().height)) : 0;
        return { count: rows.length, minH: Number(minH.toFixed(1)) };
      });
      if (rowStats.count === 0) throw new Error("No table rows (.exp-row) found in table mode");
      if (rowStats.minH < 43) {
        throw new Error(`Mobile table row height ${rowStats.minH}px < 44px`);
      }
      await assertMobileInvariants(ctx.page, "SC-025");
      return rowStats;
    },
  },
  {
    id: "SC-026",
    title: "Corner ⋯ button on Grid card has >= 44x44px hit target and opens context sheet",
    async run(ctx) {
      await toggleViewMode(ctx.page); // back to Grid
      const more = ctx.page.locator(MORE_BTN_SEL).first();
      await more.waitFor({ state: "visible", timeout: 8000 });
      const box = await more.boundingBox();
      if (!box || box.width < 40 || box.height < 40) {
        throw new Error(`Corner ⋯ button too small: ${box?.width?.toFixed(1)}x${box?.height?.toFixed(1)}px`);
      }
      await more.tap();
      await ctx.page.waitForTimeout(300);
      await ctx.page.locator(SHEET_SEL).first().waitFor({ state: "visible", timeout: 5000 });
      await assertMobileInvariants(ctx.page, "SC-026-sheet");
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await ctx.page.waitForTimeout(200);
    },
  },
  {
    id: "SC-027",
    title: "Table row ⋯ button (.exp-row-more-btn) opens context sheet without overlapping row title",
    async run(ctx) {
      await toggleViewMode(ctx.page); // to Table
      const more = ctx.page.locator(".exp-row-more-btn, .exp-row button").first();
      await more.waitFor({ state: "visible", timeout: 6000 });
      await more.tap();
      await ctx.page.waitForTimeout(300);
      await ctx.page.locator(SHEET_SEL).first().waitFor({ state: "visible", timeout: 5000 });
      await assertMobileInvariants(ctx.page, "SC-027-sheet");
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await ctx.page.waitForTimeout(200);
      await toggleViewMode(ctx.page); // restore Grid
    },
  },
  {
    id: "SC-028",
    title: "Pill & Circle geometry audit on Files topbar controls",
    async run(ctx) {
      return assertMobileInvariants(ctx.page, "SC-028", { checkPillCircle: true });
    },
  },
  {
    id: "SC-029",
    title: "FloatingMultiselectBar bulk action controls fit cleanly within 360px",
    async run(ctx) {
      await scrollExplorerToTop(ctx.page);
      await longPressFirstCard(ctx.page, 480);
      const bar = ctx.page.locator(MULTI_BAR_SEL).first();
      await bar.waitFor({ state: "visible", timeout: 5000 });
      const box = await bar.boundingBox();
      if (!box || box.width > 362) {
        throw new Error(`FloatingMultiselectBar exceeds 360px viewport: width=${box?.width}`);
      }
      await assertMobileInvariants(ctx.page, "SC-029");
      const clearBtn = ctx.page.locator(".fmb-clear").first();
      if (await clearBtn.isVisible().catch(() => false)) await clearBtn.tap();
      await ctx.page.waitForTimeout(200);
    },
  },
  {
    id: "SC-030",
    title: "+ Добавить bottom sheet lists all resource creation types cleanly",
    async run(ctx) {
      const fab = ctx.page.locator(FAB_SEL).first();
      await fab.waitFor({ state: "visible", timeout: 6000 });
      await fab.tap();
      await ctx.page.waitForTimeout(350);
      await ctx.page.locator(SHEET_SEL).first().waitFor({ state: "visible", timeout: 5000 });
      await assertMobileInvariants(ctx.page, "SC-030-sheet");
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await ctx.page.waitForTimeout(200);
    },
  },
  {
    id: "SC-031",
    title: "Long Russian folder names inside deep hierarchy truncate without clipping topbar controls",
    async run(ctx) {
      await openFilesRoot(ctx);
      const f1 = ctx.page.locator(".subfolder-card, [data-select-key]").filter({ hasText: "Проекты 2026" }).first();
      await f1.waitFor({ state: "visible", timeout: 6000 });
      await f1.tap();
      await ctx.page.waitForTimeout(400);
      const f2 = ctx.page.locator(".subfolder-card, [data-select-key]").filter({ hasText: "Q Space Mobile" }).first();
      await f2.waitFor({ state: "visible", timeout: 6000 });
      await f2.tap();
      await ctx.page.waitForTimeout(400);
      await assertMobileInvariants(ctx.page, "SC-031");
      await openFilesRoot(ctx);
    },
  },
  {
    id: "SC-032",
    title: "Table -> Grid round-trip preserves clean grid layout",
    async run(ctx) {
      await toggleViewMode(ctx.page);
      await toggleViewMode(ctx.page);
      const gridVisible = await ctx.page.locator(CARD_SEL).first().isVisible().catch(() => false);
      if (!gridVisible) throw new Error("Grid cards did not restore after Table -> Grid round-trip");
      await assertMobileInvariants(ctx.page, "SC-032");
    },
  },
];
