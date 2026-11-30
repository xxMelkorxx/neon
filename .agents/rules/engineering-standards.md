---
trigger: always_on
---

# Project Engineering Standards

Always enforce the architecture and coding standards defined in `AGENTS.md`:

1. **Strict Layers**: Maintain `presentation -> application -> domain <- infrastructure`. Never leak infrastructure types (SQLite, `portable-pty`, HTTP clients, Jira SDKs) into `domain/` or `application/`. Define abstract ports (`trait` in Rust, `interface` in TypeScript) in `domain/ports/` first.
2. **English-Only Code / Russian Docs**: Keep all source code, docstrings, comments, and logs strictly in English. Write human documentation under `docs/` in Russian.
3. **Minimal Comments & Structured Docstrings**: Do not add noisy inline comments. Document public APIs with concise docstrings covering `Args`, `Returns`, and `Errors`.
4. **No Hardcoding**: Put all constants into `enum`s, typed constant modules, or grouped `config.yaml` sections.
5. **DRY & Utils**: Extract reusable pure helpers into `utils/` and shared module logic into private helpers.
6. **Mirrored Tests**: Mirror the source directory tree inside `src-tauri/tests/` and `tests/`. Test services against mocked `domain/ports/` interfaces.
