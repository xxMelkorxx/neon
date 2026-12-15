import { create } from 'zustand';

import {
  AgentMode,
  AgentType,
  CursorStyle,
  EffortLevel,
  RightPanelTab,
  SessionActivityState,
  SessionStatus,
  SessionTagColor,
  TERMINAL_DEFAULT_LINE_HEIGHT,
  ThemeId,
} from '../domain/enums';
import {
  AppConfig,
  DiscoveredProject,
  GitStatusSummary,
  IssueFilter,
  IssueListResponse,
  McpServerItem,
  PreviewFileState,
  Project,
  RuleItem,
  Session,
  SessionMetrics,
  SessionSnapshot,
  SkillItem,
  TrackerConfigInput,
  TrackerConfigView,
  TrackerIssue,
} from '../domain/models';
import { BackendClient } from '../domain/ports';
import { createBackendClient } from '../infrastructure/client_factory';

const DEFAULT_COLS = 120;
const DEFAULT_ROWS = 36;
const UI_PREFS_STORAGE_KEY = 'neon_ui_prefs_v1';

interface PersistedUiPrefs {
  openProjectIds?: string[];
  activeProjectId?: string | null;
  activeSessionByProject?: Record<string, string>;
  sessionOrderByProject?: Record<string, string[]>;
  theme?: ThemeId;
  terminalFontFamily?: string;
  terminalFontSize?: number;
  terminalLineHeight?: number;
  cursorStyle?: CursorStyle;
  cursorBlink?: boolean;
  autoSleepEnabled?: boolean;
}

function loadUiPrefs(): PersistedUiPrefs {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(UI_PREFS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as PersistedUiPrefs) : {};
  } catch {
    return {};
  }
}

function saveUiPrefs(patch: Partial<PersistedUiPrefs>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const next = { ...loadUiPrefs(), ...patch };
    window.localStorage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export interface AppStoreState {
  client: BackendClient;
  config: AppConfig | null;
  projects: Project[];
  openProjectIds: string[];
  discoveredProjects: DiscoveredProject[];
  installedAgents: AgentType[];
  sessionsByProject: Record<string, Session[]>;
  snapshotsBySession: Record<string, SessionSnapshot | null>;
  metricsBySession: Record<string, SessionMetrics>;
  activityBySession: Record<string, SessionActivityState>;
  activeProjectId: string | null;
  activeSessionId: string | null;
  activeSessionByProject: Record<string, string>;
  theme: ThemeId;
  terminalFontFamily: string;
  terminalFontSize: number;
  terminalLineHeight: number;
  cursorStyle: CursorStyle;
  cursorBlink: boolean;
  terminalCols: number;
  terminalRows: number;
  copyOnSelect: boolean;
  autoSleepEnabled: boolean;
  promptBarOpen: boolean;
  sessionsPanelOpen: boolean;
  explorerPanelOpen: boolean;
  gitDrawerOpen: boolean;
  quickTerminalOpen: boolean;
  quickTerminalProjectIds: string[];
  rightPanelTab: RightPanelTab | null;
  rules: RuleItem[];
  mcpServers: McpServerItem[];
  skills: SkillItem[];
  modelsByAgent: Partial<Record<AgentType, string[]>>;
  trackerConfig: TrackerConfigView | null;
  issuesResponse: IssueListResponse | null;
  issuesError: string | null;
  gitStatusByProject: Record<string, GitStatusSummary>;
  previewFile: PreviewFileState | null;
  pendingPromptInsert: string | null;
  pickerActive: boolean;
  toastMessage: string | null;

  setClient: (client: BackendClient) => void;
  bootstrap: () => Promise<void>;
  selectProject: (projectId: string) => Promise<void>;
  closeProjectTab: (projectId: string) => Promise<void>;
  reorderProjectTabs: (fromProjectId: string, toProjectId: string) => void;
  refreshDiscoveredProjects: () => Promise<void>;
  pickDirectory: () => Promise<string | null>;
  addProject: (name: string, path: string, defaultAgent?: AgentType) => Promise<Project>;
  deleteProject: (projectId: string, purgeCliSessions: boolean) => Promise<void>;
  selectSession: (sessionId: string) => Promise<void>;
  reorderSessions: (projectId: string, fromSessionId: string, toSessionId: string) => void;
  createSession: (name: string, agentType: AgentType, cols?: number, rows?: number) => Promise<Session>;
  deleteSession: (sessionId: string) => Promise<void>;
  deleteEmptySessions: () => Promise<number>;
  sleepSession: (sessionId: string, scrollbackText: string) => Promise<void>;
  hibernateIdleSessions: () => Promise<void>;
  wakeSession: (sessionId: string, cols?: number, rows?: number) => Promise<void>;
  setSessionTagColor: (sessionId: string, color: SessionTagColor | null) => Promise<void>;
  renameSession: (sessionId: string, name: string) => Promise<void>;
  toggleSessionPin: (sessionId: string) => Promise<void>;
  setSessionActivity: (sessionId: string, state: SessionActivityState) => void;
  refreshMetrics: () => Promise<void>;
  setTheme: (theme: ThemeId) => void;
  setTerminalFont: (fontFamily: string, fontSize: number) => void;
  setTerminalAppearance: (
    lineHeight: number,
    cursorStyle: CursorStyle,
    cursorBlink: boolean,
  ) => void;
  setTerminalDimensions: (cols: number, rows: number) => void;
  toggleCopyOnSelect: () => void;
  toggleAutoSleep: () => void;
  togglePromptBar: () => void;
  toggleSessionsPanel: () => void;
  toggleExplorerPanel: () => void;
  toggleGitDrawer: () => void;
  toggleQuickTerminal: () => Promise<void>;
  closeQuickTerminal: (projectId: string) => Promise<void>;
  markQuickTerminalExited: (projectId: string) => void;
  refreshGitStatus: (projectId?: string) => Promise<void>;
  checkoutBranch: (branchName: string) => Promise<void>;
  createBranch: (branchName: string) => Promise<void>;
  openFilePreview: (source: 'project' | 'brain', name: string, relativePath: string) => Promise<void>;
  openIssuePreview: (issue: TrackerIssue) => void;
  closeFilePreview: () => void;
  queuePromptInsert: (snippet: string | null) => void;
  setRightPanelTab: (tab: RightPanelTab | null) => void;
  refreshIntelligence: (projectId?: string, agentType?: AgentType) => Promise<void>;
  refreshAgentModels: (agentType: AgentType) => Promise<void>;
  toggleRule: (rulePath: string, enabled: boolean) => Promise<void>;
  toggleMcpServer: (sourcePath: string, serverName: string, enabled: boolean) => Promise<void>;
  refreshTrackerConfig: (projectId?: string) => Promise<void>;
  configureIssueTracker: (input: TrackerConfigInput, projectId?: string) => Promise<void>;
  refreshIssues: (filter?: IssueFilter, projectId?: string) => Promise<void>;
  updateSessionSettings: (
    sessionId: string,
    settings: { model?: string | null; effort?: EffortLevel; mode?: AgentMode },
  ) => Promise<void>;
  handoffSession: (
    sourceSessionId: string,
    targetAgent: AgentType,
    note?: string,
  ) => Promise<void>;
  togglePicker: () => void;
  showToast: (message: string | null) => void;
}

function applySavedSessionOrder(sessions: Session[], savedOrder?: string[]): Session[] {
  if (!savedOrder || savedOrder.length === 0) return sessions;
  const rank = new Map(savedOrder.map((id, idx) => [id, idx]));
  return [...sessions].sort((a, b) => {
    const ra = rank.get(a.id);
    const rb = rank.get(b.id);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return 0;
  });
}

function resolvePreferredSessionId(
  sessions: Session[],
  preferredId?: string | null,
): string | null {
  if (preferredId && sessions.some((s) => s.id === preferredId)) {
    return preferredId;
  }
  const firstActive = sessions.find((s) => s.status === SessionStatus.Active);
  return firstActive?.id ?? sessions[0]?.id ?? null;
}

/**
 * Creates a Zustand application store bound to the provided `BackendClient` port.
 *
 * @param initialClient - Optional `BackendClient` override (useful for unit tests).
 * @returns Zustand store hook.
 */
export function createAppStore(initialClient?: BackendClient) {
  return create<AppStoreState>((set, get) => ({
    client: initialClient ?? createBackendClient(),
    config: null,
    projects: [],
    openProjectIds: [],
    discoveredProjects: [],
    installedAgents: [],
    sessionsByProject: {},
    snapshotsBySession: {},
    metricsBySession: {},
    activityBySession: {},
    activeProjectId: null,
    activeSessionId: null,
    activeSessionByProject: {},
    theme: ThemeId.NeonTeal,
    terminalFontFamily: '"JetBrains Mono", "SF Mono", Menlo, monospace',
    terminalFontSize: 13,
    terminalLineHeight: TERMINAL_DEFAULT_LINE_HEIGHT,
    cursorStyle: CursorStyle.Bar,
    cursorBlink: true,
    terminalCols: DEFAULT_COLS,
    terminalRows: DEFAULT_ROWS,
    copyOnSelect: true,
    autoSleepEnabled: false,
    promptBarOpen: true,
    sessionsPanelOpen: true,
    explorerPanelOpen: true,
    gitDrawerOpen: false,
    quickTerminalOpen: false,
    quickTerminalProjectIds: [],
    rightPanelTab: null,
    rules: [],
    mcpServers: [],
    skills: [],
    modelsByAgent: {},
    trackerConfig: null,
    issuesResponse: null,
    issuesError: null,
    gitStatusByProject: {},
    previewFile: null,
    pendingPromptInsert: null,
    pickerActive: false,
    toastMessage: null,

    setClient: (client) => set({ client }),

    bootstrap: async () => {
      const { client } = get();
      const [config, projects, discoveredProjects, installedAgents] = await Promise.all([
        client.getConfig(),
        client.listProjects(),
        client.discoverProjects(),
        client.detectInstalledAgents(),
      ]);

      const prefs = loadUiPrefs();
      const validProjectIds = new Set(projects.map((p) => p.id));
      const restoredOpenIds =
        prefs.openProjectIds !== undefined
          ? prefs.openProjectIds.filter((id) => validProjectIds.has(id))
          : projects.map((p) => p.id);

      set({
        config,
        projects,
        openProjectIds: restoredOpenIds,
        activeSessionByProject: prefs.activeSessionByProject ?? {},
        discoveredProjects,
        installedAgents,
        theme: prefs.theme ?? config.app.theme,
        terminalFontFamily: prefs.terminalFontFamily ?? config.terminal.font_family,
        terminalFontSize: prefs.terminalFontSize ?? config.terminal.font_size,
        terminalLineHeight: prefs.terminalLineHeight ?? TERMINAL_DEFAULT_LINE_HEIGHT,
        cursorStyle: prefs.cursorStyle ?? CursorStyle.Bar,
        cursorBlink: prefs.cursorBlink ?? true,
        copyOnSelect: config.terminal.copy_on_select,
        autoSleepEnabled: prefs.autoSleepEnabled ?? config.sessions.auto_sleep_enabled ?? false,
      });

      if (restoredOpenIds.length > 0) {
        const preferred =
          prefs.activeProjectId && restoredOpenIds.includes(prefs.activeProjectId)
            ? prefs.activeProjectId
            : restoredOpenIds[0];
        await get().selectProject(preferred);
      }
    },

    selectProject: async (projectId) => {
      const { client } = get();
      const prefs = loadUiPrefs();

      // Switch tabs immediately using cached sessions so switching projects never blocks the UI.
      set((state) => {
        const nextOpen = state.openProjectIds.includes(projectId)
          ? state.openProjectIds
          : [...state.openProjectIds, projectId];
        const cachedSessions = state.sessionsByProject[projectId] ?? [];
        const savedSessionId =
          state.activeSessionByProject[projectId] ?? prefs.activeSessionByProject?.[projectId];
        const nextActiveSessionId = resolvePreferredSessionId(cachedSessions, savedSessionId);
        saveUiPrefs({ openProjectIds: nextOpen, activeProjectId: projectId });
        return {
          activeProjectId: projectId,
          openProjectIds: nextOpen,
          activeSessionId: nextActiveSessionId,
          previewFile: null,
        };
      });

      // Fetch sessions, metrics, and git status independently so slow git/metrics never block session rendering.
      void client
        .getRuntimeMetrics(projectId)
        .then((metrics) => {
          set((state) => ({
            metricsBySession: { ...state.metricsBySession, ...metrics },
          }));
        })
        .catch(() => {
          // Ignore transient metrics errors.
        });

      void client
        .gitStatus(projectId)
        .then((git) => {
          set((state) => ({
            gitStatusByProject: { ...state.gitStatusByProject, [projectId]: git },
          }));
        })
        .catch(() => {
          // Ignore non-git directories.
        });

      const rawSessions = await client.listSessions(projectId);
      const savedOrder = loadUiPrefs().sessionOrderByProject?.[projectId];
      const sessions = applySavedSessionOrder(rawSessions, savedOrder);

      let chosenSessionId: string | null = null;
      set((state) => {
        const isStillActiveProject = state.activeProjectId === projectId;
        const savedSessionId =
          state.activeSessionByProject[projectId] ?? prefs.activeSessionByProject?.[projectId];
        const currentValid =
          isStillActiveProject &&
          state.activeSessionId &&
          sessions.some((s) => s.id === state.activeSessionId)
            ? state.activeSessionId
            : null;
        const nextSessionId = currentValid ?? resolvePreferredSessionId(sessions, savedSessionId);
        chosenSessionId = isStillActiveProject ? nextSessionId : null;

        const nextSessionMap =
          nextSessionId && state.activeSessionByProject[projectId] !== nextSessionId
            ? { ...state.activeSessionByProject, [projectId]: nextSessionId }
            : state.activeSessionByProject;
        if (nextSessionMap !== state.activeSessionByProject) {
          saveUiPrefs({ activeSessionByProject: nextSessionMap });
        }

        return {
          sessionsByProject: { ...state.sessionsByProject, [projectId]: sessions },
          activeSessionByProject: nextSessionMap,
          ...(isStillActiveProject ? { activeSessionId: nextSessionId } : {}),
        };
      });

      const chosen = chosenSessionId
        ? sessions.find((s) => s.id === chosenSessionId) ?? null
        : null;
      if (chosen && chosen.status === SessionStatus.Sleeping) {
        const snapshot = await client.getSessionSnapshot(chosen.id);
        set((state) => ({
          snapshotsBySession: { ...state.snapshotsBySession, [chosen.id]: snapshot },
        }));
      }
    },

    closeProjectTab: async (projectId) => {
      const { openProjectIds, activeProjectId } = get();
      const remainingIds = openProjectIds.filter((id) => id !== projectId);
      saveUiPrefs({ openProjectIds: remainingIds });
      set({ openProjectIds: remainingIds });
      if (activeProjectId === projectId) {
        if (remainingIds.length > 0) {
          await get().selectProject(remainingIds[0]);
        } else {
          saveUiPrefs({ activeProjectId: null });
          set({ activeProjectId: null, activeSessionId: null });
        }
      }
    },

    reorderProjectTabs: (fromProjectId, toProjectId) => {
      if (fromProjectId === toProjectId) return;
      set((state) => {
        const next = [...state.openProjectIds];
        const fromIdx = next.indexOf(fromProjectId);
        const toIdx = next.indexOf(toProjectId);
        if (fromIdx === -1 || toIdx === -1) return state;
        const [moved] = next.splice(fromIdx, 1);
        next.splice(toIdx, 0, moved);
        saveUiPrefs({ openProjectIds: next });
        return { openProjectIds: next };
      });
    },

    reorderSessions: (projectId, fromSessionId, toSessionId) => {
      if (fromSessionId === toSessionId) return;
      set((state) => {
        const list = [...(state.sessionsByProject[projectId] ?? [])];
        const fromIdx = list.findIndex((s) => s.id === fromSessionId);
        const toIdx = list.findIndex((s) => s.id === toSessionId);
        if (fromIdx === -1 || toIdx === -1) return state;
        const [moved] = list.splice(fromIdx, 1);
        list.splice(toIdx, 0, moved);
        const prevMap = loadUiPrefs().sessionOrderByProject ?? {};
        saveUiPrefs({
          sessionOrderByProject: {
            ...prevMap,
            [projectId]: list.map((s) => s.id),
          },
        });
        return {
          sessionsByProject: {
            ...state.sessionsByProject,
            [projectId]: list,
          },
        };
      });
    },

    refreshDiscoveredProjects: async () => {
      const { client } = get();
      const discoveredProjects = await client.discoverProjects();
      set({ discoveredProjects });
    },

    pickDirectory: async () => {
      const { client } = get();
      return client.pickDirectory();
    },

    addProject: async (name, path, defaultAgent) => {
      const { client } = get();
      const project = await client.addProject(name, path, defaultAgent);
      set((state) => ({
        projects: [...state.projects, project],
      }));
      await get().selectProject(project.id);
      return project;
    },

    deleteProject: async (projectId, purgeCliSessions) => {
      const { client, projects, openProjectIds, activeProjectId } = get();
      await client.deleteProject(projectId, purgeCliSessions);
      const remaining = projects.filter((p) => p.id !== projectId);
      const remainingOpen = openProjectIds.filter((id) => id !== projectId);
      saveUiPrefs({ openProjectIds: remainingOpen });
      set((state) => {
        const nextSessions = { ...state.sessionsByProject };
        delete nextSessions[projectId];
        return {
          projects: remaining,
          openProjectIds: remainingOpen,
          sessionsByProject: nextSessions,
          activeProjectId: activeProjectId === projectId ? (remainingOpen[0] ?? null) : activeProjectId,
          activeSessionId: activeProjectId === projectId ? null : state.activeSessionId,
        };
      });
      if (activeProjectId === projectId && remainingOpen[0]) {
        await get().selectProject(remainingOpen[0]);
      }
      await get().refreshDiscoveredProjects();
    },

    selectSession: async (sessionId) => {
      const { client, activeProjectId, sessionsByProject } = get();
      set((state) => {
        if (!activeProjectId) return { activeSessionId: sessionId };
        const nextMap = { ...state.activeSessionByProject, [activeProjectId]: sessionId };
        saveUiPrefs({ activeSessionByProject: nextMap });
        return { activeSessionId: sessionId, activeSessionByProject: nextMap };
      });
      if (!activeProjectId) return;
      const session = (sessionsByProject[activeProjectId] ?? []).find((s) => s.id === sessionId);
      if (session?.status === SessionStatus.Sleeping) {
        const snapshot = await client.getSessionSnapshot(sessionId);
        set((state) => ({
          snapshotsBySession: { ...state.snapshotsBySession, [sessionId]: snapshot },
        }));
      }
    },

    createSession: async (name, agentType, cols, rows) => {
      const { client, activeProjectId, terminalCols, terminalRows } = get();
      if (!activeProjectId) {
        throw new Error('No active project selected');
      }
      const created = await client.createSession(
        activeProjectId,
        name,
        agentType,
        cols ?? terminalCols,
        rows ?? terminalRows,
      );
      set((state) => {
        const current = state.sessionsByProject[activeProjectId] ?? [];
        const nextMap = { ...state.activeSessionByProject, [activeProjectId]: created.id };
        saveUiPrefs({ activeSessionByProject: nextMap });
        return {
          sessionsByProject: {
            ...state.sessionsByProject,
            [activeProjectId]: [created, ...current],
          },
          activeSessionId: created.id,
          activeSessionByProject: nextMap,
        };
      });
      return created;
    },

    deleteSession: async (sessionId) => {
      const { client, activeProjectId, activeSessionId } = get();
      await client.deleteSession(sessionId);
      if (!activeProjectId) return;
      set((state) => {
        const remaining = (state.sessionsByProject[activeProjectId] ?? []).filter(
          (s) => s.id !== sessionId,
        );
        return {
          sessionsByProject: { ...state.sessionsByProject, [activeProjectId]: remaining },
          activeSessionId: activeSessionId === sessionId ? (remaining[0]?.id ?? null) : activeSessionId,
        };
      });
    },

    deleteEmptySessions: async () => {
      const { client, activeProjectId, activeSessionId } = get();
      if (!activeProjectId) return 0;
      const count = await client.deleteEmptySessions(activeProjectId);
      const remaining = await client.listSessions(activeProjectId);
      set((state) => ({
        sessionsByProject: { ...state.sessionsByProject, [activeProjectId]: remaining },
        activeSessionId: remaining.some((s) => s.id === activeSessionId)
          ? activeSessionId
          : (remaining[0]?.id ?? null),
      }));
      return count;
    },

    sleepSession: async (sessionId, scrollbackText) => {
      const { client } = get();
      const updated = await client.sleepSession(sessionId, scrollbackText);
      const snapshot = await client.getSessionSnapshot(sessionId);
      set((state) => {
        const ownerProjectId = updated.project_id;
        return {
          sessionsByProject: {
            ...state.sessionsByProject,
            [ownerProjectId]: (state.sessionsByProject[ownerProjectId] ?? []).map((s) =>
              s.id === sessionId ? updated : s,
            ),
          },
          snapshotsBySession: { ...state.snapshotsBySession, [sessionId]: snapshot },
          metricsBySession: {
            ...state.metricsBySession,
            [sessionId]: {
              ram_mb: 0,
              disk_bytes: state.metricsBySession[sessionId]?.disk_bytes ?? 0,
              is_open_externally: state.metricsBySession[sessionId]?.is_open_externally ?? false,
            },
          },
        };
      });
    },

    hibernateIdleSessions: async () => {
      const { client, activeProjectId } = get();
      const slept = await client.hibernateIdleSessions();
      if (slept.length > 0 && activeProjectId) {
        const sessions = await client.listSessions(activeProjectId);
        set((state) => ({
          sessionsByProject: { ...state.sessionsByProject, [activeProjectId]: sessions },
        }));
      }
    },

    wakeSession: async (sessionId, cols, rows) => {
      const { client, activeProjectId, terminalCols, terminalRows, showToast } = get();
      try {
        const updated = await client.wakeSession(
          sessionId,
          cols ?? terminalCols,
          rows ?? terminalRows,
        );
        if (!activeProjectId) return;
        set((state) => ({
          sessionsByProject: {
            ...state.sessionsByProject,
            [activeProjectId]: (state.sessionsByProject[activeProjectId] ?? []).map((s) =>
              s.id === sessionId ? updated : s,
            ),
          },
        }));
      } catch (err) {
        showToast(String(err));
      }
    },

    setSessionTagColor: async (sessionId, color) => {
      const { client, activeProjectId } = get();
      const updated = await client.updateSessionMeta({ session_id: sessionId, tag_color: color });
      if (!activeProjectId) return;
      set((state) => ({
        sessionsByProject: {
          ...state.sessionsByProject,
          [activeProjectId]: (state.sessionsByProject[activeProjectId] ?? []).map((s) =>
            s.id === sessionId ? updated : s,
          ),
        },
      }));
    },

    renameSession: async (sessionId, name) => {
      const { client, activeProjectId } = get();
      const updated = await client.updateSessionMeta({ session_id: sessionId, name });
      if (!activeProjectId) return;
      set((state) => ({
        sessionsByProject: {
          ...state.sessionsByProject,
          [activeProjectId]: (state.sessionsByProject[activeProjectId] ?? []).map((s) =>
            s.id === sessionId ? updated : s,
          ),
        },
      }));
    },

    toggleSessionPin: async (sessionId) => {
      const { client, activeProjectId, sessionsByProject } = get();
      if (!activeProjectId) return;
      const target = (sessionsByProject[activeProjectId] ?? []).find((s) => s.id === sessionId);
      if (!target) return;
      const updated = await client.updateSessionMeta({
        session_id: sessionId,
        pinned: !target.pinned,
      });
      set((state) => ({
        sessionsByProject: {
          ...state.sessionsByProject,
          [activeProjectId]: (state.sessionsByProject[activeProjectId] ?? []).map((s) =>
            s.id === sessionId ? updated : s,
          ),
        },
      }));
    },

    setSessionActivity: (sessionId, nextState) => {
      set((state) => {
        const current = state.activityBySession[sessionId] ?? SessionActivityState.Idle;
        if (current === nextState) return state;
        const next = { ...state.activityBySession };
        if (nextState === SessionActivityState.Idle) {
          delete next[sessionId];
        } else {
          next[sessionId] = nextState;
        }
        return { activityBySession: next };
      });
    },

    refreshMetrics: async () => {
      const { client, activeProjectId } = get();
      if (!activeProjectId) return;
      const metrics = await client.getRuntimeMetrics(activeProjectId);
      set((state) => ({
        metricsBySession: { ...state.metricsBySession, ...metrics },
      }));
    },

    setTheme: (theme) => {
      saveUiPrefs({ theme });
      set({ theme });
    },
    setTerminalFont: (terminalFontFamily, terminalFontSize) => {
      saveUiPrefs({ terminalFontFamily, terminalFontSize });
      set({ terminalFontFamily, terminalFontSize });
    },
    setTerminalAppearance: (terminalLineHeight, cursorStyle, cursorBlink) => {
      saveUiPrefs({ terminalLineHeight, cursorStyle, cursorBlink });
      set({ terminalLineHeight, cursorStyle, cursorBlink });
    },
    setTerminalDimensions: (terminalCols, terminalRows) => set({ terminalCols, terminalRows }),
    toggleCopyOnSelect: () => set((s) => ({ copyOnSelect: !s.copyOnSelect })),
    toggleAutoSleep: () => {
      const next = !get().autoSleepEnabled;
      saveUiPrefs({ autoSleepEnabled: next });
      set({ autoSleepEnabled: next });
      const mins = get().config?.sessions.auto_sleep_minutes ?? 60;
      get().showToast(next ? `Auto-sleep enabled (${mins}m idle)` : 'Auto-sleep disabled');
    },
    togglePromptBar: () => set((s) => ({ promptBarOpen: !s.promptBarOpen })),
    toggleSessionsPanel: () => set((s) => ({ sessionsPanelOpen: !s.sessionsPanelOpen })),
    toggleExplorerPanel: () => set((s) => ({ explorerPanelOpen: !s.explorerPanelOpen })),
    toggleGitDrawer: () => {
      const next = !get().gitDrawerOpen;
      set({ gitDrawerOpen: next, ...(next ? { quickTerminalOpen: false } : {}) });
      if (next) void get().refreshGitStatus();
    },
    toggleQuickTerminal: async () => {
      const { quickTerminalOpen, activeProjectId, client, terminalCols, showToast } = get();
      if (quickTerminalOpen) {
        set({ quickTerminalOpen: false });
        return;
      }
      if (!activeProjectId) {
        showToast('Select a project first');
        return;
      }
      try {
        await client.openQuickTerminal(activeProjectId, terminalCols, 14);
        set((state) => ({
          quickTerminalOpen: true,
          gitDrawerOpen: false,
          quickTerminalProjectIds: state.quickTerminalProjectIds.includes(activeProjectId)
            ? state.quickTerminalProjectIds
            : [...state.quickTerminalProjectIds, activeProjectId],
        }));
      } catch (err) {
        showToast(String(err));
      }
    },
    closeQuickTerminal: async (projectId) => {
      const { client, showToast } = get();
      try {
        await client.closeQuickTerminal(projectId);
      } catch (err) {
        showToast(String(err));
      }
      set((state) => ({
        quickTerminalProjectIds: state.quickTerminalProjectIds.filter((id) => id !== projectId),
        quickTerminalOpen: state.activeProjectId === projectId ? false : state.quickTerminalOpen,
      }));
    },
    markQuickTerminalExited: (projectId) => {
      set((state) => ({
        quickTerminalProjectIds: state.quickTerminalProjectIds.filter((id) => id !== projectId),
        quickTerminalOpen: state.activeProjectId === projectId ? false : state.quickTerminalOpen,
      }));
    },
    refreshGitStatus: async (projectId) => {
      const targetId = projectId ?? get().activeProjectId;
      if (!targetId) return;
      try {
        const status = await get().client.gitStatus(targetId);
        set((state) => ({
          gitStatusByProject: { ...state.gitStatusByProject, [targetId]: status },
        }));
      } catch {
        // Ignore git errors for non-repository folders.
      }
    },
    checkoutBranch: async (branchName) => {
      const { client, activeProjectId, showToast } = get();
      if (!activeProjectId) return;
      try {
        const status = await client.gitCheckout(activeProjectId, branchName);
        set((state) => ({
          gitStatusByProject: { ...state.gitStatusByProject, [activeProjectId]: status },
        }));
        showToast(`Switched to branch ${branchName}`);
      } catch (err) {
        showToast(String(err));
      }
    },
    createBranch: async (branchName) => {
      const { client, activeProjectId, showToast } = get();
      if (!activeProjectId) return;
      try {
        const status = await client.gitCreateBranch(activeProjectId, branchName);
        set((state) => ({
          gitStatusByProject: { ...state.gitStatusByProject, [activeProjectId]: status },
        }));
        showToast(`Created branch ${branchName}`);
      } catch (err) {
        showToast(String(err));
      }
    },
    openFilePreview: async (source, name, relativePath) => {
      const { client, activeProjectId, activeSessionId, showToast } = get();
      try {
        let content = '';
        if (source === 'project' && activeProjectId) {
          content = await client.readProjectFile(activeProjectId, relativePath);
        } else if (source === 'brain' && activeSessionId) {
          content = await client.readBrainFile(activeSessionId, relativePath);
        } else {
          return;
        }
        set({ previewFile: { source, name, relativePath, content } });
      } catch (err) {
        showToast(String(err));
      }
    },
    openIssuePreview: (issue) => {
      const metaLines = [
        `- **Status**: ${issue.status}`,
        issue.issue_type ? `- **Type**: ${issue.issue_type}` : null,
        issue.assignee ? `- **Assignee**: ${issue.assignee}` : null,
        issue.epic_key ? `- **Epic**: ${issue.epic_key}` : null,
        issue.fix_versions.length > 0
          ? `- **Release**: ${issue.fix_versions.join(', ')}`
          : null,
        issue.url ? `- **URL**: ${issue.url}` : null,
      ].filter(Boolean);

      const content = [
        `# ${issue.key}: ${issue.title}`,
        '',
        ...metaLines,
        '',
        '## Description',
        '',
        issue.description?.trim() ? issue.description : '_No description provided._',
      ].join('\n');

      set({
        previewFile: {
          source: 'project',
          name: `${issue.key}.md`,
          relativePath: issue.key,
          content,
        },
      });
    },
    closeFilePreview: () => set({ previewFile: null }),
    queuePromptInsert: (pendingPromptInsert) => set({ pendingPromptInsert }),
    setRightPanelTab: (tab) => {
      set((state) => ({
        rightPanelTab: state.rightPanelTab === tab ? null : tab,
      }));
    },
    refreshIntelligence: async (projectId, agentType) => {
      const state = get();
      const targetProjectId = projectId ?? state.activeProjectId;
      if (!targetProjectId) return;
      const activeSession = (state.sessionsByProject[targetProjectId] ?? []).find(
        (s) => s.id === state.activeSessionId,
      );
      const targetAgent = agentType ?? activeSession?.agent_type;
      const { client, showToast } = state;
      try {
        const [rules, mcpServers, skills] = await Promise.all([
          client.listRules(targetProjectId, targetAgent),
          client.listMcpServers(targetProjectId, targetAgent),
          client.listSkills(targetProjectId, targetAgent),
        ]);
        set({ rules, mcpServers, skills });
      } catch (err) {
        showToast(String(err));
      }
    },
    refreshAgentModels: async (agentType) => {
      const { client } = get();
      try {
        const models = await client.listAgentModels(agentType);
        if (models.length > 0) {
          set((state) => ({
            modelsByAgent: { ...state.modelsByAgent, [agentType]: models },
          }));
        }
      } catch {
        // Keep fallback presets silently when CLI is offline or unsupported.
      }
    },
    toggleRule: async (rulePath, enabled) => {
      const { client, showToast } = get();
      try {
        await client.toggleRule(rulePath, enabled);
        await get().refreshIntelligence();
        showToast(enabled ? 'Rule enabled' : 'Rule disabled');
      } catch (err) {
        showToast(String(err));
      }
    },
    toggleMcpServer: async (sourcePath, serverName, enabled) => {
      const { client, showToast } = get();
      try {
        await client.toggleMcpServer(sourcePath, serverName, enabled);
        await get().refreshIntelligence();
        showToast(`${serverName} ${enabled ? 'enabled' : 'disabled'}`);
      } catch (err) {
        showToast(String(err));
      }
    },
    refreshTrackerConfig: async (projectId) => {
      const targetProjectId = projectId ?? get().activeProjectId;
      if (!targetProjectId) return;
      const { client } = get();
      try {
        const trackerConfig = await client.getTrackerConfig(targetProjectId);
        set({ trackerConfig });
      } catch {
        // Ignore if unavailable.
      }
    },
    configureIssueTracker: async (input, projectId) => {
      const targetProjectId = projectId ?? get().activeProjectId;
      if (!targetProjectId) return;
      const { client, showToast } = get();
      set({ issuesError: null });
      try {
        const trackerConfig = await client.configureIssueTracker(targetProjectId, input);
        set({ trackerConfig });
        if (trackerConfig.configured) {
          showToast(`Connected to ${trackerConfig.tracker_kind}`);
          await get().refreshIssues(undefined, targetProjectId);
        } else {
          set({
            issuesResponse: {
              provider: trackerConfig.tracker_kind,
              configured: false,
              issues: [],
              available_statuses: [],
              available_releases: [],
            },
          });
          showToast('Tracker settings saved');
        }
      } catch (err) {
        const msg = String(err);
        set({ issuesError: msg });
        showToast(msg);
      }
    },
    refreshIssues: async (filter, projectId) => {
      const targetProjectId = projectId ?? get().activeProjectId;
      if (!targetProjectId) return;
      const { client } = get();
      set({ issuesError: null });
      try {
        const issuesResponse = await client.listIssues(targetProjectId, filter);
        set({ issuesResponse, issuesError: null });
      } catch (err) {
        set({ issuesError: String(err) });
      }
    },
    updateSessionSettings: async (sessionId, settings) => {
      const { client, showToast } = get();
      try {
        const updated = await client.updateSessionMeta({
          session_id: sessionId,
          ...settings,
        });
        set((state) => {
          const list = state.sessionsByProject[updated.project_id] ?? [];
          return {
            sessionsByProject: {
              ...state.sessionsByProject,
              [updated.project_id]: list.map((s) => (s.id === updated.id ? updated : s)),
            },
          };
        });
        showToast('Session settings saved');
      } catch (err) {
        showToast(String(err));
      }
    },
    handoffSession: async (sourceSessionId, targetAgent, note) => {
      const { client, terminalCols, terminalRows, showToast } = get();
      try {
        const res = await client.handoffSession(
          sourceSessionId,
          targetAgent,
          note,
          terminalCols,
          terminalRows,
        );
        const created = res.session;
        set((state) => ({
          sessionsByProject: {
            ...state.sessionsByProject,
            [created.project_id]: [created, ...(state.sessionsByProject[created.project_id] ?? [])],
          },
          activeSessionId: created.id,
          promptBarOpen: true,
          pendingPromptInsert: res.summary_preview,
        }));
        showToast(`Handed off to ${targetAgent} — review & press Enter in PromptBar`);
      } catch (err) {
        showToast(String(err));
      }
    },
    togglePicker: () => set((s) => ({ pickerActive: !s.pickerActive })),
    showToast: (toastMessage) => set({ toastMessage }),
  }));
}

export const useAppStore = createAppStore();
