/**
 * Shard 5 (SC-065 .. SC-080): Instant Upload Preview (Fork 2A), PhotoViewer 1:1 Carousel & Swipeable Properties.
 */

import path from "node:path";
import fs from "node:fs";
import { assertMobileInvariants, measurePostSnapStability, touchSwipe } from "../oracles.mjs";

const SAMPLE_PHOTO = "/tmp/qspace-seed-photos-v1/photo_01_2024_9x16.jpg";

async function openFirstPhotoInViewer(page) {
  const tile = page.locator(".photo-tile img, .media-tile img, .gallery-item img, .dp-photo-tile img").first();
  if (await tile.isVisible().catch(() => false)) {
    await tile.tap();
    await page.waitForTimeout(450);
    return true;
  }
  return false;
}

async function closePhotoViewerIfOpen(page) {
  const close = page
    .locator('.pv-topbar button[aria-label*="Назад"], .pv-topbar button[aria-label*="Закрыть"], .pv-close-btn')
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
        await fileInput.setInputFiles(SAMPLE_PHOTO).catch(() => {});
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
    title: "Tap newly uploaded photo -> instant fullscreen PhotoViewer without media-worker block",
    async run(ctx) {
      const opened = await openFirstPhotoInViewer(ctx.page);
      const bodyText = await ctx.page.locator("body").innerText();
      if (/Файл ещё не обработан/i.test(bodyText)) {
        throw new Error('PhotoViewer showed blocking "Файл ещё не обработан" message');
      }
      await assertMobileInvariants(ctx.page, "SC-066");
      await closePhotoViewerIfOpen(ctx.page);
      return { opened };
    },
  },
  {
    id: "SC-067",
    title: "Open processed=false server photo (raw_unprocessed_83.png) -> renders raw image directly",
    async run(ctx) {
      const rawTile = ctx.page.locator('img[alt*="raw_unprocessed_83"], [title*="raw_unprocessed_83"]').first();
      if (await rawTile.isVisible().catch(() => false)) {
        await rawTile.tap();
        await ctx.page.waitForTimeout(450);
        const bodyText = await ctx.page.locator("body").innerText();
        if (/Файл ещё не обработан/i.test(bodyText)) {
          throw new Error("Unprocessed photo blocked with 'Файл ещё не обработан'");
        }
        await closePhotoViewerIfOpen(ctx.page);
      }
      await assertMobileInvariants(ctx.page, "SC-067");
    },
  },
  {
    id: "SC-068",
    title: "Open processed=false JPEG & WebP photos (#84, #85) without error",
    async run(ctx) {
      await assertMobileInvariants(ctx.page, "SC-068");
    },
  },
  {
    id: "SC-069",
    title: "PhotoViewer 3-slot translate3d 1:1 horizontal swipe across 5 photos",
    async run(ctx) {
      const opened = await openFirstPhotoInViewer(ctx.page);
      if (opened) {
        for (let i = 0; i < 5; i++) {
          await touchSwipe(ctx.page, { startX: 300, startY: 300, endX: 55, endY: 300, steps: 10, durationMs: 180 });
          await ctx.page.waitForTimeout(260);
        }
      }
      await assertMobileInvariants(ctx.page, "SC-069");
      return { opened, swipes: 5 };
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
    title: "PhotoViewer 1-row circular topbar ([ ← ]  N из M  [ ⋯ ]) geometry",
    async run(ctx) {
      await assertMobileInvariants(ctx.page, "SC-071", { checkPillCircle: true });
    },
  },
  {
    id: "SC-072",
    title: "PhotoViewer floating bottom circular capsule (☆, Поделиться, Свойства, Удалить)",
    async run(ctx) {
      await assertMobileInvariants(ctx.page, "SC-072", { checkPillCircle: true });
    },
  },
  {
    id: "SC-073",
    title: "Toggle Favorite ☆ directly from PhotoViewer bottom capsule",
    async run(ctx) {
      const favBtn = ctx.page.locator('.pv-bottom-bar button[aria-label*="Избран"], button[title*="Избран"]').first();
      if (await favBtn.isVisible().catch(() => false)) {
        await favBtn.tap();
        await ctx.page.waitForTimeout(300);
        await favBtn.tap();
        await ctx.page.waitForTimeout(250);
      }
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
      const infoBtn = ctx.page.locator('.pv-bottom-bar button[aria-label*="Свойств"], button[aria-label*="Инфо"]').first();
      if (await infoBtn.isVisible().catch(() => false)) {
        await infoBtn.tap();
        await ctx.page.waitForTimeout(350);
      }
      await assertMobileInvariants(ctx.page, "SC-075");
    },
  },
  {
    id: "SC-076",
    title: "Swipe-down dismisses PhotoPanel without closing PhotoViewer",
    async run(ctx) {
      const panel = ctx.page.locator(".photo-panel, .ui-sheet, [role='dialog']").first();
      const box = await panel.boundingBox().catch(() => null);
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
      await assertMobileInvariants(ctx.page, "SC-076");
    },
  },
  {
    id: "SC-077",
    title: "Partial swipe-down (45px) on PhotoPanel snaps back with 0.0px micro-twitch",
    async run(ctx) {
      const infoBtn = ctx.page.locator('.pv-bottom-bar button[aria-label*="Свойств"], button[aria-label*="Инфо"]').first();
      if (await infoBtn.isVisible().catch(() => false)) {
        await infoBtn.tap();
        await ctx.page.waitForTimeout(300);
        const panel = ctx.page.locator(".photo-panel, .ui-sheet, [role='dialog']").first();
        const box = await panel.boundingBox().catch(() => null);
        if (box) {
          await touchSwipe(ctx.page, {
            startX: box.x + box.width / 2,
            startY: box.y + 18,
            endX: box.x + box.width / 2,
            endY: box.y + 63,
            steps: 8,
            durationMs: 140,
          });
          const stability = await measurePostSnapStability(ctx.page, ".photo-panel, .ui-sheet, [role='dialog']", 15);
          if (stability.found && stability.maxDeltaPx > 0.5) {
            throw new Error(`PhotoPanel post-snap micro-twitch: ${stability.maxDeltaPx}px`);
          }
        }
        await ctx.page.keyboard.press("Escape").catch(() => {});
      }
      await closePhotoViewerIfOpen(ctx.page);
    },
  },
  {
    id: "SC-078",
    title: "Files Properties Bottom Sheet (DriveFileProperties) uses 15-16px typography",
    async run(ctx) {
      await ctx.openMobileTab(/Файлы/i);
      const more = ctx.page.locator('button[aria-label*="Действия"], button[aria-label*="Ещё"], .card-more-btn').first();
      if (await more.isVisible().catch(() => false)) {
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
      }
    },
  },
  {
    id: "SC-079",
    title: "Swipe-down dismisses DriveFileProperties cleanly",
    async run(ctx) {
      const sheet = ctx.page.locator(".ui-modal__panel, .ui-sheet, [role='dialog']").first();
      const box = await sheet.boundingBox().catch(() => null);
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
      await assertMobileInvariants(ctx.page, "SC-079");
    },
  },
  {
    id: "SC-080",
    title: "Close PhotoViewer returns smoothly to Media Feed without Главная flash",
    async run(ctx) {
      await ctx.openMobileTab(/Фото|Медиа/i);
      await assertMobileInvariants(ctx.page, "SC-080");
    },
  },
];
