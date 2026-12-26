# Q Space Mobile E2E Scenario Catalog (`SC-001` .. `SC-128`)

> **Wave 4 Workstream E (`Approved Fork 5`)** — 128 end-to-end mobile user scenarios organized into **8 shards × 16 scenarios**.
>
> Target viewports:
> - **Mobile Chrome:** `360×617` (`deviceScaleFactor: 3`, `hasTouch: true`, `pointer: coarse`)
> - **Android APK (Galaxy S24 / Android 15–16 `targetSdk 36`):** `360×780` with safe-area insets (`top: 35px`, `bottom: 15px`)
>
> Global invariants enforced across every scenario via `oracles.mjs`:
> - `document.documentElement.scrollWidth <= window.innerWidth` (0px horizontal overflow)
> - Hit targets `>= 44×44px` on topbars, bottom bars, capsules, dialogs (`>= 40px` for inline pills) with `0` sibling bounding-box overlaps
> - Zero uncaught `pageerror` and zero `5xx` API responses
> - 120Hz compositor-friendly transitions (`transform`/`opacity`), `0.0px` post-`transitionend` micro-twitch, `CLS === 0`
> - Post-snap sampling starts only after the measured sheet's own `transform` transition ends; bubbled child transitions (for example decorative `box-shadow`) do not release the sampler early. The 450 ms fallback timeout and `maxPostSnapDeltaPx <= 0.5` threshold remain enforced.

---

## Shard 1 (`SC-001` .. `SC-016`) — Navigation, Explorer Tree, Deep-Folder `Back` & Bottom Status

| ID | User Goal | Touch Steps | Expected Visual / Functional Result | Enforced UI / 120Hz Invariants |
|---|---|---|---|---|
| **SC-001** | Open the mobile Explorer sidebar to browse my workspace cleanly | Tap hamburger menu button in top-left of Home/Files | Sidebar drawer slides in smoothly; header shows **prism-only logo** (zero `"Q Space"` text clutter) | Drawer width fits `360px`, no `"Q Space"` string in sidebar header, 0 horizontal overflow |
| **SC-002** | Tap any tree folder row reliably with a thumb | Open sidebar drawer; inspect all visible tree rows and expand chevrons | Every folder row and expand button in Explorer tree has `>= 44px` touch height with comfortable spacing | `rect.height >= 44` for tree rows, 0 sibling overlaps |
| **SC-003** | Expand nested 4-level folder tree inside sidebar | Tap chevron on `Проекты 2026` → `Q Space Mobile` → `Макеты UI` | Tree expands cleanly showing `Финал v4` without clipping or horizontal scrollbar | `scrollWidth <= innerWidth`, indentation stays readable at `360px` |
| **SC-004** | Drill down 4 levels deep in Files (`Проекты 2026 → Q Space Mobile → Макеты UI → Финал v4`) | Tap `Файлы` tab → tap `Проекты 2026` → `Q Space Mobile` → `Макеты UI` → `Финал v4` | Each level renders its children (`Чек-лист релиза Android APK`, `Дизайн-токены-v4.zip`, etc.) | Topbar title updates accurately, no layout jump |
| **SC-005** | Navigate back step-by-step from `Финал v4` (`C → B → A`) without flashing Home | From `Финал v4`, tap Back 3 times (`Макеты UI` → `Q Space Mobile` → `Проекты 2026`) | Each back step lands directly on parent folder with **0 frames of `Главная` flash** | Frame sampler confirms `Главная` never appears in DOM/viewport during back transitions |
| **SC-006** | Return from `Проекты 2026` to Files root | Tap Back from `Проекты 2026` | Returns to `Файлы` root showing all 12+ sibling folders | Zero `Главная` flash, active tab remains `Файлы` |
| **SC-007** | Use Android hardware / browser history Back to close open Explorer drawer first (LIFO) | Open `Проекты 2026`, open Explorer drawer, press browser `Back` | Drawer closes first while staying inside `Проекты 2026` (does NOT pop folder or exit app) | LIFO history stack intact; drawer unmount clean |
| **SC-008** | Use hardware Back to close an open context menu / modal before popping folder | Inside `Q Space Mobile`, open `+ Добавить` sheet, press browser `Back` | Sheet closes while staying in `Q Space Mobile` | LIFO order verified; 0px scroll jump |
| **SC-009** | Switch across all bottom navigation tabs (`Главная`, `Файлы`, `Фото`, `Доступ`, `Профиль`/Меню) | Tap each tab in `.explorer-mobile-tabbar` sequentially | Active tab indicator updates instantly; each view renders seeded content | Every tab button `>= 44×44px`, no clipped labels at `360px` |
| **SC-010** | See non-intrusive bottom refresh status pill above bottom tabbar | Trigger pull-to-refresh or background list refresh in Files | `"Обновляем список…"` pill appears **above** `.explorer-mobile-tabbar`, never overlapping nav icons | `pill.bottom <= tabbar.top - 4`, `0` overlap |
| **SC-011** | Browse Home (`Главная`) quick-access cards & sections | Open `Главная` tab and scroll through Recent, Folders, Wishlists, Media preview | Seeded docs, canvases, wishlists, and recent photos appear in clean cards | 0 horizontal overflow, all card tap targets `>= 44px` |
| **SC-012** | Open a recent Markdown document directly from Home and return | Tap `Спецификация Wave 4` card on Home → tap Back | Editor loads content cleanly; Back returns to `Главная` | Zero 5xx errors, smooth transition |
| **SC-013** | Jump to a deep folder directly from sidebar tree | Open sidebar → expand `Проекты 2026` → tap `Макеты UI` | Drawer closes automatically; Files view opens `Макеты UI` | Back from `Макеты UI` navigates up to `Q Space Mobile` (parent) |
| **SC-014** | Navigate to Trash (`Корзина`) from sidebar and inspect deleted files | Open sidebar → tap `Корзина` | All 6+ seeded trashed files (`Черновик_старый_1.txt` .. `Скриншот_удалённый_6.png`) are listed | Hit targets `>= 44px`, 0 overflow |
| **SC-015** | Navigate to Shared With Me (`Доступные мне`) from sidebar/tab | Open `Доступные мне` | Incoming shares from `@anna_design` and `@maxim_dev` are visible | Clean layout, no broken avatars/badges |
| **SC-016** | Verify sidebar backdrop tap closes drawer cleanly | Open sidebar drawer → tap dimmed backdrop area on the right | Drawer dismisses smoothly; underlying list remains interactive | No lingering inert/pointer-events lock |

---

## Shard 2 (`SC-017` .. `SC-032`) — Files Touch Grid, Table, Multi-Select & `Pill & Circle` Geometry

| ID | User Goal | Touch Steps | Expected Visual / Functional Result | Enforced UI / 120Hz Invariants |
|---|---|---|---|---|
| **SC-017** | Pinch-out on Files grid to make cards larger (fewer columns) | In `Файлы` grid mode, perform 2-finger pinch-out gesture | Grid column count decreases smoothly (e.g. `3 → 2 → 1`) with crisp thumbnails | No horizontal overflow, `transform`-based transition |
| **SC-018** | Pinch-in on Files grid to fit more items per row | Perform 2-finger pinch-in gesture across all supported column counts | Grid column count increases (`1 → 2 → 3 → 4`) cleanly | Cards align flush within `360px` |
| **SC-019** | Enter multi-select via `400ms` long-press on a file card | Press and hold a file card for `450ms` | Card enters selected state; `FloatingMultiselectBar` appears above `.explorer-mobile-tabbar` | `FloatingMultiselectBar.bottom <= tabbar.top`, no overlap |
| **SC-020** | Drag-select across multiple rows vertically after long-press | Long-press first card (`450ms`), then drag finger down across 3 rows | All swept items become selected in one continuous gesture; auto-scroll activates near viewport bottom | Selection count increments smoothly without triggering click |
| **SC-021** | Tap a folder while multi-select is active (`selectedKeys.size >= 1`) | Select 1 file via long-press, then single-tap folder `Проекты 2026` | **Folder toggles selection and NEVER opens** (multi-selected folder tap guard!) | URL/folder path unchanged; selection count becomes `2` |
| **SC-022** | Deselect a selected folder by tapping it again in multi-select mode | Tap selected `Проекты 2026` again | Folder deselects cleanly; still stays in Files root | Selection count decrements to `1` |
| **SC-023** | Clear all selections via `FloatingMultiselectBar` close button | Tap `✕` / cancel on `FloatingMultiselectBar` | Selection resets to `0`; `FloatingMultiselectBar` hides cleanly | Normal tap-to-open folder behavior resumes |
| **SC-024** | Switch Files view from Grid to Table mode | Tap view-mode toggle button in Files topbar | List switches to 2-column mobile table; **toggle button stays neutral (NO green active tint)** | Computed background/color of toggle is neutral (not green), `>= 44×44px` |
| **SC-025** | Verify 2-column mobile table row height and zero horizontal scroll | Inspect table rows in `Файлы` (Name + Meta/Actions) | Every row is `>= 44px` tall, clean 2-column fit, zero horizontal scroll | `scrollWidth <= innerWidth`, `row.height >= 44` |
| **SC-026** | Open item context menu via corner `⋯` button on grid card | In Grid mode, tap corner `⋯` button on `Проекты 2026` | Context bottom sheet opens with actions (Открыть, Поделиться, Переименовать, Свойства, Удалить) | Corner `⋯` hit box `>= 44×44px`, doesn't trigger card open |
| **SC-027** | Open item context menu via `⋯` button on table row | In Table mode, tap `⋯` on `Спецификация Wave 4` | Context bottom sheet opens cleanly | `⋯` hit box `>= 44×44px`, 0 overlap with row text |
| **SC-028** | Verify `Pill & Circle` geometry on Files topbar action buttons | Inspect topbar icon buttons (Menu, Search, View toggle, Sort, Filter, Add) | Icon-only buttons are circular (`border-radius >= 50%` or `>= 20px`) and `>= 44×44px`; text pills are capsule-shaped (`>= 999px`) | Zero sibling bounding-box overlap at `360px` |
| **SC-029** | Select multiple items and open bulk actions in `FloatingMultiselectBar` | Select 3 items → inspect `FloatingMultiselectBar` buttons (Переместить, Поделиться, Удалить) | All bulk action buttons are `>= 44×44px`, readable, and never clipped on `360px` | `bar.width <= 360`, 0 overflow |
| **SC-030** | Open `+ Добавить` bottom sheet from Files FAB / topbar | Tap `+` button in Files | Bottom sheet opens with Create Folder, Markdown, HTML, Canvas, Kanban, Wishlist, Upload File | All menu rows `>= 44px`, no horizontal scroll |
| **SC-031** | Verify folder breadcrumb / header truncation on long Russian folder names | Open `Проекты 2026 → Q Space Mobile → Макеты UI → Финал v4` | Title truncates gracefully with ellipsis without pushing right-side action buttons off-screen | All topbar buttons stay inside `[0, 360]` |
| **SC-032** | Switch back from Table to Grid mode and verify layout preservation | Tap view-mode toggle again | Grid restores with previous column count and crisp thumbnails | Zero CLS or residual table styles |

---

## Shard 3 (`SC-033` .. `SC-048`) — Mobile Search, Keyboard-to-Filters Handoff, Sort & Zero-Twitch Sheet Physics

| ID | User Goal | Touch Steps | Expected Visual / Functional Result | Enforced UI / 120Hz Invariants |
|---|---|---|---|---|
| **SC-033** | Fit all Files topbar buttons cleanly at `360px` with `44×44px` search icon | Open `Файлы` at `360×617`; measure Search icon and all sibling topbar controls | Search trigger is `>= 44×44px` and fits alongside Menu, Title, View, Sort/Filter with `0` overlap | `0` overlaps, all buttons inside `0..360px` |
| **SC-034** | Expand mobile search bar with `>= 16px` input font (prevents iOS/WebView auto-zoom) | Tap Search icon | Search input expands smoothly with `font-size >= 16px` and auto-focuses | `parseFloat(fontSize) >= 16`, 0 horizontal overflow |
| **SC-035** | Submit search query via `Enter` and see compact query pill | Type `"Wave 4"` and press `Enter` | Search collapses to a compact query pill `"Wave 4 ×"`; list filters to matching Wave 4 items | Pill `height >= 40px`, clear button `>= 44×44px` |
| **SC-036** | Clear search query pill to restore full list | Tap `×` on compact query pill | Query clears; full Files list restores immediately | Zero stale filter badge |
| **SC-037** | Hand off from active keyboard search to Filters sheet (`blur()` before open) | Tap Search, focus input, type `"Макеты"`, then tap Filters button | Input calls `blur()` before Filters sheet opens so keyboard dismisses cleanly and sheet isn't squashed | `document.activeElement !== searchInput`, Filters sheet fully visible |
| **SC-038** | Apply type filter (e.g. `Документы` or `Вишлисты`) and inspect `ActiveFiltersStrip` | In Filters sheet, toggle resource type filter → apply | `ActiveFiltersStrip` appears with clean mobile typography, pill chips, and `"Сбросить"` control | Zero wrapping collisions, chip height `>= 36–40px`, `0` overflow |
| **SC-039** | Remove individual filter chip from `ActiveFiltersStrip` | Tap `×` on active filter chip | Chip disappears; list updates immediately | Clean re-flow without layout shift |
| **SC-040** | Sort Files by Name / Modified Date / Size via Sort bottom sheet | Tap Sort button → select `"По дате"` → toggle ascending/descending | Sort sheet closes; list re-orders cleanly | All sort option rows `>= 44px` |
| **SC-041** | Dismiss `+ Добавить` bottom sheet with `1:1` swipe-down gesture | Open `+ Добавить` sheet → drag handle downward `140px` and release | Sheet tracks finger `1:1` and dismisses smoothly | Compositor `transform` only, 0 pageerrors |
| **SC-042** | Partial swipe-down (`45px`) on `+ Добавить` sheet snaps back with **0.0px micro-twitch** | Open `+ Добавить` → drag down `45px` → release → sample `getBoundingClientRect()` for 15 rAF frames post-`transitionend` | Sheet snaps cleanly back to resting position with `0.0px` post-`transitionend` jitter | `maxPostSnapDeltaPx <= 0.5` |
| **SC-043** | Partial swipe-down (`45px`) on `Фильтры` sheet snaps back with **0.0px micro-twitch** | Open `Фильтры` → drag down `45px` → release → run `measurePostSnapStability` | Zero micro-twitch after `transitionend` | `maxPostSnapDeltaPx <= 0.5` |
| **SC-044** | Partial swipe-down (`45px`) on `Сортировка` sheet snaps back with **0.0px micro-twitch** | Open `Сортировка` → drag down `45px` → release → run `measurePostSnapStability` | Zero micro-twitch after `transitionend` | `maxPostSnapDeltaPx <= 0.5` |
| **SC-045** | Partial swipe-down (`45px`) on `⋯` Context Sheet snaps back with **0.0px micro-twitch** | Open item `⋯` sheet → drag down `45px` → release → run `measurePostSnapStability` | Zero micro-twitch after `transitionend` | `maxPostSnapDeltaPx <= 0.5` |
| **SC-046** | Partial swipe-down (`45px`) on `Поделиться` sheet snaps back with **0.0px micro-twitch** | Open `Поделиться` sheet → drag down `45px` → release → run `measurePostSnapStability` | Zero micro-twitch after `transitionend` | `maxPostSnapDeltaPx <= 0.5` |
| **SC-047** | Dismiss `⋯` Context Sheet with full `1:1` swipe-down | Open `⋯` sheet → drag down `150px` → release | Sheet dismisses completely; backdrop removed | Underlying grid immediately tappable |
| **SC-048** | Search inside a nested folder (`Проекты 2026`) and navigate back | Open `Проекты 2026`, search `"Финал"`, then clear and press Back | Scoped search works; Back returns to Files root cleanly | Zero `Главная` flash |

---

## Shard 4 (`SC-049` .. `SC-064`) — Media Feed, Albums Hero (`Fork 1A`), Dialog Verbs & Cloud Status Pill

| ID | User Goal | Touch Steps | Expected Visual / Functional Result | Enforced UI / 120Hz Invariants |
|---|---|---|---|---|
| **SC-049** | Browse 85+ seeded photos in chronological Media Feed (`Фото`) | Tap `Фото` tab; scroll through 2026, 2025, 2024 date groups | Photos `#01`..`#85` render with crisp thumbnails and date group headers | `scrollWidth <= innerWidth`, smooth scrolling |
| **SC-050** | Pinch-zoom Media Feed across multiple column steps | Perform 2-finger pinch-in and pinch-out gestures on Media grid | Grid smoothly transitions across column densities (e.g. `2 ↔ 3 ↔ 4 ↔ 5`) | No clipped tiles, 0 horizontal overflow |
| **SC-051** | Filter Media Feed by Favorites (`☆ Избранное`) | Toggle Favorites filter in Media view | Only the ~12 favorited seeded photos appear | Filter pill `>= 40px` height |
| **SC-052** | Open Albums (`Альбомы`) section and inspect all 5 seeded albums | Switch to `Альбомы` tab/section | All 5 albums (`Алтай — Осень 2026`, `Стамбул и море 2025`, `Зимняя фотосессия 2024`, `Рабочие макеты и скриншоты`, `Выходные в горах`) appear with covers and counts | Zero overflow, cover aspect ratios clean |
| **SC-053** | Open shared album `Алтай — Осень 2026` and verify clean 1-row `.dp-top` (`Fork 1A`) | Tap `Алтай — Осень 2026` | `.dp-top` topbar is a clean single row (`[ ← ]` + right actions) with **NO title/members clutter jammed into the topbar** | `.dp-top` height compact (`<= 64px`), zero text wrapping/overflow |
| **SC-054** | Verify Album Hero layout (`20–22px` title + `N фото · M участников` + avatars + `+ Добавить фото` pill) | Inspect Hero section inside `Алтай — Осень 2026` | Hero displays `20–22px` title, metadata (`20 фото · 4 участников` / avatars), and `+ Добавить фото` oval pill button | Title `19px <= fontSize <= 24px`, CTA pill `height >= 40px` |
| **SC-055** | Open personal album `Рабочие макеты и скриншоты` and verify Hero without shared avatars | Tap `Рабочие макеты и скриншоты` | Hero displays album title + photo count + `+ Добавить фото` cleanly without empty avatar strip | Clean spacing, 0 overflow |
| **SC-056** | Open Create Album dialog and verify action verb is `«Создать»` (NEVER `«Понятно»`) | Tap `+ Новый альбом` / Create Album button | Primary submit button reads `«Создать»`; **0 occurrences of `"Понятно"`** anywhere in dialog | Assert `!dialogText.includes("Понятно")` |
| **SC-057** | Actually create a new album `Тестовый альбом QA` and verify it appears | Fill `"Тестовый альбом QA"` and tap `«Создать»` | Album creates cleanly and opens/lists without error | Zero 5xx errors |
| **SC-058** | Select 3 photos in Media Feed and create album from selection (`«Создать и добавить»`) | Long-press photo → select 3 photos → tap `"В альбом"` → `"Новый альбом"` | Dialog primary button reads `«Создать и добавить»` (0 occurrences of `"Понятно"`) | Assert `!dialogText.includes("Понятно")` |
| **SC-059** | Open Rename dialog on an album or file and verify action verb is `«Переименовать»` | Open `⋯` → `Переименовать` on `Тестовый альбом QA` | Primary submit button reads `«Переименовать»` (**0 occurrences of `"Понятно"`**) | Assert `!dialogText.includes("Понятно")` |
| **SC-060** | Open Create Folder dialog in Files and verify action verb is `«Создать»` | Tap `+ Добавить` → `Новая папка` | Primary submit button reads `«Создать»` (**0 occurrences of `"Понятно"`**) | Assert `!dialogText.includes("Понятно")` |
| **SC-061** | Verify Cloud Indexing Liquid Glass status pill does not overlap FAB / bottom bar | Inspect Media view when indexing/status pill is rendered (or simulated) | Liquid Glass pill clears both FAB and `.explorer-mobile-tabbar` with visible gap | `0` bounding-box overlap with FAB & tabbar |
| **SC-062** | Dismiss Cloud Indexing Liquid Glass pill via its close button | Tap dismiss `×` on Cloud Indexing pill | Pill dismisses smoothly and stays dismissed during navigation | Close hit target `>= 44×44px` or pill dismissible cleanly |
| **SC-063** | Browse loose photos (`Без альбома`) | Filter or view loose photos `#77..#82` not in any album | Loose photos render with full thumbnails and aspect ratios (`9:16`, `16:9`, `4:3`, `1:1`) | Zero broken images (`naturalWidth > 0`) |
| **SC-064** | Navigate back from Album detail to Albums list | Tap Back `[ ← ]` in `.dp-top` inside `Алтай — Осень 2026` | Returns directly to Albums list without flashing Home | Zero `Главная` flash |

---

## Shard 5 (`SC-065` .. `SC-080`) — Instant Upload Preview (`Fork 2A`), `PhotoViewer` 1:1 Carousel & Swipeable Properties

| ID | User Goal | Touch Steps | Expected Visual / Functional Result | Enforced UI / 120Hz Invariants |
|---|---|---|---|---|
| **SC-065** | Upload a new image and see instant client blob preview in grid (`< 50ms`) | In Media/Files, trigger file input upload with a fresh PNG image | Grid immediately shows client `blob:` preview thumbnail (`< 50ms` after selection) without waiting for `media-worker` | `img.src.startsWith("blob:")` or rendered `< 50ms`, `naturalWidth > 0` |
| **SC-066** | Tap newly uploaded photo immediately to open fullscreen in `PhotoViewer` | Immediately tap the just-uploaded photo card | `PhotoViewer` opens fullscreen immediately showing the photo (no spinner block or `"Файл ещё не обработан"`) | Zero `"Файл ещё не обработан"` text, image visible |
| **SC-067** | Open seeded `processed = false` server photo (`raw_unprocessed_83.png`) | Tap `raw_unprocessed_83.png` in Media Feed | `PhotoViewer` renders the raw image directly without `"Файл ещё не обработан"` blocker | `naturalWidth > 0`, no `"Файл ещё не обработан"` |
| **SC-068** | Open seeded `processed = false` JPEG & WebP photos (`#84`, `#85`) | Swipe or open `raw_unprocessed_84.jpg` and `raw_unprocessed_85.webp` | Both raw formats render crisply inside `PhotoViewer` | `naturalWidth > 0` for both |
| **SC-069** | Swipe 1:1 horizontally across 5 consecutive photos in `PhotoViewer` 3-slot `translate3d` carousel | Open photo `#01` → perform 5 consecutive left swipes (`touchstart → touchmove → touchend`) | Carousel tracks finger `1:1` using `translate3d`; counter advances `1 из N → 2 → 3 → 4 → 5 → 6` with **zero visual cut/jump** | `transform` uses `translate3d`, no flash/jump between slides |
| **SC-070** | Swipe right in `PhotoViewer` to go back to previous photo | Swipe right twice from photo `#06` | Smoothly returns to `#05` → `#04` with `1:1` tracking | Counter decrements accurately |
| **SC-071** | Verify `PhotoViewer` 1-row circular topbar (`[ ← ]  N из M  [ ⋯ ]`) | Inspect topbar inside `PhotoViewer` | Single clean row: circular `[ ← ]`, centered `N из M` pill/counter, circular `[ ⋯ ]` | Buttons `>= 44×44px`, circular (`border-radius >= 20px`), `0` overlap |
| **SC-072** | Verify `PhotoViewer` floating bottom circular capsule (`☆`, `Поделиться`, `Свойства`, `Удалить`) | Inspect bottom action capsule in `PhotoViewer` | Floating rounded capsule with circular action buttons (`>= 44×44px`), clearing bottom safe area | `0` sibling overlaps, fits inside `360px` |
| **SC-073** | Toggle Favorite `☆` directly from `PhotoViewer` bottom capsule | Tap `☆` button in bottom capsule | Favorite state toggles visually and persists after reload | API `PATCH /api/photos/files/:id` succeeds (`200`) |
| **SC-074** | Tap image center in `PhotoViewer` to toggle chrome (immersive fullscreen) | Single-tap photo center → single-tap again | Topbar and bottom capsule fade out cleanly, then fade back in | Opacity/transform transition, no layout shift |
| **SC-075** | Open Properties Bottom Sheet (`PhotoPanel`) from `PhotoViewer` | Tap `Свойства` (`i`) button in bottom capsule | Bottom sheet slides up showing EXIF camera (`QSpace Camera / Galaxy S24 Ultra`), dimensions, date, size in crisp `15–16px` typography | Body text `>= 14–16px`, 0 horizontal overflow |
| **SC-076** | Dismiss `PhotoViewer` Properties Bottom Sheet via swipe-down gesture | Drag `PhotoPanel` handle downward `140px` and release | Sheet tracks finger `1:1` and dismisses cleanly back to `PhotoViewer` | Photo remains open; no accidental viewer close |
| **SC-077** | Partial swipe-down (`45px`) on `PhotoPanel` snaps back with `0.0px` micro-twitch | Open `PhotoPanel` → drag down `45px` → release → `measurePostSnapStability` | Sheet snaps back smoothly with zero micro-twitch | `maxPostSnapDeltaPx <= 0.5` |
| **SC-078** | Open Files Properties Bottom Sheet (`DriveFileProperties`) from `⋯` menu | In Files, open `⋯` on `Техническое задание v4.pdf` → tap `Свойства` | `DriveFileProperties` opens as swipeable bottom sheet with `15–16px` readable typography | Text `>= 14–16px`, `0` overflow |
| **SC-079** | Dismiss `DriveFileProperties` via swipe-down gesture | Drag `DriveFileProperties` handle down `140px` and release | Sheet closes smoothly without micro-twitch | Underlying Files view intact |
| **SC-080** | Close `PhotoViewer` via circular `[ ← ]` or swipe-down on photo | Tap `[ ← ]` in `PhotoViewer` topbar | Returns smoothly to exact scroll position in Media Feed | Zero `Главная` flash |

---

## Shard 6 (`SC-081` .. `SC-096`) — Mobile Share «Ссылка / Аккаунты» Under Keyboard (`Fork 3`), Shared With Me & Spaces

| ID | User Goal | Touch Steps | Expected Visual / Functional Result | Enforced UI / 120Hz Invariants |
|---|---|---|---|---|
| **SC-081** | Open Share sheet (`UnifiedSharePanel`) on `Спецификация Wave 4` | In Files, open `⋯` on `Спецификация Wave 4` → tap `Поделиться` | Share sheet opens with segmented tabs `Ссылка` / `Аккаунты` | Tabs `>= 44px` touch height, 0 overflow |
| **SC-082** | Verify `Ссылка` tab oval Copy Link CTA and public link switch | Inspect `Ссылка` tab in Share sheet | Public switch (`aria-checked`) and oval `Скопировать ссылку` CTA are clearly visible and tappable | CTA `height >= 44px`, capsule border-radius |
| **SC-083** | Copy share link and see non-intrusive confirmation feedback | Tap `Скопировать ссылку` oval CTA | Button or toast confirms `"Скопировано"` without layout jump | Zero uncaught clipboard error |
| **SC-084** | Switch to `Аккаунты` tab in Share sheet | Tap `Аккаунты` segmented tab | Invite form (`@handle` / email input + role pill `Чтение ▾` + circular `[ → ]` send button) appears cleanly | All controls `>= 44px` height, 0 overlap |
| **SC-085** | Keep invite row 100% visible above on-screen keyboard (`360×340` visible viewport) (`Fork 3`) | Resize/emulate visualViewport keyboard (`360×340`) while focused on `@handle` input and type `@anna` | `@handle` input + role pill `Чтение ▾` + circular `[ → ]` send button stay **100% inside `[0, 340]` visible viewport** above keyboard | `el.bottom <= 340` for input, role pill, and send button |
| **SC-086** | Change invite role pill (`Чтение ▾` → `Редактирование`) under keyboard | Tap role pill while in `Аккаунты` tab and pick `Редактирование` | Role updates cleanly without collapsing sheet | Role pill `>= 40–44px` height |
| **SC-087** | Submit collaborator invite via circular `[ → ]` send button | Type collaborator email/handle → tap circular `[ → ]` button | Collaborator added to access list; input clears | Circular send button `>= 44×44px`, 0 5xx errors |
| **SC-088** | Verify `Доступ есть у N человек ▸` defaults **collapsed** on 4-person shared resource | Open Share → `Аккаунты` on `Проекты 2026` (shared with 4 collaborators) | Access list shows collapsed summary `Доступ есть у 4 человек ▸` by default so invite input stays compact | Individual 4 grant rows hidden until expanded |
| **SC-089** | Expand and collapse `Доступ есть у 4 человек ▸` on tap | Tap `Доступ есть у 4 человек ▸` → inspect 4 collaborators → tap again to collapse | All 4 collaborators (`Анна Дизайн`, `Максим Разработчик`, `Елена Продакт`, `Дмитрий QA`) display with role selectors; second tap collapses cleanly | Touch target `>= 44px`, zero overflow |
| **SC-090** | Open Share sheet on an Album (`Алтай — Осень 2026`) | Inside `Алтай — Осень 2026`, tap Share action | `UnifiedSharePanel` opens with album link + 4 participants in `Аккаунты` | Consistent `Pill & Circle` styling |
| **SC-091** | Browse `Доступные мне` (Shared With Me) incoming resources | Open `Доступные мне` tab/section | Shows `Дизайн-ревью Wave 4 от Анны`, `Брендбук Q Space 2026`, `Референсы UI от Анны`, `Профиль 120Hz Android`, `Схема API v4 от Максима` | Zero horizontal overflow, readable owner badges |
| **SC-092** | Filter `Доступные мне` by type / search | Use filter chips or search inside `Доступные мне` | List narrows accurately to matching shared resources | Filter chips `>= 40px` height |
| **SC-093** | Open an incoming shared Markdown document (`Брендбук Q Space 2026`) | Tap `Брендбук Q Space 2026` in `Доступные мне` | Document opens in viewer/editor with read-only or edit role indicator | Back returns to `Доступные мне` |
| **SC-094** | Open an incoming shared Album (`Референсы UI от Анны`) | Tap `Референсы UI от Анны` | Shared album opens with Anna's 3 reference photos rendered | `naturalWidth > 0`, clean Hero |
| **SC-095** | Handle pending incoming share invite accept/decline controls (when notifications/invites active) | Inspect incoming invites section / `NotificationBell` invites tab | Pending invites display `Принять` / `Отклонить` buttons `>= 44px` height; acting updates state cleanly | Zero 5xx errors, clean state transition |
| **SC-096** | Verify `Поделиться` sheet closes cleanly via swipe-down or close button | Dismiss Share sheet | Returns to underlying view with no stuck backdrop or focus trap | Zero residual overlays |

---

## Shard 7 (`SC-097` .. `SC-112`) — Settings Horizontal Swipe, Themes, Winter Physics, Wishlists & Editors

| ID | User Goal | Touch Steps | Expected Visual / Functional Result | Enforced UI / 120Hz Invariants |
|---|---|---|---|---|
| **SC-097** | Navigate Settings tabs via horizontal swipe left | Open `Настройки`; swipe left across the Settings content area | Active Settings tab advances to the next tab smoothly | Horizontal swipe gesture recognized cleanly |
| **SC-098** | Verify `.settings-nav` active pill auto-scrolls into view on swipe | Swipe left through all Settings tabs (`Профиль`, `Внешний вид`, `Уведомления`, `Устройства`, etc.) | `.settings-nav` automatically scrolls so active pill is always centered/visible inside `0..360px` | `activePill.left >= 0 && activePill.right <= 360` |
| **SC-099** | Swipe right through Settings tabs back to first tab | Swipe right repeatedly | Active tab steps backward cleanly to first tab | `.settings-nav` scrolls back smoothly |
| **SC-100** | Verify vertical scroll axis-lock guard inside Settings | Scroll vertically down/up inside a tall Settings tab (with slight diagonal drift) | Vertical scroll moves page content WITHOUT accidentally switching horizontal Settings tabs | Active tab index unchanged during vertical scroll |
| **SC-101** | Toggle Dark ↔ Light theme in Settings | Tap Light theme option, verify CSS tokens, then toggle back to Dark theme | Background/surface/text contrast updates cleanly across app; `ResourceLoader` adopts theme color | No unreadable low-contrast text, theme persists |
| **SC-102** | Verify `ResourceLoader` rotates smoothly with theme-appropriate color | Trigger route load / inspect `ResourceLoader` spinner | Rotating loader uses current theme accent/foreground token (not hardcoded invisible color) | Compositor `transform: rotate(...)` |
| **SC-103** | Verify mobile Winter snow scatter & snowdrift tap-poof (when winter mode active) | Enable Winter effects (if toggleable) and tap snowdrift / canvas area | Snowflakes scatter naturally; tapping snowdrift triggers poof animation without blocking UI taps | `pointer-events` never blocks interactive buttons |
| **SC-104** | Tap holiday garland bulbs to light them up | Tap garland bulb elements in header (when winter garland enabled) | Tapped bulb toggles lit glow state cleanly | Zero layout shift (`CLS === 0`) |
| **SC-105** | Open seeded Wishlist `Новый год 2027 — Подарки` and verify unlit glass baubles | Open `Новый год 2027 — Подарки` from Files/Home | Wishlist renders 5 gifts with prices/notes; unlit glass baubles look clean and legible on `360px` | Zero horizontal overflow, cards align cleanly |
| **SC-106** | Toggle Wishlist spoil-eye button (`>= 44×44px`) on reserved gifts | Tap subtle spoil-eye button on `Наушники Sony WH-1000XM6` (reserved by Anna) | Reveals reservation status & spoiler comment (`"Уже заказала, приедут к 29 декабря!"`), second tap hides | Spoil-eye hit box `>= 44×44px` |
| **SC-107** | Open a Wishlist gift detail / edit sheet | Tap `Кофемолка Comandante C40 MK4` | Gift details (price `28 500 ₽`, URL, note) open cleanly on `360px` | All buttons `>= 44px`, dismissible |
| **SC-108** | Open Canvas `Карта экранов Mobile v4` on mobile | Tap `Карта экранов Mobile v4` in `Макеты UI` | Canvas toolbar & viewport render cleanly on `360px`; pinch/pan works; Back returns cleanly | Zero overflow, `>= 44px` topbar Back |
| **SC-109** | Open Markdown editor `Спецификация Wave 4` and toggle checklist item | Open `Спецификация Wave 4`, scroll content, tap Back | Markdown renders headings, lists, checklists cleanly; mobile outline/topbar buttons `>= 44px` | Zero 5xx errors, no overflow |
| **SC-110** | Open Kanban board `Спринт Wave 4 — Mobile UX` on mobile | Tap `Спринт Wave 4 — Mobile UX` | Columns and cards render with clean horizontal column scroll (not broken page overflow) | `documentElement.scrollWidth <= innerWidth` |
| **SC-111** | Open `NotificationBell` popover/sheet and switch tabs | Tap `NotificationBell` in topbar | Bell sheet opens cleanly (`>= 44×44px` trigger), tabs & notification rows readable at `360px` | Zero overflow, dismisses on Back/backdrop |
| **SC-112** | Restore a file from Trash (`Корзина`) and verify it leaves Trash | Open `Корзина`, tap `⋯` on `Копия_заметки_5.txt` → `Восстановить` | File restores cleanly and disappears from Trash list | Toast confirms restore, zero 5xx |

---

## Shard 8 (`SC-113` .. `SC-128`) — 120Hz Frame-Pacing (`8.33ms`), Compositor Layer & Global Mobile Geometry Invariants

| ID | User Goal | Touch Steps | Expected Visual / Functional Result | Enforced UI / 120Hz Invariants |
|---|---|---|---|---|
| **SC-113** | Profile rAF frame-delta & CLS during Explorer Drawer open/close | Measure `requestAnimationFrame` deltas + `PerformanceObserver('layout-shift')` while opening & closing Explorer drawer | Smooth compositor-driven animation, zero layout shift | `CLS === 0`, p95 frame delta within budget, no main-thread stall `> 50ms` |
| **SC-114** | Profile rAF frame-delta & CLS during Wishlist open transition | Navigate from Files/Home into `Новый год 2027 — Подарки` while profiling rAF & CLS | Smooth entrance, zero unexpected layout shift | `CLS <= 0.01`, zero `pageerror` |
| **SC-115** | Profile rAF frame-delta & post-`transitionend` stability during `UiModal` snap-back | Partial swipe (`45px`) + release on `UiModal` bottom sheet while profiling 15 post-snap frames | Smooth snap-back with `0.0px` post-`transitionend` micro-twitch | `maxPostSnapDeltaPx <= 0.5`, `CLS === 0` |
| **SC-116** | Profile rAF frame-delta during `PhotoViewer` 1:1 horizontal swipe | Swipe across 3 photos in `PhotoViewer` while recording rAF deltas | 1:1 `translate3d` tracking with zero frame drops or layout shifts | `CLS === 0`, `transform` compositor layer verified |
| **SC-117** | Profile rAF frame-delta during Settings horizontal tab swipe | Swipe between Settings tabs while recording rAF deltas & CLS | Smooth tab transition and `.settings-nav` pill scroll | `CLS === 0`, no main-thread freeze |
| **SC-118** | Verify `WinterSnowfall` rAF loop pauses during active transitions | Monitor canvas redraw / rAF pause hook while opening drawer or modal when Winter mode is on | Snowfall pauses during active transition and resumes cleanly after | Reduced main-thread work during transition |
| **SC-119** | Full-DOM geometry sweep on **Home (`Главная`)** at `360×617` (Mobile Chrome) | Run `assertMobileInvariants(page, "Home 360x617")` | `scrollWidth <= 360`, all interactive controls `>= 44×44px` (inline pills `>= 40px`), `0` sibling overlaps | Strict oracle pass |
| **SC-120** | Full-DOM geometry sweep on **Files Grid & Table** at `360×617` (Mobile Chrome) | Run `assertMobileInvariants` on both Grid and Table views | Zero overflow, all topbar/row/tabbar targets `>= 44px`, `0` overlaps | Strict oracle pass |
| **SC-121** | Full-DOM geometry sweep on **Media Feed & Album Hero** at `360×617` (Mobile Chrome) | Run `assertMobileInvariants` on `Фото` and `Алтай — Осень 2026` | Zero overflow, clean `.dp-top` and Hero geometry | Strict oracle pass |
| **SC-122** | Full-DOM geometry sweep on **PhotoViewer & Properties Sheet** at `360×617` | Run `assertMobileInvariants` on open `PhotoViewer` and `PhotoPanel` | Circular topbar + floating bottom capsule + `15–16px` sheet pass all checks | Strict oracle pass |
| **SC-123** | Full-DOM geometry sweep on **Share Sheet & Settings** at `360×617` | Run `assertMobileInvariants` on `UnifiedSharePanel` (`Ссылка` & `Аккаунты`) and `Настройки` | Zero overflow, `>= 44px` controls, `0` overlaps | Strict oracle pass |
| **SC-124** | Full-DOM geometry sweep on **Android APK `360×780` + Safe Areas (`top: 35px, bottom: 15px`)** — Home & Files | Inject `--sat: 35px; --sab: 15px` (and `env(safe-area-inset-*)` shim) at `360×780` | Topbar clears `35px` status bar; `.explorer-mobile-tabbar` clears `15px` gesture bar | `topbar.top >= 35` (or padding-top >= 35), `tabbar` clears bottom inset |
| **SC-125** | Full-DOM geometry sweep on **Android APK `360×780` + Safe Areas** — Media, Album Hero & PhotoViewer | Sweep `Фото`, `Алтай — Осень 2026`, and `PhotoViewer` at `360×780` with safe areas | Topbar and bottom capsule clear top `35px` and bottom `15px` insets with `0` clipping | Strict oracle pass |
| **SC-126** | Full-DOM geometry sweep on **Android APK `360×780` + Safe Areas** — Wishlist, Share & Settings | Sweep `Новый год 2027 — Подарки`, `UnifiedSharePanel`, and `Настройки` at `360×780` | Zero clipping under status bar or gesture bar; `0` overlaps | Strict oracle pass |
| **SC-127** | Global `Pill & Circle` border-radius compliance audit across all topbars, capsules & CTAs | Inspect computed `border-radius` of icon-only buttons and pill CTAs across all main views | Icon buttons use circular radius (`>= 50%` or `>= min(w,h)/2 - 2`); pill CTAs use `>= 18px` / `999px` | Zero sharp-cornered legacy `4px` regression buttons in mobile chrome |
| **SC-128** | End-to-end zero-error console/network integrity sweep across full user tour | Tour Home → Files → Deep Folder → Media → Album → PhotoViewer → Share → Wishlist → Settings → Trash | Zero uncaught `pageerror`, zero `5xx` responses, zero broken images (`naturalWidth === 0`) | Clean final telemetry report |
