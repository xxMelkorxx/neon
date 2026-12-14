import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

import { AgentType } from '../domain/enums';
import {
  AppConfig,
  DiscoveredProject,
  FileEntry,
  GitStatusSummary,
  HandoffResult,
  IssueFilter,
  IssueListResponse,
  McpServerItem,
  Project,
  PtyExitEvent,
  PtyOutputEvent,
  RuleItem,
  Session,
  SessionMetrics,
  SessionSnapshot,
  SkillItem,
  TrackerConfigInput,
  TrackerConfigView,
  UpdateSessionMetaPayload,
} from '../domain/models';
import { BackendClient } from '../domain/ports';

const EVENT_PTY_OUTPUT = 'pty:output';
const EVENT_PTY_EXIT = 'pty:exit';

/**
 * Concrete `BackendClient` communicating with the Rust core over Tauri v2 IPC.
 */
export class TauriBackendClient implements BackendClient {
  async getConfig(): Promise<AppConfig> {
    return invoke<AppConfig>('get_config');
  }

  async listProjects(): Promise<Project[]> {
    return invoke<Project[]>('list_projects');
  }

  async discoverProjects(): Promise<DiscoveredProject[]> {
    return invoke<DiscoveredProject[]>('discover_projects');
  }

  async detectInstalledAgents(): Promise<AgentType[]> {
    return invoke<AgentType[]>('detect_installed_agents');
  }

  async pickDirectory(): Promise<string | null> {
    return invoke<string | null>('pick_directory');
  }

  async pickFile(): Promise<string | null> {
    return invoke<string | null>('pick_file');
  }

  async addProject(name: string, path: string, defaultAgent?: AgentType): Promise<Project> {
    return invoke<Project>('add_project', {
      request: { name, path, default_agent: defaultAgent ?? null },
    });
  }

  async deleteProject(projectId: string, purgeCliSessions: boolean): Promise<void> {
    await invoke<void>('delete_project', { projectId, purgeCliSessions });
  }

  async listSessions(projectId: string): Promise<Session[]> {
    return invoke<Session[]>('list_sessions', { projectId });
  }

  async createSession(
    projectId: string,
    name: string,
    agentType: AgentType,
    cols: number,
    rows: number,
  ): Promise<Session> {
    return invoke<Session>('create_session', {
      request: { project_id: projectId, name, agent_type: agentType, cols, rows },
    });
  }

  async openQuickTerminal(projectId: string, cols: number, rows: number): Promise<string> {
    return invoke<string>('open_quick_terminal', { projectId, cols, rows });
  }

  async closeQuickTerminal(projectId: string): Promise<void> {
    await invoke<void>('close_quick_terminal', { projectId });
  }

  async deleteSession(sessionId: string): Promise<void> {
    await invoke<void>('delete_session', { sessionId });
  }

  async deleteEmptySessions(projectId: string): Promise<number> {
    return invoke<number>('delete_empty_sessions', { projectId });
  }

  async sleepSession(sessionId: string, scrollbackText: string): Promise<Session> {
    return invoke<Session>('sleep_session', { sessionId, scrollbackText });
  }

  async hibernateIdleSessions(): Promise<string[]> {
    return invoke<string[]>('hibernate_idle_sessions');
  }

  async wakeSession(sessionId: string, cols: number, rows: number): Promise<Session> {
    return invoke<Session>('wake_session', { sessionId, cols, rows });
  }

  async ptyWrite(sessionId: string, data: string): Promise<void> {
    await invoke<void>('pty_write', { sessionId, data });
  }

  async ptyResize(sessionId: string, cols: number, rows: number): Promise<void> {
    await invoke<void>('pty_resize', { sessionId, cols, rows });
  }

  async updateSessionMeta(payload: UpdateSessionMetaPayload): Promise<Session> {
    return invoke<Session>('update_session_meta', { request: payload });
  }

  async getSessionSnapshot(sessionId: string): Promise<SessionSnapshot | null> {
    return invoke<SessionSnapshot | null>('get_session_snapshot', { sessionId });
  }

  async checkSessionProxyStale(sessionId: string): Promise<boolean> {
    return invoke<boolean>('check_session_proxy_stale', { sessionId });
  }

  async getRuntimeMetrics(projectId: string): Promise<Record<string, SessionMetrics>> {
    return invoke<Record<string, SessionMetrics>>('get_runtime_metrics', { projectId });
  }

  async saveClipboardImage(sessionId: string, bytes: number[]): Promise<string> {
    return invoke<string>('save_clipboard_image', { sessionId, bytes });
  }

  async listProjectFiles(projectId: string, relativeDir: string): Promise<FileEntry[]> {
    return invoke<FileEntry[]>('list_project_files', { projectId, relativeDir });
  }

  async readProjectFile(projectId: string, relativePath: string): Promise<string> {
    return invoke<string>('read_project_file', { projectId, relativePath });
  }

  async writeProjectFile(projectId: string, relativePath: string, content: string): Promise<void> {
    await invoke<void>('write_project_file', { projectId, relativePath, content });
  }

  async renameProjectEntry(projectId: string, relativePath: string, newName: string): Promise<string> {
    return invoke<string>('rename_project_entry', { projectId, relativePath, newName });
  }

  async deleteProjectEntry(projectId: string, relativePath: string): Promise<void> {
    await invoke<void>('delete_project_entry', { projectId, relativePath });
  }

  async revealProjectEntry(projectId: string, relativePath: string): Promise<void> {
    await invoke<void>('reveal_project_entry', { projectId, relativePath });
  }

  async listBrainFiles(sessionId: string, relativeDir: string): Promise<FileEntry[]> {
    return invoke<FileEntry[]>('list_brain_files', { sessionId, relativeDir });
  }

  async readBrainFile(sessionId: string, relativePath: string): Promise<string> {
    return invoke<string>('read_brain_file', { sessionId, relativePath });
  }

  async writeBrainFile(sessionId: string, relativePath: string, content: string): Promise<void> {
    await invoke<void>('write_brain_file', { sessionId, relativePath, content });
  }

  async deleteBrainEntry(sessionId: string, relativePath: string): Promise<void> {
    await invoke<void>('delete_brain_entry', { sessionId, relativePath });
  }

  async renameBrainEntry(sessionId: string, relativePath: string, newName: string): Promise<string> {
    return invoke<string>('rename_brain_entry', { sessionId, relativePath, newName });
  }

  async revealBrainEntry(sessionId: string, relativePath: string): Promise<void> {
    await invoke<void>('reveal_brain_entry', { sessionId, relativePath });
  }

  async gitStatus(projectId: string): Promise<GitStatusSummary> {
    return invoke<GitStatusSummary>('git_status', { projectId });
  }

  async gitCheckout(projectId: string, branchName: string): Promise<GitStatusSummary> {
    return invoke<GitStatusSummary>('git_checkout', { projectId, branchName });
  }

  async gitCreateBranch(projectId: string, branchName: string): Promise<GitStatusSummary> {
    return invoke<GitStatusSummary>('git_create_branch', { projectId, branchName });
  }

  async listRules(projectId: string, agentType?: AgentType): Promise<RuleItem[]> {
    return invoke<RuleItem[]>('list_rules', { projectId, agentType: agentType ?? null });
  }

  async toggleRule(rulePath: string, enabled: boolean): Promise<RuleItem> {
    return invoke<RuleItem>('toggle_rule', { rulePath, enabled });
  }

  async listMcpServers(projectId: string, agentType?: AgentType): Promise<McpServerItem[]> {
    return invoke<McpServerItem[]>('list_mcp_servers', { projectId, agentType: agentType ?? null });
  }

  async toggleMcpServer(sourcePath: string, serverName: string, enabled: boolean): Promise<void> {
    await invoke<void>('toggle_mcp_server', { sourcePath, serverName, enabled });
  }

  async listSkills(projectId: string, agentType?: AgentType): Promise<SkillItem[]> {
    return invoke<SkillItem[]>('list_skills', { projectId, agentType: agentType ?? null });
  }

  async listAgentModels(agentType: AgentType): Promise<string[]> {
    return invoke<string[]>('list_agent_models', { agentType });
  }

  async getTrackerConfig(projectId: string): Promise<TrackerConfigView> {
    return invoke<TrackerConfigView>('get_tracker_config', { projectId });
  }

  async configureIssueTracker(
    projectId: string,
    input: TrackerConfigInput,
  ): Promise<TrackerConfigView> {
    return invoke<TrackerConfigView>('configure_issue_tracker', { projectId, input });
  }

  async listIssues(projectId: string, filter?: IssueFilter): Promise<IssueListResponse> {
    return invoke<IssueListResponse>('list_issues', { projectId, filter: filter ?? null });
  }

  async openExternalUrl(url: string): Promise<void> {
    await invoke<void>('open_external_url', { url });
  }

  async handoffSession(
    sourceSessionId: string,
    targetAgent: AgentType,
    note?: string,
    cols?: number,
    rows?: number,
  ): Promise<HandoffResult> {
    return invoke<HandoffResult>('handoff_session', {
      sourceSessionId,
      targetAgent,
      note: note ?? null,
      cols: cols ?? null,
      rows: rows ?? null,
    });
  }

  async onPtyOutput(handler: (event: PtyOutputEvent) => void): Promise<() => void> {
    return listen<PtyOutputEvent>(EVENT_PTY_OUTPUT, (event) => handler(event.payload));
  }

  async onPtyExit(handler: (event: PtyExitEvent) => void): Promise<() => void> {
    return listen<PtyExitEvent>(EVENT_PTY_EXIT, (event) => handler(event.payload));
  }
}
