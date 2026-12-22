> Сверено с `feat/t017-desktop-ui`, 2026-12-22.

# Десктопная оболочка Q Space (Tauri 2, Linux)

Десктопное приложение Q Space (`src-tauri/`, крейт `qspace-desktop`) — тонкая оболочка на **Tauri 2** поверх того же веб-клиента Vue 3 (`dist/`). Оболочка **не содержит** движок синхронизации файлов: синхронизация работает в отдельном фоновом системном процессе `qspace-agent`, с которым оболочка общается через Unix control socket и CLI-команды `qspace-agent`.

---

## 1. Процессы и жизненный цикл

- **Два процесса**:
  - `qspace-desktop` — окно WebKitGTK, иконка системного трея, фоновый координатор и Tauri-команды.
  - `qspace-agent` — отдельная служба синхронизации (например, `systemd --user`). Поиск бинарника: `QSPACE_AGENT_BIN` → каталог рядом с бинарником оболочки → `~/.local/bin/qspace-agent` → `PATH` (`src-tauri/src/agent/locate.rs`).
- **Один экземпляр (`tauri-plugin-single-instance`)**:
  - При повторном запуске второй процесс передаёт аргументы первому и завершается.
  - Если повторный запуск выполнен **без** `--hidden`, первый процесс открывает окно `main` или выводит существующее на передний план (`unminimize`, `show`, `set_focus`).
- **Окно `main` и доступность системного трея (`src-tauri/src/window.rs`, `src-tauri/src/tray/host.rs`)**:
  - Заголовок `Q Space`, размер `1200×800`, минимум `720×480`, иконка из бандла, URL `index.html`.
  - Доступность системного трея на Linux требует одновременно двух условий: иконка трея создана (`TrayIconBuilder::build`) **и** на session D-Bus есть владелец `org.kde.StatusNotifierWatcher` со свойством `IsStatusNotifierHostRegistered == true`. Текущий признак хранится в атомике и обновляется вне главного потока (на старте в пределах 200 мс, при открытии окна и реактивно по D-Bus-сигналам `NameOwnerChanged`, `StatusNotifierHostRegistered`, `StatusNotifierHostUnregistered`).
  - Закрытие окна уничтожает его (не прячет). Событие `ExitRequested` с `code == None` перехватывается (`prevent_exit`) **только если системный трей сейчас доступен** (либо пока выполняется подключение `desktop_setup`). Если трея нет и подключение не запущено, закрытие последнего окна завершает процесс `qspace-desktop` (служба `qspace-agent` продолжает синхронизацию в фоне).
  - Запуск с флагом `--hidden` не создаёт окно, если трей доступен сразу. Если создать иконку трея не удалось, оболочка логирует одну строку и открывает окно сразу. Если иконка создана, но StatusNotifier host ещё не появился (например, панель стартует позже при входе в систему), фоновый поток ждёт хост до 30 с (проверка раз в секунду) и только по истечении 30 с логирует одну строку и открывает окно `main`.
- **Выход («Выйти») и дочерние процессы CLI (`src-tauri/src/agent/cli.rs`, `src-tauri/src/commands.rs`)**:
  - Пункт трея «Выйти» завершает и дожидается активные дочерние процессы `qspace-agent info`, `qspace-agent service` и `qspace-agent logout`, после чего вызывает `app.exit(0)`.
  - Работающий `qspace-agent setup` при выходе **не убивается** (чтобы не оставлять на хабе незавершённую регистрацию): главное окно закрывается, строка трея сразу меняется на «Завершаю подключение…», повторный клик «Выйти» делает то же самое без принудительного выхода, и процесс завершается сразу по окончании `setup` (в пределах его 120-секундного тайм-аута).
- **Единый координатор и трей (`src-tauri/src/tray/mod.rs`)**:
  - Один фоновый поток-координатор владеет единственным `WatchHandle` к сокету `qspace-agent`, обновляет иконку и меню трея (когда иконка создана) и отправляет событие `qspace://agent` окну `main`.
  - Режим уборки в трее: пока `cleanup_until` из `status` (или события `cleanup_changed`) в будущем по системным часам, значок красный (`TrayIcon::Cleanup`, файл `icons/tray/cleanup.png`), строка «Режим уборки: массовые удаления не останавливаются», кнопка «Пауза»/«Продолжить» работает как обычно. Защитная остановка («Остановлено: нужна проверка»), пауза пользователем («Пауза. Режим уборки включён») и активная ошибка имеют приоритет над красным значком режима уборки. `cleanup_until` разбирается с любым смещением времени (`Z`, `±HH:MM`, `±HHMM`, `±HH`). Конец срока координатор отслеживает сам (`next_cleanup_deadline`), отдельного события не ждёт.
  - Координатор и воркер обновления статуса запускаются независимо от наличия трея, поэтому событие `qspace://agent` работает и без системного трея.
  - После выхода из аккаунта (`configured: true, signed_in: false`) компьютер везде считается неподключённым: координатор переводит трей в «Компьютер не подключён» (`PauseItem::Disabled`, `open_folder: false`), сбрасывает watcher и очищает `socket`/`root`, а `desktop_request` и `desktop_open_folder` возвращают `code: "not_configured"`.
  - Установившееся подключение `subscribe` читает сокет в блокирующем режиме (0 Гц пробуждений в простое) и мгновенно разблокируется через `shutdown(Shutdown::Both)` при остановке `WatchHandle`.
  - Периодический опрос `qspace-agent info --json` в простое / при отключении / при ошибке использует бэкофф `5 → 15 → 30 → 60 с` и сбрасывается к 5 с при `RefreshInfo`, `StartServiceOk`, `Disconnected`, а также при активности окна и меню трея.
  - После успешного `desktop_setup` и после `desktop_service("start")` координатор сразу перечитывает `info` с перезапуском watcher; после `desktop_service("stop")`, `desktop_logout` и ошибки `desktop_setup` с `code: "start_failed"` — перечитывает `info` без перезапуска watcher на том же сокете (после `desktop_logout` кэш путей сбрасывается, watcher закрывается и трей переходит в «Компьютер не подключён», в том числе если служба уже была остановлена). При временной ошибке `info` рабочее подключение не разрывается и обновлённый `root` не затирается.
  - Определение ручной паузы (`is_safe_to_resume` и модель трея) опирается на `pause.code == "user"`, когда в статусе или событии `paused` присутствует непустое поле `pause`; при отсутствии `pause` (старый агент) используется прежняя строка `reason == "paused by user"`. Любой другой код паузы (а также пауза без причины на старом агенте) трактуется как срабатывание защиты («Остановлено: нужна проверка», кнопка отключена, `is_safe_to_resume == false`; трей никогда не снимает защитную остановку).
- **Автозапуск**:
  - Автозапуск самой оболочки (с аргументом `--hidden`) управляется через `tauri-plugin-autostart` (`desktop_autostart_get` / `desktop_autostart_set`) и независим от автозапуска службы `qspace-agent`.

---

## 2. Команды Tauri для страницы

Все команды определены в [`src-tauri/src/commands.rs`](../src-tauri/src/commands.rs), выполняются асинхронно вне главного потока UI (`spawn_blocking`) и возвращают `Result<T, AgentError>`. Ошибка сериализуется в JSON вида `{"code": "...", "message": "...", "files"?: number}`.

| Команда | Аргументы | Ответ | Особенности и ограничения |
|---|---|---|---|
| `desktop_info` | `—` | Типизированные поля `AgentInfo` (`version`, `configured`, `signed_in`, `autostart`, `running`, `socket`, `root`, `node_id`, `name`, `hub_url`, `email`, `default_root`) + `"shell_version"` (без служебного `"ok"` и неизвестных полей) | При отсутствии бинарника возвращает ошибку с `code: "agent_missing"` (без паники) |
| `desktop_setup` | `request: SetupRequest` (`hubUrl`, `userToken`, `root`, опц. `name`, `mode`, `allowExisting`, `autostart`) | JSON `SetupResult` | `userToken` передаётся только через stdin и маскируется в `Debug` (`[REDACTED]`), никогда не логируется; тайм-аут 120 с не блокирует другие команды; параллельный второй вызов получает `code: "busy"`; при успехе обновляет пути и переключает координатор на новый сокет; при ошибке `code: "start_failed"` также запускает перечитывание `info` |
| `desktop_service` | `action: "start" \| "stop"` | JSON `{"running": bool}` | Запускает/останавливает службу через `qspace-agent service <action> --json`; при успехе просит координатор сразу перечитать `info` (с перезапуском watcher только для `"start"`) |
| `desktop_request` | `cmd: string`, `args?: Record<string, unknown>` | JSON-ответ службы по Unix-сокету | Разрешён только белый список из 13 команд: `status`, `pause`, `resume`, `sync_now`, `fetch`, `evict`, `can_evict`, `policy`, `set_mode`, `folders`, `subscriptions`, `set_subscription`, `set_cleanup` (режим уборки: `args: { minutes }`; оболочка передаёт `minutes` как есть, в том числе вне `0..=120`: отказ `invalid_minutes` выдаёт служба). Остальные (включая `restore_missing`) отклоняются с `code: "forbidden"`. При `!configured \|\| !signed_in` возвращает `code: "not_configured"`. Ключи `args`, совпадающие с `"cmd"` без учёта регистра, удаляются до подстановки `cmd`. Для `resume` передача аргумента `confirm` (в любом регистре) отклоняется с `code: "forbidden"` (для подтверждённого снятия защиты используется `desktop_resume_confirmed`), а без `confirm` выполняется проверка `safe_resume`: если служба не на паузе, возвращается `{"ok": true, "was_paused": false}` без отправки `resume`; при паузе пользователем отправляется строго `{"cmd":"resume"}`; при защите от массового удаления или пустой причине команда не отправляется и возвращается `code: "guard_stop"`. При `{"ok": false, "code": "..."}` от службы код ошибки пробрасывается без изменений (без поля `code` — `service_error`) |
| `desktop_pick_folder` | `default?: string` | `string \| null` | Нативный диалог выбора папки через `tauri-plugin-dialog` (вызывается из Rust); при несуществующем `default` поднимается к ближайшему существующему родителю |
| `desktop_open_folder` | `path?: string` | `null` | Открывает корень синхронизации или папку строго **внутри** него через `tauri-plugin-opener` (при `!configured \|\| !signed_in` возвращает `code: "not_configured"`). Все пути и симлинки канонизируются (`fs::canonicalize`): выход за пределы корня, симлинк наружу и любые файлы отклоняются с `code: "forbidden"` |
| `desktop_autostart_get` | `—` | `boolean` | Текущее состояние автозапуска самой оболочки (`tauri-plugin-autostart`) |
| `desktop_autostart_set` | `enabled: boolean` | `boolean` | Включает или отключает автозапуск оболочки (с флагом `--hidden`) и возвращает итоговое состояние |
| `desktop_disk` | `path?: string` | `{"total": number, "free": number}` | Возвращает объём и доступное место раздела через `libc::statvfs` (`free = f_bavail * f_frsize`). Относительные пути отклоняются с `code: "invalid_request"`. Без `path` использует корень синхронизации (при `configured && signed_in`), иначе `default_root` из `info`. Для несуществующего пути поднимается к ближайшему существующему родителю. На не-Unix платформах возвращает `code: "unsupported"` |
| `desktop_resume_confirmed` | `pauseId: string` | JSON-ответ службы | Подтверждённое снятие защитной паузы (`{"cmd":"resume","confirm": pauseId}`). Сначала читает `status` на том же подключении; без `"pause"` в `features` ничего не отправляет и возвращает `code: "agent_too_old"`. Пустой `pauseId` отклоняется с `code: "invalid_request"`, непустой передаётся службе без изменений; коды ошибок службы (`stale_pause` и др.) пробрасываются без изменений |
| `desktop_restore_missing` | `pauseId: string` | JSON-ответ службы | Восстановление пропавших файлов (`{"cmd":"restore_missing","pause_id": pauseId}`). Сначала читает `status` на том же подключении; без `"pause"` в `features` ничего не отправляет и возвращает `code: "agent_too_old"`. Пустой `pauseId` отклоняется с `code: "invalid_request"`, непустой передаётся службе без изменений; коды ошибок службы (`stale_pause`, `not_restorable` и др.) пробрасываются без изменений |
| `desktop_logout` | `—` | JSON `{"signed_in": bool, "hub_notified": bool}` | Запускает `qspace-agent logout --yes --json` (тайм-аут 60 с, без токенов в логах; старый бинарник без `--json` возвращает `code: "agent_too_old"` без паники), сбрасывает кэшированные пути и просит координатор перечитать `info` (закрывает watcher и переводит трей в «Компьютер не подключён»; работает и при уже остановленной службе) |

---

## 3. Событие `qspace://agent`

- Отправляется **только** окну `main` (`app.emit_to("main", "qspace://agent", payload)`) из единого координатора `src-tauri/src/tray/mod.rs`.
- Пропускаются только события активного watcher-подключения, прошедшие `WatchGate::is_current`.
- Формат полезной нагрузки:
  - `{"type": "connected", "status": <объект статуса>}`
  - `{"type": "disconnected"}`
  - `{"type": "event", "event": <объект события агента>}`
- Прошлые события не буферизуются и не переигрываются: окно `main`, открытое повторно, запрашивает текущее состояние через `desktop_request({ cmd: "status" })`.

---

## 4. Правила безопасности

### Capabilities и изоляция IPC
- Все 12 команд объявлены в [`src-tauri/build.rs`](../src-tauri/build.rs) через `tauri_build::Attributes::app_manifest(AppManifest::new().commands(&[...]))`.
- Файл [`src-tauri/capabilities/main.json`](../src-tauri/capabilities/main.json) выдаёт права **только** окну `["main"]` и **только** локальному источнику (`"local": true`, без секции `remote` и без `*`):
  - `core:event:allow-listen`, `core:event:allow-unlisten`;
  - 12 разрешений `allow-desktop-*`.
- Права плагинов `dialog`, `opener` и `autostart` странице **не выдаются** — эти плагины используются исключительно из Rust-команд.

### Изоляция чужих HTML-документов в `iframe`
Веб-клиент отображает пользовательские HTML-документы в песочнице `<iframe sandbox="allow-scripts allow-forms allow-popups" srcdoc="...">`.

Проверка исходников крейтов `tauri` 2.13.1 и `wry` 0.58.2 для Linux (WebKitGTK):
- Все инициализационные скрипты Tauri (включая скрипт, внедряющий `invoke_key`) регистрируются с `for_main_frame_only = true` (`manager/webview.rs` крейта `tauri` 2.13.1, `main_frame_script`, и `webview/mod.rs` крейта `tauri` 2.13.1, `WebviewBuilder::initialization_script`).
- На Linux `wry` передаёт `for_main_frame_only = true` в `UserScript::new(..., UserContentInjectedFrames::TopFrame, ...)` (`webkitgtk/mod.rs` крейта `wry` 0.58.2, `WebView::init`).
- Сырой канал `ipc` регистрируется для всех фреймов (`webkitgtk/mod.rs` крейта `wry` 0.58.2, `register_script_message_handler`), но `Webview::on_message` отклоняет любой запрос, не содержащий актуальный `invoke_key` (`webview/mod.rs` крейта `tauri` 2.13.1, `Webview::on_message`).
- Итог для Linux: подфреймы не получают `invoke_key` и не могут вызывать команды оболочки.
- **Блокер для фазы Windows**: в `wry` на Windows (WebView2) скрипты инициализации добавляются во все подфреймы независимо от `for_main_frame_only` (`lib.rs` крейта `wry` 0.58.2, `with_initialization_script_for_main_only`). Перед выходом сборки под Windows потребуется отдельное архитектурное решение по изоляции IPC.
- **Обязательные инварианты**:
  - Никогда не использовать `initialization_script_for_all_frames`.
  - Никогда не добавлять `allow-same-origin` к `iframe` с пользовательским HTML.

### Навигация, новые окна и загрузки (`src-tauri/src/window.rs`)
- **`window::is_internal(url)`** истинна только для:
  - origin приложения: `tauri://localhost`, на Windows `http(s)://tauri.localhost`, в dev-сборках (`cfg!(dev)`) — `http://localhost:5173`;
  - `about:blank` и `about:srcdoc`;
  - `blob:` от origin приложения.
- **`on_navigation`**: на Linux `wry` (`webkitgtk/mod.rs` крейта `wry` 0.58.2, `connect_decide_policy`) и Tauri (`webview/mod.rs` крейта `tauri` 2.13.1, `WebviewBuilder::on_navigation`) передают только `&Url` без признака фрейма, поэтому `on_navigation` срабатывает и для внешних `iframe` (карты, embed). Внутренние адреса разрешаются, а любые внешние отклоняются молча **без** открытия системного браузера, чтобы встроенные фреймы не могли всплывать браузером.
- **`on_new_window`** (`target="_blank"`, `window.open`):
  - внутренний URL origin приложения переводит главное окно `main` на этот адрес без создания второго окна;
  - внешние `http`, `https`, `mailto`, `tel` открываются в системном браузере через `tauri-plugin-opener`;
  - остальные схемы (`file:`, `javascript:`, `data:`, кастомные, а также `about:*` и `blob:`) отклоняются молча.
- **`on_download`**: файлы, скачиваемые страницей через `<a download>`, сохраняются в каталог загрузок пользователя (`app.path().download_dir()`, без fallback на текущий каталог процесса или относительные пути) с очисткой имени (`sanitize_download_name`: отделение пути по `/` и `\`, удаление управляющих символов и ведущих точек, ограничение 200 байт по границе UTF-8 с сохранением расширения), подбором уникального имени `имя (2).ext` с учётом битых симлинков (`symlink_metadata`) и отказом от загрузки (`false`), если каталог загрузок недоступен.

---

## 5. Клиентский мост и состояние компьютера (`src/desktop/`)

Веб-клиент общается с оболочкой исключительно через `src/desktop/`:

- **`src/desktop/bridge.ts`** — единый мост (`bridge.{info, setup, service, request, pickFolder, openFolder, autostartGet, autostartSet, disk, resumeConfirmed, restoreMissing, logout, setCleanup, onAgentEvent}`; `bridge.setCleanup(minutes)` отправляет `{cmd: 'set_cleanup', minutes}` через `desktop_request` (`0` выключает режим уборки, `1..120` включает на столько минут)), проверка `isDesktop()` (`'__TAURI_INTERNALS__' in window`, `false` в браузере и на Android/Capacitor) и флаг `isStorageControlEnabled()` (`VITE_QSPACE_STORAGE_CONTROL_ENABLED === '1'`). Зависимость `@tauri-apps/api` импортируется динамически только после `isDesktop()` и не попадает в стартовый веб-бандл. Ошибки всех команд приводятся к `DesktopError { code, message, files? }` без потери `code` и без утечки `userToken`.
- **`src/desktop/localNodeModel.ts`** — чистая модель (`reduce(model, input)` и `deriveState(model)` / `deriveOwnership(model)`) без Vue, таймеров и запросов. Все запросы несут номера поколений и сессий: устаревшие ответы, ответы другого аккаунта или ответы после остановки отбрасываются; ответ `status`, запрошенный до события `paused` или `disconnected`, никогда не перезаписывает это событие. Пока не пришёл первый настоящий `status` при `info.running === true`, состояние остаётся `syncing` с нулевым прогрессом (никогда не `synced`).
- **`src/desktop/useLocalNode.ts`** — модульный синглтон состояния этого компьютера (`state`, `ownership: Ref<'own' | 'other' | 'unknown'>`, `info`, `disk`, `pause`, `nodeId`, `features`, `progress`, `cleanupUntil: Ref<number | null>` (мс эпохи из `cleanup_until` статуса или события `cleanup_changed`, `null` — режим выключен), `refresh()`). Коды остановки `pause.code` включают `folder_missing`, `local_files_changed` и `root_older` наряду с прежними. Приоритет состояний: `unavailable` > `agent_missing` > `agent_too_old` > `not_connected` > `wrong_account` > `service_stopped` > `guard_stop` > `paused` > `offline` > `syncing` > `synced`. Все компоненты на странице делят одну подписку на `qspace://agent` и один таймер опроса диска (запускаются первым потребителем и останавливаются при размонтировании последнего); одновременно выполняется не более одного запроса каждого вида с последующим дочитыванием, серии событий схлопываются в один запрос `status`, а при `disconnected` устаревший статус сбрасывается и перечитывается заново. `wrong_account` (`ownership: 'other'`) срабатывает сразу при несовпадении нормализованного `hub_url` с `hubUrlFromApiBase(API_BASE)` либо когда загруженный список устройств текущего аккаунта не содержит `node_id`; при совпадении хаба и незагруженном/ошибочном списке устройств `ownership` равен `'unknown'` (не `'own'` и не `'other'`), что позволяет экранам блокировать деструктивные действия. Смена аккаунта в той же вкладке отслеживается через `onAuthChanged` в `src/api/client.ts` без хранения сырого JWT в памяти модуля.
- **`src/desktop/startRedirect.ts`** — `desktopStartRedirect`, подключаемый в `src/main.ts` при `isDesktop()`: перенаправляет только `landing` на `dashboard` (если пользователь вошёл) или `login` (если не вошёл), не затрагивая `/s/:token`, `/register`, `/login` и прочие маршруты.

- **`src/components/storage-control/`** — экран Q Control при `VITE_QSPACE_STORAGE_CONTROL_ENABLED=1` (его подставляет только `build:desktop`; без флага `DriveDevicesView.vue` остаётся прежним). `StorageControl.vue` собирает красную полосу режима уборки, панель «Этот компьютер» (только при `isDesktop()`), таблицу «Где что хранится» и подтверждения; `?focus=<kind>:<id>` (`folder:<id>`, `album:<id>`, `root_files`) прокручивает к строке и ставит на неё фокус.
  - `ThisComputerPanel.vue` — текст и действия для каждого `state` из `useLocalNode` (`service_stopped` → «Запустить службу», `agent_*` → понятный текст), пауза/продолжить, «Открыть папку», автозапуск, «Отключить этот компьютер…» (`bridge.logout()` после подтверждения) и полоса места с предпросмотром выбранного варианта до нажатия. При `ownership !== 'own'` действия скрыты, при `wrong_account` доступно только «Отключить».
  - `GuardStopNotice.vue` — уведомление по `pause.code`; каждое действие передаёт `pause.id`, а `stale_pause` перечитывает состояние и пишет «Состояние изменилось, проверьте ещё раз». `local_files_missing`/`folder_missing`/`root_empty` (при `restorable`): «Вернуть файлы на компьютер» (`restoreMissing`), «Проверить папку», удержание «Удалить везде» (`resumeConfirmed`); `local_files_changed`: «Проверить папку» и удержание «Принять изменения» (`resumeConfirmed`; вернуть файлы нельзя, `restorable: false`); `hub_deletes_many`: «Проверить на сайте» и удержание «Убрать и с этого компьютера»; `root_older`: только «Сверить с сервером» (`restoreMissing`), новые версии вернутся, старые останутся рядом конфликтными копиями; `root_changed`, `other` и `root_empty` без `restorable`: без удержания.
  - `CleanupMode.vue` — красный переключатель с выбором срока (15 мин, 1 ч, 2 ч) и удержанием 1,6 с; показывается только у этого компьютера, когда служба с `ownership === 'own'` перечисляет `"cleanup"` в `features`. Пока режим включён, вверху Q Control красная полоса с обратным отсчётом и «Выключить» (`bridge.setCleanup(0)`). Режим не снимает защиту от подмены папки, отключённого диска и отката папки.
  - `HoldToConfirm.vue` — удержание 1,6 с (линейное заполнение, быстрый откат): указатель, Пробел или Enter; отмена при уходе указателя, потере фокуса, скрытии окна и любом `keyup` клавиши; при `prefers-reduced-motion` заполнение без анимации. Обычный клик ничего не подтверждает.
  - «Соты» (`StorageHive.vue`, `HiveCell.vue`, раскладка — `src/storage-control/hiveLayout.ts`): переключатель «Соты / Таблица» в `StorageControl.vue`; выбор хранится в `localStorage` (`qspace.storageControl.view`), по умолчанию «Таблица». Соты — для 2–7 мест при ширине окна от 640 px; одно место — карточка «Добавить устройство» (`/downloads`); больше семи или уже 640 px — только таблица, переключатель скрыт. Каждое место — шестиугольник, контур заполнен долей подтверждённых байтов, в ячейке до 4 папок (по одной строке, статус — точкой) и «ещё N» со списком, метка «одна копия» (точка и скрытый текст); ячейки лежат на настоящей шестиугольной сетке, по центру, с отступом от границы. Папку из лотка (или из ячейки другого устройства) перетаскивают на устройство: это «Хранится» там и только оно, источник не трогается; идёт через тот же `apply`/`setMode`, что и таблица, с теми же кодами ошибок и «Отменить». Правила приёма — `src/storage-control/dropRules.ts` (Q Hub только чтение, служба этого компьютера не `own`, неизвестные настройки, альбом без `subscriptions`, нехватка места по `disk.free`): отказ возвращает жетон пружиной и ничего не вызывает. Перетаскивание — `src/composables/useStorageDrag.ts` и `src/storage-control/spring.ts` (пружина с порогом в пикселях и сохранением скорости, проекция броска не дальше 140 px, жетон можно поймать в полёте; при `prefers-reduced-motion` без пружины). С клавиатуры: Enter на жетоне открывает меню «Хранить на …». Онлайн этого компьютера берётся из `useLocalNode` через `src/desktop/localLink.ts` (`synced`, а `syncing` только после первого статуса; пауза показывается как «На паузе»), а не из `lastSeen` хаба; то же в списке устройств `DriveDevicesView`. Жетон при посадке заново проверяет правила приёма, а новый drop, пока идёт прошлое изменение, ждёт очереди (одно место, более новый заменяет старый с сообщением).
  - Таблица: закреплённая первая колонка, до 640 px выбор устройства сверху; Q Hub в таблице только показывает состояние. Любое снятие копии сначала проходит `canRelease`: `warn` спрашивает с именами выключенных устройств, `unknown` — «Не удаётся проверить, есть ли другие копии. Всё равно убрать?» и передаёт `{ confirmed: true }`, `last_copy` блокирует вариант с причиной; на этом компьютере снятие недоступно, пока `ownership !== 'own'`.

- **Первый запуск, меню папки, выход (`src/desktop/`)** — всё работает только при `isDesktop()`; в браузере и на Android ничего не рисуется и не загружается.
  - `DesktopShellHost.vue` смонтирован в `App.vue` одним тегом. Показывает: предложение подключить компьютер; тонкую полосу внизу «Синхронизация на этом компьютере остановлена, чтобы защитить файлы» с кнопкой «Открыть Q Control» (при `guard_stop`, если служба не чужая); вопрос «Этот компьютер подключён к другой учётной записи» (при `ownership === 'other'`, со ссылкой на Q Control и кнопкой «Не сейчас», без разрушающих действий); вопрос при выходе; вопрос «Убрать копию?» после выбора пункта меню папки (то же `ReleaseConfirm.vue`, что и в Q Control).
  - `connectOffer.ts` — когда предлагать: приложение, вход выполнен, `accessMode === 'user'` (не ссылка и не пароль на ресурс), страница не из списка тихих (`login`, `register`, `landing*`, `shared-link`, `public-wishlist`, `mcp-authorize`, пути `/s/…`, `/w/…`), состояние `not_connected`, и ещё не показывали для этого аккаунта. Отметка — `localStorage` ключ `qspace.desktop.connectOfferShown.<id аккаунта>`, ставится в момент показа: любое закрытие считается ответом. Без id аккаунта предложение не показывается.
  - `ConnectComputerDialog.vue` — имя компьютера (можно править), папка (`bridge.pickFolder`) с проверкой места `bridge.disk({path})` при каждой смене и ещё раз перед `setup`, три варианта и переключатель автозапуска. «Всё» → `setup` с `mode: 'full'`; «Выбрать папки» → `mode: 'on_demand'`, затем одним `PUT /api/drive/devices/{node_id}/policy` выбранные папки становятся `full` (`applyTargetMode`) и `sync_now`; «Пока ничего» → `mode: 'on_demand'`. Не хватает места (`Всё` или выбранные папки больше свободного) — кнопка выключена и сказано сколько нужно. `setup` вызывается с `allowExisting: false`: непустая папка (`dir_not_empty`, с числом файлов), `busy`, `agent_missing`, `agent_too_old`, `start_failed` и прочие коды получают понятный текст. Пока `setup` идёт, кнопка занята и повторное нажатие игнорируется. Если папки выбрать не удалось после успешного `setup`, компьютер остаётся подключённым и показывается ошибка (папки можно выбрать в Q Control).
  - `DesktopStorageMenuItem.vue` — «Хранить на компьютере» в `ExplorerContextMenu.vue` (одна вставка) и в меню альбома `GallerySidebar.vue` (одна вставка). Сам файл — только «дверь»: тело `DesktopStorageMenuItemBody.vue` подгружается лениво и только в приложении при `VITE_QSPACE_STORAGE_CONTROL_ENABLED=1`. Показывается для папок и альбомов Q Space (строка есть в матрице хранения), не для Яндекс Диска, файлов, домашнего корня и разделов; при `ownership !== 'own'` скрыт; альбом требует `features` со `"subscriptions"` и `supportsSubscriptions` у этого компьютера. Роль `menuitemcheckbox`, класс `.explorer-ctx-item`, `aria-checked` `true`/`false`/`mixed` («Частично»), справа размер; включение при нехватке места — `aria-disabled` с причиной под пунктом. Включение — `setMode(row, этот компьютер, 'full')`; выключение — `on_demand` после `canRelease` (`warn` и `unknown` спрашивают тем же диалогом, `last_copy` отказывает без запроса). У вложенной папки меняется её собственное правило (своя строка матрицы). «Где ещё хранится» открывает `/settings?section=devices&focus=<folder|album>:<id>`.
  - `storageFlow.ts` — работа после выбора пункта: меню закрывается сразу, поэтому модуль сам держит одного потребителя `useStorageControl()` (`holdStorage`), пока идёт запрос или открыт вопрос. Отмены («Отменить» в уведомлении) для этого пути нет: повторное нажатие пункта возвращает прежнее.
  - `logoutIntercept.ts` + `LogoutSyncDialog.vue` — `AccountMenu.vue` в `signOut` одной строкой вызывает `interceptLogout(signOut)`; в приложении при настроенной службе (не `not_connected`, `unavailable`, `agent_*`) вместо выхода открывается вопрос. «Остановить и выйти» — `bridge.logout()`, затем обычный выход; при `service_still_running` (и любой другой ошибке) человек остаётся в аккаунте и видит причину. «Выйти, не останавливая» — только обычный выход. Вне приложения (или без смонтированного хоста) `interceptLogout` возвращает `false` и ничего не меняется.
  - `oauthWindow.ts` + `DashboardYandexDisk.vue` — кнопка подключения Яндекс Диска в приложении открывает страницу авторизации через `window.open(url, '_blank')`, а не уводит само приложение. Кнопка освобождается, когда окно закрыто (опрос `closed` раз в секунду) или через 2 минуты; если оболочка не вернула окно, работает только таймаут. Статус перечитывается (`load(true)`) при возврате фокуса окну приложения. В браузере поведение прежнее (`location.assign`).
  - Правило одной вставки: в `App.vue`, `ExplorerContextMenu.vue`, `GallerySidebar.vue`, `AccountMenu.vue` ровно один импорт и одно использование (`App.vue` ещё добавляет имя в `components`); проверяется `src/desktop/insertions.lint.test.ts`.

---

## 6. Разработка и сборка на Linux

### Системные зависимости (Debian / Ubuntu)
```bash
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libayatana-appindicator3-dev
```

### Команды
- Скрипты фронтенда для оболочки (в `src-tauri/tauri.conf.json` прописаны в `beforeDevCommand` / `beforeBuildCommand`; флаг `VITE_QSPACE_STORAGE_CONTROL_ENABLED=1` включён только в них и не попадает в обычный `npm run build`):
  - `npm run dev:desktop` — `VITE_QSPACE_STORAGE_CONTROL_ENABLED=1 vite`
  - `npm run build:desktop` — `vue-tsc -b && VITE_QSPACE_STORAGE_CONTROL_ENABLED=1 vite build`
- Запуск в режиме разработки (поднимает `npm run dev:desktop` на `http://localhost:5173` и десктопную оболочку):
  ```bash
  npm run desktop:dev
  ```
- Релизная сборка пакета:
  ```bash
  npm run desktop:build
  ```
- Проверка Rust-части и тестов (на ноутбуке с ограниченной памятью использовать `-j 3` и не запускать параллельно с `npm run build`):
  ```bash
  cargo test --manifest-path src-tauri/Cargo.toml -j 3
  cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -j 3 -- -D warnings
  ```
