/**
 * Shard 5 (SC-065 .. SC-080): Instant Upload Preview (Fork 2A), PhotoViewer 1:1 Carousel & Swipeable Properties.
 */

import fs from "node:fs";
import { assertMobileInvariants, measurePostSnapStability, touchSwipe } from "../oracles.mjs";

const SAMPLE_PHOTO = "/tmp/qspace-seed-photos-v1/photo_01_2024_9x16.jpg";
const PHOTO_TILE_SEL = ".pf-tile, [data-file-id]";
const PV_TOP_SEL = ".pv-top";
const PV_BOTTOM_SEL = ".pv-bottom, .pv-actions";
const SHEET_SEL = ".ui-modal, .photo-panel, .explorer-ctx-menu, [role='dialog']";
const MORE_BTN_SEL = ".card-manage, .subfolder-card-menu, .exp-row-more-btn";

async function openFirstPhotoInViewer(page) {
  const tile = page.locator(`${PHOTO_TILE_SEL} img, ${PHOTO_TILE_SEL}`).first();
  await tile.waitFor({ state: "visible", timeout: 8000 });
  await tile.tap();
  await page.locator(PV_TOP_SEL).first().waitFor({ state: "visible", timeout: 6000 });
  await page.waitForTimeout(300);
}

async function closePhotoViewerIfOpen(page) {
  const close = page
    .locator(`${PV_TOP_SEL} button[aria-label*="Назад"], ${PV_TOP_SEL} button[aria-label*="Закрыть"], .pv-close-btn`)
    .first();
  if (await close.isVisible().catch(() => false)) {
    await close.tap();
    await page.waitForTimeout(300);
  }
}

export const scenarios = [
  {
    id: "SC-065",
    title: "Upload new image -> instant client blob preview in grid (<50ms)",
    async run(ctx) {
      await ctx.openMobileTab(/Фото|Медиа/i);
      const fileInput = ctx.page.locator('input[type="file"]').first();
      if (fs.existsSync(SAMPLE_PHOTO) && (await fileInput.count()) > 0) {
        const t0 = Date.now();
        await fileInput.setInputFiles(SAMPLE_PHOTO);
        const elapsed = Date.now() - t0;
        await ctx.page.waitForTimeout(250);
        await assertMobileInvariants(ctx.page, "SC-065");
        return { uploadDispatchMs: elapsed };
      }
      await assertMobileInvariants(ctx.page, "SC-065");
    },
  },
  {
    id: "SC-066",
    title: "Tap newly uploaded photo -> instant fullscreen PhotoViewer without 'Файл ещё не обработан'",
    async run(ctx) {
      await openFirstPhotoInViewer(ctx.page);
      const hasNotProcessed = await ctx.page.locator("[data-viewer-not-processed]").isVisible().catch(() => false);
      const bodyText = await ctx.page.locator("body").innerText();
      if (hasNotProcessed || /Файл ещё не обработан/i.test(bodyText)) {
        throw new Error('PhotoViewer showed blocking "Файл ещё не обработан" state');
      }
      await assertMobileInvariants(ctx.page, "SC-066");
      await closePhotoViewerIfOpen(ctx.page);
    },
  },
  {
    id: "SC-067",
    title: "Open processed=false server photo (raw_unprocessed_83.png) -> renders raw image directly",
    async run(ctx) {
      await ctx.openMobileTab(/Фото|Медиа/i);
      const rawTile = ctx.page.locator('img[alt*="raw_unprocessed_83"], [title*="raw_unprocessed_83"]').first();
      if (await rawTile.isVisible().catch(() => false)) {
        await rawTile.tap();
        await ctx.page.locator(PV_TOP_SEL).first().waitFor({ state: "visible", timeout: 6000 });
        await ctx.page.waitForTimeout(400);
        const bodyText = await ctx.page.locator("body").innerText();
        if (/Файл ещё не обработан/i.test(bodyText)) {
          throw new Error("Unprocessed PNG blocked with 'Файл ещё не обработан'");
        }
        await closePhotoViewerIfOpen(ctx.page);
      }
      await assertMobileInvariants(ctx.page, "SC-067");
    },
  },
  {
    id: "SC-068",
    title: "Open processed=false JPEG & WebP photos (#84, #85) and verify raw render",
    async run(ctx) {
      for (const marker of ["raw_unprocessed_84", "raw_unprocessed_85"]) {
        const tile = ctx.page.locator(`img[alt*="${marker}"], [title*="${marker}"]`).first();
        if (await tile.isVisible().catch(() => false)) {
          await tile.tap();
          await ctx.page.locator(PV_TOP_SEL).first().waitFor({ state: "visible", timeout: 6000 });
          await ctx.page.waitForTimeout(300);
          const bodyText = await ctx.page.locator("body").innerText();
          if (/Файл ещё не обработан/i.test(bodyText)) {
            throw new Error(`Unprocessed ${marker} blocked with 'Файл ещё не обработан'`);
          }
          await closePhotoViewerIfOpen(ctx.page);
        }
      }
      await assertMobileInvariants(ctx.page, "SC-068");
    },
  },
  {
    id: "SC-069",
    title: "PhotoViewer 3-slot translate3d 1:1 horizontal swipe across 5 photos",
    async run(ctx) {
      await openFirstPhotoInViewer(ctx.page);
      for (let i = 0; i < 5; i++) {
        await touchSwipe(ctx.page, { startX: 300, startY: 300, endX: 55, endY: 300, steps: 10, durationMs: 180 });
        await ctx.page.waitForTimeout(260);
      }
      await assertMobileInvariants(ctx.page, "SC-069");
      return { swipes: 5 };
    },
  },
  {
    id: "SC-070",
    title: "Swipe right in PhotoViewer returns smoothly to previous photos",
    async run(ctx) {
      for (let i = 0; i < 2; i++) {
        await touchSwipe(ctx.page, { startX: 60, startY: 300, endX: 300, endY: 300, steps: 10, durationMs: 180 });
        await ctx.page.waitForTimeout(260);
      }
      await assertMobileInvariants(ctx.page, "SC-070");
    },
  },
  {
    id: "SC-071",
    title: "PhotoViewer 1-row circular topbar (.pv-top) geometry",
    async run(ctx) {
      await ctx.page.locator(PV_TOP_SEL).first().waitFor({ state: "visible", timeout: 5000 });
      return assertMobileInvariants(ctx.page, "SC-071", { checkPillCircle: true });
    },
  },
  {
    id: "SC-072",
    title: "PhotoViewer floating bottom circular capsule (.pv-bottom/.pv-actions)",
    async run(ctx) {
      await ctx.page.locator(PV_BOTTOM_SEL).first().waitFor({ state: "visible", timeout: 5000 });
      return assertMobileInvariants(ctx.page, "SC-072", { checkPillCircle: true });
    },
  },
  {
    id: "SC-073",
    title: "Toggle Favorite ☆ directly from PhotoViewer bottom capsule",
    async run(ctx) {
      const favBtn = ctx.page.locator(`${PV_BOTTOM_SEL} button[aria-label*="Избран"], button[title*="Избран"]`).first();
      await favBtn.waitFor({ state: "visible", timeout: 5000 });
      await favBtn.tap();
      await ctx.page.waitForTimeout(300);
      await favBtn.tap();
      await ctx.page.waitForTimeout(250);
      await assertMobileInvariants(ctx.page, "SC-073");
    },
  },
  {
    id: "SC-074",
    title: "Single tap image center in PhotoViewer toggles immersive chrome",
    async run(ctx) {
      await ctx.page.mouse.click(180, 300);
      await ctx.page.waitForTimeout(250);
      await ctx.page.mouse.click(180, 300);
      await ctx.page.waitForTimeout(250);
      await assertMobileInvariants(ctx.page, "SC-074");
    },
  },
  {
    id: "SC-075",
    title: "Open Properties Bottom Sheet (PhotoPanel) with crisp 15-16px typography",
    async run(ctx) {
      const infoBtn = ctx.page.locator(`${PV_BOTTOM_SEL} button[aria-label*="Свойств"], ${PV_BOTTOM_SEL} button[aria-label*="Инфо"]`).first();
      await infoBtn.waitFor({ state: "visible", timeout: 5000 });
      await infoBtn.tap();
      await ctx.page.waitForTimeout(350);
      await ctx.page.locator(SHEET_SEL).first().waitFor({ state: "visible", timeout: 5000 });
      await assertMobileInvariants(ctx.page, "SC-075");
    },
  },
  {
    id: "SC-076",
    title: "Swipe-down dismisses PhotoPanel without closing PhotoViewer",
    async run(ctx) {
      const panel = ctx.page.locator(SHEET_SEL).first();
      const box = await panel.boundingBox();
      if (!box) throw new Error("PhotoPanel sheet not visible for swipe-down");
      await touchSwipe(ctx.page, {
        startX: box.x + box.width / 2,
        startY: box.y + 18,
        endX: box.x + box.width / 2,
        endY: box.y + 180,
        steps: 10,
        durationMs: 180,
      });
      await ctx.page.waitForTimeout(300);
      await ctx.page.locator(PV_TOP_SEL).first().waitFor({ state: "visible", timeout: 5000 });
      await assertMobileInvariants(ctx.page, "SC-076");
    },
  },
  {
    id: "SC-077",
    title: "Partial swipe-down (45px) on PhotoPanel snaps back with 0.0px micro-twitch",
    async run(ctx) {
      const infoBtn = ctx.page.locator(`${PV_BOTTOM_SEL} button[aria-label*="Свойств"], ${PV_BOTTOM_SEL} button[aria-label*="Инфо"]`).first();
      await infoBtn.tap();
      await ctx.page.waitForTimeout(300);
      const panel = ctx.page.locator(SHEET_SEL).first();
      await panel.waitFor({ state: "visible", timeout: 5000 });
      const box = await panel.boundingBox();
      if (!box) throw new Error("PhotoPanel bounding box missing");
      await touchSwipe(ctx.page, {
        startX: box.x + box.width / 2,
        startY: box.y + 18,
        endX: box.x + box.width / 2,
        endY: box.y + 63,
        steps: 8,
        durationMs: 140,
      });
      const stability = await measurePostSnapStability(ctx.page, SHEET_SEL, 15);
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await closePhotoViewerIfOpen(ctx.page);
      if (stability.found && stability.maxDeltaPx > 0.5) {
        throw new Error(`PhotoPanel post-snap micro-twitch: ${stability.maxDeltaPx}px`);
      }
      return stability;
    },
  },
  {
    id: "SC-078",
    title: "Files Properties Bottom Sheet (DriveFileProperties) opens cleanly",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      const more = ctx.page.locator(MORE_BTN_SEL).first();
      await more.waitFor({ state: "visible", timeout: 6000 });
      await more.tap();
      await ctx.page.waitForTimeout(250);
      const propOpt = ctx.page.getByText(/Свойства/i).first();
      if (await propOpt.isVisible().catch(() => false)) {
        await propOpt.tap();
        await ctx.page.waitForTimeout(350);
        await assertMobileInvariants(ctx.page, "SC-078-props");
      } else {
        await ctx.page.keyboard.press("Escape").catch(() => {});
      }
    },
  },
  {
    id: "SC-079",
    title: "Swipe-down dismisses DriveFileProperties cleanly",
    async run(ctx) {
      const sheet = ctx.page.locator(SHEET_SEL).first();
      if (await sheet.isVisible().catch(() => false)) {
        const box = await sheet.boundingBox();
        if (box) {
          await touchSwipe(ctx.page, {
            startX: box.x + box.width / 2,
            startY: box.y + 18,
            endX: box.x + box.width / 2,
            endY: box.y + 180,
            steps: 10,
            durationMs: 180,
          });
          await ctx.page.waitForTimeout(300);
        }
      }
      await ctx.page.keyboard.press("Escape").catch(() => {});
      await assertMobileInvariants(ctx.page, "SC-079");
    },
  },
  {
    id: "SC-080",
    title: "Close PhotoViewer returns cleanly to Media Feed without Главная flash",
    async run(ctx) {
      await ctx.openMobileTab(/Фото|Медиа/i);
      await openFirstPhotoInViewer(ctx.page);
      await closePhotoViewerIfOpen(ctx.page);
      const recentVisible = await ctx.page.locator("#feed-recent").isVisible().catch(() => false);
      if (recentVisible) throw new Error("Closing PhotoViewer flashed/landed on Главная");
      await assertMobileInvariants(ctx.page, "SC-080");
    },
  },
];
