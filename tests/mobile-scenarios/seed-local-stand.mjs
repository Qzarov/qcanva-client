#!/usr/bin/env node
/**
 * Rich Idempotent Local Stand Seeder for Q Space Mobile QA (Wave 4 Workstream E).
 *
 * Targets ONLY the local stand (127.0.0.1:3190 hub + Docker qspace-local-pg-1 :55470).
 * Safe to re-run: reuses existing users, folders, docs, canvases, templates,
 * albums/spaces, photos, and shares by deterministic names without creating duplicates.
 *
 * Usage:
 *   node tests/mobile-scenarios/seed-local-stand.mjs
 *   node tests/mobile-scenarios/seed-local-stand.mjs --email=mobile.qa@local.test
 *   node tests/mobile-scenarios/seed-local-stand.mjs --skip-active
 *
 * SECURITY: Never prints tokens, passwords, or secrets to stdout/stderr.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const HUB_URL = (process.env.QSPACE_HUB_URL || "http://127.0.0.1:3190").replace(/\/+$/, "");
const PG_CONTAINER = process.env.QSPACE_PG_CONTAINER || "qspace-local-pg-1";
const PG_USER = process.env.QSPACE_PG_USER || "postgres";
const PG_DB = process.env.QSPACE_PG_DB || "immich";
const HUB_ENV_PATH = process.env.QSPACE_HUB_ENV || "/home/vlad/Code/suka_pizdec/release/local/back/.env";
const PHOTO_CACHE_DIR = "/tmp/qspace-seed-photos-v1";

// Guardrail: strictly refuse non-local targets
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(HUB_URL)) {
  console.error(`Refusing to seed non-local HUB_URL: ${HUB_URL}`);
  process.exit(2);
}

const DEFAULT_QA_EMAIL = process.env.QSPACE_QA_EMAIL || "mobile.qa@local.test";
const DEFAULT_QA_PASSWORD = process.env.QSPACE_QA_PASSWORD || "QSpaceMobileQa2026!";
const KNOWN_PHONE_USER_EMAIL = process.env.QSPACE_PHONE_EMAIL || "vlad.phone.1797930050880@local.test";

const COLLABORATORS = [
  { email: "anna.design@local.test", name: "Анна Дизайн", handle: "anna_design" },
  { email: "maxim.dev@local.test", name: "Максим Разработчик", handle: "maxim_dev" },
  { email: "elena.pm@local.test", name: "Елена Продакт", handle: "elena_pm" },
  { email: "dmitry.qa@local.test", name: "Дмитрий QA", handle: "dmitry_qa" },
];

const args = new Set(process.argv.slice(2));
const explicitEmailArg = process.argv.slice(2).find((a) => a.startsWith("--email="));
const explicitEmail = explicitEmailArg ? explicitEmailArg.slice("--email=".length).trim() : null;
const skipActive = args.has("--skip-active");

// ---------------------------------------------------------------------------
// Helpers: DB, JWT minting (in-memory only), HTTP API
// ---------------------------------------------------------------------------

function readJwtSecret() {
  if (process.env.HUB_JWT_SECRET) return process.env.HUB_JWT_SECRET.trim();
  const raw = fs.readFileSync(HUB_ENV_PATH, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*JWT_SECRET\s*=\s*(.+?)\s*$/);
    if (m) return m[1].replace(/^['"]|['"]$/g, "");
  }
  throw new Error("JWT_SECRET not found in local hub .env");
}

function base64url(buf) {
  return Buffer.from(buf).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function mintJwt(secret, user) {
  const header = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const now = Math.floor(Date.now() / 1000);
  const payload = base64url(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      role: user.role || "user",
      iat: now,
      exp: now + 3600 * 12,
    }),
  );
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`${header}.${payload}`)
    .digest("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  return `${header}.${payload}.${sig}`;
}

function psql(sql) {
  return execFileSync(
    "docker",
    ["exec", "-i", PG_CONTAINER, "psql", "-U", PG_USER, "-d", PG_DB, "-t", "-A", "-F", "\t", "-v", "ON_ERROR_STOP=1"],
    { input: sql, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] },
  ).trim();
}

function sqlLiteral(val) {
  if (val === null || val === undefined) return "NULL";
  return `'${String(val).replace(/'/g, "''")}'`;
}

async function api(token, method, endpoint, body = undefined, opts = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload = undefined;
  if (body !== undefined) {
    if (body instanceof FormData) {
      payload = body;
    } else {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
  }
  const res = await fetch(`${HUB_URL}${endpoint}`, {
    method,
    headers,
    body: payload,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  if (!res.ok && !opts.allowStatus?.includes(res.status)) {
    throw new Error(`HTTP ${res.status} ${method} ${endpoint}: ${text.slice(0, 300)}`);
  }
  return { status: res.status, data: json };
}

function getDbUserByEmail(email) {
  const out = psql(
    `SELECT id, email, name, role FROM hub."user" WHERE lower(email) = lower(${sqlLiteral(email)}) LIMIT 1;`,
  );
  if (!out) return null;
  const [id, em, name, role] = out.split("\t");
  return { id, email: em, name, role };
}

async function ensureUser(secret, { email, name, handle }) {
  let user = getDbUserByEmail(email);
  if (!user) {
    const reg = await api(
      null,
      "POST",
      "/api/auth/register",
      { email, name, password: DEFAULT_QA_PASSWORD },
      { allowStatus: [200, 201, 409] },
    );
    user = reg.data?.user || getDbUserByEmail(email);
  }
  if (!user) throw new Error(`Failed to ensure user ${email}`);
  const token = mintJwt(secret, user);
  if (handle) {
    // Gracefully attempt handle registration if notifications/handles feature is enabled on hub
    await api(token, "PUT", "/api/users/me/handle", { handle }, { allowStatus: [200, 201, 400, 404, 409] }).catch(
      () => {},
    );
  }
  return { user, token };
}

function detectActiveLocalUser() {
  const collabEmails = [...COLLABORATORS.map((c) => c.email), DEFAULT_QA_EMAIL]
    .map((e) => sqlLiteral(e.toLowerCase()))
    .join(",");
  const out = psql(`
    SELECT id, email, name, role
    FROM hub."user"
    WHERE "lastActiveAt" IS NOT NULL
      AND lower(email) NOT IN (${collabEmails})
    ORDER BY "lastActiveAt" DESC
    LIMIT 1;
  `);
  if (!out) return null;
  const [id, email, name, role] = out.split("\t");
  return { id, email, name, role };
}

// ---------------------------------------------------------------------------
// Photo Generator (85 distinct PNG/JPEG/WebP images with #01..#85 + EXIF)
// ---------------------------------------------------------------------------

const PHOTO_SPECS = Array.from({ length: 85 }, (_, idx) => {
  const num = idx + 1;
  const pad = String(num).padStart(2, "0");
  const ratios = [
    { label: "9x16", w: 540, h: 960 },
    { label: "16x9", w: 960, h: 540 },
    { label: "4x3", w: 800, h: 600 },
    { label: "1x1", w: 720, h: 720 },
  ];
  const r = ratios[idx % ratios.length];
  const formats = ["jpg", "png", "webp", "jpg", "jpg"];
  const ext = num >= 83 ? ["png", "jpg", "webp"][num - 83] : formats[idx % formats.length];
  const mime = ext === "jpg" ? "image/jpeg" : ext === "png" ? "image/png" : "image/webp";
  // Spread dates across 2024-01 .. 2026-12
  const year = 2024 + (idx % 3);
  const month = String(((idx * 5) % 12) + 1).padStart(2, "0");
  const day = String(((idx * 7) % 27) + 1).padStart(2, "0");
  const hour = String(9 + (idx % 12)).padStart(2, "0");
  const isoDate = `${year}-${month}-${day}T${hour}:15:00Z`;
  const exifDate = `${year}:${month}:${day} ${hour}:15:00`;

  let album = null;
  if (num <= 20) album = "Алтай — Осень 2026";
  else if (num <= 38) album = "Стамбул и море 2025";
  else if (num <= 54) album = "Зимняя фотосессия 2024";
  else if (num <= 68) album = "Рабочие макеты и скриншоты";
  else if (num <= 76) album = "Выходные в горах";
  // 77..82 loose ("Без альбома"), 83..85 unprocessed (processed = false)

  const unprocessed = num >= 83;
  const favorite = num % 7 === 0 && !unprocessed;
  const filename = unprocessed
    ? `raw_unprocessed_${pad}_${r.label}.${ext}`
    : `photo_${pad}_${year}_${r.label}.${ext}`;

  return {
    num,
    pad,
    filename,
    ext,
    mime,
    w: r.w,
    h: r.h,
    ratio: r.label,
    isoDate,
    exifDate,
    album,
    unprocessed,
    favorite,
  };
});

function ensureGeneratedPhotos() {
  fs.mkdirSync(PHOTO_CACHE_DIR, { recursive: true });
  const missing = PHOTO_SPECS.filter((s) => !fs.existsSync(path.join(PHOTO_CACHE_DIR, s.filename)));
  if (missing.length === 0) return;

  const pyScript = `
import json, os, sys, math
from PIL import Image, ImageDraw, ImageFont

out_dir = sys.argv[1]
specs = json.loads(sys.stdin.read())

def get_font(size):
    for p in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ):
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()

font_big = get_font(128)
font_sub = get_font(32)

for s in specs:
    w, h, num = s["w"], s["h"], s["num"]
    hue1 = (num * 37) % 360
    hue2 = (hue1 + 75) % 360
    def hsv(hd, sat, val):
        c = val * sat
        x = c * (1 - abs((hd / 60.0) % 2 - 1))
        m = val - c
        if hd < 60: r,g,b = c,x,0
        elif hd < 120: r,g,b = x,c,0
        elif hd < 180: r,g,b = 0,c,x
        elif hd < 240: r,g,b = 0,x,c
        elif hd < 300: r,g,b = x,0,c
        else: r,g,b = c,0,x
        return (int((r+m)*255), int((g+m)*255), int((b+m)*255))

    c1 = hsv(hue1, 0.72, 0.88)
    c2 = hsv(hue2, 0.78, 0.42)
    img = Image.new("RGB", (w, h))
    px = img.load()
    for y in range(h):
        t = y / max(1, h - 1)
        r = int(c1[0] * (1 - t) + c2[0] * t)
        g = int(c1[1] * (1 - t) + c2[1] * t)
        b = int(c1[2] * (1 - t) + c2[2] * t)
        for x in range(w):
            px[x, y] = (r, g, b)

    draw = ImageDraw.Draw(img)
    # Decorative geometric accent circle
    cx, cy = w // 2, h // 2
    rad = min(w, h) // 3
    draw.ellipse((cx - rad, cy - rad, cx + rad, cy + rad), outline=(255, 255, 255), width=6)

    label = f"#{s['pad']}"
    bbox = draw.textbbox((0, 0), label, font=font_big)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    draw.text((cx - tw // 2 + 3, cy - th // 2 - 18 + 3), label, font=font_big, fill=(0, 0, 0))
    draw.text((cx - tw // 2, cy - th // 2 - 18), label, font=font_big, fill=(255, 255, 255))

    sub = f"{s['ratio']}  {s['isoDate'][:10]}" + ("  RAW" if s["unprocessed"] else "")
    sb = draw.textbbox((0, 0), sub, font=font_sub)
    sw = sb[2] - sb[0]
    draw.text((cx - sw // 2, cy + rad // 2 + 12), sub, font=font_sub, fill=(245, 245, 245))

    dest = os.path.join(out_dir, s["filename"])
    ext = s["ext"]
    if ext == "jpg":
        exif = img.getexif()
        exif[271] = "QSpace Camera"
        exif[272] = "Galaxy S24 Ultra"
        exif[306] = s["exifDate"]
        exif[36867] = s["exifDate"]
        img.save(dest, "JPEG", quality=86, exif=exif)
    elif ext == "png":
        img.save(dest, "PNG", compress_level=6)
    else:
        img.save(dest, "WEBP", quality=84)
`;
  execFileSync("python3", ["-c", pyScript, PHOTO_CACHE_DIR], {
    input: JSON.stringify(missing),
    stdio: ["pipe", "inherit", "inherit"],
  });
}

// Minimal valid PDF & ZIP buffers for Drive non-photo assets
function makePdfBuffer(title) {
  const body = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >> endobj
4 0 obj << /Length 44 >> stream
BT /F1 18 Tf 72 720 Td (${title.replace(/[()\\]/g, "")}) Tj ET
endstream endobj
xref
0 5
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000196 00000 n 
trailer << /Size 5 /Root 1 0 R >>
startxref
290
%%EOF`;
  return Buffer.from(body, "utf8");
}

function makeMinimalZipBuffer() {
  // Valid empty ZIP archive (End of Central Directory record)
  return Buffer.from([
    0x50, 0x4b, 0x05, 0x06, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00,
  ]);
}

// ---------------------------------------------------------------------------
// Per-user idempotent resource seeders
// ---------------------------------------------------------------------------

async function seedFolders(token) {
  const { data } = await api(token, "GET", "/api/resource-folders");
  const existing = Array.isArray(data) ? data : data?.items || [];
  const byKey = new Map();
  for (const f of existing) {
    byKey.set(`${f.parentId || "root"}::${f.name}`, f);
  }

  async function ensureFolder(name, parentId = null) {
    const key = `${parentId || "root"}::${name}`;
    if (byKey.has(key)) return byKey.get(key);
    const body = parentId ? { name, parentId } : { name };
    const { data: created } = await api(token, "POST", "/api/resource-folders", body);
    byKey.set(key, created);
    return created;
  }

  // 4-level deep hierarchy: Проекты 2026 -> Q Space Mobile -> Макеты UI -> Финал v4
  const l1 = await ensureFolder("Проекты 2026", null);
  const l2 = await ensureFolder("Q Space Mobile", l1.id);
  const l3 = await ensureFolder("Макеты UI", l2.id);
  const l4 = await ensureFolder("Финал v4", l3.id);

  // Subfolder siblings inside L1 & L2
  const subDocs = await ensureFolder("Спецификации", l1.id);
  const subQa = await ensureFolder("Тестовые отчёты", l2.id);
  await ensureFolder("Иконки и ассеты", l3.id);

  // 12 root sibling folders
  const rootNames = [
    "Документы команды",
    "Дизайн-система",
    "Архив релизов",
    "Личные заметки",
    "Финансы и чеки",
    "Путешествия",
    "Обучение",
    "Бэклог 2026",
    "Медиа-активы",
    "Шаблоны",
    "Презентации",
    "Ресерч UX",
  ];
  const roots = {};
  for (const name of rootNames) {
    roots[name] = await ensureFolder(name, null);
  }

  return {
    l1,
    l2,
    l3,
    l4,
    subDocs,
    subQa,
    roots,
    totalCount: byKey.size,
  };
}

async function placeResource(token, folderId, resourceType, resourceId) {
  if (!folderId || !resourceId) return;
  await api(
    token,
    "PUT",
    `/api/resource-folders/${folderId}/resources`,
    { resourceType, resourceId },
    { allowStatus: [200, 201, 204, 400, 409] },
  ).catch(() => {});
}

async function seedTextDocuments(token, folders) {
  const { data } = await api(token, "GET", "/api/text-documents");
  const existing = Array.isArray(data) ? data : data?.items || [];
  const byTitle = new Map(existing.map((d) => [d.title, d]));

  const specs = [
    {
      title: "Спецификация Wave 4",
      folderId: folders.l2.id,
      md: "# Спецификация Wave 4 — Mobile UX\n\n## Цели\n- 120Hz плавность переходов (<= 8.33ms)\n- Pill & Circle геометрия на всех экранах 360px\n- Мгновенный предпросмотр загруженных фото\n\n- [x] Explorer tree 44px\n- [x] Swipe-down Bottom Sheet без микро-дёрганья\n- [ ] Финальная приёмка 128 сценариев\n",
    },
    {
      title: "Чек-лист релиза Android APK",
      folderId: folders.l4.id,
      md: "# Чек-лист релиза Android 15/16\n\n1. Safe-area отступы (top 35px, bottom 15px)\n2. Аппаратная кнопка Назад (LIFO)\n3. Клавиатура в модалке «Поделиться»\n",
    },
    {
      title: "Гайд по 120Hz анимациям",
      folderId: folders.l3.id,
      md: "# 120Hz Motion Guide\n\nИспользуем только compositor-friendly свойства: `transform` и `opacity`. Во время переходов `WinterSnowfall` ставится на паузу.\n",
    },
    {
      title: "Заметки созвона 22.12",
      folderId: folders.roots["Документы команды"].id,
      md: "# Созвон 22 декабря\n\nУчастники: @anna_design, @maxim_dev, @elena_pm.\nОбсудили Hero-шапку альбомов и компактный поиск на 360px.\n",
    },
    {
      title: "Архитектура офлайн-кэша",
      folderId: folders.subDocs.id,
      md: "# Офлайн-кэш клиента\n\nЛокальные blob URL для только что загруженных фото позволяют открыть PhotoViewer за < 50ms.\n",
    },
    {
      title: "План миграции медиа",
      folderId: folders.roots["Архив релизов"].id,
      md: "# План миграции медиа\n\nОбработка оригиналов через `media-worker` и прямой фолбэк на raw-изображение при `processed = false`.\n",
    },
    {
      title: "Сценарии мобильного UX",
      folderId: folders.roots["Ресерч UX"].id,
      md: "# Мобильный UX — 128 сценариев\n\nПокрытие всех 8 шардов: Навигация, Файлы, Поиск, Медиа, PhotoViewer, Шеринг, Настройки и 120Hz геометрия.\n",
    },
    {
      title: "Дорожная карта Q1 2027",
      folderId: folders.roots["Бэклог 2026"].id,
      md: "# Дорожная карта Q1 2027\n\n- Совместные альбомы v2\n- P2P синхронизация с телефоном\n- Умный поиск по фото\n",
    },
    {
      title: "Рецепт идеального кофе",
      folderId: null,
      md: "# V60 Воронка\n\n18 г зерна, 300 мл воды 93°C, пролив 2:45.\n",
    },
  ];

  const created = [];
  for (const s of specs) {
    let doc = byTitle.get(s.title);
    if (!doc) {
      const res = await api(token, "POST", "/api/text-documents", { title: s.title });
      doc = res.data;
      byTitle.set(s.title, doc);
      await api(token, "PUT", `/api/text-documents/${doc.id}/markdown`, { markdown: s.md }, { allowStatus: [200, 204, 400] }).catch(
        () => {},
      );
    }
    await placeResource(token, s.folderId, "text-document", doc.id);
    created.push(doc);
  }
  return created;
}

async function seedHtmlDocuments(token, folders) {
  const { data } = await api(token, "GET", "/api/html-documents");
  const existing = Array.isArray(data) ? data : data?.items || [];
  const byTitle = new Map(existing.map((d) => [d.title, d]));

  const specs = [
    {
      title: "Лендинг Q Space v4",
      folderId: folders.l3.id,
      content: "<h1>Q Space Mobile v4</h1><p>Единое пространство для файлов, фото, заметок и вишлистов.</p>",
    },
    {
      title: "Интерактивный отчёт метрик",
      folderId: folders.subQa.id,
      content: "<h2>Метрики 120Hz</h2><ul><li>Frame budget: 8.33ms</li><li>CLS: 0.000</li></ul>",
    },
    {
      title: "Гайдлайн Pill & Circle",
      folderId: folders.roots["Дизайн-система"].id,
      content: "<h2>Pill &amp; Circle</h2><p>Круглые иконки 44x44px и капсулы с радиусом 999px.</p>",
    },
    {
      title: "Новогодняя открытка команды",
      folderId: folders.roots["Презентации"].id,
      content: "<h1>С Новым 2027 годом!</h1><p>Спасибо команде за релиз Wave 4.</p>",
    },
  ];

  const created = [];
  for (const s of specs) {
    let doc = byTitle.get(s.title);
    if (!doc) {
      const res = await api(token, "POST", "/api/html-documents", { title: s.title, html: s.content });
      doc = res.data;
      byTitle.set(s.title, doc);
    }
    await placeResource(token, s.folderId, "html-document", doc.id);
    created.push(doc);
  }
  return created;
}

async function seedCanvases(token, folders) {
  const { data } = await api(token, "GET", "/api/canvas");
  const existing = Array.isArray(data) ? data : data?.items || [];
  const byTitle = new Map(existing.map((c) => [c.title, c]));

  const specs = [
    { title: "Карта экранов Mobile v4", folderId: folders.l3.id },
    { title: "Схема синхронизации P2P", folderId: folders.l2.id },
    { title: "Вайрфреймы Фото-галереи", folderId: folders.l4.id },
    { title: "Архитектура шеринга", folderId: folders.roots["Дизайн-система"].id },
  ];

  const created = [];
  for (const s of specs) {
    let c = byTitle.get(s.title);
    if (!c) {
      const res = await api(token, "POST", "/api/canvas", { title: s.title });
      c = res.data;
      byTitle.set(s.title, c);
    }
    await placeResource(token, s.folderId, "canvas", c.id);
    created.push(c);
  }
  return created;
}

async function seedInteractiveTemplates(token, folders, collabTokens) {
  const { data } = await api(token, "GET", "/api/interactive-templates");
  const existing = Array.isArray(data) ? data : data?.items || [];
  const byKey = new Map(existing.map((t) => [`${t.templateType}::${t.title}`, t]));

  async function ensureTemplate(templateType, title, folderId) {
    const key = `${templateType}::${title}`;
    let tpl = byKey.get(key);
    if (!tpl) {
      const res = await api(token, "POST", "/api/interactive-templates", { title, templateType });
      tpl = res.data;
      byKey.set(key, tpl);
    }
    await placeResource(token, folderId, "interactive-template", tpl.id);
    return tpl;
  }

  // 3 Kanban boards
  const kanbans = [
    await ensureTemplate("trello-board", "Спринт Wave 4 — Mobile UX", folders.l2.id),
    await ensureTemplate("trello-board", "Бэклог Android APK", folders.l4.id),
    await ensureTemplate("trello-board", "Релизные задачи Декабрь", folders.roots["Бэклог 2026"].id),
  ];

  // 2 D&D Character sheets
  const dndSheets = [
    await ensureTemplate("dnd-character", "Аэлинда — Следопыт 7 ур.", folders.roots["Личные заметки"].id),
    await ensureTemplate("dnd-character", "Торгрим — Паладин 5 ур.", folders.roots["Шаблоны"].id),
  ];

  // 3 Wishlists with real gifts, prices, URLs, reservations & spoiler comments
  const wishSpecs = [
    {
      title: "Новый год 2027 — Подарки",
      folderId: null,
      items: [
        {
          title: "Наушники Sony WH-1000XM6",
          price: "34 990 ₽",
          url: "https://example.com/sony-xm6",
          note: "Чёрный или тёмно-синий цвет",
          priority: "high",
          reserveBy: "anna_design",
          reserveComment: "Уже заказала, приедут к 29 декабря!",
        },
        {
          title: "Кофемолка Comandante C40 MK4",
          price: "28 500 ₽",
          url: "https://example.com/comandante-c40",
          note: "Цвет American Cherry",
          priority: "high",
          reserveBy: "maxim_dev",
          reserveComment: "Сюрприз от команды разработки",
        },
        {
          title: "Механическая клавиатура Keychron Q1 Pro",
          price: "19 900 ₽",
          url: "https://example.com/keychron-q1",
          note: "Тихие линейные свитчи",
          priority: "medium",
        },
        {
          title: "Настольная лампа BenQ ScreenBar Halo",
          price: "16 400 ₽",
          url: "https://example.com/benq-halo",
          note: "С беспроводным контроллером",
          priority: "medium",
        },
        {
          title: "Термокружка Fellow Carter Move",
          price: "4 200 ₽",
          url: "https://example.com/fellow-carter",
          note: "355 мл, матовый графит",
          priority: "low",
        },
      ],
    },
    {
      title: "День рождения Влада",
      folderId: folders.roots["Личные заметки"].id,
      items: [
        {
          title: "Объектив Fujifilm XF 23mm f/2",
          price: "41 000 ₽",
          url: "https://example.com/fuji-23mm",
          note: "Компактный фикс для путешествий",
          priority: "high",
          reserveBy: "elena_pm",
          reserveComment: "Скидываемся вместе с ребятами!",
        },
        {
          title: "Рюкзак Peak Design Everyday 20L",
          price: "24 900 ₽",
          url: "https://example.com/peak-design-20l",
          note: "Цвет Charcoal",
          priority: "medium",
        },
        {
          title: "Книга «Дизайн привычных вещей» (подарочное издание)",
          price: "2 100 ₽",
          url: "https://example.com/norman-book",
          note: "Твёрдый переплёт",
          priority: "low",
        },
      ],
    },
    {
      title: "Идеи для домашнего офиса",
      folderId: folders.roots["Шаблоны"].id,
      items: [
        {
          title: "Коврик из войлока Grovemade Desk Pad",
          price: "9 800 ₽",
          url: "https://example.com/desk-pad",
          note: "Размер Medium, тёмно-серый",
          priority: "medium",
        },
        {
          title: "Подставка под ноутбук Twelve South Curve",
          price: "6 500 ₽",
          url: "https://example.com/curve-stand",
          note: "Матовый чёрный алюминий",
          priority: "low",
        },
      ],
    },
  ];

  const wishlists = [];
  for (const ws of wishSpecs) {
    const tpl = await ensureTemplate("wishlist", ws.title, ws.folderId);
    // Fetch current wishlist snapshot to avoid duplicating items
    const snap = await api(token, "GET", `/api/interactive-templates/${tpl.id}/wishlist`, undefined, {
      allowStatus: [200, 404],
    });
    const existingItems = snap.data?.items || [];
    const existingTitles = new Set(existingItems.map((it) => it.title));

    // Share wishlist with collaborators so they can reserve gifts
    for (const c of COLLABORATORS) {
      await api(
        token,
        "POST",
        "/api/shares/grants",
        { targetType: "interactive-template", targetId: tpl.id, email: c.email, role: "viewer" },
        { allowStatus: [200, 201, 400, 409] },
      ).catch(() => {});
    }

    for (const item of ws.items) {
      if (existingTitles.has(item.title)) continue;
      const added = await api(
        token,
        "POST",
        `/api/interactive-templates/${tpl.id}/wishlist/items`,
        {
          title: item.title,
          priceText: item.price,
          url: item.url,
          note: item.note,
        },
        { allowStatus: [200, 201, 400] },
      );
      const itemId = added.data?.id;
      if (itemId && item.reserveBy && collabTokens[item.reserveBy]) {
        await api(
          collabTokens[item.reserveBy],
          "POST",
          `/api/interactive-templates/${tpl.id}/wishlist/items/${itemId}/reserve`,
          {
            guestName: COLLABORATORS.find((c) => c.handle === item.reserveBy)?.name || "Друг",
            comment: item.reserveComment || "Сюрприз!",
          },
          { allowStatus: [200, 201, 400, 403, 409] },
        ).catch(() => {});
      }
    }
    wishlists.push(tpl);
  }

  return { kanbans, dndSheets, wishlists };
}

async function uploadBuffer(token, folderId, filename, buffer, mime) {
  const form = new FormData();
  const blob = new Blob([buffer], { type: mime });
  form.append("files", blob, filename);
  const { data } = await api(token, "POST", `/api/drive/folders/${folderId}/files?onConflict=replace`, form);
  return data?.items?.[0] || null;
}

async function seedDriveAssetsAndTrash(token, userId, folders) {
  // Query existing drive files for this user from DB (both active and trashed)
  const existingRows = psql(`
    SELECT id, name, "folderId", "deletedAt" IS NOT NULL as trashed
    FROM hub.drive_file
    WHERE "ownerId" = ${sqlLiteral(userId)};
  `);
  const existingByName = new Map();
  if (existingRows) {
    for (const line of existingRows.split("\n")) {
      const [id, name, folderId, trashed] = line.split("\t");
      existingByName.set(name, { id, name, folderId, trashed: trashed === "t" });
    }
  }

  // PDFs & Archives
  const staticDocs = [
    { name: "Техническое задание v4.pdf", folderId: folders.l2.id, buf: makePdfBuffer("Tech Spec v4"), mime: "application/pdf" },
    { name: "Договор аренды 2026.pdf", folderId: folders.roots["Финансы и чеки"].id, buf: makePdfBuffer("Contract 2026"), mime: "application/pdf" },
    { name: "Дизайн-токены-v4.zip", folderId: folders.l4.id, buf: makeMinimalZipBuffer(), mime: "application/zip" },
    { name: "Логи-бенчмарка-120hz.zip", folderId: folders.subQa.id, buf: makeMinimalZipBuffer(), mime: "application/zip" },
  ];

  for (const d of staticDocs) {
    if (!existingByName.has(d.name)) {
      const item = await uploadBuffer(token, d.folderId, d.name, d.buf, d.mime);
      if (item) existingByName.set(d.name, { id: item.id, name: d.name, folderId: d.folderId, trashed: false });
    }
  }

  // 6+ Trash items (Корзина)
  const trashSpecs = [
    { name: "Черновик_старый_1.txt", mime: "text/plain", buf: Buffer.from("Старый черновик #1\n", "utf8") },
    { name: "Черновик_старый_2.txt", mime: "text/plain", buf: Buffer.from("Старый черновик #2\n", "utf8") },
    { name: "Устаревший_отчёт_3.pdf", mime: "application/pdf", buf: makePdfBuffer("Old Report 3") },
    { name: "Временный_архив_4.zip", mime: "application/zip", buf: makeMinimalZipBuffer() },
    { name: "Копия_заметки_5.txt", mime: "text/plain", buf: Buffer.from("Удалённая заметка #5\n", "utf8") },
    { name: "Скриншот_удалённый_6.png", mime: "image/png", buf: fs.readFileSync(path.join(PHOTO_CACHE_DIR, PHOTO_SPECS[1].filename)) },
  ];

  let trashCount = 0;
  for (const t of trashSpecs) {
    let entry = existingByName.get(t.name);
    if (!entry) {
      const item = await uploadBuffer(token, folders.roots["Архив релизов"].id, t.name, t.buf, t.mime);
      if (item) {
        entry = { id: item.id, name: t.name, folderId: folders.roots["Архив релизов"].id, trashed: false };
        existingByName.set(t.name, entry);
      }
    }
    if (entry && !entry.trashed) {
      await api(token, "DELETE", `/api/drive/files/${entry.id}`, undefined, { allowStatus: [200, 204, 404] });
      entry.trashed = true;
    }
    if (entry?.trashed) trashCount++;
  }

  return { existingByName, trashCount };
}

async function seedPhotosAndAlbums(token, userId, folders, existingByName) {
  const mediaFolderId = folders.roots["Медиа-активы"].id;
  const uploadedBySpec = new Map();

  // Upload missing photos in batches of 5 for speed without overloading local hub
  const toUpload = PHOTO_SPECS.filter((s) => !existingByName.has(s.filename));
  for (let i = 0; i < toUpload.length; i += 5) {
    const batch = toUpload.slice(i, i + 5);
    await Promise.all(
      batch.map(async (s) => {
        const buf = fs.readFileSync(path.join(PHOTO_CACHE_DIR, s.filename));
        const item = await uploadBuffer(token, mediaFolderId, s.filename, buf, s.mime);
        if (item) {
          existingByName.set(s.filename, { id: item.id, name: s.filename, hash: item.hash, trashed: false });
        }
      }),
    );
  }

  // Reload fileId + hash for all 85 photos from DB
  const namesSql = PHOTO_SPECS.map((s) => sqlLiteral(s.filename)).join(",");
  const rows = psql(`
    SELECT id, name, hash
    FROM hub.drive_file
    WHERE "ownerId" = ${sqlLiteral(userId)}
      AND "deletedAt" IS NULL
      AND name IN (${namesSql});
  `);
  for (const line of rows.split("\n").filter(Boolean)) {
    const [id, name, hash] = line.split("\t");
    uploadedBySpec.set(name, { id, name, hash });
  }

  // Update EXIF/takenAt ONLY on media_meta rows that already have real media_rendition thumbnails in S3.
  // NEVER insert synthetic processedAt rows without backing renditions (causes 404 "Превью недоступно").
  const metaUpdates = [];
  const unprocessedHashes = [];
  for (const s of PHOTO_SPECS) {
    const rec = uploadedBySpec.get(s.filename);
    if (!rec) continue;
    if (s.unprocessed) {
      unprocessedHashes.push(rec.hash);
    } else {
      metaUpdates.push(`
        UPDATE hub.media_meta
        SET width = ${s.w},
            height = ${s.h},
            "takenAt" = ${sqlLiteral(s.isoDate)},
            "dateSource" = 'exif',
            "cameraMake" = 'QSpace Camera',
            "cameraModel" = 'Galaxy S24 Ultra'
        WHERE hash = ${sqlLiteral(rec.hash)}
          AND EXISTS (SELECT 1 FROM hub.media_rendition mr WHERE mr.hash = hub.media_meta.hash);
      `);
    }
  }
  // Purge any orphaned synthetic 'seed-v1' media_meta rows that lack real renditions so hub-worker generates them
  metaUpdates.push(`
    DELETE FROM hub.media_meta mm
    WHERE mm."workerVersion" = 'seed-v1'
      AND NOT EXISTS (SELECT 1 FROM hub.media_rendition mr WHERE mr.hash = mm.hash);
  `);
  if (metaUpdates.length > 0) {
    psql(metaUpdates.join("\n"));
  }

  // Mark favorites via API
  let favCount = 0;
  for (const s of PHOTO_SPECS) {
    if (!s.favorite) continue;
    const rec = uploadedBySpec.get(s.filename);
    if (!rec) continue;
    await api(
      token,
      "PATCH",
      `/api/photos/files/${rec.id}`,
      { favorite: true, rating: 5, description: `Избранный кадр #${s.pad} (${s.ratio})` },
      { allowStatus: [200, 204, 404] },
    ).catch(() => {});
    favCount++;
  }

  // Create / reuse 5 Albums (Spaces)
  const { data: spacesRes } = await api(token, "GET", "/api/spaces");
  const existingSpaces = Array.isArray(spacesRes) ? spacesRes : spacesRes?.items || [];
  const spaceByName = new Map(existingSpaces.map((sp) => [sp.name, sp]));

  const albumDefs = [
    { name: "Алтай — Осень 2026", members: ["anna.design@local.test", "maxim.dev@local.test", "elena.pm@local.test", "dmitry.qa@local.test"] },
    { name: "Стамбул и море 2025", members: ["anna.design@local.test", "maxim.dev@local.test", "elena.pm@local.test"] },
    { name: "Зимняя фотосессия 2024", members: ["anna.design@local.test", "elena.pm@local.test"] },
    { name: "Рабочие макеты и скриншоты", members: [] },
    { name: "Выходные в горах", members: ["anna.design@local.test", "maxim.dev@local.test", "elena.pm@local.test", "dmitry.qa@local.test"] },
  ];

  const albums = {};
  for (const def of albumDefs) {
    let sp = spaceByName.get(def.name);
    if (!sp) {
      const res = await api(token, "POST", "/api/spaces", { name: def.name, kind: "album" });
      sp = res.data;
      spaceByName.set(def.name, sp);
    }
    albums[def.name] = sp;

    // Add photos to album
    const fileIds = PHOTO_SPECS.filter((s) => s.album === def.name)
      .map((s) => uploadedBySpec.get(s.filename)?.id)
      .filter(Boolean);
    if (fileIds.length > 0) {
      await api(token, "POST", `/api/spaces/${sp.id}/items`, { fileIds }, { allowStatus: [200, 201, 204, 409] }).catch(
        () => {},
      );
    }

    // Share album with collaborators
    for (const email of def.members) {
      await api(
        token,
        "POST",
        "/api/shares/grants",
        { targetType: "space", targetId: sp.id, email, role: "editor" },
        { allowStatus: [200, 201, 400, 409] },
      ).catch(() => {});
    }
  }

  // Ensure the 3 unprocessed photos have NO media_meta row so feed returns processed: false
  if (unprocessedHashes.length > 0) {
    const hashList = unprocessedHashes.map(sqlLiteral).join(",");
    psql(`
      DELETE FROM hub.media_rendition WHERE hash IN (${hashList});
      DELETE FROM hub.media_meta WHERE hash IN (${hashList});
    `);
  }

  // Verify real binary blob download returns HTTP 200 with valid image bytes (not missing S3 blobs)
  let verifiedBinaryDownloads = 0;
  for (const sampleName of [PHOTO_SPECS[0].filename, PHOTO_SPECS[40].filename, PHOTO_SPECS[82].filename]) {
    const rec = uploadedBySpec.get(sampleName);
    if (!rec) continue;
    const dl = await api(token, "POST", `/api/drive/files/${rec.id}/download-link`, {});
    const dlUrl = dl.data?.url;
    if (!dlUrl) throw new Error(`Missing download-link URL for ${sampleName} (${userId})`);
    const fullUrl = dlUrl.startsWith("http") ? dlUrl : `${HUB_URL}${dlUrl}`;
    const binRes = await fetch(fullUrl);
    if (!binRes.ok) {
      throw new Error(`Binary blob fetch failed (HTTP ${binRes.status}) for ${sampleName}`);
    }
    const buf = Buffer.from(await binRes.arrayBuffer());
    if (buf.byteLength < 1000) {
      throw new Error(`Binary blob too small (${buf.byteLength}B) for ${sampleName}`);
    }
    verifiedBinaryDownloads++;
  }

  return {
    photoCount: uploadedBySpec.size,
    favCount,
    unprocessedCount: unprocessedHashes.length,
    verifiedBinaryDownloads,
    albums,
  };
}

async function seedOutgoingShares(token, folders, textDocs, albums) {
  const keyFolder = folders.l1;
  const keyDoc = textDocs[0];
  const keyAlbum = albums["Алтай — Осень 2026"];

  // Public links
  for (const target of [
    { targetType: "folder", targetId: keyFolder.id, role: "viewer" },
    { targetType: "text-document", targetId: keyDoc.id, role: "viewer" },
    { targetType: "space", targetId: keyAlbum.id, role: "viewer" },
  ]) {
    await api(
      token,
      "PUT",
      "/api/shares/link",
      { ...target, authRequired: false },
      { allowStatus: [200, 201, 400] },
    ).catch(() => {});
  }

  // 4 collaborators on key folder & key doc (exercises "Доступ есть у 4 человек ▸")
  for (const target of [
    { targetType: "folder", targetId: keyFolder.id },
    { targetType: "text-document", targetId: keyDoc.id },
  ]) {
    for (let i = 0; i < COLLABORATORS.length; i++) {
      await api(
        token,
        "POST",
        "/api/shares/grants",
        {
          ...target,
          email: COLLABORATORS[i].email,
          role: i % 2 === 0 ? "editor" : "viewer",
        },
        { allowStatus: [200, 201, 400, 409] },
      ).catch(() => {});
    }
  }
}

async function seedIncomingSharesFromCollaborators(targetEmail, targetUserId, collabCtx) {
  // Anna shares: a folder, a markdown doc, and a shared album with photos
  const anna = collabCtx.anna_design;
  const { data: annaFolders } = await api(anna.token, "GET", "/api/resource-folders");
  const annaFolderList = Array.isArray(annaFolders) ? annaFolders : annaFolders?.items || [];
  let annaFolder = annaFolderList.find((f) => f.name === "Дизайн-ревью Wave 4 от Анны");
  if (!annaFolder) {
    annaFolder = (await api(anna.token, "POST", "/api/resource-folders", { name: "Дизайн-ревью Wave 4 от Анны" })).data;
  }

  const { data: annaDocs } = await api(anna.token, "GET", "/api/text-documents");
  const annaDocList = Array.isArray(annaDocs) ? annaDocs : annaDocs?.items || [];
  let annaDoc = annaDocList.find((d) => d.title === "Брендбук Q Space 2026");
  if (!annaDoc) {
    annaDoc = (await api(anna.token, "POST", "/api/text-documents", { title: "Брендбук Q Space 2026" })).data;
    await api(
      anna.token,
      "PUT",
      `/api/text-documents/${annaDoc.id}/markdown`,
      { markdown: "# Брендбук Q Space 2026\n\nПалитра, типографика и Liquid Glass карточки." },
      { allowStatus: [200, 204, 400] },
    ).catch(() => {});
  }

  const { data: annaSpaces } = await api(anna.token, "GET", "/api/spaces");
  const annaSpaceList = Array.isArray(annaSpaces) ? annaSpaces : annaSpaces?.items || [];
  let annaAlbum = annaSpaceList.find((s) => s.name === "Референсы UI от Анны");
  if (!annaAlbum) {
    annaAlbum = (await api(anna.token, "POST", "/api/spaces", { name: "Референсы UI от Анны", kind: "album" })).data;
    // Upload 3 sample photos to Anna's album
    const ids = [];
    for (let i = 0; i < 3; i++) {
      const spec = PHOTO_SPECS[i];
      const buf = fs.readFileSync(path.join(PHOTO_CACHE_DIR, spec.filename));
      const uploaded = await uploadBuffer(anna.token, annaFolder.id, `anna_ref_${spec.pad}.${spec.ext}`, buf, spec.mime);
      if (uploaded?.id) ids.push(uploaded.id);
    }
    if (ids.length) {
      await api(anna.token, "POST", `/api/spaces/${annaAlbum.id}/items`, { fileIds: ids }, { allowStatus: [200, 201, 204] }).catch(
        () => {},
      );
    }
  }

  for (const grant of [
    { targetType: "folder", targetId: annaFolder.id, role: "editor" },
    { targetType: "text-document", targetId: annaDoc.id, role: "viewer" },
    { targetType: "space", targetId: annaAlbum.id, role: "editor" },
  ]) {
    await api(
      anna.token,
      "POST",
      "/api/shares/grants",
      { ...grant, email: targetEmail },
      { allowStatus: [200, 201, 400, 409] },
    ).catch(() => {});
  }

  // Maxim shares: a markdown doc + a canvas
  const maxim = collabCtx.maxim_dev;
  const { data: maxDocs } = await api(maxim.token, "GET", "/api/text-documents");
  const maxDocList = Array.isArray(maxDocs) ? maxDocs : maxDocs?.items || [];
  let maxDoc = maxDocList.find((d) => d.title === "Профиль 120Hz Android");
  if (!maxDoc) {
    maxDoc = (await api(maxim.token, "POST", "/api/text-documents", { title: "Профиль 120Hz Android" })).data;
    await api(
      maxim.token,
      "PUT",
      `/api/text-documents/${maxDoc.id}/markdown`,
      { markdown: "# Профиль 120Hz\n\nЗамеры frame-delta на Galaxy S24." },
      { allowStatus: [200, 204, 400] },
    ).catch(() => {});
  }

  const { data: maxCanvases } = await api(maxim.token, "GET", "/api/canvas");
  const maxCanvasList = Array.isArray(maxCanvases) ? maxCanvases : maxCanvases?.items || [];
  let maxCanvas = maxCanvasList.find((c) => c.title === "Схема API v4 от Максима");
  if (!maxCanvas) {
    maxCanvas = (await api(maxim.token, "POST", "/api/canvas", { title: "Схема API v4 от Максима" })).data;
  }

  for (const grant of [
    { targetType: "text-document", targetId: maxDoc.id, role: "editor" },
    { targetType: "canvas", targetId: maxCanvas.id, role: "viewer" },
  ]) {
    await api(
      maxim.token,
      "POST",
      "/api/shares/grants",
      { ...grant, email: targetEmail },
      { allowStatus: [200, 201, 400, 409] },
    ).catch(() => {});
  }

  // Seed notifications table directly if hub.user_notification exists on this DB build
  const hasNotifTable = psql(
    `SELECT count(*) FROM information_schema.tables WHERE table_schema = 'hub' AND table_name = 'user_notification';`,
  );
  if (hasNotifTable === "1") {
    const existingNotifCount = Number(
      psql(`SELECT count(*) FROM hub.user_notification WHERE "userId" = ${sqlLiteral(targetUserId)};`) || "0",
    );
    if (existingNotifCount < 3) {
      psql(`
        INSERT INTO hub.user_notification ("userId", "actorUserId", kind, "targetType", "targetId", title, payload, "actionState", "readAt", "createdAt")
        VALUES
          (${sqlLiteral(targetUserId)}, ${sqlLiteral(anna.user.id)}, 'share_invite', 'folder', ${sqlLiteral(annaFolder.id)}, 'Анна Дизайн поделилась папкой «Дизайн-ревью Wave 4»', '{"role":"editor","resourceName":"Дизайн-ревью Wave 4 от Анны"}'::jsonb, 'pending', NULL, now() - interval '10 minutes'),
          (${sqlLiteral(targetUserId)}, ${sqlLiteral(maxim.user.id)}, 'share_invite', 'text-document', ${sqlLiteral(maxDoc.id)}, 'Максим Разработчик пригласил в документ «Профиль 120Hz Android»', '{"role":"editor","resourceName":"Профиль 120Hz Android"}'::jsonb, 'pending', NULL, now() - interval '2 hours'),
          (${sqlLiteral(targetUserId)}, ${sqlLiteral(anna.user.id)}, 'access_request_resolved', 'canvas', ${sqlLiteral(maxCanvas.id)}, 'Доступ к «Схема API v4 от Максима» подтверждён', '{"role":"viewer","resourceName":"Схема API v4 от Максима"}'::jsonb, 'info', now() - interval '1 day', now() - interval '1 day')
        ON CONFLICT DO NOTHING;
      `);
    }
  }
}

async function seedTargetUser(secret, userObj, collabCtx) {
  const token = mintJwt(secret, userObj);
  const collabTokens = Object.fromEntries(Object.entries(collabCtx).map(([k, v]) => [k, v.token]));

  const folders = await seedFolders(token);
  const textDocs = await seedTextDocuments(token, folders);
  const htmlDocs = await seedHtmlDocuments(token, folders);
  const canvases = await seedCanvases(token, folders);
  const templates = await seedInteractiveTemplates(token, folders, collabTokens);
  const { existingByName, trashCount } = await seedDriveAssetsAndTrash(token, userObj.id, folders);
  const photos = await seedPhotosAndAlbums(token, userObj.id, folders, existingByName);
  await seedOutgoingShares(token, folders, textDocs, photos.albums);
  await seedIncomingSharesFromCollaborators(userObj.email, userObj.id, collabCtx);

  return {
    email: userObj.email,
    folders: folders.totalCount,
    textDocs: textDocs.length,
    htmlDocs: htmlDocs.length,
    canvases: canvases.length,
    kanbans: templates.kanbans.length,
    wishlists: templates.wishlists.length,
    dndSheets: templates.dndSheets.length,
    trash: trashCount,
    photos: photos.photoCount,
    favorites: photos.favCount,
    unprocessed: photos.unprocessedCount,
    verifiedBinaryDownloads: photos.verifiedBinaryDownloads,
    albums: Object.keys(photos.albums).length,
  };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const t0 = Date.now();
  const secret = readJwtSecret();

  console.log(`[seed] Generating/verifying 85 test photos in ${PHOTO_CACHE_DIR}...`);
  ensureGeneratedPhotos();

  console.log("[seed] Ensuring collaborator accounts (@anna_design, @maxim_dev, @elena_pm, @dmitry_qa)...");
  const collabCtx = {};
  for (const c of COLLABORATORS) {
    collabCtx[c.handle] = await ensureUser(secret, c);
  }

  // Target accounts: dedicated mobile QA account + currently active local user (unless --skip-active)
  const targets = [];
  const seenIds = new Set();

  if (explicitEmail) {
    const { user } = await ensureUser(secret, { email: explicitEmail, name: "Q Space QA", handle: "qspace_qa" });
    targets.push(user);
    seenIds.add(user.id);
  } else {
    const { user: qaUser } = await ensureUser(secret, {
      email: DEFAULT_QA_EMAIL,
      name: "Влад QA Mobile",
      handle: "vlad_mobile_qa",
    });
    targets.push(qaUser);
    seenIds.add(qaUser.id);

    if (!skipActive) {
      const phoneUser = getDbUserByEmail(KNOWN_PHONE_USER_EMAIL);
      if (phoneUser && !seenIds.has(phoneUser.id)) {
        targets.push(phoneUser);
        seenIds.add(phoneUser.id);
      }
      const active = detectActiveLocalUser();
      if (active && !seenIds.has(active.id)) {
        targets.push(active);
        seenIds.add(active.id);
      }
    }
  }

  const summaries = [];
  for (const u of targets) {
    console.log(`[seed] Populating rich dataset for ${u.email}...`);
    const summary = await seedTargetUser(secret, u, collabCtx);
    summaries.push(summary);
  }

  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`[seed] Completed cleanly in ${elapsedSec}s:`);
  for (const s of summaries) {
    console.log(
      `  - ${s.email}: folders=${s.folders}, md=${s.textDocs}, html=${s.htmlDocs}, canvas=${s.canvases}, kanban=${s.kanbans}, wishlist=${s.wishlists}, dnd=${s.dndSheets}, trash=${s.trash}, photos=${s.photos} (fav=${s.favorites}, unprocessed=${s.unprocessed}, binOk=${s.verifiedBinaryDownloads}/3), albums=${s.albums}`,
    );
  }
}

main().catch((err) => {
  console.error("[seed] FAILED:", err?.message || err);
  process.exit(1);
});
