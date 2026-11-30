# Техническая спецификация архитектуры (AgyWarp)

> Статус: **Готова к ревью перед планом реализации**
> Дата: 2026-11-29
> Предыдущие документы:
> - [vision-and-stack.md](vision-and-stack.md) — стек (Tauri v2 + Rust + TS + WebGL `xterm.js`)
> - [architecture-and-subsystems.md](architecture-and-subsystems.md) — модули и гибридный Prompt Bar
> - [projects-and-sessions.md](projects-and-sessions.md) — проекты, гибернация, хранилище сессий
> - [context-window-and-lifecycle.md](context-window-and-lifecycle.md) — контекстное окно и `/compact`
> - [design/ui-layout-and-design.md](design/ui-layout-and-design.md) — дизайн, темы, прототип ([design/prototype/index.html](design/prototype/index.html))
> - [engineering-standards-and-layers.md](engineering-standards-and-layers.md) — строгие слои (Ports & Adapters), Rust `trait`s, `config.yaml`, стандарты кода и зеркальные тесты

---

## 1. Стек и структура репозитория

- **Desktop / Core**: **Tauri v2** (Rust): `portable-pty`, `rusqlite` (bundled SQLite), `serde`, `tokio`, `sysinfo` (RAM процессов).
- **Frontend UI**: **React 19 + TypeScript + Vite + CSS Variables** (прямой перенос тем и стилей из прототипа) + **`@xterm/xterm`** + `@xterm/addon-webgl` + `@xterm/addon-fit` + `lucide-react` (минималистичные монохромные SVG-иконки).
- **Тестирование и AI-feedback**: `cargo test` (Rust unit-тесты), Vitest (TS логика), Playwright (UI-проверка и скриншоты в dev-режиме с моком Tauri IPC), встроенный dev `Element Picker`.

```text
ai-app/
├── docs/                       # Вся проектная документация и прототип
├── src-tauri/                  # Тонкое Rust-ядро
│   └── src/
│       ├── main.rs             # Инициализация Tauri, регистрация команд
│       ├── db.rs               # SQLite: projects, sessions, snapshots, settings
│       ├── pty_manager.rs      # Спавн/ресайз/запись/убийство PTY, стрим вывода
│       ├── adapters/           # Изолированные адаптеры под разные CLI
│       │   ├── mod.rs          # Trait AgentAdapter
│       │   ├── agy.rs          # agy --resume, brain/<uuid>, agy mcp/conversations
│       │   ├── claude.rs       # claude --resume, ~/.claude/projects/
│       │   ├── qwen.rs         # qwen CLI
│       │   └── shell.rs        # zsh / bash
│       ├── fs_ops.rs           # Дерево файлов проекта + чтение/правка/удаление Brain
│       ├── git_ops.rs          # Ветки, история коммитов, checkout, создание ветки
│       └── config_ops.rs       # Чтение/запись Rules, MCP, Skills
└── src/                        # Frontend (React + TypeScript)
    ├── api/tauri.ts            # Типизированная обёртка над invoke + dev-моки для браузера
    ├── store/                  # Состояние (Zustand): projects, sessions, layout, theme
    ├── components/
    │   ├── TopBar/             # Вкладки проектов, выбор темы, Git-pill, Picker
    │   ├── Sessions/           # Сайдбар сессий, 2px цветовая полоска, сон/пробуждение
    │   ├── Explorer/           # Project ↔ Brain/Scratch, контекстное меню, ⌥+клик
    │   ├── Terminal/           # xterm.js (WebGL), AutoCopy, SleepBanner, PromptBar
    │   ├── Preview/            # Правая панель просмотра файла (Rendered / Raw)
    │   ├── GitDrawer/          # Нижняя панель веток и коммитов
    │   └── ConfigPanel/        # Правая панель: Rules, MCP, Skills, Session Settings
    └── styles/themes.css       # 5 неоновых тем (CSS custom properties)
```

---

## 2. Схема данных (SQLite — `db.rs`)

Хранится локально в `~/Library/Application Support/agywarp/state.db` (или эквивалент на Linux/Windows).

- **`projects`**:
  `id`, `name`, `path` (unique), `default_agent`, `sort_order`, `created_at`
- **`sessions`**:
  `id`, `project_id`, `name`, `agent_type` (`agy | claude | qwen | zsh`), `external_uuid` (UUID агента для `--resume`), `status` (`active | sleeping`), `tag_color` (`null | green | red | amber | cyan | purple`), `pinned` (bool), `model`, `effort`, `mode`, `extra_args_json`, `last_active_at`, `created_at`
- **`session_snapshots`**:
  `session_id` (PK), `scrollback_text` (последние N КБ терминального вывода перед усыплением), `updated_at`
- **`app_settings`**:
  `key`, `value_json` (`theme`, `auto_sleep_minutes`, `copy_on_select`, `panel_widths`)

---

## 3. Адаптеры CLI (`adapters/mod.rs`)

Каждый CLI инкапсулирован за единым Rust-трейтом `AgentAdapter`:

- `spawn_command(project_path, session_config) -> CommandSpec` — стартовая команда новой сессии.
- `resume_command(project_path, external_uuid, session_config) -> CommandSpec` — команда пробуждения:
  - `agy`: `agy --resume <uuid> [--model ...] [--effort ...] [--mode ...]`
  - `claude`: `claude --resume <uuid>`
  - `zsh`: `$SHELL -l`
- `detect_uuid(project_path, started_at) -> Option<String>` — автоматическое определение UUID свежесозданной сессии (для `agy` — по новейшей папке в `~/.gemini/antigravity-cli/brain/` или `agy conversations list`; для `claude` — по `~/.claude/projects/`).
- `session_storage_dir(external_uuid) -> Option<PathBuf>` — путь к хранилищу сессии (`~/.gemini/antigravity-cli/brain/<uuid>/` для `agy`), чтобы File Explorer мог показывать вкладку **Brain / Scratch**.
- `disk_usage_bytes(external_uuid) -> u64` — размер сессии на диске.

---

## 4. Потоки данных и IPC (Tauri Commands & Events)

### PTY и Терминал
- `pty_spawn(session_id, cols, rows)` → запускает PTY в рабочей папке проекта, сохраняет handle в `PtyManager` (`HashMap<SessionId, PtyHandle>`). Фоновый поток читает stdout PTY и шлёт Tauri Event `pty:output:{session_id}` чанками в `xterm.js`.
- `pty_write(session_id, data)` → пишет ввод (из `xterm.js` или Prompt Bar) в stdin PTY.
- `pty_resize(session_id, cols, rows)` → меняет размер PTY (`FitAddon` с debounce 40 мс).
- `pty_sleep(session_id, scrollback_snapshot)` → сохраняет снимок экрана в `session_snapshots`, аккуратно завершает PTY-процесс (`SIGTERM`, затем `SIGKILL` при таймауте), переводит сессию в `sleeping` (0 МБ RAM).
- `pty_wake(session_id, cols, rows)` → вызывает `adapter.resume_command(...)` и поднимает PTY с восстановленным контекстом.

### Авто-сон и мониторинг ресурсов
- Фоновый таймер в UI/Rust раз в 30 сек проверяет активные сессии: если нет ввода и нет нового вывода PTY дольше `auto_sleep_minutes` (по умолчанию 20 мин) — автоматически вызывает `pty_sleep`.
- Раз в 5 сек Rust через `sysinfo` отдаёт актуальный RAM (МБ) по каждому живому PID PTY + дерево его дочерних процессов.

### Вставка картинок
- При `Cmd+V` изображения в Prompt Bar фронтенд передаёт PNG-байты в `save_clipboard_image(project_id, session_id, bytes)` → Rust сохраняет файл в системную временную папку сессии (или `.user_uploaded/`) и возвращает абсолютный путь, который прикрепляется чипом в Prompt Bar и отправляется в stdin агента.

---

## 5. Обработка ошибок и граничные случаи

- **CLI не установлен в PATH**: проверка при запуске (`which agy` / `which claude`) + чёткое сообщение в терминале с подсказкой, вместо падения окна.
- **UUID не найден при пробуждении**: если файл сессии на диске был удалён вручную, адаптер сообщает об этом и предлагает запустить новую сессию с подстановкой сохранённого скроллбека как контекста.
- **Падение PTY-процесса**: событие `pty:exit:{session_id}` с кодом выхода, кнопка быстрого перезапуска.
- **Безопасность удаления в Brain / Scratch**: удаление файла разрешено **только** внутри валидированного пути `session_storage_dir` (защита от path traversal) и с подтверждением для системных файлов (`transcript.jsonl`).

---

## 6. Поэтапная реализация (Phases)

### Фаза 1 — MVP (Рабочая база на каждый день)
1. Инициализация Tauri v2 + React/TS/Vite + 5 неоновых тем + SVG-иконки + раскладка из прототипа.
2. SQLite-хранилище (`projects`, `sessions`, `session_snapshots`, `app_settings`).
3. `PtyManager` (`portable-pty`) + `xterm.js` (WebGL + AutoCopy) + гибридный `PromptBar` (редактирование мышкой, `Cmd+V` картинок, `/compact`).
4. Адаптеры `agy` и `zsh` + гибернация («Сон / Пробуждение» вручную и по таймеру) + мониторинг RAM/Disk + 2px цветовая маркировка сессий.

### Фаза 2 — Workspace-панели
5. File Explorer (`Project` ↔ `Brain / Scratch`) с контекстным меню, `Option+Click` просмотрщиком справа (`Rendered` / `Raw`) и модальным редактором/удалением файлов Brain.
6. Нижняя Git-панель: список веток, граф/история коммитов, `checkout`, создание новой ветки.

### Фаза 3 — Конфигурация агента и мульти-CLI
7. Правая панель: Rules & Память (чекбоксы по пунктам), MCP-серверы (`agy mcp`), Skills & Plugins, настройки сессии (`--model`, `--effort`, `--mode`, сжатие диска `agy conversations compact`).
8. Полные адаптеры для `claude`, `qwen`, `codex` + фича `Handoff` (передача резюме между агентами).
