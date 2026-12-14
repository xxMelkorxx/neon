<p align="center">
  <img src="src-tauri/icons/icon.png" width="112" height="112" alt="Neon Logo" />
</p>

<h1 align="center">Neon</h1>

<p align="center">
  Lightweight, cross-platform desktop workspace for AI CLI agents (<code>agy</code>, <code>claude</code>, <code>qwen</code>, <code>zsh</code>) built with <strong>Tauri v2</strong>, <strong>Rust</strong>, and <strong>React 19</strong>.
</p>

---

## Key Features

### Multi-Project & Multi-CLI Sessions
- **Project tabs & auto-discovery** — automatically detects existing workspaces across `agy`, `claude`, and `qwen`, remembers the last active session per project, and supports instant tab switching with grip-handle drag reordering.
- **Persistent live terminals (`xterm.js`)** — bundled JetBrains Mono font, 5 neon themes (`Neon Teal`, `Cyber Violet`, `Emerald Matrix`, `Arctic Ice`, `Amber Carbon`), `AutoCopy` on select, rAF-batched output streaming, and floating `↓ Bottom` scroll control.
- **Zero-RAM hibernation** — manually hibernate any active session (`Sleep` / `Wake --resume`) to save its scrollback snapshot and close the PTY (`0 MB RAM`), plus an optional status-bar `Auto-sleep` toggle (`OFF` by default).
- **Smart session UUID sync** — automatically binds newly created CLI conversations (including after `/clear` or `/new`), prevents duplicate `in use` cards, and offers one-click `Clean empty` for unused sessions.
- **SOCKS5 proxy guard for `agy`** — detects local `socks5://` proxies (`socks5h://`), injects `ALL_PROXY`/`HTTPS_PROXY`/`HTTP_PROXY`, blocks sending when the proxy port changes, and offers one-click `Reconnect (--resume)`.

### IDE-Style Workspace Panels
- **File Explorer (`Project` ↔ `Brain / Scratch`)** — lazy file tree with Git status highlighting (including `.gitignore` and `.git/info/exclude` ignored-only directories), click-to-insert `@path` into `PromptBar`, `⌥+Click` preview, rename/delete, and `Reveal in Finder`.
- **Split File Preview** — `Rendered` (GFM tables, `<br>`, code blocks, checklists, Jira Wiki markup) and `Raw` modes.
- **Git Branches & History Drawer** — PyCharm-style slash-grouped `Local` / `Remote` branch tree, context-menu checkout, inline branch creation, and click-to-copy commit hashes.
- **Quick Terminal (`zsh`)** — collapsible bottom shell drawer anchored to the active project root so you can run manual commands alongside an active AI session.

### CLI Intelligence & Integrations (Right Tool Rail)
- **Rules & Memory** — inspect active CLI rules/memory files with estimated token overhead and non-destructive `.disabled` toggling.
- **MCP Servers & Skills** — browse and toggle configured MCP servers and installed skills scoped to the active CLI.
- **Session Handoff** — transfer conversation context between CLIs (`agy` ↔ `claude` ↔ `qwen`).
- **Issue Tracker (`Tasks`)** — per-project Jira Cloud / Jira Server & Data Center (Bearer PAT) and Linear integration with filters (`Status`, `Type`, `Assignee`, `Release`, `Epic`), saved filter tabs, and auth circuit-breaker protection.

---

## Architecture

Neon follows a strict layered architecture with Dependency Inversion on both Rust and TypeScript sides:

```text
presentation  ──▶  application  ──▶  domain  ◀──  infrastructure
                                       ▲
                                 config / utils
```

- **Backend (`src-tauri/src/`):**
  - `domain/` — pure models, enums, errors, and abstract trait ports (`AgentAdapter`, `PtyProvider`, `ProjectRepository`, `SessionRepository`, `GitProvider`, `FileSystemProvider`, `IntelligenceProvider`, `IssueTrackerProvider`, `ResourceMonitor`).
  - `application/` — `ProjectService`, `SessionService`, `WorkspaceService`, `IntelligenceService`.
  - `infrastructure/` — SQLite persistence, `portable-pty`, `agy`/`claude`/`qwen`/`zsh` adapters, Git CLI, local FS, `sysinfo` monitor, Jira/Linear `curl -K -` client.
  - `presentation/` — thin Tauri v2 IPC commands and DTOs.
- **Frontend (`src/`):**
  - `domain/`, `application/` (Zustand store), `infrastructure/` (`TauriBackendClient` + `MockBackendClient`), `presentation/components/`, `utils/`, `styles/`.

---

## Getting Started

### Prerequisites
- **Node.js** `23+`
- **Rust** (`cargo` + `rustc` stable)
- **macOS** (Xcode Command Line Tools) or Linux/Windows Tauri v2 prerequisites
- At least one CLI agent installed in `PATH` (`agy`, `claude`, `qwen`, or `zsh`)

### Development
```bash
npm install
npm run tauri dev
```

### Production Build (macOS `.app`)
```bash
npx tauri build --bundles app
```
The built application bundle is output to:
```text
src-tauri/target/release/bundle/macos/Neon.app
```

### Tests & Type Check
```bash
# Rust unit & integration tests
cargo test --manifest-path src-tauri/Cargo.toml

# Frontend tests (Vitest)
npm test

# TypeScript strict check
npx tsc --noEmit
```

---

## Configuration

User data is stored locally under your OS application data directory (on macOS: `~/Library/Application Support/neon/`):
- `config.yaml` — theme, terminal font/scrollback, session hibernation defaults, and agent profiles (see `config.default.yaml`).
- `state.db` — SQLite metadata for registered projects, sessions, and hibernation scrollback snapshots.
- `tracker_credentials.json` (`0600`) — per-project Jira/Linear PAT settings.
