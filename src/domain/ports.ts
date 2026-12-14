import { AgentType } from './enums';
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
  pickFile(): Promise<string | null>;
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
  openQuickTerminal(projectId: string, cols: number, rows: number): Promise<string>;
  closeQuickTerminal(projectId: string): Promise<void>;
  deleteSession(sessionId: string): Promise<void>;
  deleteEmptySessions(projectId: string): Promise<number>;
  sleepSession(sessionId: string, scrollbackText: string): Promise<Session>;
  hibernateIdleSessions(): Promise<string[]>;
  wakeSession(sessionId: string, cols: number, rows: number): Promise<Session>;
  ptyWrite(sessionId: string, data: string): Promise<void>;
  ptyResize(sessionId: string, cols: number, rows: number): Promise<void>;
  updateSessionMeta(payload: UpdateSessionMetaPayload): Promise<Session>;
  getSessionSnapshot(sessionId: string): Promise<SessionSnapshot | null>;
  checkSessionProxyStale(sessionId: string): Promise<boolean>;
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
  listRules(projectId: string, agentType?: AgentType): Promise<RuleItem[]>;
  toggleRule(rulePath: string, enabled: boolean): Promise<RuleItem>;
  listMcpServers(projectId: string, agentType?: AgentType): Promise<McpServerItem[]>;
  toggleMcpServer(sourcePath: string, serverName: string, enabled: boolean): Promise<void>;
  listSkills(projectId: string, agentType?: AgentType): Promise<SkillItem[]>;
  listAgentModels(agentType: AgentType): Promise<string[]>;
  getTrackerConfig(projectId: string): Promise<TrackerConfigView>;
  configureIssueTracker(projectId: string, input: TrackerConfigInput): Promise<TrackerConfigView>;
  listIssues(projectId: string, filter?: IssueFilter): Promise<IssueListResponse>;
  openExternalUrl(url: string): Promise<void>;
  handoffSession(
    sourceSessionId: string,
    targetAgent: AgentType,
    note?: string,
    cols?: number,
    rows?: number,
  ): Promise<HandoffResult>;
  onPtyOutput(handler: (event: PtyOutputEvent) => void): Promise<() => void>;
  onPtyExit(handler: (event: PtyExitEvent) => void): Promise<() => void>;
}
