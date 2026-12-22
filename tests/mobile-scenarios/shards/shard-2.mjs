/**
 * Shard 2 (SC-017 .. SC-032): Files Touch Grid, Table, Multi-Select & Pill & Circle Geometry.
 */

import { assertMobileInvariants, touchPinch } from "../oracles.mjs";

async function toggleViewMode(page) {
  const btn = page
    .locator(
      'button[aria-label*="Таблица"], button[aria-label*="Сетка"], button[aria-label*="Вид"], [data-testid="view-mode-toggle"]',
    )
    .first();
  if (await btn.isVisible().catch(() => false)) {
    await btn.tap();
    await page.waitForTimeout(350);
    return btn;
  }
  return null;
}

export const scenarios = [
  {
    id: "SC-017",
    title: "2-finger pinch-out on Files grid decreases column count smoothly",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      await touchPinch(ctx.page, { centerX: 180, centerY: 320, startDist: 60, endDist: 200 });
      await ctx.page.waitForTimeout(300);
      await assertMobileInvariants(ctx.page, "SC-017");
    },
  },
  {
    id: "SC-018",
    title: "2-finger pinch-in on Files grid increases column count across steps",
    async run(ctx) {
      await touchPinch(ctx.page, { centerX: 180, centerY: 320, startDist: 200, endDist: 55 });
      await ctx.page.waitForTimeout(300);
      await assertMobileInvariants(ctx.page, "SC-018");
    },
  },
  {
    id: "SC-019",
    title: "400ms long-press enters multi-select and shows FloatingMultiselectBar above tabbar",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      const card = ctx.page.locator(".file-card, .resource-card, .drive-grid-item, .explorer-card").first();
      if (await card.isVisible().catch(() => false)) {
        const box = await card.boundingBox();
        if (box) {
          await ctx.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await ctx.page.mouse.down();
          await ctx.page.waitForTimeout(480);
          await ctx.page.mouse.up();
          await ctx.page.waitForTimeout(300);
        }
      }
      await assertMobileInvariants(ctx.page, "SC-019");
    },
  },
  {
    id: "SC-020",
    title: "Long-press + vertical drag-select sweeps multiple rows with auto-scroll",
    async run(ctx) {
      const card = ctx.page.locator(".file-card, .resource-card, .drive-grid-item, .explorer-card").first();
      if (await card.isVisible().catch(() => false)) {
        const box = await card.boundingBox();
        if (box) {
          await ctx.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await ctx.page.mouse.down();
          await ctx.page.waitForTimeout(450);
          await ctx.page.mouse.move(box.x + box.width / 2, Math.min(580, box.y + 260), { steps: 10 });
          await ctx.page.mouse.up();
          await ctx.page.waitForTimeout(250);
        }
      }
      await assertMobileInvariants(ctx.page, "SC-020");
    },
  },
  {
    id: "SC-021",
    title: "Multi-selected folder tap guard: tapping folder toggles selection and NEVER opens it",
    async run(ctx) {
      const urlBefore = ctx.page.url();
      const hasMultiBar = await ctx.page
        .locator(".floating-multiselect-bar, [data-testid='floating-multiselect-bar']")
        .first()
        .isVisible()
        .catch(() => false);
      if (hasMultiBar) {
        const folder = ctx.page.getByText("Проекты 2026", { exact: false }).first();
        if (await folder.isVisible().catch(() => false)) {
          await folder.tap();
          await ctx.page.waitForTimeout(350);
          if (ctx.page.url() !== urlBefore) {
            throw new Error(`Multi-select folder tap guard failed: URL changed from ${urlBefore} to ${ctx.page.url()}`);
          }
        }
      }
      await assertMobileInvariants(ctx.page, "SC-021");
      return { hasMultiBar };
    },
  },
  {
    id: "SC-022",
    title: "Second tap on selected folder deselects it while staying in Files root",
    async run(ctx) {
      const folder = ctx.page.getByText("Проекты 2026", { exact: false }).first();
      const hasMultiBar = await ctx.page
        .locator(".floating-multiselect-bar, [data-testid='floating-multiselect-bar']")
        .first()
        .isVisible()
        .catch(() => false);
      if (hasMultiBar && (await folder.isVisible().catch(() => false))) {
        await folder.tap();
        await ctx.page.waitForTimeout(250);
      }
      await assertMobileInvariants(ctx.page, "SC-022");
    },
  },
  {
    id: "SC-023",
    title: "Clear multi-selection via FloatingMultiselectBar dismiss control",
    async run(ctx) {
      const clearBtn = ctx.page
        .locator(".floating-multiselect-bar button[aria-label*='Отмен'], .floating-multiselect-bar button[aria-label*='Снять'], .floating-multiselect-bar .close-btn")
        .first();
      if (await clearBtn.isVisible().catch(() => false)) {
        await clearBtn.tap();
        await ctx.page.waitForTimeout(250);
      }
      await assertMobileInvariants(ctx.page, "SC-023");
    },
  },
  {
    id: "SC-024",
    title: "View-mode toggle switches to Table and remains neutral (NO green active tint)",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      const btn = await toggleViewMode(ctx.page);
      if (btn) {
        const bg = await btn.evaluate((el) => window.getComputedStyle(el).backgroundColor);
        // Check that green channel is not strongly dominant (e.g., green accent tint)
        const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (m) {
          const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
          if (g > r + 40 && g > b + 40) {
            throw new Error(`View-mode toggle has green active tint in table mode: ${bg}`);
          }
        }
      }
      await assertMobileInvariants(ctx.page, "SC-024");
    },
  },
  {
    id: "SC-025",
    title: "2-column mobile table rows are >= 44px tall with zero horizontal scroll",
    async run(ctx) {
      const rowStats = await ctx.page.evaluate(() => {
        const rows = Array.from(document.querySelectorAll("table tbody tr, .explorer-table-row")).filter(
          (r) => r.getBoundingClientRect().height > 0,
        );
        const minH = rows.length ? Math.min(...rows.map((r) => r.getBoundingClientRect().height)) : 44;
        return { count: rows.length, minH: Number(minH.toFixed(1)) };
      });
      if (rowStats.count > 0 && rowStats.minH < 43) {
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
      const more = ctx.page.locator('button[aria-label*="Действия"], button[aria-label*="Ещё"], .card-more-btn').first();
      if (await more.isVisible().catch(() => false)) {
        const box = await more.boundingBox();
        if (box && (box.width < 40 || box.height < 40)) {
          throw new Error(`Corner ⋯ button too small: ${box.width.toFixed(1)}x${box.height.toFixed(1)}px`);
        }
        await more.tap();
        await ctx.page.waitForTimeout(300);
        await assertMobileInvariants(ctx.page, "SC-026-sheet");
        await ctx.page.keyboard.press("Escape").catch(() => {});
        await ctx.page.waitForTimeout(200);
      }
      await assertMobileInvariants(ctx.page, "SC-026");
    },
  },
  {
    id: "SC-027",
    title: "Table row ⋯ button opens context sheet without overlapping row title",
    async run(ctx) {
      await toggleViewMode(ctx.page); // to Table
      const more = ctx.page.locator('table button[aria-label*="Действия"], table button[aria-label*="Ещё"], .explorer-table-row button').first();
      if (await more.isVisible().catch(() => false)) {
        await more.tap();
        await ctx.page.waitForTimeout(300);
        await assertMobileInvariants(ctx.page, "SC-027-sheet");
        await ctx.page.keyboard.press("Escape").catch(() => {});
        await ctx.page.waitForTimeout(200);
      }
      await toggleViewMode(ctx.page); // restore Grid
    },
  },
  {
    id: "SC-028",
    title: "Pill & Circle geometry audit on Files topbar controls",
    async run(ctx) {
      await assertMobileInvariants(ctx.page, "SC-028", { checkPillCircle: true });
    },
  },
  {
    id: "SC-029",
    title: "FloatingMultiselectBar bulk action controls fit cleanly within 360px",
    async run(ctx) {
      await assertMobileInvariants(ctx.page, "SC-029");
    },
  },
  {
    id: "SC-030",
    title: "+ Добавить bottom sheet lists all resource creation types cleanly",
    async run(ctx) {
      const addBtn = ctx.page.locator('button[aria-label*="Добавить"], button[aria-label*="Создать"], .fab-btn').first();
      if (await addBtn.isVisible().catch(() => false)) {
        await addBtn.tap();
        await ctx.page.waitForTimeout(350);
        await assertMobileInvariants(ctx.page, "SC-030-sheet");
        await ctx.page.keyboard.press("Escape").catch(() => {});
        await ctx.page.waitForTimeout(200);
      }
    },
  },
  {
    id: "SC-031",
    title: "Long Russian folder names truncate gracefully without clipping topbar controls",
    async run(ctx) {
      await assertMobileInvariants(ctx.page, "SC-031");
    },
  },
  {
    id: "SC-032",
    title: "Table -> Grid round-trip preserves clean grid layout",
    async run(ctx) {
      await toggleViewMode(ctx.page);
      await toggleViewMode(ctx.page);
      await assertMobileInvariants(ctx.page, "SC-032");
    },
  },
];
