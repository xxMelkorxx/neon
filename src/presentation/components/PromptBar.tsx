import React, { useEffect, useRef, useState } from 'react';
import { Copy, Image as ImageIcon, Keyboard, Minimize2, Paperclip, X } from 'lucide-react';

import { useAppStore } from '../../application/useAppStore';
import { AgentType, SessionActivityState, SessionStatus } from '../../domain/enums';
import { Session } from '../../domain/models';
import { MOD_KEY_LABEL } from '../../utils/platform';
import { estimatePromptTokens } from '../../utils/tokens';

interface PromptBarProps {
  session: Session | null;
  onCaptureScrollback: (sessionId: string) => string;
}

const EXIT_COMMANDS = new Set(['/quit', '/exit']);
const MAX_PROMPT_HEIGHT_PX = 180;

/**
 * Bottom terminal action strip (`AutoCopy`, `PromptBar`, `File`, `/compact`)
 * with an overlay multiline composer that expands upward without resizing the terminal.
 *
 * @param props - Active session metadata and scrollback capture callback.
 * @returns Rendered bottom action strip and optional composer overlay.
 */
export const PromptBar: React.FC<PromptBarProps> = ({ session, onCaptureScrollback }) => {
  const client = useAppStore((s) => s.client);
  const promptBarOpen = useAppStore((s) => s.promptBarOpen);
  const copyOnSelect = useAppStore((s) => s.copyOnSelect);
  const pendingPromptInsert = useAppStore((s) => s.pendingPromptInsert);
  const queuePromptInsert = useAppStore((s) => s.queuePromptInsert);
  const togglePromptBar = useAppStore((s) => s.togglePromptBar);
  const toggleCopyOnSelect = useAppStore((s) => s.toggleCopyOnSelect);
  const sleepSession = useAppStore((s) => s.sleepSession);
  const wakeSession = useAppStore((s) => s.wakeSession);
  const refreshMetrics = useAppStore((s) => s.refreshMetrics);
  const setSessionActivity = useAppStore((s) => s.setSessionActivity);
  const projects = useAppStore((s) => s.projects);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const showToast = useAppStore((s) => s.showToast);

  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<string[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!pendingPromptInsert) return;
    setText((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${pendingPromptInsert} `);
    queuePromptInsert(null);
    if (!promptBarOpen) {
      togglePromptBar();
    }
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  }, [pendingPromptInsert, queuePromptInsert, promptBarOpen, togglePromptBar]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, MAX_PROMPT_HEIGHT_PX);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > MAX_PROMPT_HEIGHT_PX ? 'auto' : 'hidden';
  }, [text, promptBarOpen]);

  if (!session) return null;

  const ensureAwake = async (): Promise<void> => {
    if (session.status === SessionStatus.Sleeping) {
      await wakeSession(session.id);
    }
  };

  const handleSend = async () => {
    const trimmed = text.trim();
    if (!trimmed && attachments.length === 0) return;

    if (EXIT_COMMANDS.has(trimmed.toLowerCase()) && attachments.length === 0) {
      setText('');
      if (session.status === SessionStatus.Active) {
        await sleepSession(session.id, onCaptureScrollback(session.id));
        showToast('Session hibernated (0 MB RAM)');
      }
      return;
    }

    if (session.status === SessionStatus.Active && session.agent_type === AgentType.Agy) {
      const stale = await client.checkSessionProxyStale(session.id).catch(() => false);
      if (stale) {
        void refreshMetrics();
        showToast('SOCKS5 proxy changed — click Reconnect (--resume) before sending');
        return;
      }
    }

    await ensureAwake();
    if (session.agent_type !== AgentType.Zsh) {
      setSessionActivity(session.id, SessionActivityState.Thinking);
    }
    const attachmentSuffix = attachments.length > 0 ? ` ${attachments.join(' ')}` : '';
    await client.ptyWrite(session.id, `${trimmed}${attachmentSuffix}\r`);
    setText('');
    setAttachments([]);
  };

  const handleAttachFile = async () => {
    try {
      const picked = await client.pickFile();
      if (!picked) return;
      const activeProject = projects.find((p) => p.id === activeProjectId);
      let refPath = picked;
      if (activeProject && picked.startsWith(`${activeProject.path}/`)) {
        refPath = picked.slice(activeProject.path.length + 1);
      }
      queuePromptInsert(`@${refPath}`);
      showToast(`Attached @${refPath}`);
    } catch (err) {
      showToast(String(err));
    }
  };

  const handleCompact = async () => {
    if (session.status === SessionStatus.Active && session.agent_type === AgentType.Agy) {
      const stale = await client.checkSessionProxyStale(session.id).catch(() => false);
      if (stale) {
        void refreshMetrics();
        showToast('SOCKS5 proxy changed — click Reconnect (--resume) before sending');
        return;
      }
    }

    await ensureAwake();
    await client.ptyWrite(session.id, '/compact\r');
    showToast('Sent /compact to active session');
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData.items);
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (!file) continue;
        const buffer = await file.arrayBuffer();
        const bytes = Array.from(new Uint8Array(buffer));
        const savedPath = await client.saveClipboardImage(session.id, bytes);
        setAttachments((prev) => [...prev, savedPath]);
        showToast('Clipboard image attached');
      }
    }
  };

  const tokenEstimate = estimatePromptTokens(text, attachments.length);

  return (
    <>
      {/* Constant 1-line bottom reserve keeps terminal height invariant on PromptBar toggle (zero SIGWINCH flicker/jump). */}
      <div className="prompt-dock-spacer" />
      {promptBarOpen && (
        <div className="prompt-overlay" data-component="PromptComposer">
          {attachments.length > 0 && (
            <div className="attachments-row">
              {attachments.map((filePath, idx) => (
                <span key={filePath} className="att-chip">
                  <ImageIcon size={11} strokeWidth={1.7} />
                  <span>{filePath.split('/').pop()}</span>
                  <button
                    type="button"
                    aria-label="Remove attachment"
                    onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <X size={11} strokeWidth={1.7} />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="prompt-input-row">
            <span className="prompt-chevron">&gt;</span>
            <textarea
              ref={textareaRef}
              className="prompt-textarea"
              rows={1}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onPaste={(e) => void handlePaste(e)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={`Type prompt (select & delete, ${MOD_KEY_LABEL}+Z, ${MOD_KEY_LABEL}+V image, Enter to send)...`}
            />
          </div>
        </div>
      )}

      <div className="terminal-bottom-bar" data-component="TerminalActionBar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`chip-btn ${copyOnSelect ? 'active' : ''}`}
            onClick={toggleCopyOnSelect}
            title="Copy selected text automatically"
          >
            <Copy size={11} strokeWidth={1.7} />
            <span>AutoCopy</span>
          </button>
          <button
            type="button"
            className={`chip-btn ${promptBarOpen ? 'active' : ''}`}
            onClick={togglePromptBar}
            title="Toggle multiline Prompt Bar overlay"
          >
            <Keyboard size={11} strokeWidth={1.7} />
            <span>PromptBar</span>
          </button>

          <button
            type="button"
            className="chip-btn"
            onClick={() => void handleAttachFile()}
            title="Pick a file via dialog and insert its @path into PromptBar"
          >
            <Paperclip size={11} strokeWidth={1.7} />
            <span>File</span>
          </button>

          <button type="button" className="chip-btn" onClick={() => void handleCompact()}>
            <Minimize2 size={11} strokeWidth={1.7} />
            <span>/compact</span>
          </button>
        </div>

        {promptBarOpen && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>~{tokenEstimate} tok</span>
            <button type="button" className="btn-primary" onClick={() => void handleSend()}>
              Send ↵
            </button>
          </div>
        )}
      </div>
    </>
  );
};
