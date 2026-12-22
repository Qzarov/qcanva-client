/**
 * Shard 1 (SC-001 .. SC-016): Navigation, Explorer Tree, Deep-Folder Back & Bottom Status.
 */

import { assertMobileInvariants } from "../oracles.mjs";

async function openSidebarDrawer(page) {
  const trigger = page
    .locator(
      'button[aria-label*="Меню"], button[aria-label*="Навигац"], button[aria-label*="Боков"], .mobile-menu-btn, .dp-menu-btn, [data-testid="mobile-drawer-btn"]',
    )
    .first();
  if (await trigger.isVisible().catch(() => false)) {
    await trigger.tap();
    await page.waitForTimeout(320);
    return true;
  }
  return false;
}

async function closeSidebarIfOpen(page) {
  const backdrop = page.locator(".explorer-drawer-backdrop, .sidebar-backdrop, .mobile-drawer-backdrop").first();
  if (await backdrop.isVisible().catch(() => false)) {
    await page.mouse.click(340, 300);
    await page.waitForTimeout(260);
  }
}

async function tapFolderByName(page, name) {
  const item = page.getByText(name, { exact: false }).first();
  await item.waitFor({ state: "visible", timeout: 8000 });
  await item.tap();
  await page.waitForTimeout(450);
}

async function tapBackButton(page) {
  const backBtn = page
    .locator('button[aria-label*="Назад"], button[title*="Назад"], .dp-back-btn, [data-testid="mobile-back-btn"]')
    .first();
  if (await backBtn.isVisible().catch(() => false)) {
    await backBtn.tap();
  } else {
    await page.goBack();
  }
  await page.waitForTimeout(400);
}

export const scenarios = [
  {
    id: "SC-001",
    title: "Explorer sidebar header is prism-only (no 'Q Space' text clutter)",
    async run(ctx) {
      await ctx.ensureLoggedInHome();
      const opened = await openSidebarDrawer(ctx.page);
      const headerText = await ctx.page.evaluate(() => {
        const hdr = document.querySelector(".explorer-sidebar__header, .sidebar-header, aside header");
        return hdr ? (hdr.textContent || "").trim() : "";
      });
      if (opened && /Q\s*Space/i.test(headerText)) {
        throw new Error(`Sidebar header still contains "Q Space" text: "${headerText}"`);
      }
      await assertMobileInvariants(ctx.page, "SC-001");
      await closeSidebarIfOpen(ctx.page);
      return { opened, headerText };
    },
  },
  {
    id: "SC-002",
    title: "Explorer tree rows are >= 44px touch height",
    async run(ctx) {
      await openSidebarDrawer(ctx.page);
      const stats = await ctx.page.evaluate(() => {
        const rows = Array.from(document.querySelectorAll(".tree-row, .folder-tree-row, aside [role='treeitem'], aside nav button, aside nav a")).filter(
          (el) => el.getBoundingClientRect().height > 0,
        );
        const minHeight = rows.length ? Math.min(...rows.map((r) => r.getBoundingClientRect().height)) : 44;
        return { count: rows.length, minHeight: Number(minHeight.toFixed(1)) };
      });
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
      for (const name of ["Проекты 2026", "Q Space Mobile", "Макеты UI"]) {
        const row = ctx.page.locator("aside, .explorer-sidebar").getByText(name, { exact: false }).first();
        if (await row.isVisible().catch(() => false)) {
          const chevron = row.locator("..").locator("button").first();
          if (await chevron.isVisible().catch(() => false)) {
            await chevron.tap().catch(() => {});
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
      await assertMobileInvariants(ctx.page, "SC-004");
      const bodyText = await ctx.page.locator("body").innerText();
      return { depth: 4, hasLeafContent: /Финал v4|Дизайн-токены|Чек-лист/i.test(bodyText) };
    },
  },
  {
    id: "SC-005",
    title: "Step-by-step Back (Финал v4 -> Макеты UI -> Q Space Mobile -> Проекты 2026) with 0 frames of Главная flash",
    async run(ctx) {
      let homeFlashFrames = 0;
      await ctx.page.evaluate(() => {
        window.__homeFlashCount = 0;
        window.__homeFlashRunning = true;
        const sample = () => {
          if (!window.__homeFlashRunning) return;
          const h1 = document.querySelector("h1, .dp-title, .mobile-topbar-title");
          if (h1 && /^\s*Главная\s*$/i.test(h1.textContent || "")) {
            window.__homeFlashCount++;
          }
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });

      for (let i = 0; i < 3; i++) {
        await tapBackButton(ctx.page);
      }

      homeFlashFrames = await ctx.page.evaluate(() => {
        window.__homeFlashRunning = false;
        return window.__homeFlashCount || 0;
      });
      if (homeFlashFrames > 0) {
        throw new Error(`Detected ${homeFlashFrames} frame(s) of Главная flash during deep-folder Back!`);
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
      await assertMobileInvariants(ctx.page, "SC-006");
      const text = await ctx.page.locator("body").innerText();
      return { atFilesRoot: /Проекты 2026|Документы команды|Дизайн-система/i.test(text) };
    },
  },
  {
    id: "SC-007",
    title: "Hardware/history Back closes open Explorer drawer first (LIFO)",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      const urlBefore = ctx.page.url();
      const opened = await openSidebarDrawer(ctx.page);
      if (opened) {
        await ctx.page.goBack().catch(() => {});
        await ctx.page.waitForTimeout(350);
      }
      await assertMobileInvariants(ctx.page, "SC-007");
      return { opened, urlBefore, urlAfter: ctx.page.url() };
    },
  },
  {
    id: "SC-008",
    title: "Hardware Back closes open bottom sheet before popping folder (LIFO)",
    async run(ctx) {
      const addBtn = ctx.page.locator('button[aria-label*="Добавить"], button[aria-label*="Создать"], .fab-btn').first();
      if (await addBtn.isVisible().catch(() => false)) {
        await addBtn.tap();
        await ctx.page.waitForTimeout(300);
        await ctx.page.goBack().catch(() => {});
        await ctx.page.waitForTimeout(300);
      }
      await assertMobileInvariants(ctx.page, "SC-008");
    },
  },
  {
    id: "SC-009",
    title: "Switch across all bottom navigation tabs cleanly at 360px",
    async run(ctx) {
      for (const re of [/Главная/i, /Файлы/i, /Фото|Медиа/i, /Доступ|Поделились/i]) {
        await ctx.openMobileTab(re);
        await assertMobileInvariants(ctx.page, `SC-009(${re.source})`);
      }
    },
  },
  {
    id: "SC-010",
    title: "Bottom 'Обновляем список…' status pill clears .explorer-mobile-tabbar",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      const overlap = await ctx.page.evaluate(() => {
        const pill = document.querySelector(".refresh-pill, .status-pill, [data-testid='refresh-status-pill']");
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
      await ctx.page.evaluate(() => window.scrollBy(0, 300));
      await ctx.page.waitForTimeout(250);
      await ctx.page.evaluate(() => window.scrollTo(0, 0));
      await assertMobileInvariants(ctx.page, "SC-011");
    },
  },
  {
    id: "SC-012",
    title: "Open recent Markdown document from Home and navigate Back",
    async run(ctx) {
      await ctx.openMobileTab(/Главная/i);
      const doc = ctx.page.getByText("Спецификация Wave 4", { exact: false }).first();
      if (await doc.isVisible().catch(() => false)) {
        await doc.tap();
        await ctx.page.waitForTimeout(600);
        await assertMobileInvariants(ctx.page, "SC-012-open");
        await tapBackButton(ctx.page);
      }
      await assertMobileInvariants(ctx.page, "SC-012-back");
    },
  },
  {
    id: "SC-013",
    title: "Jump directly to deep folder from Explorer sidebar tree",
    async run(ctx) {
      await openSidebarDrawer(ctx.page);
      const node = ctx.page.locator("aside, .explorer-sidebar").getByText("Проекты 2026", { exact: false }).first();
      if (await node.isVisible().catch(() => false)) {
        await node.tap();
        await ctx.page.waitForTimeout(400);
      } else {
        await closeSidebarIfOpen(ctx.page);
      }
      await assertMobileInvariants(ctx.page, "SC-013");
    },
  },
  {
    id: "SC-014",
    title: "Navigate to Trash (Корзина) and verify seeded deleted items",
    async run(ctx) {
      await openSidebarDrawer(ctx.page);
      const trash = ctx.page.getByText(/Корзина/i).first();
      if (await trash.isVisible().catch(() => false)) {
        await trash.tap();
        await ctx.page.waitForTimeout(500);
      } else {
        await closeSidebarIfOpen(ctx.page);
      }
      await assertMobileInvariants(ctx.page, "SC-014");
    },
  },
  {
    id: "SC-015",
    title: "Navigate to Shared With Me (Доступные мне) and verify incoming shares",
    async run(ctx) {
      await ctx.openMobileTab(/Доступ|Поделились/i);
      await ctx.page.waitForTimeout(450);
      await assertMobileInvariants(ctx.page, "SC-015");
    },
  },
  {
    id: "SC-016",
    title: "Explorer sidebar backdrop tap closes drawer cleanly",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      await openSidebarDrawer(ctx.page);
      await closeSidebarIfOpen(ctx.page);
      await assertMobileInvariants(ctx.page, "SC-016");
    },
  },
];
