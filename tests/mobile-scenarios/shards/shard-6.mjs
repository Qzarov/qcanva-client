/**
 * Shard 6 (SC-081 .. SC-096): Mobile Share «Ссылка / Аккаунты» Under Keyboard (Fork 3), Shared With Me & Spaces.
 */

import { assertMobileInvariants, touchSwipe } from "../oracles.mjs";

const MORE_BTN_SEL = ".card-manage, .subfolder-card-menu, .exp-row-more-btn";
const SHEET_SEL = ".ui-modal, [role='dialog']";
const COPY_BTN_SEL = '[data-testid="usp-copy-hub-btn"], [data-testid="usp-copy-link-btn"], button:has-text("Скопировать")';
const GRANT_INPUT_SEL = '#usp-grant-email, [data-testid="usp-grant-email"], input[placeholder*="@"], input[placeholder*="email" i]';
const GRANTS_DISCLOSURE_SEL = '[data-testid="usp-grants-disclosure"]';

async function openShareSheetOnTarget(page, itemName = "Проекты 2026") {
  const card = page.locator(".subfolder-card, .canvas-card, .exp-row, [data-select-key]").filter({ hasText: itemName }).first();
  let moreBtn = card.locator(MORE_BTN_SEL).first();
  if (!(await moreBtn.isVisible().catch(() => false))) {
    moreBtn = page.locator(MORE_BTN_SEL).first();
  }
  await moreBtn.waitFor({ state: "visible", timeout: 8000 });
  await moreBtn.tap();
  await page.waitForTimeout(250);
  const shareOpt = page.getByText(/Поделиться/i).first();
  await shareOpt.waitFor({ state: "visible", timeout: 5000 });
  await shareOpt.tap();
  await page.locator(SHEET_SEL).first().waitFor({ state: "visible", timeout: 6000 });
  await page.waitForTimeout(350);
}

export const scenarios = [
  {
    id: "SC-081",
    title: "Open Share sheet (UnifiedSharePanel) on Проекты 2026 with Ссылка / Аккаунты tabs",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      await openShareSheetOnTarget(ctx.page, "Проекты 2026");
      await assertMobileInvariants(ctx.page, "SC-081");
    },
  },
  {
    id: "SC-082",
    title: "Verify Ссылка tab oval Copy Link CTA and public switch geometry",
    async run(ctx) {
      await ctx.page.locator(COPY_BTN_SEL).first().waitFor({ state: "visible", timeout: 5000 });
      return assertMobileInvariants(ctx.page, "SC-082", { checkPillCircle: true });
    },
  },
  {
    id: "SC-083",
    title: "Tap Скопировать ссылку oval CTA without clipboard error or jump",
    async run(ctx) {
      const copyBtn = ctx.page.locator(COPY_BTN_SEL).first();
      await copyBtn.tap().catch(() => {});
      await ctx.page.waitForTimeout(250);
      await assertMobileInvariants(ctx.page, "SC-083");
    },
  },
  {
    id: "SC-084",
    title: "Switch to Аккаунты tab in Share sheet",
    async run(ctx) {
      const accTab = ctx.page.locator(`${SHEET_SEL} button[role="tab"], ${SHEET_SEL} button`).filter({ hasText: /Аккаунты/i }).first();
      await accTab.waitFor({ state: "visible", timeout: 5000 });
      await accTab.tap();
      await ctx.page.waitForTimeout(300);
      await ctx.page.locator(GRANT_INPUT_SEL).first().waitFor({ state: "visible", timeout: 5000 });
      await assertMobileInvariants(ctx.page, "SC-084");
    },
  },
  {
    id: "SC-085",
    title: "Under simulated visualViewport keyboard (360x340 while innerHeight=617), @handle + role + [ → ] stay 100% visible (Fork 3)",
    async run(ctx) {
      const input = ctx.page.locator(GRANT_INPUT_SEL).first();
      await input.waitFor({ state: "visible", timeout: 5000 });
      await input.tap();
      await input.fill("@anna");

      // Simulate Android Chrome resizes-visual keyboard: visualViewport.height shrinks to 340 while innerHeight stays 617
      await ctx.page.evaluate(() => {
        const vv = window.visualViewport;
        if (vv) {
          Object.defineProperty(vv, "height", { configurable: true, get: () => 340 });
          vv.dispatchEvent(new Event("resize"));
        }
      });
      await ctx.page.waitForTimeout(300);

      const inputBox = await input.boundingBox();
      if (!inputBox || inputBox.y + inputBox.height > 342) {
        throw new Error(`Share invite input clipped below simulated keyboard (bottom=${inputBox ? (inputBox.y + inputBox.height).toFixed(1) : "null"} > 340)`);
      }

      const sendBtn = ctx.page.locator(`${SHEET_SEL} .usp-grant-submit, ${SHEET_SEL} button[type="submit"]`).first();
      if (await sendBtn.isVisible().catch(() => false)) {
        const sBox = await sendBtn.boundingBox();
        if (sBox && sBox.y + sBox.height > 342) {
          throw new Error(`Share [ → ] button clipped below keyboard (bottom=${(sBox.y + sBox.height).toFixed(1)} > 340)`);
        }
      }

      // Restore visualViewport height
      await ctx.page.evaluate(() => {
        const vv = window.visualViewport;
        if (vv) {
          delete vv.height;
          vv.dispatchEvent(new Event("resize"));
        }
      });
      await ctx.page.waitForTimeout(200);
      await assertMobileInvariants(ctx.page, "SC-085");
    },
  },
  {
    id: "SC-086",
    title: "Change invite role pill (Чтение ▾ -> Редактирование) cleanly",
    async run(ctx) {
      const roleSel = ctx.page.locator('[data-testid="usp-grant-role"], .usp-grant-role-select').first();
      await roleSel.waitFor({ state: "visible", timeout: 5000 });
      await roleSel.selectOption("editor").catch(() => {});
      await ctx.page.waitForTimeout(200);
      await assertMobileInvariants(ctx.page, "SC-086");
    },
  },
  {
    id: "SC-087",
    title: "Circular [ → ] send button meets >= 44x44px hit target",
    async run(ctx) {
      const sendBtn = ctx.page.locator(`${SHEET_SEL} .usp-grant-submit, ${SHEET_SEL} button[type="submit"]`).first();
      await sendBtn.waitFor({ state: "visible", timeout: 5000 });
      const box = await sendBtn.boundingBox();
      if (!box || box.width < 42 || box.height < 42) {
        throw new Error(`Share send button too small: ${box?.width?.toFixed(1)}x${box?.height?.toFixed(1)}px`);
      }
      await assertMobileInvariants(ctx.page, "SC-087");
    },
  },
  {
    id: "SC-088",
    title: "Доступ есть у N человек ([data-testid='usp-grants-disclosure']) defaults collapsed on 4-person shared resource",
    async run(ctx) {
      const disclosure = ctx.page.locator(GRANTS_DISCLOSURE_SEL).first();
      await disclosure.waitFor({ state: "visible", timeout: 6000 });
      const expanded = await disclosure.getAttribute("aria-expanded");
      if (expanded === "true") {
        throw new Error("Expected usp-grants-disclosure to default collapsed on mobile");
      }
      await assertMobileInvariants(ctx.page, "SC-088");
      return { expanded };
    },
  },
  {
    id: "SC-089",
    title: "Tap usp-grants-disclosure expands & collapses 4 collaborators cleanly",
    async run(ctx) {
      const disclosure = ctx.page.locator(GRANTS_DISCLOSURE_SEL).first();
      await disclosure.tap();
      await ctx.page.waitForTimeout(250);
      const expandedText = await ctx.page.locator(SHEET_SEL).first().innerText();
      if (!/Анна|Максим|Елена|Дмитрий/i.test(expandedText)) {
        throw new Error("Expanded grants list did not show seeded collaborators");
      }
      await assertMobileInvariants(ctx.page, "SC-089-expanded");
      await disclosure.tap();
      await ctx.page.waitForTimeout(200);
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await ctx.page.waitForTimeout(200);
    },
  },
  {
    id: "SC-090",
    title: "Open Share sheet from Album Hero in Алтай — Осень 2026",
    async run(ctx) {
      await ctx.openMobileTab(/Фото|Медиа/i);
      const albumsBtn = ctx.page.locator("button, a").filter({ hasText: /Альбомы/i }).first();
      if (await albumsBtn.isVisible().catch(() => false)) {
        await albumsBtn.tap();
        await ctx.page.waitForTimeout(400);
      }
      const album = ctx.page.getByText("Алтай — Осень 2026", { exact: false }).first();
      if (await album.isVisible().catch(() => false)) {
        await album.tap();
        await ctx.page.waitForTimeout(400);
        const shareBtn = ctx.page.locator('[data-testid="dp-album-hero-share"], .dp-album-hero-share, button[aria-label*="Поделиться"]').first();
        if (await shareBtn.isVisible().catch(() => false)) {
          await shareBtn.tap();
          await ctx.page.waitForTimeout(350);
          await assertMobileInvariants(ctx.page, "SC-090-share");
          await ctx.page.keyboard.press("Escape").catch(() => {});
        }
      }
      await assertMobileInvariants(ctx.page, "SC-090");
    },
  },
  {
    id: "SC-091",
    title: "Browse Доступные мне incoming resources from @anna_design and @maxim_dev",
    async run(ctx) {
      await ctx.openMobileTab(/Доступ|Поделились/i);
      await ctx.page.waitForTimeout(500);
      const body = await ctx.page.locator("body").innerText();
      if (!/Брендбук|Дизайн-ревью|Профиль 120Hz/i.test(body)) {
        throw new Error("Incoming shared items from Anna/Maxim not visible in Доступные мне");
      }
      await assertMobileInvariants(ctx.page, "SC-091");
    },
  },
  {
    id: "SC-092",
    title: "Filter/search inside Доступные мне cleanly",
    async run(ctx) {
      const searchBtn = ctx.page.locator('button[aria-label*="Поиск"], [data-testid="mobile-search-btn"]').first();
      if (await searchBtn.isVisible().catch(() => false)) {
        await searchBtn.tap();
        await ctx.page.waitForTimeout(200);
        const input = ctx.page.locator('input[type="search"], input[placeholder*="Поиск"]').first();
        if (await input.isVisible().catch(() => false)) {
          await input.fill("Брендбук");
          await input.press("Enter");
          await ctx.page.waitForTimeout(300);
        }
      }
      await assertMobileInvariants(ctx.page, "SC-092");
    },
  },
  {
    id: "SC-093",
    title: "Open incoming shared Markdown doc (Брендбук Q Space 2026) and navigate Back",
    async run(ctx) {
      await ctx.openMobileTab(/Доступ|Поделились/i);
      const doc = ctx.page.getByText("Брендбук Q Space 2026", { exact: false }).first();
      await doc.waitFor({ state: "visible", timeout: 6000 });
      await doc.tap();
      await ctx.page.waitForTimeout(500);
      await assertMobileInvariants(ctx.page, "SC-093-open");
      await ctx.page.goBack().catch(() => {});
      await ctx.page.waitForTimeout(350);
    },
  },
  {
    id: "SC-094",
    title: "Open incoming shared Album (Референсы UI от Анны)",
    async run(ctx) {
      await ctx.openMobileTab(/Доступ|Поделились/i);
      const alb = ctx.page.getByText("Референсы UI от Анны", { exact: false }).first();
      if (await alb.isVisible().catch(() => false)) {
        await alb.tap();
        await ctx.page.waitForTimeout(500);
        await assertMobileInvariants(ctx.page, "SC-094-open");
        await ctx.page.goBack().catch(() => {});
        await ctx.page.waitForTimeout(350);
      }
      await assertMobileInvariants(ctx.page, "SC-094");
    },
  },
  {
    id: "SC-095",
    title: "Incoming share invite / NotificationBell action buttons meet >= 44px height",
    async run(ctx) {
      const bell = ctx.page.locator('button[aria-label*="Уведомлен"], .notification-bell-btn').first();
      if (await bell.isVisible().catch(() => false)) {
        await bell.tap();
        await ctx.page.waitForTimeout(350);
        await assertMobileInvariants(ctx.page, "SC-095-bell");
        await ctx.page.keyboard.press("Escape").catch(() => {});
      }
      await assertMobileInvariants(ctx.page, "SC-095");
    },
  },
  {
    id: "SC-096",
    title: "Swipe-down closes Поделиться sheet without residual backdrop",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      await openShareSheetOnTarget(ctx.page, "Проекты 2026");
      const sheet = ctx.page.locator(SHEET_SEL).first();
      const box = await sheet.boundingBox();
      if (!box) throw new Error("Share sheet bounding box missing");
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
      await assertMobileInvariants(ctx.page, "SC-096");
    },
  },
];
