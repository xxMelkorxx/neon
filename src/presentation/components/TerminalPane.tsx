import React, { useEffect, useRef } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { Copy, Moon, Play } from 'lucide-react';

import { useAppStore } from '../../application/useAppStore';
import { SessionStatus, TERMINAL_THEME_PALETTES, ThemeId } from '../../domain/enums';
import { Project, Session } from '../../domain/models';

interface TerminalPaneProps {
  project: Project | null;
  session: Session | null;
  activeSessions: Session[];
  registerScrollbackReader: (sessionId: string, reader: (() => string) | null) => void;
}

interface LiveTerminalInstanceProps {
  sessionId: string;
  visible: boolean;
  registerScrollbackReader: (sessionId: string, reader: (() => string) | null) => void;
}

const RESIZE_DEBOUNCE_MS = 100;
const TERMINAL_LETTER_SPACING = 0;

function buildXtermTheme(themeId: ThemeId) {
  const palette = TERMINAL_THEME_PALETTES[themeId] ?? TERMINAL_THEME_PALETTES[ThemeId.NeonTeal];
  return {
    background: palette.background,
    foreground: palette.foreground,
    cursor: palette.cursor,
    cursorAccent: palette.background,
    selectionBackground: palette.selection,
    black: '#121c24',
    red: '#f87171',
    green: '#4ade80',
    yellow: '#e2b86b',
    blue: '#60a5fa',
    magenta: '#c084fc',
    cyan: '#4ecdc4',
    white: '#dce7ef',
    brightBlack: '#566b7a',
    brightRed: '#fca5a5',
    brightGreen: '#86efac',
    brightYellow: '#fde047',
    brightBlue: '#93c5fd',
    brightMagenta: '#d8b4fe',
    brightCyan: '#67e8f9',
    brightWhite: '#f8fafc',
  };
}

/**
 * Persistent `xterm.js` instance bound to a single active session so switching tabs
 * preserves all terminal output and continues receiving background PTY chunks.
 *
 * @param props - Session ID, visibility flag, and scrollback capture registrar.
 * @returns Mounted terminal container div.
 */
const LiveTerminalInstance: React.FC<LiveTerminalInstanceProps> = ({
  sessionId,
  visible,
  registerScrollbackReader,
}) => {
  const client = useAppStore((s) => s.client);
  const config = useAppStore((s) => s.config);
  const theme = useAppStore((s) => s.theme);
  const terminalFontFamily = useAppStore((s) => s.terminalFontFamily);
  const terminalFontSize = useAppStore((s) => s.terminalFontSize);
  const terminalLineHeight = useAppStore((s) => s.terminalLineHeight);
  const cursorStyle = useAppStore((s) => s.cursorStyle);
  const cursorBlink = useAppStore((s) => s.cursorBlink);
  const copyOnSelect = useAppStore((s) => s.copyOnSelect);
  const showToast = useAppStore((s) => s.showToast);

  const hostRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const lastSizeRef = useRef<{ cols: number; rows: number }>({ cols: 0, rows: 0 });
  const pinBottomUntilRef = useRef<number>(0);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const copyEnabledRef = useRef(copyOnSelect);
  copyEnabledRef.current = copyOnSelect;

  useEffect(() => {
    if (!hostRef.current) return;

    const term = new Terminal({
      fontFamily: terminalFontFamily,
      fontSize: terminalFontSize,
      lineHeight: terminalLineHeight,
      letterSpacing: TERMINAL_LETTER_SPACING,
      fontWeight: '400',
      fontWeightBold: '600',
      scrollback: config?.terminal.scrollback_lines ?? 10000,
      cursorStyle,
      cursorWidth: 2,
      cursorBlink,
      theme: buildXtermTheme(theme),
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(hostRef.current);

    // Send Meta+Enter on Shift+Enter and block keypress/keyup so xterm does not also emit `\r`.
    term.attachCustomKeyEventHandler((ev) => {
      if (ev.key === 'Enter' && ev.shiftKey && !ev.metaKey && !ev.ctrlKey) {
        if (ev.type === 'keydown') {
          void client.ptyWrite(sessionId, '\x1b\r');
        }
        return false;
      }
      return true;
    });

    const syncSize = () => {
      if (!visibleRef.current || !hostRef.current || hostRef.current.clientWidth === 0) return;
      const buf = term.buffer.active;
      const wasAtBottom = buf.baseY === 0 || buf.baseY - buf.viewportY <= 5;
      fitAddon.fit();
      if (wasAtBottom) {
        pinBottomUntilRef.current = Date.now() + 600;
        term.scrollToBottom();
      }
      if (term.cols !== lastSizeRef.current.cols || term.rows !== lastSizeRef.current.rows) {
        lastSizeRef.current = { cols: term.cols, rows: term.rows };
        void client.ptyResize(sessionId, term.cols, term.rows);
      }
    };

    syncSize();
    const rafId = window.requestAnimationFrame(syncSize);
    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (termRef.current === term) {
          term.clearTextureAtlas();
          syncSize();
        }
      });
    }

    termRef.current = term;
    fitRef.current = fitAddon;

    const dataDisposable = term.onData((data) => {
      void client.ptyWrite(sessionId, data);
    });

    const selectionDisposable = term.onSelectionChange(() => {
      if (!copyEnabledRef.current || !visibleRef.current) return;
      const text = term.getSelection().trim();
      if (text.length > 0 && navigator.clipboard) {
        void navigator.clipboard.writeText(text).then(() => {
          showToast(`Copied (${text.length} chars)`);
        });
      }
    });

    registerScrollbackReader(sessionId, () => {
      const buf = term.buffer.active;
      const lines: string[] = [];
      for (let i = 0; i < buf.length; i += 1) {
        const line = buf.getLine(i);
        if (line) lines.push(line.translateToString(true));
      }
      return lines.join('\n');
    });

    let cancelled = false;
    let unlisten: (() => void) | null = null;
    void client
      .onPtyOutput((ev) => {
        if (!cancelled && ev.session_id === sessionId) {
          term.write(ev.data, () => {
            if (!cancelled && Date.now() < pinBottomUntilRef.current) {
              term.scrollToBottom();
            }
          });
        }
      })
      .then((fn) => {
        if (cancelled) {
          fn();
        } else {
          unlisten = fn;
        }
      });

    let timer: number | undefined;
    const debounceMs = config?.terminal.resize_debounce_ms ?? RESIZE_DEBOUNCE_MS;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(syncSize, debounceMs);
    });
    observer.observe(hostRef.current);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timer);
      observer.disconnect();
      dataDisposable.dispose();
      selectionDisposable.dispose();
      registerScrollbackReader(sessionId, null);
      if (unlisten) unlisten();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [sessionId, client, config, registerScrollbackReader, showToast]);

  // Refit and focus immediately when switching back to this active session.
  useEffect(() => {
    if (!visible || !termRef.current || !fitRef.current) return;
    const term = termRef.current;
    const fit = fitRef.current;
    const raf = window.requestAnimationFrame(() => {
      const buf = term.buffer.active;
      const wasAtBottom = buf.viewportY >= buf.baseY - 1;
      fit.fit();
      if (wasAtBottom) term.scrollToBottom();
      if (term.cols !== lastSizeRef.current.cols || term.rows !== lastSizeRef.current.rows) {
        lastSizeRef.current = { cols: term.cols, rows: term.rows };
        void client.ptyResize(sessionId, term.cols, term.rows);
      }
      term.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [visible, sessionId, client]);

  useEffect(() => {
    if (!termRef.current || !fitRef.current) return;
    const term = termRef.current;
    const fontChanged =
      term.options.fontFamily !== terminalFontFamily ||
      term.options.fontSize !== terminalFontSize ||
      term.options.lineHeight !== terminalLineHeight;

    term.options.cursorStyle = cursorStyle;
    term.options.cursorBlink = cursorBlink;
    term.options.theme = buildXtermTheme(theme);

    if (fontChanged) {
      const buf = term.buffer.active;
      const wasAtBottom = buf.viewportY >= buf.baseY - 1;
      term.options.fontFamily = terminalFontFamily;
      term.options.fontSize = terminalFontSize;
      term.options.lineHeight = terminalLineHeight;
      term.clearTextureAtlas();
      if (visibleRef.current) {
        fitRef.current.fit();
        if (wasAtBottom) term.scrollToBottom();
        lastSizeRef.current = { cols: term.cols, rows: term.rows };
        void client.ptyResize(sessionId, term.cols, term.rows);
      }
    }
  }, [
    terminalFontFamily,
    terminalFontSize,
    terminalLineHeight,
    cursorStyle,
    cursorBlink,
    theme,
    sessionId,
    client,
  ]);

  return (
    <div
      ref={hostRef}
      style={{
        width: '100%',
        height: '100%',
        display: visible ? 'block' : 'none',
      }}
    />
  );
};

/**
 * Terminal workspace hosting persistent live `xterm.js` instances for all active sessions,
 * plus hibernation banner and snapshot viewer for sleeping sessions.
 *
 * @param props - Active project, selected session, all active sessions, and scrollback registrar.
 * @returns Rendered terminal pane.
 */
export const TerminalPane: React.FC<TerminalPaneProps> = ({
  project,
  session,
  activeSessions,
  registerScrollbackReader,
}) => {
  const terminalFontSize = useAppStore((s) => s.terminalFontSize);
  const terminalLineHeight = useAppStore((s) => s.terminalLineHeight);
  const snapshotsBySession = useAppStore((s) => s.snapshotsBySession);
  const metricsBySession = useAppStore((s) => s.metricsBySession);
  const setTerminalDimensions = useAppStore((s) => s.setTerminalDimensions);
  const wakeSession = useAppStore((s) => s.wakeSession);
  const showToast = useAppStore((s) => s.showToast);

  const outerHostRef = useRef<HTMLDivElement | null>(null);

  const sessionId = session?.id ?? null;
  const isSleeping = session?.status === SessionStatus.Sleeping;
  const isOpenExternally = Boolean(sessionId && metricsBySession[sessionId]?.is_open_externally);

  useEffect(() => {
    const el = outerHostRef.current;
    if (!el) return;
    const measure = () => {
      const style = window.getComputedStyle(el);
      const innerW =
        el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const innerH =
        el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      const cellW = terminalFontSize * 0.61 + TERMINAL_LETTER_SPACING;
      const cellH = terminalFontSize * terminalLineHeight;
      const cols = Math.max(40, Math.floor(innerW / cellW));
      const rows = Math.max(12, Math.floor(innerH / cellH));
      setTerminalDimensions(cols, rows);
    };
    measure();
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, [terminalFontSize, terminalLineHeight, setTerminalDimensions]);

  const snapshot = sessionId ? snapshotsBySession[sessionId] : null;

  return (
    <>
      <div className="term-header" data-component="TerminalHeader">
        <div className="term-path">
          <span>{project?.path ?? 'No project selected'}</span>
          {session && (
            <>
              <span>·</span>
              <span className="term-cmd-badge">{session.agent_type}</span>
              <button
                type="button"
                className="term-uuid-pill"
                title="Click to copy session UUID"
                onClick={() => {
                  const uuid = session.external_uuid ?? session.id;
                  if (navigator.clipboard) void navigator.clipboard.writeText(uuid);
                  showToast(`Copied UUID: ${uuid}`);
                }}
              >
                <span>{session.external_uuid ?? session.id}</span>
                <Copy size={10} strokeWidth={1.7} />
              </button>
            </>
          )}
        </div>
      </div>

      {session && isSleeping && (
        <div className="sleep-banner" data-component="SleepBanner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Moon size={14} strokeWidth={1.7} />
            <span>
              {isOpenExternally
                ? 'Already open in another terminal — close it there to avoid conflicts'
                : 'Session is sleeping (PTY closed · 0 MB RAM)'}
            </span>
          </div>
          <button
            type="button"
            className="btn-primary"
            disabled={isOpenExternally}
            style={isOpenExternally ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
            onClick={() => void wakeSession(session.id)}
          >
            <Play size={12} strokeWidth={1.7} />
            <span>{isOpenExternally ? 'Open Externally' : 'Wake (--resume)'}</span>
          </button>
        </div>
      )}

      <div ref={outerHostRef} className="terminal-host" data-component="XtermViewport">
        {activeSessions.map((activeSess) => (
          <LiveTerminalInstance
            key={activeSess.id}
            sessionId={activeSess.id}
            visible={!isSleeping && sessionId === activeSess.id}
            registerScrollbackReader={registerScrollbackReader}
          />
        ))}

        {!session && <div className="snapshot-view">Create or select a session to start.</div>}
        {session && isSleeping && (
          <div className="snapshot-view">
            {snapshot?.scrollback_text || 'No saved scrollback snapshot.'}
          </div>
        )}
      </div>
    </>
  );
};
