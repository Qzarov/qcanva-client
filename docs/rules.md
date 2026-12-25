# Правила для агентов и разработчиков — веб-клиент (qcanva-client)

> Сверено с `fix/z-layer-snowdrift-and-popup-isolation`, 2026-12-21 (единая шкала `z-index` и изоляция декоративных слоёв `src/styles/z-layers.css` + `src/ui/zLayerIsolation.lint.test.ts`); ранее: `fix/top-layer-pointer-and-hover-guard`, 2026-12-21 (единый гардиан верхнего слоя и перекрытий `src/ui/topLayerGuard.ts` + `src/styles/top-layer-guard.css` + `src/ui/topLayerGuard.lint.test.ts`); `feat/wave2-storage-actions-and-hierarchical-urls`, 2026-12-19 (правила `T-049` для URL ресурсов и `explorerActions`); остальное — `q-space` @ 7f83f24, 2026-11-26.

Читать до начала работы. Здесь — как принято работать с этим репо. Что уже умеет клиент — [features.md](features.md), как он устроен — [architecture.md](architecture.md).

## Общие правила

Этот раздел одинаков в трёх репо: `canvas-server-back`, `qcanva-client`, `qspace-agent`. Меняешь его в одном — поменяй дословно во всех трёх.

### Документация живёт вместе с кодом

- Документацию обновляешь **в том же PR (коммите), что и код**. PR, который меняет поведение, API или устройство кода без правки `docs/`, не готов.
- Что обновлять:
  - появилась, пропала или поменялась функция → `docs/features.md`;
  - изменился эндпоинт, команда CLI или протокол → API-документ репо;
  - новый модуль, новая связь между модулями или репо → архитектура репо; связь между репо → общая схема в хабе, [docs/architecture/system.md](https://github.com/Qzarov/canvas-server-back/blob/q-space/docs/architecture/system.md);
  - новое правило или найденная ловушка → `docs/rules.md` (общий раздел — во всех трёх репо).
- В шапке документа, который сверял с кодом, обнови строку «Сверено с …».
- Перед PR прогони `tools/docs-check <корень репо>` из папки проекта `/home/vlad/Code/suka_pizdec` (проверяет, что пути и `файл:строка` в документах существуют).
- В документах — только то, что подтверждено кодом. Номера строк быстро стареют: ссылайся на файл и имя символа, строки — только когда без них не найти.

### Задачи, статус и роадмап — в qcanva

- Трекинг задач, текущее состояние, роадмап, баги и идеи ведутся в qcanva (Q Space, https://canvas.qzarov.pro/dashboard, MCP `canvas`): статус-документ «Q Space: статус, задачи, идеи» `6e65d09d-245d-4a23-940d-6bb56b2b9721`, папка «Q Disk» `ff70f170-b9e5-4fd9-a6fb-0b41e42f7b24`.
- Не в `docs/`, не в GitHub issues и не в локальных файлах. `docs/` описывает, **как устроено и что уже есть**; qcanva — **что делаем, что сломано и что дальше**.
- После заметного шага (PR, решение feofan, найденная проблема) — строка в статус-документе.
- GitHub issues и комментарии массово не создавать.

### Ветки, коммиты, PR

- `canvas-server-back`, `qcanva-client`: работа идёт в интеграционную ветку `q-space`. PR — draft, прямо в `q-space`, от свежего `origin/q-space`. Не стеком (base = другая фича): мерж такого PR уходит в ветку-родителя, а не в `q-space`. Зависишь от несмерженной ветки — жди её мержа. `q-space` → `dev` вливает feofan; `dev` и `main` напрямую не трогать, PR не мержить.
- Временные ограничения веток (например, заморозка `q-space` до выкатки 1.0: только фиксы релиза и PR, где меняется только документация) записаны в статус-документе qcanva — сверяйся с ним.
- `qspace-agent`: PR нет, коммиты идут в `main`; пушить только после слова feofan.
- Коммиты, PR и код — без упоминаний моделей/агентов ИИ, без трейлера `Co-Authored-By` и без любых футеров генерации (вроде `Generated with …`).
- Работай в своём worktree от нужной ревизии: рабочие копии в `/home/vlad/Code/suka_pizdec/*` часто стоят на чужих ветках или detached HEAD. Чужие ветки читай через `git show origin/<ветка>:<путь>` или отдельный worktree.

### Прод и секреты

- Прод не трогать: VPS, его `.env`, `data.sqlite`, Postgres Immich. По SSH туда не ходить, не деплоить.
- Секреты, токены, содержимое `.env` не печатать и не писать в документы (имена переменных — можно).

### Общий ноутбук

- Ноутбук делят несколько чатов, Docker стенда, Immich и сборки. Перед тяжёлым запуском (полный Jest, `cargo test --workspace`, release-сборка, `docker build`, Gradle, эмулятор) — `free -g`; если `available` меньше ~8 ГБ, не запускать.
- Jest — `--maxWorkers=2`, vitest — `--maxWorkers=2`, cargo — `-j 4`. Свои долгие процессы и worktree с `target/` после задачи не оставлять.
- `pkill -f` / `pgrep -f` по шаблону находят и сам скрипт, который их вызывает. Процессы ищи по PID или `pgrep -x <имя>`.
- `find` здесь — это bfs: для «изменено за N минут» используй `-mmin -N`, а не `-newermt '-N minutes'`.

### agy и другие агенты

- Делегирование в agy — по `~/.claude/CLAUDE.md`. agy не читает `CLAUDE.md`, `AGENTS.md` и этот файл: нужные правила вставляй прямо в промпт.
- В `-p` agy молча завершается на любой shell-команде, которой нет в разрешённых, — перечисляй в промпте точные команды, чтение и поиск — только его файловыми инструментами. Не проси его запускать `free` и фоновые команды.
- agy бывает уверенно рапортует об успехе, которого не было, и сдвигает номера строк: решающие факты из его отчёта подтверждай точечно (`git show`, `sed -n`, `grep`).

## Правила репо: qcanva-client

### Проверки — сам

- CI на PR не гоняет ни тесты, ни сборку (единственный workflow — `.github/workflows/android-release.yml`, по тегам `v*`). Перед PR прогоняешь сам:
  - `npm run test:unit -- --maxWorkers=2` — vitest (`vitest.config.ts`). Скрипта `npm test` нет.
  - `npm run build` — это `vue-tsc -b && vite build`, **единственная проверка типов**. Линтера нет.
  - Не запускай сборку и vitest одновременно — не хватает памяти.
- `npm run test:visual` — скриншотные тесты Playwright темы (`tests/theme.visual.spec.ts`), по необходимости.

### Код

- Состояние — модульные синглтоны и composables (`src/composables/`), Pinia нет. Не добавляй стор-библиотеку без решения feofan.
- i18n — один файл `src/composables/useI18n.ts`. Новый ключ добавляй **и в `ru`, и в `en`**.
- HTTP к хабу — только через `src/api/*`. Новый эндпоинт хаба → функция в `src/api/`, и строка в `docs/features.md`, если функция видна в интерфейсе (или в таблице «есть в API-слое, нет в интерфейсе»).
- Типы ответов и тел хаба — из сгенерированной схемы, не руками: `HubResponse` / `HubBody` / `Refine` из `src/api/hub-types.ts` ([architecture.md](architecture.md), раздел 4). Файл `src/api/hub-schema.d.ts` руками не правь, а перегенерируй:
  - `npm run api:types` — из `canvas-server-back/docs/api/openapi.json` в клоне хаба рядом с клиентом (`../canvas-server-back`; он может стоять на чужой ветке — проверь `git -C ../canvas-server-back status`);
  - `npm run api:types -- <путь к openapi.json>` или `HUB_OPENAPI=<путь> npm run api:types` — из другого файла. Из worktree схему нужной ветки хаба бери так: `git -C ../canvas-server-back show origin/q-space:docs/api/openapi.json > .agy/openapi.json` и `npm run api:types -- .agy/openapi.json`.
  - Поменялся эндпоинт хаба → перегенерируй схему в хабе (`npm run openapi:export`), затем типы здесь, затем `npm run build`. Ошибка сборки после перегенерации — это расхождение клиента и хаба: разберись, а не глуши `as any`.
- `src/views/DashboardView.vue` — ~4,4 тыс. строк: целиком не читать, искать внутри и читать фрагменты.
- **URL ресурсов и папок (`T-049`)** — строить ссылки на ресурсы, папки, облака и общие ссылки **только** через `src/navigation/resourceUrls.ts` (`buildResourcePath`, `buildResourceUrl`, `buildResourceRoute`, `buildExplorerPath`, `buildDirectShareResourceUrl`). Сырые строковые интерполяции `/canvas/${...}`, `/edit/html/${...}`, `/templates/${...}` в коде запрещены и проверяются тестом `src/navigation/resourceUrls.lint.test.ts`.
- **Действия Проводника (`T-049`)** — создание, переименование, перенос, удаление и загрузка файлов/папок в Проводнике выполняются **только** через `src/storage/explorerActions.ts` и реестр `StorageAdapter` (`src/storage/`), без дублирования прямых вызовов API в компонентах.
- **Всплывающие модальные окна (`UiModal`)** — все всплывающие модальные окна с `aria-modal="true"` обязаны использовать общий примитив `src/components/ui/UiModal.vue` (чтобы наследовать тему, зимнее оформление с фоновым снегом, скроллбар, свайп-шторку и кнопку «Назад»). Исключения — только полноэкранные просмотрщики (`PhotoViewer.vue`, `DashboardMediaViewer.vue`, `CanvasFullscreenTextEditor.vue`, лайтбокс `SharedView.vue`) и мобильный сайдбар (`SharedSidebarShell.vue`). Правило проверяется тестом `src/components/ui/modalPrimitives.lint.test.ts`.
- **Изоляция интерактивных и фоновых эффектов под модальными окнами, ПКМ-меню и шапками (`topLayerGuard`)** — любые фоновые или hover-слушатели указателя (`pointermove`, `mousemove`, `pointerover`, `mouseover`, `pointerenter`, `mouseenter`), не являющиеся активной сессией перетаскивания после `pointerdown`/`mousedown`, **обязаны** фильтроваться через `src/ui/topLayerGuard.ts` (`isPointerAllowedForElement(ownerEl, event)` или `addAmbientPointerListener(...)`). Когда поверх страницы открыты модалка, контекстное меню ПКМ, выпадающий список или поповер (`html[data-top-overlay="modal" | "popup"]`, `src/styles/top-layer-guard.css`), либо элемент физически перекрыт закреплённой шапкой/сайдбаром/тостом, элементы нижнего слоя не должны срабатывать на мышь, а элементы внутри самого активного верхнего оверлея остаются интерактивными. Также в `<style scoped>` запрещён паттерн `:global(...) <потомок>` (компилятор Vue дописывает `[data-v-xxx]` к потомку; глобальные оверрайды выносить в отдельный не-scoped `<style>`). Оба правила проверяются тестом `src/ui/topLayerGuard.lint.test.ts`.
- **Единая шкала `z-index` и изоляция декоративных оверлеев (`z-layers.css`)** — все декоративные поверхностные оверлеи (`[data-winter-snowdrift]`, `[data-winter-frost]`) обязаны иметь `isolation: isolate`, чтобы их внутренний `z-index` (`.wl-ice-rime` `4`, `.wl-snow-canvas` `7`) никогда не утекал в родительский stacking context и не перекрывал соседние поповеры и меню. Слои `z-index` обязаны опираться на монотонную шкалу токенов в `src/styles/z-layers.css` (`--z-surface-frost` < `--z-surface-decor` < `--z-sticky-sidebar` < `--z-sticky-chrome` < `--z-raised-card` < `--z-ambient-fx` < `--z-mobile-drawer` < `--z-floating-dock` < `--z-popover` < `--z-viewer` < `--z-modal` < `--z-modal-nested` < `--z-context-menu` < `--z-modal-popover` < `--z-confirm-modal` < `--z-tooltip` < `--z-toast`); запрещено запирать обёртки триггеров меню (`.account-menu`, `.theme-menu`, `.ui-menu` и др.) низким покоящимся `z-index` или поднимать фоновые слои частиц (`.winter-world-canvas`, `.winter-frost-burst`) выше `--z-ambient-fx`. Правило проверяется тестом `src/ui/zLayerIsolation.lint.test.ts`.
- **Огонь вишлиста живёт в двух местах** — шейдер `WISHLIST_FIRE_FRAGMENT_SHADER` и его копия для процессора `wishlistFireSoftware.ts` (Chrome выключает WebGL до перезапуска, если видеопроцесс несколько раз упал). Меняешь формулу в одном — меняй в другом; `tests/wishlist-fire.spec.ts` сравнивает кадры.
- **Перетаскивание пальцем и FLIP** — после удержания браузер всё равно заберёт жест под прокрутку и пришлёт `pointercancel`, если `touchmove` не отменяет непассивный слушатель, который висел на элементе ещё до касания (`touchGuards` в `WishlistBoard.vue`, `useTouchDragSelect.ts`); `preventDefault()` в `pointermove` не помогает. Перед замером «после» во FLIP снимай ещё идущую анимацию, иначе плитка прыгнет. Цель перестановки считай по раскладке, а не через `elementFromPoint` по едущим плиткам. jsdom ничего из этого не ловит: проверка — `tests/wishlist-touch-dnd.spec.ts` и `tests/wishlist-mouse-dnd.spec.ts`.
- **Перетаскивание «Сот» и `backdrop-filter` (T-017 P5)** — только в десктопной оболочке (`isDesktop()` из `src/desktop/bridge.ts`; в браузере и Android WebView ничего не меняется) `StorageHive.vue` на всё время, пока на экране токен (удержание, полёт, затухание ≈ 130 мс; при удержании это секунды), ставит на `<html>` атрибут `data-storage-dragging`, и правило в том же файле отключает `backdrop-filter` у всех элементов, включая `-webkit-` (шапка, меню настроек, тосты, зимние слои): блюр пропадает, остаётся полупрозрачная заливка; `!important` намеренный. Два одновременно смонтированных хайва не снимают атрибут друг у друга (счётчик владельцев). Причина — **замер на программном рендеринге (llvmpipe, изолированная сессия)**: p50 кадра 34 → 16–17 мс; на реальной GPU выигрыша нет (в тех же условиях p50 ~30 мс с фиксом и без него), так что это не доказанная причина для реального железа.
- `postinstall` применяет `patch-package` (`patches/`): после `npm install` патчи должны примениться без ошибок.

### Окружение и стенд

- `.env.production` смотрит на прод-API и хранит флаги живого сайта: обычный `npm run build` берёт их только отсюда. Новый флаг `VITE_*_ENABLED` сразу записывай туда со значением `0` или `1`, иначе упадёт `src/env/productionFlags.lint.test.ts`. Значения `1` меняются только с выпуском. Для стенда и локальной сборки задавай `VITE_API_URL` и `VITE_CANONICAL_ORIGIN` явно.
- Вкладка «Фото» — за флагом `VITE_PHOTOS_ENABLED=1`; мок данных — `VITE_PHOTOS_MOCK=1`.
- Веб на стенде собирается из своего worktree: `CLIENT_DIR=../../../<wt-клиента> docker compose build web` в `canvas-server-back/deploy/staging`.
- Android (Capacitor): `npm run android:build:debug` и др. — Gradle тяжёлый, сначала `free -g`; эмулятор — только с `hw.ramSize=2048`, гасить сразу после проверки (`adb emu kill`).

### Worktree

- `node_modules` — симлинк на `node_modules` основного клона (`ln -s ../qcanva-client/node_modules node_modules`). Файлы внутри `node_modules` не правь.

## Готово, когда

- [ ] `npm run test:unit -- --maxWorkers=2` — зелёный.
- [ ] `npm run build` — без ошибок.
- [ ] `docs/` обновлены (или в PR сказано, почему не нужно), `/home/vlad/Code/suka_pizdec/tools/docs-check <корень репо>` — OK.
- [ ] Статус в qcanva обновлён.
- [ ] PR — draft в `q-space`.
