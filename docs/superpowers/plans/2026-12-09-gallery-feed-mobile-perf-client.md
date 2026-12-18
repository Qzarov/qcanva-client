# Стабильная и плавная лента галереи — план реализации (клиент)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** лента «Медиа» на телефоне строит каркас заранее, заполняет его кусками без сдвига видимых плиток и грузит превью видимых плиток первыми.

**Architecture:** два PR. **PR C1** (не зависит от хаба): куски данных фиксированного размера с плейсхолдерами точной высоты в `photoGridLayout.ts`, единый планировщик превью `thumbScheduler.ts`, синхронная привязка прокрутки, заглушки `thumbhash`, отложенные счётчики сайдбара. **PR C2** (после мержа хаба, план `/home/vlad/Code/suka_pizdec/canvas-server-back/docs/superpowers/plans/2026-12-09-gallery-unified-feed-hub.md`): лента с `sources=qspace,yandex`, сегменты чужих папок, `thumbUrl`, плашка индексации и чип «Найдено ещё N», избранное и поиск Яндекса через хаб.

**Tech Stack:** Vue 3.5 + TypeScript, Vite, vitest 4, Playwright, Capacitor (Android WebView).

**Spec:** `/home/vlad/Code/suka_pizdec/qcanva-client/docs/superpowers/specs/2026-12-09-gallery-feed-mobile-perf-design.md` (разделы 6, 7, 8).

## Global Constraints

- C1: ветка `feat/gallery-feed-stable-client`; C2: ветка `feat/gallery-unified-feed-client` — каждая от свежего `origin/q-space` (C2 — **после** мержа хаба и C1), свой worktree, `node_modules` — симлинк (`ln -s ../qcanva-client/node_modules node_modules`). Draft-PR в `q-space`, не стеком, не мержить.
- Без упоминаний ИИ и без `Co-Authored-By`.
- Проверки: `npm run test:unit -- --maxWorkers=2`; `npm run build` (единственная проверка типов). Не запускать сборку и vitest одновременно. Перед ними — `free -g` ≥ 8.
- i18n: каждый новый ключ — и в `ru`, и в `en` (`src/composables/useI18n.ts`).
- HTTP только через `src/api/*`; типы хаба — из `src/api/hub-types.ts` после `npm run api:types` (`hub-schema.d.ts` руками не править).
- `src/views/DashboardView.vue` целиком не читать.
- Размер куска: `FEED_CHUNK_SIZE = 200` (= текущий `PAGE_SIZE`).
- Планировщик превью: `maxConcurrent = 6`; отмена идущих загрузок дальше 1 высоты экрана от видимой области; «бросок» — скорость выше `2` px/мс, новые загрузки ждут `100` мс покоя (пороги — константы, уточняются замером).
- Предзагрузка кусков данных: на расстоянии 2 высот экрана, до 2 одновременно, ближайшие первыми.
- Отложенные запросы сайдбара: после события `first-screen-ready` или через `1500` мс, что раньше.
- Приёмка скорости (C2): превью всех видимых плиток первого экрана ≤ 2 с от открытия «Медиа», стенд, «Slow 4G», тёплый кэш хаба, холодный кэш телефона.
- Headless-браузеры — только `systemd-run --user --scope -p MemoryMax=3G -p MemorySwapMax=0` и `--js-flags=--max-old-space-size=1024`.

## Review Focus

1. Группа ровно из 200 / 201 / 0 фото (граница куска, пустая группа из сводки) → высота каркаса точная, без лишней пустой строки и без «вечного» плейсхолдера. Тест — Task 1.
2. Пользователь тянет скраббер в середину месяца из 3000 фото → грузится только нужный кусок (по смещению), видимые плитки не прыгают, когда приходят соседние куски. Тест — Task 3.
3. Изменение ширины (поворот телефона, pinch-zoom) во время загрузки кусков → каркас пересчитан, привязка держит ту же плитку у верхнего края. Тест — Task 3.
4. Превью вернуло ошибку (протухший токен) → одна повторная попытка со свежим токеном, затем заглушка «нет превью»; слот планировщика освобождён и не «залипает». Тест — Task 2.
5. Фото без `thumbhash` и необработанные (`processed=false`) → нейтральная заглушка, без ошибок декодирования; битая строка `thumbhash` не роняет ленту. Тест — Task 5.

---

## PR C1 — каркас, планировщик, привязка (без хаба)

### Task 1: Каркас с кусками в `photoGridLayout.ts`

**Files:**
- Modify: `src/components/photos/photoGridLayout.ts`, `src/components/photos/photoGridLayout.test.ts`

**Interfaces:**
- Produces:
  - `export const FEED_CHUNK_SIZE = 200;`
  - `export type UnitData = { count: number; chunks: ReadonlyMap<number, FeedItem[]>; segments?: FeedSegmentLayout[] }` — `chunks.get(i)` = элементы смещений `[i*FEED_CHUNK_SIZE, …)` в порядке хаба.
  - `export type FeedSegmentLayout = { key: string; count: number; share?: { rootFolderId: string; rootName: string; ownerName: string } }` (заполняется только в C2).
  - `export function unitFromList(items: FeedItem[]): UnitData` — для полностью загруженных списков (режим папки Яндекса, внешние элементы): `count = items.length`, список нарезан на куски по `FEED_CHUNK_SIZE` (все загружены).
  - `LayoutInput.units: Map<string, UnitData | undefined>` заменяет `LayoutInput.items` (`undefined` = ничего не загружено, как сейчас).
  - `Row.kind === 'placeholder'` получает `chunkIndexes: number[]` (какие куски закрывает) — по ним лента знает, что грузить.
  - Правила раскладки:
    - «квадраты»: позиция элемента с индексом `i` в единице детерминирована (`row = floor(i / cols)`); незагруженные целые строки сливаются в одну строку `placeholder`; частично загруженная строка — строка `tiles` с загруженными плитками на их точных `left` (пустые места остаются фоном). Итоговая высота единицы зависит только от `count`.
    - «по пропорциям»: загруженный кусок раскладывается justified, незагруженный — плейсхолдер оценочной высоты `ceil(n / perRowEstimate) * (rowHeight + gap) - gap` (`perRowEstimate` — как у текущего плейсхолдера); граница куска = перенос строки.
    - Пока `segments` нет (C1): свои/чужие делятся по загруженным элементам как сейчас (`layoutUnitContent`), плейсхолдеры незагруженных кусков стоят в конце своих. Известное ограничение C1: полоса чужой папки может появиться при догрузке куска; уходит в C2.
    - Есть `segments` (C2): каждый сегмент — своя последовательность (полоса `share` + плитки), индексы элементов идут сквозь сегменты по порядку хаба.

- [ ] **Step 1: Write the failing tests** в `photoGridLayout.test.ts`:
  - `square: unit height depends only on count` — `count=450`, куски `{0}` vs `{0,1,2}` → одинаковые `top` первой строки следующей группы и `totalHeight`.
  - `square: loading a chunk never moves already placed tiles` — раскладка с `{0}`, затем `{0,1}` → у каждой плитки из куска 0 тот же `top`/`left`.
  - `square: boundaries 0/200/201` — `count=0` → нет строк единицы (только заголовок, если группа есть в сводке); `count=200` полный → нет `placeholder`; `count=201` с `{0}` → один `placeholder` с `chunkIndexes=[1]` высотой ровно одной строки.
  - `placeholder lists missing chunks` — `count=1000`, загружен `{2}` → плейсхолдеры с `chunkIndexes` `[0,1]` и `[3,4]`.
  - `ratio: chunk boundary breaks row` — последняя строка куска 0 не содержит элементов куска 1.
  - `unitFromList keeps current layout` — снимок раскладки старых тестов совпадает.
- [ ] **Step 2:** `npx vitest run src/components/photos/photoGridLayout.test.ts` — FAIL.
- [ ] **Step 3:** Реализовать по Interfaces; `visibleRows`, `anchorAt`, `restoreAnchor` — без смены сигнатур.
- [ ] **Step 4:** Тот же прогон — PASS.
- [ ] **Step 5:** Commit `feat(gallery): chunked feed skeleton with exact placeholder heights`.

### Task 2: Планировщик превью `thumbScheduler.ts`

**Files:**
- Create: `src/components/photos/thumbScheduler.ts`, `src/components/photos/thumbScheduler.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type ThumbTask = { id: string; top: number; bottom: number };
  export type ThumbSchedulerInput = {
    tasks: ThumbTask[];          // все плитки в окне (видимая область + запас)
    viewportTop: number; viewportBottom: number;
    direction: 1 | -1;           // 1 — листаем вниз
    velocityPxPerMs: number; now: number;
  };
  export interface ThumbScheduler {
    update(input: ThumbSchedulerInput): void;
    isGranted(id: string): boolean;     // можно ставить src
    onLoaded(id: string): void;         // слот освобождён, id помнится как загруженный
    onError(id: string): 'retry' | 'failed'; // первая ошибка → 'retry' (слот освобождён, id снова в очереди), вторая → 'failed'
    dispose(): void;
  }
  export function createThumbScheduler(opts: {
    maxConcurrent: number; flingVelocityPxPerMs: number; settleMs: number;
    onChange: () => void;               // вызывается, когда набор разрешённых изменился
    timers?: { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout };
  }): ThumbScheduler;
  ```
  - Приоритет: пересекающие видимую область (по `top`) → запас по `direction` (по расстоянию) → запас против направления.
  - Отзыв разрешения: задача исчезла из `tasks` или её расстояние до видимой области больше `viewportBottom - viewportTop` → `isGranted=false`, слот свободен.
  - «Бросок»: `velocityPxPerMs > flingVelocityPxPerMs` → новые разрешения не выдаются; через `settleMs` без новых `update` с высокой скоростью — выдаются.
  - Загруженные (`onLoaded`) остаются `isGranted=true`, пока в `tasks`, и не занимают слот.

- [ ] **Step 1: Write the failing tests** (фейковые таймеры):
  - `grants visible first, at most maxConcurrent` — 30 задач, 6 видимых → разрешены ровно 6 видимых.
  - `prefers scroll direction for overscan` — 2 видимых уже загружены, запас сверху и снизу, `direction=1` → разрешены нижние.
  - `does not grant during fling, grants after settle` — `velocity=5` → 0 разрешений; +100 мс → 6.
  - `revokes far-away in-flight` — задача ушла за 1 экран → `isGranted=false`, слот достался видимой.
  - `retry once then failed` — `onError` → `'retry'`, повторно → `'failed'`, слот свободен.
- [ ] **Step 2:** `npx vitest run src/components/photos/thumbScheduler.test.ts` — FAIL.
- [ ] **Step 3:** Реализовать.
- [ ] **Step 4:** Прогон — PASS.
- [ ] **Step 5:** Commit `feat(gallery): visibility-first thumbnail scheduler`.

### Task 3: Лента на кусках, планировщике и синхронной привязке

**Files:**
- Modify: `src/components/photos/PhotosFeed.vue`, `src/api/photos.ts` (+ `src/api/photos.mock.ts`), `src/components/photos/PhotosFeed.test.ts`

**Interfaces:**
- Consumes: Task 1 (`UnitData`, `FEED_CHUNK_SIZE`, `chunkIndexes`), Task 2 (`createThumbScheduler`).
- Produces:
  - `PhotosApi.itemsAt(p: FeedParams, group: string, sub: string | null, offset: number, limit: number): Promise<{ items: FeedItem[] }>` — хаб: курсор `base64url(JSON.stringify({ o: offset }))` (формат `canvas-server-back/src/photos/feed-query.ts` `encodeCursor`); мок: `offset` напрямую.
  - В `PhotosFeed.vue`: `loadChunk(group: string, sub: string | undefined, chunk: number): Promise<void>` заменяет `loadUnit`/`queueNextUnitPage`/`loadAll` (`loadAll` = все куски единицы по порядку). Состояние: `units: Map<unitKey, { count; chunks: Map<number, FeedItem[]> }>` вместо `items` + `cursors`. Очередь — существующий `pump` по `distanceTo`, `MAX_CONCURRENT` для кусков = 2, окно предзагрузки = 2 высоты экрана.
  - Превью: `thumbScheduler` (один на ленту) получает плитки из `visibleRows(..., effectiveOverscan)`; `<img>` получает `src` только при `isGranted(fileId)`; у видимых — `fetchpriority="high"`. Для своих фото URL берётся `renditionUrl` в момент выдачи разрешения. Удаляются `requestThumb`, `syncVisibleExternalThumbs`, `pumpExternalThumbQueue`, `cancelOutOfViewportExternalThumbs`, `externalThumbQueue`, `activeExternalThumbs` (замена — планировщик).
  - Привязка: в `relayout()` новая раскладка и `scroller.scrollTop = target` выставляются в одном синхронном проходе (без `nextTick`); `anchorAt` учитывает строки `placeholder` (якорь — индекс в единице, а не только `fileId`).
  - Скорость прокрутки для планировщика — по `onScroll` (`delta / dt`).

- [ ] **Step 1: Write the failing tests** в `PhotosFeed.test.ts` (мок `photosApi`):
  - `loads only the chunk under a scrubber jump` — единица `count=3000`, прыжок к смещению 1500 → вызван `itemsAt(..., 1400, 200)` и не вызваны смещения 0…1200.
  - `visible tiles keep their screen position when neighbour chunks arrive` — снять `top - scrollTop` плиток на экране, дорезолвить соседние куски → разница 0.
  - `resize keeps anchored tile at top` — сменить ширину → та же плитка у верхнего края (±1 px).
  - `at most 6 img have src at once` — 40 плиток в окне, ни одна не загружена → ≤ 6 `img[src]`.
  - `thumb error retries once with fresh token` — первая ошибка → `invalidateRenditionToken` + новый `renditionUrl`; вторая → заглушка, слот свободен.
- [ ] **Step 2:** `npx vitest run src/components/photos/PhotosFeed.test.ts` — FAIL.
- [ ] **Step 3:** Реализовать; адаптировать затронутые старые тесты (`PhotosFeed.test.ts`, `GalleryUxV2Regression.test.ts`, `MobilePhotosTouchAndBack.test.ts`) только там, где они проверяли удалённые внутренности, не поведение.
- [ ] **Step 4:** `npm run test:unit -- --maxWorkers=2` — PASS.
- [ ] **Step 5:** Commit `feat(gallery): chunked loading, thumbnail scheduler and same-frame anchoring`.

### Task 4: Проверка отмены загрузок в Android WebView

**Files:**
- Create: `/home/vlad/Code/suka_pizdec/.agy/gallery-webview-cancel.md` (отчёт, не в репо)

- [ ] **Step 1:** Собрать debug-APK из ветки C1 (`free -g` ≥ 8, `npm run android:build:debug`), поставить на телефон или эмулятор (`hw.ramSize=2048`).
- [ ] **Step 2:** Через `/home/vlad/Code/suka_pizdec/tools/webview-cdp.py` снять сетевой журнал при быстрой прокрутке ленты на 30+ экранов: сколько запросов превью отменено (`canceled`) после ухода плитки за экран.
- [ ] **Step 3:** Если отмена не происходит — переделать выдачу картинок в планировщике на `fetch` + `AbortController` → `blob:`-URL (с отзывом `URL.revokeObjectURL` при размонтировании) и повторить Step 2. Иначе — ничего не менять.
- [ ] **Step 4:** Отчёт с цифрами до/после; commit только если был Step 3: `fix(gallery): abort off-screen thumbnail fetches in WebView`.

### Task 5: Заглушки `thumbhash` и плавное появление

**Files:**
- Create: `src/components/photos/thumbhashPlaceholder.ts`, `src/components/photos/thumbhashPlaceholder.test.ts`
- Modify: `package.json`/`package-lock.json` (зависимость `thumbhash`), `src/components/photos/PhotosFeed.vue`

**Interfaces:**
- Produces: `thumbhashDataUrl(hash: string | null | undefined): string | null` — base64 → `thumbHashToDataURL`; LRU-кэш на 2000 записей; любая ошибка декодирования → `null`.
- В плитке: фон `background-image: url(<thumbhashDataUrl>)` + `background-size: cover`, пока картинка не загружена; появление картинки — `opacity` 0→1 за 150 мс, без влияния на размеры.

- [ ] **Step 1: Write the failing tests:** `decodes valid thumbhash to data url`; `returns null for null/empty`; `returns null for garbage string without throwing`; `caches by hash` (второй вызов не декодирует).
- [ ] **Step 2:** Прогон — FAIL.
- [ ] **Step 3:** `npm install thumbhash` (проверить, что `postinstall`/`patch-package` проходит), реализовать, подключить в плитку.
- [ ] **Step 4:** `npx vitest run src/components/photos/thumbhashPlaceholder.test.ts src/components/photos/PhotosFeed.test.ts` — PASS.
- [ ] **Step 5:** Commit `feat(gallery): thumbhash placeholders for tiles`.

### Task 6: Порядок стартовых запросов, документация, PR C1

**Files:**
- Modify: `src/components/photos/PhotosFeed.vue` (событие `first-screen-ready`), `src/components/photos/DrivePhotos.vue` (`refreshSidebarCounts`, загрузка корзины/альбомов — после события или 1500 мс), `src/components/photos/DrivePhotos.test.ts`, `docs/features.md`, `docs/architecture.md`

**Interfaces:**
- Produces: `PhotosFeed` эмитит `first-screen-ready` один раз за обновление ленты — когда у всех плиток, пересекающих видимую область, картинка загружена или помечена как недоступная.

- [ ] **Step 1: Write the failing test** в `DrivePhotos.test.ts`: `sidebar counts wait for first screen` — до события `photosApi.summary` вызван 1 раз (лента); после события (или +1500 мс фейковых таймеров) — ещё 4.
- [ ] **Step 2:** Прогон — FAIL. **Step 3:** Реализовать. **Step 4:** PASS.
- [ ] **Step 5:** Документация: `docs/features.md` (поведение ленты), `docs/architecture.md` (куски, планировщик), строка «Сверено с …».
- [ ] **Step 6:** `free -g`; `npm run test:unit -- --maxWorkers=2`; затем `npm run build`; `/home/vlad/Code/suka_pizdec/tools/docs-check <worktree>` — всё зелёное.
- [ ] **Step 7:** Commit `feat(gallery): defer sidebar requests until first screen`; push; draft-PR C1 в `q-space`; строка в статус-документе qcanva.

---

## PR C2 — единая лента (после мержа хаба и C1)

### Task 7: Типы и API-слой

**Files:**
- Modify: `src/api/hub-schema.d.ts` (только `npm run api:types`), `src/api/photos.ts`, `src/api/photos.mock.ts`, `src/api/yandexDisk.ts`, `src/api/photos.test.ts`, `src/api/yandexDisk.test.ts`

**Interfaces:**
- Consumes (хаб): `sources`, `FeedSummaryResponse.yandex`, `FeedGroupSub.segments`, `FeedItem.source/previewSrc/thumbUrl`, `POST /yandex-disk/media/lookup`, `GET /yandex-disk/media/search`.
- Produces:
  - `FeedParams.sources?: Array<'qspace' | 'yandex'>` — сериализуется как `sources=qspace,yandex`.
  - Решение исполнителя 2026-12-10 (хаб, спека 5.2): сегменты в сводке и порядок «сначала свои» в `/items` хаб включает **только при явном `sources`**; без параметра — прежний ответ. Поэтому клиент C2 передаёт `sources` **всегда**: `['qspace','yandex']` там, где подмешивается Яндекс, иначе `['qspace']`.
  - `photosApi.summary(p)` → `{ groups; yandex?: { state: 'disconnected'|'idle'|'indexing'|'ready'|'error'; indexed: number; lastFullAt: string | null } }`.
  - `thumbSrcFor(item: FeedItem): string | null` в `photos.ts`: `previewSrc` (Яндекс) → абсолютный URL через `resolveDownloadUrl`; `thumbUrl` (свои) → то же, без запроса токенов; иначе — `null` (лента берёт `renditionUrl`).
  - `yandexDisk.lookupMedia(paths: string[]): Promise<FeedItem[]>`, `yandexDisk.searchMedia(q: string, limit?: number): Promise<FeedItem[]>`.

- [ ] **Step 1:** `git -C ../canvas-server-back show origin/q-space:docs/api/openapi.json > .agy/openapi.json && npm run api:types -- .agy/openapi.json`.
- [ ] **Step 2: Write the failing tests:** `serializes sources`; `summary exposes yandex state`; `thumbSrcFor prefers thumbUrl and skips token request`; `lookupMedia posts paths`; `searchMedia encodes query`.
- [ ] **Step 3:** Прогон — FAIL. **Step 4:** Реализовать (мок: `sources` и `segments` поддержать минимально — Яндекс-элементы мока с `previewSrc`). **Step 5:** PASS.
- [ ] **Step 6:** Commit `feat(gallery): api for unified feed`.

### Task 8: Единая лента в разделе «Все фото» и сегменты

**Files:**
- Modify: `src/components/photos/DrivePhotos.vue`, `src/components/photos/PhotosFeed.vue`, `src/components/photos/photoGridLayout.ts`, тесты `DrivePhotos.test.ts`, `PhotosFeed.test.ts`, `photoGridLayout.test.ts`

**Interfaces:**
- Consumes: Task 7; Task 1 `UnitData.segments`.
- Produces:
  - Когда `isPhotoSectionWithYandex` и Яндекс подключён — `params.sources = ['qspace','yandex']`; `supplementaryItems` для этого раздела больше не передаётся; `useYandexMediaLibrary` при открытии галереи не грузится. Альбомы с Яндексом (`albumYandexFeedItems`) и «Избранное» — как раньше (через `supplementaryItems`).
  - `UnitData.segments` заполняется из сводки; раскладка — по правилу Task 1 для сегментов. Во всех разделах ленты запросы `summary`/`items` идут с явным `sources` (см. Task 7), иначе хаб не отдаёт сегменты.
  - Яндекс-элементы ленты идут через тот же планировщик и `thumbSrcFor` (без `noReferrer`: адрес хаба).
  - Удалить ставшие мёртвыми `mergeFeedGroups`, слияние в `filteredItemsMap`, `isGatedExternalPreviewUrl`-ветки, если они больше нигде не нужны (проверить поиском).

- [ ] **Step 1: Write the failing tests:**
  - `all photos requests unified feed when yandex connected` — `summary` вызван с `sources` `['qspace','yandex']`, `yandexLib.ensureLoaded` не вызван.
  - `album with yandex sources still uses supplementary items`.
  - `segments: share bar is placed before its items arrive` — сводка с `segments=[own 250, root 3]`, загружен только кусок 0 → строка `share` уже на месте, её `top` не меняется после загрузки кусков 1.
  - `yandex tile uses previewSrc via scheduler`.
- [ ] **Step 2:** FAIL. **Step 3:** Реализовать. **Step 4:** `npm run test:unit -- --maxWorkers=2` — PASS.
- [ ] **Step 5:** Commit `feat(gallery): unified hub feed for all photos`.

### Task 9: Плашка индексации и чип «Найдено ещё N»

**Files:**
- Modify: `src/components/photos/DrivePhotos.vue` или `PhotosFeed.vue` (где живёт шапка ленты), `src/composables/useI18n.ts`, тесты

**Interfaces:**
- Produces:
  - Пока `summary.yandex.state === 'indexing'` — плашка `photosYandexIndexing` («Облако подключается: найдено {n}» / “Connecting cloud: {n} found”); опрос `summary` каждые 10 с, только пока вкладка видима.
  - Новые счётчики **не применяются** к раскладке. Если сумма счётчиков выросла на `N > 0` — чип `photosFoundMore` («Найдено ещё {n} — обновить» / “{n} more found — refresh”); нажатие — `refresh()` с привязкой к текущей плитке. При `ready` — плашка скрывается, чип остаётся, пока не нажат.
  - `error` — плашка `photosYandexIndexError` с кнопкой «Повторить» (повторный `summary`).

- [ ] **Step 1: Write the failing tests:** `indexing banner shows count`; `growing counts show chip without relayout` (раскладка не пересчитана, `top` плиток прежние); `chip refresh keeps anchor`; `polling stops when ready`.
- [ ] **Step 2:** FAIL. **Step 3:** Реализовать (ключи i18n ru+en). **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(gallery): yandex indexing banner and found-more chip`.

### Task 10: Избранное и поиск Яндекса через хаб

**Files:**
- Modify: `src/components/photos/DrivePhotos.vue`, `src/composables/useExplorerLayoutPrefs.ts` (только чтение списка избранного), тесты `DrivePhotos.test.ts`, `Batch8TreeYandexMlSearch.test.ts`

**Interfaces:**
- Consumes: Task 7 `lookupMedia`, `searchMedia`.
- Produces:
  - Раздел «Избранное»: элементы Яндекса — `lookupMedia(<пути из избранного>)` (пачками по 500), а не фильтр загруженных `yandexLib.items`.
  - Счётчик «Избранного» в сайдбаре = свои (`summary` с `filter=fav`) + число путей `yandex:` в избранном.
  - Поиск галереи: совпадения Яндекса — `searchMedia(q)` (с отменой предыдущего запроса), вместо `matchesYandexSearchQuery` по загруженным элементам.

- [ ] **Step 1: Write the failing tests:** `favorites loads yandex items via lookup beyond first page`; `favorites count includes yandex paths`; `search uses hub for yandex matches`; `stale search response is ignored`.
- [ ] **Step 2:** FAIL. **Step 3:** Реализовать. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(gallery): yandex favorites and search via hub index`.

### Task 11: Приёмка на стенде, документация, PR C2

**Files:**
- Create: `tests/gallery-feed-stability.spec.ts`
- Modify: `docs/features.md`, `docs/architecture.md`

- [ ] **Step 1: Стабильность (Playwright, 390×844, мок `VITE_PHOTOS_MOCK=1` с 10k своих + 20k Яндекса и искусственной задержкой ответов 300 мс):** `tiles never move once visible` — на каждом кадре прокрутки на 50 экранов вниз и 10 вверх собирать `getBoundingClientRect` по `data-file-id` + `scrollTop`; для каждой плитки позиция относительно содержимого не меняется (допуск 0 px, режим «квадраты»).
- [ ] **Step 2: Скорость (стенд http://localhost:8080 с хабом из ветки хаба, Chromium, эмуляция «Slow 4G» через CDP `Network.emulateNetworkConditions`):** замер «открытие Медиа → у всех видимых плиток `img.complete`» до (`origin/q-space`) и после. Цель ≤ 2 с при тёплом кэше хаба. Если на стенде нет подключённого Яндекса — замер на своих фото, в отчёте отметить. Запуск браузера — только через `systemd-run ... MemoryMax=3G`.
- [ ] **Step 3:** Живая проверка на телефоне по скиллу `qspace-mobile-ux` (мобильная сеть): открыть ленту, листать, плитки не дёргаются, превью первого экрана приходят первыми.
- [ ] **Step 4:** Документация (`docs/features.md`, `docs/architecture.md`, «Сверено с …»); `free -g`; `npm run test:unit -- --maxWorkers=2`; `npm run build`; `docs-check` — зелёное.
- [ ] **Step 5:** Commit `test(gallery): feed stability e2e; docs`; push; draft-PR C2 в `q-space` с цифрами до/после; строка в статус-документе qcanva.
