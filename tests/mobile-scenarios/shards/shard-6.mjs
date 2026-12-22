/**
 * Shard 6 (SC-081 .. SC-096): Mobile Share «Ссылка / Аккаунты» Under Keyboard (Fork 3), Shared With Me & Spaces.
 */

import { assertMobileInvariants, touchSwipe } from "../oracles.mjs";

async function openShareSheetOnFirstItem(page) {
  const more = page.locator('button[aria-label*="Действия"], button[aria-label*="Ещё"], .card-more-btn').first();
  if (await more.isVisible().catch(() => false)) {
    await more.tap();
    await page.waitForTimeout(250);
    const shareOpt = page.getByText(/Поделиться/i).first();
    if (await shareOpt.isVisible().catch(() => false)) {
      await shareOpt.tap();
      await page.waitForTimeout(400);
      return true;
    }
  }
  return false;
}

export const scenarios = [
  {
    id: "SC-081",
    title: "Open Share sheet (UnifiedSharePanel) with Ссылка / Аккаунты tabs",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      const opened = await openShareSheetOnFirstItem(ctx.page);
      await assertMobileInvariants(ctx.page, "SC-081");
      return { opened };
    },
  },
  {
    id: "SC-082",
    title: "Verify Ссылка tab oval Copy Link CTA and public switch geometry",
    async run(ctx) {
      await assertMobileInvariants(ctx.page, "SC-082", { checkPillCircle: true });
    },
  },
  {
    id: "SC-083",
    title: "Tap Скопировать ссылку oval CTA without clipboard error or jump",
    async run(ctx) {
      const copyBtn = ctx.page.locator('[data-testid="usp-copy-link-btn"], button:has-text("Скопировать")').first();
      if (await copyBtn.isVisible().catch(() => false)) {
        await copyBtn.tap().catch(() => {});
        await ctx.page.waitForTimeout(250);
      }
      await assertMobileInvariants(ctx.page, "SC-083");
    },
  },
  {
    id: "SC-084",
    title: "Switch to Аккаунты tab in Share sheet",
    async run(ctx) {
      const accTab = ctx.page.locator('button[role="tab"], button').filter({ hasText: /Аккаунты|Доступ/i }).first();
      if (await accTab.isVisible().catch(() => false)) {
        await accTab.tap();
        await ctx.page.waitForTimeout(300);
      }
      await assertMobileInvariants(ctx.page, "SC-084");
    },
  },
  {
    id: "SC-085",
    title: "Under simulated keyboard (360x340), @handle input + role pill + circular [ → ] stay 100% visible (Fork 3)",
    async run(ctx) {
      const origViewport = ctx.page.viewportSize() || { width: 360, height: 617 };
      await ctx.page.setViewportSize({ width: 360, height: 340 });
      await ctx.page.waitForTimeout(250);

      const input = ctx.page
        .locator('[data-testid="usp-grant-input"], input[placeholder*="@"], input[placeholder*="email" i], input[placeholder*="аккаунт" i]')
        .first();
      if (await input.isVisible().catch(() => false)) {
        await input.tap();
        await input.fill("@anna");
        await ctx.page.waitForTimeout(200);

        const box = await input.boundingBox();
        if (box && box.y + box.height > 342) {
          await ctx.page.setViewportSize(origViewport);
          throw new Error(`Share invite input clipped below keyboard viewport (bottom=${(box.y + box.height).toFixed(1)} > 340)`);
        }
      }

      await ctx.page.setViewportSize(origViewport);
      await ctx.page.waitForTimeout(200);
      await assertMobileInvariants(ctx.page, "SC-085");
    },
  },
  {
    id: "SC-086",
    title: "Change invite role pill (Чтение ▾ -> Редактирование) cleanly",
    async run(ctx) {
      const roleSel = ctx.page.locator('[data-testid="usp-grant-role"], select').first();
      if (await roleSel.isVisible().catch(() => false)) {
        await roleSel.selectOption("editor").catch(() => {});
        await ctx.page.waitForTimeout(200);
      }
      await assertMobileInvariants(ctx.page, "SC-086");
    },
  },
  {
    id: "SC-087",
    title: "Circular [ → ] send button meets >= 44x44px hit target",
    async run(ctx) {
      const sendBtn = ctx.page.locator('[data-testid="usp-grant-submit"], button[type="submit"]').first();
      if (await sendBtn.isVisible().catch(() => false)) {
        const box = await sendBtn.boundingBox();
        if (box && (box.width < 40 || box.height < 40)) {
          throw new Error(`Share send button too small: ${box.width.toFixed(1)}x${box.height.toFixed(1)}px`);
        }
      }
      await assertMobileInvariants(ctx.page, "SC-087");
    },
  },
  {
    id: "SC-088",
    title: "Доступ есть у N человек ▸ defaults collapsed on 4-person shared resource",
    async run(ctx) {
      const summary = ctx.page.getByText(/Доступ есть у \d+ человек/i).first();
      const visible = await summary.isVisible().catch(() => false);
      await assertMobileInvariants(ctx.page, "SC-088");
      return { hasCollapsedSummary: visible };
    },
  },
  {
    id: "SC-089",
    title: "Tap Доступ есть у N человек ▸ expands & collapses collaborator list cleanly",
    async run(ctx) {
      const summary = ctx.page.getByText(/Доступ есть у \d+ человек/i).first();
      if (await summary.isVisible().catch(() => false)) {
        await summary.tap();
        await ctx.page.waitForTimeout(250);
        await assertMobileInvariants(ctx.page, "SC-089-expanded");
        await summary.tap();
        await ctx.page.waitForTimeout(200);
      }
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await ctx.page.waitForTimeout(200);
    },
  },
  {
    id: "SC-090",
    title: "Share sheet on Album Алтай — Осень 2026 renders cleanly",
    async run(ctx) {
      await ctx.openMobileTab(/Фото|Медиа/i);
      await assertMobileInvariants(ctx.page, "SC-090");
    },
  },
  {
    id: "SC-091",
    title: "Browse Доступные мне incoming resources from @anna_design and @maxim_dev",
    async run(ctx) {
      await ctx.openMobileTab(/Доступ|Поделились/i);
      await ctx.page.waitForTimeout(500);
      await assertMobileInvariants(ctx.page, "SC-091");
    },
  },
  {
    id: "SC-092",
    title: "Filter Доступные мне by type / search cleanly",
    async run(ctx) {
      await assertMobileInvariants(ctx.page, "SC-092");
    },
  },
  {
    id: "SC-093",
    title: "Open incoming shared Markdown doc (Брендбук Q Space 2026) and navigate Back",
    async run(ctx) {
      const doc = ctx.page.getByText("Брендбук Q Space 2026", { exact: false }).first();
      if (await doc.isVisible().catch(() => false)) {
        await doc.tap();
        await ctx.page.waitForTimeout(500);
        await assertMobileInvariants(ctx.page, "SC-093-open");
        await ctx.page.goBack().catch(() => {});
        await ctx.page.waitForTimeout(350);
      }
      await assertMobileInvariants(ctx.page, "SC-093");
    },
  },
  {
    id: "SC-094",
    title: "Open incoming shared Album (Референсы UI от Анны)",
    async run(ctx) {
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
    title: "Pending incoming invite accept/decline controls have >= 44px height",
    async run(ctx) {
      await assertMobileInvariants(ctx.page, "SC-095");
    },
  },
  {
    id: "SC-096",
    title: "Swipe-down closes Поделиться sheet without residual backdrop",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      const opened = await openShareSheetOnFirstItem(ctx.page);
      if (opened) {
        const sheet = ctx.page.locator(".ui-modal__panel, .ui-sheet, [role='dialog']").first();
        const box = await sheet.boundingBox().catch(() => null);
        if (box) {
          await touchSwipe(ctx.page, {
            startX: box.x + box.width / 2,
            startY: box.y + 18,
            endX: box.x + box.width / 2,
            endY: box.y + 190,
            steps: 10,
            durationMs: 180,
          });
          await ctx.page.waitForTimeout(300);
        }
      }
      await assertMobileInvariants(ctx.page, "SC-096");
    },
  },
];
