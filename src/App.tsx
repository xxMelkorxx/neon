import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Terminal as TerminalIcon } from 'lucide-react';

import { useAppStore } from './application/useAppStore';
import {
  SESSIONS_PANEL_DEFAULT_WIDTH,
  SESSIONS_PANEL_MAX_WIDTH,
  SESSIONS_PANEL_MIN_WIDTH,
  SessionStatus,
} from './domain/enums';
import { DevPicker } from './presentation/components/DevPicker';
import { PromptBar } from './presentation/components/PromptBar';
import { SessionsPanel } from './presentation/components/SessionsPanel';
import { StatusBar } from './presentation/components/StatusBar';
import { TerminalPane } from './presentation/components/TerminalPane';
import { TopBar } from './presentation/components/TopBar';

const METRICS_POLL_MS = 5000;
const IDLE_CHECK_POLL_MS = 30000;
const TOAST_TTL_MS = 2200;

/**
 * Root desktop shell assembling all Phase 1 MVP panels.
 *
 * @returns Rendered application shell.
 */
export const App: React.FC = () => {
  const client = useAppStore((s) => s.client);
  const bootstrap = useAppStore((s) => s.bootstrap);
  const refreshMetrics = useAppStore((s) => s.refreshMetrics);
  const sleepSession = useAppStore((s) => s.sleepSession);
  const hibernateIdleSessions = useAppStore((s) => s.hibernateIdleSessions);
  const projects = useAppStore((s) => s.projects);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const activeSessionId = useAppStore((s) => s.activeSessionId);
  const sessionsByProject = useAppStore((s) => s.sessionsByProject);
  const sessionsPanelOpen = useAppStore((s) => s.sessionsPanelOpen);
  const toggleSessionsPanel = useAppStore((s) => s.toggleSessionsPanel);
  const theme = useAppStore((s) => s.theme);
  const toastMessage = useAppStore((s) => s.toastMessage);
  const showToast = useAppStore((s) => s.showToast);

  const scrollbackReadersRef = useRef<Map<string, () => string>>(new Map());
  const [sessionsWidth, setSessionsWidth] = useState(SESSIONS_PANEL_DEFAULT_WIDTH);
  const [draggingResizer, setDraggingResizer] = useState(false);

  const handleSessionsResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    setDraggingResizer(true);
    const startX = e.clientX;
    const startW = sessionsWidth;

    const onMove = (ev: MouseEvent) => {
      const next = Math.max(
        SESSIONS_PANEL_MIN_WIDTH,
        Math.min(SESSIONS_PANEL_MAX_WIDTH, startW + (ev.clientX - startX)),
      );
      setSessionsWidth(next);
    };
    const onUp = () => {
      setDraggingResizer(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const registerScrollbackReader = useCallback((sessionId: string, reader: () => string) => {
    scrollbackReadersRef.current.set(sessionId, reader);
  }, []);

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
    const id = window.setInterval(() => {
      void hibernateIdleSessions();
    }, IDLE_CHECK_POLL_MS);
    return () => window.clearInterval(id);
  }, [hibernateIdleSessions]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void client
      .onPtyExit((ev) => {
        const snapshot = captureScrollback(ev.session_id);
        void sleepSession(ev.session_id, snapshot).then(() => {
          showToast('Session exited and hibernated (0 MB RAM)');
        });
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      if (unlisten) unlisten();
    };
  }, [client, captureScrollback, sleepSession, showToast]);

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
        </aside>

        {sessionsPanelOpen && (
          <>
            <SessionsPanel width={sessionsWidth} onCaptureScrollback={captureScrollback} />
            <div
              className={`resizer-v ${draggingResizer ? 'dragging' : ''}`}
              onMouseDown={handleSessionsResizeStart}
            />
          </>
        )}

        <main className="center-col" data-component="TerminalWorkspace">
          <TerminalPane
            project={activeProject}
            session={activeSession}
            activeSessions={allActiveSessions}
            registerScrollbackReader={registerScrollbackReader}
          />
          <PromptBar session={activeSession} onCaptureScrollback={captureScrollback} />
        </main>
      </div>

      <StatusBar session={activeSession} />
      <DevPicker />
      {toastMessage && <div className="toast">{toastMessage}</div>}
    </div>
  );
};
