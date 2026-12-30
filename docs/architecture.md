> Сверено с `fix/tile-previews`, 2026-12-31 (`src/components/dashboard/TilePicture.vue`, `src/composables/useSoftPicture.ts`, `src/dashboard/larger-picture.ts`, `src/dashboard/entity-preview.ts`, `src/components/dashboard/FormatPreview.vue`, `src/components/dashboard/FileTypeIcon.vue`, `src/components/dashboard/ResourceThumb.vue`, `src/components/photos/PhotosFeed.vue`, `src/styles/22-tiles.css`).
>
> Сверено с `fix/b071-tiptap-lists`, 2026-12-31 (`src/text-documents/list-keymap.ts`, `src/text-documents/list-indent.ts`, `src/text-documents/block-id.ts`, `src/styles/06-documents.css`, `src/styles/09-glass.css`).
>
> Сверено с `feat/t017-p5b-ui`, 2026-12-23 (`src/api/hub-errors.ts`, `src/storage-control/downloadSource.ts`, повтор загрузки в `ActivityJournal`).
>
> Сверено с `feat/t048-md-attachments`, 2026-12-30 (вложения текстовых документов `attachments/`, `rawEmbed` в схеме `image`, резолв относительных картинок в `imageUrls.ts` / `image-node.ts` / `markdown-viewer.ts` / `TextDocumentHistoryPanel.vue` / `SharedView.vue`); `fix/space-yandex-perf`, 2026-12-27 (сугробы и картинки плиток только рядом с экраном); `feat/t060-recipient-screens`, 2026-12-24 (папка по ссылке — раздел проводника, «Вне Space»); `fix/sharing-open-and-scroll`, 2026-12-24 (прокрутка страницы ссылки, кто убирает из Space, адреса входящих); `feat/spaces-tab-rework`, 2026-12-23 (ленты и дерево Spaces: `FeedTreeView.vue`, `FeedScrubber.vue`, `SpaceInfoBar.vue`, `useCardPreviews.ts`); `feat/t057-spaces-and-shared-ux`, 2026-12-22 (`src/components/dashboard/DashboardSpacesOverview.vue`, `src/composables/useSpacesOverview.ts`, `src/components/dashboard/feedFacets.ts`, обновлённые `DashboardShared.vue`, `useSharedView.ts`, `ExplorerInlineSearch.vue`, `ExplorerHeadroomBar.vue`, `DashboardSidebar.vue`, `DashboardView.vue`, `src/api/spaces.ts`, `src/router/index.ts`, `src/navigation/resourceUrls.ts`, `src/composables/useI18n.ts`: терминология «Доступные мне» / «Q хранилище» / `Space`/`Spaces`, обзорная вкладка `/spaces` на `GET /api/spaces/overview` с редиректом `/my-links` → `/spaces?access=link` и единые фасетные фильтры в строке поиска); ранее: `feat/t054-t055-invites-notifications-ui`, 2026-12-22 (`src/notifications/notificationsFlag.ts`, `src/notifications/handleDisplay.ts`, `src/notifications/useNotifications.ts`, `src/notifications/qspaceNotificationsNative.ts`, `src/api/notifications.ts`, `src/components/notifications/NotificationBell.vue`, `src/components/sharing/AuthorContactPopover.vue`, `src/components/sharing/SharedHoverTooltip.vue`, `src/components/sharing/SharedPendingInvites.vue`, обновлённые `DashboardShared.vue`, `DashboardAccessRequests.vue`, `ExplorerTableView.vue`, `useSharedView.ts`, `ContactEmailInput.vue`, `UnifiedSharePanel.vue`, `SettingsView.vue`, `ContactsSettingsPanel.vue` за флагом `VITE_QSPACE_NOTIFICATIONS_AND_HANDLES_ENABLED`); ранее: `fix/z-layer-snowdrift-and-popup-isolation`, 2026-12-21 (единая шкала слоёв `src/styles/z-layers.css`, `isolation: isolate` для `[data-winter-snowdrift]`/`[data-winter-frost]`, авто-повышение `:has(...)` для хостов открытых поповеров и `src/ui/zLayerIsolation.lint.test.ts`); ранее: `feat/t053-search-and-facets-redesign`, 2026-12-21 (`src/dashboard/search-facets.ts`, `src/composables/useExplorerFacetSearch.ts`, `src/dashboard/resource-filters.ts`, `src/components/dashboard/ExplorerInlineSearch.vue`, `src/components/dashboard/ActiveFiltersStrip.vue`, `src/components/dashboard/ExplorerHeadroomBar.vue`, `src/components/dashboard/DashboardResourceCard.vue`, `src/components/dashboard/DashboardFolderFiles.vue`, `src/components/photos/DrivePhotos.vue`, `src/views/DashboardView.vue` — редизайн поиска и фасетных фильтров Варианта A `T-053`); `feat/t017-desktop-shell` @ dc49ee6, 2026-12-21 (десктопная оболочка Tauri 2 в `src-tauri/` и `docs/desktop.md`); `feat/t041-shared-mounts-ui`, 2026-12-21 (`src/sharing/sharedMountsFlag.ts`, `src/api/sharedMounts.ts`, `src/sharing/useSaveShared.ts`, `src/components/sharing/SaveSharedControl.vue`, `src/components/sharing/SaveSharedChecklist.vue`, `src/components/explorer/PrioritySortBar.vue`, `src/components/dashboard/DashboardShared.vue`, `src/composables/useSharedView.ts` за флагом `VITE_QSPACE_SHARED_MOUNTS_ENABLED`); `feat/t030-multi-layer-themes`, 2026-12-21 (`src/theme/flag.ts`, `src/theme/palettes.ts`, `src/theme/theme.ts`, `src/composables/useTheme.ts`, `src/api/preferences.ts`, `src/components/ThemePalettePicker.vue`, `public/theme-bootstrap.js`, многослойная модель `data-theme`/`data-palette`/`data-accent` за флагом `VITE_QSPACE_MULTI_THEMES_ENABLED` и синхронизация `ui.theme`); `fix/top-layer-pointer-and-hover-guard`, 2026-12-21 (единый гардиан верхнего слоя и перекрытий `src/ui/topLayerGuard.ts` + `src/styles/top-layer-guard.css` + `src/ui/topLayerGuard.lint.test.ts`); `fix/winter-theme-unification-my-links-and-fire`, 2026-12-20 (сквозное зимнее оформление во всех вкладках Проводника, «Медиа» и модалках `UiModal`, обновлённые карточки и модалка свойств `DashboardMyLinks.vue`); `feat/wave2-storage-actions-and-hierarchical-urls`, 2026-12-19 (`src/navigation/resourceUrls.ts`, иерархические маршруты `/home`/`/files/...`/`/clouds/:provider/...`/`/spaces/...` (алиас `/albums/...`)/`/shared/...`/`/media`/`/trash`, `src/storage/`, `GalleryUploadFolderPicker` на `UiModal`, `VITE_QSPACE_PUBLIC_SECTION_ENABLED`); `q-space` @ 2e25114 + `dev` @ 854e719 (OAuth MCP, анимация загрузки), 2026-12-15; `dev` @ d7dade0 + ветка «deploy/telegram-stand», 2026-12-17; ветка `feat/wishlist-redesign-winter-primitives`, 2026-12-19.
>
> Сверено с `feat/mobile-snow-and-wishlist-baubles`, 2026-12-23: мобильная геометрия `Pill & Circle` `44×44px`, компактный поиск и blur перед фильтрами, двухколоночная таблица с `has-custom-cols`, мультивыделение без проваливания в папку, синхронный Back, нижние статус-пилюли, автозакрытие сайдбара, создание Space в Галерее, мгновенные превью загрузок, точные `confirmLabels`, зимняя tap-физика и `120Hz` rAF-lock, шторки без вздрагивания, Album Hero, карусель `PhotoViewer` `1:1` и клавиатурно-устойчивый Share.
> Ранее: `feat/t057-spaces-and-shared-ux`, 2026-12-22 (`src/components/dashboard/DashboardSpacesOverview.vue`, `src/composables/useSpacesOverview.ts`, `src/components/dashboard/feedFacets.ts`, обновлённые `DashboardShared.vue`, `useSharedView.ts`, `ExplorerInlineSearch.vue`, `ExplorerHeadroomBar.vue`, `DashboardSidebar.vue`, `DashboardView.vue`, `src/api/spaces.ts`, `src/router/index.ts`, `src/navigation/resourceUrls.ts`, `src/composables/useI18n.ts`: терминология «Доступные мне» / «Q хранилище» / `Space`/`Spaces`, обзорная вкладка `/spaces` на `GET /api/spaces/overview` с редиректом `/my-links` → `/spaces?access=link` и единые фасетные фильтры в строке поиска); ранее: `feat/t054-t055-invites-notifications-ui`, 2026-12-22 (`src/notifications/notificationsFlag.ts`, `src/notifications/handleDisplay.ts`, `src/notifications/useNotifications.ts`, `src/notifications/qspaceNotificationsNative.ts`, `src/api/notifications.ts`, `src/components/notifications/NotificationBell.vue`, `src/components/sharing/AuthorContactPopover.vue`, `src/components/sharing/SharedHoverTooltip.vue`, `src/components/sharing/SharedPendingInvites.vue`, обновлённые `DashboardShared.vue`, `DashboardAccessRequests.vue`, `ExplorerTableView.vue`, `useSharedView.ts`, `ContactEmailInput.vue`, `UnifiedSharePanel.vue`, `SettingsView.vue`, `ContactsSettingsPanel.vue` за флагом `VITE_QSPACE_NOTIFICATIONS_AND_HANDLES_ENABLED`); ранее: `fix/z-layer-snowdrift-and-popup-isolation`, 2026-12-21 (единая шкала слоёв `src/styles/z-layers.css`, `isolation: isolate` для `[data-winter-snowdrift]`/`[data-winter-frost]`, авто-повышение `:has(...)` для хостов открытых поповеров и `src/ui/zLayerIsolation.lint.test.ts`); ранее: `feat/t053-search-and-facets-redesign`, 2026-12-21 (`src/dashboard/search-facets.ts`, `src/composables/useExplorerFacetSearch.ts`, `src/dashboard/resource-filters.ts`, `src/components/dashboard/ExplorerInlineSearch.vue`, `src/components/dashboard/ActiveFiltersStrip.vue`, `src/components/dashboard/ExplorerHeadroomBar.vue`, `src/components/dashboard/DashboardResourceCard.vue`, `src/components/dashboard/DashboardFolderFiles.vue`, `src/components/photos/DrivePhotos.vue`, `src/views/DashboardView.vue` — редизайн поиска и фасетных фильтров Варианта A `T-053`); `feat/t017-desktop-shell` @ dc49ee6, 2026-12-21 (десктопная оболочка Tauri 2 в `src-tauri/` и `docs/desktop.md`); `feat/t041-shared-mounts-ui`, 2026-12-21 (`src/sharing/sharedMountsFlag.ts`, `src/api/sharedMounts.ts`, `src/sharing/useSaveShared.ts`, `src/components/sharing/SaveSharedControl.vue`, `src/components/sharing/SaveSharedChecklist.vue`, `src/components/explorer/PrioritySortBar.vue`, `src/components/dashboard/DashboardShared.vue`, `src/composables/useSharedView.ts` за флагом `VITE_QSPACE_SHARED_MOUNTS_ENABLED`); `feat/t030-multi-layer-themes`, 2026-12-21 (`src/theme/flag.ts`, `src/theme/palettes.ts`, `src/theme/theme.ts`, `src/composables/useTheme.ts`, `src/api/preferences.ts`, `src/components/ThemePalettePicker.vue`, `public/theme-bootstrap.js`, многослойная модель `data-theme`/`data-palette`/`data-accent` за флагом `VITE_QSPACE_MULTI_THEMES_ENABLED` и синхронизация `ui.theme`); `fix/top-layer-pointer-and-hover-guard`, 2026-12-21 (единый гардиан верхнего слоя и перекрытий `src/ui/topLayerGuard.ts` + `src/styles/top-layer-guard.css` + `src/ui/topLayerGuard.lint.test.ts`); `fix/winter-theme-unification-my-links-and-fire`, 2026-12-20 (сквозное зимнее оформление во всех вкладках Проводника, «Медиа» и модалках `UiModal`, обновлённые карточки и модалка свойств `DashboardMyLinks.vue`); `feat/wave2-storage-actions-and-hierarchical-urls`, 2026-12-19 (`src/navigation/resourceUrls.ts`, иерархические маршруты `/home`/`/files/...`/`/clouds/:provider/...`/`/spaces/...` (алиас `/albums/...`)/`/shared/...`/`/media`/`/trash`, `src/storage/`, `GalleryUploadFolderPicker` на `UiModal`, `VITE_QSPACE_PUBLIC_SECTION_ENABLED`); `q-space` @ 2e25114 + `dev` @ 854e719 (OAuth MCP, анимация загрузки), 2026-12-15; `dev` @ d7dade0 + ветка «deploy/telegram-stand», 2026-12-17; ветка `feat/wishlist-redesign-winter-primitives`, 2026-12-19.

# Архитектура веб-клиента QCanva (qcanva-client)

> Вишлисты сверены с `feat/t063-wishlist-holiday`, 2026-12-30 (зимние желания и письмо Деду Морозу).

Веб-клиент QCanva — клиентское приложение системы Q Space, реализованное на **Vue 3, Vite и TypeScript**. Приложение собирается как веб-SPA для современных браузеров и компилируется в нативное Android-приложение через **Capacitor**.

Общая схема всей распределённой системы Q Space приведена в хабе: [docs/architecture/system.md](https://github.com/Qzarov/canvas-server-back/blob/q-space/docs/architecture/system.md).

---

## 1. Маршрутизация и структура страниц

Маршрутизатор сконфигурирован в [`src/router/index.ts`](../src/router/index.ts). Тонкая настройка ремонтирования компонентов при смене пути вынесена в [`src/router/view-remount.ts`](../src/router/view-remount.ts).

### Таблица маршрутов

| Путь маршрута | Имя маршрута | Компонент представления | Ограничения и Guards |
|---|---|---|---|
| `/login` | `login` | `src/views/LoginView.vue` | Публичный |
| `/auth/telegram/callback` | `telegramCallback` | `src/views/TelegramCallback.vue` | Публичный, Telegram OIDC |
| `/register` | `register` | `src/views/RegisterView.vue` | Публичный |
| `/` | `landing` | `src/views/LandingView.vue` | Публичный |
| `/home` | `home` | `src/views/DashboardView.vue` | Главная страница Проводника (`meta: { explorerAuth: true }`: при выключенном `VITE_QSPACE_PUBLIC_SECTION_ENABLED` неавторизованных переводит на `/login`) |
| `/dashboard` | `dashboard` | *Redirect* через `translateLegacyDashboardQuery` | Перенаправление старых ссылок `?folder=`, `?section=`, `?album=`, `?space=` на `/home`, `/files/...`, `/clouds/...`, `/albums/...`, `/shared`, `/media`, `/trash` |
| `/files`, `/files/:pathMatch(.*)*` | `files`, `files-path` | `src/views/DashboardView.vue` | `meta: { requiresAuth: true }`; иерархические папки Q Space (`/files/folder1/folder2`) с дисамбигуацией `~<shortId>` |
| `/files/:pathMatch(.+\\.[mM][dD]\|markdown)` | `files-markdown`, `files-markdown-long` | `src/views/TextDocumentView.vue` | `meta: { requiresAuth: true }`; прямое открытие `.md`/`.markdown` файла по иерархическому пути (с резолвом через кэш или `GET /api/drive/resolve-path`) и возвратом по `Back` |
| `/clouds/:provider`, `/clouds/:provider/:pathMatch(.*)*` | `clouds`, `clouds-path` | `src/views/DashboardView.vue` | `meta: { requiresAuth: true }`; внешние облака (`/clouds/yandex/...`) |
| `/clouds/:provider/:pathMatch(.+\\.[mM][dD]\|markdown)` | `cloud-markdown`, `cloud-markdown-long` | `src/views/TextDocumentView.vue` | `meta: { requiresAuth: true }`; открытие `.md` внутри внешнего облака по каноническому пути |
| `/spaces`, `/spaces/:albumKey/:pathMatch(.*)*` (алиасы `/albums`, `/albums/:albumKey/:pathMatch(.*)*`) | `spaces`, `spaces-path` | `src/views/DashboardView.vue` | `meta: { requiresAuth: true }`; обзорная вкладка `Spaces` (`DashboardSpacesOverview.vue`) и вложенные папки отдельных `Space` (`DashboardSpace.vue`) |
| `/shared`, `/shared/:pathMatch(.*)*` | `shared`, `shared-path` | `src/views/DashboardView.vue` | `meta: { requiresAuth: true }`; раздел «Доступные мне» |
| `/my-links` | `my-links` | *Redirect* на `/spaces?access=link` | Обратная совместимость прежнего раздела «Мои ссылки», поглощённого вкладкой `Spaces` |
| `/media` | `media` | `src/views/DashboardView.vue` | `meta: { requiresAuth: true }`; единая лента медиа |
| `/trash` | `trash` | `src/views/DashboardView.vue` | `meta: { requiresAuth: true }`; корзина |
| `/drive` | `drive` | `src/views/DriveView.vue` | `meta: { requiresAuth: true }` |
| `/drive/trash` | `drive-trash` | *Redirect* на `/dashboard?section=trash` (`src/components/dashboard/DashboardTrash.vue`) | `meta: { requiresAuth: true }` |
| `/drive/devices` | `drive-devices` | `src/views/DriveDevicesView.vue` | `meta: { requiresAuth: true }` |
| `/drive/:folderId` | `drive-folder` | `src/views/DriveView.vue` | `meta: { requiresAuth: true }` |
| `/html-docs` | `html-docs` | *Redirect* на `/dashboard?type=html` | `meta: { requiresAuth: true }` |
| `/edit/html/:id` | `html-document` | `src/views/HtmlDocumentView.vue` | Публичный (проверка прав и AccessGate внутри) |
| `/settings` | `settings` | `src/views/SettingsView.vue` | `meta: { requiresAuth: true }` |
| `/html-settings` | — | *Redirect* на `/settings?section=html` | Публичный редирект для обратной совместимости |
| `/docs/file/:key` | `markdown-file` | `src/views/TextDocumentView.vue` | Файловый режим просмотра `.md` (через реестр `useMarkdownFileSource.ts` или восстановление read-only источника для `drive-file:<id>` / `yandex:<path>`) |
| `/docs/:id` | `text-document` | `src/views/TextDocumentView.vue` | Публичный (проверка прав и AccessGate внутри) |
| `/templates/:id` | `interactive-template` | `src/views/BoardTemplateView.vue` | `meta: { requiresAuth: true }` (внутри делегирует к `WishlistTemplateView.vue` для вишлиста и `InteractiveTemplateView.vue` для листа персонажа) |
| `/w/:token` | `public-wishlist` | `src/views/PublicWishlistView.vue` | Публичный (анонимное бронирование подарков по `X-Wishlist-Claims` / `X-Wishlist-Claim-Token`) |
| `/mcp/authorize?requestId=…` | `mcp-authorize` | `src/views/McpAuthorizeView.vue` | Требуется вход в аккаунт. При входе сохраняется исходный путь с запросом. Во фрейме форма недоступна. |
| `/mcp` | — | *Redirect* на `/settings?section=mcp` | Публичный редирект для MCP-клиентов |
| `/admin` | `admin` | `src/views/AdminView.vue` | `meta: { requiresAuth: true }` — клиент пускает любого вошедшего; роль admin/superadmin проверяет хаб (`AdminGuard`), иначе запросы страницы получают 403 |
| `/plugins` | `plugins` | `src/views/PluginsView.vue` | `meta: { requiresAuth: true }` |
| `/downloads` | `downloads` | `src/views/DownloadsView.vue` | Публичный (доступен гостям и вошедшим пользователям) |
| `/canvas/:id` | `canvas` | `src/views/CanvasView.vue` | Публичный (проверка прав и AccessGate внутри) |

### Хуки маршрутизатора и ремонтирование
- **Telegram OIDC**. `src/utils/telegramAuth.ts` хранит одноразовые state, PKCE verifier (S256), режим, идентификатор текущего пользователя и локальный путь в sessionStorage на 10 минут. До создания роутера captureCallback убирает параметры из адреса. После проверки состояния и пользователя `src/api/telegram.ts` передаёт код и verifier хабу для входа или привязки. На Android кнопки скрыты.

- **`router.beforeEach`**: Проверяет флаг `to.meta.requiresAuth`. Если токен отсутствует (`isAuthenticated() === false`), перенаправляет на `/login` с сохранением `redirect`-параметра.
- **`router.afterEach`**: Сбрасывает базовый заголовок вкладки окна в `QCanva`. Если активна система вкладок (`tabsEnabled()`), регистрирует вкладку за текущим пользователем через `ensureTabsFor()` и активирует её через `showTab(to)`.
- **Точечное ремонтирование (`viewKeyFor`)**: Чтобы избежать мерцания экрана при смене UUID на человекочитаемый Slug (канонизация URL), глобальный ключ по всему пути не используется. Ремонтирование по полному пути (`REMOUNT_ON_PATH_CHANGE`) включено **только для представлений текстовых документов и файлового Markdown-режима** (`text-document`, `markdown-file`), так как смена ID или ключа файла требует пересоздания экземпляра TipTap, ProseMirror и Y.Doc. Канвасы и HTML-документы переключают содержимое через `watch`.

---

## 2. Представления (Views) и ключевые компоненты

### Представления (`src/views/`)

- `src/views/LoginView.vue`: форма аутентификации пользователя по email и паролю с поддержкой перенаправления.
- `src/views/RegisterView.vue`: форма создания нового аккаунта с именем, email и паролем.
- `src/views/LandingView.vue`: публичная посадочная страница с информацией о сервисе и ссылками на вход.
- `src/views/DashboardView.vue`: главное рабочее пространство с лентой недавних ресурсов, деревом папок, тегами и поиском.
- `src/views/DriveView.vue`: файловый менеджер облачного диска Q Space с поддержкой папок, загрузки файлов и фотоальбомов.
- `src/components/dashboard/DashboardTrash.vue`: секция корзины удалённых файлов диска в дашборде (`/dashboard?section=trash`) с возможностью восстановления и окончательного удаления.
- `src/views/DriveDevicesView.vue`: центр управления безопасностью Q Control (ЦУП), мониторинг устройств синхронизации и утерянных файлов.
- `src/views/HtmlDocumentView.vue`: редактор и изолированный предпросмотр HTML-документов с поддержкой PDF-экспорта и чекбоксов.
- `src/views/SettingsView.vue`: экран настроек аккаунта, тем оформления, языка, MCP-токенов и параметров ИИ-генерации.
- `src/views/TextDocumentView.vue`: совместный rich-text редактор TipTap + Yjs с поддержкой slash-команд, оглавления, упоминаний, обратных ссылок, клавиатурной эргономики списков (`src/text-documents/list-keymap.ts`, `src/text-documents/list-indent.ts`, `src/text-documents/block-id.ts`), скачивания `.md` с YAML frontmatter (`GET /api/text-documents/:id/markdown`) и файлового режима `/docs/file/:key` (`useMarkdownFileSource.ts`) для read-only просмотра Q Disk `.md`, чужих `.md` в Spaces и `.md` Яндекс Диска, которые не удалось привязать к документу, скачивания и импорта копией в Q Space без подключения Yjs/WebSocket; у документа, привязанного к `.md` на Яндекс Диске, владельцу показывает плашку о проблеме с файлом (`document.externalSource`).
- `src/views/BoardTemplateView.vue`: контейнер интерактивных шаблонов, направляющий к канбан-доске, листу персонажа или вишлисту.
- `src/views/InteractiveTemplateView.vue`: интерактивный лист персонажа D&D 5e с режимами Setup и Play, дайсроллером и привязкой к канвасу.
- `src/views/WishlistTemplateView.vue`: экран вишлиста для владельца, редактора и читателя (`/templates/:id`) с оптимистичным редактированием, «Спалить сюрприз» и управлением доступом.
- `src/views/PublicWishlistView.vue`: публичная страница вишлиста (`/w/:token`) для анонимных гостей (бронирование/отмена через браузерные claim-токены) и read-only баннер для владельца.
- `src/views/AdminView.vue`: консоль администратора для управления пользователями, квотами хранилища и доступом к истории канвасов.
- `src/views/PluginsView.vue`: информационное представление об управлении плагинами непосредственно внутри ресурсов.
- `src/views/DownloadsView.vue`: витрина скачивания клиентов Q Space (`/downloads`) для Linux (`qspace-agent` с `latest.json`, `install.sh` и прямыми бинарниками `x86_64`/`aarch64`), Android (прямой APK при наличии `VITE_ANDROID_APK_URL` или GitHub Releases) и планируемых десктопных сборок (Windows / macOS).
- `src/views/CanvasView.vue`: бесконечный совместный холст (whiteboard) с узлами, стрелками, рисованием, линейкой и встроенным чатом.

### Ключевые компоненты (`src/components/`)

- `src/components/AccessGate.vue`: экран ввода пароля или отправки заявки владельцу при блокировке 401/403.
- `src/components/AccessRequestDialog.vue`: модальный диалог отправки запроса на чтение или редактирование закрытого ресурса.
- `src/api/hub-errors.ts`: коды отказов правила «не хранить на Q Hub» → фраза на языке интерфейса; подключён в `planErrorText` (`src/api/plan-errors.ts`), поэтому действует для `request()`, XHR и нативной очереди загрузки.
- `src/components/ActivityJournal.vue`: глобальный плавающий виджет журнала фоновых процессов в правом нижнем углу (компактная пилюля со счётчиком и общим прогрессом, раскрывающийся список задач загрузки, скачивания, массовых операций, синхронизации и обработки медиа с кнопками отмены и очистки, перетаскиваемый по экрану с сохранением позиции через `useExplorerLayoutPrefs().setActivityJournalPos`); подавляет дублирующие локальные панели (`DashboardUploadPanel`, `DashboardUploadBadge`, `DashboardStatusOverlays`, `DriveUploadPanel`).
- `src/components/AccountMenu.vue`: меню профиля пользователя с переключением темы, переходом в настройки и выходом.
- `src/components/AppDialogHost.vue`: глобальный хост очереди модальных окон приложения (alert, confirm, prompt).
- `src/components/UploadConflictDialogHost.vue`: глобальный хост модального окна разрешения конфликтов имён при загрузке файлов (`src/composables/uploadConflictDialog.ts`: «Заменить», «Оставить оба», «Отмена», поддержка `text-document` с заметкой про Историю и защита `read-only-doc`).
- `src/components/BackButton.vue`: кнопка возврата на предыдущий экран с индикатором открытых вкладок.
- `src/canvas/CanvasColorMenu.vue`: выпадающее меню выбора цветов заливки, границ и текста узлов канваса.
- `src/canvas/CanvasDrawingPanel.vue`: плавающая панель инструментов свободного рисования и геометрических фигур на канвасе.
- `src/components/CanvasLoader.vue`: ядро визуализации бесконечного канваса, рендеринга узлов, соединений и курсоров соавторов.
- `src/components/CanvasRulerSettings.vue`: модальное окно настройки единиц измерения (метры/футы) и масштаба совместной линейки.
- `src/components/ChatPanel.vue`: боковая панель группового чата канваса с цитированием сообщений и ссылками на узлы.
- `src/components/DriveDeviceFolderDialog.vue`: диалог инспекции правил репликации и подсчёта файлов папки на конкретном устройстве.
- `src/components/DriveDeviceRemoveDialog.vue`: диалог подтверждения отзыва/отключения устройства из центра Q Control.
- `src/components/DriveFileProperties.vue`: панель свойств файла с хешем SHA-256, метаданными, репликами и действиями телефона.
- `src/components/HubOverrideField.vue`: отладочное поле ввода для переключения URL хаба во время выполнения.
- `src/components/LanguageToggle.vue`: компактная кнопка переключения языка интерфейса (RU / EN).
- `src/composables/useMarkdownFileSource.ts`: реестр источников `.md`-файлов для файлового режима `TextDocumentView.vue` (`/docs/file/:key`) и восстановление read-only источника при перезагрузке страницы по ключам `drive-file:<id>` (`driveApi.getFileMeta` + `driveApi.getDownloadLink`) и `yandex:<path>` (`yandexDisk.downloadLink`).
- `src/components/UnifiedSharePanel.vue` + `src/sharing/directUrl.ts`: единая матовая двухсекционная модальная панель доступа (горизонтальный сплит на десктопе, bottom-sheet на мобильных) для всех типов целей (`canvas`, `text-document`, `html-document`, `interactive-template`, `file`, `folder`, `space`, `yandex_ref`): слева — тумблер «Публичный доступ» и настройки ссылки (роль, срок, пароль, каталог, slug, перевыпуск), справа — «Доступ для аккаунтов» (независимые email-гранты), по центру между ними — единая кнопка копирования ссылки (публичной `/s/:token` либо прямой приватной ссылки на ресурс для приглашённых), плюс отдельный верхний блок нативного `yadi.sk` для Яндекс.Диска и футер конвертации `share_bundle` в альбом.
- `src/views/SharedView.vue`: страница `/s/:token` без обязательной авторизации: `locked: 'auth' | 'password'`, ошибки, один файл, документ, просмотр `.md` и PDF. Папку, подборку и папку Яндекс Диска показывает проводник: вошедшему — `DashboardView.vue` с `linkShare` (раздел `kind: 'link'`, боковая панель на месте), гостю — `src/components/sharing/SharedLinkGuest.vue` (та же верхняя панель без боковой). Содержимое — `src/components/dashboard/SharedLinkFeed.vue` поверх `FeedTreeTiles` / `FeedTreeView`, данные — `src/composables/useLinkTree.ts`: один запрос `GET /api/s/:token` на папку, «Лента» обходит не больше 60 папок и говорит, если показано не всё. Остальная страница прокручивается внутри себя (`.sv-page`): `#app` высотой в окно и скрывает лишнее (`tests/shared-link-scroll.spec.ts`).
- `src/components/dashboard/DashboardSpacesOverview.vue`, `src/composables/useSpacesOverview.ts`, `src/components/dashboard/feedFacets.ts`: обзорная вкладка `Spaces` (`/spaces`, поглотившая раздел «Мои ссылки» с редиректом `/my-links` → `/spaces?access=link`): загружает `GET /api/spaces/overview` (`spacesApi.overview()`), группирует и сортирует все собственные Spaces (включая пустые личные) и исходящие расшаренные объекты («Вне Space» в конце; строка «Вне Space» под Spaces в боковой панели открывает раздел с этим фильтром) через `PrioritySortBar.vue`, синхронизирует колонки/плашки «Отображать:» между сеткой и `ExplorerTableView.vue`, публикует контекстные фасеты в единую кнопку фильтра `ExplorerInlineSearch.vue`, поддерживает копирование ссылок, `AuthorContactPopover`, `SharedHoverTooltip` и управление доступом через `UnifiedSharePanel`. Чужие Spaces (участник) добавляет `useForeignSpaces` / `mergeForeign` из `useSpacesOverview.ts`: список из `useSpaces`, владелец и первая страница объектов — `spacesApi.get` и `spacesApi.feed`, кэш до перезагрузки приложения по `updatedAt`/`itemCount`. Прежний компонент `src/components/dashboard/DashboardMyLinks.vue` оставлен без привязки в сайдбаре.
- `src/components/dashboard/FeedTreeView.vue` + `src/dashboard/feed-tree.ts` + `src/composables/useFeedTree.ts`: дерево папок для «Spaces», «Доступные мне» и одного Space. Узел `FeedTreeNode` несёт готовые `children` или `loadChildren`; `selectKey` одинаков у всех вхождений объекта. Новый объект узла означает «перечитать ветку», поэтому пересобирать `nodes` на событие `children-loaded` нельзя — получится цикл запросов.
- `src/components/dashboard/FeedScrubber.vue`: шкала `PhotosScrubber.vue` для лент внутри страницы; ищет скролл-контейнер вокруг `root` и секции `[data-feed-group]`, сама резервирует место справа.
- `src/components/dashboard/FeedCurtain.vue`: градиентная шторка прокрученной ленты с названием текущей секции `[data-feed-group]` и кнопкой сортировки в слоте; скролл-контейнер ищет `src/dashboard/feed-scroller.ts`.
- `src/styles/23-mobile-chrome.css`: телефон — общая подложка соседних кнопок шапки (`.m-capsule`), раскрытие поиска, общие длительности шторок (`--sheet-in`, `--sheet-out`), компактное дерево. Подложке нельзя давать `backdrop-filter`: она станет рамкой для `fixed`-шторок, открытых из неё. Класс `is-android-app` на `.dashboard-view` означает «есть нижняя панель» (приложение или телефонный браузер), `is-phone-web` — только браузер.
- `src/composables/flipTiles.ts`: перенос плиток на новые места при смене их числа в ряду; повторный вызов продолжает с текущего положения.
- Верхняя панель «Медиа» (`.dp-top`), шторка (`.pf-stick`) и «Сортировка» (`.dp-float-sort`) прячутся одинаковым `transform` за 220 мс; менять `top` или гасить панель на ходу нельзя, между ними появится разрыв.
- `src/composables/useCardPreviews.ts`: картинки карточек лент. Маршруты Drive требуют заголовок сессии, которого `<img>` не шлёт, поэтому файлы Drive идут через `POST /api/drive/thumbs/links`.
- `src/components/dashboard/TileBody.vue`, `src/components/dashboard/TilePicture.vue`, `src/composables/useSoftPicture.ts`, `src/dashboard/larger-picture.ts`, `src/components/dashboard/ResourceThumb.vue`, `src/styles/22-tiles.css`: единая плитка «Кадр» с ленивой активацией `useNearScreen` и умным кадрированием (`B-111`): `ResourceThumb` и страницы (`backdrop=false`) всегда отображаются целиком (`contain`) и догружают `og` (1200 px) / `size=preview`; `TilePicture` для фото/видео сохраняет `cover` при камерных пропорциях `0.72..1.45`, включает `contain` + CORS-безопасную 16×16 `<canvas>`-подложку для панорам/вытянутых кадров и догружает 1440 px (`largerPictureUrl`) при плотности `< 0.6` (`useSoftPicture`); ячейки мозаики папки `2×2` используют `forceCover`.
- `src/dashboard/entity-preview.ts`, `src/components/dashboard/FormatPreview.vue`, `src/components/dashboard/FileTypeIcon.vue`: единый дескриптор превью (`UnifiedEntityRef` / `resolveEntityPreview`, задел под `T-065`), полнокадровая векторная плитка на токенах `--ui-*` для файлов без растра, `text-document` без рендера, `.md` и необработанных элементов Галереи (`PhotosFeed.vue`, `PhotosSearchGrid.vue`), а также контурные иконки семейства (`15–16 px`) для подписей плиток, `ExplorerTableView.vue` и `FeedTreeView.vue`.
- `src/components/dashboard/SpaceInfoBar.vue`: строка сведений и действий над Space; в файлах её ставит `DashboardView.vue`, в медиа — `DrivePhotos.vue`.
- Объекты из «Доступных мне» открываются по `openUrl`, который даёт хаб; что под каждый такой адрес есть маршрут, стережёт `src/router/hubAddresses.test.ts`. Адреса `/spaces/<id>` и `/files/<id>` открываются и тогда, когда объекта ещё нет в загруженных списках (подборка, только что выданная папка): `applyHierarchicalRoute` в `DashboardView.vue` берёт Space по id, а список папок перечитывает.
- Убрать из Space: редактору хаб отдаёт `403 space_not_your_item` со списком чужих объектов (`notYours`). `DashboardSpace.vue` чужое не отправляет; «Медиа» автора не знает, поэтому `removeOwnSpaceItems` в `usePhotoSelectionActions.ts` повторяет запрос без чужого.
- Выделение в «Spaces» и «Доступные мне» имеет ключи `feed:<key>` и собственную панель действий: общая панель `DashboardView.vue` в этих разделах выключена (`isOverviewFeed`), чтобы массовое удаление файлов до них не доходило.
- `src/api/shares.ts`: клиент единого API шаринга (`/api/shares/*`, `/api/s/:token/*`).
- `src/components/ThemeMenu.vue`: плавающее меню быстрого выбора полярности, палитры и акцента для публичных экранов.
- `src/components/ThemeSelector.vue`: селектор полярности темы оформления (Светлая, Тёмная, Системная).
- `src/components/ThemePalettePicker.vue`: выбор одной из 4 цветовых палитр (`emerald`, `twilight`, `graphite`, `hearth`) и 6 акцентов (`sapphire`, `emerald`, `lavender`, `amber`, `coral`, `teal`) для `graphite` в компактном и расширенном карточечном режимах.
- `src/components/ToastContainer.vue`: всплывающие уведомления (тосты) об успехе, ошибках или системных событиях.
- `src/components/board/BoardEditor.vue`: рабочая область канбан-доски с перетаскиванием колонок, карточек и привязкой документов (доступ настраивается через `src/components/UnifiedSharePanel.vue`).
- `src/components/ui/` (`UiModal.vue`, `UiAddTile.vue` и базовые элементы управления), `src/styles/z-layers.css` и `src/ui/topLayerGuard.ts` (`src/styles/top-layer-guard.css`): общие UI-примитивы, каноническая шкала `z-index` и гардиан верхнего слоя; `UiModal.vue` является единой базой для всплывающих модальных окон приложения (`--z-modal: 1000`), автоматически рендерит `WinterDialogDecor` при активной зимней теме (проп `winterDecor`, по умолчанию `true`), обрезает скруглённые углы внешней оболочкой с прокруткой внутри `.ui-modal-body`, поддерживает мобильный bottom-sheet и изолирует `scrollbar-width`/`scrollbar-color` в `@supports not selector(::-webkit-scrollbar)` для корректной отрисовки в Chromium 121+; `UiAddTile.vue` — переиспользуемая плитка создания с инеем (`data-winter-frost`), сугробом (`data-winter-snowdrift`) и круглой иконкой «+»; `z-layers.css` изолирует декоративные слои (`[data-winter-snowdrift]`, `[data-winter-frost]` через `isolation: isolate`), задаёт монотонную иерархию слоёв от локального декора до тостов и автоматически повышает `:has(...)` хост-контейнеры (карточки, сайдбар, шапки) при открытии внутри них инлайн-поповеров; `topLayerGuard.ts` (`isPointerAllowedForElement`, `addAmbientPointerListener`, `installTopLayerObserver`) отслеживает открытые модалки, ПКМ-меню, выпадающие списки, поповеры и физические перекрытия шапок/сайдбара/тостов, синхронизирует `html[data-top-overlay="modal" | "popup"]` и блокирует срабатывание интерактивных элементов нижнего слоя, сохраняя интерактивность элементов внутри самого активного верхнего окна.
- `src/components/wishlist/` (`WishlistBoard.vue`, `WishlistHero.vue`, `WishlistCard.vue`, `WishlistRichText.vue`, `WishlistItemModal.vue`, `WishlistHeaderModal.vue`, `WishlistReserveModal.vue`, `WishlistSpoilModal.vue`, `WishlistShareModal.vue`): доска вишлиста с левосторонним Masonry (`ResizeObserver`), сворачиваемой матовой шапкой-гирляндой, Pointer Events + FLIP перетаскиванием, карточками подарков со стеклянным ёлочным шаром и WebGL-огнём (`useWishlistFireShader.ts`), а также диалоги управления/бронирования/доступа поверх общих `src/components/ui/` примитивов.
- `src/components/DriveItemsView.vue`, `src/components/DriveItemCard.vue`: отображение сетки и списка файлов `/drive` с пакетным запросом миниатюр карточек через `driveApi.getThumbLinks` (`POST /api/drive/thumbs/links`) для картинок, видео, PDF, EPUB и текстовых файлов с фоллбеком на типовые иконки.
- `src/components/dashboard/DashboardSidebar.vue`: единый сворачиваемый и изменяемый по ширине (`160..440 px`, `< 110 px` сворачивает) сайдбар без узкого Activity Bar с плашкой `Главная`, единым деревом (`Q Space` → `shared`/`public`/`home`, `Clouds` → Яндекс Диск / Telegram скоро, `Альбомы` с компактной кнопкой `+`, `Корзина`), нижним переключателем режимов `[ Файлы | Медиа ]`, футером (`AccountMenu` + кнопка `Устройства и синк` с индикатором онлайна), авто-раскрытием при наведении перетаскивания (450 мс) и слотом `#gallery-sidebar`.
- `src/components/dashboard/ExplorerInlineSearch.vue`, `src/components/dashboard/ActiveFiltersStrip.vue`: единая inline-строка поиска Варианта A (`data-s2-search`, глобальный хоткей `Ctrl+K` только в нативном `title` на не-сенсорных экранах, без встроенной плашки области и `.s2-kbd` внутри `.s2-box`) для шапок `Файлы` и `Медиа` с контекстными placeholder'ами (`Поиск в Q Space…` / `Поиск в «Папке»…` / `Поиск по всему Q Space…`), полноширинным `16px` мобильным раскрытием (`is-mobile-expanded` + `[data-testid="s2-mobile-back"]` + LIFO `useBackHandler`), телепортируемым фасетным меню (`[data-s2-popover]` для `topLayerGuard`: поповер на ПК или Liquid Glass Bottom Sheet `.is-sheet` с `[data-testid="s2-sheet-backdrop"]` на `<= 768 px` / `pointer: coarse`), строго кандидатными типами (`OR`) и тегами (`AND`) со счётчиками без фейковых fallback-списков (при `0` тегов секция «Теги» скрывается; при `>= 10` появляется мини-поиск `[data-testid="s2-tag-mini-search"]`). `ActiveFiltersStrip.vue` скрыт в покое и при активном поиске/фильтрах отображает компактный сегмент области `[data-testid="afs-scope-toggle"]` (`[ В «Папке» | Весь Q Space ]`), счётчик `Найдено: N`, снимаемые чипы и кнопку сброса.
- `src/dashboard/search-facets.ts`, `src/dashboard/resource-filters.ts`, `src/composables/useExplorerFacetSearch.ts`: чистый фасетный движок и composable поиска Проводника. `computeSearchFacets()` вычисляет доступные типы (`SEARCH_FACET_TYPE_ORDER`: `folder`, `doc`, `pdf`, `canvas`, `board`, `photo`, `video`, `html`, `file`, `classifySearchItemType()`) и нормализованные теги (`cleanTagLabel()`, `normalizeTagKey()`, сортировка по убыванию частоты) строго по кандидатам выбранной области; `matchesSelectedTags(..., mode = 'and')` сужает выдачу по всем выбранным тегам; `useExplorerFacetSearch()` строит замыкание поддерева папки (`subtreeFolderIds`), лениво предзагружает дочерние папки (`prefetchSubtreeFiles()`), запрашивает серверный `driveApi.search({ q, folderId })` с `250 ms` debounce (`scopeMode === 'current'` в папке или без `folderId` в `'global'`) и объединяет локальные ресурсы/подпапки и файлы Диска без дубликатов для сетки и таблицы `DashboardView.vue`, где карточки `DashboardResourceCard.vue` и `DashboardFolderFiles.vue` показывают кликабельные пилюли папки-источника `[data-card-folder-jump]`.
- `src/components/dashboard/ExplorerHeadroomBar.vue`: верхняя панель 46 px с авто-скрытием при прокрутке (Headroom), кнопкой раскрытия свёрнутого сайдбара `◧`, навигационными стрелками, единым поиском `ExplorerInlineSearch.vue` (включая состояние `.ws-header.is-mobile-search-expanded` на мобильных) и иконочным переключателем вида.
- `src/components/dashboard/ExplorerMobileTabBar.vue`: нижняя капсульная панель переключения режимов на мобильных экранах Capacitor Android (`Главная | Файлы | Медиа | Меню`).
- `src/components/dashboard/ExplorerTableView.vue`: сортируемая таблица Windows Explorer без колонки чекбоксов с поддержкой `Click` / `Ctrl` / `Shift` / `Shift+↑↓` и группового Drag & Drop.
- `src/components/dashboard/ExplorerContextMenu.vue`, `src/components/dashboard/ExplorerDragBadge.vue`: плавающее контекстное меню одиночных/групповых действий и пилюля счётчика перетаскиваемой группы объектов.
- `src/components/dashboard/DashboardAddDialog.vue`: диалог создания и загрузки (6 плиток `3×2`: Канвас, Документ, HTML, Шаблон, Папка, Альбом и большая drag-and-drop зона загрузки) на базе `UiModal`; принимает проп `disabledItems` (`Partial<Record<AddDialogDisabledKey, string>>`) для показа недоступных в текущем облаке плиток с пояснением вместо скрытия.
- `src/components/photos/GalleryUploadFolderPicker.vue`: выбор папки назначения при загрузке в Галерею на базе `UiModal` (`WinterDialogDecor`, мобильный bottom-sheet и `overflow-x: hidden` для глубоких деревьев).
- `src/components/dashboard/DashboardSpace.vue`: представление альбома с двойным видом («Лента / Таблица»), фильтрацией по дереву и настройкой доступа через `src/components/UnifiedSharePanel.vue`.
- `src/components/dashboard/DashboardYandexDisk.vue`: просмотр и управление файлами и папками подключённого Яндекс Диска внутри дашборда.
- `src/components/dashboard/DashboardViewToggle.vue`: строго иконочный переключатель режима отображения (`explorer`: плитка/таблица; `album`: лента/таблица).
- `src/components/dashboard/InteractiveTemplatePicker.vue`: диалог выбора типа интерактивного шаблона или импорта персонажа из JSON.
- `src/components/photos/DrivePhotos.vue`: контейнер Галереи в стиле macOS Photos (верхняя панель без стрелок навигации: «Квадраты/Пропорции», ползунок масштаба `72..280 px`, сегменты `Годы | Месяцы | Дни`, бейдж `(N ✕)`, `ⓘ`, `↑ Поделиться`, `♡ Избранное`, поиск по смыслу и по индексу Яндекс Диска через `yandexDisk.searchMedia`, единая строка поиска Варианта A `ExplorerInlineSearch` с полноширинным мобильным раскрытием `.dp-top.is-mobile-search-expanded`, контекстный переключатель области и живые фасеты типов/тегов в `ActiveFiltersStrip` без фейковых тегов, контекстное меню группы и изменяемая по ширине панель свойств). В разделах общей ленты явно передаёт `sources: ['qspace', 'yandex']` при подключённом Яндекс Диске (иначе `['qspace']`); для раздела «Избранное» догружает метаданные путей Яндекса батчами через `yandexDisk.lookupMedia` (`POST /api/yandex-disk/media/lookup`), оставляя клиентскую подмешку `supplementaryItems` только в «Избранном» и альбомах с источниками Яндекса. Стартовые вторичные запросы (`refreshSidebarCounts` со сводками и корзиной, `loadSpaces`) отложены до события `first-screen-ready` от `PhotosFeed` или таймаута `1500 мс`.
- `src/components/photos/GallerySidebar.vue`, `src/components/photos/GalleryPeopleGrid.vue`: боковая панель Галереи (`Фото`, `Spaces`, `Папки хранилища` с авто-подсветкой выбранного файла) и сетка портретов людей. Создание Space из этой панели через `DashboardView.createSpace` сохраняет раздел `gallery` и открывает новый Space через `onGallerySelectAlbum`, а общий запуск создания Space из Проводника по-прежнему открывает раздел `space`.
- `src/components/explorer/PrioritySortBar.vue`: общий примитив многоключевой сортировки/группировки с 1:1 drag-to-reorder, per-row направлением и настройкой плашек; используется обёрткой `src/components/photos/PhotosViewBar.vue` («Медиа») и разделами `src/components/dashboard/DashboardShared.vue` («Доступные мне») и `src/components/dashboard/DashboardSpacesOverview.vue` (`Spaces`).
- `src/components/sharing/SaveSharedControl.vue`, `src/components/sharing/SaveSharedChecklist.vue`, `src/sharing/useSaveShared.ts`, `src/api/sharedMounts.ts`: кнопка «Добавить к себе» за флагом `VITE_QSPACE_SHARED_MOUNTS_ENABLED` (`src/sharing/sharedMountsFlag.ts`): на десктопе — клик + hover-dwell (`200ms`) с поповером и независимым снятием «Поделились со мной», на мобильных — немедленное сохранение + шторка `UiModal` с «Отменить».
- `src/components/sharing/SharedPendingInvites.vue`, `src/components/sharing/AuthorContactPopover.vue`, `src/components/sharing/SharedHoverTooltip.vue`, `src/components/notifications/NotificationBell.vue`, `src/notifications/useNotifications.ts`, `src/notifications/notificationsFlag.ts`, `src/notifications/handleDisplay.ts`, `src/api/notifications.ts`: входящие приглашения, центр уведомлений и публичные `@handle` за флагом `VITE_QSPACE_NOTIFICATIONS_AND_HANDLES_ENABLED`. `useNotifications.ts` держит модульный синглтон списка уведомлений, счётчика `unreadCount`, SSE-подписки `/api/notifications/stream`, шины синхронизации `onIncomingMutated`/`notifyIncomingMutated` между `NotificationBell`, `DashboardShared` и `DashboardAccessRequests`, а также моста с нативными уведомлениями Android (`src/notifications/qspaceNotificationsNative.ts`). `AuthorContactPopover.vue` открывает телепортируемый поповер автора по ЛКМ (`+ Добавить в контакты` и быстрый фильтр по автору), `SharedHoverTooltip.vue` показывает расширенные сведения при удержании курсора `420 мс` под защитой `isPointerAllowedForElement` с тёплой переключкой `[data-instant]`. `handleDisplay.ts` скрывает синтетические адреса `*@telegram.invalid` во всех компонентах контактов, шаринга и настроек.
- `src/components/photos/PhotosViewBar.vue`, `src/components/photos/usePhotosView.ts`: плавающая кнопка многоключевой сортировки и выбора подписей плиток, синхронизированная с Headroom.
- `src/components/photos/PhotosFeed.vue`, `src/components/photos/photoGridLayout.ts`, `src/components/photos/thumbScheduler.ts`, `src/components/photos/thumbhashPlaceholder.ts`, `src/components/photos/groupTitle.ts`, `src/components/photos/PhotosGroupHead.vue`: виртуализированная единая стена фото (`gap: 2px`, режимы `square`/`ratio`, `Ctrl+wheel`/pinch zoom, спокойный одиночный клик без зелёной галочки, групповые галочки при `2+` выделенных, marquee и Group DnD). `photoGridLayout.ts` строит каркас раскладки по кускам `FEED_CHUNK_SIZE` (200) через `UnitData` (`count`, `chunks`, `segments` — включая сегменты общих папок из сводки до загрузки кусков) с рядами-плейсхолдерами точной высоты в `square` и привязкой прокрутки `anchorAt`/`restoreAnchor` в том же кадре; `PhotosFeed.vue` запрашивает единую ленту хаба (`photosApi.summary` + `photosApi.itemsAt` со смещением куска и явным `sources`), использует прямые URL миниатюр (`thumbSrcFor`: `previewSrc` Яндекса / `thumbUrl` Q Space с фоллбэком на `renditionUrl`), дозагружает куски после удалений, показывает плашку индексации Яндекса и нижний чип «Найдено ещё» (`yandex.state === 'indexing'`, перестроение по клику с сохранением якоря) и эмитит `first-screen-ready` один раз за обновление ленты, когда все видимые плитки загружены или помечены недоступными; `thumbScheduler.ts` (`createThumbScheduler`) управляет очередью превью (видимые → запас по направлению → запас против направления, лимит `THUMB_MAX_CONCURRENT = 6`, пауза при броске `THUMB_FLING_VELOCITY`, отмена вне окна и повтор с `THUMB_RETRY_DELAY_MS`); `thumbhashPlaceholder.ts` (`thumbhashDataUrl`) декодирует `thumbhash` в кэшируемые data-URL заглушки.
- `src/components/photos/PhotosScrubber.vue`: слайдер по датам/группам внутри ленты.
- `src/components/photos/PhotosSearchGrid.vue`: плоская сетка результатов поиска (`photosApi.search`) без групп и слайдера.
- `src/components/photos/PhotoPanel.vue`: панель свойств фото в стиле Liquid Glass (`photosApi.details/edit/albums`).
- `src/components/photos/PhotoViewer.vue`: полупрозрачный просмотр фото и видео (`backdrop-filter: blur(22px)`, закрытие кликом по фону, независимая боковая панель `ⓘ` и нижняя лента миниатюр Filmstrip).
- `src/components/photos/usePhotoSelectionActions.ts`: действия переноса, добавления в альбом и удаления для выделенных фото.
- `src/views/McpAuthorizeView.vue` запрашивает аккаунт и сведения о клиенте через `oauthConsent`. Страница отправляет решение только по нажатию кнопки и проверяет, что сессия не сменилась. Перед переходом сверяет origin и путь ответа с адресом возврата из запроса согласия.
- `src/components/settings/McpAccessFields.vue` и `src/components/settings/mcpAccess.ts` отвечают за общие для OAuth и ручной выдачи токенов поля доступа и подготовку прав для хаба.
- `src/components/settings/McpTokensPanel.vue`: панель выпуска и управления личными токенами доступа по протоколу MCP.
- `src/components/tabs/TabsButton.vue`: кнопка со счётчиком вкладок для вызова панели переключения активных ресурсов на Android.

---

## 3. Состояние приложения (State Management)

> [!IMPORTANT]
> **В клиенте нет Pinia и Vuex**: использование внешних библиотек управления состоянием исключено. Состояние распределено по **модульным реактивным синглтонам** (`reactive`, `ref`, `shallowRef`) и composables-функциям.

### Модульные синглтоны состояния

1. **Реестр вкладок приложения** — [`src/tabs/registry.ts`](../src/tabs/registry.ts):
   - Хранит список открытых вкладок: `const state = reactive<State>({ tabs: [], aliases: {}, activeKey: null })`.
   - Кэширует вкладки пользователя (до 8 вкладок, до 3 одновременно бодрствующих страниц в `<KeepAlive>`), персистится в `localStorage['qcanva:tabs:<userId>']`.
2. **Память скролла спящих вкладок** — [`src/tabs/scrollMemory.ts`](../src/tabs/scrollMemory.ts):
   - Хранит смещения скролла: `const positions = new Map<Element, { top: number; left: number }>()`.
   - Предотвращает сброс прокрутки DOM-элементов браузером при засыпании вкладки и восстанавливает позицию при пробуждении.
3. **Очередь системных диалогов** — [`src/composables/appDialog.ts`](../src/composables/appDialog.ts):
   - Очередь диалогов: `const queue = shallowRef<AppDialogEntry[]>([])`.
   - Обеспечивает асинхронные вызовы `confirmDialog()`, `alertDialog()`, `promptDialog()`, `confirmDelete()`.
4. **Система всплывающих тостов** — [`src/composables/useToast.ts`](../src/composables/useToast.ts):
   - Список уведомлений: `const toasts = ref<Toast[]>([])`.
   - Управляет временем отображения и авто-закрытием всплывающих сообщений.
5. **Многослойная тема оформления** — [`src/composables/useTheme.ts`](../src/composables/useTheme.ts), [`src/theme/flag.ts`](../src/theme/flag.ts), [`src/theme/theme.ts`](../src/theme/theme.ts), [`src/theme/palettes.ts`](../src/theme/palettes.ts), [`public/theme-bootstrap.js`](../public/theme-bootstrap.js):
   - Разделяет три независимых атрибута на `document.documentElement`: `data-theme="dark | light"` (полярность, локально на устройство в `qcanva:theme:v1` с поддержкой `system`), `data-palette="emerald | twilight | graphite | hearth"` (`qcanva:palette:v1`, по умолчанию `emerald`) и `data-accent="sapphire | emerald | lavender | amber | coral | teal"` (`qcanva:accent:v1`, по умолчанию `sapphire`, активен в палитре `graphite`). Выбор палитр и акцентов, их применение на старте и серверная синхронизация `ui.theme` включаются экспериментальным флагом сборки `VITE_QSPACE_MULTI_THEMES_ENABLED=1` (включён в `.env.dev`, выключен по умолчанию); без флага клиент остаётся на базовой палитре `emerald` без запросов к `/api/me/preferences/ui.theme`.
   - `public/theme-bootstrap.js` (флаг `data-multi-themes` подставляется в `index.html` из `vite.config.ts`) читает ключи синхронно до монтирования Vue, выставляет атрибуты на `<html>`, `colorScheme` и `<meta name="theme-color">`, а `useTheme()` при включённом флаге синхронизирует `palette` и `accent` авторизованного пользователя между устройствами через `GET/PUT /api/me/preferences/ui.theme` ([`src/api/preferences.ts`](../src/api/preferences.ts)), не затирая свежий локальный выбор и корректно сбрасывая состояние при `onAuthCleared`.
6. **Языковая локаль** — [`src/composables/useI18n.ts`](../src/composables/useI18n.ts):
   - Текущий язык: `const locale = ref<UiLocale>(initialLocale())`.
   - Синхронизирует значение с атрибутом `<html lang="...">` и хранилищем `localStorage['qcanva:locale']`.
7. **Стек кнопки «Назад» (Android Back Button)** — [`src/composables/useBackHandler.ts`](../src/composables/useBackHandler.ts):
   - Стек обработчиков: `const handlers: BackHandler[] = []`.
   - Реализует структуру LIFO: открытые диалоги, шторки и подпапки закрываются по кнопке «Назад» раньше, чем произойдёт выход из приложения или смена роута.
8. **Локальная нода хранения телефона** — [`src/composables/usePhoneNode.ts`](../src/composables/usePhoneNode.ts):
   - Модульное состояние: `availability`, `snapshot`, `permissions`, `policy`, `liveDownloads = reactive(new Map())`.
   - Управляет состоянием встроенного в Android Rust-агента хранения.
9. **Кэш подписанных токенов миниатюр фото** — [`src/api/photos.ts`](../src/api/photos.ts):
   - Кэш токенов: `const tokenCache = new Map<string, { token: string; expiresAt: number }>()` (пачки до 500 хэшей, запас 60 с).
   - Кеширует временные токены для отображения картинок Immich через защищённые URL без отправки Bearer-заголовка в `<img src>`.
10. **Журнал фоновых процессов** — [`src/composables/useActivityJournal.ts`](../src/composables/useActivityJournal.ts):
   - Модульный реестр задач `tasks = ref<ActivityTask[]>([])` (`upload`, `download`, `bulk`, `sync`, `media`) с прогрессом `0..100` или `null` (indeterminate), статусами (`running` / `done` / `error` / `cancelled`), взвешенным общим прогрессом активной волны, отменой (`cancelTask` / `AbortController`) и мостом `useSyncActivity()` для редакторов.
11. **Настройки раскладки и групповой Drag & Drop** — [`src/composables/useExplorerLayoutPrefs.ts`](../src/composables/useExplorerLayoutPrefs.ts), [`src/composables/useExplorerGroupDnd.ts`](../src/composables/useExplorerGroupDnd.ts):
   - Модульный синглтон `useExplorerLayoutPrefs` персистит `qspace:viewMode`, `qspace:albumView`, `qspace:sidebarCollapsed`, `qspace:sidebarWidth`, `qspace:lastExplorerRoute`, `qspace:showFilesInTree`, `qspace:galleryAspectMode`, `qspace:photoTileH`, `qspace:activityJournalPos` и `qspace:favorites` в `localStorage` и держит состояние `headroomHidden`.
   - `useExplorerGroupDnd` хранит `activeDrag`, `dragCursor`, `dropTarget`, `springHoverId` и таймер авто-раскрытия папок `SPRING_EXPAND_DELAY_MS = 450`.
   - [`src/composables/useExplorerWorkspaceHelpers.ts`](../src/composables/useExplorerWorkspaceHelpers.ts) предоставляет чистые функции построения/разрешения путей (`buildExplorerPath`, `resolveExplorerPath`) и нормализации строк таблицы (`buildFolderExplorerTableRows`).
12. **Единый слой хранилищ и канонических URL (`src/storage/`, `src/navigation/`)**:
    - [`src/storage/types.ts`](../src/storage/types.ts), [`src/storage/storageRegistry.ts`](../src/storage/storageRegistry.ts), [`src/storage/explorerActions.ts`](../src/storage/explorerActions.ts), [`src/storage/adapters/qspaceStorageAdapter.ts`](../src/storage/adapters/qspaceStorageAdapter.ts), [`src/storage/adapters/yandexStorageAdapter.ts`](../src/storage/adapters/yandexStorageAdapter.ts): единый контракт `StorageAdapter` (`ExternalRef` + `StorageCapabilities` с профилями `qspace`, `yandex`, `gdrive`, `telegram`, `icloud`), вычисление причин отключения плиток `getDisabledCreateReasons` и централизованный диспетчер действий Проводника (`createFolder`, `createMarkdown`, `uploadFiles`, `rename`, `move`, `remove`).
    - [`src/navigation/resourceUrls.ts`](../src/navigation/resourceUrls.ts) и [`src/navigation/publicSectionFlag.ts`](../src/navigation/publicSectionFlag.ts): единый построитель/парсер постоянных ссылок ресурсов (`/canvas/:id`, `/docs/:id`, `/edit/html/:id`, `/templates/:id`, `/docs/file/:key`) и иерархических путей Проводника с двухсторонней синхронизацией `router <-> DashboardView` (`F5` + `Back`/`Forward`), проверяемый статическим тестом `src/navigation/resourceUrls.lint.test.ts`.
13. **Единая зимняя тема, физика сугробов и WebGL-огонь вишлиста** — [`src/composables/useWinterTheme.ts`](../src/composables/useWinterTheme.ts), [`src/composables/useWinterSnowdrift.ts`](../src/composables/useWinterSnowdrift.ts), [`src/composables/useWishlistFireShader.ts`](../src/composables/useWishlistFireShader.ts), [`src/styles/winter.css`](../src/styles/winter.css):
   - `useWinterTheme` синхронизирует `document.documentElement.dataset.winter = 'on' | 'off'` с состоянием `winterVisible` (с учётом 540 мс анимации выхода и `prefers-reduced-motion`); зимнее оформление (`WinterSnowfall` на одном `<canvas>` с ограничением ≤ 30 кадров/с, паузой в скрытой вкладке и статическим кадром при `prefers-reduced-motion`, статическое свечение FAB без бесконечной CSS-анимации, `[data-winter-frost]`, `[data-winter-snowdrift]`, `WinterDialogDecor`) применяется сквозно во всех вкладках Проводника, «Медиа» (`DrivePhotos.vue`, `GallerySidebar.vue`), карточках «Моих ссылок» (`DashboardMyLinks.vue`) и всех модалках на базе `UiModal.vue`.
   - [Рисунок снега на плитках](../src/composables/winterSnowPatches.ts) зависит от ширины плитки и ключа элемента. Для карточек с боковым наносом 42 точки распределяются вдоль контура. При движении указателя проверяется весь отрезок между событиями, включая вертикальную грань. Таймер восстановления, частицы и защита от взаимодействий сквозь модальные окна общие для всех сугробов.
   - `useGlobalWinterSnowdrifts()` (инициализируется в `src/App.vue`) отслеживает элементы `[data-winter-snowdrift]` через `MutationObserver` и `ResizeObserver` и через `IntersectionObserver` держит снег только у карточек не дальше 800 px от экрана (ушедшая карточка помнит форму сугроба, но не хранит картинку); размеры всех сугробов читаются до первой записи в страницу, иначе браузер пересчитывает её разметку на каждую карточку; отрисовывает 42-узловые сугробы на `.wl-snow-canvas` и мировой слой частиц `.winter-world-canvas` (`z-index: 9998`, скрывается через `display: none` при отсутствии частиц; rAF-цикл засыпает в простое и на время cooldown-паузы, просыпаясь по одиночному таймеру к ближайшему `regrowAt`) с инерционным сбросом снега мышью (скорость считается по `event.timeStamp`; выше `FLICK_SPEED` подъём и разлёт растут с импульсом и плавно насыщаются, быстрые снежинки тормозит воздух; путь указателя проверяется примерно каждые 14 px, чтобы рывок не проскакивал сугроб), восстановлением, термическим таянием (`setSnowdriftThermalState`) и вспышкой хлопка (`triggerWinterFlamePopBurst`).
   - В зимней теме `src/composables/wishlistIgnition.ts` связывает иней и огонёк. `src/components/wishlist/WishlistStars.vue` запускает искры через Web Animations API, при возврате последней зажигает фитиль. При прерывании старые анимации отменяются. `src/components/wishlist/GrowingBough.vue` открывает ветки по общим картам времени. Выбор растения определяется идентификатором желания и не требует нового поля на сервере.
   - `src/components/wishlist/WishlistBauble.vue` выводит один и тот же шарик на карточке и в фильтре. Для спокойного пламени `src/composables/wishlistFlame.ts` берёт кадры из общей текстуры. `useWishlistFireShader` сохраняет реакцию на курсор, хлопок при тушении и волну в обычной теме. Работает резервная отрисовка без WebGL. При уменьшении движения показывается статичный кадр.
   - `WishlistItemModal` использует `UiModal` с параметром `keyboardAware`. На компактном экране `src/composables/useKeyboardInset.ts` учитывает видимую высоту над клавиатурой. Гирлянда и письмо появляются с общей зимней темой.

---

## 4. API-слой (`src/api/*`)

Все HTTP-запросы к бэкенд-хабу централизованы в директории `src/api/`. Базовый URL формируется динамически через `resolveApiBase()` и по умолчанию имеет глобальный префикс `/api`. Все защищённые запросы автоматически добавляют заголовок `Authorization: Bearer <token>`.

### Карта модулей API и доменов хаба

| Файл модуля | Домен хаба / Назначение | Экспортируемые клиенты и функции |
|---|---|---|
| [`src/api/client.ts`](../src/api/client.ts) | Базовый транспорт, авторизация, канвасы, документы (вкл. `textDocuments.uploadAttachment`), теги, папки, вишлисты, MCP | `request()`, `auth`, `resourceFolders`, `canvas`, `htmlDocuments`, `textDocuments`, `interactiveTemplates`, `wishlists`, `plugins`, `accessRequests`, `tags`, `mcpTokens`, `oauthConsent`, `recentResources`, `uploadImage()` |
| [`src/api/shares.ts`](../src/api/shares.ts) | Публичные и прямые ссылки доступа `/s/:token`, скачивание и резолв относительных картинок `.md` в расшаренных папках | `sharesApi` (`getPublic`, `unlock`, `downloadUrl`, `relativeAssetUrl`, `fetchPublicFileText`), `buildFullShareUrl()`, `resolveShareAssetUrl()` |
| [`src/api/drive.ts`](../src/api/drive.ts) | Диск Q Disk, файлы, папки, корзина, безопасность Q Control, устройства | `driveApi`, `uploadFile()`, `checkUploadConflicts()`, `downloadDriveFile()`, `resolveDownloadUrl()`, утилиты размеров и реплик |
| [`src/api/downloads.ts`](../src/api/downloads.ts) | Публичная раздача сборок `qspace-agent` и ссылка на Android APK | `fetchAgentManifest()`, `parseAgentManifest()`, `agentInstallCommand()`, `agentBinaryUrl()`, `getAndroidApkUrl()` |
| [`src/api/photos.ts`](../src/api/photos.ts) | Фото: единая лента (`sources`, куски по смещению), поиск, альбомы, сведения о фото, предпочтения вида, прямые ссылки и токены миниатюр | `photosApi`, `hubPhotosApi`, `thumbSrcFor()`, `encodeFeedOffsetCursor()`, `renditionUrl()`, `isSearchUnavailable()`, `isPhotosEnabled()` |
| [`src/api/yandexDisk.ts`](../src/api/yandexDisk.ts) | Интеграция Яндекс Диска: файлы, папки, стриминг, индекс медиа на хабе (`lookupMedia`, `searchMedia`), привязка `.md` к документу (`bindMarkdown`) | `yandexDisk`, `yandexPreviewUrl()`, `downloadYandexLink()`, `uploadYandexFile()`, `isYandexMediaItem()`, `isYandexReconnectError()` |
| [`src/api/clientMediaUpload.ts`](../src/api/clientMediaUpload.ts) | Фоновая загрузка клиентских миниатюр и базовых метаданных после `uploadFile()` | `uploadClientThumbnail()`, `uploadClientMediaMeta()`, `uploadClientPreviewForFile()`, `uploadClientPreviewForItems()` |
| [`src/utils/clientMediaPreview.ts`](../src/utils/clientMediaPreview.ts) | Чистый TS-генератор ~250px миниатюр (Canvas) и парсер базового JPEG EXIF / длительности видео | `generateClientMediaPreview()`, `parseJpegExif()`, `isSupportedClientMedia()` |
| [`src/api/photos.mock.ts`](../src/api/photos.mock.ts) | Генератор мок-данных фото для разработки и тестов без хаба | `createPhotosMock()`, `renditionUrlMock()` |
| [`src/api/preferences.ts`](../src/api/preferences.ts) | Синхронизация пользовательских предпочтений (`/api/me/preferences/:key`, включая `ui.theme`) | `getPreference()`, `putPreference()` |
| [`src/api/admin.ts`](../src/api/admin.ts) | Консоль администратора: лимиты файлов, квоты хранилища | `adminRequest()`, `adminApi` |
| [`src/api/hubOverride.ts`](../src/api/hubOverride.ts) | Отладочный резолв адреса хаба и WebSocket-ориджина | `resolveApiBase()`, `resolveWsOrigin()`, `isHubOverrideAllowed()`, `normalizeHubOverride()` |
| [`src/api/hubSwitch.ts`](../src/api/hubSwitch.ts) | Безопасная смена сервера с обязательным сбросом JWT токена | `applyHubOverride()` |
| [`src/api/public-origin.ts`](../src/api/public-origin.ts) | Вычисление канонического домена для ссылок общего доступа | `getPublicOrigin()` (защита от `https://localhost` в Capacitor) |
| [`src/api/hub-schema.d.ts`](../src/api/hub-schema.d.ts) | Типы API хаба, сгенерированные `openapi-typescript` из схемы хаба `canvas-server-back/docs/api/openapi.json`. Руками не править | `paths`, `operations`, `components` |
| [`src/api/hub-types.ts`](../src/api/hub-types.ts) | Выборки из сгенерированной схемы для модулей `src/api/*` | `HubResponse`, `HubBody`, `HubQuery`, `HubSchema`, `ItemOf`, `Refine` |

### Типы API хаба из схемы OpenAPI

Хаб строит схему OpenAPI из кода (`npm run openapi:export`, файл [`canvas-server-back/docs/api/openapi.json`](https://github.com/Qzarov/canvas-server-back/blob/q-space/docs/api/openapi.json)). Клиент генерирует из неё типы командой `npm run api:types` → `src/api/hub-schema.d.ts`. Модули `src/api/*` не описывают ответы и тела хаба руками, а выводят их из схемы через [`src/api/hub-types.ts`](../src/api/hub-types.ts):

- `HubResponse<'/api/drive/limits', 'get'>` — JSON успешного ответа; `HubBody<…>` — тело запроса; `HubQuery<…>` — query-параметры. Пути — как в схеме, с префиксом `/api`.
- `Refine<T, { kind: DriveItemKind }>` — сгенерированный тип с уточнёнными полями (союз литералов вместо `string`). Уточнять можно только поле, которое есть в схеме, и только совместимым типом.
- Где клиент ждёт не то, что объявил хаб, тип собирается через `Omit<…> & { … }` с комментарием `// расходится со схемой хаба` или `// нет в схеме хаба`; где схема ответ не описывает — остаётся ручной тип с комментарием `// схема хаба не описывает …`.

Поэтому, когда хаб меняет ответ, после перегенерации типов `npm run build` падает в `src/api/*` или в местах использования, а не молча в рантайме.

Ограничения схемы хаба: в большинстве объектов нет списка `required`, поэтому генерация идёт с `--properties-required-by-default` — объявленное поле считается обязательным, `nullable` даёт `| null`. DTO тел без `@ApiProperty` генерируются как `Record<string, never>`.

Переведены `drive.ts` и `admin.ts`; `client.ts`, `photos.ts` пока на ручных типах.

---

## 5. Реальное время и совместная работа (Realtime / Collaboration)

Клиент взаимодействует с WebSocket-сервером хаба на базе библиотеки **Socket.IO**. Каждому типу совместного ресурса выделен изолированный неймспейс (`${WS_URL}/<namespace>`).

### Таблица пространств имён WebSocket

| Ресурс | Namespace | Движок / Протокол | Ключевые события | Composable |
|---|---|---|---|---|
| Канвас | `/canvas-ws` | Операционные трансформации (`canvas-op`) с откатом к snapshot | `join-canvas`, `canvas-op`, `canvas-update`, `cursor-move`, `ruler-update`, `chat-send` | [`src/composables/useCanvasSocket.ts`](../src/composables/useCanvasSocket.ts) |
| Текстовые документы | `/text-docs-ws` | Yjs CRDT + TipTap (`y-prosemirror`, awareness) | `join-text-document`, `text-doc-update`, `text-doc-awareness`, `text-doc-room-state` | [`src/composables/useTextDocumentSocket.ts`](../src/composables/useTextDocumentSocket.ts) |
| Канбан-доски | `/boards-ws` | Секвенционированные ревизии операций доски | `join-board`, `board-op`, `board-op-applied`, `board-op-ack`, `board-room-state` | [`src/composables/useBoardSocket.ts`](../src/composables/useBoardSocket.ts) |
| Листы персонажей | `/character-sheets-ws` | Replay-движок поверх подтверждённого состояния | `join-sheet`, `sheet-op`, `sheet-applied`, `sheet-roll`, `sheet-rolled` | [`src/composables/useCharacterSheetSocket.ts`](../src/composables/useCharacterSheetSocket.ts) |
| HTML-документы | `/html-ws` | Ревизионные операции изменений HTML | `join-html`, `html-op`, `html-op-ack`, `html-room-state` | [`src/composables/useHtmlSocket.ts`](../src/composables/useHtmlSocket.ts) |

### Особенности реализации совместной работы

1. **Yjs CRDT в текстовых документах**: Текст хранится в виде двоичного Y.Doc. Изменения транслируются как base64-кодированные бинарные diff-пакеты (`text-doc-update`). Курсоры и выделения соавторов передаются через протокол Awareness без сохранения в историю документа. Контракт узлов документа синхронизирован с хабом через [`src/documents/document-nodes.ts`](../src/documents/document-nodes.ts) и [`src/documents/schema-contract.ts`](../src/documents/schema-contract.ts) (`EXPECTED_SCHEMA`), включая опциональный атрибут `rawEmbed` на `image` для lossless-сохранения Obsidian `![[...]]`. Относительные вложения (`attachments/...`) валидируются и резолвятся через [`src/canvas/imageUrls.ts`](../src/canvas/imageUrls.ts) (`normalizeSafeRelativeImagePath`, `resolveDocumentImageUrl`), [`src/text-documents/image-node.ts`](../src/text-documents/image-node.ts), [`src/documents/markdown-viewer.ts`](../src/documents/markdown-viewer.ts) и [`src/components/TextDocumentHistoryPanel.vue`](../src/components/TextDocumentHistoryPanel.vue) с токеном `imageToken` (`useResourceImageTokens`).
2. **Канвас: гибридный OT и Snapshot Fallback**: При нормальной связи канвас шлёт точечные мутации `canvas-op`. При сетевых коллизиях, задержках ack или разрыве связи включается circuit breaker, сбрасывающий состояние в полный слепок `canvas-update` / `resync`.
3. **Лист D&D: Deterministic Replay**: Во избежание гонок при бросках кубиков и списании хитпоинтов клиент никогда не применяет удалённые операции напрямую к оптимистичному состоянию. Локальный интерфейс вычисляется путём накатывания очереди неподтверждённых локальных операций на серверную ревизию (`confirmedRevision`).

---

## 6. Интернационализация (i18n)

Интернационализация реализована в единственном файле [`src/composables/useI18n.ts`](../src/composables/useI18n.ts) без привлечения сторонних библиотек.

- **Поддерживаемые языки**: Русский (`ru`) и Английский (`en`).
- **Структура словаря**: `export const messages = { ru: { ... }, en: { ... } } as const;`.
- **Строгая проверка типов**: Тип ключа определён как `export type MessageKey = keyof typeof messages.en;`. TypeScript на этапе сборки контролирует, что каждый добавленный ключ присутствует в обоих словарях.
- **Хранение**: Выбранный язык хранится в `localStorage['qcanva:locale']`. По умолчанию язык определяется по заголовку браузера (`navigator.language.startsWith('ru') ? 'ru' : 'en'`).
- **Синхронизация с DOM**: При смене локали обновляется атрибут `<html lang="...">`, что обеспечивает корректные переносы слов и работу скринридеров.

---

## 7. Переменные окружения и флаги (`VITE_*`)

*(Приведены только имена и влияние на поведение; значения и секреты опущены согласно правилам)*

| Имя переменной | Где используется в коде | Назначение и влияние на поведение |
|---|---|---|
| `VITE_API_URL` | [`src/api/hubOverride.ts`](../src/api/hubOverride.ts) | Базовый URL хаба по умолчанию при сборке (например, `http://localhost:3001/api`), если не задан оверрайд |
| `VITE_CANONICAL_ORIGIN` | [`src/api/public-origin.ts`](../src/api/public-origin.ts) | Канонический домен сервиса для формирования публичных ссылок общего доступа (предотвращает утечку localhost) |
| `VITE_ALLOW_HUB_OVERRIDE` | [`src/api/hubOverride.ts`](../src/api/hubOverride.ts), [`capacitor.config.ts`](../capacitor.config.ts) | При значении `1` включает UI смены адреса хаба в настройках и разрешает Mixed Content (HTTP) в WebView Android для отладки на стендах |
| `VITE_PHOTOS_ENABLED` | [`src/api/photos.ts`](../src/api/photos.ts) | Фича-флаг: при значении `1` включает раздел «Фото» и переключатель «Файлы/Фото» на Диске |
| `VITE_PHOTOS_MOCK` | [`src/api/photos.ts`](../src/api/photos.ts) | Мок-флаг: при значении `1` подставляет локальные сгенерированные фото, папки и альбомы вместо API фото хаба |
| `VITE_ANDROID_APK_URL` | [`src/api/downloads.ts`](../src/api/downloads.ts) | Необязательный прямой URL APK-файла Android для кнопки скачивания на `/downloads` (иначе показывается ссылка на GitHub Releases) |
| `VITE_QSPACE_PUBLIC_SECTION_ENABLED` | [`src/navigation/publicSectionFlag.ts`](../src/navigation/publicSectionFlag.ts) | При значении `1` возвращает раздел «Публичные» в сайдбар и на Главную; по умолчанию выключен (`SHOW_PUBLIC_SECTION = false`), не затрагивая `/s/:token` и `/w/:token` |

---

## 8. Сборка Android и Capacitor

Приложение адаптировано под сборку в нативный APK/AAB для Android с использованием **Capacitor 8**.

- **Конфигурация ([`capacitor.config.ts`](../capacitor.config.ts))**:
  - `appId`: `pro.qzarov.qcanva`, `webDir`: `dist`.
  - `androidScheme`: `https` — WebView загружает веб-ресурсы с `https://localhost`. Стендовая сборка (`VITE_ALLOW_HUB_OVERRIDE=1` при `cap sync`) берёт `http` (`http://localhost`, тоже защищённый контекст): со страницы `https` Chromium блокирует http-картинки и вебсокеты к адресам локальной сети (`10.x`, `192.168.x`) даже при разрешённом смешанном содержимом, поэтому `allowMixedContent` не используется.
  - `CapacitorHttp`: встроенный HTTP-плагин активирован, поэтому все стандартные вызовы `fetch()` выполняются через нативный сетевой стек Android, минуя ограничения CORS WebView.
  - `loggingBehavior: 'none'`: отключает вывод аргументов нативных плагинов Capacitor в `logcat` (исключает утечку JWT / заголовков авторизации в debug-сборках); debug-сборка использует `applicationIdSuffix ".debug"` (`pro.qzarov.qcanva.debug`) для совместной установки рядом с релизным APK.
- **Спящий режим и вкладки ([`src/tabs/`](../src/tabs/))**:
  - На мобильных устройствах открытые документы и канвасы преобразуются во вкладки, управляемые динамическими хостами (`TabHost.ts`) внутри `<KeepAlive :include="liveHostNames">`.
  - При сворачивании вкладки вызывается хук сна (`useViewActivity`), который отключает фоновые таймеры и слушатели, а `src/tabs/scrollMemory.ts` запоминает позицию скролла.
- **Встроенная нода хранения (`qspace-agent`)**:
  - Пакет Android включает нативный плагин `QSpaceAgent` ([`src/native/qspaceAgent.ts`](../src/native/qspaceAgent.ts)), связывающийся через UniFFI с ядром синхронизации на Rust (`libqspace_ffi.so`, `retrySync`, `setAppForeground`, расширенные метрики очередей и ошибок).
  - Демон работает в Android Foreground Service (`QSpaceAgentService`, тип `connectedDevice` с фильтрацией сетевых переключений `NetworkChangeFilter` и ограниченными wake/Wi-Fi локами на время передач), а управление и диагностика ноды отображаются в `DrivePhoneStorage.vue` внутри раздела «Устройства» (`DriveDevicesView.vue`).

---

## 8.1. Десктопная оболочка (Tauri 2, Linux)

Для Linux приложение собирается в десктопную оболочку на **Tauri 2** ([`src-tauri/`](../src-tauri/), подробно — в [desktop.md](desktop.md)).

- **Разделение процессов**: оболочка `qspace-desktop` не встраивает движок синхронизации и общается с отдельной системной службой `qspace-agent` через Unix control socket (`src-tauri/src/agent/client.rs`) и CLI (`src-tauri/src/agent/cli.rs`).
- **Окно, трей и один экземпляр**: окно `main` (`src-tauri/src/window.rs`, 1200×800, минимум 720×480) уничтожается при закрытии, а процесс остаётся в фоне; единый координатор (`src-tauri/src/tray/mod.rs`) обслуживает системный трей и рассылает окну `main` событие `qspace://agent` (в том числе при недоступном трее).
- **Команды и безопасность**: страница получает доступ только к 8 явным командам (`src-tauri/src/commands.rs`, объявленным через `AppManifest::commands` в `src-tauri/build.rs` и ограниченным окном `main` и локальным источником в `src-tauri/capabilities/main.json`), а также к подписке на события; плагины `dialog`, `opener` и `autostart` вызываются только из Rust.

---

## 9. Тестирование

### Unit и компонентные тесты (Vitest)
- **Конфигурация**: [`vitest.config.ts`](../vitest.config.ts), расширяет базовый [`vite.config.ts`](../vite.config.ts).
- **Файл окружения**: [`src/test-setup.ts`](../src/test-setup.ts) добавляет jsdom-заглушки `Element.prototype.scrollIntoView` и `Range.prototype.getClientRects` / `getBoundingClientRect`.
- **Изоляция зависимостей**: В блоке `server.deps.inline` принудительно трансформируются `tippy.js`, `@tiptap/vue-3`, `@tiptap/extension-bubble-menu`, `@tiptap/extension-drag-handle`, что устраняет проблемы ESM/CJS резолвинга в среде Node.js.
- **Запуск**: `npm run test:unit -- --maxWorkers=2` (согласно [docs/rules.md](rules.md)).

### Скриншотные регрессионные тесты (Playwright)
- **Конфигурация**: [`playwright.config.ts`](../playwright.config.ts).
- **Область проверки**: Регрессионные тесты тем оформления и цветовых палитр (`tests/theme.visual.spec.ts`).
- **Параметры проверки**: `maxDiffPixelRatio: 0.01`, автоматический запуск dev-сервера на порту 4175 с отключением анимаций.
- **Запуск**: `npm run test:visual`.

---

## 10. Потоки данных приложения

```mermaid
flowchart TD
    subgraph UI["Пользовательский интерфейс (Views & Components)"]
        V_DASH["DashboardView.vue"]
        V_CANVAS["CanvasView.vue"]
        V_DOC["TextDocumentView.vue"]
        V_HTML["HtmlDocumentView.vue"]
        V_DRIVE["DriveView.vue / DriveDevicesView.vue"]
        V_BOARD["BoardTemplateView.vue / InteractiveTemplateView.vue / WishlistTemplateView.vue / PublicWishlistView.vue"]
    end

    subgraph State["Модульное состояние (Composables & Singletons)"]
        S_TABS["Реестр вкладок (src/tabs/registry.ts)"]
        S_I18N["Локаль i18n (src/composables/useI18n.ts)"]
        S_THEME["Тема (src/composables/useTheme.ts)"]
        S_DIALOG["Очередь диалогов (src/composables/appDialog.ts)"]
        S_PHONE["Нода Android (src/composables/usePhoneNode.ts)"]
        S_WS_CANVAS["useCanvasSocket.ts"]
        S_WS_DOC["useTextDocumentSocket.ts (Yjs CRDT)"]
        S_WS_BOARD["useBoardSocket.ts"]
        S_WS_SHEET["useCharacterSheetSocket.ts"]
    end

    subgraph API["Слой взаимодействия с API (src/api/*)"]
        A_CLIENT["src/api/client.ts (request, auth, resources)"]
        A_DRIVE["src/api/drive.ts (driveApi, uploadFile)"]
        A_PHOTOS["src/api/photos.ts (photosApi, mediaApi)"]
        A_ADMIN["src/api/admin.ts (adminApi)"]
        A_ORIGIN["src/api/hubOverride.ts & public-origin.ts"]
    end

    subgraph Hub["Серверный хаб (canvas-server-back)"]
        H_HTTP["REST API (/api/*)"]
        H_WS["Socket.IO Namespaces (/canvas-ws, /text-docs-ws, etc.)"]
        H_STORAGE["Файловое хранилище S3 / Диск"]
    end

    UI --> State
    UI --> API
    State --> API
    S_WS_CANVAS -.->|WebSocket| H_WS
    S_WS_DOC -.->|WebSocket Yjs| H_WS
    S_WS_BOARD -.->|WebSocket| H_WS
    S_WS_SHEET -.->|WebSocket| H_WS
    API -->|CapacitorHttp / fetch| H_HTTP
    H_HTTP --> H_STORAGE
```
