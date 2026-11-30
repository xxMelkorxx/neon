# AgyWarp Phase 1 (MVP) — План реализации

> **Для агентов-исполнителей:** Рекомендуемый скилл для выполнения — `subagent-driven-development` или `executing-plans`. Каждый шаг отмечается чекбоксом (`- [ ]`). Строго соблюдать правила из `AGENTS.md` и `.agents/rules/engineering-standards.md` (слоистость `presentation -> application -> domain <- infrastructure`, английский язык в коде, docstrings с `Args`/`Returns`/`Errors`, без хардкода, зеркальные тесты).

**Goal:** Собрать рабочий десктопный MVP **AgyWarp** на Tauri v2 с управлением проектами и сессиями, реальным WebGL-терминалом (`xterm.js` + `portable-pty`), гибридным `PromptBar`, гибернацией сессий (`agy --resume` + `zsh`), 5 неоновыми темами, минималистичными SVG-иконками и 2px цветовой маркировкой сессий.

**Architecture:** Строгая гексагональная слоистая архитектура (Ports & Adapters) на бэкенде (Rust `domain/ports/` трейты → `application/` сервисы → `infrastructure/` SQLite, `portable-pty`, адаптеры `agy`/`zsh`, `sysinfo` → `presentation/` тонкие Tauri IPC команды) и аналогичное разделение на фронтенде (React + TypeScript + Zustand + `xterm.js` с dev-моками IPC для браузерной отладки). Конфигурация вынесена в сгруппированный `config.yaml`.

**Tech Stack:** Tauri v2, Rust (`portable-pty`, `rusqlite`, `serde`, `serde_yml`, `sysinfo`, `thiserror`, `uuid`, `chrono`), React 19, TypeScript, Vite, Zustand, `@xterm/xterm`, `@xterm/addon-webgl`, `@xterm/addon-fit`, `lucide-react`, Vitest.

---

## Карта файлов (Фаза 1)

### Бэкенд (`src-tauri/`)
- `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/build.rs`
- `src-tauri/src/lib.rs`, `src-tauri/src/main.rs` — DI-сборка и запуск Tauri
- `src-tauri/src/domain/enums.rs` — `AgentType`, `SessionStatus`, `SessionTagColor`, `ThemeId`, `EffortLevel`, `AgentMode`
- `src-tauri/src/domain/errors.rs` — `DomainError`
- `src-tauri/src/domain/models.rs` — `Project`, `Session`, `SessionSnapshot`, `CommandSpec`, `ProcessMetrics`
- `src-tauri/src/domain/ports/{repository.rs, pty.rs, agent.rs, monitor.rs, mod.rs}` — абстрактные трейты
- `src-tauri/src/config/{schema.rs, loader.rs, mod.rs}` — `AppConfig` и загрузка `config.yaml`
- `src-tauri/src/utils/path.rs` — чистые утилиты путей и валидации
- `src-tauri/src/application/{project_service.rs, session_service.rs, mod.rs}` — бизнес-логика поверх `domain/ports/`
- `src-tauri/src/infrastructure/persistence/sqlite/{connection.rs, project_repo.rs, session_repo.rs, mod.rs}`
- `src-tauri/src/infrastructure/pty/portable.rs` — `PortablePtyProvider`
- `src-tauri/src/infrastructure/adapters/{agy.rs, shell.rs, registry.rs, mod.rs}`
- `src-tauri/src/infrastructure/monitor/sysinfo_monitor.rs`
- `src-tauri/src/presentation/{dto.rs, commands.rs, state.rs, mod.rs}`
- `src-tauri/tests/{domain/, config/, application/, infrastructure/, utils/}` — зеркало `src-tauri/src/`

### Фронтенд (`src/` + `tests/`)
- `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`, `config.default.yaml`
- `src/domain/{enums.ts, models.ts, ports.ts}`
- `src/utils/tokens.ts` — оценка токенов и форматирование размеров
- `src/infrastructure/{tauri_client.ts, mock_client.ts}` — реализации `BackendClient`
- `src/application/useAppStore.ts` — Zustand store (проекты, сессии, темы, гибернация, UI-состояние)
- `src/styles/themes.css` — 5 неоновых тем + базовые стили из прототипа
- `src/presentation/components/{TopBar.tsx, ToolRails.tsx, SessionsPanel.tsx, TerminalPane.tsx, PromptBar.tsx, StatusBar.tsx, DevPicker.tsx}`
- `tests/utils/tokens.test.ts`, `tests/application/useAppStore.test.ts` — зеркало `src/`

---

## Задачи

### Task 1: Инициализация Git и скелета проекта Tauri v2 + React/TS/Vite

**Files:**
- Create: `.gitignore`, `config.default.yaml`, `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`
- Create: `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/build.rs`

- [ ] **Step 1: Инициализировать git и создать `.gitignore`**

```bash
git init
```

Создать `.gitignore` с исключениями для `node_modules/`, `dist/`, `src-tauri/target/`, `.DS_Store`, `*.db`, `*.db-wal`, `*.db-shm`.

- [ ] **Step 2: Создать `config.default.yaml` с группировкой по блокам**

```yaml
app:
  theme: neon_teal
  auto_cleanup_sessions: false

terminal:
  font_family: "JetBrains Mono, SF Mono, Menlo, monospace"
  font_size: 13
  copy_on_select: true
  scrollback_lines: 10000
  resize_debounce_ms: 40

sessions:
  default_agent: agy
  auto_sleep_minutes: 20
  idle_check_interval_sec: 30
  snapshot_max_bytes: 131072

agents:
  agy:
    binary: agy
    default_model: "Gemini 4 Neon"
    default_effort: medium
    default_mode: auto
  zsh:
    binary: /bin/zsh
```

- [ ] **Step 3: Создать `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html` и установить зависимости**

Установить:
- runtime: `react`, `react-dom`, `zustand`, `@tauri-apps/api`, `@xterm/xterm`, `@xterm/addon-webgl`, `@xterm/addon-fit`, `lucide-react`
- dev: `typescript`, `vite`, `@vitejs/plugin-react`, `@tauri-apps/cli`, `vitest`, `@types/react`, `@types/react-dom`

Run: `npm install`
Expected: `node_modules/` создан без ошибок.

- [ ] **Step 4: Создать `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/build.rs`**

В `Cargo.toml` подключить: `tauri = "2"`, `serde = { version = "1", features = ["derive"] }`, `serde_json = "1"`, `serde_yml = "0.0.12"`, `portable-pty = "0.8"`, `rusqlite = { version = "0.32", features = ["bundled"] }`, `sysinfo = "0.32"`, `thiserror = "2"`, `uuid = { version = "1", features = ["v4"] }`, `chrono = { version = "0.4", features = ["serde"] }`, `dirs = "5"`.

- [ ] **Step 5: Сделать первый коммит скелета**

```bash
git add .gitignore config.default.yaml package.json tsconfig.json vite.config.ts vitest.config.ts index.html src-tauri/Cargo.toml src-tauri/tauri.conf.json src-tauri/build.rs AGENTS.md .agents docs
git commit -m "chore: initialize Tauri v2 project scaffold and engineering docs"
```

---

### Task 2: Rust `domain/` слой (Enums, Models, Errors, Ports) + зеркальные тесты

**Files:**
- Create: `src-tauri/src/domain/{mod.rs, enums.rs, errors.rs, models.rs}`
- Create: `src-tauri/src/domain/ports/{mod.rs, repository.rs, pty.rs, agent.rs, monitor.rs}`
- Test: `src-tauri/tests/domain/enums_test.rs`

- [ ] **Step 1: Описать `domain/enums.rs` и `domain/errors.rs` без хардкода**

Все статусы и типы (`AgentType`, `SessionStatus`, `SessionTagColor`, `ThemeId`, `EffortLevel`, `AgentMode`) — строго через `enum` с `Serialize`/`Deserialize` и методами `as_str()`/`FromStr`. `DomainError` — через `thiserror::Error` (никаких утечек `rusqlite::Error` или `std::io::Error` напрямую в сигнатуры домена).

- [ ] **Step 2: Описать `domain/models.rs` и `domain/ports/` трейты**

Определить чистые трейты с краткими docstrings (`Args` / `Returns` / `Errors`):
- `ProjectRepository`: `create`, `list`, `get_by_id`, `delete`
- `SessionRepository`: `create`, `list_by_project`, `get_by_id`, `update`, `delete`, `save_snapshot`, `get_snapshot`
- `PtyProvider`: `spawn(session_id, cmd, cols, rows, on_output, on_exit)`, `write(session_id, data)`, `resize(session_id, cols, rows)`, `kill(session_id)`, `get_pid(session_id)`
- `AgentAdapter`: `agent_type()`, `build_spawn_command()`, `build_resume_command()`, `detect_external_uuid()`, `session_storage_dir()`, `disk_usage_bytes()`
- `ResourceMonitor`: `process_tree_memory_mb(pid)`

- [ ] **Step 3: Написать зеркальный тест `src-tauri/tests/domain/enums_test.rs`**

Проверить round-trip сериализацию/парсинг всех `enum` и обработку неизвестных значений через `DomainError`.

- [ ] **Step 4: Запустить `cargo test`**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add src-tauri/src/domain src-tauri/tests/domain
git commit -m "feat(domain): define core models, enums, errors, and port traits"
```

---

### Task 3: Rust `config/` слой (YAML-конфиг с группировкой) + `utils/`

**Files:**
- Create: `src-tauri/src/config/{mod.rs, schema.rs, loader.rs}`
- Create: `src-tauri/src/utils/{mod.rs, path.rs}`
- Test: `src-tauri/tests/config/loader_test.rs`, `src-tauri/tests/utils/path_test.rs`

- [ ] **Step 1: Написать падающие тесты `loader_test.rs` и `path_test.rs`**

Проверить загрузку валидного сгруппированного YAML, fallback на дефолтные значения при отсутствии необязательных полей, ошибку при невалидных лимитах (`auto_sleep_minutes == 0`) и защиту от path traversal в `utils/path.rs`.

- [ ] **Step 2: Реализовать `config/schema.rs`, `config/loader.rs` и `utils/path.rs`**

Типизированные структуры `AppConfig { app, terminal, sessions, agents }` с `#[serde(default)]` и методом `validate() -> Result<(), DomainError>`.

- [ ] **Step 3: Прогнать тесты**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: PASS.

- [ ] **Step 4: Коммит**

```bash
git add src-tauri/src/config src-tauri/src/utils src-tauri/tests/config src-tauri/tests/utils
git commit -m "feat(config): add grouped YAML config loader and path utils"
```

---

### Task 4: Rust `infrastructure/persistence/sqlite/` (реализация репозиториев)

**Files:**
- Create: `src-tauri/src/infrastructure/mod.rs`
- Create: `src-tauri/src/infrastructure/persistence/{mod.rs, sqlite/mod.rs, sqlite/connection.rs, sqlite/project_repo.rs, sqlite/session_repo.rs}`
- Test: `src-tauri/tests/infrastructure/sqlite_repo_test.rs`

- [ ] **Step 1: Написать падающие интеграционные тесты на in-memory SQLite (`Connection::open_in_memory()`)**

Проверить CRUD проектов, CRUD сессий, сохранение и чтение `SessionSnapshot`, обновление `tag_color` / `pinned` / `status` / `external_uuid`.

- [ ] **Step 2: Реализовать схему таблиц в `connection.rs` (`projects`, `sessions`, `session_snapshots`) и реализации трейтов `ProjectRepository` / `SessionRepository`**

Все SQL-запросы используют константы и маппятся в `DomainError::Persistence(...)`.

- [ ] **Step 3: Прогнать тесты**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: PASS.

- [ ] **Step 4: Коммит**

```bash
git add src-tauri/src/infrastructure/persistence src-tauri/tests/infrastructure
git commit -m "feat(sqlite): implement ProjectRepository and SessionRepository"
```

---

### Task 5: Rust `infrastructure/` — PTY (`portable-pty`), Адаптеры (`agy`, `zsh`) и `sysinfo`

**Files:**
- Create: `src-tauri/src/infrastructure/pty/{mod.rs, portable.rs}`
- Create: `src-tauri/src/infrastructure/adapters/{mod.rs, agy.rs, shell.rs, registry.rs}`
- Create: `src-tauri/src/infrastructure/monitor/{mod.rs, sysinfo_monitor.rs}`
- Test: `src-tauri/tests/infrastructure/adapters_test.rs`

- [ ] **Step 1: Написать тесты для `AgyAdapter` и `ShellAdapter`**

Проверить генерацию `CommandSpec` для `spawn` и `resume` (`agy --resume <uuid> --model ... --effort ... --mode ...`), разрешение `session_storage_dir` (`brain/<uuid>`).

- [ ] **Step 2: Реализовать `AgyAdapter`, `ShellAdapter`, `AdapterRegistry`**

- [ ] **Step 3: Реализовать `PortablePtyProvider` и `SysinfoMonitor`**

`PortablePtyProvider` хранит активные PTY в `Arc<Mutex<HashMap<String, ActivePty>>>`, читает stdout в фоновом потоке и вызывает callback `on_output`, поддерживает `write`, `resize`, `kill`, `get_pid`.

- [ ] **Step 4: Прогнать тесты**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: PASS.

- [ ] **Step 5: Коммит**

```bash
git add src-tauri/src/infrastructure/pty src-tauri/src/infrastructure/adapters src-tauri/src/infrastructure/monitor src-tauri/tests/infrastructure
git commit -m "feat(infra): add portable-pty provider, agy/shell adapters, and RAM monitor"
```

---

### Task 6: Rust `application/` сервисы (`ProjectService`, `SessionService`) с мок-тестами

**Files:**
- Create: `src-tauri/src/application/{mod.rs, project_service.rs, session_service.rs}`
- Test: `src-tauri/tests/application/session_service_test.rs`

- [ ] **Step 1: Написать падающие unit-тесты `session_service_test.rs` с моками `domain/ports/` (без реального SQLite и PTY)**

Проверить сценарии:
- создание сессии → статус `Active`, вызов `pty.spawn`;
- усыпление (`sleep_session`) → сохранение снимка в `SessionRepository`, вызов `pty.kill`, смена статуса на `Sleeping`;
- пробуждение (`wake_session`) → вызов `adapter.build_resume_command` (если есть `external_uuid`) и `pty.spawn`, смена статуса на `Active`;
- смена цвета полоски (`set_tag_color`) и закрепление (`set_pinned`);
- авто-сон неактивных сессий старше `auto_sleep_minutes`.

- [ ] **Step 2: Реализовать `ProjectService` и `SessionService`**

Зависят **только** от `Arc<dyn Trait>` из `domain/ports/` и `AppConfig`. Также включить метод `save_clipboard_image` для вставки картинок в Prompt Bar.

- [ ] **Step 3: Прогнать тесты**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: PASS.

- [ ] **Step 4: Коммит**

```bash
git add src-tauri/src/application src-tauri/tests/application
git commit -m "feat(application): implement ProjectService and SessionService with hibernation"
```

---

### Task 7: Rust `presentation/` (тонкие Tauri IPC команды) и DI в `lib.rs`/`main.rs`

**Files:**
- Create: `src-tauri/src/presentation/{mod.rs, dto.rs, state.rs, commands.rs}`
- Create: `src-tauri/src/{lib.rs, main.rs}`

- [ ] **Step 1: Описать `AppState` (DI-контейнер) и тонкие Tauri-команды в `commands.rs`**

Команды: `get_config`, `list_projects`, `add_project`, `delete_project`, `list_sessions`, `create_session`, `sleep_session`, `wake_session`, `pty_write`, `pty_resize`, `update_session_meta`, `get_session_snapshot`, `get_runtime_metrics`, `save_clipboard_image`.
События Tauri: `pty:output`, `pty:exit`.

- [ ] **Step 2: Собрать DI-проводку в `lib.rs` и точку входа `main.rs`**

- [ ] **Step 3: Проверить компиляцию Rust-бэкенда**

Run: `cargo check --manifest-path src-tauri/Cargo.toml && cargo test --manifest-path src-tauri/Cargo.toml`
Expected: Компиляция без ошибок, все тесты PASS.

- [ ] **Step 4: Коммит**

```bash
git add src-tauri/src/presentation src-tauri/src/lib.rs src-tauri/src/main.rs
git commit -m "feat(presentation): wire Tauri IPC commands and dependency injection"
```

---

### Task 8: Фронтенд — слои `domain/`, `utils/`, `infrastructure/` (IPC + browser mock), `application/` store, `styles/themes.css`

**Files:**
- Create: `src/domain/{enums.ts, models.ts, ports.ts}`
- Create: `src/utils/tokens.ts`
- Create: `src/infrastructure/{tauri_client.ts, mock_client.ts, client_factory.ts}`
- Create: `src/application/useAppStore.ts`
- Create: `src/styles/themes.css`
- Test: `tests/utils/tokens.test.ts`, `tests/application/useAppStore.test.ts`

- [ ] **Step 1: Написать падающие Vitest-тесты для `utils/tokens.ts` и `useAppStore.ts` (с `MockBackendClient`)**

- [ ] **Step 2: Реализовать `domain/`, `utils/tokens.ts`, `tauri_client.ts`, `mock_client.ts`, `useAppStore.ts` и `styles/themes.css`**

`client_factory.ts` автоматически выбирает `TauriBackendClient` внутри Tauri и `MockBackendClient` в обычном браузере (Vite dev-server) — это обеспечивает мгновенную UI-отладку и Playwright-тестирование!

- [ ] **Step 3: Прогнать Vitest**

Run: `npm test`
Expected: PASS.

- [ ] **Step 4: Коммит**

```bash
git add src/domain src/utils src/infrastructure src/application src/styles tests
git commit -m "feat(frontend-core): add layered TS domain, IPC client with dev mock, store, and 5 neon themes"
```

---

### Task 9: Фронтенд `presentation/` — UI компоненты Фазы 1 (из утверждённого прототипа)

**Files:**
- Create: `src/presentation/components/{TopBar.tsx, ToolRails.tsx, SessionsPanel.tsx, TerminalPane.tsx, PromptBar.tsx, StatusBar.tsx, DevPicker.tsx}`
- Create: `src/App.tsx`, `src/main.tsx`

- [ ] **Step 1: Перенести UI-компоненты с `lucide-react` SVG-иконками и 5 темами**

- `TopBar`: вкладки проектов, `+ Проект`, селектор 5 неоновых тем, кнопка `DevPicker` (только в `import.meta.env.DEV`).
- `SessionsPanel`: поиск, `+`, группировка Активные / Спящие, 2px цветная полоска снизу карточки, контекстное меню палитры цветов, сон/пробуждение, pin, отображение RAM/Disk.
- `TerminalPane`: реальный `@xterm/xterm` + `@xterm/addon-webgl` + `@xterm/addon-fit` (debounce 40 мс), AutoCopy при выделении, `SleepBanner` с просмотром сохранённого скроллбека и кнопкой пробуждения.
- `PromptBar`: сворачиваемый моноширинный ввод (выделение/удаление мышкой, `Cmd+Z`, `Cmd+V` вставка картинок через `save_clipboard_image`, оценка токенов, кнопка `/compact`, авто-пробуждение спящей сессии при отправке).
- `StatusBar`: активный агент/модель/режим, суммарный Active RAM и Disk, авто-сон.

- [ ] **Step 2: Проверить сборку TypeScript + Vite**

Run: `npm run build`
Expected: Сборка проходит с 0 ошибок TS и Vite.

- [ ] **Step 3: Коммит**

```bash
git add src/presentation src/App.tsx src/main.tsx
git commit -m "feat(ui): implement Phase 1 MVP workspace with WebGL xterm.js and hybrid PromptBar"
```

---

### Task 10: Финальная верификация Фазы 1 (MVP)

- [ ] **Step 1: Прогнать все Rust и Frontend тесты**

Run: `cargo test --manifest-path src-tauri/Cargo.toml && npm test`
Expected: Все тесты PASS.

- [ ] **Step 2: Проверить полную сборку фронтенда и Rust**

Run: `npm run build && cargo check --manifest-path src-tauri/Cargo.toml`
Expected: 0 ошибок.

- [ ] **Step 3: Проверить запуск в Tauri dev-режиме**

Run: `npm run tauri dev`
Expected: Нативное окно macOS открывается с неоновой темой, запускается `agy` / `zsh` в реальном WebGL-терминале, работает сон/пробуждение сессии, AutoCopy, PromptBar и переключение тем.
