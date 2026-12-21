> Сверено с `feat/mobile-snow-and-wishlist-baubles`, 2026-12-22 (сенсорное разбрасывание сугробов, покачивание гирлянд/шаров пальцем с защитой от ложного срабатывания при вертикальном скролле и 2-finger pinch в `useWinterSnowdrift.ts` / `useWishlistFireShader.ts` / `WinterGarland.vue`, пустые стеклянные незажжённые шарики вишлиста без нарисованного огня внутри и более деликатная полупрозрачная кнопка-глаз `wl-spoil-eye` в `WishlistCard.vue` / `21-wishlist-board.css`); ранее: `fix/z-layer-snowdrift-and-popup-isolation`, 2026-12-21 (единая шкала визуальных слоёв `src/styles/z-layers.css`, `isolation: isolate` на `[data-winter-snowdrift]`/`[data-winter-frost]` против перекрытия сугробами поповеров боковой панели и шапок, авто-повышение `:has(...)` и линт `src/ui/zLayerIsolation.lint.test.ts`); ранее: `feat/t053-search-and-facets-redesign`, 2026-12-21 (редизайн поиска и фасетных фильтров Варианта A `T-053`: чистая строка `ExplorerInlineSearch` без встроенной плашки области и бейджа `Ctrl+K`, контекстные placeholder'ы, полноширинное `16px` мобильное раскрытие и Liquid Glass Bottom Sheet, контекстный переключатель области `[ В «Папке» | Весь Q Space ]` в `ActiveFiltersStrip`, строго кандидатные фасеты `OR`-типов и `AND`-тегов со счётчиками без фейковых тегов, рекурсивный поиск по подпапкам и серверный `driveApi.search`, кликабельные пилюли перехода к папке `[data-card-folder-jump]`, модули `src/dashboard/search-facets.ts` и `src/composables/useExplorerFacetSearch.ts`); `feat/t017-desktop-shell` @ dc49ee6, 2026-12-21 (десктопная оболочка Tauri 2 в `src-tauri/` и `docs/desktop.md`); `feat/t041-shared-mounts-ui`, 2026-12-21 («Добавить к себе» на чужих публичных и прямых ресурсах `SaveSharedControl.vue` / `SaveSharedChecklist.vue` / `useSaveShared.ts`, обновлённый раздел «Поделились со мной» `DashboardShared.vue` / `useSharedView.ts` с группировкой, фильтрами по альбому и людям, и общий примитив сортировки `PrioritySortBar.vue` за флагом `VITE_QSPACE_SHARED_MOUNTS_ENABLED`); `feat/t030-multi-layer-themes`, 2026-12-21 (многослойная система тем `T-030` за экспериментальным флагом `VITE_QSPACE_MULTI_THEMES_ENABLED`: `data-theme`/`data-palette`/`data-accent`, 4 палитры `emerald|twilight|graphite|hearth`, 6 акцентов `graphite`, `ThemePalettePicker.vue`, синхронизация `/api/me/preferences/ui.theme`, пересборка светлой «Изумрудной» и зачистка хардкодов); `fix/top-layer-pointer-and-hover-guard`, 2026-12-21 (изоляция сугробов, шаров вишлиста, гирлянд, тултипов и hover-эффектов основной страницы под открытыми модалками, ПКМ-меню и поповерами через `src/ui/topLayerGuard.ts` и `src/styles/top-layer-guard.css`); `feat/unified-selection-dock`, 2026-12-21 (единый нижний док мультивыделения `FloatingMultiselectBar` в «Файлах» и «Галерее» по центру активной рабочей области с пружинным откликом на ПКМ, скользящим hover-pill, odometer-счётчиком, единым поповером альбомов и 1:1 свайпом вниз на мобильных); сортировка и подсветка папок, продуктовые лендинги и сугроб на кнопке «+» сверены 2026-12-20 (`dev`); `fix/winter-theme-unification-my-links-and-fire`, 2026-12-20 (сквозное зимнее оформление во всех вкладках Проводника, «Медиа» и модалках `UiModal`, редизайн плиток «Мои ссылки» и перевод «Свойств ссылки» на `UiModal`); `q-space` + `dev` (`#102`, `#103`, `c346862`), 2026-12-20 — иерархические URL `T-051`, единый слой `StorageAdapter`/`explorerActions` + `DashboardAddDialog` `:disabled-items` `T-049`/`B-074`, `GalleryUploadFolderPicker` на `UiModal` `B-069`, скрытие «Публичных» за `VITE_QSPACE_PUBLIC_SECTION_ENABLED` `T-050`, редизайн вишлистов и зимние UI-примитивы `T-052`, эффект удаления, раздел публичных материалов и настройки Markdown в `.env.dev`).

# Функциональная карта веб-клиента QCanva (qcanva-client)

В режиме сборки dev расширенные импорт и экспорт Markdown включены через `VITE_QSPACE_MARKDOWN_META_ENABLED=1` в `.env.dev`. Для обработки метаданных на сервере нужен `QSPACE_MARKDOWN_META_ENABLED=1`.

Флаг сборки `VITE_QSPACE_LANDINGS_ENABLED=1` включает продуктовые страницы. На `/` и `/photos` открывается страница фотографий, на `/workspace` — рабочего пространства, на `/for/drive` — диска. Гости также видят страницу диска на `/drive` без параметров или только с метками `utm_*`. После входа или регистрации открывается выбранный раздел — галерея, дашборд или проводник. Выбор сохраняется при переключении между формами. Ссылки на папки диска требуют входа. В dev флаг включён, по умолчанию выключен.

Флаг `VITE_QSPACE_LANDING_THEME_ENABLED=1` добавляет в шапку продуктовых страниц общее меню системной, светлой и тёмной темы. Выбор сохраняется в браузере и действует во всём приложении. В dev флаг включён. Без него продуктовые страницы остаются светлыми.

Флаг сборки `VITE_QSPACE_MULTI_THEMES_ENABLED=1` (`src/theme/flag.ts`) включает экспериментальные многослойные цветовые палитры (`emerald`, `twilight`, `graphite` + 6 акцентов, `hearth`), их выбор в `ThemeMenu`, `AccountMenu` и «Настройках → Оформление», синхронный bootstrap в `public/theme-bootstrap.js` и синхронизацию `ui.theme` через `/api/me/preferences/ui.theme`. В dev (`.env.dev`) флаг включён; по умолчанию (в продакшене) выключен — клиент работает на базовой палитре `emerald` (Dark/Light).

Флаг сборки `VITE_QSPACE_SHARED_MOUNTS_ENABLED=1` (`src/sharing/sharedMountsFlag.ts`) включает кнопку «Добавить к себе» (`SaveSharedControl.vue`) на чужих публичных ссылках (`/w/:token`, `/s/:token`) и прямых ресурсах (`/templates/:id`, `/docs/:id`, `/edit/html/:id`, `/canvas/:id`), а также обновлённый раздел «Поделились со мной» (`DashboardShared.vue`) с единым списком `GET /api/shares/incoming`, многоключевой группировкой/сортировкой (`PrioritySortBar.vue`), фильтрами по альбомам («Без альбома» + альбомы пользователя), людям и типам (`SpaceFilterDialog.vue`) и режимами «Плитки»/«Таблица» (`ExplorerTableView.vue`). В dev (`.env.dev`) флаг включён; по умолчанию (в продакшене) выключен — клиент сохраняет прежний раздел `/shared` и не обращается к `/api/shares/incoming`, `/api/shares/mounts` и `/api/shares/save-state`.

При сборке с `VITE_QSPACE_MCP_TOKEN_EDIT_ENABLED=1` и поддержке хаба в настройках MCP можно изменить имя, действия и область доступа активного токена. Если хаб разрешает продление, добавьте 7, 30, 90 или 365 дней к текущей дате окончания. По умолчанию срок сохраняется. Ключ повторно не показывается. Функция выключена по умолчанию.

Флаг сборки `VITE_QSPACE_ALIGN_ROW_PREVIEWS_ENABLED=1` выравнивает миниатюры ресурсов по квадратному превью файла в том же ряду плиток на главной, в папках и пространствах. Изображения вписываются без обрезки. В остальных рядах и в списке размеры прежние. По умолчанию флаг выключен.

Флаг сборки `VITE_QSPACE_FORMAT_PREVIEWS_ENABLED=1` включает шаблоны с расширением для файлов без миниатюр в папках, пространствах, на Q Disk и Яндекс Диске. Клиент рисует их по имени файла без запросов к серверу. Готовые миниатюры имеют приоритет. По умолчанию флаг выключен.

Флаг `VITE_QSPACE_EXTENDED_THUMBS_ENABLED=1` включает расширенные миниатюры Q Disk для SVG, исходного кода, аудио и PSD. По умолчанию выключен. Для Яндекс Диска источником превью остаётся Яндекс.

Флаг сборки `VITE_QSPACE_LAYOUT_SHORTCUTS_ENABLED=1` включает горячие клавиши по физическому положению букв и цифр в канвасах, документах, шаблонах, на досках, в поиске, файловом и фотопросмотре. По умолчанию выключен. Сравнение по `KeyboardEvent.code` выполняет `src/utils/shortcutKey.ts`. При отсутствии кода клавиши поддерживается также русская раскладка ЙЦУКЕН. Обычный ввод текста не преобразуется.

В документе систематизированы все пользовательские и системные функции веб-клиента `qcanva-client`, сгруппированные по экранам и функциональным областям. Статус каждой функции строго определён (`в интерфейсе`, `за флагом <VITE_NAME>`, `только Android`, `служебное`), указан точный файл расположения в коде и соответствующий эндпоинт хаба `canvas-server-back`.

---

## 1. Вход и аккаунт

| Функция | Статус | Где в коде | Эндпоинт хаба |
|---|---|---|---|
| При открытии и перезагрузке страницы появляется анимированный треугольник с подписью QSpace. За каждый оборот по буквам слева направо проходит волна. Заставка исчезает после отрисовки первого экрана. Заставка учитывает тему и настройку уменьшения движения, при обычной навигации между разделами не повторяется | в интерфейсе | `index.html`, `public/startup.css`, `src/main.ts` | `—` |
| При открытии документа, Markdown-файла, HTML-страницы, канваса, доски, листа персонажа, вишлиста или общей ссылки треугольник непрерывно вращается вокруг своего центра. За 2,4 секунды логотип делает два оборота. Волна на подписи QSpace движется в такт каждому обороту. На первом он разгоняется, а его стороны изгибаются в изумрудные дуги и образуют вихрь. На втором обороте вращение замедляется, и дуги снова складываются в треугольник. В браузерах без анимации SVG-контуров грани расходятся по прямой. Анимация исчезает сразу после загрузки ресурса. Если включено уменьшение движения, логотип остаётся статичным | в интерфейсе | `src/components/ResourceLoader.vue`, `public/startup.css`, `src/views/` | `—` |
| Вход через Telegram с созданием нового аккаунта при первом входе. Для существующего аккаунта сначала нужна привязка в настройках → Общие → Аккаунт | в веб-интерфейсе при включённой конфигурации хаба и совпадении адреса возврата | `src/components/TelegramAuth.vue`, `src/views/TelegramCallback.vue` | GET `/auth/telegram/config`, GET `/auth/telegram/status`, POST `/auth/telegram/login`, POST `/auth/telegram/link` |
| Аутентификация по email и паролю | в интерфейсе | `src/views/LoginView.vue` | `POST /api/auth/login` |
| Регистрация новой учётной записи | в интерфейсе | `src/views/RegisterView.vue` | `POST /api/auth/register` |
| Выход из учётной записи с очисткой реестра вкладок | в интерфейсе | `src/components/AccountMenu.vue` | `—` |
| Отображение профиля текущего пользователя | в интерфейсе | `src/components/AccountMenu.vue` | `—` |
| Переключение полярности темы (`light` / `dark` / `system`) с хранением локально на устройстве (`qcanva:theme:v1`) | в интерфейсе | `src/components/ThemeSelector.vue`, `src/components/ThemeMenu.vue`, `src/components/AccountMenu.vue`, `src/theme/theme.ts`, `src/composables/useTheme.ts`, `public/theme-bootstrap.js` | `—` |
| Выбор цветовой палитры (`emerald` \| `twilight` \| `graphite` \| `hearth`) и 6 акцентов для `graphite` (`sapphire` \| `emerald` \| `lavender` \| `amber` \| `coral` \| `teal`): синхронный bootstrap (`data-palette`/`data-accent`), хранение в `localStorage` и синхронизация между устройствами авторизованного пользователя | за флагом `VITE_QSPACE_MULTI_THEMES_ENABLED` | `src/theme/flag.ts`, `src/components/ThemePalettePicker.vue`, `src/components/ThemeMenu.vue`, `src/components/AccountMenu.vue`, `src/views/SettingsView.vue`, `src/theme/palettes.ts`, `src/composables/useTheme.ts`, `src/api/preferences.ts`, `public/theme-bootstrap.js` | `GET /api/me/preferences/ui.theme`, `PUT /api/me/preferences/ui.theme` |
| Цвет окна под системными строками Android по активной палитре и полярности (для `emerald`: светлая — `#E4EAE5`, тёмная и полноэкранный просмотр — `#1F2128`), чтобы значки строк были видны и при WebView < 140, где страница не заходит под строки | только Android | `android/app/src/main/java/pro/qzarov/qcanva/shell/QSpaceShellPlugin.kt`, `src/native/qspaceShell.ts` | `—` |
| Быстрое переключение языка интерфейса (RU / EN) | в интерфейсе | `src/components/LanguageToggle.vue` | `—` |
| Вход по временному паролю к защищённому ресурсу | в интерфейсе | `src/components/AccessGate.vue` | `POST /api/auth/resource-password-login` |
| Отладочное переопределение адреса хаба | за флагом `VITE_ALLOW_HUB_OVERRIDE` | `src/components/HubOverrideField.vue` | `—` |

---

## 2. Дашборд и ресурсы

В режиме вкладок панель открытых ресурсов ограничена шириной экрана. Длинные названия сокращаются многоточием, кнопки закрытия остаются видимыми, список прокручивается по вертикали (`src/components/tabs/TabsPanel.vue`).

| Функция | Статус | Где в коде | Эндпоинт хаба |
|---|---|---|---|
| Просмотр списка недавних открытых ресурсов (Recents) | в интерфейсе | `src/views/DashboardView.vue` | `GET /api/recent-resources` |
| Получение списка собственных и доступных канвасов | в интерфейсе | `src/views/DashboardView.vue` | `GET /api/canvas` |
| Получение списка HTML-документов пользователя | в интерфейсе | `src/views/DashboardView.vue` | `GET /api/html-documents` |
| Получение списка текстовых документов пользователя | в интерфейсе | `src/views/DashboardView.vue` | `GET /api/text-documents` |
| Получение списка интерактивных шаблонов (доски, листы, вишлисты) | в интерфейсе | `src/views/DashboardView.vue` | `GET /api/interactive-templates` |
| Получение списка публичных ресурсов (без авторизации); раздел «Публичные» в сайдбаре и на Главной скрыт по умолчанию и включается флагом `VITE_QSPACE_PUBLIC_SECTION_ENABLED=1` (публичные ссылки `/s/:token` и `/w/:token` работают всегда) | за флагом `VITE_QSPACE_PUBLIC_SECTION_ENABLED` | `src/navigation/publicSectionFlag.ts`, `src/components/dashboard/DashboardSidebar.vue`, `src/views/DashboardView.vue` | `GET /api/canvas`, `GET /api/html-documents/public`, `GET /api/text-documents/public` |
| Создание нового канваса | в интерфейсе | `src/views/DashboardView.vue` | `POST /api/canvas` |
| Создание нового HTML-документа | в интерфейсе | `src/views/DashboardView.vue` | `POST /api/html-documents` |
| Создание нового текстового документа | в интерфейсе | `src/views/DashboardView.vue` | `POST /api/text-documents` |
| Создание интерактивного шаблона (доска / лист D&D 5e / вишлист) | в интерфейсе | `src/components/dashboard/InteractiveTemplatePicker.vue` | `POST /api/interactive-templates` |
| Доступ к вишлисту: публичная ссылка `/w/<токен>` (вкл/выкл, перевыпуск) и приглашения по email, из контекстного меню Проводника | в интерфейсе | `src/components/wishlist/WishlistShareModal.vue` | `POST /api/interactive-templates/:id/wishlist/public-link`, `/share` |
| Папки на главной, в Q Storage и вложенных каталогах по умолчанию идут по имени с учётом чисел и языка. Выбранная вручную сортировка имеет приоритет. Каждые 2 открытия за 14 суток заполняют плитку папки градиентом ещё на 20% до полного заполнения на 10-м открытии. Первое открытие учитывается без подсветки. Интенсивность градиента и свечения со второго открытия составляет 20% и растёт на 5 п. п. за каждые 3 открытия после десятого, до 80% с 46-го открытия. Счётчики хранятся локально для каждого пользователя, до 500 последних папок. | Подсветка включена в dev | `src/views/DashboardView.vue`, `src/composables/useFolderFrequency.ts` | `VITE_QSPACE_FOLDER_FREQUENCY_ENABLED=1` |
| Каждые 2 открытия за 14 суток заполняют плитку файла градиентом ещё на 20% до полного заполнения на 10-м открытии. Первое открытие учитывается без подсветки. Интенсивность градиента и свечения со второго открытия составляет 20% и растёт на 5 п. п. за каждые 3 открытия после десятого, до 80% с 46-го открытия. Порядок файлов сохраняется. Отдельная история до 500 последних файлов хранится в браузере для каждого пользователя. Старые счётчики файлов и папок без дат игнорируются. Подсветка обновляется при истечении каждого открытия и при возврате на вкладку. Выделение, генерация превью и команда «Скачать» не учитываются. | Подсветка включена в dev | `src/views/DashboardView.vue`, `src/composables/useFileFrequency.ts` | `VITE_QSPACE_FILE_FREQUENCY_ENABLED=1` |
| Создание папки ресурсов | в интерфейсе | `src/views/DashboardView.vue` | `POST /api/resource-folders` |
| Создание вложенной подпапки в дереве | в интерфейсе | `src/views/DashboardView.vue` | `POST /api/resource-folders` |
| Перемещение папки в иерархии (re-parenting) | в интерфейсе | `src/views/DashboardView.vue` | `PUT /api/resource-folders/:id/parent` |
| Переименование папки ресурсов | в интерфейсе | `src/views/DashboardView.vue` | `PUT /api/resource-folders/:id` |
| Удаление папки ресурсов | в интерфейсе | `src/views/DashboardView.vue` | `DELETE /api/resource-folders/:id` |
| При каждом открытии окна перемещения вложенные ветки свёрнуты. Если исходная папка скрыта, нужно явно выбрать назначение. Перемещение ресурсов и файлов между папками (модальное окно `UnifiedMovePickerModal` и DnD: файлы Диска и Яндекс Диска — в свои и пошаренные папки с ролью `edit`, ресурсы и папки Q Space, а также папки Яндекс Диска — только в свои папки; папки `read` недоступны) | в интерфейсе | `src/views/DashboardView.vue`, `src/components/dashboard/UnifiedMovePickerModal.vue`, `src/components/dashboard/DashboardActiveSubfolders.vue`, `src/components/dashboard/DashboardSidebar.vue`, `src/dashboard/folder-paths.ts` | `PUT /api/resource-folders/:id/resources`, `PATCH /api/drive/files/:id` |
| Множественное выделение и групповые действия (перемещение, скачивание архивом, удаление) в Spaces с учётом ролей (`owner` / `editor` / `viewer`) и владения | в интерфейсе | `src/components/dashboard/DashboardSpace.vue`, `src/dashboard/space-selection.ts`, `src/views/DashboardView.vue` | `PUT /api/resource-folders/:id/resources`, `PATCH /api/drive/files/:id` |
| Изменение порядка сортировки папок перетаскиванием | в интерфейсе | `src/views/DashboardView.vue` | `PUT /api/resource-folders/order` |
| Приглашение пользователя к папке ресурсов | в интерфейсе | `src/views/DashboardView.vue` | `POST /api/resource-folders/:id/share` |
| Отзыв доступа к папке ресурсов | в интерфейсе | `src/views/DashboardView.vue` | `DELETE /api/resource-folders/:id/share` |
| Просмотр прав доступа к папке ресурсов | в интерфейсе | `src/views/DashboardView.vue` | `GET /api/resource-folders/:id/permissions` |
| Закрепление ресурса (pin / unpin) | в интерфейсе | `src/views/DashboardView.vue` | `PUT /api/canvas/:id`, `PUT /api/html-documents/:id`, `PUT /api/text-documents/:id` |
| Быстрое инлайн-переименование ресурса | в интерфейсе | `src/views/DashboardView.vue` | `PUT /api/canvas/:id` |
| Редактирование описания ресурса | в интерфейсе | `src/views/DashboardView.vue` | `PUT /api/canvas/:id`, `PUT /api/html-documents/:id`, `PUT /api/text-documents/:id` |
| Дублирование ресурса | в интерфейсе | `src/views/DashboardView.vue` | `POST /api/canvas/:id/duplicate`, `POST /api/html-documents/:id/duplicate`, `POST /api/text-documents/:id/duplicate` |
| Передача владения ресурсом другому пользователю | в интерфейсе | `src/views/DashboardView.vue` | `POST /api/canvas/:id/transfer-ownership`, `POST /api/html-documents/:id/transfer-ownership`, `POST /api/text-documents/:id/transfer-ownership` |
| Удаление ресурса | в интерфейсе | `src/views/DashboardView.vue` | `DELETE /api/canvas/:id`, `DELETE /api/html-documents/:id`, `DELETE /api/text-documents/:id`, `DELETE /api/interactive-templates/:id` |
| Привязка цветных тегов к ресурсу | в интерфейсе | `src/views/DashboardView.vue` | `PUT /api/canvas/:id`, `PUT /api/html-documents/:id`, `PUT /api/text-documents/:id` |
| Глобальное управление тегами (список, переименование, цвет, удаление) | в интерфейсе | `src/views/DashboardView.vue` | `GET /api/tags`, `PUT /api/tags/:name`, `DELETE /api/tags/:name` |
| Фасетная фильтрация по типам (`OR`-логика между выбранными: `folder`, `doc`, `pdf`, `canvas`, `board`, `photo`, `video`, `html`, `file`) и тегам (`AND`-сужение без `#` и с регистронезависимым сравнением) строго по кандидатам текущей области с живыми счётчиками; при `0` тегов у кандидатов секция «Теги» скрывается (без заглушечных тегов), при `>= 10` тегах показываются топ-10, кнопка дораскрытия и мини-поиск | в интерфейсе | `src/dashboard/search-facets.ts`, `src/dashboard/resource-filters.ts`, `src/composables/useExplorerFacetSearch.ts`, `src/components/dashboard/ExplorerInlineSearch.vue`, `src/views/DashboardView.vue` | `—` |
| Рекурсивный поиск по текущей папке и поддереву (`scopeMode = 'current'` по умолчанию, сброс при смене папки/раздела) и глобальный поиск по всему Q Space (`scopeMode = 'global'` или на `Главной`) по названию, пути папки, тегам и файлам Диска (с `250 ms` debounce через `driveApi.search` + предзагрузкой подпапок поддерева); контекстная полоса `ActiveFiltersStrip` с сегментом `[ В «Папке» \| Весь Q Space ]`, счётчиком `Найдено: N`, снимаемыми чипами и кнопкой перехода на `Весь Q Space` при пустой выдаче в папке; кликабельные пилюли папки-источника `[data-card-folder-jump]` на карточках ресурсов и файлов | в интерфейсе | `src/composables/useExplorerFacetSearch.ts`, `src/components/dashboard/ActiveFiltersStrip.vue`, `src/components/dashboard/DashboardResourceCard.vue`, `src/components/dashboard/DashboardFolderResourceGrid.vue`, `src/components/dashboard/DashboardFolderFiles.vue`, `src/views/DashboardView.vue` | `GET /api/drive/search`, `GET /api/drive/folders/:id/items` |
| Переключение отображения ресурсов (плитка / таблица; в альбомах — лента / таблица, иконки без подписей, персистентно в `qspace:viewMode` и `qspace:albumView`) | в интерфейсе | `src/components/dashboard/DashboardViewToggle.vue`, `src/composables/useExplorerLayoutPrefs.ts` | `—` |
| Сортируемая таблица Windows Explorer без колонки чекбоксов (`Имя`, `Изменён`, `Тип`, `Размер`, `Источник`, `Альбомы`; `Click`/`Ctrl`/`Shift`/`Shift+↑↓`) | в интерфейсе | `src/components/dashboard/ExplorerTableView.vue`, `src/composables/useExplorerWorkspaceHelpers.ts` | `—` |
| Контекстное меню (одиночные и групповые действия: открыть, поделиться, в альбом с боковым hover-подменю и «Новый альбом…», избранное, переместить, переименовать, скачать, свойства, удалить) | в интерфейсе | `src/components/dashboard/ExplorerContextMenu.vue` | `—` |
| Групповой Drag & Drop (перетаскивание нескольких выделенных объектов с плавающим бейджем и авто-раскрытием папок через 450 мс) | в интерфейсе | `src/composables/useExplorerGroupDnd.ts`, `src/components/dashboard/ExplorerDragBadge.vue`, `src/components/dashboard/DashboardSidebar.vue` | `—` |
| Навигация в боковом меню файлов при включённом флаге. «Главная» открывает недавние материалы и объединяет «Поделились со мной» и «Мои ссылки». Q Storage открывает корень хранилища. Стрелки сворачивают обе группы независимо. «Публичные материалы» расположены после альбомов перед корзиной. Без флага сохраняется прежнее дерево. | включено в dev, по умолчанию выключено | `src/components/dashboard/DashboardSidebar.vue` | `VITE_QSPACE_SIDEBAR_NAV_ENABLED=1` |
| «Публичные материалы» открываются отдельной страницей. Для гостей сохраняется публичный каталог. После сборки проверьте, что на главной нет блока публичных материалов, переход из бокового меню открывает каталог и страница остаётся открытой после перезагрузки по адресу `/dashboard?section=public`. | В `.env.dev` задан только `VITE_QSPACE_PUBLIC_PAGE_ENABLED=1`. Для следующей сборки продакшена явно включите оба флага. | `src/views/DashboardView.vue`, `src/navigation/publicSectionFlag.ts` | `VITE_QSPACE_PUBLIC_SECTION_ENABLED=1`, `VITE_QSPACE_PUBLIC_PAGE_ENABLED=1` |
| Единый плавающий Liquid Glass-док мультивыделения снизу по центру активной рабочей области в «Файлах» (`.dashboard-central-shell`) и «Галерее» (`.dp-main`) без сдвига сетки при обводке рамкой: единый порядок действий (`Переместить`, `В альбом ▾` с мгновенным открытием поповера-списка альбомов по наведению и hover-мостом, `Из альбома`, `Поделиться`, `Избранное`, `Скачать`, `Удалить`, `✕`), жидкостная анимация появления/исчезновения в стиле liquid type (SVG metaball goo + перетекание слева направо + упругий settle), odometer-счётчик, скользящий hover-индикатор, пружинный отклик-фокус на ПКМ по выделенной группе, адаптивный компактный режим с 1:1 свайпом вниз для сброса на мобильных (от 1 элемента) и мягкий fade при `prefers-reduced-motion` | в интерфейсе | `src/components/dashboard/FloatingMultiselectBar.vue`, `src/views/DashboardView.vue`, `src/components/photos/DrivePhotos.vue` | `—` |
| Диалоги, контекстные меню и всплывающие панели плавно появляются. У модальных окон подложка проявляется отдельно, содержимое слегка поднимается. Мобильные шторки сохраняют свой жест закрытия. При системном уменьшении движения дополнительные анимации отключены. | включено в dev, по умолчанию выключено | `src/main.ts`, `src/styles/popup-dialogs.css`, `src/styles/popup-menus.css` | `VITE_QSPACE_POPUP_MOTION_ENABLED=1` |
| Изоляция визуальных слоёв `z-layers` и интерактивных эффектов под верхним слоем (`topLayerGuard`): декоративные слои (`[data-winter-snowdrift]`, `[data-winter-frost]`) изолированы в собственном stacking context (`isolation: isolate`), контейнеры карточек, сайдбара и шапок с открытым инлайн-поповером автоматически поднимаются через `:has(...)` над соседними сугробами, ресайзерами, доками и частицами (`.winter-world-canvas`, `.winter-frost-burst` на `--z-ambient-fx`), а когда поверх страницы открыты модальное окно (`UiModal`, просмотрщик), контекстное меню ПКМ (`ExplorerContextMenu`, подменю), выпадающее меню или поповер (`UiMenu`, `AccountMenu`, `ThemeMenu`, поиск `S2`), либо карточка перекрыта закреплённой шапкой/сайдбаром/тостом, сугробы, ёлочные шары вишлиста, гирлянды шапок, стряхивание инея, всплывающие карточки `v-file-info`/`v-hint`, параллакс, ручки таблиц и CSS `:hover` плиток основной страницы не срабатывают на мышь, тогда как интерактивные элементы внутри самого открытого окна продолжают реагировать на курсор | в интерфейсе | `src/styles/z-layers.css`, `src/ui/topLayerGuard.ts`, `src/styles/top-layer-guard.css`, `src/App.vue`, `src/main.ts`, `src/composables/useWinterSnowdrift.ts`, `src/composables/useWishlistFireShader.ts`, `src/components/dashboard/WinterGarland.vue`, `src/composables/useFrostShake.ts`, `src/directives/fileInfo.ts`, `src/directives/hint.ts` | `—` |
| На главной можно листать сообщения команды и открыть подробности. Для обновления без пересборки замените `team-messages.json` в опубликованной статике. Для следующего релиза сохраните изменения в `public/team-messages.json`. Типы сообщений — news, promo, update, message. | включено в dev, по умолчанию выключено | `src/components/dashboard/TeamBanners.vue` | `VITE_QSPACE_TEAM_BANNERS_ENABLED=1` |
| При смене страницы в боковом меню содержимое плавно проявляется с небольшим сдвигом. Шапка и меню неподвижны. Переходы отключены при системном уменьшении движения. Без флага остаётся прежняя анимация папок. | включено в dev, по умолчанию выключено | `src/composables/useDashboardSectionTransition.ts` | `VITE_QSPACE_SECTION_MOTION_ENABLED=1` |
| Боковое меню «Файлы» и «Медиа» открывается со свёрнутыми ветками. Стрелки плавно раскрывают и сворачивают разделы и вложенные папки. При включённом в системе уменьшении движения переходы мгновенные. Без флага сохраняется прежнее поведение. | включено в dev, по умолчанию выключено | `src/components/dashboard/DashboardSidebar.vue`, `src/components/photos/GallerySidebar.vue` | `VITE_QSPACE_SIDEBAR_MOTION_ENABLED=1` |
| После успешного удаления файла, документа или папки карточка или строка сминается с коротким шорохом и летит в корзину. Если карточка не видна, слышен только шорох. При групповом удалении видимые карточки успешно удалённых элементов сначала собираются в стопку. Можно удалить несколько собственных папок QSpace без удаления их содержимого. При уменьшении движения анимация отключена. | включено в dev, по умолчанию выключено | `src/composables/deleteFeedback.ts` | `VITE_QSPACE_DELETE_FEEDBACK_ENABLED=1` |
| Боковая панель Explorer UX v2 (единый сворачиваемый и изменяемый по ширине сайдбар без Activity Bar, плашка `Главная`, дерево `Q Space` / `Clouds` / `Альбомы` с `+` в заголовке / `Корзина`, нижний переключатель `[ Файлы | Медиа ]`, футер `AccountMenu` + `Устройства и синк`, мобильный таббар Android из 3 вкладок `Главная \| Файлы \| Медиа` без кнопки «Меню» — шторка открывается кнопкой в левом верхнем углу `.ws-header`/`.dp-top` и жестом свайпа от левого края `1:1`) | в интерфейсе | `src/components/dashboard/DashboardSidebar.vue`, `src/components/AccountMenu.vue`, `src/components/dashboard/ExplorerMobileTabBar.vue`, `src/components/dashboard/ExplorerHeadroomBar.vue`, `src/components/photos/DrivePhotos.vue`, `src/composables/useDrawerSwipePhysics.ts` | `—` |
| Верхняя панель Headroom 46 px с единым inline-поиском Варианта A (`ExplorerInlineSearch`: без встроенной плашки области и бейджа `Ctrl+K` внутри `.s2-box` — хоткей только в `title` на ПК, контекстные placeholder'ы «Поиск в Q Space…» / «Поиск в «Папке»…» / «Поиск по всему Q Space…», спокойная нейтральная рамка `60-30-10`, полноширинное `16px` раскрытие шапки на `<= 768px` с кнопкой возврата и LIFO `useBackHandler`, телепортируемый фасетный поповер на ПК или Liquid Glass Bottom Sheet на `pointer: coarse`/мобильных), кнопкой раскрытия сайдбара/шторки `◧` (`>= 44×44 px` на мобильных) и плавающей круглой кнопкой `+` (на `Главной` и внутри папок, 6 плиток включая `Альбом`) | в интерфейсе | `src/components/dashboard/ExplorerHeadroomBar.vue`, `src/components/dashboard/ExplorerInlineSearch.vue`, `src/components/dashboard/ActiveFiltersStrip.vue`, `src/components/dashboard/DashboardAddDialog.vue`, `src/views/DashboardView.vue`, `src/styles/19-explorer-redesign.css` | `—` |
| Окно «Добавить» показывает шесть компактных карточек в ряд, а при выборе шаблонов ещё четыре в отдельном ряду. На узких экранах карточки переносятся. Сугроб на круглой кнопке «+» повторяет её верхнюю дугу, счищается движением мыши и постепенно восстанавливается. Чем резче рывок мышью, тем выше и дальше подлетает снег на любом сугробе (медленное движение просто осыпает его вниз). Общий зимний слой (`html[data-winter="on" | "off"]`) работает сквозно во всех вкладках Проводника (`Главная`, `Файлы`, `Папки`, `Облака`, `Альбомы`, `Поделились со мной`, `Мои ссылки`, `Корзина`), в «Медиа» (`DrivePhotos` + `GallerySidebar`) и вокруг открытых модальных окон: объединяет падающий снег `WinterSnowfall` (один `<canvas>` до 30 кадров/с с паузой при скрытой вкладке и статическим кадром при уменьшении движения; кнопка «+» без бесконечной пульсации), иней (`[data-winter-frost]` с `glass-rime.webp`, сохраняется при наведении) и деформируемые 42-узловые сугробы (`[data-winter-snowdrift]`, глобальный контроллер в `App.vue`) на карточках проводника, альбомов и «Моих ссылок», плитке добавления `UiAddTile`, верхней панели `ExplorerHeadroomBar` / шапке «Медиа» и боковом меню `DashboardSidebar` / `GallerySidebar`. При движении мыши или свайпе пальцем на мобильных устройствах (через `pointermove` + пассивный `touchmove`-фоллбек после `pointercancel` с вычитанием скролла контейнера и игнорированием 2-finger pinch) снег сбрасывается с учётом инерции курсора/пальца, медленно восстанавливается после паузы и тает в капли и пар на горячих поверхностях; в списках, таблицах и на превью фото/видео узоров нет. Все всплывающие модальные окна на базе `UiModal` автоматически получают `WinterDialogDecor`, скруглённые углы с обрезкой, мобильный bottom-sheet и изоляцию стилей скроллбара для Chromium 121+. Снежинки в строке «Тема» меню аккаунта и в заголовке вишлиста переключают общую настройку с анимацией ветра/таяния и сохранением в браузере. При включённом уменьшении движения анимация отключается. | в интерфейсе | `src/App.vue`, `src/composables/useWinterTheme.ts`, `src/composables/useWinterSnowdrift.ts`, `src/components/ui/UiModal.vue`, `src/components/ui/UiAddTile.vue`, `src/components/AccountMenu.vue`, `src/components/dashboard/ExplorerHeadroomBar.vue`, `src/components/dashboard/DashboardAddDialog.vue`, `src/components/dashboard/DashboardSidebar.vue`, `src/components/dashboard/DashboardMyLinks.vue`, `src/components/photos/DrivePhotos.vue`, `src/components/photos/GallerySidebar.vue`, `src/components/dashboard/WinterDialogDecor.vue`, `src/components/dashboard/WinterSnowfall.vue`, `src/styles/winter.css`, `src/composables/useFrostShake.ts` | — |
| Масштабирование сетки плиток двумя пальцами (`pinch-to-zoom`) с плавающей пилюлей плотности (`N в ряд`) и хаптикой `qspace:haptic` в режиме плитки «Файлов» (`1..4` колонки на мобильных `<= 768 px`, `2..8` на больших сенсорных экранах, персистентно в `qspace:mobileTileCols` / `qspace:desktopTileCols`, без влияния на таблицу и с подавлением случайного тапа/long-press) | в интерфейсе | `src/composables/usePinchGridZoom.ts`, `src/composables/useExplorerLayoutPrefs.ts`, `src/views/DashboardView.vue` | `—` |
| Импорт файлов `.canvas`, `.json`, `.html`, `.htm` | в интерфейсе | `src/views/DashboardView.vue` | `POST /api/canvas`, `POST /api/html-documents` |
| Загрузка файлов перетаскиванием (Drag & Drop) на Home, в свои папки и пошаренные папки с ролью `edit` | в интерфейсе | `src/views/DashboardView.vue`, `src/composables/useDriveDropzone.ts`, `src/dashboard/folder-paths.ts` | `POST /api/drive/folders/:folderId/files` |
| Плавающий перетаскиваемый журнал фоновых процессов с сохранением позиции (загрузки на Диск и Яндекс Диск, массовое скачивание/перемещение/удаление, синхронизация и обработка превью) с прогрессом, раскрытием и отменой | в интерфейсе | `src/components/ActivityJournal.vue`, `src/composables/useActivityJournal.ts`, `src/composables/useExplorerLayoutPrefs.ts`, `src/App.vue` | `—` |
| Жест Pull-to-refresh с упругим демпфированием и хаптикой `confirm` для обновления «Файлов» и «Медиа» | в интерфейсе | `src/views/DashboardView.vue`, `src/components/photos/DrivePhotos.vue` | `—` |
| Рассмотрение входящих запросов доступа (одобрение / отказ) | в интерфейсе | `src/views/DashboardView.vue` | `GET /api/access-requests/incoming`, `PUT /api/access-requests/:id` |
| Альбомы (ex-Spaces) и облака (`Clouds` → Яндекс Диск / скоро Telegram): единое дерево в сайдбаре, единый слой действий `StorageAdapter`/`explorerActions` (`qspace`, `yandex`, профили `gdrive`/`telegram`/`icloud`), паритет кнопки `+` / `DashboardAddDialog` на Яндекс Диске (папка, `.md`-документ, загрузка активны; Q Space-специфичные плитки показаны с причиной в `:disabled-items`), двойной вид «Лента / Таблица» и единая панель доступа `UnifiedSharePanel` | в интерфейсе | `src/views/DashboardView.vue`, `src/storage/explorerActions.ts`, `src/storage/storageRegistry.ts`, `src/storage/adapters/yandexStorageAdapter.ts`, `src/components/dashboard/DashboardAddDialog.vue`, `src/components/dashboard/DashboardSidebar.vue`, `src/components/dashboard/DashboardSpace.vue`, `src/components/UnifiedSharePanel.vue`, `src/components/dashboard/DashboardYandexDisk.vue` | `GET /api/integrations/yandex`, `GET /api/yandex-disk/items`, `POST /api/yandex-disk/folders`, `PUT /api/yandex-disk/files`, `GET /api/spaces`, `POST /api/spaces`, `PATCH /api/spaces/:id`, `GET /api/shares/state` |
| Иерархические человекочитаемые URL Проводника (`/home`, `/files/...`, `/files/.../file.md`, `/clouds/:provider/...`, `/albums/...`, `/shared/...`, `/my-links`, `/media`, `/trash`) с редиректом legacy `/dashboard?...`, восстановлением вложенного состояния при `F5` (включая `GET /api/drive/resolve-path`) и навигацией `Back`/`Forward` | в интерфейсе | `src/navigation/resourceUrls.ts`, `src/router/index.ts`, `src/views/DashboardView.vue`, `src/views/TextDocumentView.vue`, `src/api/client.ts` | `GET /api/drive/resolve-path` |
| Фильтрация ленты альбома по папкам из дерева, типам файлов (включая категорию «Книги» с `.pdf`), расширениям, владельцам и участникам | в интерфейсе | `src/components/dashboard/DashboardSpace.vue`, `src/components/dashboard/SpaceFilterDialog.vue`, `src/dashboard/space-feed-types.ts` | `GET /api/spaces/:id/feed`, `GET /api/spaces/feed-types` |

---

## 3. Диск «Файлы»

| Функция | Статус | Где в коде | Эндпоинт хаба |
|---|---|---|---|
| Просмотр папки диска и навигация по хлебным крошкам | в интерфейсе | `src/views/DriveView.vue` | `GET /api/drive/folders/:id` |
| Список файлов и папок с курсорной пагинацией и пакетной подгрузкой миниатюр карточек в сетке | в интерфейсе | `src/views/DriveView.vue`, `src/components/DriveItemsView.vue`, `src/components/DriveItemCard.vue` | `GET /api/drive/folders/:id/items`, `POST /api/drive/thumbs/links` |
| Фильтрация элементов по срезам (Все, Медиа, Файлы, Документы) | в интерфейсе | `src/views/DriveView.vue` | `GET /api/drive/folders/:id/items` |
| Сортировка элементов по имени, дате и размеру | в интерфейсе | `src/views/DriveView.vue` | `GET /api/drive/folders/:id/items` |
| Поиск по текущей папке или по всему диску | в интерфейсе | `src/views/DriveView.vue` | `GET /api/drive/search` |
| Загрузка файлов через системный диалог выбора | в интерфейсе | `src/views/DriveView.vue`, `src/views/DashboardView.vue` | `POST /api/drive/folders/:folderId/files` |
| Загрузка файлов перетаскиванием (Drag & Drop) на окно | в интерфейсе | `src/views/DriveView.vue`, `src/views/DashboardView.vue` | `POST /api/drive/folders/:folderId/files` |
| Предпроверка совпадений имён при загрузке и диалог «Заменить или оставить оба?» (с пометкой про Историю для документов Q Space и защитой read-only документов) | в интерфейсе | `src/composables/uploadConflictDialog.ts`, `src/components/UploadConflictDialogHost.vue`, `src/composables/useDriveUpload.ts`, `src/views/DashboardView.vue` | `POST /api/drive/folders/:id/files/check-conflicts`, `POST /api/drive/folders/:id/files?onConflict=keep-both\|replace` |
| Плавающая панель прогресса загрузок с возможностью отмены (через глобальный `ActivityJournal`, либо `DriveUploadPanel` в изоляции) | в интерфейсе | `src/components/ActivityJournal.vue`, `src/views/DriveView.vue` | `—` |
| Создание новой папки диска | в интерфейсе | `src/views/DriveView.vue` | `POST /api/resource-folders` |
| Переименование файла на диске | в интерфейсе | `src/views/DriveView.vue` | `PATCH /api/drive/files/:id` |
| Скачивание файла по временной подписанной ссылке | в интерфейсе | `src/views/DriveView.vue` | `POST /api/drive/files/:id/download-link` |
| По умолчанию используется импорт через HTML. При сборке с `VITE_QSPACE_MARKDOWN_META_ENABLED=1` доступен расширенный импорт Markdown в новый документ, включая импорт копией с Диска. Если файл заканчивается отдельным комментарием `QSPACE-META`, клиент передаёт исходный Markdown целиком для проверки и восстановления блоков на сервере. Предпросмотр скрывает подвал и сохраняет примеры внутри блоков кода. Обычные файлы импортируются через HTML. | в интерфейсе | `src/documents/import-markdown.ts`, `src/documents/markdown-viewer.ts` | `POST /api/text-documents`, `PUT /api/text-documents/:id/markdown`, `PUT /api/text-documents/:id/content` |
| Открытие и редактирование `.md`-файлов: редактируемые `.md` на Q Disk (в папках, на Диске и собственные файлы в Spaces) при клике сразу привязываются in-place к совместному текстовому документу и открываются в редакторе `/docs/:id` (при ошибке привязки или `409 file_bytes_unavailable` — read-only предпросмотр с уведомлением); `.md` на своём Яндекс Диске при клике привязывается к текстовому документу и открывается в том же редакторе, правки пишет обратно в файл хаб (если привязать нельзя — просмотр с уведомлением: файл больше 2 МБ, доступ к Диску отозван, прочие ошибки; из нескольких быстрых кликов открывается последний файл, после ухода с дашборда — никакой); такой документ есть в недавних и поиске, но не в корне Q Диска (`externalSource` в списке документов); если файл пропал, Диск отключён или запись не удалась, владелец видит плашку над текстом (через 8 с статус перепроверяется один раз); read-only Q Disk `.md` и чужие файлы в Spaces открываются в единой странице документа `TextDocumentView.vue` по маршруту `/docs/file/:key` (через `useMarkdownFileSource.ts`: read-only просмотр с оглавлением и полноэкранным режимом без подключения Yjs/WebSocket, скачивание и импорт копией в Q Space); единый пункт создания «Документ» / «Document» в контекстном меню «Создать >» (в Q Space создаёт `text_document`, на Яндекс Диске — `.md`-файл); несвязанные `.md` и `text_document` отображают единый тип «Документ» / «Document» и бейдж `MD`; расширение `.md`/`.markdown` скрывается везде (заголовки карточек и строк, таблица Проводника, боковое дерево, inline-поиск, недавние, избранное с иконкой документа и подписью «Документ» / «Document»), расширение остальных файлов — только в сетке карточек (`DashboardFolderFiles`, `DashboardYandexDisk`, `DashboardSpace`), где всегда виден бейдж; в `DriveItemRow`, `DriveItemCard` и таблице Проводника у не-Markdown файлов полное имя, а колонка типа таблицы показывает расширение (`PDF`, `PNG`), а не MIME; при переименовании расширение подставляется автоматически: набранный суффикс считается новым расширением только если он из списка известных (`md`, `pdf`, `png`, `zip`, `7z` и т. п.) или совпадает с исходным, иначе исходное расширение дописывается (`John.Smith` → `John.Smith.pdf`), `.tar.gz`/`.tar.bz2`/`.tar.xz` считаются одним расширением, ввод `.`/`..` оставляет прежнее имя; Markdown переводится в HTML редактора через `renderMarkdownForEditor` (DOMPurify, безопасные ссылки и картинки, чек-листы GFM в `taskList`, `> [!NOTE]` в callout; внешние картинки с `referrerpolicy=no-referrer`); маршрут `/docs/file/:key` несёт ключ источника в URL-безопасном base64 (`encodeFileSourceKey`/`decodeFileSourceKey`), после перезагрузки восстанавливаются ключи `drive-file:`, `q:file:` (файл Q Space в Space) и `yandex:`; реестр источников очищается при выходе и хранит не более 50 записей; «Назад» из документа, открытого со страницы `/drive`, возвращает на неё (query `from`, принимаются только пути `/drive…`); при отказе привязки (`403`) read-only просмотр сохраняет «Импорт в Q Space» | в интерфейсе | `src/views/TextDocumentView.vue`, `src/composables/useMarkdownFileSource.ts`, `src/documents/markdown-viewer.ts`, `src/dashboard/thumb-kinds.ts`, `src/components/dashboard/DashboardFolderFiles.vue`, `src/components/dashboard/DashboardResourceCard.vue`, `src/components/dashboard/DashboardSpace.vue`, `src/components/dashboard/DashboardYandexDisk.vue`, `src/components/dashboard/ExplorerTableView.vue`, `src/components/DriveItemCard.vue`, `src/components/DriveItemRow.vue`, `src/views/DashboardView.vue`, `src/views/DriveView.vue` | `POST /api/drive/files/:id/bind-text-document`, `POST /api/yandex-disk-markdown/bind`, `GET /api/text-documents`, `GET /api/text-documents/:id`, `POST /api/drive/files/:id/download-link`, `GET /api/drive/files/:id/meta`, `GET /api/yandex-disk/content`, `GET /api/yandex-disk/download`, `PUT /api/yandex-disk/files`, `POST /api/text-documents`, `PUT /api/text-documents/:id/content` |
| Просмотр свойств файла (хеш SHA-256, тип, реплики хранения) | в интерфейсе | `src/components/DriveFileProperties.vue` | `GET /api/drive/files/:id/meta`, `GET /api/drive/devices` |
| Перемещение файла в корзину | в интерфейсе | `src/views/DriveView.vue` | `DELETE /api/drive/files/:id` |
| Просмотр удалённых файлов в корзине | в интерфейсе | `src/components/dashboard/DashboardTrash.vue` | `GET /api/drive/trash` |
| Восстановление файла из корзины в исходную папку | в интерфейсе | `src/components/dashboard/DashboardTrash.vue` | `POST /api/drive/files/:id/restore` |
| Окончательное безвозвратное удаление файла | в интерфейсе | `src/components/dashboard/DashboardTrash.vue` | `DELETE /api/drive/files/:id?permanent=true` |

---

## 4. Фото

| Функция | Статус | Где в коде | Эндпоинт хаба |
|---|---|---|---|
| Переключатель режимов «Файлы» / «Фото» в боковом меню | за флагом `VITE_PHOTOS_ENABLED` | `src/views/DriveView.vue` | `—` |
| Панель macOS Photos: кнопка шторки в левом верхнем углу (`>= 44×44 px` на мобильных), переключатель «Квадраты / Пропорции», слайдер масштаба `56..300 px` (и `Ctrl+wheel` / двухпальцевый `pinch-to-zoom` в ленте и результатах поиска), сегменты `Годы \| Месяцы \| Дни`, бейдж группового выделения `(N ✕)`, `ⓘ`, `↑ Поделиться`, `♡ Избранное` и поиск | за флагом `VITE_PHOTOS_ENABLED` | `src/components/photos/DrivePhotos.vue`, `src/components/photos/PhotosFeed.vue`, `src/components/photos/PhotosSearchGrid.vue`, `src/composables/usePinchGridZoom.ts`, `src/composables/useExplorerLayoutPrefs.ts` | `—` |
| Боковая панель Галереи (`Фото`: Медиатека, Люди, Избранное, Недавние, Видео, Корзина; `Альбомы` с обложками и шарингом; дерево `Папки хранилища` с авто-подсветкой выбранного фото) и сетка портретов людей | за флагом `VITE_PHOTOS_ENABLED` | `src/components/photos/GallerySidebar.vue`, `src/components/photos/GalleryPeopleGrid.vue` | `GET /api/photos/albums`, `GET /api/spaces` |
| Единая лента фото (свои + Яндекс Диск через хаб по явному `sources=qspace,yandex`, без Яндекса — `sources=qspace`) с плавающей кнопкой сортировки по приоритетам (`Сортировка: по дате ▾`), подписями на плитках (`папка`, `альбомы`, `размер`, `доступ`), группировкой по дню/месяцу/году, сегментами расшаренных папок из сводки (`segments` раскладываются сразу до загрузки кусков), подгрузкой групп кусками по 200 элементов с точным резервом высоты плейсхолдеров в режиме `square` (прыжок по скрабберу грузит нужный кусок по смещению; после удалений куски дозаполняются через границы), прямыми ссылками миниатюр (`thumbUrl` / `previewSrc` с фоллбэком на `renditionUrl`), планировщиком превью с приоритетом видимых плиток и запаса по направлению прокрутки (до 6 одновременно, пауза при быстром броске, отмена ушедших за экран, один повтор при ошибке), мгновенными размытыми заглушками из `thumbhash` с плавным появлением (`<= 150 мс`), а без `thumbhash` (у Яндекса его нет) — ровной серой заглушкой, заметной и в светлой теме и Group DnD | за флагом `VITE_PHOTOS_ENABLED` | `src/components/photos/PhotosFeed.vue`, `src/components/photos/PhotosViewBar.vue`, `src/components/photos/photoGridLayout.ts`, `src/components/photos/thumbScheduler.ts`, `src/components/photos/thumbhashPlaceholder.ts`, `src/api/photos.ts` | `GET /api/photos/feed/summary`, `GET /api/photos/feed/items`, `GET /api/yandex-disk/thumb` |
| Индексация Яндекс Диска в единой ленте: компактная однострочная стеклянная плашка статуса/ошибки («Облако подключается: найдено N» / «Ошибка индексации облака») с кнопками «Повторить» (`retryYandex=1`, `>= 44×44 px` зона касания) и «×» скрытия с сохранением в `localStorage` до восстановления/повтора, позиционированная выше `.dashboard-fab` и `.explorer-mobile-tabbar` (скрывается в мультивыборе), а также нижний плавающий чип «Найдено ещё N — обновить» при росте числа элементов (обновление по нажатию с сохранением позиции прокрутки и отступом от оверлейного скраббера) | за флагом `VITE_PHOTOS_ENABLED` | `src/components/photos/PhotosFeed.vue`, `src/api/photos.ts` | `GET /api/photos/feed/summary` |
| Порядок стартовых запросов галереи: сначала сводка и первый экран ленты (`first-screen-ready`), счётчики боковой панели, корзина и список альбомов запускаются после загрузки видимых превью первого экрана или через 1500 мс (что раньше) | за флагом `VITE_PHOTOS_ENABLED` | `src/components/photos/DrivePhotos.vue`, `src/components/photos/PhotosFeed.vue` | `GET /api/photos/feed/summary`, `GET /api/drive/trash`, `GET /api/spaces` |
| Сохранение вида ленты (сортировка, группы, фильтр, подписи, общие, размер и режим пропорций) в `localStorage` и в предпочтениях пользователя | за флагом `VITE_PHOTOS_ENABLED` | `src/components/photos/usePhotosView.ts`, `src/composables/useExplorerLayoutPrefs.ts` | `GET/PUT /api/me/preferences/photos.view` |
| Слайдер по датам или по группам: на десктопе — колонка рядом с лентой; на телефоне и планшете (`max-width: 768px` или `pointer: coarse`) — поверх правого края ленты, как в Google Фото: в покое скрыт, при прокрутке появляется стеклянный язычок и гаснет через 1,6 с, при перетаскивании язычка — подложка с годами, рисками и плашкой даты; на короткой ленте (до 2,5 экранов) не показывается | за флагом `VITE_PHOTOS_ENABLED` | `src/components/photos/PhotosScrubber.vue` | `—` |
| Выделение фото (чекбокс при 2+ выделенных, `Ctrl`/`Shift`, рамка marquee), групповые действия через ПКМ и верхнюю панель («В альбом» с боковым hover-подменю, «Переместить», «Избранное», «Поделиться», «Скачать», «Удалить») | за флагом `VITE_PHOTOS_ENABLED` | `src/components/photos/DrivePhotos.vue`, `src/components/photos/PhotosFeed.vue`, `src/components/photos/usePhotoSelectionActions.ts` | `PUT/DELETE /api/photos/albums/:id/items`, `PATCH /api/drive/files/:id` |
| Перенос выделенных фото в папку диска (частичный сбой не теряет выделение неудавшихся) | за флагом `VITE_PHOTOS_ENABLED` | `src/components/photos/usePhotoSelectionActions.ts`, `src/components/FolderPickerDialog.vue` | `PATCH /api/drive/files/:id` |
| Выбор папки назначения при загрузке фото в Галерею на базе `UiModal` (`WinterDialogDecor`, мобильный bottom-sheet и защита длинных вложенных деревьев от горизонтального переполнения) | за флагом `VITE_PHOTOS_ENABLED` | `src/components/photos/GalleryUploadFolderPicker.vue`, `src/components/ui/UiModal.vue` | `POST /api/drive/folders/:folderId/files` |
| Изменяемая по ширине панель фото справа (`240..480 px`, закрытие перетаскиванием/кнопкой): избранное, открыть, скачать оригинал, сведения, путь, альбомы, где хранится, описание | за флагом `VITE_PHOTOS_ENABLED` | `src/components/photos/PhotoPanel.vue`, `src/components/photos/DrivePhotos.vue` | `GET/PATCH /api/photos/files/:id`, `PUT /api/photos/albums/:id/items` |
| Переход к папке фото на вкладке «Файлы» и синхронизация фокуса в дереве Галереи | за флагом `VITE_PHOTOS_ENABLED` | `src/components/photos/DrivePhotos.vue`, `src/components/photos/GallerySidebar.vue`, `src/views/DriveView.vue` | `—` |
| Полупрозрачный просмотр фото и видео (клик по фону закрывает, `ⓘ` открывает боковую панель без закрытия, нижняя лента миниатюр Filmstrip; умный выбор `videoRendition` / `inline=1` без лишних 404, прямой стриминг с Яндекс Диска через `referrer: same-origin` с Range-фоллбэком и UX неподдерживаемого кодека с переносом в Q Space; в заголовке разрешение и размер файла, разрешение — из данных хаба, а без них только по загруженному оригиналу, не по превью) | в интерфейсе | `src/components/photos/PhotoViewer.vue`, `src/api/yandexDisk.ts`, `src/api/spaces.ts`, `src/api/drive.ts`, `index.html` | `POST /api/media/tokens`, `GET /api/drive/files/:id?inline=1`, `POST /api/yandex-disk/stream-link`, `GET /api/spaces/:id/yandex-stream-link`, `GET /api/yandex-disk/stream` |
| Альбомы: список с обложками и числом фото в боковой панели, создание и добавление из ленты и панели фото | за флагом `VITE_PHOTOS_ENABLED` | `src/components/photos/GallerySidebar.vue`, `src/components/photos/PhotoPanel.vue`, `src/components/photos/usePhotoSelectionActions.ts` | `GET/POST /api/photos/albums` |
| Просмотр одного альбома лентой с возвратом к списку или переходом через сайдбар | за флагом `VITE_PHOTOS_ENABLED` | `src/components/photos/DrivePhotos.vue`, `src/components/photos/GallerySidebar.vue` | `GET /api/photos/feed/summary`, `GET /api/photos/feed/items` |
| Избранное Яндекс Диска через индекс хаба: локально сохранённые пути `yandex:<path>` догружают метаданные батчами без обхода облака при открытии галереи | за флагом `VITE_PHOTOS_ENABLED` | `src/components/photos/DrivePhotos.vue`, `src/api/yandexDisk.ts` | `POST /api/yandex-disk/media/lookup` |
| Поиск по фото и видео (Вариант A): плоская сетка результатов без групп и слайдера, объединяющая смысловой/текстовый поиск Q Space и поиск по имени/пути в индексе Яндекс Диска на хабе; в шапке используется `ExplorerInlineSearch` (контекстный placeholder `Поиск по фото, тексту и смыслу…` в `Медиатеке` или область альбома/папки/Яндекса, полноширинное мобильное раскрытие `.dp-top.is-mobile-search-expanded`), фасетные счётчики типов (`photo`, `video`) и строго реальные теги кандидатов (без фейковых подсказок, `0` тегов скрывает секцию «Теги»), контекстный переключатель области `[ В «…» \| Медиатека ]` в `ActiveFiltersStrip`; при недоступности поиска на хабе — «Поиск сейчас недоступен» | за флагом `VITE_PHOTOS_ENABLED` | `src/components/photos/DrivePhotos.vue`, `src/components/photos/PhotosSearchGrid.vue`, `src/components/dashboard/ExplorerInlineSearch.vue`, `src/components/dashboard/ActiveFiltersStrip.vue`, `src/api/yandexDisk.ts` | `POST /api/photos/search`, `GET /api/yandex-disk/media/search` |
| Использование локальных сгенерированных демо-данных вместо хаба | за флагом `VITE_PHOTOS_MOCK` | `src/api/photos.mock.ts` | `—` |
| Клиентская генерация миниатюры (~250 px WebP/JPEG) и извлечение базовых EXIF/размеров/длительности видео при загрузке (best-effort для мгновенного отображения в «Фото» без ожидания воркера) | в интерфейсе (фон) | `src/utils/clientMediaPreview.ts`, `src/api/clientMediaUpload.ts`, `src/composables/useDriveUpload.ts`, `src/views/DashboardView.vue` | `PUT /api/media/:hash/rendition?size=thumbnail`, `PUT /api/media/:hash/meta` |

---

## 5. Текстовые документы

| Функция | Статус | Где в коде | Эндпоинт хаба |
|---|---|---|---|
| Загрузка содержимого и прав доступа документа | в интерфейсе | `src/views/TextDocumentView.vue` | `GET /api/text-documents/:id` |
| Совместное редактирование реального времени (TipTap + Yjs CRDT) | в интерфейсе | `src/views/TextDocumentView.vue` | `WebSocket /text-docs-ws` |
| Отображение удалённых курсоров и выделений соавторов | в интерфейсе | `src/views/TextDocumentView.vue` | `WebSocket /text-docs-ws` |
| Восстановление сессии и подгрузка снепшота при разрыве связи | в интерфейсе | `src/views/TextDocumentView.vue` | `GET /api/text-documents/:id/snapshot`, `POST /api/text-documents/:id/updates` |
| Инлайн-редактирование заголовка страницы Notion-стиля | в интерфейсе | `src/views/TextDocumentView.vue` | `PUT /api/text-documents/:id` |
| Всплывающее меню команд Slash (`/`) | в интерфейсе | `src/views/TextDocumentView.vue` | `—` |
| Всплывающее меню упоминаний документов, несвязанных `.md`-файлов диска (с ленивой привязкой in-place при выборе: меню закрывается сразу, повторный выбор игнорируется, при уходе со страницы или потере прав упоминание не вставляется; уведомление при отсутствии прав на запись) и заголовков (`@`) | в интерфейсе | `src/text-documents/mention-menu.ts`, `src/views/TextDocumentView.vue` | `GET /api/text-documents/search`, `GET /api/drive/search`, `POST /api/drive/files/:id/bind-text-document` |
| Разрешение заголовков упоминаний без раскрытия тела документов | в интерфейсе | `src/views/TextDocumentView.vue` | `GET /api/text-documents/:id/mentions` |
| Панель обратных ссылок (Backlinks) на текущий документ | в интерфейсе | `src/views/TextDocumentView.vue` | `GET /api/text-documents/:id/backlinks` |
| Плавающее контекстное меню форматирования выделенного текста | в интерфейсе | `src/views/TextDocumentView.vue` | `—` |
| Работа с таблицами (добавление строк/колонок, ручки перемещения) | в интерфейсе | `src/views/TextDocumentView.vue` | `—` |
| Блоки с подсветкой синтаксиса кода (lowlight / highlight.js) | в интерфейсе | `src/views/TextDocumentView.vue` | `—` |
| Сворачиваемые заголовки (Collapsible headings) | в интерфейсе | `src/views/TextDocumentView.vue` | `—` |
| Боковая панель оглавления (Outline) с переходом к секциям | в интерфейсе | `src/views/TextDocumentView.vue` | `—` |
| Контроль лимита блоков и автоматическое разбиение на страницы | в интерфейсе | `src/views/TextDocumentView.vue` | `POST /api/text-documents` |
| Загрузка и вставка изображений в текст документа | в интерфейсе | `src/views/TextDocumentView.vue` | `POST /api/canvas/files` |
| Просмотр истории изменений документа и восстановление ревизий | в интерфейсе | `src/views/TextDocumentView.vue` | `GET /api/text-documents/:id/history`, `GET /api/text-documents/:id/history/:revision`, `POST /api/text-documents/:id/history/:revision/restore` |
| Скачивание текстового документа как `<title>.md` с YAML frontmatter (`.md` в названии не удваивается в ZIP) из верхней панели, мобильного меню, `/drive` и при одиночном/массовом скачивании в Проводнике (без HTML-обёртки) | в интерфейсе | `src/views/TextDocumentView.vue`, `src/components/TextDocumentMobileMenu.vue`, `src/components/DriveItemActionsMenu.vue`, `src/composables/useDriveFileActions.ts`, `src/views/DashboardView.vue` | `GET /api/text-documents/:id/markdown` |
| Экспорт текстового документа в PDF или HTML из меню скачивания на компьютере и меню действий на телефоне. Для выгрузки сохраните правки и дождитесь синхронизации. В режиме внешнего Markdown-файла остаётся скачивание оригинала. | Флаг клиента `VITE_QSPACE_DOCUMENT_EXPORT_ENABLED=1`, требуется поддержка экспорта на сервере | `src/views/TextDocumentView.vue`, `src/components/TextDocumentExportMenu.vue`, `src/components/TextDocumentMobileMenu.vue` | `GET /api/text-documents/:id/export/pdf`, `GET /api/text-documents/:id/export/html` |
| По умолчанию кнопка «Скачать». При сборке с `VITE_QSPACE_MARKDOWN_META_ENABLED=1` доступен экспорт текстового документа кнопкой `.md` в шапке или пунктом «Экспорт в Markdown (.md)» на телефоне. При несохранённых правках редактор предлагает повторить экспорт после синхронизации. Скачивание `<title>.md` с YAML frontmatter и подвалом `QSPACE-META` при его наличии (`.md` в названии не удваивается в ZIP) из верхней панели, мобильного меню, `/drive` и при одиночном/массовом скачивании в Проводнике (без HTML-обёртки) | в интерфейсе | `src/views/TextDocumentView.vue`, `src/components/TextDocumentMobileMenu.vue`, `src/components/DriveItemActionsMenu.vue`, `src/composables/useDriveFileActions.ts`, `src/views/DashboardView.vue` | `GET /api/text-documents/:id/markdown` |
| Переключение полноэкранного режима редактирования | в интерфейсе | `src/views/TextDocumentView.vue` | `—` |

---

## 6. HTML-документы

| Функция | Статус | Где в коде | Эндпоинт хаба |
|---|---|---|---|
| Загрузка метаданных и HTML-кода документа | в интерфейсе | `src/views/HtmlDocumentView.vue` | `GET /api/html-documents/:id` |
| Интерактивный предпросмотр документа в песочнице `iframe` | в интерфейсе | `src/views/HtmlDocumentView.vue` | `—` |
| Редактор исходного кода страницы | в интерфейсе | `src/views/HtmlDocumentView.vue` | `PUT /api/html-documents/:id` |
| Раздельный режим отображения (Split View) | в интерфейсе | `src/views/HtmlDocumentView.vue` | `—` |
| Сохранение интерактивного состояния чекбоксов внутри iframe | в интерфейсе | `src/views/HtmlDocumentView.vue` | `PUT /api/html-documents/:id/checklist` |
| Экспорт HTML-документа в PDF | в интерфейсе | `src/views/HtmlDocumentView.vue` | `GET /api/html-documents/:id/export/pdf` |
| Локальное скачивание файла `.html` | в интерфейсе | `src/views/HtmlDocumentView.vue` | `—` |
| Просмотр истории версий HTML с превью и откат ревизии | в интерфейсе | `src/views/HtmlDocumentView.vue` | `GET /api/html-documents/:id/history`, `GET /api/html-documents/:id/history/:entryId`, `POST /api/html-documents/:id/history/:entryId/restore` |
| Совместная синхронизация изменений по протоколу WebSocket | в интерфейсе | `src/composables/useHtmlSocket.ts` | `WebSocket /html-ws` |

---

## 7. Канвасы и рисование

| Функция | Статус | Где в коде | Эндпоинт хаба |
|---|---|---|---|
| Загрузка графа узлов, связей и состояния канваса | в интерфейсе | `src/views/CanvasView.vue` | `GET /api/canvas/:id` |
| Совместное редактирование канваса по протоколу OT (`canvas-op`) | в интерфейсе | `src/views/CanvasView.vue` | `WebSocket /canvas-ws` |
| Трансляция курсоров и присутствия соавторов в комнате | в интерфейсе | `src/views/CanvasView.vue` | `WebSocket /canvas-ws` |
| Аварийная синхронизация полного снепшота (circuit breaker) | в интерфейсе | `src/views/CanvasView.vue` | `POST /api/canvas/:id/resync`, `PUT /api/canvas/:id` |
| Выделение и перетаскивание группы за рамку мышью или касанием. Внутри рамки доступны объекты и свободная область канваса | в интерфейсе | `src/components/canvas/CanvasNodeGroup.vue` | — |
| Добавление и форматирование текстовых карточек и заметок | в интерфейсе | `src/components/CanvasLoader.vue` | `WebSocket /canvas-ws` |
| Загрузка и размещение картинок на канвасе | в интерфейсе | `src/components/CanvasLoader.vue` | `POST /api/canvas/files` |
| Встраивание интерактивных текстовых и HTML-документов | в интерфейсе | `src/components/CanvasLoader.vue` | `GET /api/text-documents`, `GET /api/html-documents` |
| Встраивание интерактивных шаблонов (досок, персонажей) | в интерфейсе | `src/components/CanvasLoader.vue` | `GET /api/interactive-templates` |
| Свободное рисование (ручка, маркер, геометрические фигуры, ластик) | в интерфейсе | `src/canvas/CanvasDrawingPanel.vue` | `WebSocket /canvas-ws` |
| Настройка заливки, границ и цветов узлов канваса | в интерфейсе | `src/canvas/CanvasColorMenu.vue` | `—` |
| Совместная линейка измерений расстояний (Ruler tool) | в интерфейсе | `src/composables/useCanvasRuler.ts` | `WebSocket /canvas-ws` |
| Настройка единиц измерения линейки (метры, футы, масштаб) | в интерфейсе | `src/components/CanvasRulerSettings.vue` | `PUT /api/canvas/:id/ruler-settings` |
| Встроенный групповой чат канваса с цитированием узлов | в интерфейсе | `src/components/ChatPanel.vue` | `GET /api/canvas/:id/messages`, `WebSocket /canvas-ws` |
| Бросок игральных костей (Dice roller) с отправкой в чат | в интерфейсе | `src/views/CanvasView.vue` | `WebSocket /canvas-ws` |
| Просмотр истории канваса и откат к ревизии | в интерфейсе | `src/views/CanvasView.vue` | `GET /api/canvas/:id/history`, `GET /api/canvas/:id/history/:revision/snapshot`, `POST /api/canvas/:id/history/:revision/restore` |
| Настройка политики доступа к истории (владелец / редакторы / все) | в интерфейсе | `src/views/CanvasView.vue` | `PUT /api/canvas/:id/history-access` |

---

## 8. Доски (Kanban)

| Функция | Статус | Где в коде | Эндпоинт хаба |
|---|---|---|---|
| Загрузка канбан-доски и списков колонок | в интерфейсе | `src/views/BoardTemplateView.vue` | `GET /api/interactive-templates/:id` |
| Совместная синхронизация операций доски через WebSocket | в интерфейсе | `src/composables/useBoardSocket.ts` | `WebSocket /boards-ws` |
| Получение начального снепшота комнаты доски | в интерфейсе | `src/composables/useBoardSocket.ts` | `GET /api/interactive-templates/:id/snapshot` |
| Добавление, переименование, удаление и перемещение колонок | в интерфейсе | `src/components/board/BoardEditor.vue` | `WebSocket /boards-ws` |
| Создание, редактирование и перетаскивание карточек | в интерфейсе | `src/components/board/BoardEditor.vue` | `WebSocket /boards-ws` |
| Привязка текстовых документов к карточкам канбана | в интерфейсе | `src/components/board/BoardEditor.vue` | `GET /api/text-documents/:id` |
| Приглашение соавторов к доске и настройка доступа по ссылке | в интерфейсе | `src/views/BoardTemplateView.vue`, `src/components/UnifiedSharePanel.vue` | `GET /api/shares/state`, `PUT /api/shares/link`, `POST/PATCH/DELETE /api/shares/grants` |

---

## 9. Листы персонажа (D&D 5e)

| Функция | Статус | Где в коде | Эндпоинт хаба |
|---|---|---|---|
| Переключение режимов: Setup (настройка параметров) / Play (игра) | в интерфейсе | `src/views/InteractiveTemplateView.vue` | `—` |
| Совместная синхронизация листа (строгий replay операций) | в интерфейсе | `src/composables/useCharacterSheetSocket.ts` | `WebSocket /character-sheets-ws` |
| Локальный Undo / Redo в режиме Setup | в интерфейсе | `src/views/InteractiveTemplateView.vue` | `—` |
| Быстрый дайсроллер с произвольными формулами костей | в интерфейсе | `src/components/DndQuickRoll.vue` | `WebSocket /character-sheets-ws` |
| Привязка листа к канвасу (трансляция бросков костей в чат) | в интерфейсе | `src/components/DndCanvasLink.vue` | `WebSocket /character-sheets-ws` |
| Просмотр истории правок листа персонажа | в интерфейсе | `src/components/DndSheetHistory.vue` | `GET /api/interactive-templates/:id/history` |
| Откат состояния листа к исторической записи настройки | в интерфейсе | `src/components/DndSheetHistory.vue` | `POST /api/interactive-templates/:id/history/restore` |
| Загрузка аватара/портрета персонажа | в интерфейсе | `src/views/InteractiveTemplateView.vue` | `POST /api/canvas/files` |
| Импорт персонажа из формата LongStoryShort JSON | в интерфейсе | `src/components/dashboard/InteractiveTemplatePicker.vue` | `POST /api/interactive-templates` |

---

## 9a. Вишлист

Тип шаблона `wishlist`. Экраны делят одну доску `WishlistBoard`; все вызовы хаба идут через `wishlists.*` в `src/api/client.ts`. Стили — `src/styles/21-wishlist-board.css` (доска), `src/styles/20-wishlist.css` (модалки) и `src/styles/winter.css` (единый зимний слой).

| Функция | Статус | Где в коде | Эндпоинт хаба |
|---|---|---|---|
| Новогоднее оформление и WebGL-шейдер огня для владельца и гостей: снежинка в шапке переключает общую тему (`html[data-winter]`); матовая верхняя панель при прокрутке вниз уезжает вверх, оставляя гирлянду `WinterGarland` у верхнего края; карточки несут `data-winter-frost` и `data-winter-snowdrift`. При включении приоритета «🔥 Оч хочу» единый общий WebGL-контекст запускает волну розжига по краям карточки, которая сходится справа налево к левому верхнему углу и перетекает внутрь стеклянного ёлочного шара на золотой нитке (незажжённые шары висят пустым прозрачным стеклом без внутреннего огонька, чтобы момент розжига читался однозначно); приближение курсора или касание пальцем в радиусе 148 px раздувает огонь и раскачивает шар; выключение даёт 440 мс вспышку-хлопок частиц и восстановление сугроба/инея (`--frost-factor`). Эффекты учитывают уменьшение движения. | в интерфейсе | `src/components/wishlist/WishlistBoard.vue`, `src/components/wishlist/WishlistCard.vue`, `src/composables/useWishlistFireShader.ts`, `src/composables/useWinterSnowdrift.ts`, `src/styles/winter.css` | — |
| Создание вишлиста: плитка «Вишлист» в диалоге «Добавить» и в выборе шаблона | в интерфейсе | `src/components/dashboard/DashboardAddDialog.vue`, `src/components/dashboard/InteractiveTemplatePicker.vue` | `POST /api/interactive-templates` |
| Экран владельца и редактора `/templates/:id`: матовая полупрозрачная шапка-герой (название, дата, обратный отсчёт, заметка), плотная раскладка Masonry слева направо (`ResizeObserver`, 1 колонка при ширине `<= 640 px`), фильтры «Все» / «🔥 Оч хочу», кнопка «+ Добавить желание» в панели фильтров, компактная «+» в верхней шапке и последняя плитка добавления `UiAddTile` в сетке (при активном фильтре «🔥 Оч хочу» новое желание сразу получает высокий приоритет). Длинные описания плавно раскрываются по кнопке «Показать полностью» / «Свернуть» без скачка высоты при наведении. Владелец видит желания «вслепую»: кто и что забронировал, хаб не отдаёт | в интерфейсе | `src/views/WishlistTemplateView.vue`, `src/components/wishlist/WishlistBoard.vue`, `src/components/wishlist/WishlistCard.vue`, `src/components/ui/UiAddTile.vue` | `GET /api/interactive-templates/:id/wishlist` |
| Шапка: правка названия, даты события и длинной заметки; заметка выше 152 px (108 px на телефоне) сворачивается под «Развернуть заметку и размеры» | в интерфейсе | `src/components/wishlist/WishlistHero.vue`, `src/components/wishlist/WishlistHeaderModal.vue` | `PATCH /api/interactive-templates/:id/wishlist/settings` |
| Желание: добавление и правка через `UiModal` (двойной клик или `Enter` на карточке на десктопе, одиночное нажатие на `pointer: coarse`; поля: название, ссылка, фото — загрузка, перетаскивание или Ctrl+V, комментарий, «Сколько?»), «Сохранить и добавить ещё» (при ошибке введённое остаётся), удаление из компактного футера карточки с подтверждением | в интерфейсе | `src/components/wishlist/WishlistItemModal.vue`, `src/components/wishlist/WishlistCard.vue`, `src/views/WishlistTemplateView.vue` | `POST`, `PATCH`, `DELETE /api/interactive-templates/:id/wishlist/items` |
| Клик по угловому ёлочному шару (приоритет «🔥 Оч хочу») и кнопки «Исполнено» / «Вернуть» (секция «Исполненные желания») применяются сразу и откатываются с уведомлением при ошибке; на десктопе неактивные кнопки углов и футера показываются только при наведении или клавиатурном фокусе | в интерфейсе | `src/components/wishlist/WishlistCard.vue`, `src/views/WishlistTemplateView.vue` | `PATCH /api/interactive-templates/:id/wishlist/items/:itemId` |
| Порядок карточек: перетаскивание за любую область карточки на базе Pointer Events + FLIP-перестановка (`5 px` порог мыши / `320 мс` долгое нажатие на сенсоре) и клавиатурное `Alt+↑` / `Alt+↓` (только при фильтре «Все») | в интерфейсе | `src/components/wishlist/WishlistBoard.vue`, `src/components/wishlist/WishlistCard.vue`, `src/views/WishlistTemplateView.vue` | `PUT /api/interactive-templates/:id/wishlist/order` |
| Только владелец видит деликатную полупрозрачную кнопку с глазом «Узнать о бронировании» (без тяжёлой непрозрачной подложки, с зоной касания `44×44 px`). В окне «Раскрыть сюрприз?» можно проверить наличие и число броней без имён или узнать имена дарителей и прочитать их комментарии. В нейтральной плашке «Статус брони» или «Дарители» есть кнопка «Скрыть». После перезагрузки ответ исчезает. | в интерфейсе | `src/components/wishlist/WishlistSpoilModal.vue`, `src/components/wishlist/WishlistCard.vue`, `src/components/wishlist/WishlistBoard.vue` | `POST /api/interactive-templates/:id/wishlist/items/:itemId/reveal` |
| Гостевой вид для читателя (роль `read`) в приложении: фильтры «Свободные» / «Мои брони», бронь и «Отменить мою бронь», секция «Убрано владельцем (бронь осталась)» | в интерфейсе | `src/views/WishlistTemplateView.vue`, `src/components/wishlist/WishlistReserveModal.vue` | `POST /api/interactive-templates/:id/wishlist/items/:itemId/reserve`, `DELETE .../reservations/:reservationId` |
| Публичная страница `/w/:token` без входа: гость называет себя и бронирует; токен брони хранится в браузере и отправляется при загрузке и отмене; «Этот подарок уже забронировали» при конфликте; страница сама обновляется, когда вкладка снова видна | в интерфейсе | `src/views/PublicWishlistView.vue`, `src/composables/useWishlistClaims.ts`, `src/composables/useWishlistGuestActions.ts` | `GET /api/wishlists/public/:token`, `POST .../items/:itemId/reserve`, `DELETE .../reservations/:reservationId` |
| Владелец, открывший свою публичную ссылку, видит доску без броней, плашку «Это ваш вишлист — брони скрыты, чтобы не испортить сюрприз» и ссылку «Открыть для редактирования» | в интерфейсе | `src/views/PublicWishlistView.vue` | `GET /api/wishlists/public/:token` |
| Картинки желаний по токену ресурса (на публичной странице токен обновляется через ссылку) | в интерфейсе | `src/views/PublicWishlistView.vue`, `src/composables/useResourceImageTokens.ts` | `POST /api/wishlists/public/:token/image-token` |
| «Поделиться»: две независимые секции («Публичный доступ» `/w/<токен>` вкл/выкл + перевыпуск и «Доступ для аккаунтов») с единой центральной кнопкой копирования ссылки (публичной `/w/<токен>` или прямой `/templates/<id>` для приглашённых); у не-владельца read-only вид без раскрытия чужих броней | в интерфейсе | `src/components/wishlist/WishlistShareModal.vue`, `src/sharing/directUrl.ts` | `POST /api/interactive-templates/:id/wishlist/public-link` |

---

## 10. Совместная работа и чат

| Функция | Статус | Где в коде | Эндпоинт хаба |
|---|---|---|---|
| Шапка канваса высотой 48 px на компьютере. Слева возврат и название, справа раскрывающийся поиск, облако со статусом синхронизации и журналом, участники, доступ для владельца, меню «⋯» и профиль. Меню содержит роль, доступные по правам историю и настройки, сочетания клавиш, сброс вида, экспорт и копирование ссылки. Полноэкранный режим доступен при поддержке браузером. На телефоне меню открывается снизу. Настройки вынесены из него в шестерёнку перед «⋯» в шапке. Владелец управляет плагинами, остальные участники, включая читателей, открывают настройки вида. У владельца и редакторов кнопки отмены и повтора находятся справа под чатом. В альбомной ориентации при нехватке высоты используется компактное расположение | в интерфейсе | `src/views/CanvasView.vue`, `src/styles/canvas-header.css` | — |
| Присутствие активных пользователей. На канвасе стопка аватаров плавно раскрывается при наведении, фокусе с клавиатуры или касании. На узком экране виден счётчик участников | в интерфейсе | `src/components/canvas/CanvasParticipants.vue`, `src/views/CanvasView.vue`, `src/views/TextDocumentView.vue` | `WebSocket /canvas-ws`, `WebSocket /text-docs-ws` |
| Передача и визуализация курсоров соавторов | в интерфейсе | `src/views/CanvasView.vue`, `src/views/TextDocumentView.vue` | `WebSocket /canvas-ws`, `WebSocket /text-docs-ws` |
| Чат с цитированием сообщений открывается кнопкой справа по центру канваса, напротив рисования. Пока чат закрыт, счётчик показывает новые чужие сообщения текущего сеанса и сбрасывается при открытии. Читатели могут просматривать чат | в интерфейсе | `src/views/CanvasView.vue`, `src/components/ChatPanel.vue` | `WebSocket /canvas-ws`, `GET /api/canvas/:id/messages` |
| Прикрепление узлов канваса к сообщениям чата | в интерфейсе | `src/components/ChatPanel.vue` | `WebSocket /canvas-ws` |
| Измерение расстояний совместной линейкой на канвасе. Кнопка включённой линейки на компьютере находится слева над рисованием, на телефоне — в панели плагинов | в интерфейсе | `src/composables/useCanvasRuler.ts` | `WebSocket /canvas-ws` |

---

## 11. Шаринг и доступ

| Функция | Статус | Где в коде | Эндпоинт хаба |
|---|---|---|---|
| Единая панель шаринга (`UnifiedSharePanel`) для файлов, папок, канвасов, документов, HTML, досок, альбомов, подборок и Яндекс.Диска | в интерфейсе | `src/components/UnifiedSharePanel.vue`, `src/api/shares.ts`, `src/views/DriveView.vue` | `GET /api/shares/state`, `PUT /api/shares/link`, `POST /api/shares/link/:id/reissue`, `DELETE /api/shares/link/:id` |
| Двойной режим шаринга Яндекс.Диска: нативная ссылка `yadi.sk` (публикация и закрытие доступа `unpublish`) и доступ через Q Space | в интерфейсе | `src/components/UnifiedSharePanel.vue`, `src/components/dashboard/DashboardYandexDisk.vue` | `POST /api/shares/yandex-ref`, `POST /api/shares/yandex-native/publish`, `POST /api/shares/yandex-native/unpublish` |
| Горизонтальная двухсекционная панель («Публичный доступ» с тумблером вкл/выкл + пароль, срок действия, перевыпуск, кастомный slug и «Публичные» слева; «Доступ для аккаунтов» справа) и единая центральная кнопка копирования ссылки (публичной `/s/<токен>` или прямой приватной ссылки для приглашённых) | в интерфейсе | `src/components/UnifiedSharePanel.vue`, `src/sharing/directUrl.ts`, `src/views/DashboardView.vue` | `PUT /api/shares/link`, `POST /api/shares/link/:id/reissue`, `DELETE /api/shares/link/:id`, `GET /api/drive/files/:id/meta` |
| Независимые приглашения по email с выбором роли и отзывом доступа | в интерфейсе | `src/components/UnifiedSharePanel.vue` | `POST /api/shares/grants`, `PATCH /api/shares/grants`, `DELETE /api/shares/grants` |
| Конвертация временной подборки (`share_bundle`) в альбом в 1 клик | в интерфейсе | `src/components/UnifiedSharePanel.vue`, `src/components/dashboard/DashboardMyLinks.vue` | `PATCH /api/spaces/:id` |
| Гостевая страница общего доступа `/s/:token` (без входа, пароль с rate-limit, галерея/файлы/ресурсы, предпросмотр фото/видео/PDF и `.md`/`.markdown` только на чтение, скачивание) | в интерфейсе | `src/views/SharedView.vue`, `src/router/index.ts`, `src/api/shares.ts` | `GET /api/s/:token`, `POST /api/s/:token/unlock`, `GET /api/s/:token/download` |
| Раздел сайдбара «Мои ссылки» (`qspace:my-links`) для управления исходящими ссылками, подборками и публикациями Я.Диска: плитки Liquid Glass с зимними примитивами (`data-winter-frost`, `data-winter-snowdrift`), интерактивной капсулой URL с копированием в 1 клик и переходом в новую вкладку, спокойным футером действий (кнопка отзыва подсвечивается опасным цветом только при наведении/фокусе), табличным режимом и окном «Свойства ссылки» на базе `UiModal` | в интерфейсе | `src/components/dashboard/DashboardSidebar.vue`, `src/components/dashboard/DashboardMyLinks.vue`, `src/components/ui/UiModal.vue`, `src/views/DashboardView.vue` | `GET /api/shares/outgoing`, `GET /api/shares/outgoing/items` |
| Экран блокировки при 401/403 (AccessGate) | в интерфейсе | `src/components/AccessGate.vue` | `POST /api/auth/resource-password-login` |
| Отправка запроса владельцу на получение прав просмотра или правки | в интерфейсе | `src/components/AccessRequestDialog.vue` | `POST /api/access-requests` |

---

## 12. Устройства / Q Control (ЦУП)

| Функция | Статус | Где в коде | Эндпоинт хаба |
|---|---|---|---|
| Сводка безопасности файлов («В безопасности ли мои файлы?») | в интерфейсе | `src/views/DriveDevicesView.vue` | `GET /api/drive/safety` |
| Проверка сохранности файлов на сервере по корневым папкам | в интерфейсе | `src/views/DriveDevicesView.vue` | `GET /api/drive/safety/folders` |
| Мониторинг подключённых устройств хранения и статуса синхронизации | в интерфейсе | `src/views/DriveDevicesView.vue` | `GET /api/drive/devices` |
| Просмотр детальных правил хранения и числа файлов на устройстве | в интерфейсе | `src/components/DriveDeviceFolderDialog.vue` | `GET /api/drive/folders/:id` |
| Отзыв / отключение устройства от хранилища Q Space | в интерфейсе | `src/components/DriveDeviceRemoveDialog.vue` | `DELETE /api/drive/devices/:id` |
| Просмотр списка утерянных файлов (Lost files без онлайн-копий) | в интерфейсе | `src/views/DriveDevicesView.vue` | `GET /api/drive/safety/lost` |
| Массовое перемещение утерянных файлов в корзину | в интерфейсе | `src/views/DriveDevicesView.vue` | `POST /api/drive/safety/lost/trash` |
| Страница скачивания клиентов (`/downloads`): hero-обзор, динамический манифест `qspace-agent` для Linux (`install.sh`, `x86_64`/`aarch64`, SHA-256), Android APK / GitHub Releases, статусы «Скоро» для Windows и macOS, ссылки из сайдбара, меню аккаунта, публичной шапки и лендинга | в интерфейсе | `src/views/DownloadsView.vue`, `src/api/downloads.ts`, `src/components/dashboard/DashboardSidebar.vue`, `src/components/AccountMenu.vue`, `src/components/dashboard/DashboardPublicHeader.vue`, `src/views/LandingView.vue` | `GET /downloads/qspace-agent/latest.json`, `GET /downloads/qspace-agent/install.sh`, `GET /downloads/qspace-agent/:name` |

---

## 13. Настройки

| Функция | Статус | Где в коде | Эндпоинт хаба |
|---|---|---|---|
| Просмотр данных аккаунта и аватара пользователя | в интерфейсе | `src/views/SettingsView.vue` | `—` |
| Выбор полярности, цветовой палитры (`emerald` \| `twilight` \| `graphite` \| `hearth`) и акцента (`graphite`) с адаптивным превью и синхронизацией между устройствами | в интерфейсе | `src/views/SettingsView.vue`, `src/components/ThemeSelector.vue`, `src/components/ThemePalettePicker.vue`, `src/composables/useTheme.ts`, `src/api/preferences.ts` | `GET /api/me/preferences/ui.theme`, `PUT /api/me/preferences/ui.theme` |
| Выбор языка пользовательского интерфейса | в интерфейсе | `src/views/SettingsView.vue` | `—` |
| Настройка параметров генерации HTML (модель OpenRouter и API-ключ) | в интерфейсе | `src/views/SettingsView.vue` | `GET /api/html-documents/settings/current`, `PUT /api/html-documents/settings/current` |
| Отладочное переопределение адреса хаба | за флагом `VITE_ALLOW_HUB_OVERRIDE` | `src/components/HubOverrideField.vue` | `—` |

---

## 14. Android-специфика

| Функция | Статус | Где в коде | Эндпоинт хаба |
|---|---|---|---|
| Реестр открытых вкладок ресурсов (App Tabs) | только Android | `src/tabs/registry.ts` | `—` |
| Кнопка со счётчиком вкладок и панель переключения | только Android | `src/components/tabs/TabsButton.vue` | `—` |
| Спящий режим вкладок (KeepAlive) и сохранение скролла | только Android | `src/tabs/scrollMemory.ts` | `—` |
| Перехват аппаратной кнопки Назад (стек useBackHandler) | только Android | `src/composables/useBackHandler.ts` | `—` |
| Старт приложения: вошедший пользователь с лендинга `/` сразу попадает на «Дашборд» (на вебе лендинг остаётся) | только Android | `src/router/nativeStart.ts`, `src/main.ts` | `—` |
| Мониторинг, настройка и диагностика локальной ноды хранения телефона (Rust core FFI: разрешения, очереди загрузок/отправок, `retrySync`, копирование диагностики) | только Android | `src/components/DrivePhoneStorage.vue`, `src/composables/usePhoneNode.ts`, `src/views/DriveDevicesView.vue` | `—` |
| Действие «Скачать на телефон» (phone fetch) для файла на Диске и в Проводнике | только Android | `src/components/DriveFileProperties.vue`, `src/views/DashboardView.vue`, `src/views/DriveView.vue` | `—` |
| Действие «Освободить место на телефоне» (phone evict) | только Android | `src/components/DriveFileProperties.vue`, `src/views/DashboardView.vue`, `src/views/DriveView.vue` | `—` |
| Запрос системных разрешений Android (All files, батарея) | только Android | `src/native/qspaceAgent.ts` | `—` |

---

## 14.1. Десктопная оболочка (Linux, Tauri 2)

Подробная спецификация команд, безопасности и запуска приведена в [docs/desktop.md](desktop.md).

| Функция | Статус | Где в коде | Эндпоинт хаба |
|---|---|---|---|
| Системный трей со статусом синхронизации `qspace-agent`, быстрым открытием приложения/папки, паузой/продолжением (с защитой от обхода guard stop) и запуском службы | только Desktop (Linux) | `src-tauri/src/tray/mod.rs`, `src-tauri/src/tray/model.rs` | `—` (локальный сокет и CLI `qspace-agent`) |
| Жизненный цикл окна `main` (1200×800, минимум 720×480, закрытие уничтожает окно при сохранении процесса, один экземпляр, флаг `--hidden` и фоллбек при отсутствии трея) | только Desktop (Linux) | `src-tauri/src/window.rs`, `src-tauri/src/lib.rs` | `—` |
| Фильтрация навигации и новых окон (`is_internal`, открытие внешних `http`/`https`/`mailto`/`tel` из `target=_blank`/`window.open` в системном браузере, защита от всплытия браузера из внешних `iframe`) и скачивание файлов в `Downloads` без перезаписи (`имя (2).ext`) | только Desktop (Linux) | `src-tauri/src/window.rs` | `—` |
| Команды Tauri для страницы (`desktop_info`, `desktop_setup`, `desktop_service`, `desktop_request` по белому списку с `safe_resume`, `desktop_pick_folder`, `desktop_open_folder` с проверкой корня/симлинков, `desktop_autostart_get`/`set`) и поток событий `qspace://agent` окну `main` | только Desktop (Linux) | `src-tauri/src/commands.rs`, `src-tauri/src/tray/mod.rs`, `src-tauri/capabilities/main.json` | `—` (локальный сокет и CLI `qspace-agent`) |

---

## 15. Панель администратора (Admin)

| Функция | Статус | Где в коде | Эндпоинт хаба |
|---|---|---|---|
| Сводная статистика системы (пользователи и канвасы) | в интерфейсе | `src/views/AdminView.vue` | `GET /api/admin/stats` |
| Список пользователей и назначение ролей (User / Admin / Superadmin) | в интерфейсе | `src/views/AdminView.vue` | `GET /api/admin/users`, `PUT /api/admin/users/:userId/role` |
| Список всех канвасов и управление политикой доступа к истории | в интерфейсе | `src/views/AdminView.vue` | `GET /api/admin/canvases`, `PUT /api/admin/canvases/:canvasId/history-access` |
| Настройка максимального размера загружаемого файла | в интерфейсе | `src/views/AdminView.vue` | `GET /api/admin/settings`, `PUT /api/admin/settings` |
| Настройка лимита емкости диска сервера | в интерфейсе | `src/views/AdminView.vue` | `GET /api/admin/settings`, `PUT /api/admin/settings` |
| Переключатель фоллбека обработки медиа на хабе для пользователей без `media-worker` и период ожидания домашнего узла | в интерфейсе | `src/views/AdminView.vue`, `src/api/admin.ts` | `GET /api/admin/settings/media`, `PATCH /api/admin/settings/media` |

---

## 16. MCP-токены (Model Context Protocol)

| Функция | Статус | Где в коде | Эндпоинт хаба |
|---|---|---|---|
| Подключение MCP через OAuth. До подтверждения видны аккаунт, непроверенное имя приложения, домен и полный адрес возврата | в интерфейсе | `src/views/McpAuthorizeView.vue` | `GET /api/auth/me`, `GET /api/oauth/consent?requestId=…` |
| После одобрения экран «Доступ разрешён» виден 1,8 секунды, затем браузер возвращает пользователя в приложение. При отказе или системной настройке уменьшения движения переход происходит сразу | в интерфейсе | `src/views/McpAuthorizeView.vue`, `src/components/McpConsentSuccess.vue` | `POST /api/oauth/consent` |
| Отказ или выдача доступа с выбором прав, ресурсов и срока. По умолчанию доступно только чтение всех ресурсов на 30 дней. При лимите в 20 активных токенов можно открыть настройки MCP, отозвать токен и повторить попытку или отклонить запрос | в интерфейсе | `src/views/McpAuthorizeView.vue`, `src/components/settings/McpAccessFields.vue` | `POST /api/oauth/consent` |
| Адрес MCP и конфигурация используют хост API, если он указан явно. Для относительного `/api` используется публичный адрес сайта | в интерфейсе | `src/components/settings/McpTokensPanel.vue` | `—` |
| Просмотр списка выпущенных персональных токенов MCP | в интерфейсе | `src/components/settings/McpTokensPanel.vue` | `GET /api/mcp-tokens` |
| Выпуск токена с выбором разрешённых действий и скоупа папок | в интерфейсе | `src/components/settings/McpTokensPanel.vue` | `POST /api/mcp-tokens` |
| Генерация конфигурации подключения MCP клиента (json) | в интерфейсе | `src/components/settings/McpTokensPanel.vue` | `—` |
| Переименование MCP-токена | в интерфейсе | `src/components/settings/McpTokensPanel.vue` | `PATCH /api/mcp-tokens/:id` |
| Отзыв MCP-токена, в том числе выданного через OAuth, в общем списке настроек MCP | в интерфейсе | `src/components/settings/McpTokensPanel.vue` | `DELETE /api/mcp-tokens/:id` |

---

## 17. Служебное

| Функция | Статус | Где в коде | Эндпоинт хаба |
|---|---|---|---|
| Очередь глобальных диалогов приложения (confirm / alert / prompt) | служебное | `src/components/AppDialogHost.vue` | `—` |
| Контейнер отображения всплывающих тостов (toasts) | служебное | `src/components/ToastContainer.vue` | `—` |
| Обновление токенов картинок канваса | служебное | `src/composables/useCanvasImageTokens.ts` | `POST /api/canvas/:id/image-token` |
| Обновление токенов картинок ресурсов (HTML, шаблоны, документы) | служебное | `src/composables/useResourceImageTokens.ts` | `POST /api/html-documents/:id/image-token`, `POST /api/interactive-templates/:id/image-token`, `POST /api/text-documents/:id/image-token` |
| Фиксация открытия ресурса для истории недавних | служебное | `src/composables/useRecentResource.ts` | `POST /api/recent-resources` |
| Локальное кэширование ресурсов для быстрого открытия на Android | служебное | `src/composables/useNativeResourceCache.ts` | `—` |

---

## Есть в API-слое, нет в интерфейсе

В таблице перечислены экспортированные API-функции хаба, которые объявлены в клиентском API-слое `src/api/*`, но **не вызываются ни одним компонентом, представлением или composable**. Проверено поиском по всей кодовой базе:

| Функция src/api | Эндпоинт | Файл |
|---|---|---|
| `auth.refreshToken` | `POST /api/auth/refresh-token` | `src/api/client.ts` |
| `auth.me` | `GET /api/auth/me` | `src/api/client.ts` |
| `htmlDocuments.createGroup` | `POST /api/resource-folders` | `src/api/client.ts` |
| `htmlDocuments.renameGroup` | `PUT /api/resource-folders/:id` | `src/api/client.ts` |
| `htmlDocuments.move` | `PUT /api/resource-folders/:folderId/resources` | `src/api/client.ts` |
| `textDocuments.moveToFolder` | `PUT /api/resource-folders/:folderId/resources` | `src/api/client.ts` |
| `driveApi.moveFile` | `PATCH /api/drive/files/:id` | `src/api/drive.ts` |
| `driveApi.updateFile` | `PATCH /api/drive/files/:id` | `src/api/drive.ts` |
| `driveApi.updateDevice` | `PATCH /api/drive/devices/:id` | `src/api/drive.ts` |
| `driveApi.getDevicePolicy` | `GET /api/drive/devices/:id/policy` | `src/api/drive.ts` |
| `driveApi.setDevicePolicy` | `PUT /api/drive/devices/:id/policy` | `src/api/drive.ts` |
| `driveApi.getUnderReplicated` | `GET /api/drive/replication/under` | `src/api/drive.ts` |
| `htmlDocuments.generate` | `POST /api/html-documents/generate` | `src/api/client.ts` |
| `driveApi.createPairingCode` | `POST /api/drive/devices/pairing-codes` | `src/api/drive.ts` |
| `driveApi.cancelPairingCode` | `DELETE /api/drive/devices/pairing-codes/:id` | `src/api/drive.ts` |
