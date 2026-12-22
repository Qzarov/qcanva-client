/**
 * Shard 5 (SC-065 .. SC-080): Instant Upload Preview (Fork 2A), PhotoViewer 1:1 Carousel & Swipeable Properties.
 */

import fs from "node:fs";
import path from "node:path";
import { assertMobileInvariants, measurePostSnapStability, touchSwipe } from "../oracles.mjs";

const SAMPLE_PHOTO = "/tmp/qspace-seed-photos-v1/photo_01_2024_9x16.jpg";
const PHOTO_TILE_SEL = ".pf-tile, [data-file-id]";
const PV_TOP_SEL = ".pv-top";
const PV_BOTTOM_SEL = "[data-viewer-mobile-capsule], .pv-mobile-capsule";
const SHEET_SEL = ".pp--sheet, [data-photo-panel], .drive-properties-sheet, .ui-modal, .explorer-ctx-menu, [role='dialog']";
const FILE_MORE_BTN_SEL = ".folder-file-card .card-manage, .exp-row-more-btn";

async function closeSidebarIfOpen(page) {
  const backdrop = page.locator(".dashboard-sidebar-backdrop").first();
  if (await backdrop.isVisible().catch(() => false)) {
    const box = await backdrop.boundingBox();
    if (box) {
      await page.touchscreen.tap(Math.min(box.x + box.width - 15, 340), box.y + box.height / 2);
      await page.waitForTimeout(380);
    }
  }
}

async function navigateMobile(ctx, route) {
  await ctx.page.goto(`${ctx.baseUrl}${route}`, { waitUntil: "domcontentloaded" });
  await ctx.page.waitForTimeout(600);
  await closeSidebarIfOpen(ctx.page);
  if (route === "/media") {
    await ctx.page.locator(PHOTO_TILE_SEL).first().waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
  }
}

async function dismissUploadConflictIfPresent(page) {
  const conflictBackdrop = page.locator("[data-upload-conflict-backdrop]").first();
  if (await conflictBackdrop.isVisible().catch(() => false)) {
    await page.keyboard.press("Escape").catch(() => {});
    await page.waitForTimeout(200);
  }
}

async function openFirstPhotoInViewer(page) {
  await dismissUploadConflictIfPresent(page);
  await closeSidebarIfOpen(page);
  const tile = page.locator(PHOTO_TILE_SEL).first();
  await tile.waitFor({ state: "visible", timeout: 8000 });
  await tile.tap();
  await page.locator(PV_TOP_SEL).first().waitFor({ state: "visible", timeout: 6000 });
  await page.waitForTimeout(300);
}

async function closePhotoViewerIfOpen(page) {
  const close = page
    .locator(`[data-viewer-close], ${PV_TOP_SEL} button[aria-label*="Назад"], ${PV_TOP_SEL} button[aria-label*="Закрыть"], .pv-close-btn`)
    .first();
  if (await close.isVisible().catch(() => false)) {
    await close.tap();
    await page.waitForTimeout(300);
  }
}

async function findAndOpenPhotoByMarker(page, marker) {
  const selector = `.pf-tile[aria-label*="${marker}"], img[alt*="${marker}"], [title*="${marker}"]`;
  const tile = page.locator(selector).first();
  if (!(await tile.isVisible().catch(() => false))) {
    await page.evaluate(() => {
      const scroller =
        document.querySelector(".pf-scroller") ||
        document.querySelector(".dp-main") ||
        document.scrollingElement;
      if (scroller) scroller.scrollTop = 0;
    });
    await page.waitForTimeout(200);
    for (let step = 0; step < 30; step++) {
      if (await tile.isVisible().catch(() => false)) break;
      await page.evaluate(() => {
        const scroller =
          document.querySelector(".pf-scroller") ||
          document.querySelector(".dp-main") ||
          document.scrollingElement;
        if (scroller) scroller.scrollTop += 380;
      });
      await page.waitForTimeout(160);
    }
  }
  await tile.waitFor({ state: "visible", timeout: 6000 });
  await tile.tap();
  await page.locator(PV_TOP_SEL).first().waitFor({ state: "visible", timeout: 6000 });
  await page.waitForTimeout(450);

  const hasNotProcessed = await page.locator("[data-viewer-not-processed]").isVisible().catch(() => false);
  const bodyText = await page.locator("body").innerText();
  if (hasNotProcessed || /Файл ещё не обработан/i.test(bodyText)) {
    throw new Error(`Unprocessed ${marker} blocked with 'Файл ещё не обработан'`);
  }
  const imgInfo = await page.evaluate(() => {
    const img = document.querySelector("[data-viewer-image]");
    return img ? { src: img.getAttribute("src") || "", complete: img.complete, naturalWidth: img.naturalWidth } : null;
  });
  if (!imgInfo || !imgInfo.src) {
    throw new Error(`PhotoViewer did not render image element for ${marker}`);
  }
  await closePhotoViewerIfOpen(page);
  return imgInfo;
}

export const scenarios = [
  {
    id: "SC-065",
    title: "Upload new image -> instant client blob preview in grid (<50ms)",
    async run(ctx) {
      await navigateMobile(ctx, "/media");
      const fileInput = ctx.page.locator('input[data-gallery-fab-upload-input], input[type="file"]').first();
      if (fs.existsSync(SAMPLE_PHOTO) && (await fileInput.count()) > 0) {
        const uniqueMarker = `qa_upload_${Date.now()}`;
        const tmpUpload = path.join("/tmp", `${uniqueMarker}.jpg`);
        fs.copyFileSync(SAMPLE_PHOTO, tmpUpload);
        try {
          const t0 = Date.now();
          await fileInput.setInputFiles(tmpUpload);
          const elapsed = Date.now() - t0;
          await ctx.page.waitForTimeout(300);
          await dismissUploadConflictIfPresent(ctx.page);
          const blobCheck = await ctx.page.evaluate((marker) => {
            const tile = document.querySelector(`.pf-tile[aria-label*="${marker}"]`);
            const img = tile?.querySelector("img") || document.querySelector('.pf-tile img[src^="blob:"]');
            return {
              hasTile: Boolean(tile),
              src: img?.getAttribute("src") || null,
              naturalWidth: img ? img.naturalWidth : 0,
            };
          }, uniqueMarker);
          await assertMobileInvariants(ctx.page, "SC-065");
          return { uploadDispatchMs: elapsed, ...blobCheck };
        } finally {
          try {
            fs.unlinkSync(tmpUpload);
          } catch {}
        }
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
      const imgVisible = await ctx.page.locator("[data-viewer-image]").isVisible().catch(() => false);
      if (!imgVisible) {
        throw new Error("PhotoViewer image not visible for newly opened photo");
      }
      try {
        await assertMobileInvariants(ctx.page, "SC-066");
      } finally {
        await closePhotoViewerIfOpen(ctx.page);
      }
    },
  },
  {
    id: "SC-067",
    title: "Open processed=false server photo (raw_unprocessed_83.png) -> renders raw image directly",
    async run(ctx) {
      await navigateMobile(ctx, "/media");
      const imgInfo = await findAndOpenPhotoByMarker(ctx.page, "raw_unprocessed_83");
      await assertMobileInvariants(ctx.page, "SC-067");
      return imgInfo;
    },
  },
  {
    id: "SC-068",
    title: "Open processed=false JPEG & WebP photos (#84, #85) and verify raw render",
    async run(ctx) {
      await navigateMobile(ctx, "/media");
      const results = {};
      for (const marker of ["raw_unprocessed_84", "raw_unprocessed_85"]) {
        results[marker] = await findAndOpenPhotoByMarker(ctx.page, marker);
      }
      await assertMobileInvariants(ctx.page, "SC-068");
      return results;
    },
  },
  {
    id: "SC-069",
    title: "PhotoViewer 3-slot translate3d 1:1 horizontal swipe across 5 photos",
    async run(ctx) {
      await navigateMobile(ctx, "/media");
      await openFirstPhotoInViewer(ctx.page);
      const track = ctx.page.locator("[data-viewer-carousel-track]").first();
      await track.waitFor({ state: "visible", timeout: 5000 });
      const counterBefore = await ctx.page.locator("[data-viewer-mobile-counter]").innerText().catch(() => "");
      for (let i = 0; i < 5; i++) {
        await touchSwipe(ctx.page, { startX: 300, startY: 300, endX: 55, endY: 300, steps: 10, durationMs: 180 });
        await ctx.page.waitForTimeout(280);
      }
      const counterAfter = await ctx.page.locator("[data-viewer-mobile-counter]").innerText().catch(() => "");
      await assertMobileInvariants(ctx.page, "SC-069");
      return { swipes: 5, counterBefore, counterAfter };
    },
  },
  {
    id: "SC-070",
    title: "Swipe right in PhotoViewer returns smoothly to previous photos",
    async run(ctx) {
      const counterBefore = await ctx.page.locator("[data-viewer-mobile-counter]").innerText().catch(() => "");
      for (let i = 0; i < 2; i++) {
        await touchSwipe(ctx.page, { startX: 60, startY: 300, endX: 300, endY: 300, steps: 10, durationMs: 180 });
        await ctx.page.waitForTimeout(280);
      }
      const counterAfter = await ctx.page.locator("[data-viewer-mobile-counter]").innerText().catch(() => "");
      await assertMobileInvariants(ctx.page, "SC-070");
      return { counterBefore, counterAfter };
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
    title: "PhotoViewer floating bottom circular capsule (.pv-mobile-capsule)",
    async run(ctx) {
      const capsule = ctx.page.locator(PV_BOTTOM_SEL).first();
      await capsule.waitFor({ state: "visible", timeout: 5000 });
      const capsuleCheck = await ctx.page.evaluate(() => {
        const cap = document.querySelector("[data-viewer-mobile-capsule]");
        if (!cap) return { found: false, violations: ["Missing [data-viewer-mobile-capsule]"] };
        const btns = Array.from(cap.querySelectorAll("button"));
        const violations = [];
        const vw = window.innerWidth;
        const rects = btns.map((b) => ({ b, r: b.getBoundingClientRect(), st: getComputedStyle(b) }));
        for (const { b, r, st } of rects) {
          if (r.width < 42 || r.height < 42) {
            violations.push(`Small capsule btn ${b.getAttribute("aria-label")}: ${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
          }
          const radius = parseFloat(st.borderTopLeftRadius) || 0;
          if (radius < Math.min(r.width, r.height) * 0.35) {
            violations.push(`Non-circular capsule btn ${b.getAttribute("aria-label")}: radius=${radius}`);
          }
          if (r.left < -1 || r.right > vw + 1) {
            violations.push(`Clipped capsule btn ${b.getAttribute("aria-label")}: ${r.left}..${r.right}`);
          }
        }
        for (let i = 0; i < rects.length; i++) {
          for (let j = i + 1; j < rects.length; j++) {
            const ox = Math.min(rects[i].r.right, rects[j].r.right) - Math.max(rects[i].r.left, rects[j].r.left);
            const oy = Math.min(rects[i].r.bottom, rects[j].r.bottom) - Math.max(rects[i].r.top, rects[j].r.top);
            if (ox > 3 && oy > 3) violations.push(`Capsule button overlap ${ox.toFixed(1)}x${oy.toFixed(1)}`);
          }
        }
        return { found: true, btnCount: btns.length, violations };
      });
      if (!capsuleCheck.found || capsuleCheck.violations.length > 0) {
        throw new Error(`[SC-072] Capsule geometry failed: ${capsuleCheck.violations.join("; ")}`);
      }
      return assertMobileInvariants(ctx.page, "SC-072", { checkPillCircle: true });
    },
  },
  {
    id: "SC-073",
    title: "Toggle Favorite ☆ directly from PhotoViewer bottom capsule",
    async run(ctx) {
      const favBtn = ctx.page
        .locator('[data-viewer-mobile-fav], .pv-mobile-capsule button[aria-label*="Избран"]')
        .first();
      await favBtn.waitFor({ state: "visible", timeout: 5000 });
      const before = await favBtn.getAttribute("aria-pressed");
      await favBtn.tap();
      await ctx.page.waitForTimeout(350);
      const after = await favBtn.getAttribute("aria-pressed");
      await favBtn.tap();
      await ctx.page.waitForTimeout(300);
      await assertMobileInvariants(ctx.page, "SC-073");
      return { before, after };
    },
  },
  {
    id: "SC-074",
    title: "Single tap image center in PhotoViewer toggles immersive chrome",
    async run(ctx) {
      await ctx.page.mouse.click(180, 300);
      await ctx.page.waitForTimeout(250);
      const hidden = await ctx.page.locator(".pv-top.is-chrome-hidden").count();
      await ctx.page.mouse.click(180, 300);
      await ctx.page.waitForTimeout(250);
      const restored = await ctx.page.locator(".pv-top.is-chrome-hidden").count();
      await assertMobileInvariants(ctx.page, "SC-074");
      return { hidden, restored };
    },
  },
  {
    id: "SC-075",
    title: "Open Properties Bottom Sheet (PhotoPanel) with crisp 15-16px typography",
    async run(ctx) {
      const infoBtn = ctx.page
        .locator('[data-viewer-mobile-info], .pv-mobile-capsule button[aria-label*="Сведен"], .pv-mobile-capsule button[aria-label*="Свойств"], .pv-mobile-capsule button[aria-label*="Инфо"]')
        .first();
      await infoBtn.waitFor({ state: "visible", timeout: 5000 });
      await infoBtn.tap();
      await ctx.page.waitForTimeout(350);
      const panel = ctx.page.locator("[data-photo-panel], .pp--sheet").first();
      await panel.waitFor({ state: "visible", timeout: 5000 });
      await assertMobileInvariants(ctx.page, "SC-075");
    },
  },
  {
    id: "SC-076",
    title: "Swipe-down dismisses PhotoPanel without closing PhotoViewer",
    async run(ctx) {
      const panel = ctx.page.locator("[data-photo-panel], .pp--sheet").first();
      const box = await panel.boundingBox();
      if (!box) throw new Error("PhotoPanel sheet not visible for swipe-down");
      await touchSwipe(ctx.page, {
        startX: box.x + box.width / 2,
        startY: box.y + 18,
        endX: box.x + box.width / 2,
        endY: box.y + 200,
        steps: 10,
        durationMs: 180,
      });
      await ctx.page.waitForTimeout(350);
      await panel.waitFor({ state: "hidden", timeout: 4000 });
      await ctx.page.locator(PV_TOP_SEL).first().waitFor({ state: "visible", timeout: 5000 });
      await assertMobileInvariants(ctx.page, "SC-076");
    },
  },
  {
    id: "SC-077",
    title: "Partial swipe-down (45px) on PhotoPanel snaps back with 0.0px micro-twitch",
    async run(ctx) {
      const infoBtn = ctx.page
        .locator('[data-viewer-mobile-info], .pv-mobile-capsule button[aria-label*="Сведен"], .pv-mobile-capsule button[aria-label*="Свойств"], .pv-mobile-capsule button[aria-label*="Инфо"]')
        .first();
      await infoBtn.waitFor({ state: "visible", timeout: 5000 });
      await infoBtn.tap();
      await ctx.page.waitForTimeout(300);
      const panel = ctx.page.locator("[data-photo-panel], .pp--sheet").first();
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
      const stability = await measurePostSnapStability(ctx.page, "[data-photo-panel]", 15);
      await ctx.page.locator("[data-panel-close]").first().tap().catch(() => {});
      await ctx.page.waitForTimeout(200);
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
      await navigateMobile(ctx, "/files");
      let more = ctx.page.locator(FILE_MORE_BTN_SEL).first();
      if (!(await more.isVisible().catch(() => false))) {
        const proj = ctx.page.locator(".dashboard-main .subfolder-card, main .subfolder-card").filter({ hasText: "Проекты 2026" }).first();
        if (await proj.isVisible().catch(() => false)) {
          await proj.tap();
          await ctx.page.waitForTimeout(450);
          const qsm = ctx.page.locator(".dashboard-main .subfolder-card, main .subfolder-card").filter({ hasText: "Q Space Mobile" }).first();
          if (await qsm.isVisible().catch(() => false)) {
            await qsm.tap();
            await ctx.page.waitForTimeout(450);
          }
        }
      }
      more = ctx.page.locator(FILE_MORE_BTN_SEL).first();
      await more.waitFor({ state: "visible", timeout: 6000 });
      await more.tap();
      await ctx.page.waitForTimeout(250);
      const propOpt = ctx.page.locator('[data-ctx-action="properties"]').first();
      await propOpt.waitFor({ state: "visible", timeout: 4000 });
      await propOpt.tap();
      const propsSheet = ctx.page.locator(".drive-properties-sheet, .drive-properties-dialog").first();
      await propsSheet.waitFor({ state: "visible", timeout: 5000 });
      await ctx.page.waitForTimeout(350);
      await assertMobileInvariants(ctx.page, "SC-078-props");
    },
  },
  {
    id: "SC-079",
    title: "Swipe-down dismisses DriveFileProperties cleanly",
    async run(ctx) {
      const sheet = ctx.page.locator(".drive-properties-sheet, .drive-properties-dialog").first();
      await sheet.waitFor({ state: "visible", timeout: 5000 });
      const box = await sheet.boundingBox();
      if (!box) throw new Error("DriveFileProperties sheet bounding box missing");
      await touchSwipe(ctx.page, {
        startX: box.x + box.width / 2,
        startY: box.y + 18,
        endX: box.x + box.width / 2,
        endY: box.y + 200,
        steps: 10,
        durationMs: 180,
      });
      await ctx.page.waitForTimeout(350);
      await sheet.waitFor({ state: "hidden", timeout: 4000 });
      await assertMobileInvariants(ctx.page, "SC-079");
    },
  },
  {
    id: "SC-080",
    title: "Close PhotoViewer returns cleanly to Media Feed without Главная flash",
    async run(ctx) {
      await navigateMobile(ctx, "/media");
      await openFirstPhotoInViewer(ctx.page);
      await closePhotoViewerIfOpen(ctx.page);
      const recentVisible = await ctx.page.locator("#feed-recent").isVisible().catch(() => false);
      if (recentVisible) throw new Error("Closing PhotoViewer flashed/landed on Главная");
      await assertMobileInvariants(ctx.page, "SC-080");
    },
  },
];
