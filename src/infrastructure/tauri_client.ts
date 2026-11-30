import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

import { AgentType } from '../domain/enums';
import {
  AppConfig,
  DiscoveredProject,
  Project,
  PtyExitEvent,
  PtyOutputEvent,
  Session,
  SessionMetrics,
  SessionSnapshot,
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

  async getRuntimeMetrics(projectId: string): Promise<Record<string, SessionMetrics>> {
    return invoke<Record<string, SessionMetrics>>('get_runtime_metrics', { projectId });
  }

  async saveClipboardImage(sessionId: string, bytes: number[]): Promise<string> {
    return invoke<string>('save_clipboard_image', { sessionId, bytes });
  }

  async onPtyOutput(handler: (event: PtyOutputEvent) => void): Promise<() => void> {
    return listen<PtyOutputEvent>(EVENT_PTY_OUTPUT, (event) => handler(event.payload));
  }

  async onPtyExit(handler: (event: PtyExitEvent) => void): Promise<() => void> {
    return listen<PtyExitEvent>(EVENT_PTY_EXIT, (event) => handler(event.payload));
  }
}
