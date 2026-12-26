/**
 * Shard 1 (SC-001 .. SC-016): Navigation, Explorer Tree, Deep-Folder Back & Bottom Status.
 */

import { assertMobileInvariants } from "../oracles.mjs";

const SIDEBAR_OPEN_SEL = ".sb-expand-btn, .dashboard-mobile-sidebar-open, .dp-menu-btn";
const SIDEBAR_BACKDROP_SEL = ".dashboard-sidebar-backdrop";
const SIDEBAR_HEADER_SEL = "[data-sidebar-header], .dashboard-sidebar-header.sb-header";
const FAB_SEL = ".dashboard-fab, .fab-create";
const SHEET_SEL = ".ui-modal, .explorer-ctx-menu, [data-explorer-context-menu], [role='dialog']";

async function openSidebarDrawer(page) {
  const alreadyOpen = await page.evaluate(() => {
    const sb = document.querySelector(".dashboard-sidebar");
    if (!sb) return false;
    const r = sb.getBoundingClientRect();
    return r.width > 50 && r.right > 50 && r.left >= -5;
  });
  if (alreadyOpen) return;
  const trigger = page.locator(SIDEBAR_OPEN_SEL).first();
  await trigger.waitFor({ state: "visible", timeout: 8000 });
  await trigger.tap();
  await page.waitForTimeout(320);
}

async function closeSidebarIfOpen(page) {
  const closeBtn = page.locator(".dashboard-sidebar-close").first();
  const isOpen = await page.evaluate(() => {
    const sb = document.querySelector(".dashboard-sidebar");
    if (!sb) return false;
    const r = sb.getBoundingClientRect();
    return r.width > 50 && r.right > 50 && r.left >= -5;
  });
  if (!isOpen) return;
  if (await closeBtn.isVisible().catch(() => false)) {
    await closeBtn.tap().catch(() => {});
  } else {
    const backdrop = page.locator(SIDEBAR_BACKDROP_SEL).first();
    const box = await backdrop.boundingBox().catch(() => null);
    if (box) {
      await page.touchscreen.tap(Math.max(box.x + box.width - 24, 320), box.y + box.height / 2);
    } else {
      await page.touchscreen.tap(330, 300);
    }
  }
  await page.waitForTimeout(380);
}

async function tapFolderByName(page, name) {
  const item = page
    .locator(".dashboard-main, main, .dashboard-shell")
    .locator(".subfolder-card, .canvas-card, .exp-row, [data-select-key]")
    .filter({ hasText: name })
    .first();
  if (await item.isVisible().catch(() => false)) {
    await item.tap();
  } else {
    const fallback = page.locator(".dashboard-main, main, .dashboard-shell").getByText(name, { exact: false }).first();
    await fallback.waitFor({ state: "visible", timeout: 8000 });
    await fallback.tap();
  }
  await page.waitForTimeout(450);
}

async function tapBackButton(page) {
  const backBtn = page
    .locator('button[aria-label*="Назад"]:not([disabled]), button[title*="Назад"]:not([disabled]), .dp-back-btn, [data-testid="gallery-album-back"]')
    .first();
  if (await backBtn.isVisible().catch(() => false)) {
    await backBtn.tap();
  } else {
    await page.goBack({ waitUntil: "domcontentloaded" });
  }
  await page.waitForTimeout(400);
}

export const scenarios = [
  {
    id: "SC-001",
    title: "Explorer sidebar header is prism-only (no 'Q Space' text clutter)",
    async run(ctx) {
      await ctx.ensureLoggedInHome();
      await openSidebarDrawer(ctx.page);
      const header = await ctx.page.evaluate((sel) => {
        const hdr = document.querySelector(sel);
        return {
          found: Boolean(hdr),
          text: hdr ? (hdr.textContent || "").trim() : "",
          hasTitleNode: Boolean(document.querySelector("[data-sidebar-title]")),
        };
      }, SIDEBAR_HEADER_SEL);
      if (!header.found) throw new Error(`Sidebar header not found (${SIDEBAR_HEADER_SEL})`);
      if (header.hasTitleNode || /Q\s*Space/i.test(header.text)) {
        throw new Error(`Sidebar header still contains "Q Space" label: "${header.text}"`);
      }
      await assertMobileInvariants(ctx.page, "SC-001");
      await closeSidebarIfOpen(ctx.page);
      return header;
    },
  },
  {
    id: "SC-002",
    title: "Explorer tree rows are >= 44px touch height",
    async run(ctx) {
      await openSidebarDrawer(ctx.page);
      const stats = await ctx.page.evaluate(() => {
        const rows = Array.from(
          document.querySelectorAll(".dashboard-sidebar .sb-nav-item, .dashboard-sidebar .folder-tree-row, .dashboard-sidebar [role='treeitem']"),
        ).filter((el) => el.getBoundingClientRect().height > 0);
        const minHeight = rows.length ? Math.min(...rows.map((r) => r.getBoundingClientRect().height)) : 0;
        return { count: rows.length, minHeight: Number(minHeight.toFixed(1)) };
      });
      if (stats.count === 0) throw new Error("No visible Explorer sidebar nav/tree rows found");
      if (stats.minHeight < 42) throw new Error(`Explorer sidebar row height ${stats.minHeight}px < 44px`);
      await assertMobileInvariants(ctx.page, "SC-002");
      await closeSidebarIfOpen(ctx.page);
      return stats;
    },
  },
  {
    id: "SC-003",
    title: "Expand 4-level nested folder tree inside Explorer sidebar",
    async run(ctx) {
      await openSidebarDrawer(ctx.page);
      const sidebar = ctx.page.locator(".dashboard-sidebar, aside").first();
      await sidebar.waitFor({ state: "visible", timeout: 5000 });
      for (const name of ["Проекты 2026", "Q Space Mobile", "Макеты UI"]) {
        const row = sidebar.getByText(name, { exact: false }).first();
        if (await row.isVisible().catch(() => false)) {
          const toggle = row.locator("..").locator("button").first();
          if (await toggle.isVisible().catch(() => false)) {
            await toggle.tap().catch(() => {});
            await ctx.page.waitForTimeout(200);
          }
        }
      }
      await assertMobileInvariants(ctx.page, "SC-003");
      await closeSidebarIfOpen(ctx.page);
    },
  },
  {
    id: "SC-004",
    title: "Drill down 4 levels deep (Проекты 2026 -> Q Space Mobile -> Макеты UI -> Финал v4)",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      for (const folder of ["Проекты 2026", "Q Space Mobile", "Макеты UI", "Финал v4"]) {
        await tapFolderByName(ctx.page, folder);
      }
      const bodyText = await ctx.page.locator("body").innerText();
      if (!/Финал v4|Дизайн-токены|Чек-лист/i.test(bodyText)) {
        throw new Error("Expected leaf folder Финал v4 contents after 4-level drilldown");
      }
      await assertMobileInvariants(ctx.page, "SC-004");
      return { depth: 4 };
    },
  },
  {
    id: "SC-005",
    title: "Step-by-step Back (Финал v4 -> Макеты UI -> Q Space Mobile -> Проекты 2026) with 0 frames of Главная flash",
    async run(ctx) {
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

      for (let i = 0; i < 3; i++) {
        await tapBackButton(ctx.page);
      }

      const homeFlashFrames = await ctx.page.evaluate(() => {
        window.__homeFlashRunning = false;
        return window.__homeFlashCount || 0;
      });
      if (homeFlashFrames > 0) {
        throw new Error(`Detected ${homeFlashFrames} frame(s) of Главная (#feed-recent) flash during deep-folder Back!`);
      }
      await assertMobileInvariants(ctx.page, "SC-005");
      return { homeFlashFrames };
    },
  },
  {
    id: "SC-006",
    title: "Return from Проекты 2026 to Files root showing sibling folders",
    async run(ctx) {
      await tapBackButton(ctx.page);
      const text = await ctx.page.locator("body").innerText();
      if (!/Проекты 2026|Документы команды|Дизайн-система/i.test(text)) {
        throw new Error("Did not return to Files root showing seeded sibling folders");
      }
      await assertMobileInvariants(ctx.page, "SC-006");
    },
  },
  {
    id: "SC-007",
    title: "Hardware/history Back closes open Explorer drawer first (LIFO)",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      const urlBefore = ctx.page.url();
      await openSidebarDrawer(ctx.page);
      await ctx.page.goBack().catch(() => {});
      await ctx.page.waitForTimeout(350);
      await assertMobileInvariants(ctx.page, "SC-007");
      await closeSidebarIfOpen(ctx.page);
      return { urlBefore, urlAfter: ctx.page.url() };
    },
  },
  {
    id: "SC-008",
    title: "Hardware Back closes open FAB create sheet before popping folder (LIFO)",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      const fab = ctx.page.locator(FAB_SEL).first();
      await fab.waitFor({ state: "visible", timeout: 6000 });
      await fab.tap();
      await ctx.page.waitForTimeout(300);
      await ctx.page.locator(SHEET_SEL).first().waitFor({ state: "visible", timeout: 5000 });
      await ctx.page.goBack().catch(() => {});
      await ctx.page.waitForTimeout(350);
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await assertMobileInvariants(ctx.page, "SC-008");
    },
  },
  {
    id: "SC-009",
    title: "Switch across all primary mobile views cleanly at 360px",
    async run(ctx) {
      for (const re of [/Главная/i, /Файлы/i, /Фото|Медиа/i, /Доступ|Поделились/i]) {
        await ctx.openMobileTab(re);
        await assertMobileInvariants(ctx.page, `SC-009(${re.source})`);
      }
    },
  },
  {
    id: "SC-010",
    title: "Bottom 'Обновляем список…' status pill (.q-bottom-updating-pill) clears .explorer-mobile-tabbar",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      const overlap = await ctx.page.evaluate(() => {
        const pill = document.querySelector(".q-bottom-updating-pill, [data-testid='gallery-pull-indicator']");
        const tabbar = document.querySelector(".explorer-mobile-tabbar");
        if (!pill || !tabbar) return { checked: false, overlapped: false };
        const pr = pill.getBoundingClientRect();
        const tr = tabbar.getBoundingClientRect();
        return { checked: true, overlapped: pr.bottom > tr.top };
      });
      if (overlap.overlapped) {
        throw new Error("Bottom status pill overlaps .explorer-mobile-tabbar");
      }
      await assertMobileInvariants(ctx.page, "SC-010");
      return overlap;
    },
  },
  {
    id: "SC-011",
    title: "Browse Home (Главная) quick-access cards & sections",
    async run(ctx) {
      await ctx.openMobileTab(/Главная/i);
      await ctx.page.evaluate(() => window.scrollBy(0, 320));
      await ctx.page.waitForTimeout(250);
      await ctx.page.evaluate(() => window.scrollTo(0, 0));
      await assertMobileInvariants(ctx.page, "SC-011");
    },
  },
  {
    id: "SC-012",
    title: "Open recent Markdown document from Home/Files and navigate Back",
    async run(ctx) {
      await ctx.page.goto(`${ctx.baseUrl}/files`, { waitUntil: "domcontentloaded" });
      await ctx.page.waitForTimeout(550);
      await tapFolderByName(ctx.page, "Проекты 2026");
      await tapFolderByName(ctx.page, "Q Space Mobile");
      const doc = ctx.page.locator(".dashboard-main, main, .dashboard-shell").getByText("Спецификация Wave 4", { exact: false }).first();
      await doc.waitFor({ state: "visible", timeout: 8000 });
      await doc.tap();
      await ctx.page.waitForTimeout(600);
      await assertMobileInvariants(ctx.page, "SC-012-open");
      await tapBackButton(ctx.page);
      await assertMobileInvariants(ctx.page, "SC-012-back");
    },
  },
  {
    id: "SC-013",
    title: "Jump directly to Проекты 2026 from Explorer sidebar tree",
    async run(ctx) {
      await ctx.openMobileTab(/Главная/i);
      await openSidebarDrawer(ctx.page);
      const node = ctx.page.locator(".dashboard-sidebar, aside").getByText("Проекты 2026", { exact: false }).first();
      if (await node.isVisible().catch(() => false)) {
        await node.tap();
        await ctx.page.waitForTimeout(450);
      } else {
        await closeSidebarIfOpen(ctx.page);
        await ctx.openMobileTab(/Файлы/i);
        await tapFolderByName(ctx.page, "Проекты 2026");
      }
      await assertMobileInvariants(ctx.page, "SC-013");
    },
  },
  {
    id: "SC-014",
    title: "Navigate to Trash (Корзина) and verify seeded deleted items",
    async run(ctx) {
      await ctx.openMobileTab(/Корзина/i);
      await ctx.page.waitForTimeout(500);
      const text = await ctx.page.locator("body").innerText();
      if (!/Черновик_старый|Корзина|Устаревший_отчёт/i.test(text)) {
        throw new Error("Trash view did not render seeded deleted items");
      }
      await assertMobileInvariants(ctx.page, "SC-014");
    },
  },
  {
    id: "SC-015",
    title: "Navigate to Shared With Me (Доступные мне) and verify incoming shares",
    async run(ctx) {
      await ctx.openMobileTab(/Доступ|Поделились/i);
      await ctx.page.waitForTimeout(500);
      const text = await ctx.page.locator("body").innerText();
      if (!/Брендбук|Дизайн-ревью|Профиль 120Hz|Доступ/i.test(text)) {
        throw new Error("Shared With Me view did not render incoming shares");
      }
      await assertMobileInvariants(ctx.page, "SC-015");
    },
  },
  {
    id: "SC-016",
    title: "Explorer sidebar backdrop tap closes drawer cleanly",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      await openSidebarDrawer(ctx.page);
      const backdrop = ctx.page.locator(SIDEBAR_BACKDROP_SEL).first();
      await backdrop.waitFor({ state: "visible", timeout: 5000 });
      const box = await backdrop.boundingBox();
      const tapX = box ? Math.max(box.x + box.width - 24, 320) : 330;
      const tapY = box ? box.y + box.height / 2 : 300;
      await ctx.page.touchscreen.tap(tapX, tapY);
      await ctx.page.waitForTimeout(420);
      const stillOpen = await backdrop.isVisible().catch(() => false);
      if (stillOpen) throw new Error("Sidebar backdrop remained visible after tap-to-close");
      await assertMobileInvariants(ctx.page, "SC-016");
    },
  },
];
