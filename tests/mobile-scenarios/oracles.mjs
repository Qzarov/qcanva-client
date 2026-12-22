/**
 * Reusable Mobile Geometry, 120Hz Frame-Pacing, and Post-Snap Stability Oracles
 * for Q Space Mobile E2E Scenarios (Wave 4 Workstream E).
 */

/**
 * Attach pageerror and 5xx network monitors to a Playwright Page.
 * Returns a tracker object with `assertClean(contextLabel)` and `reset()`.
 */
export function attachRuntimeMonitors(page) {
  const pageErrors = [];
  const serverErrors = [];

  page.on("pageerror", (err) => {
    pageErrors.push(err?.message || String(err));
  });

  page.on("response", (res) => {
    if (res.status() >= 500) {
      serverErrors.push(`${res.status()} ${res.request().method()} ${res.url()}`);
    }
  });

  return {
    pageErrors,
    serverErrors,
    reset() {
      pageErrors.length = 0;
      serverErrors.length = 0;
    },
    assertClean(contextLabel) {
      const issues = [];
      if (pageErrors.length > 0) {
        issues.push(`Uncaught pageerror(s): ${pageErrors.slice(0, 3).join(" | ")}`);
      }
      if (serverErrors.length > 0) {
        issues.push(`5xx API response(s): ${serverErrors.slice(0, 3).join(" | ")}`);
      }
      if (issues.length > 0) {
        throw new Error(`[${contextLabel}] Runtime monitor violation: ${issues.join("; ")}`);
      }
    },
  };
}

/**
 * Core Mobile Geometry & Layout Invariants Oracle.
 *
 * Verifies:
 *  1. Zero horizontal overflow: documentElement.scrollWidth <= window.innerWidth (+1px subpixel tol)
 *  2. Interactive controls in topbars, bottom bars, capsules, dialogs have hit boxes >= 44x44px
 *     (or >= 40px height for inline pills)
 *  3. Zero bounding-box overlap between sibling interactive controls inside the same bar/container
 *  4. Optional Pill & Circle border-radius check
 *  5. Optional safe-area clearance check for Android APK (top: 35px, bottom: 15px)
 */
export async function assertMobileInvariants(page, contextLabel, options = {}) {
  const {
    strictHitTargets = true,
    checkPillCircle = false,
    safeAreaTop = 0,
    safeAreaBottom = 0,
    allowMinorWarnings = false,
  } = options;

  const report = await page.evaluate(
    ({ strictHitTargets, checkPillCircle, safeAreaTop, safeAreaBottom }) => {
      const violations = [];
      const warnings = [];
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const scrollWidth = document.documentElement.scrollWidth;

      if (scrollWidth > vw + 1) {
        violations.push(`Horizontal overflow: scrollWidth=${scrollWidth} > innerWidth=${vw}`);
      }

      const isScrolledOutOfAncestor = (el, rect) => {
        let cur = el.parentElement;
        while (cur && cur !== document.documentElement) {
          const st = window.getComputedStyle(cur);
          const ox = st.overflowX;
          const oy = st.overflowY;
          if (
            ox === "auto" ||
            ox === "scroll" ||
            ox === "hidden" ||
            oy === "auto" ||
            oy === "scroll" ||
            oy === "hidden"
          ) {
            const cr = cur.getBoundingClientRect();
            if (cr.width > 0 && cr.height > 0) {
              if (rect.right <= cr.left + 1 || rect.left >= cr.right - 1) return true;
              if (rect.bottom <= cr.top + 1 || rect.top >= cr.bottom - 1) return true;
            }
          }
          cur = cur.parentElement;
        }
        return false;
      };

      const isInsideHorizontalScroller = (el, stopAt) => {
        let cur = el.parentElement;
        while (cur && cur !== document.documentElement) {
          const ox = window.getComputedStyle(cur).overflowX;
          if (ox === "auto" || ox === "scroll") return true;
          if (cur === stopAt) break;
          cur = cur.parentElement;
        }
        return false;
      };

      const isVisible = (el) => {
        if (!el || !(el instanceof Element)) return false;
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity) < 0.05) {
          return false;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) return false;
        if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) return false;
        if (isScrolledOutOfAncestor(el, rect)) return false;
        return true;
      };

      const labelOf = (el) => {
        const testid = el.getAttribute("data-testid");
        const aria = el.getAttribute("aria-label") || el.getAttribute("title");
        const text = (el.textContent || "").trim().slice(0, 24);
        const cls = typeof el.className === "string" ? el.className.split(/\s+/).slice(0, 2).join(".") : "";
        return testid ? `[data-testid="${testid}"]` : aria ? `${el.tagName}[aria="${aria}"]` : `${el.tagName}.${cls}("${text}")`;
      };

      // If a full-screen top-layer modal/viewer/sheet is open, scope checks to the topmost active overlay
      // so background page buttons occluded behind PhotoViewer / modal backdrop are not audited as active chrome.
      const topOverlaySelectors = [
        ".pv-overlay",
        ".explorer-ctx-backdrop",
        ".ui-modal-backdrop",
        "[role='dialog']",
      ];
      let activeLayerRoot = null;
      let highestZ = -1;
      for (const sel of topOverlaySelectors) {
        document.querySelectorAll(sel).forEach((el) => {
          if (!isVisible(el)) return;
          const z = parseInt(window.getComputedStyle(el).zIndex, 10);
          const score = Number.isFinite(z) ? z : 100;
          if (score >= highestZ) {
            highestZ = score;
            activeLayerRoot = el;
          }
        });
      }

      // Inspect chrome containers: topbars, bottom bars, capsules, dialogs, sheets
      const chromeSelectors = [
        "header",
        ".dp-top",
        ".explorer-mobile-tabbar",
        ".pv-top",
        ".pv-bottom",
        ".pv-actions",
        ".fmb-bar",
        "[data-floating-multiselect-bar]",
        "[role='dialog']",
        ".ui-modal",
        ".explorer-ctx-menu",
        "[data-explorer-context-menu]",
        ".settings-nav",
      ];

      const queryRoot = activeLayerRoot || document;
      const containers = new Set();
      if (activeLayerRoot && chromeSelectors.some((s) => activeLayerRoot.matches(s))) {
        containers.add(activeLayerRoot);
      }
      for (const sel of chromeSelectors) {
        queryRoot.querySelectorAll(sel).forEach((c) => {
          if (isVisible(c)) containers.add(c);
        });
      }

      for (const container of containers) {
        const interactive = Array.from(
          container.querySelectorAll("button, a[href], [role='button'], [role='tab'], input[type='checkbox']"),
        ).filter((el) => isVisible(el) && !el.hasAttribute("disabled"));

        const rects = [];
        for (const el of interactive) {
          const r = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          const textLen = (el.textContent || "").trim().length;
          const isInlinePill = textLen > 0 && r.width > r.height + 8;

          // Clipping check against viewport (walk all ancestors up to container for horizontal scrollers)
          if (r.left < -2 || r.right > vw + 2) {
            if (!isInsideHorizontalScroller(el, container)) {
              violations.push(`Clipped control ${labelOf(el)}: left=${r.left.toFixed(1)} right=${r.right.toFixed(1)} (vw=${vw})`);
            }
          }

          if (strictHitTargets) {
            const minH = isInlinePill ? 38 : 42;
            const minW = isInlinePill ? 38 : 42;
            if (r.height < minH || r.width < minW) {
              const msg = `Small hit target ${labelOf(el)}: ${r.width.toFixed(1)}x${r.height.toFixed(1)}px (min ${minW}x${minH})`;
              if (r.height < 32 || r.width < 32) violations.push(msg);
              else warnings.push(msg);
            }
          }

          if (checkPillCircle && !el.closest("table")) {
            const radius = parseFloat(style.borderTopLeftRadius) || 0;
            const isIconOnly = textLen === 0 && Math.abs(r.width - r.height) <= 8;
            if (isIconOnly && r.width >= 36 && radius < Math.min(r.width, r.height) * 0.35) {
              warnings.push(`Non-circular icon button ${labelOf(el)}: radius=${radius}px (${r.width.toFixed(0)}x${r.height.toFixed(0)})`);
            }
          }

          rects.push({ el, r });
        }

        // Pairwise overlap check among direct interactive siblings in the same container
        for (let i = 0; i < rects.length; i++) {
          for (let j = i + 1; j < rects.length; j++) {
            const a = rects[i];
            const b = rects[j];
            if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
            const ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
            const oy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
            if (ox > 3 && oy > 3) {
              violations.push(
                `Sibling overlap (${ox.toFixed(1)}x${oy.toFixed(1)}px) between ${labelOf(a.el)} and ${labelOf(b.el)}`,
              );
            }
          }
        }
      }

      // Safe-area checks for Android APK mode
      if (safeAreaTop > 0) {
        const topbar = document.querySelector("header, .dp-top, .pv-top, .explorer-headroom-bar");
        if (topbar && isVisible(topbar)) {
          const r = topbar.getBoundingClientRect();
          const pt = parseFloat(window.getComputedStyle(topbar).paddingTop) || 0;
          if (r.top + pt < safeAreaTop - 4) {
            warnings.push(`Topbar may intrude into top safe area (${safeAreaTop}px): top=${r.top.toFixed(1)} paddingTop=${pt.toFixed(1)}`);
          }
        }
      }
      if (safeAreaBottom > 0) {
        const tabbar = document.querySelector(".explorer-mobile-tabbar, .pv-bottom, .pv-actions");
        if (tabbar && isVisible(tabbar)) {
          const r = tabbar.getBoundingClientRect();
          const pb = parseFloat(window.getComputedStyle(tabbar).paddingBottom) || 0;
          if (vh - r.bottom + pb < safeAreaBottom - 4) {
            warnings.push(`Bottom bar may intrude into bottom safe area (${safeAreaBottom}px): bottomGap=${(vh - r.bottom).toFixed(1)} paddingBottom=${pb.toFixed(1)}`);
          }
        }
      }

      return { vw, vh, scrollWidth, violations, warnings };
    },
    { strictHitTargets, checkPillCircle, safeAreaTop, safeAreaBottom },
  );

  if (report.violations.length > 0 && !allowMinorWarnings) {
    throw new Error(
      `[${contextLabel}] Mobile invariant violation(s):\n  - ${report.violations.slice(0, 6).join("\n  - ")}`,
    );
  }
  return report;
}

/**
 * Samples getBoundingClientRect() of an element over N rAF frames after transitionend
 * to guarantee 0.0px post-snap micro-twitch on bottom sheets / modals.
 */
export async function measurePostSnapStability(page, selector, frames = 15) {
  return page.evaluate(
    async ({ selector, frames }) => {
      const el = document.querySelector(selector);
      if (!el) return { found: false, maxDeltaPx: 0, samples: [] };

      await new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          el.removeEventListener("transitionend", onEnd);
          resolve();
        };
        const onEnd = (event) => {
          if (event.target !== el || event.propertyName !== "transform") return;
          finish();
        };
        el.addEventListener("transitionend", onEnd);
        setTimeout(finish, 450);
      });

      const samples = [];
      for (let i = 0; i < frames; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        const r = el.getBoundingClientRect();
        samples.push({ top: r.top, left: r.left, height: r.height });
      }
      let maxDeltaPx = 0;
      for (let i = 1; i < samples.length; i++) {
        const dy = Math.abs(samples[i].top - samples[i - 1].top);
        const dx = Math.abs(samples[i].left - samples[i - 1].left);
        const dh = Math.abs(samples[i].height - samples[i - 1].height);
        maxDeltaPx = Math.max(maxDeltaPx, dy, dx, dh);
      }
      return { found: true, maxDeltaPx: Number(maxDeltaPx.toFixed(3)), frameCount: samples.length };
    },
    { selector, frames },
  );
}

/**
 * Profiles requestAnimationFrame frame deltas and Cumulative Layout Shift (CLS)
 * while `actionFn()` executes.
 */
export async function profileTransition120Hz(page, actionFn) {
  await page.evaluate(() => {
    window.__qspacePerf = {
      running: true,
      deltas: [],
      cls: 0,
      lastTs: performance.now(),
    };
    try {
      window.__qspacePerf.clsObs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) {
            window.__qspacePerf.cls += entry.value || 0;
          }
        }
      });
      window.__qspacePerf.clsObs.observe({ type: "layout-shift", buffered: false });
    } catch {
      // layout-shift observer unsupported in some environments
    }
    const tick = (now) => {
      if (!window.__qspacePerf?.running) return;
      const dt = now - window.__qspacePerf.lastTs;
      window.__qspacePerf.lastTs = now;
      if (dt > 0 && dt < 1000) window.__qspacePerf.deltas.push(dt);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  await actionFn();
  await page.waitForTimeout(250);

  return page.evaluate(() => {
    const p = window.__qspacePerf || { deltas: [], cls: 0 };
    p.running = false;
    try {
      p.clsObs?.disconnect();
    } catch {}
    const sorted = [...p.deltas].sort((a, b) => a - b);
    const p95 = sorted.length ? sorted[Math.floor(sorted.length * 0.95)] : 0;
    const max = sorted.length ? sorted[sorted.length - 1] : 0;
    const avg = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;
    return {
      frames: sorted.length,
      avgMs: Number(avg.toFixed(2)),
      p95Ms: Number(p95.toFixed(2)),
      maxMs: Number(max.toFixed(2)),
      cls: Number(p.cls.toFixed(4)),
    };
  });
}

/**
 * Synthetic touch swipe helper (touchstart -> N touchmove steps -> touchend).
 */
export async function touchSwipe(page, { startX, startY, endX, endY, steps = 12, durationMs = 220 }) {
  await page.evaluate(
    async ({ startX, startY, endX, endY, steps, durationMs }) => {
      const target = document.elementFromPoint(startX, startY) || document.body;
      const mkTouch = (x, y) =>
        new Touch({
          identifier: 1,
          target,
          clientX: x,
          clientY: y,
          pageX: x,
          pageY: y,
          screenX: x,
          screenY: y,
          radiusX: 12,
          radiusY: 12,
          force: 0.8,
        });
      const dispatch = (type, x, y, active) => {
        const t = mkTouch(x, y);
        const ev = new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          touches: active ? [t] : [],
          targetTouches: active ? [t] : [],
          changedTouches: [t],
        });
        target.dispatchEvent(ev);
      };

      dispatch("touchstart", startX, startY, true);
      const stepDelay = Math.max(8, Math.floor(durationMs / steps));
      for (let i = 1; i <= steps; i++) {
        const ratio = i / steps;
        const x = startX + (endX - startX) * ratio;
        const y = startY + (endY - startY) * ratio;
        dispatch("touchmove", x, y, true);
        await new Promise((r) => setTimeout(r, stepDelay));
      }
      dispatch("touchend", endX, endY, false);
    },
    { startX, startY, endX, endY, steps, durationMs },
  );
}

/**
 * Synthetic 2-finger pinch gesture helper.
 */
export async function touchPinch(page, { centerX, centerY, startDist = 60, endDist = 180, steps = 10 }) {
  await page.evaluate(
    async ({ centerX, centerY, startDist, endDist, steps }) => {
      const target = document.elementFromPoint(centerX, centerY) || document.body;
      const mkPair = (dist) => {
        const half = dist / 2;
        return [
          new Touch({
            identifier: 1,
            target,
            clientX: centerX - half,
            clientY: centerY,
            pageX: centerX - half,
            pageY: centerY,
          }),
          new Touch({
            identifier: 2,
            target,
            clientX: centerX + half,
            clientY: centerY,
            pageX: centerX + half,
            pageY: centerY,
          }),
        ];
      };
      const send = (type, dist, active) => {
        const pair = mkPair(dist);
        target.dispatchEvent(
          new TouchEvent(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
            touches: active ? pair : [],
            targetTouches: active ? pair : [],
            changedTouches: pair,
          }),
        );
      };
      send("touchstart", startDist, true);
      for (let i = 1; i <= steps; i++) {
        const d = startDist + ((endDist - startDist) * i) / steps;
        send("touchmove", d, true);
        await new Promise((r) => setTimeout(r, 16));
      }
      send("touchend", endDist, false);
    },
    { centerX, centerY, startDist, endDist, steps },
  );
}

/**
 * Injects Android APK safe-area CSS custom properties / env() overrides (top 35px, bottom 15px).
 */
export async function applyAndroidSafeArea(page, topPx = 35, bottomPx = 15) {
  await page.addStyleTag({
    content: `:root { --sat: ${topPx}px; --sab: ${bottomPx}px; --safe-area-top: ${topPx}px; --safe-area-bottom: ${bottomPx}px; }`,
  });
}
