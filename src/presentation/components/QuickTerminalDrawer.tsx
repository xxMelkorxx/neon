import React, { useEffect, useRef, useState } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { ArrowDown, SquareTerminal, Trash2, X } from 'lucide-react';

import { useAppStore } from '../../application/useAppStore';
import { QUICK_TERM_PREFIX } from '../../domain/enums';
import { Project } from '../../domain/models';
import { DEFAULT_SHELL_LABEL, handleTerminalClipboardKey } from '../../utils/platform';
import { buildXtermTheme } from './TerminalPane';

interface QuickTerminalDrawerProps {
  height: number;
  project: Project | null;
}

interface QuickTerminalInstanceProps {
  projectId: string;
  visible: boolean;
}

const RESIZE_DEBOUNCE_MS = 80;

/**
 * Persistent `xterm.js` shell instance bound to `quick-term:<projectId>`.
 *
 * @param props - Owning project identifier and visibility flag.
 * @returns Mounted terminal viewport for the project's quick shell.
 */
const QuickTerminalInstance: React.FC<QuickTerminalInstanceProps> = ({ projectId, visible }) => {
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

  const ptyId = `${QUICK_TERM_PREFIX}${projectId}`;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const lastSizeRef = useRef<{ cols: number; rows: number }>({ cols: 0, rows: 0 });
  const isAtBottomRef = useRef<boolean>(true);
  const savedViewportYRef = useRef<number>(0);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const copyEnabledRef = useRef(copyOnSelect);
  copyEnabledRef.current = copyOnSelect;
  const [scrolledUp, setScrolledUp] = useState(false);

  useEffect(() => {
    if (!hostRef.current) return;

    const term = new Terminal({
      fontFamily: terminalFontFamily,
      fontSize: terminalFontSize,
      lineHeight: terminalLineHeight,
      fontWeight: '400',
      fontWeightBold: '600',
      scrollback: config?.terminal.scrollback_lines ?? 5000,
      cursorStyle,
      cursorWidth: 2,
      cursorBlink,
      theme: buildXtermTheme(theme),
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(hostRef.current);

    term.attachCustomKeyEventHandler((ev) => {
      const handled = handleTerminalClipboardKey(
        ev,
        term,
        (text) => void client.ptyWrite(ptyId, text),
        (len) => showToast(`Copied (${len} chars)`),
      );
      return handled === false ? false : true;
    });

    const updateScrollState = () => {
      if (!visibleRef.current) return;
      const buf = term.buffer.active;
      const atBottom = buf.baseY === 0 || buf.baseY - buf.viewportY <= 2;
      isAtBottomRef.current = atBottom;
      savedViewportYRef.current = buf.viewportY;
      setScrolledUp(!atBottom);
    };

    const syncSize = () => {
      if (!visibleRef.current || !hostRef.current || hostRef.current.clientWidth === 0) return;
      const wasAtBottom = isAtBottomRef.current;
      fitAddon.fit();
      if (wasAtBottom) {
        term.scrollToBottom();
        setScrolledUp(false);
      } else {
        term.scrollToLine(savedViewportYRef.current);
        updateScrollState();
      }
      if (term.cols !== lastSizeRef.current.cols || term.rows !== lastSizeRef.current.rows) {
        lastSizeRef.current = { cols: term.cols, rows: term.rows };
        void client.ptyResize(ptyId, term.cols, term.rows);
      }
    };

    syncSize();
    const rafId = window.requestAnimationFrame(syncSize);

    termRef.current = term;
    fitRef.current = fitAddon;

    const dataDisposable = term.onData((data) => {
      void client.ptyWrite(ptyId, data);
    });
    const scrollDisposable = term.onScroll(updateScrollState);
    const writeParsedDisposable = term.onWriteParsed(updateScrollState);
    const selectionDisposable = term.onSelectionChange(() => {
      if (!copyEnabledRef.current || !visibleRef.current) return;
      const text = term.getSelection().trim();
      if (text.length > 0 && navigator.clipboard) {
        void navigator.clipboard.writeText(text).then(() => {
          showToast(`Copied (${text.length} chars)`);
        });
      }
    });

    let cancelled = false;
    let unlisten: (() => void) | null = null;
    void client
      .onPtyOutput((ev) => {
        if (!cancelled && ev.session_id === ptyId) {
          term.write(ev.data);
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
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(syncSize, RESIZE_DEBOUNCE_MS);
    });
    observer.observe(hostRef.current);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timer);
      observer.disconnect();
      dataDisposable.dispose();
      scrollDisposable.dispose();
      writeParsedDisposable.dispose();
      selectionDisposable.dispose();
      if (unlisten) unlisten();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [ptyId, client, config, showToast]);

  useEffect(() => {
    if (!visible || !termRef.current || !fitRef.current) return;
    const term = termRef.current;
    const fit = fitRef.current;
    const raf = window.requestAnimationFrame(() => {
      const wasAtBottom = isAtBottomRef.current;
      fit.fit();
      if (wasAtBottom) {
        term.scrollToBottom();
        setScrolledUp(false);
      } else {
        term.scrollToLine(savedViewportYRef.current);
      }
      if (term.cols !== lastSizeRef.current.cols || term.rows !== lastSizeRef.current.rows) {
        lastSizeRef.current = { cols: term.cols, rows: term.rows };
        void client.ptyResize(ptyId, term.cols, term.rows);
      }
      term.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [visible, ptyId, client]);

  useEffect(() => {
    if (!termRef.current) return;
    const term = termRef.current;
    term.options.cursorStyle = cursorStyle;
    term.options.cursorBlink = cursorBlink;
    term.options.theme = buildXtermTheme(theme);
    term.options.fontFamily = terminalFontFamily;
    term.options.fontSize = terminalFontSize;
    term.options.lineHeight = terminalLineHeight;
  }, [terminalFontFamily, terminalFontSize, terminalLineHeight, cursorStyle, cursorBlink, theme]);

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: visible ? 'block' : 'none',
        position: 'relative',
      }}
    >
      <div ref={hostRef} style={{ width: '100%', height: '100%' }} />
      {visible && scrolledUp && (
        <button
          type="button"
          className="term-scroll-bottom-btn"
          title="Scroll to bottom"
          onClick={() => {
            isAtBottomRef.current = true;
            setScrolledUp(false);
            termRef.current?.scrollToBottom();
            termRef.current?.focus();
          }}
        >
          <ArrowDown size={13} strokeWidth={2} />
          <span>Bottom</span>
        </button>
      )}
    </div>
  );
};

/**
 * Collapsible bottom shell drawer (`zsh`) anchored to the active project root
 * so users can run manual commands alongside an active AI session.
 *
 * @param props - Drawer height in pixels and active project metadata.
 * @returns Rendered quick terminal drawer (hidden via CSS when collapsed to preserve scrollback).
 */
export const QuickTerminalDrawer: React.FC<QuickTerminalDrawerProps> = ({ height, project }) => {
  const quickTerminalOpen = useAppStore((s) => s.quickTerminalOpen);
  const quickTerminalProjectIds = useAppStore((s) => s.quickTerminalProjectIds);
  const toggleQuickTerminal = useAppStore((s) => s.toggleQuickTerminal);
  const closeQuickTerminal = useAppStore((s) => s.closeQuickTerminal);
  const client = useAppStore((s) => s.client);
  const terminalCols = useAppStore((s) => s.terminalCols);

  useEffect(() => {
    if (!quickTerminalOpen || !project) return;
    if (quickTerminalProjectIds.includes(project.id)) return;
    void client.openQuickTerminal(project.id, terminalCols, 14).then(() => {
      useAppStore.setState((state) => ({
        quickTerminalProjectIds: state.quickTerminalProjectIds.includes(project.id)
          ? state.quickTerminalProjectIds
          : [...state.quickTerminalProjectIds, project.id],
      }));
    });
  }, [quickTerminalOpen, project?.id, quickTerminalProjectIds, client, terminalCols]);

  if (!quickTerminalOpen && quickTerminalProjectIds.length === 0) {
    return null;
  }

  return (
    <section
      className="bottom-drawer"
      style={{ height, display: quickTerminalOpen ? 'flex' : 'none' }}
      data-component="QuickTerminalDrawer"
    >
      <div className="panel-header" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <SquareTerminal size={13} strokeWidth={1.7} style={{ color: 'var(--accent)' }} />
          <span className="panel-title">Terminal ({DEFAULT_SHELL_LABEL})</span>
          {project && (
            <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--text-muted)' }}>
              {project.path}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {project && (
            <button
              type="button"
              className="icon-btn"
              title="Kill shell process"
              onClick={() => void closeQuickTerminal(project.id)}
            >
              <Trash2 size={13} strokeWidth={1.7} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            title="Hide Quick Terminal (keeps shell running)"
            onClick={() => void toggleQuickTerminal()}
          >
            <X size={14} strokeWidth={1.7} />
          </button>
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, padding: '8px 14px', overflow: 'hidden' }}>
        {quickTerminalProjectIds.map((pid) => (
          <QuickTerminalInstance
            key={pid}
            projectId={pid}
            visible={quickTerminalOpen && project?.id === pid}
          />
        ))}
      </div>
    </section>
  );
};
