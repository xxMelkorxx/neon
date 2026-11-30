# Инженерные стандарты, слоистая архитектура и конфигурация

> Статус: **Зафиксировано (правила продублированы в [AGENTS.md](../AGENTS.md) и [.agents/rules/engineering-standards.md](../.agents/rules/engineering-standards.md))**

## 1. Интерфейсы в Rust и строгая слоистая архитектура (Ports & Adapters)

В Rust роль интерфейсов выполняют **`trait` (трейты)** — строгие контракты без привязки к реализации. В TypeScript — `interface`.

Зависимости направлены **строго в одну сторону**:
`presentation → application → domain ← infrastructure`

```text
src-tauri/
├── src/
│   ├── domain/                  # Ядро: ничего не знает о SQLite, PTY, Jira, Tauri
│   │   ├── models/              # Project, Session, Branch, Issue, Snapshot
│   │   ├── enums/               # AgentType, SessionStatus, TagColor, ThemeId
│   │   ├── errors.rs            # Типизированные доменные ошибки
│   │   └── ports/               # ИНТЕРФЕЙСЫ (Rust traits)
│   │       ├── repository.rs    # ProjectRepository, SessionRepository, SettingsRepository
│   │       ├── pty.rs           # PtyProvider
│   │       ├── agent.rs         # AgentAdapter (agy, claude, qwen, zsh)
│   │       ├── filesystem.rs    # FileSystemProvider
│   │       ├── git.rs           # GitProvider
│   │       └── issue_tracker.rs # IssueTrackerProvider (универсальный порт под Jira/Linear/GitHub)
│   ├── application/             # Бизнес-логика (Use Cases), работает ТОЛЬКО через ports/
│   │   ├── project_service.rs
│   │   ├── session_service.rs   # Создание, сон/пробуждение, авто-сон
│   │   ├── workspace_service.rs # Файлы проекта/Brain и Git
│   │   └── issue_service.rs     # Создание сессии с подготовленным промптом из задачи трекера
│   ├── infrastructure/          # Конкретные реализации трейтов из domain/ports/
│   │   ├── persistence/sqlite/  # SqliteProjectRepo, SqliteSessionRepo (реализуют repository.rs)
│   │   ├── pty/portable.rs      # Реализация PtyProvider на portable-pty
│   │   ├── adapters/            # agy.rs, claude.rs, qwen.rs, shell.rs
│   │   ├── git/cli_git.rs       # Реализация GitProvider
│   │   ├── fs/local_fs.rs       # Реализация FileSystemProvider
│   │   └── integrations/        # В будущем: jira.rs, linear.rs (реализуют IssueTrackerProvider)
│   ├── presentation/            # Тонкий слой Tauri IPC commands + DTO
│   ├── config/                  # Загрузка, дефолты и валидация config.yaml
│   └── utils/                   # Чистые независимые хелперы
└── tests/                       # ЗЕРКАЛО структуры src/
    ├── domain/
    ├── application/             # Тесты сервисов с моками ports/ (без реального SQLite!)
    ├── infrastructure/
    └── utils/
```

Аналогичная слоистость и зеркало тестов применяются на фронтенде (`src/` ↔ `tests/`).

### Пример расширяемости (интеграция с Jira)
Интерфейс `IssueTrackerProvider` в `domain/ports/issue_tracker.rs` описывает только универсальные методы (`list_issues`, `get_issue`, `build_context_prompt`).
Сервис `IssueSessionService` в `application/` умеет по любой задаче создать сессию и передать подготовленный промпт агенту. Подключение Jira сводится к написанию одного файла `infrastructure/integrations/jira.rs`, реализующего `IssueTrackerProvider`, без правки ядра и UI.

---

## 2. Конфигурация приложения (`config.yaml`)

Используется **YAML** с логической группировкой по блокам (парсится в строгие Rust-структуры с дефолтами и валидацией, без хардкода в коде):

```yaml
app:
  theme: neon_teal
  auto_cleanup_sessions: false

terminal:
  font_family: "JetBrains Mono"
  font_size: 13
  copy_on_select: true
  scrollback_lines: 10000
  resize_debounce_ms: 40

sessions:
  default_agent: agy
  auto_sleep_minutes: 20
  idle_check_interval_sec: 30
  snapshot_max_kb: 128

agents:
  agy:
    binary: agy
    default_model: "Gemini 4 Neon"
    default_effort: medium
    default_mode: auto
  claude:
    binary: claude
  qwen:
    binary: qwen

integrations:
  issue_tracker:
    enabled: false
    provider: jira
    prompt_template: "Review issue {{key}}: {{title}}\n\n{{description}}"
```

---

## 3. Стандарты кода (краткая сводка)

- **Язык**: весь код, идентификаторы, docstrings, комментарии и логи — **строго на английском** (без кириллицы). Документация в `docs/` — **на русском**.
- **Комментарии и docstrings**: inline-комментарии по минимуму; у публичных функций/методов/трейтов — лаконичный docstring с `Args` / `Returns` / `Errors`.
- **Без хардкода**: все константы, статусы, лимиты и ключи — в `enum`, модули констант или `config.yaml`.
- **DRY и `utils/`**: повторяющаяся логика выносится в приватные хелперы модуля; чистые независимые утилиты — в `utils/`.
- **Зеркальные тесты**: структура `tests/` в точности повторяет структуру `src/`.
