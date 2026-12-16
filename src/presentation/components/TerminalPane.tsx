import React, { useEffect, useRef, useState } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import {
  ArrowDown,
  AtSign,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Eye,
  FolderOpen,
  Moon,
  Play,
  RefreshCw,
} from 'lucide-react';

import { useAppStore } from '../../application/useAppStore';
import {
  AgentType,
  SessionActivityState,
  SessionStatus,
  TERMINAL_THEME_PALETTES,
  ThemeId,
} from '../../domain/enums';
import { Project, Session } from '../../domain/models';
import {
  detectApprovalPrompt,
  hasTerminalBellOrOscNotification,
} from '../../utils/attention';
import { handleTerminalClipboardKey, REVEAL_IN_FM_LABEL } from '../../utils/platform';
import {
  findTerminalLinks,
  TerminalLinkMatch,
  toProjectRelativePath,
} from '../../utils/terminalLinks';

interface TerminalContextMenuState {
  x: number;
  y: number;
  sessionId: string;
  link: TerminalLinkMatch | null;
  selection: string;
}

interface TerminalPaneProps {
  project: Project | null;
  session: Session | null;
  activeSessions: Session[];
  registerScrollbackReader: (sessionId: string, reader: (() => string) | null) => void;
}

interface LiveTerminalInstanceProps {
  sessionId: string;
  agentType: AgentType;
  visible: boolean;
  proxyStale: boolean;
  registerScrollbackReader: (sessionId: string, reader: (() => string) | null) => void;
  onOpenContextMenu: (menu: TerminalContextMenuState) => void;
}

const RESIZE_DEBOUNCE_MS = 100;
const BACKGROUND_FLUSH_MS = 150;
const ATTENTION_CHECK_DEBOUNCE_MS = 500;
const DONE_IDLE_DEBOUNCE_MS = 2600;
const ATTENTION_TAIL_LINES = 8;
const APPROVAL_DISMISS_COOLDOWN_MS = 1200;
const TERMINAL_LETTER_SPACING = 0;

export function buildXtermTheme(themeId: ThemeId) {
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
  agentType,
  visible,
  proxyStale,
  registerScrollbackReader,
  onOpenContextMenu,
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
  const setSessionActivity = useAppStore((s) => s.setSessionActivity);
  const showToast = useAppStore((s) => s.showToast);

  const hostRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const lastSizeRef = useRef<{ cols: number; rows: number }>({ cols: 0, rows: 0 });
  const pinBottomUntilRef = useRef<number>(0);
  const isAtBottomRef = useRef<boolean>(true);
  const savedViewportYRef = useRef<number>(0);
  const flushPendingRef = useRef<(() => void) | null>(null);
  const hoveredLinkRef = useRef<TerminalLinkMatch | null>(null);
  const onOpenContextMenuRef = useRef(onOpenContextMenu);
  onOpenContextMenuRef.current = onOpenContextMenu;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const proxyStaleRef = useRef(proxyStale);
  proxyStaleRef.current = proxyStale;
  const copyEnabledRef = useRef(copyOnSelect);
  copyEnabledRef.current = copyOnSelect;
  const [scrolledUp, setScrolledUp] = useState(false);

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

    // Handle Windows/Linux clipboard shortcuts, Shift+Enter newline, and stale SOCKS5 proxy guard.
    term.attachCustomKeyEventHandler((ev) => {
      const clipboardHandled = handleTerminalClipboardKey(
        ev,
        term,
        (text) => void client.ptyWrite(sessionId, text),
        (len) => showToast(`Copied (${len} chars)`),
      );
      if (clipboardHandled === false) {
        return false;
      }
      if (ev.key === 'Enter' && ev.shiftKey && !ev.metaKey && !ev.ctrlKey) {
        if (ev.type === 'keydown') {
          void client.ptyWrite(sessionId, '\x1b\r');
        }
        return false;
      }
      if (
        proxyStaleRef.current &&
        ev.key === 'Enter' &&
        !ev.shiftKey &&
        !ev.metaKey &&
        !ev.ctrlKey
      ) {
        if (ev.type === 'keydown') {
          showToast('SOCKS5 proxy changed — click Reconnect (--resume) before sending');
        }
        return false;
      }
      return true;
    });

    const getViewportEl = (): HTMLElement | null =>
      hostRef.current?.querySelector('.xterm-viewport') as HTMLElement | null;

    const updateScrollState = () => {
      if (!visibleRef.current) return;
      const buf = term.buffer.active;
      const viewportEl = getViewportEl();
      const domScrolledUp = viewportEl
        ? viewportEl.scrollHeight - viewportEl.clientHeight - viewportEl.scrollTop > 24
        : false;
      const bufScrolledUp = buf.baseY > 0 && buf.baseY - buf.viewportY > 2;
      const atBottom = !domScrolledUp && !bufScrolledUp;
      isAtBottomRef.current = atBottom;
      savedViewportYRef.current = buf.viewportY;
      setScrolledUp(!atBottom);
    };

    const syncSize = () => {
      if (!visibleRef.current || !hostRef.current || hostRef.current.clientWidth === 0) return;
      const wasAtBottom = isAtBottomRef.current;
      fitAddon.fit();
      if (wasAtBottom) {
        pinBottomUntilRef.current = Date.now() + 800;
        term.scrollToBottom();
        window.requestAnimationFrame(() => {
          if (termRef.current === term && visibleRef.current && isAtBottomRef.current) {
            term.scrollToBottom();
          }
        });
        setScrolledUp(false);
      } else {
        term.scrollToLine(savedViewportYRef.current);
        updateScrollState();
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

    const isAiAgent = agentType !== AgentType.Zsh;
    let working = isAiAgent;
    let attentionTimer: number | undefined;
    let doneTimer: number | undefined;
    let dismissedTailSignature: string | null = null;
    let dismissedAtTime = 0;
    let pendingSubmitUntil = 0;
    let cancelCooldownUntil = 0;

    if (isAiAgent) {
      setSessionActivity(sessionId, SessionActivityState.Thinking);
    }

    const readApprovalTail = (): string => {
      const buf = term.buffer.active;
      const start = Math.max(0, buf.length - ATTENTION_TAIL_LINES);
      const tail: string[] = [];
      for (let i = start; i < buf.length; i += 1) {
        const line = buf.getLine(i);
        if (line) {
          const text = line.translateToString(true);
          if (text.trim().length > 0) tail.push(text);
        }
      }
      return tail.join('\n');
    };

    const isApprovalNavigationKey = (data: string): boolean =>
      data === '\t' ||
      data === '\x1b[Z' ||
      data === '\x1b[A' ||
      data === '\x1b[B' ||
      data === '\x1b[C' ||
      data === '\x1b[D' ||
      data === '\x1bOA' ||
      data === '\x1bOB' ||
      data === '\x1bOC' ||
      data === '\x1bOD';

    const dataDisposable = term.onData((data) => {
      if (isAiAgent) {
        const cur = useAppStore.getState().activityBySession[sessionId];
        const isCancelKey = data === '\x1b' || data === '\x03';
        if (isCancelKey) {
          if (cur === SessionActivityState.Approval) {
            dismissedTailSignature = readApprovalTail();
            dismissedAtTime = Date.now();
            window.clearTimeout(attentionTimer);
          }
          working = false;
          pendingSubmitUntil = 0;
          cancelCooldownUntil = Date.now() + 900;
          window.clearTimeout(doneTimer);
          setSessionActivity(sessionId, SessionActivityState.Idle);
        } else if (data.includes('\r')) {
          if (cur === SessionActivityState.Approval) {
            dismissedTailSignature = readApprovalTail();
            dismissedAtTime = Date.now();
            window.clearTimeout(attentionTimer);
            setSessionActivity(sessionId, SessionActivityState.Idle);
          } else if (cur === SessionActivityState.Done) {
            setSessionActivity(sessionId, SessionActivityState.Idle);
          }
          // Wait for actual CLI output after Enter so empty Enter presses never trigger Thinking.
          pendingSubmitUntil = Date.now() + 1500;
        } else if (cur === SessionActivityState.Done) {
          setSessionActivity(sessionId, SessionActivityState.Idle);
        } else if (
          cur === SessionActivityState.Approval &&
          !isApprovalNavigationKey(data)
        ) {
          dismissedTailSignature = readApprovalTail();
          dismissedAtTime = Date.now();
          window.clearTimeout(attentionTimer);
          setSessionActivity(sessionId, SessionActivityState.Idle);
        }
      }
      void client.ptyWrite(sessionId, data);
    });
    const scrollDisposable = term.onScroll(() => {
      updateScrollState();
    });
    const viewportEl = getViewportEl();
    const onDomScroll = () => {
      updateScrollState();
    };
    viewportEl?.addEventListener('scroll', onDomScroll, { passive: true });
    const writeParsedDisposable = term.onWriteParsed(() => {
      if (visibleRef.current && Date.now() < pinBottomUntilRef.current) {
        term.scrollToBottom();
        isAtBottomRef.current = true;
        setScrolledUp(false);
      } else {
        updateScrollState();
      }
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

    const linkProviderDisposable = term.registerLinkProvider({
      provideLinks: (bufferLineNumber, callback) => {
        const line = term.buffer.active.getLine(bufferLineNumber - 1);
        if (!line) {
          callback(undefined);
          return;
        }
        const text = line.translateToString(true);
        const matches = findTerminalLinks(text);
        if (matches.length === 0) {
          callback(undefined);
          return;
        }
        callback(
          matches.map((match) => ({
            text: match.raw,
            range: {
              start: { x: match.start + 1, y: bufferLineNumber },
              end: { x: match.end, y: bufferLineNumber },
            },
            decorations: { pointerCursor: true, underline: true },
            hover: () => {
              hoveredLinkRef.current = match;
            },
            leave: () => {
              if (hoveredLinkRef.current === match) {
                hoveredLinkRef.current = null;
              }
            },
            activate: (event) => {
              if (!event.metaKey && !event.ctrlKey) return;
              event.preventDefault();
              onOpenContextMenuRef.current({
                x: event.clientX,
                y: event.clientY,
                sessionId,
                link: match,
                selection: term.getSelection().trim(),
              });
            },
          })),
        );
      },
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
    let pendingChunks: string[] = [];
    let flushHandle: number | null = null;
    let flushIsRaf = false;

    const inspectAttentionTail = () => {
      if (cancelled || !isAiAgent) return;
      if (Date.now() - dismissedAtTime < APPROVAL_DISMISS_COOLDOWN_MS) return;
      const tailText = readApprovalTail();
      if (!detectApprovalPrompt(tailText)) {
        dismissedTailSignature = null;
        return;
      }
      if (dismissedTailSignature !== null && tailText === dismissedTailSignature) {
        return;
      }
      dismissedTailSignature = null;
      working = false;
      window.clearTimeout(doneTimer);
      setSessionActivity(sessionId, SessionActivityState.Approval);
    };

    const scheduleActivityTimers = () => {
      if (!isAiAgent) return;
      window.clearTimeout(attentionTimer);
      attentionTimer = window.setTimeout(inspectAttentionTail, ATTENTION_CHECK_DEBOUNCE_MS);
      window.clearTimeout(doneTimer);
      if (working) {
        doneTimer = window.setTimeout(() => {
          if (cancelled) return;
          const cur = useAppStore.getState().activityBySession[sessionId];
          if (cur === SessionActivityState.Approval) return;
          working = false;
          setSessionActivity(
            sessionId,
            visibleRef.current ? SessionActivityState.Idle : SessionActivityState.Done,
          );
        }, DONE_IDLE_DEBOUNCE_MS);
      }
    };

    const cancelScheduledFlush = () => {
      if (flushHandle === null) return;
      if (flushIsRaf) {
        window.cancelAnimationFrame(flushHandle);
      } else {
        window.clearTimeout(flushHandle);
      }
      flushHandle = null;
    };

    const flushPending = () => {
      cancelScheduledFlush();
      if (cancelled || pendingChunks.length === 0) return;
      const batch = pendingChunks.join('');
      pendingChunks = [];
      term.write(batch, () => {
        if (!cancelled && visibleRef.current && Date.now() < pinBottomUntilRef.current) {
          term.scrollToBottom();
        }
        if (!cancelled) {
          scheduleActivityTimers();
        }
      });
    };
    flushPendingRef.current = flushPending;

    void client
      .onPtyOutput((ev) => {
        if (cancelled || ev.session_id !== sessionId) return;
        if (isAiAgent) {
          const now = Date.now();
          if (!visibleRef.current && hasTerminalBellOrOscNotification(ev.data)) {
            working = false;
            pendingSubmitUntil = 0;
            window.clearTimeout(doneTimer);
            setSessionActivity(sessionId, SessionActivityState.Approval);
          } else if (
            now >= cancelCooldownUntil &&
            (working ||
              (now < pendingSubmitUntil && ev.data.length > 32) ||
              (!visibleRef.current && ev.data.length > 48))
          ) {
            working = true;
            pendingSubmitUntil = 0;
            const cur = useAppStore.getState().activityBySession[sessionId];
            if (cur !== SessionActivityState.Approval) {
              setSessionActivity(sessionId, SessionActivityState.Thinking);
            }
          }
        }
        pendingChunks.push(ev.data);
        if (flushHandle === null) {
          if (visibleRef.current) {
            flushIsRaf = true;
            flushHandle = window.requestAnimationFrame(flushPending);
          } else {
            flushIsRaf = false;
            flushHandle = window.setTimeout(flushPending, BACKGROUND_FLUSH_MS);
          }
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
      cancelScheduledFlush();
      window.clearTimeout(attentionTimer);
      window.clearTimeout(doneTimer);
      flushPendingRef.current = null;
      pendingChunks = [];
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timer);
      observer.disconnect();
      dataDisposable.dispose();
      scrollDisposable.dispose();
      viewportEl?.removeEventListener('scroll', onDomScroll);
      writeParsedDisposable.dispose();
      selectionDisposable.dispose();
      linkProviderDisposable.dispose();
      hoveredLinkRef.current = null;
      registerScrollbackReader(sessionId, null);
      if (unlisten) unlisten();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [sessionId, agentType, client, config, registerScrollbackReader, setSessionActivity, showToast]);

  // Refit, restore scroll position, and focus immediately when switching back to this active session.
  useEffect(() => {
    if (!visible || !termRef.current || !fitRef.current) return;
    if (useAppStore.getState().activityBySession[sessionId] === SessionActivityState.Done) {
      setSessionActivity(sessionId, SessionActivityState.Idle);
    }
    flushPendingRef.current?.();
    const term = termRef.current;
    const fit = fitRef.current;
    const raf = window.requestAnimationFrame(() => {
      const wasAtBottom = isAtBottomRef.current;
      fit.fit();
      term.refresh(0, Math.max(0, term.rows - 1));
      const viewportEl = hostRef.current?.querySelector('.xterm-viewport') as HTMLElement | null;
      if (wasAtBottom) {
        pinBottomUntilRef.current = Date.now() + 800;
        term.scrollToBottom();
        if (viewportEl) viewportEl.scrollTop = viewportEl.scrollHeight;
        window.requestAnimationFrame(() => {
          if (termRef.current === term && visibleRef.current && isAtBottomRef.current) {
            term.scrollToBottom();
            if (viewportEl) viewportEl.scrollTop = viewportEl.scrollHeight;
          }
        });
        setScrolledUp(false);
      } else {
        term.scrollToLine(savedViewportYRef.current);
        const buf = term.buffer.active;
        setScrolledUp(buf.baseY - buf.viewportY > 2);
      }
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

  const handleScrollToBottom = () => {
    const term = termRef.current;
    if (!term) return;
    isAtBottomRef.current = true;
    pinBottomUntilRef.current = Date.now() + 300;
    setScrolledUp(false);
    term.scrollToBottom();
    const viewportEl = hostRef.current?.querySelector('.xterm-viewport') as HTMLElement | null;
    if (viewportEl) {
      viewportEl.scrollTop = viewportEl.scrollHeight;
    }
    term.focus();
  };

  return (
    <div
      style={{
        position: 'absolute',
        inset: '14px 20px',
        visibility: visible ? 'visible' : 'hidden',
        pointerEvents: visible ? 'auto' : 'none',
        zIndex: visible ? 2 : 0,
      }}
    >
      <div
        ref={hostRef}
        style={{ width: '100%', height: '100%' }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onOpenContextMenuRef.current({
            x: e.clientX,
            y: e.clientY,
            sessionId,
            link: hoveredLinkRef.current,
            selection: termRef.current?.getSelection().trim() ?? '',
          });
        }}
      />
      {visible && scrolledUp && (
        <button
          type="button"
          className="term-scroll-bottom-btn"
          title="Scroll to bottom"
          onClick={handleScrollToBottom}
        >
          <ArrowDown size={13} strokeWidth={2} />
          <span>Bottom</span>
        </button>
      )}
    </div>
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
  const client = useAppStore((s) => s.client);
  const terminalFontSize = useAppStore((s) => s.terminalFontSize);
  const terminalLineHeight = useAppStore((s) => s.terminalLineHeight);
  const snapshotsBySession = useAppStore((s) => s.snapshotsBySession);
  const metricsBySession = useAppStore((s) => s.metricsBySession);
  const setTerminalDimensions = useAppStore((s) => s.setTerminalDimensions);
  const sleepSession = useAppStore((s) => s.sleepSession);
  const wakeSession = useAppStore((s) => s.wakeSession);
  const openFilePreview = useAppStore((s) => s.openFilePreview);
  const queuePromptInsert = useAppStore((s) => s.queuePromptInsert);
  const showToast = useAppStore((s) => s.showToast);

  const outerHostRef = useRef<HTMLDivElement | null>(null);
  const [contextMenu, setContextMenu] = useState<TerminalContextMenuState | null>(null);

  useEffect(() => {
    setContextMenu(null);
  }, [session?.id, project?.id]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [contextMenu]);

  const sessionId = session?.id ?? null;
  const isSleeping = session?.status === SessionStatus.Sleeping;
  const isOpenExternally = Boolean(sessionId && metricsBySession[sessionId]?.is_open_externally);
  const isProxyStale = Boolean(
    sessionId && !isSleeping && metricsBySession[sessionId]?.proxy_stale,
  );

  const handleReconnectProxy = async () => {
    if (!session) return;
    await sleepSession(session.id, '');
    await wakeSession(session.id);
    showToast('Session reconnected with updated SOCKS5 proxy');
  };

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

      {session && isProxyStale && (
        <div
          className="sleep-banner"
          style={{ borderBottomColor: 'var(--accent-amber)', color: 'var(--accent-amber)' }}
          data-component="ProxyStaleBanner"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <RefreshCw size={14} strokeWidth={1.7} />
            <span>
              SOCKS5 proxy changed — sending is paused until reconnected with the active proxy
            </span>
          </div>
          <button
            type="button"
            className="btn-primary"
            onClick={() => void handleReconnectProxy()}
          >
            <RefreshCw size={12} strokeWidth={1.7} />
            <span>Reconnect (--resume)</span>
          </button>
        </div>
      )}

      <div ref={outerHostRef} className="terminal-host" data-component="XtermViewport">
        {activeSessions.map((activeSess) => (
          <LiveTerminalInstance
            key={activeSess.id}
            sessionId={activeSess.id}
            agentType={activeSess.agent_type}
            visible={!isSleeping && sessionId === activeSess.id}
            proxyStale={Boolean(metricsBySession[activeSess.id]?.proxy_stale)}
            registerScrollbackReader={registerScrollbackReader}
            onOpenContextMenu={setContextMenu}
          />
        ))}

        {!session && <div className="snapshot-view">Create or select a session to start.</div>}
        {session && isSleeping && (
          <div className="snapshot-view">
            {snapshot?.scrollback_text || 'No saved scrollback snapshot.'}
          </div>
        )}
      </div>

      {contextMenu && (
        <div
          className="context-menu"
          style={{
            left: Math.min(contextMenu.x, window.innerWidth - 220),
            top: Math.min(contextMenu.y, window.innerHeight - 200),
          }}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          {contextMenu.link?.kind === 'url' && (
            <>
              <button
                type="button"
                className="ctx-item"
                onClick={() => {
                  const url = contextMenu.link!.target;
                  setContextMenu(null);
                  void client.openExternalUrl(url).catch((err) => showToast(String(err)));
                }}
              >
                <ExternalLink size={12} strokeWidth={1.7} />
                <span>Open in Browser</span>
              </button>
              <button
                type="button"
                className="ctx-item"
                onClick={() => {
                  const url = contextMenu.link!.target;
                  setContextMenu(null);
                  if (navigator.clipboard) void navigator.clipboard.writeText(url);
                  showToast('Copied URL');
                }}
              >
                <Copy size={12} strokeWidth={1.7} />
                <span>Copy URL</span>
              </button>
            </>
          )}

          {contextMenu.link?.kind === 'file' && (() => {
            const target = contextMenu.link.target;
            const relPath = toProjectRelativePath(target, project?.path);
            const fileName = target.split('/').pop() || target;
            return (
              <>
                {relPath && project && (
                  <button
                    type="button"
                    className="ctx-item"
                    onClick={() => {
                      setContextMenu(null);
                      void openFilePreview('project', fileName, relPath);
                    }}
                  >
                    <Eye size={12} strokeWidth={1.7} />
                    <span>Open Preview</span>
                  </button>
                )}
                {relPath && project && (
                  <button
                    type="button"
                    className="ctx-item"
                    onClick={() => {
                      setContextMenu(null);
                      void client
                        .revealProjectEntry(project.id, relPath)
                        .catch((err) => showToast(String(err)));
                    }}
                  >
                    <FolderOpen size={12} strokeWidth={1.7} />
                    <span>{REVEAL_IN_FM_LABEL}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="ctx-item"
                  onClick={() => {
                    setContextMenu(null);
                    if (navigator.clipboard) void navigator.clipboard.writeText(target);
                    showToast(`Copied path: ${fileName}`);
                  }}
                >
                  <Copy size={12} strokeWidth={1.7} />
                  <span>Copy Path</span>
                </button>
                {relPath && (
                  <button
                    type="button"
                    className="ctx-item"
                    onClick={() => {
                      setContextMenu(null);
                      queuePromptInsert(`@${relPath}`);
                      showToast(`Inserted @${relPath}`);
                    }}
                  >
                    <AtSign size={12} strokeWidth={1.7} />
                    <span>Insert @path</span>
                  </button>
                )}
              </>
            );
          })()}

          {contextMenu.selection && (
            <button
              type="button"
              className="ctx-item"
              onClick={() => {
                const text = contextMenu.selection;
                setContextMenu(null);
                if (navigator.clipboard) void navigator.clipboard.writeText(text);
                showToast(`Copied (${text.length} chars)`);
              }}
            >
              <Copy size={12} strokeWidth={1.7} />
              <span>Copy Selection</span>
            </button>
          )}

          <button
            type="button"
            className="ctx-item"
            onClick={() => {
              const sid = contextMenu.sessionId;
              setContextMenu(null);
              if (navigator.clipboard?.readText) {
                void navigator.clipboard
                  .readText()
                  .then((text) => {
                    if (text) return client.ptyWrite(sid, text);
                  })
                  .catch((err) => showToast(String(err)));
              }
            }}
          >
            <ClipboardPaste size={12} strokeWidth={1.7} />
            <span>Paste</span>
          </button>
        </div>
      )}
    </>
  );
};
