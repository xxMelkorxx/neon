import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FolderTree, GitBranch, SquareTerminal, Terminal as TerminalIcon } from 'lucide-react';

import { useAppStore } from './application/useAppStore';
import {
  QUICK_TERM_PREFIX,
  SESSIONS_PANEL_DEFAULT_WIDTH,
  SESSIONS_PANEL_MAX_WIDTH,
  SESSIONS_PANEL_MIN_WIDTH,
  SessionStatus,
} from './domain/enums';
import { DevPicker } from './presentation/components/DevPicker';
import { FileExplorerPanel } from './presentation/components/FileExplorerPanel';
import { FilePreviewPane } from './presentation/components/FilePreviewPane';
import { GitBottomDrawer } from './presentation/components/GitBottomDrawer';
import { PromptBar } from './presentation/components/PromptBar';
import { QuickTerminalDrawer } from './presentation/components/QuickTerminalDrawer';
import { RightToolPanel } from './presentation/components/RightToolPanel';
import { RightToolRail } from './presentation/components/RightToolRail';
import { SessionsPanel } from './presentation/components/SessionsPanel';
import { StatusBar } from './presentation/components/StatusBar';
import { TerminalPane } from './presentation/components/TerminalPane';
import { TopBar } from './presentation/components/TopBar';

const METRICS_POLL_MS = 5000;
const TOAST_TTL_MS = 2200;

const EXPLORER_DEFAULT_WIDTH = 230;
const EXPLORER_MIN_WIDTH = 170;
const EXPLORER_MAX_WIDTH = 420;

const PREVIEW_DEFAULT_WIDTH = 380;
const PREVIEW_MIN_WIDTH = 240;
const PREVIEW_MAX_WIDTH = 640;

const GIT_DEFAULT_HEIGHT = 175;
const GIT_MIN_HEIGHT = 120;
const GIT_MAX_HEIGHT = 360;

const RIGHT_PANEL_DEFAULT_WIDTH = 300;
const RIGHT_PANEL_MIN_WIDTH = 220;
const RIGHT_PANEL_MAX_WIDTH = 500;

/**
 * Root desktop shell assembling Phase 1 + Phase 2 panels
 * (TopBar, LeftToolRail, Sessions, File Explorer, Terminal, File Preview, Git Drawer).
 *
 * @returns Rendered application shell.
 */
export const App: React.FC = () => {
  const client = useAppStore((s) => s.client);
  const config = useAppStore((s) => s.config);
  const bootstrap = useAppStore((s) => s.bootstrap);
  const refreshMetrics = useAppStore((s) => s.refreshMetrics);
  const sleepSession = useAppStore((s) => s.sleepSession);
  const autoSleepEnabled = useAppStore((s) => s.autoSleepEnabled);
  const hibernateIdleSessions = useAppStore((s) => s.hibernateIdleSessions);
  const projects = useAppStore((s) => s.projects);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const activeSessionId = useAppStore((s) => s.activeSessionId);
  const sessionsByProject = useAppStore((s) => s.sessionsByProject);
  const sessionsPanelOpen = useAppStore((s) => s.sessionsPanelOpen);
  const explorerPanelOpen = useAppStore((s) => s.explorerPanelOpen);
  const gitDrawerOpen = useAppStore((s) => s.gitDrawerOpen);
  const quickTerminalOpen = useAppStore((s) => s.quickTerminalOpen);
  const rightPanelTab = useAppStore((s) => s.rightPanelTab);
  const previewFile = useAppStore((s) => s.previewFile);
  const toggleSessionsPanel = useAppStore((s) => s.toggleSessionsPanel);
  const toggleExplorerPanel = useAppStore((s) => s.toggleExplorerPanel);
  const toggleGitDrawer = useAppStore((s) => s.toggleGitDrawer);
  const toggleQuickTerminal = useAppStore((s) => s.toggleQuickTerminal);
  const markQuickTerminalExited = useAppStore((s) => s.markQuickTerminalExited);
  const theme = useAppStore((s) => s.theme);
  const toastMessage = useAppStore((s) => s.toastMessage);
  const showToast = useAppStore((s) => s.showToast);

  const scrollbackReadersRef = useRef<Map<string, () => string>>(new Map());
  const [sessionsWidth, setSessionsWidth] = useState(SESSIONS_PANEL_DEFAULT_WIDTH);
  const [explorerWidth, setExplorerWidth] = useState(EXPLORER_DEFAULT_WIDTH);
  const [previewWidth, setPreviewWidth] = useState(PREVIEW_DEFAULT_WIDTH);
  const [rightPanelWidth, setRightPanelWidth] = useState(RIGHT_PANEL_DEFAULT_WIDTH);
  const [gitHeight, setGitHeight] = useState(GIT_DEFAULT_HEIGHT);
  const [activeDrag, setActiveDrag] = useState<string | null>(null);

  const startHorizontalDrag = (
    key: string,
    currentVal: number,
    min: number,
    max: number,
    invert: boolean,
    setter: (v: number) => void,
  ) => (e: React.MouseEvent) => {
    e.preventDefault();
    setActiveDrag(key);
    const startX = e.clientX;
    const onMove = (ev: MouseEvent) => {
      const dx = invert ? startX - ev.clientX : ev.clientX - startX;
      setter(Math.max(min, Math.min(max, currentVal + dx)));
    };
    const onUp = () => {
      setActiveDrag(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startGitResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setActiveDrag('git');
    const startY = e.clientY;
    const startH = gitHeight;
    const onMove = (ev: MouseEvent) => {
      setGitHeight(Math.max(GIT_MIN_HEIGHT, Math.min(GIT_MAX_HEIGHT, startH + (startY - ev.clientY))));
    };
    const onUp = () => {
      setActiveDrag(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const registerScrollbackReader = useCallback(
    (sessionId: string, reader: (() => string) | null) => {
      if (reader) {
        scrollbackReadersRef.current.set(sessionId, reader);
      } else {
        scrollbackReadersRef.current.delete(sessionId);
      }
    },
    [],
  );

  const captureScrollback = useCallback((sessionId: string): string => {
    const reader = scrollbackReadersRef.current.get(sessionId);
    return reader ? reader() : '';
  }, []);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    const id = window.setInterval(() => {
      void refreshMetrics();
    }, METRICS_POLL_MS);
    return () => window.clearInterval(id);
  }, [refreshMetrics]);

  useEffect(() => {
    if (!autoSleepEnabled) return;
    const intervalMs = (config?.sessions.idle_check_interval_sec ?? 30) * 1000;
    const id = window.setInterval(() => {
      void hibernateIdleSessions();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [autoSleepEnabled, config?.sessions.idle_check_interval_sec, hibernateIdleSessions]);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    void client
      .onPtyExit((ev) => {
        if (cancelled) return;
        if (ev.session_id.startsWith(QUICK_TERM_PREFIX)) {
          markQuickTerminalExited(ev.session_id.slice(QUICK_TERM_PREFIX.length));
          return;
        }
        const snapshot = captureScrollback(ev.session_id);
        void sleepSession(ev.session_id, snapshot).then(() => {
          showToast('Session exited and hibernated (0 MB RAM)');
        });
      })
      .then((fn) => {
        if (cancelled) {
          fn();
        } else {
          unlisten = fn;
        }
      });
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [client, captureScrollback, sleepSession, markQuickTerminalExited, showToast]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => showToast(null), TOAST_TTL_MS);
    return () => window.clearTimeout(timer);
  }, [toastMessage, showToast]);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;
  const activeSession =
    (activeProjectId ? sessionsByProject[activeProjectId] : [])?.find(
      (s) => s.id === activeSessionId,
    ) ?? null;
  const allActiveSessions = Object.values(sessionsByProject)
    .flat()
    .filter((s) => s.status === SessionStatus.Active);

  return (
    <div className="app-shell" data-component="AppShell">
      <TopBar />

      <div className="workspace">
        <aside className="rail" data-component="LeftToolRail">
          <button
            type="button"
            className={`rail-btn ${sessionsPanelOpen ? 'active' : ''}`}
            onClick={toggleSessionsPanel}
            title="Toggle Sessions Panel"
          >
            <TerminalIcon size={15} strokeWidth={1.7} />
          </button>
          <button
            type="button"
            className={`rail-btn ${explorerPanelOpen ? 'active' : ''}`}
            onClick={toggleExplorerPanel}
            title="Toggle File Explorer (Project & Brain)"
          >
            <FolderTree size={15} strokeWidth={1.7} />
          </button>
          <div style={{ flex: 1 }} />
          <button
            type="button"
            className={`rail-btn ${quickTerminalOpen ? 'active' : ''}`}
            onClick={() => void toggleQuickTerminal()}
            title="Toggle Quick Terminal (zsh)"
          >
            <SquareTerminal size={15} strokeWidth={1.7} />
          </button>
          <button
            type="button"
            className={`rail-btn ${gitDrawerOpen ? 'active' : ''}`}
            onClick={toggleGitDrawer}
            title="Toggle Git Branches Drawer"
          >
            <GitBranch size={15} strokeWidth={1.7} />
          </button>
        </aside>

        {sessionsPanelOpen && (
          <>
            <SessionsPanel width={sessionsWidth} onCaptureScrollback={captureScrollback} />
            <div
              className={`resizer-v ${activeDrag === 'sessions' ? 'dragging' : ''}`}
              onMouseDown={startHorizontalDrag(
                'sessions',
                sessionsWidth,
                SESSIONS_PANEL_MIN_WIDTH,
                SESSIONS_PANEL_MAX_WIDTH,
                false,
                setSessionsWidth,
              )}
            />
          </>
        )}

        {explorerPanelOpen && (
          <>
            <FileExplorerPanel
              width={explorerWidth}
              project={activeProject}
              session={activeSession}
            />
            <div
              className={`resizer-v ${activeDrag === 'explorer' ? 'dragging' : ''}`}
              onMouseDown={startHorizontalDrag(
                'explorer',
                explorerWidth,
                EXPLORER_MIN_WIDTH,
                EXPLORER_MAX_WIDTH,
                false,
                setExplorerWidth,
              )}
            />
          </>
        )}

        <div className="workspace-main-col">
          <div className="workspace-center-row">
            <main className="center-col" data-component="TerminalWorkspace">
              <TerminalPane
                project={activeProject}
                session={activeSession}
                activeSessions={allActiveSessions}
                registerScrollbackReader={registerScrollbackReader}
              />
              <PromptBar session={activeSession} onCaptureScrollback={captureScrollback} />
            </main>

            {previewFile && (
              <>
                <div
                  className={`resizer-v ${activeDrag === 'preview' ? 'dragging' : ''}`}
                  onMouseDown={startHorizontalDrag(
                    'preview',
                    previewWidth,
                    PREVIEW_MIN_WIDTH,
                    PREVIEW_MAX_WIDTH,
                    true,
                    setPreviewWidth,
                  )}
                />
                <FilePreviewPane width={previewWidth} />
              </>
            )}
          </div>

          {(gitDrawerOpen || quickTerminalOpen) && (
            <div
              className={`resizer-h ${activeDrag === 'git' ? 'dragging' : ''}`}
              onMouseDown={startGitResize}
            />
          )}
          {gitDrawerOpen && <GitBottomDrawer height={gitHeight} />}
          <QuickTerminalDrawer height={gitHeight} project={activeProject} />
        </div>

        {rightPanelTab && (
          <>
            <div
              className={`resizer-v ${activeDrag === 'right-panel' ? 'dragging' : ''}`}
              onMouseDown={startHorizontalDrag(
                'right-panel',
                rightPanelWidth,
                RIGHT_PANEL_MIN_WIDTH,
                RIGHT_PANEL_MAX_WIDTH,
                true,
                setRightPanelWidth,
              )}
            />
            <RightToolPanel
              width={rightPanelWidth}
              project={activeProject}
              session={activeSession}
            />
          </>
        )}

        <RightToolRail />
      </div>

      <StatusBar session={activeSession} />
      <DevPicker />
      {toastMessage && <div className="toast">{toastMessage}</div>}
    </div>
  );
};
