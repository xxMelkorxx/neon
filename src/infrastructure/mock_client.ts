import {
  AgentMode,
  AgentType,
  EffortLevel,
  GitFileStatus,
  SessionStatus,
  SessionTagColor,
  ThemeId,
} from '../domain/enums';
import {
  AppConfig,
  DiscoveredProject,
  FileEntry,
  GitStatusSummary,
  Project,
  PtyExitEvent,
  PtyOutputEvent,
  Session,
  SessionMetrics,
  SessionSnapshot,
  UpdateSessionMetaPayload,
} from '../domain/models';
import { BackendClient } from '../domain/ports';

/**
 * In-memory `BackendClient` used for Vitest unit tests and browser dev mode.
 */
export class MockBackendClient implements BackendClient {
  private projects: Project[] = [];
  private sessions: Session[] = [];
  private snapshots = new Map<string, SessionSnapshot>();
  private outputHandlers: Array<(event: PtyOutputEvent) => void> = [];
  private exitHandlers: Array<(event: PtyExitEvent) => void> = [];

  constructor() {
    const now = new Date().toISOString();
    this.projects = [
      {
        id: 'proj-default',
        name: 'ai-app',
        path: '~/Documents/MyProjects/ai-app',
        default_agent: AgentType.Agy,
        sort_order: 0,
        created_at: now,
      },
    ];
    this.sessions = [
      {
        id: 'sess-1',
        project_id: 'proj-default',
        name: 'Design & Architecture',
        agent_type: AgentType.Agy,
        external_uuid: 'ce1867ba-a43d-4cfd-bb76-932ba582f0a2',
        status: SessionStatus.Active,
        tag_color: SessionTagColor.Green,
        pinned: true,
        is_empty: false,
        model: 'Gemini 4 Neon',
        effort: EffortLevel.Medium,
        mode: AgentMode.Auto,
        last_active_at: now,
        created_at: now,
      },
      {
        id: 'sess-2',
        project_id: 'proj-default',
        name: 'Local Shell',
        agent_type: AgentType.Zsh,
        external_uuid: null,
        status: SessionStatus.Sleeping,
        tag_color: null,
        pinned: false,
        is_empty: true,
        model: null,
        effort: EffortLevel.Medium,
        mode: AgentMode.Auto,
        last_active_at: now,
        created_at: now,
      },
    ];
    this.snapshots.set('sess-2', {
      session_id: 'sess-2',
      scrollback_text: 'user@macbook ai-app % ls -la\r\ndocs  src  src-tauri\r\n',
      updated_at: now,
    });
  }

  async getConfig(): Promise<AppConfig> {
    return {
      app: { theme: ThemeId.NeonTeal, auto_cleanup_sessions: false },
      terminal: {
        font_family: 'JetBrains Mono, SF Mono, Menlo, monospace',
        font_size: 13,
        copy_on_select: true,
        scrollback_lines: 10000,
        resize_debounce_ms: 40,
      },
      sessions: {
        default_agent: AgentType.Agy,
        auto_sleep_minutes: 20,
        idle_check_interval_sec: 30,
        snapshot_max_bytes: 131072,
      },
    };
  }

  async listProjects(): Promise<Project[]> {
    return [...this.projects];
  }

  async discoverProjects(): Promise<DiscoveredProject[]> {
    return [
      {
        name: 'ai-app',
        path: '~/Documents/MyProjects/ai-app',
        source_agent: AgentType.Agy,
        agents: [AgentType.Agy],
        session_count: 2,
      },
      {
        name: 'backend-api',
        path: '~/Documents/MyProjects/backend-api',
        source_agent: AgentType.Claude,
        agents: [AgentType.Claude, AgentType.Qwen],
        session_count: 3,
      },
    ];
  }

  async detectInstalledAgents(): Promise<AgentType[]> {
    return [AgentType.Agy, AgentType.Claude, AgentType.Zsh];
  }

  async pickDirectory(): Promise<string | null> {
    return '~/Documents/MyProjects/selected-folder';
  }

  async addProject(name: string, path: string, defaultAgent?: AgentType): Promise<Project> {
    const project: Project = {
      id: `proj-${Date.now()}`,
      name,
      path,
      default_agent: defaultAgent ?? AgentType.Agy,
      sort_order: this.projects.length,
      created_at: new Date().toISOString(),
    };
    this.projects.push(project);
    return project;
  }

  async deleteProject(projectId: string, _purgeCliSessions: boolean): Promise<void> {
    this.projects = this.projects.filter((p) => p.id !== projectId);
    this.sessions = this.sessions.filter((s) => s.project_id !== projectId);
  }

  async listSessions(projectId: string): Promise<Session[]> {
    return this.sessions.filter((s) => s.project_id === projectId);
  }

  async createSession(
    projectId: string,
    name: string,
    agentType: AgentType,
  ): Promise<Session> {
    const now = new Date().toISOString();
    const session: Session = {
      id: `sess-${Date.now()}`,
      project_id: projectId,
      name,
      agent_type: agentType,
      external_uuid: null,
      status: SessionStatus.Active,
      tag_color: null,
      pinned: false,
      is_empty: false,
      model: agentType === AgentType.Agy ? 'Gemini 4 Neon' : null,
      effort: EffortLevel.Medium,
      mode: AgentMode.Auto,
      last_active_at: now,
      created_at: now,
    };
    this.sessions.unshift(session);
    this.emitOutput(session.id, `[mock ${agentType}] session "${name}" started\r\n`);
    return session;
  }

  async deleteSession(sessionId: string): Promise<void> {
    this.sessions = this.sessions.filter((s) => s.id !== sessionId);
  }

  async deleteEmptySessions(projectId: string): Promise<number> {
    const before = this.sessions.length;
    this.sessions = this.sessions.filter((s) => !(s.project_id === projectId && s.is_empty));
    return before - this.sessions.length;
  }

  async sleepSession(sessionId: string, scrollbackText: string): Promise<Session> {
    const session = this.findSession(sessionId);
    session.status = SessionStatus.Sleeping;
    this.snapshots.set(sessionId, {
      session_id: sessionId,
      scrollback_text: scrollbackText,
      updated_at: new Date().toISOString(),
    });
    return { ...session };
  }

  async hibernateIdleSessions(): Promise<string[]> {
    return [];
  }

  async wakeSession(sessionId: string): Promise<Session> {
    const session = this.findSession(sessionId);
    session.status = SessionStatus.Active;
    this.emitOutput(
      sessionId,
      `\r\n[mock ${session.agent_type}] resumed session ${session.external_uuid ?? session.id}\r\n`,
    );
    return { ...session };
  }

  async ptyWrite(sessionId: string, data: string): Promise<void> {
    this.emitOutput(sessionId, data);
  }

  async ptyResize(): Promise<void> {
    return;
  }

  async updateSessionMeta(payload: UpdateSessionMetaPayload): Promise<Session> {
    const session = this.findSession(payload.session_id);
    if (payload.name !== undefined) session.name = payload.name;
    if (payload.tag_color !== undefined) session.tag_color = payload.tag_color;
    if (payload.pinned !== undefined) session.pinned = payload.pinned;
    if (payload.external_uuid !== undefined) session.external_uuid = payload.external_uuid;
    if (payload.model !== undefined) session.model = payload.model;
    if (payload.effort !== undefined) session.effort = payload.effort;
    if (payload.mode !== undefined) session.mode = payload.mode;
    return { ...session };
  }

  async getSessionSnapshot(sessionId: string): Promise<SessionSnapshot | null> {
    return this.snapshots.get(sessionId) ?? null;
  }

  async getRuntimeMetrics(projectId: string): Promise<Record<string, SessionMetrics>> {
    const out: Record<string, SessionMetrics> = {};
    for (const s of this.sessions.filter((item) => item.project_id === projectId)) {
      out[s.id] = {
        ram_mb: s.status === SessionStatus.Active ? 46 : 0,
        disk_bytes: 12 * 1024 * 1024,
        is_open_externally: false,
      };
    }
    return out;
  }

  async saveClipboardImage(sessionId: string): Promise<string> {
    return `/tmp/agywarp-attachments/${sessionId}/clipboard_mock.png`;
  }

  async listProjectFiles(_projectId: string, relativeDir: string): Promise<FileEntry[]> {
    if (relativeDir === 'docs') {
      return [
        { name: 'mvp-technical-spec.md', relative_path: 'docs/mvp-technical-spec.md', is_dir: false, size_bytes: 4200 },
      ];
    }
    return [
      { name: 'docs', relative_path: 'docs', is_dir: true, size_bytes: 0 },
      { name: 'README.md', relative_path: 'README.md', is_dir: false, size_bytes: 1200 },
    ];
  }

  async readProjectFile(_projectId: string, relativePath: string): Promise<string> {
    return `# ${relativePath}\n\nMock project file content.`;
  }

  async writeProjectFile(): Promise<void> {
    return;
  }

  async renameProjectEntry(_projectId: string, relativePath: string, newName: string): Promise<string> {
    const parts = relativePath.split('/');
    parts[parts.length - 1] = newName;
    return parts.join('/');
  }

  async deleteProjectEntry(): Promise<void> {
    return;
  }

  async revealProjectEntry(): Promise<void> {
    return;
  }

  async listBrainFiles(): Promise<FileEntry[]> {
    return [
      { name: 'scratch', relative_path: 'scratch', is_dir: true, size_bytes: 0 },
      { name: 'notes.md', relative_path: 'notes.md', is_dir: false, size_bytes: 512 },
    ];
  }

  async readBrainFile(_sessionId: string, relativePath: string): Promise<string> {
    return `# Brain: ${relativePath}\n\nMock session scratch content.`;
  }

  async writeBrainFile(): Promise<void> {
    return;
  }

  async deleteBrainEntry(): Promise<void> {
    return;
  }

  async renameBrainEntry(_sessionId: string, relativePath: string, newName: string): Promise<string> {
    const parts = relativePath.split('/');
    parts[parts.length - 1] = newName;
    return parts.join('/');
  }

  async revealBrainEntry(): Promise<void> {
    return;
  }

  async gitStatus(): Promise<GitStatusSummary> {
    return {
      is_repo: true,
      current_branch: 'main',
      branches: [
        { name: 'main', is_current: true, is_remote: false },
        { name: 'feat/phase-2', is_current: false, is_remote: false },
        { name: 'origin/main', is_current: false, is_remote: true },
        { name: 'origin/feat/phase-2', is_current: false, is_remote: true },
      ],
      commits: [
        { hash: 'bfaa894', message: 'feat: complete Phase 1 MVP', refs: 'HEAD -> main', relative_time: '20m ago' },
      ],
      file_statuses: {
        'README.md': GitFileStatus.Modified,
      },
    };
  }

  async gitCheckout(_projectId: string, branchName: string): Promise<GitStatusSummary> {
    const localName = branchName.startsWith('origin/') ? branchName.slice('origin/'.length) : branchName;
    return {
      is_repo: true,
      current_branch: localName,
      branches: [
        { name: 'main', is_current: localName === 'main', is_remote: false },
        { name: localName, is_current: true, is_remote: false },
        { name: 'origin/main', is_current: false, is_remote: true },
      ],
      commits: [
        { hash: 'bfaa894', message: 'feat: complete Phase 1 MVP', refs: `HEAD -> ${localName}`, relative_time: '20m ago' },
      ],
      file_statuses: {
        'README.md': GitFileStatus.Modified,
      },
    };
  }

  async gitCreateBranch(projectId: string, branchName: string): Promise<GitStatusSummary> {
    return this.gitCheckout(projectId, branchName);
  }

  async onPtyOutput(handler: (event: PtyOutputEvent) => void): Promise<() => void> {
    this.outputHandlers.push(handler);
    return () => {
      this.outputHandlers = this.outputHandlers.filter((h) => h !== handler);
    };
  }

  async onPtyExit(handler: (event: PtyExitEvent) => void): Promise<() => void> {
    this.exitHandlers.push(handler);
    return () => {
      this.exitHandlers = this.exitHandlers.filter((h) => h !== handler);
    };
  }

  private findSession(sessionId: string): Session {
    const found = this.sessions.find((s) => s.id === sessionId);
    if (!found) throw new Error(`Session not found: ${sessionId}`);
    return found;
  }

  private emitOutput(sessionId: string, data: string): void {
    for (const handler of this.outputHandlers) {
      handler({ session_id: sessionId, data });
    }
  }
}
