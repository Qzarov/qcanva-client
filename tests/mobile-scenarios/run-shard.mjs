#!/usr/bin/env node
/**
 * RAM-Safe Mobile Scenario Shard Runner (Wave 4 Workstream E).
 *
 * CRITICAL LAPTOP RAM PROTECTION (31.5 GB RAM, 511 MB Swap):
 *  - Global concurrency semaphore in /tmp/qspace-scenario-locks/slot-1.lock & slot-2.lock
 *    (MAX 2 concurrent Chromium browsers across the entire host, with stale-PID reaping).
 *  - Checks /proc/meminfo MemAvailable >= 7000 MB before launching Chromium.
 *  - Launches Chromium with --js-flags=--max-old-space-size=1024 --disable-dev-shm-usage.
 *
 * Recommended invocation:
 *   systemd-run --user --scope -p MemoryMax=3G -p MemorySwapMax=0 \
 *     node tests/mobile-scenarios/run-shard.mjs --shard=1
 *
 * Flags:
 *   --shard=1..8          Shard number to execute (required)
 *   --dry-or-smoke        Run fast smoke subset (first 3 scenarios of shard)
 *   --only=SC-001,SC-005  Run only specific scenario IDs
 *   --base-url=URL        Frontend URL (default: http://127.0.0.1:8090)
 *   --hub-url=URL         Hub API URL (default: http://127.0.0.1:3190)
 *   --viewport=chrome|apk Viewport preset (chrome=360x617, apk=360x780+safe-area)
 *   --json-out=PATH       Optional JSON results output path
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { attachRuntimeMonitors, applyAndroidSafeArea } from "./oracles.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCK_DIR = "/tmp/qspace-scenario-locks";
const MAX_SLOTS = 2;
const MIN_MEM_AVAILABLE_MB = 7000;

const argv = process.argv.slice(2);
const getArg = (name, def = null) => {
  const prefix = `--${name}=`;
  const hit = argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : def;
};

const shardNum = Number(getArg("shard", "0"));
const isSmoke = argv.includes("--dry-or-smoke") || argv.includes("--smoke");
const onlyList = (getArg("only", "") || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const BASE_URL = (getArg("base-url", process.env.QSPACE_BASE_URL || "http://127.0.0.1:8090") || "").replace(/\/+$/, "");
const HUB_URL = (getArg("hub-url", process.env.QSPACE_HUB_URL || "http://127.0.0.1:3190") || "").replace(/\/+$/, "");
const viewportPreset = getArg("viewport", "chrome");
const jsonOut = getArg("json-out", null);

const QA_EMAIL = process.env.QSPACE_QA_EMAIL || "mobile.qa@local.test";
const QA_PASSWORD = process.env.QSPACE_QA_PASSWORD || "QSpaceMobileQa2026!";

if (!shardNum || shardNum < 1 || shardNum > 8) {
  console.error("Usage: node tests/mobile-scenarios/run-shard.mjs --shard=1..8 [--dry-or-smoke] [--only=SC-001]");
  process.exit(2);
}

// Guardrail: strictly refuse non-local targets
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(BASE_URL)) {
  console.error(`Refusing to target non-local BASE_URL: ${BASE_URL}`);
  process.exit(2);
}

// ---------------------------------------------------------------------------
// RAM & Concurrency Lock (MAX 2 Chromium instances host-wide)
// ---------------------------------------------------------------------------

function readMemAvailableMb() {
  try {
    const raw = fs.readFileSync("/proc/meminfo", "utf8");
    const m = raw.match(/^MemAvailable:\s+(\d+)\s+kB/m);
    if (m) return Math.floor(Number(m[1]) / 1024);
  } catch {
    // Non-linux fallback
  }
  return 16384;
}

function isPidAlive(pid) {
  if (!pid || Number.isNaN(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function acquireBrowserSlot() {
  fs.mkdirSync(LOCK_DIR, { recursive: true });
  const deadline = Date.now() + 10 * 60 * 1000; // 10 min max wait

  while (Date.now() < deadline) {
    const availMb = readMemAvailableMb();
    if (availMb < MIN_MEM_AVAILABLE_MB) {
      console.log(`[lock] Waiting for RAM: MemAvailable=${availMb}MB < ${MIN_MEM_AVAILABLE_MB}MB...`);
      await new Promise((r) => setTimeout(r, 2500 + Math.floor(Math.random() * 1000)));
      continue;
    }

    for (let slot = 1; slot <= MAX_SLOTS; slot++) {
      const lockPath = path.join(LOCK_DIR, `slot-${slot}.lock`);

      // Safe stale-lock reaping: require mtime age guard so a brand-new lock is NEVER reaped mid-claim
      if (fs.existsSync(lockPath)) {
        try {
          const st = fs.statSync(lockPath);
          const ageMs = Date.now() - st.mtimeMs;
          const content = fs.readFileSync(lockPath, "utf8").trim();
          const holderPid = Number(content.split(/\s+/)[0]);
          const pidMissing = !content || Number.isNaN(holderPid) || holderPid <= 0;
          if ((pidMissing && ageMs > 10000) || (!pidMissing && ageMs > 5000 && !isPidAlive(holderPid))) {
            fs.unlinkSync(lockPath);
          }
        } catch {
          // Concurrent claim or already removed
        }
      }

      // Atomic claim: write PID into unique temp file first, then linkSync(tmp, lockPath)
      const tmpPath = path.join(LOCK_DIR, `slot-${slot}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}`);
      try {
        fs.writeFileSync(tmpPath, `${process.pid} shard=${shardNum} started=${new Date().toISOString()}\n`, { mode: 0o644 });
        fs.linkSync(tmpPath, lockPath);
        try {
          fs.unlinkSync(tmpPath);
        } catch {}
        return lockPath;
      } catch (err) {
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch {}
        if (err?.code !== "EEXIST") throw err;
      }
    }

    await new Promise((r) => setTimeout(r, 1500 + Math.floor(Math.random() * 800)));
  }

  throw new Error(`Timed out waiting for Chromium semaphore slot in ${LOCK_DIR}`);
}

function releaseBrowserSlot(lockPath) {
  if (!lockPath) return;
  try {
    if (!fs.existsSync(lockPath)) return;
    const content = fs.readFileSync(lockPath, "utf8");
    if (content.startsWith(`${process.pid} `)) {
      fs.unlinkSync(lockPath);
    }
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Auth & Navigation Helpers passed to each Shard
// ---------------------------------------------------------------------------

async function fetchAuthSession() {
  const res = await fetch(`${HUB_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: QA_EMAIL, password: QA_PASSWORD }),
  });
  if (!res.ok) {
    throw new Error(`QA login failed (HTTP ${res.status}). Did you run seed-local-stand.mjs first?`);
  }
  return res.json();
}

async function createMobileContext(browser, session, preset = "chrome") {
  const isApk = preset === "apk";
  const viewport = isApk ? { width: 360, height: 780 } : { width: 360, height: 617 };
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (Linux; Android 15; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
    locale: "ru-RU",
  });

  // Pre-seed localStorage auth keys expected by src/api/client.ts before any page script executes
  await context.addInitScript(
    ({ token, user }) => {
      try {
        localStorage.setItem("token", token);
        localStorage.setItem("currentUser", JSON.stringify(user));
        localStorage.setItem("userRole", user?.role || "user");
      } catch {
        // ignore
      }
    },
    { token: session.token, user: session.user },
  );

  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  if (isApk) {
    page.on("domcontentloaded", () => {
      applyAndroidSafeArea(page, 35, 15).catch(() => {});
    });
  }
  return { context, page, viewport, isApk };
}

async function ensureLoggedInHome(page) {
  await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(800);
  // If redirected to /login, perform UI login gracefully
  if (page.url().includes("/login")) {
    const emailInput = page.locator('input[type="email"], input[name="email"]').first();
    const passInput = page.locator('input[type="password"]').first();
    if (await emailInput.isVisible().catch(() => false)) {
      await emailInput.fill(QA_EMAIL);
      await passInput.fill(QA_PASSWORD);
      await page.locator('button[type="submit"]').first().click();
      await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(600);
    }
  }
}

async function closeSidebarIfOpen(page) {
  const isOpen = await page.evaluate(() => {
    const sb = document.querySelector(".dashboard-sidebar");
    if (!sb) return false;
    const r = sb.getBoundingClientRect();
    return r.width > 50 && r.right > 50 && r.left >= -5;
  });
  if (!isOpen) return;

  const backdrop = page.locator(".dashboard-sidebar-backdrop").first();
  if (await backdrop.isVisible().catch(() => false)) {
    const vw = page.viewportSize()?.width || 360;
    const vh = page.viewportSize()?.height || 617;
    await page.mouse.click(Math.min(vw - 24, 330), Math.floor(vh / 2)).catch(() => {});
  } else {
    const closeBtn = page.locator(".dashboard-sidebar-close").first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.tap().catch(() => {});
    }
  }
  await page.waitForTimeout(320);
}

async function openMobileTab(page, labelRegex) {
  // 1. Android APK bottom tabbar if visible
  const tabbar = page.locator(".explorer-mobile-tabbar").first();
  if (await tabbar.isVisible().catch(() => false)) {
    const btn = tabbar.locator("button, a").filter({ hasText: labelRegex }).first();
    if (await btn.isVisible().catch(() => false)) {
      await btn.tap();
      await page.waitForTimeout(450);
      await closeSidebarIfOpen(page);
      return true;
    }
  }

  // 2. Mobile Chrome (360x617, no bottom tabbar): navigate cleanly to canonical route
  //    (avoids clicking sidebar mode buttons like data-mode-btn="files" that leave the drawer open)
  const src = labelRegex.source;
  let route = null;
  if (/Главная/i.test(src)) route = "/home";
  else if (/Файлы/i.test(src)) route = "/files";
  else if (/Фото|Медиа/i.test(src)) route = "/media";
  else if (/Доступ|Поделились/i.test(src)) route = "/shared";
  else if (/Корзина/i.test(src)) route = "/trash";

  if (route) {
    await closeSidebarIfOpen(page);
    await page.goto(`${BASE_URL}${route}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(550);
    await closeSidebarIfOpen(page);
    return true;
  }

  // 3. Fallback: open sidebar drawer, tap non-mode nav entry, and ensure drawer closes
  const menuTrigger = page.locator(".sb-expand-btn, .dashboard-mobile-sidebar-open, .dp-menu-btn").first();
  if (await menuTrigger.isVisible().catch(() => false)) {
    await menuTrigger.tap();
    await page.waitForTimeout(300);
    const navBtn = page
      .locator(".dashboard-sidebar button:not([data-mode-btn]), .dashboard-sidebar a")
      .filter({ hasText: labelRegex })
      .first();
    if (await navBtn.isVisible().catch(() => false)) {
      await navBtn.tap();
      await page.waitForTimeout(450);
      await closeSidebarIfOpen(page);
      return true;
    }
    await closeSidebarIfOpen(page);
  }

  throw new Error(`openMobileTab failed to navigate for /${src}/`);
}

// ---------------------------------------------------------------------------
// Main Runner
// ---------------------------------------------------------------------------

async function main() {
  const shardPath = path.join(__dirname, "shards", `shard-${shardNum}.mjs`);
  if (!fs.existsSync(shardPath)) {
    throw new Error(`Shard file not found: ${shardPath}`);
  }

  const shardMod = await import(shardPath);
  const allScenarios = shardMod.scenarios || shardMod.default || [];
  let selected = allScenarios;
  if (onlyList.length > 0) {
    selected = allScenarios.filter((s) => onlyList.includes(s.id));
  } else if (isSmoke) {
    selected = allScenarios.slice(0, 3);
  }

  console.log(
    `[runner] Shard ${shardNum} (${selected.length}/${allScenarios.length} scenarios) | base=${BASE_URL} | viewport=${viewportPreset} | MemAvail=${readMemAvailableMb()}MB`,
  );

  const lockPath = await acquireBrowserSlot();
  let browser = null;

  const syncRelease = () => releaseBrowserSlot(lockPath);
  process.on("exit", syncRelease);

  const cleanup = async () => {
    try {
      if (browser) await browser.close();
    } catch {}
    syncRelease();
  };

  process.on("SIGINT", async () => {
    await cleanup();
    process.exit(130);
  });
  process.on("SIGTERM", async () => {
    await cleanup();
    process.exit(143);
  });
  process.on("uncaughtException", (err) => {
    syncRelease();
    console.error("[runner] UNCAUGHT:", err?.message || err);
    process.exit(1);
  });

  const results = [];
  try {
    console.log(`[runner] Acquired lock ${path.basename(lockPath)} (MemAvail=${readMemAvailableMb()}MB)`);
    const session = await fetchAuthSession();

    browser = await chromium.launch({
      headless: true,
      args: [
        "--js-flags=--max-old-space-size=1024",
        "--disable-dev-shm-usage",
        "--no-sandbox",
        "--disable-setuid-sandbox",
      ],
    });

    const { context, page, viewport, isApk } = await createMobileContext(browser, session, viewportPreset);
    const monitor = attachRuntimeMonitors(page);

    const ctx = {
      browser,
      context,
      page,
      viewport,
      isApk,
      baseUrl: BASE_URL,
      hubUrl: HUB_URL,
      session,
      monitor,
      ensureLoggedInHome: () => ensureLoggedInHome(page),
      openMobileTab: (re) => openMobileTab(page, re),
      createMobileContext: (preset) => createMobileContext(browser, session, preset),
    };

    await ensureLoggedInHome(page);

    for (const sc of selected) {
      const t0 = Date.now();
      monitor.reset();
      try {
        const meta = (await sc.run(ctx)) || {};
        monitor.assertClean(sc.id);
        const ms = Date.now() - t0;
        results.push({ id: sc.id, title: sc.title, status: "PASS", ms, meta });
        console.log(`  PASS ${sc.id} (${ms}ms) — ${sc.title}`);
      } catch (err) {
        const ms = Date.now() - t0;
        const msg = err?.message || String(err);
        results.push({ id: sc.id, title: sc.title, status: "FAIL", ms, error: msg });
        console.log(`  FAIL ${sc.id} (${ms}ms) — ${sc.title}\n       ${msg.split("\n").slice(0, 4).join("\n       ")}`);
      }
    }

    await context.close();
  } finally {
    await cleanup();
  }

  const passed = results.filter((r) => r.status === "PASS").length;
  const failed = results.filter((r) => r.status === "FAIL").length;
  console.log(`[runner] Shard ${shardNum} finished: PASS=${passed}, FAIL=${failed}, TOTAL=${results.length}`);

  if (jsonOut) {
    fs.writeFileSync(jsonOut, JSON.stringify({ shard: shardNum, passed, failed, results }, null, 2));
  }

  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("[runner] FATAL:", err?.message || err);
  process.exit(1);
});
