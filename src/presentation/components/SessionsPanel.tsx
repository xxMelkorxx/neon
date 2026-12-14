import React, { useEffect, useState } from 'react';
import {
  Bot,
  Eraser,
  Moon,
  Orbit,
  Palette,
  Pencil,
  Pin,
  Play,
  Plus,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';

import { useAppStore } from '../../application/useAppStore';
import {
  AgentType,
  MAX_SESSION_NAME_LENGTH,
  SESSION_TAG_PALETTE,
  SessionStatus,
  SessionTagColor,
} from '../../domain/enums';
import { Session } from '../../domain/models';
import { formatBytes } from '../../utils/tokens';

interface SessionsPanelProps {
  width: number;
  onCaptureScrollback: (sessionId: string) => string;
}

function renderAgentIcon(agent: AgentType): React.ReactNode {
  switch (agent) {
    case AgentType.Agy:
      return <Sparkles size={11} strokeWidth={1.7} />;
    case AgentType.Claude:
      return <Bot size={11} strokeWidth={1.7} />;
    case AgentType.Qwen:
      return <Orbit size={11} strokeWidth={1.7} />;
    case AgentType.Zsh:
      return <Terminal size={11} strokeWidth={1.7} />;
  }
}

/**
 * Left sidebar listing active and hibernated sessions with CLI icons,
 * manual deletion, and bulk empty-session cleanup.
 *
 * @param props - Component props with scrollback capture callback.
 * @returns Rendered sessions panel.
 */
export const SessionsPanel: React.FC<SessionsPanelProps> = ({ width, onCaptureScrollback }) => {
  const projects = useAppStore((s) => s.projects);
  const installedAgents = useAppStore((s) => s.installedAgents);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const activeSessionId = useAppStore((s) => s.activeSessionId);
  const sessionsByProject = useAppStore((s) => s.sessionsByProject);
  const metricsBySession = useAppStore((s) => s.metricsBySession);
  const selectSession = useAppStore((s) => s.selectSession);
  const reorderSessions = useAppStore((s) => s.reorderSessions);
  const createSession = useAppStore((s) => s.createSession);
  const deleteSession = useAppStore((s) => s.deleteSession);
  const deleteEmptySessions = useAppStore((s) => s.deleteEmptySessions);
  const sleepSession = useAppStore((s) => s.sleepSession);
  const wakeSession = useAppStore((s) => s.wakeSession);
  const setSessionTagColor = useAppStore((s) => s.setSessionTagColor);
  const renameSession = useAppStore((s) => s.renameSession);
  const toggleSessionPin = useAppStore((s) => s.toggleSessionPin);
  const showToast = useAppStore((s) => s.showToast);

  const [query, setQuery] = useState('');
  const [agentFilter, setAgentFilter] = useState<AgentType | 'all'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newAgent, setNewAgent] = useState<AgentType>(AgentType.Agy);
  const [renameTarget, setRenameTarget] = useState<Session | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Session | null>(null);
  const [cleanEmptyConfirmOpen, setCleanEmptyConfirmOpen] = useState(false);
  const [dragSessionState, setDragSessionState] = useState<{
    session: Session;
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const [palettePos, setPalettePos] = useState<{
    sessionId: string;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    setPalettePos(null);
  }, [activeSessionId, activeProjectId]);

  useEffect(() => {
    if (!palettePos) return;
    const onMouseDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.palette-popover')) {
        setPalettePos(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPalettePos(null);
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [palettePos]);

  const sessions = activeProjectId ? (sessionsByProject[activeProjectId] ?? []) : [];
  const emptySessions = sessions.filter(
    (s) => s.is_empty && s.status !== SessionStatus.Active,
  );

  // Only display CLI filter chips for agents that actually have sessions in this project.
  const presentAgents = Array.from(new Set(sessions.map((s) => s.agent_type)));
  const effectiveFilter =
    agentFilter !== 'all' && !presentAgents.includes(agentFilter) ? 'all' : agentFilter;

  const filtered = sessions.filter((s) => {
    if (effectiveFilter !== 'all' && s.agent_type !== effectiveFilter) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return s.name.toLowerCase().includes(q) || s.agent_type.toLowerCase().includes(q);
  });
  const activeList = filtered.filter((s) => s.status === SessionStatus.Active);
  const sleepingList = filtered.filter((s) => s.status === SessionStatus.Sleeping);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;
  const selectableAgents =
    installedAgents.length > 0 ? installedAgents : [AgentType.Agy, AgentType.Zsh];

  const handleOpenNewModal = () => {
    setNewAgent(activeProject?.default_agent ?? selectableAgents[0] ?? AgentType.Agy);
    setModalOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    await createSession(newName.trim(), newAgent);
    setNewName('');
    setModalOpen(false);
  };

  const handleConfirmDeleteOne = async () => {
    if (!deleteTarget) return;
    await deleteSession(deleteTarget.id);
    showToast(`Deleted session "${deleteTarget.name}"`);
    setDeleteTarget(null);
  };

  const handleConfirmCleanEmpty = async () => {
    const removed = await deleteEmptySessions();
    showToast(`Removed ${removed} empty session(s)`);
    setCleanEmptyConfirmOpen(false);
  };

  const handleConfirmRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    await renameSession(renameTarget.id, renameValue.trim().slice(0, MAX_SESSION_NAME_LENGTH));
    showToast('Session renamed');
    setRenameTarget(null);
  };

  const getTagHex = (color: SessionTagColor | null): string | null =>
    SESSION_TAG_PALETTE.find((c) => c.id === color)?.hex ?? null;

  const renderCard = (s: Session) => {
    const metrics = metricsBySession[s.id];
    const stripHex = getTagHex(s.tag_color);
    const isActive = s.status === SessionStatus.Active;

    return (
      <div
        key={s.id}
        data-session-card-id={s.id}
        className={`session-card ${s.id === activeSessionId ? 'active' : ''} ${
          !isActive ? 'sleeping' : ''
        } ${dragSessionState?.session.id === s.id ? 'drag-placeholder' : ''}`}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          if ((e.target as HTMLElement).closest('button')) return;
          e.preventDefault();
          const cardNode = e.currentTarget;
          const rect = cardNode.getBoundingClientRect();
          const offsetY = e.clientY - rect.top;
          const startY = e.clientY;
          let dragged = false;
          let lastTargetId: string | null = null;

          const onMove = (ev: MouseEvent) => {
            if ((ev.buttons & 1) === 0) {
              onUp();
              return;
            }
            if (!dragged && Math.abs(ev.clientY - startY) < 10) return;
            if (!dragged) {
              dragged = true;
              document.body.classList.add('is-dragging');
            }
            setDragSessionState({
              session: s,
              left: rect.left,
              top: ev.clientY - offsetY,
              width: rect.width,
              height: rect.height,
            });
            const el = document.elementFromPoint(rect.left + rect.width / 2, ev.clientY) as HTMLElement | null;
            const cardEl = el?.closest('[data-session-card-id]') as HTMLElement | null;
            const overId = cardEl?.dataset.sessionCardId ?? null;
            if (overId && overId !== s.id && overId !== lastTargetId && activeProjectId) {
              lastTargetId = overId;
              reorderSessions(activeProjectId, s.id, overId);
            } else if (overId === s.id) {
              lastTargetId = null;
            }
          };

          const onUp = () => {
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
            window.removeEventListener('blur', onUp);
            document.body.classList.remove('is-dragging');
            setDragSessionState(null);
            if (!dragged) {
              void selectSession(s.id);
            }
          };

          window.addEventListener('mousemove', onMove);
          window.addEventListener('mouseup', onUp);
          window.addEventListener('blur', onUp);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setPalettePos({ sessionId: s.id, x: e.clientX, y: e.clientY });
        }}
      >
        <div className="session-top">
          <span className={`agent-dot ${isActive ? 'status-active' : 'status-sleep'}`} />
          <span className="session-name" title={s.name}>
            {s.pinned && <Pin size={11} strokeWidth={1.7} />}
            <span>{s.name}</span>
          </span>
        </div>

        <div className="session-meta">
          <span
            className="agent-tag"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            {renderAgentIcon(s.agent_type)}
            <span>{s.agent_type}</span>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            {metrics?.is_open_externally && (
              <span
                style={{
                  fontSize: 9.5,
                  padding: '0 4px',
                  borderRadius: 3,
                  border: '1px solid var(--accent-red)',
                  color: 'var(--accent-red)',
                }}
                title="Currently open in another terminal instance"
              >
                in use
              </span>
            )}
            {!isActive && s.is_empty && (
              <span
                style={{
                  fontSize: 9.5,
                  padding: '0 4px',
                  borderRadius: 3,
                  border: '1px solid var(--border-strong)',
                  color: 'var(--accent-amber)',
                }}
              >
                empty
              </span>
            )}
            <span>
              {isActive ? `${metrics?.ram_mb ?? 0} MB` : '0 MB'} ·{' '}
              {formatBytes(metrics?.disk_bytes ?? 0)}
            </span>
          </span>
        </div>

        <div className="session-actions">
          <button
            type="button"
            className="mini-act"
            title="Rename session"
            onClick={(e) => {
              e.stopPropagation();
              setRenameTarget(s);
              setRenameValue(s.name.slice(0, MAX_SESSION_NAME_LENGTH));
            }}
          >
            <Pencil size={12} strokeWidth={1.7} />
          </button>
          <button
            type="button"
            className="mini-act"
            title="Set color strip"
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              setPalettePos({ sessionId: s.id, x: rect.left, y: rect.bottom + 4 });
            }}
          >
            <Palette size={12} strokeWidth={1.7} />
          </button>
          <button
            type="button"
            className="mini-act"
            disabled={!isActive && Boolean(metrics?.is_open_externally)}
            title={
              !isActive && metrics?.is_open_externally
                ? 'Already open in another terminal'
                : isActive
                  ? 'Hibernate session (0 MB RAM)'
                  : 'Wake session (--resume)'
            }
            onClick={(e) => {
              e.stopPropagation();
              if (isActive) {
                void sleepSession(s.id, onCaptureScrollback(s.id));
              } else if (!metrics?.is_open_externally) {
                void wakeSession(s.id);
              }
            }}
          >
            {isActive ? <Moon size={12} strokeWidth={1.7} /> : <Play size={12} strokeWidth={1.7} />}
          </button>
          <button
            type="button"
            className="mini-act"
            title="Toggle pin"
            onClick={(e) => {
              e.stopPropagation();
              void toggleSessionPin(s.id);
            }}
          >
            <Pin size={12} strokeWidth={1.7} />
          </button>
          <button
            type="button"
            className="mini-act"
            title="Delete session"
            onClick={(e) => {
              e.stopPropagation();
              setDeleteTarget(s);
            }}
          >
            <Trash2 size={12} strokeWidth={1.7} />
          </button>
        </div>

        {stripHex && (
          <div
            className="session-strip"
            style={{ background: stripHex, boxShadow: `0 0 8px ${stripHex}66` }}
          />
        )}
      </div>
    );
  };

  return (
    <section className="side-panel" style={{ width }} data-component="SessionsPanel">
      <div className="panel-header">
        <input
          type="text"
          className="search-input"
          placeholder="Search sessions..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button
          type="button"
          className="icon-btn"
          title="New session"
          onClick={handleOpenNewModal}
          disabled={!activeProjectId}
        >
          <Plus size={14} strokeWidth={1.7} />
        </button>
      </div>

      {presentAgents.length > 1 && (
        <div
          className="cli-filter-bar"
          style={{
            padding: '6px 8px',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <button
            type="button"
            className={`cli-chip ${effectiveFilter === 'all' ? 'active' : ''}`}
            onClick={() => setAgentFilter('all')}
          >
            <span>All</span>
            <span style={{ opacity: 0.65 }}>{sessions.length}</span>
          </button>
          {presentAgents.map((agent) => {
            const count = sessions.filter((s) => s.agent_type === agent).length;
            return (
              <button
                key={agent}
                type="button"
                className={`cli-chip ${effectiveFilter === agent ? 'active' : ''}`}
                onClick={() => setAgentFilter(agent)}
              >
                {renderAgentIcon(agent)}
                <span>{agent}</span>
                <span style={{ opacity: 0.65 }}>{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {emptySessions.length > 0 && (
        <div
          style={{
            padding: '6px 8px',
            borderBottom: '1px solid var(--border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--mono)' }}>
            Empty: {emptySessions.length}
          </span>
          <button
            type="button"
            className="cli-chip"
            onClick={() => setCleanEmptyConfirmOpen(true)}
            title="Remove all empty sessions with no user messages"
          >
            <Eraser size={11} strokeWidth={1.7} />
            <span>Clean empty</span>
          </button>
        </div>
      )}

      <div className="panel-body">
        {activeList.length > 0 && (
          <>
            <div className="session-group-label">
              <span>Active</span>
              <span>{activeList.length}</span>
            </div>
            {activeList.map(renderCard)}
          </>
        )}

        {sleepingList.length > 0 && (
          <>
            <div className="session-group-label">
              <span>Sleeping (0 MB RAM)</span>
              <span>{sleepingList.length}</span>
            </div>
            {sleepingList.map(renderCard)}
          </>
        )}
      </div>

      {dragSessionState && (
        <div
          className="session-card active drag-ghost"
          style={{
            left: dragSessionState.left,
            top: dragSessionState.top,
            width: dragSessionState.width,
            height: dragSessionState.height,
          }}
        >
          <div className="session-top">
            <span
              className={`agent-dot ${
                dragSessionState.session.status === SessionStatus.Active
                  ? 'status-active'
                  : 'status-sleep'
              }`}
            />
            <span className="session-name">{dragSessionState.session.name}</span>
          </div>
          <div className="session-meta">
            <span className="agent-tag" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              {renderAgentIcon(dragSessionState.session.agent_type)}
              <span>{dragSessionState.session.agent_type}</span>
            </span>
          </div>
        </div>
      )}

      {palettePos && (
        <div
          className="palette-popover"
          style={{ left: palettePos.x, top: palettePos.y }}
          onMouseLeave={() => setPalettePos(null)}
        >
          {SESSION_TAG_PALETTE.map((swatch) => (
            <div
              key={swatch.label}
              className={`swatch ${swatch.hex === null ? 'swatch-none' : ''}`}
              title={swatch.label}
              style={swatch.hex ? { background: swatch.hex } : undefined}
              onClick={() => {
                void setSessionTagColor(palettePos.sessionId, swatch.id);
                setPalettePos(null);
              }}
            />
          ))}
        </div>
      )}

      {modalOpen && (
        <div className="modal-backdrop" onClick={() => setModalOpen(false)}>
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleCreate}>
            <strong>New Session</strong>
            <div>
              <label htmlFor="sess-name">
                Session Name (max {MAX_SESSION_NAME_LENGTH} chars)
              </label>
              <input
                id="sess-name"
                value={newName}
                maxLength={MAX_SESSION_NAME_LENGTH}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Feature Implementation"
                autoFocus
              />
            </div>
            <div>
              <label htmlFor="sess-agent">CLI Agent</label>
              <select
                id="sess-agent"
                value={newAgent}
                onChange={(e) => setNewAgent(e.target.value as AgentType)}
              >
                {selectableAgents.map((agent) => (
                  <option key={agent} value={agent}>
                    {agent}
                  </option>
                ))}
              </select>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn-ghost" onClick={() => setModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary">
                Create
              </button>
            </div>
          </form>
        </div>
      )}

      {renameTarget && (
        <div className="modal-backdrop" onClick={() => setRenameTarget(null)}>
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleConfirmRename}>
            <strong>Rename Session</strong>
            <div>
              <label htmlFor="rename-sess-input">
                Session Name ({renameValue.length}/{MAX_SESSION_NAME_LENGTH})
              </label>
              <input
                id="rename-sess-input"
                value={renameValue}
                maxLength={MAX_SESSION_NAME_LENGTH}
                onChange={(e) => setRenameValue(e.target.value)}
                autoFocus
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn-ghost" onClick={() => setRenameTarget(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={!renameValue.trim()}>
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div className="modal-backdrop" onClick={() => setDeleteTarget(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <strong>Delete Session?</strong>
            <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Are you sure you want to permanently delete session{' '}
              <strong>{deleteTarget.name}</strong> and its on-disk CLI files?
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn-ghost" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                style={{ background: 'var(--accent-red)', color: '#140606' }}
                onClick={() => void handleConfirmDeleteOne()}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {cleanEmptyConfirmOpen && (
        <div className="modal-backdrop" onClick={() => setCleanEmptyConfirmOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <strong>Clean {emptySessions.length} Empty Session(s)?</strong>
            <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Are you sure you want to permanently delete all{' '}
              <strong>{emptySessions.length}</strong> empty sessions (opened with no user messages)
              and their folders on disk?
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setCleanEmptyConfirmOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                style={{ background: 'var(--accent-red)', color: '#140606' }}
                onClick={() => void handleConfirmCleanEmpty()}
              >
                Clean Empty
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
