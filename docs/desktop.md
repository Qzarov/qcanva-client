> Сверено с `feat/t017-desktop-shell` @ ba9cab9 (+ Task 6), 2026-12-21.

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
- **Окно `main` (`src-tauri/src/window.rs`)**:
  - Заголовок `Q Space`, размер `1200×800`, минимум `720×480`, иконка из бандла, URL `index.html`.
  - Закрытие окна уничтожает его (не прячет). Процесс остаётся работать в фоне, так как событие `ExitRequested` с `code == None` перехватывается (`prevent_exit`). Полный выход — через пункт трея «Выйти» (`app.exit(0)`).
  - Запуск с флагом `--hidden` не создаёт окно (только трей). Если создать иконку трея не удалось (нет StatusNotifier host, например GNOME без расширения AppIndicator), оболочка логирует одну строку и принудительно открывает окно даже с `--hidden`, чтобы у пользователя остался доступ к приложению.
- **Единый координатор и трей (`src-tauri/src/tray/mod.rs`)**:
  - Один фоновый поток-координатор владеет единственным `WatchHandle` к сокету `qspace-agent`, обновляет иконку и меню трея (когда трей доступен) и отправляет событие `qspace://agent` окну `main`.
  - Координатор и воркер обновления статуса запускаются независимо от наличия иконки трея, поэтому событие `qspace://agent` работает и без системного трея.
  - После успешного `desktop_setup` и после `desktop_service` координатор получает сообщение на немедленное перечитывание `qspace-agent info --json` (в том числе при активном подключении), чтобы сразу переключиться на новый сокет; при временной ошибке чтения `info` рабочее подключение не разрывается, а опрос повторяется через обычный интервал до первого успешного ответа.
- **Автозапуск**:
  - Автозапуск самой оболочки (с аргументом `--hidden`) управляется через `tauri-plugin-autostart` (`desktop_autostart_get` / `desktop_autostart_set`) и независим от автозапуска службы `qspace-agent`.

---

## 2. Команды Tauri для страницы

Все команды определены в [`src-tauri/src/commands.rs`](../src-tauri/src/commands.rs), выполняются асинхронно вне главного потока UI (`spawn_blocking`) и возвращают `Result<T, AgentError>`. Ошибка сериализуется в JSON вида `{"code": "...", "message": "...", "files"?: number}`.

| Команда | Аргументы | Ответ | Особенности и ограничения |
|---|---|---|---|
| `desktop_info` | `—` | JSON ответа `qspace-agent info --json` + `"shell_version"` | При отсутствии бинарника возвращает ошибку с `code: "agent_missing"` (без паники) |
| `desktop_setup` | `request: SetupRequest` (`hubUrl`, `userToken`, `root`, опц. `name`, `mode`, `allowExisting`, `autostart`) | JSON `SetupResult` | `userToken` передаётся только через stdin и маскируется в `Debug` (`[REDACTED]`), никогда не логируется; тайм-аут 120 с не блокирует другие команды; параллельный второй вызов получает `code: "busy"`; при успехе обновляет пути и переключает координатор на новый сокет |
| `desktop_service` | `action: "start" \| "stop"` | JSON `{"running": bool}` | Запускает/останавливает службу через `qspace-agent service <action> --json`; при успехе просит координатор сразу перечитать `info` |
| `desktop_request` | `cmd: string`, `args?: Record<string, unknown>` | JSON-ответ службы по Unix-сокету | Разрешён только белый список из 12 команд: `status`, `pause`, `resume`, `sync_now`, `fetch`, `evict`, `can_evict`, `policy`, `set_mode`, `folders`, `subscriptions`, `set_subscription`. Остальные отклоняются с `code: "forbidden"`. Ключи `args`, совпадающие с `"cmd"` без учёта регистра, удаляются до подстановки `cmd`. Для `resume` выполняется проверка `safe_resume` и отправляется строго `{"cmd":"resume"}` без дополнительных аргументов: при сработавшей защите от массового удаления команда не отправляется и возвращается `code: "guard_stop"` с текстом причины |
| `desktop_pick_folder` | `default?: string` | `string \| null` | Нативный диалог выбора папки через `tauri-plugin-dialog` (вызывается из Rust); при несуществующем `default` поднимается к ближайшему существующему родителю |
| `desktop_open_folder` | `path?: string` | `null` | Открывает корень синхронизации или папку строго **внутри** него через `tauri-plugin-opener`. Все пути и симлинки канонизируются (`fs::canonicalize`): выход за пределы корня, симлинк наружу и любые файлы отклоняются с `code: "forbidden"` |
| `desktop_autostart_get` | `—` | `boolean` | Текущее состояние автозапуска самой оболочки (`tauri-plugin-autostart`) |
| `desktop_autostart_set` | `enabled: boolean` | `boolean` | Включает или отключает автозапуск оболочки (с флагом `--hidden`) и возвращает итоговое состояние |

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
- Все 8 команд объявлены в [`src-tauri/build.rs`](../src-tauri/build.rs) через `tauri_build::Attributes::app_manifest(AppManifest::new().commands(&[...]))`.
- Файл [`src-tauri/capabilities/main.json`](../src-tauri/capabilities/main.json) выдаёт права **только** окну `["main"]` и **только** локальному источнику (`"local": true`, без секции `remote` и без `*`):
  - `core:event:allow-listen`, `core:event:allow-unlisten`;
  - 8 разрешений `allow-desktop-*`.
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
- **`on_download`**: файлы, скачиваемые страницей через `<a download>`, сохраняются в каталог загрузок пользователя (`app.path().download_dir()`) с очисткой имени (`sanitize_download_name`: отделение пути по `/` и `\`, удаление управляющих символов и ведущих точек, ограничение 200 байт по границе UTF-8 с сохранением расширения), подбором уникального имени `имя (2).ext` с учётом битых симлинков (`symlink_metadata`) и отказом от загрузки (`false`), если каталог загрузок недоступен.

---

## 5. Разработка и сборка на Linux

### Системные зависимости (Debian / Ubuntu)
```bash
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libayatana-appindicator3-dev
```

### Команды
- Запуск в режиме разработки (поднимает `npm run dev` на `http://localhost:5173` и десктопную оболочку):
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
