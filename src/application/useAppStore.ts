import { create } from 'zustand';

import {
  AgentType,
  CursorStyle,
  SessionStatus,
  SessionTagColor,
  TERMINAL_DEFAULT_LINE_HEIGHT,
  ThemeId,
} from '../domain/enums';
import {
  AppConfig,
  DiscoveredProject,
  GitStatusSummary,
  PreviewFileState,
  Project,
  Session,
  SessionMetrics,
  SessionSnapshot,
} from '../domain/models';
import { BackendClient } from '../domain/ports';
import { createBackendClient } from '../infrastructure/client_factory';

const DEFAULT_COLS = 120;
const DEFAULT_ROWS = 36;
const UI_PREFS_STORAGE_KEY = 'agywarp_ui_prefs_v1';

interface PersistedUiPrefs {
  openProjectIds?: string[];
  theme?: ThemeId;
  terminalFontFamily?: string;
  terminalFontSize?: number;
  terminalLineHeight?: number;
  cursorStyle?: CursorStyle;
  cursorBlink?: boolean;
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
  activeProjectId: string | null;
  activeSessionId: string | null;
  theme: ThemeId;
  terminalFontFamily: string;
  terminalFontSize: number;
  terminalLineHeight: number;
  cursorStyle: CursorStyle;
  cursorBlink: boolean;
  terminalCols: number;
  terminalRows: number;
  copyOnSelect: boolean;
  promptBarOpen: boolean;
  sessionsPanelOpen: boolean;
  explorerPanelOpen: boolean;
  gitDrawerOpen: boolean;
  gitStatusByProject: Record<string, GitStatusSummary>;
  previewFile: PreviewFileState | null;
  pendingPromptInsert: string | null;
  pickerActive: boolean;
  toastMessage: string | null;

  setClient: (client: BackendClient) => void;
  bootstrap: () => Promise<void>;
  selectProject: (projectId: string) => Promise<void>;
  closeProjectTab: (projectId: string) => Promise<void>;
  refreshDiscoveredProjects: () => Promise<void>;
  pickDirectory: () => Promise<string | null>;
  addProject: (name: string, path: string, defaultAgent?: AgentType) => Promise<Project>;
  deleteProject: (projectId: string, purgeCliSessions: boolean) => Promise<void>;
  selectSession: (sessionId: string) => Promise<void>;
  createSession: (name: string, agentType: AgentType, cols?: number, rows?: number) => Promise<Session>;
  deleteSession: (sessionId: string) => Promise<void>;
  deleteEmptySessions: () => Promise<number>;
  sleepSession: (sessionId: string, scrollbackText: string) => Promise<void>;
  hibernateIdleSessions: () => Promise<void>;
  wakeSession: (sessionId: string, cols?: number, rows?: number) => Promise<void>;
  setSessionTagColor: (sessionId: string, color: SessionTagColor | null) => Promise<void>;
  renameSession: (sessionId: string, name: string) => Promise<void>;
  toggleSessionPin: (sessionId: string) => Promise<void>;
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
  togglePromptBar: () => void;
  toggleSessionsPanel: () => void;
  toggleExplorerPanel: () => void;
  toggleGitDrawer: () => void;
  refreshGitStatus: (projectId?: string) => Promise<void>;
  checkoutBranch: (branchName: string) => Promise<void>;
  createBranch: (branchName: string) => Promise<void>;
  openFilePreview: (source: 'project' | 'brain', name: string, relativePath: string) => Promise<void>;
  closeFilePreview: () => void;
  queuePromptInsert: (snippet: string | null) => void;
  togglePicker: () => void;
  showToast: (message: string | null) => void;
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
    activeProjectId: null,
    activeSessionId: null,
    theme: ThemeId.NeonTeal,
    terminalFontFamily: '"JetBrains Mono", "SF Mono", Menlo, monospace',
    terminalFontSize: 13,
    terminalLineHeight: TERMINAL_DEFAULT_LINE_HEIGHT,
    cursorStyle: CursorStyle.Bar,
    cursorBlink: true,
    terminalCols: DEFAULT_COLS,
    terminalRows: DEFAULT_ROWS,
    copyOnSelect: true,
    promptBarOpen: true,
    sessionsPanelOpen: true,
    explorerPanelOpen: true,
    gitDrawerOpen: false,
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
        discoveredProjects,
        installedAgents,
        theme: prefs.theme ?? config.app.theme,
        terminalFontFamily: prefs.terminalFontFamily ?? config.terminal.font_family,
        terminalFontSize: prefs.terminalFontSize ?? config.terminal.font_size,
        terminalLineHeight: prefs.terminalLineHeight ?? TERMINAL_DEFAULT_LINE_HEIGHT,
        cursorStyle: prefs.cursorStyle ?? CursorStyle.Bar,
        cursorBlink: prefs.cursorBlink ?? true,
        copyOnSelect: config.terminal.copy_on_select,
      });

      if (restoredOpenIds.length > 0) {
        await get().selectProject(restoredOpenIds[0]);
      }
    },

    selectProject: async (projectId) => {
      const { client } = get();
      const [sessions, metrics, git] = await Promise.all([
        client.listSessions(projectId),
        client.getRuntimeMetrics(projectId),
        client.gitStatus(projectId).catch(() => null),
      ]);

      set((state) => {
        const nextOpen = state.openProjectIds.includes(projectId)
          ? state.openProjectIds
          : [...state.openProjectIds, projectId];
        saveUiPrefs({ openProjectIds: nextOpen });
        return {
          activeProjectId: projectId,
          openProjectIds: nextOpen,
          sessionsByProject: { ...state.sessionsByProject, [projectId]: sessions },
          metricsBySession: { ...state.metricsBySession, ...metrics },
          gitStatusByProject: git
            ? { ...state.gitStatusByProject, [projectId]: git }
            : state.gitStatusByProject,
          activeSessionId: sessions[0]?.id ?? null,
          previewFile: null,
        };
      });

      if (sessions[0] && sessions[0].status === SessionStatus.Sleeping) {
        const snapshot = await client.getSessionSnapshot(sessions[0].id);
        set((state) => ({
          snapshotsBySession: { ...state.snapshotsBySession, [sessions[0].id]: snapshot },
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
          set({ activeProjectId: null, activeSessionId: null });
        }
      }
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
      set({ activeSessionId: sessionId });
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
        return {
          sessionsByProject: {
            ...state.sessionsByProject,
            [activeProjectId]: [created, ...current],
          },
          activeSessionId: created.id,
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
    togglePromptBar: () => set((s) => ({ promptBarOpen: !s.promptBarOpen })),
    toggleSessionsPanel: () => set((s) => ({ sessionsPanelOpen: !s.sessionsPanelOpen })),
    toggleExplorerPanel: () => set((s) => ({ explorerPanelOpen: !s.explorerPanelOpen })),
    toggleGitDrawer: () => {
      const next = !get().gitDrawerOpen;
      set({ gitDrawerOpen: next });
      if (next) void get().refreshGitStatus();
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
    closeFilePreview: () => set({ previewFile: null }),
    queuePromptInsert: (pendingPromptInsert) => set({ pendingPromptInsert }),
    togglePicker: () => set((s) => ({ pickerActive: !s.pickerActive })),
    showToast: (toastMessage) => set({ toastMessage }),
  }));
}

export const useAppStore = createAppStore();
