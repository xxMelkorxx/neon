# AgyWarp — Engineering & Architecture Rules

These rules apply to all code in this repository (Rust backend in `src-tauri/` and TypeScript/React frontend in `src/`).

## 1. Strict Layered Architecture (Ports & Adapters)
Every subsystem must follow strict dependency direction:
`presentation -> application -> domain <- infrastructure`

- **`domain/`**: Pure entities, value objects, enums, domain errors, and abstract interfaces (**Rust `trait` / TS `interface`**). Must NEVER import from `application/`, `infrastructure/`, or `presentation/`.
  - Persistence, PTY, filesystem, Git, CLI agents, and external trackers (e.g., Jira/Linear via `IssueTrackerProvider`) MUST be abstracted behind interfaces in `domain/ports/`.
- **`application/`**: Use-case services orchestrating domain logic exclusively through `domain/ports/` traits/interfaces.
- **`infrastructure/`**: Concrete implementations of `domain/ports/` (e.g., `sqlite/`, `pty/`, `adapters/agy.rs`, `git/`, `fs/`, `integrations/`).
- **`presentation/`**: Thin Tauri IPC commands (`src-tauri/src/presentation/`) and UI components (`src/presentation/`). No business logic or direct DB/FS calls here.
- **`config/`**: Typed configuration loading and validation from grouped `config.yaml`.
- **`utils/`**: Pure, domain-independent reusable helpers.

## 2. Code Style, Language & Comments
- **English only in code**: All identifiers, types, docstrings, comments, error messages, and logs MUST be in English. No Cyrillic anywhere in source files.
- **Documentation in `docs/`**: Written in Russian.
- **Minimal comments**: Avoid inline comments unless explaining a non-obvious invariant or workaround. Write self-documenting code.
- **Docstrings**: Public functions, methods, and traits/interfaces must have concise, stable docstrings documenting `Args`, `Returns`, and `Errors` (Rust `///`, TypeScript JSDoc `/** ... */`). Keep wording factual and concise so it rarely needs rewriting after review.

## 3. Zero Hardcoding & DRY
- **No magic strings or numbers**: Extract all string literals, statuses, limits, timeouts, and keys into typed `enum`s, dedicated `constants`, or grouped `config.yaml` blocks.
- **No duplication (DRY)**: Extract shared logic into private helper functions within a module or into `utils/` if domain-independent.

## 4. Mirrored Test Structure
- Tests MUST mirror the exact folder hierarchy of the source code so every module's test location is predictable:
  - Rust: `src-tauri/tests/` mirrors `src-tauri/src/` (e.g., `src/application/session_service.rs` -> `tests/application/session_service_test.rs`).
  - Frontend: `tests/` mirrors `src/` (e.g., `src/utils/tokens.ts` -> `tests/utils/tokens.test.ts`).
- Application/service tests should use mock implementations of `domain/ports/` traits/interfaces rather than real SQLite or external services.
