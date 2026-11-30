import { AgentType } from './enums';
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
} from './models';

/**
 * Abstract backend IPC port implemented by Tauri IPC in desktop mode
 * and by an in-memory mock in browser dev/test mode.
 */
export interface BackendClient {
  getConfig(): Promise<AppConfig>;
  listProjects(): Promise<Project[]>;
  discoverProjects(): Promise<DiscoveredProject[]>;
  detectInstalledAgents(): Promise<AgentType[]>;
  pickDirectory(): Promise<string | null>;
  addProject(name: string, path: string, defaultAgent?: AgentType): Promise<Project>;
  deleteProject(projectId: string, purgeCliSessions: boolean): Promise<void>;
  listSessions(projectId: string): Promise<Session[]>;
  createSession(
    projectId: string,
    name: string,
    agentType: AgentType,
    cols: number,
    rows: number,
  ): Promise<Session>;
  deleteSession(sessionId: string): Promise<void>;
  deleteEmptySessions(projectId: string): Promise<number>;
  sleepSession(sessionId: string, scrollbackText: string): Promise<Session>;
  hibernateIdleSessions(): Promise<string[]>;
  wakeSession(sessionId: string, cols: number, rows: number): Promise<Session>;
  ptyWrite(sessionId: string, data: string): Promise<void>;
  ptyResize(sessionId: string, cols: number, rows: number): Promise<void>;
  updateSessionMeta(payload: UpdateSessionMetaPayload): Promise<Session>;
  getSessionSnapshot(sessionId: string): Promise<SessionSnapshot | null>;
  getRuntimeMetrics(projectId: string): Promise<Record<string, SessionMetrics>>;
  saveClipboardImage(sessionId: string, bytes: number[]): Promise<string>;
  listProjectFiles(projectId: string, relativeDir: string): Promise<FileEntry[]>;
  readProjectFile(projectId: string, relativePath: string): Promise<string>;
  writeProjectFile(projectId: string, relativePath: string, content: string): Promise<void>;
  renameProjectEntry(projectId: string, relativePath: string, newName: string): Promise<string>;
  deleteProjectEntry(projectId: string, relativePath: string): Promise<void>;
  revealProjectEntry(projectId: string, relativePath: string): Promise<void>;
  listBrainFiles(sessionId: string, relativeDir: string): Promise<FileEntry[]>;
  readBrainFile(sessionId: string, relativePath: string): Promise<string>;
  writeBrainFile(sessionId: string, relativePath: string, content: string): Promise<void>;
  deleteBrainEntry(sessionId: string, relativePath: string): Promise<void>;
  renameBrainEntry(sessionId: string, relativePath: string, newName: string): Promise<string>;
  revealBrainEntry(sessionId: string, relativePath: string): Promise<void>;
  gitStatus(projectId: string): Promise<GitStatusSummary>;
  gitCheckout(projectId: string, branchName: string): Promise<GitStatusSummary>;
  gitCreateBranch(projectId: string, branchName: string): Promise<GitStatusSummary>;
  onPtyOutput(handler: (event: PtyOutputEvent) => void): Promise<() => void>;
  onPtyExit(handler: (event: PtyExitEvent) => void): Promise<() => void>;
}
