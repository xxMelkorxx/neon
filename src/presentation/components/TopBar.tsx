import React, { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Folder,
  FolderOpen,
  GitBranch,
  GripVertical,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';

import { useAppStore } from '../../application/useAppStore';
import {
  AgentType,
  CursorStyle,
  SessionActivityState,
  THEME_OPTIONS,
  ThemeId,
} from '../../domain/enums';
import { DiscoveredProject, Project } from '../../domain/models';
import { resolveProjectActivityState } from '../../utils/attention';
import { IS_WINDOWS } from '../../utils/platform';
import { AvailableFontOption, detectAvailableMonoFonts } from '../../utils/fonts';

const MIN_FONT_SIZE = 10;
const MAX_FONT_SIZE = 22;

/**
 * Top workspace bar with closeable project tabs, terminal font settings,
 * theme selector, and Add/Discover Project modal with safe deletion.
 *
 * @returns Rendered top bar element.
 */
export const TopBar: React.FC = () => {
  const projects = useAppStore((s) => s.projects);
  const openProjectIds = useAppStore((s) => s.openProjectIds);
  const discoveredProjects = useAppStore((s) => s.discoveredProjects);
  const installedAgents = useAppStore((s) => s.installedAgents);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const sessionsByProject = useAppStore((s) => s.sessionsByProject);
  const activityBySession = useAppStore((s) => s.activityBySession);
  const metricsBySession = useAppStore((s) => s.metricsBySession);
  const gitStatusByProject = useAppStore((s) => s.gitStatusByProject);
  const toggleGitDrawer = useAppStore((s) => s.toggleGitDrawer);
  const theme = useAppStore((s) => s.theme);
  const terminalFontFamily = useAppStore((s) => s.terminalFontFamily);
  const terminalFontSize = useAppStore((s) => s.terminalFontSize);
  const terminalLineHeight = useAppStore((s) => s.terminalLineHeight);
  const cursorStyle = useAppStore((s) => s.cursorStyle);
  const cursorBlink = useAppStore((s) => s.cursorBlink);
  const pickerActive = useAppStore((s) => s.pickerActive);
  const selectProject = useAppStore((s) => s.selectProject);
  const closeProjectTab = useAppStore((s) => s.closeProjectTab);
  const reorderProjectTabs = useAppStore((s) => s.reorderProjectTabs);
  const addProject = useAppStore((s) => s.addProject);
  const deleteProject = useAppStore((s) => s.deleteProject);
  const pickDirectory = useAppStore((s) => s.pickDirectory);
  const refreshDiscoveredProjects = useAppStore((s) => s.refreshDiscoveredProjects);
  const setTheme = useAppStore((s) => s.setTheme);
  const setTerminalFont = useAppStore((s) => s.setTerminalFont);
  const setTerminalAppearance = useAppStore((s) => s.setTerminalAppearance);
  const togglePicker = useAppStore((s) => s.togglePicker);
  const showToast = useAppStore((s) => s.showToast);

  const [modalOpen, setModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [availableFonts, setAvailableFonts] = useState<AvailableFontOption[]>([]);
  const [name, setName] = useState('');
  const [path, setPath] = useState('');
  const [defaultAgent, setDefaultAgent] = useState<AgentType>(AgentType.Agy);
  const [cliFilter, setCliFilter] = useState<AgentType | 'all'>('all');

  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [purgeCliSessions, setPurgeCliSessions] = useState(true);
  const [dragTabState, setDragTabState] = useState<{
    id: string;
    name: string;
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  const projectsById = new Map(projects.map((p) => [p.id, p]));
  const openProjects = openProjectIds
    .map((id) => projectsById.get(id))
    .filter((p): p is Project => Boolean(p));
  const registeredByPath = new Map(projects.map((p) => [p.path, p]));
  const activeGit = activeProjectId ? gitStatusByProject[activeProjectId] : null;

  const cliAgentsPresent = installedAgents.filter((a) => a !== AgentType.Zsh);
  const filteredDiscovered =
    cliFilter === 'all'
      ? discoveredProjects
      : discoveredProjects.filter((item) => item.agents.includes(cliFilter));

  const handleOpenModal = () => {
    setDefaultAgent(installedAgents[0] ?? AgentType.Agy);
    setCliFilter('all');
    setModalOpen(true);
    void refreshDiscoveredProjects();
  };

  const handleBrowse = async () => {
    const selected = await pickDirectory();
    if (!selected) return;
    setPath(selected);
    if (!name.trim()) {
      const base = selected.split('/').filter(Boolean).pop() ?? '';
      setName(base);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!path.trim()) return;
    try {
      await addProject(name.trim(), path.trim(), defaultAgent);
      setName('');
      setPath('');
      setModalOpen(false);
    } catch (err) {
      showToast(String(err));
    }
  };

  const handleOpenDiscovered = async (item: DiscoveredProject) => {
    const existing = registeredByPath.get(item.path);
    if (existing) {
      await selectProject(existing.id);
      setModalOpen(false);
      return;
    }
    try {
      await addProject(item.name, item.path, item.source_agent);
      setModalOpen(false);
    } catch (err) {
      showToast(String(err));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteProject(deleteTarget.id, purgeCliSessions);
      showToast(`Removed project "${deleteTarget.name}" sessions`);
      setDeleteTarget(null);
    } catch (err) {
      showToast(String(err));
    }
  };

  const selectableAgents =
    installedAgents.length > 0 ? installedAgents : [AgentType.Agy, AgentType.Zsh];

  return (
    <>
      <header className="topbar" data-component="ProjectTopBar">
        <div className="project-tabs">
          {openProjects.map((p) => (
            <button
              key={p.id}
              type="button"
              draggable={false}
              data-project-tab-id={p.id}
              className={`project-tab ${p.id === activeProjectId ? 'active' : ''} ${
                dragTabState?.id === p.id ? 'drag-placeholder' : ''
              }`}
              onDragStart={(e) => e.preventDefault()}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  e.stopPropagation();
                  void closeProjectTab(p.id);
                }
              }}
              onClick={(e) => {
                if ((e.target as HTMLElement).closest('.project-tab-del, .project-tab-drag')) return;
                if (suppressClickRef.current) {
                  suppressClickRef.current = false;
                  return;
                }
                void selectProject(p.id);
              }}
            >
              <span
                className="project-tab-drag"
                title="Drag to reorder project tab"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => {
                  if (e.button !== 0 || !e.isPrimary) return;
                  e.stopPropagation();
                  e.preventDefault();
                  dragCleanupRef.current?.();
                  const tabBtn = e.currentTarget.closest('[data-project-tab-id]') as HTMLElement | null;
                  if (!tabBtn) return;
                  const rect = tabBtn.getBoundingClientRect();
                  const offsetX = e.clientX - rect.left;
                  const pointerId = e.pointerId;
                  let lastTargetId: string | null = null;

                  document.body.classList.add('is-dragging');
                  setDragTabState({
                    id: p.id,
                    name: p.name,
                    left: rect.left,
                    top: rect.top,
                    width: rect.width,
                    height: rect.height,
                  });

                  const onMove = (ev: PointerEvent) => {
                    if (ev.pointerId !== pointerId) return;
                    if ((ev.buttons & 1) === 0) {
                      finish();
                      return;
                    }
                    setDragTabState({
                      id: p.id,
                      name: p.name,
                      left: ev.clientX - offsetX,
                      top: rect.top,
                      width: rect.width,
                      height: rect.height,
                    });
                    const el = document.elementFromPoint(
                      ev.clientX,
                      rect.top + rect.height / 2,
                    ) as HTMLElement | null;
                    const tabEl = el?.closest('[data-project-tab-id]') as HTMLElement | null;
                    const overId = tabEl?.dataset.projectTabId ?? null;
                    if (overId && overId !== p.id && overId !== lastTargetId) {
                      lastTargetId = overId;
                      reorderProjectTabs(p.id, overId);
                    } else if (overId === p.id) {
                      lastTargetId = null;
                    }
                  };

                  const finish = () => {
                    window.removeEventListener('pointermove', onMove);
                    window.removeEventListener('pointerup', finish);
                    window.removeEventListener('pointercancel', finish);
                    window.removeEventListener('blur', finish);
                    dragCleanupRef.current = null;
                    document.body.classList.remove('is-dragging');
                    setDragTabState(null);
                    suppressClickRef.current = true;
                    window.requestAnimationFrame(() => {
                      suppressClickRef.current = false;
                    });
                  };

                  dragCleanupRef.current = finish;
                  window.addEventListener('pointermove', onMove);
                  window.addEventListener('pointerup', finish);
                  window.addEventListener('pointercancel', finish);
                  window.addEventListener('blur', finish);
                }}
              >
                <GripVertical size={11} strokeWidth={1.7} />
              </span>
              <Folder size={13} strokeWidth={1.7} />
              <span>{p.name}</span>
              {(() => {
                const projState = resolveProjectActivityState(
                  sessionsByProject[p.id] ?? [],
                  activityBySession,
                  metricsBySession,
                );
                if (projState === SessionActivityState.Idle) return null;
                const label =
                  projState === SessionActivityState.Approval
                    ? 'Session waiting for confirmation'
                    : projState === SessionActivityState.Thinking
                      ? 'Agent is working'
                      : projState === SessionActivityState.Done
                        ? 'Agent finished response'
                        : 'Session proxy needs reconnect';
                return <span className={`project-status-dot ${projState}`} title={label} />;
              })()}
              <span
                className="project-tab-del"
                title="Close project tab (keeps sessions)"
                onClick={(e) => {
                  e.stopPropagation();
                  void closeProjectTab(p.id);
                }}
              >
                <X size={11} strokeWidth={1.7} />
              </span>
            </button>
          ))}
        </div>

        {dragTabState && (
          <div
            className="project-tab active drag-ghost"
            style={{
              left: dragTabState.left,
              top: dragTabState.top,
              width: dragTabState.width,
              height: dragTabState.height,
            }}
          >
            <Folder size={13} strokeWidth={1.7} />
            <span>{dragTabState.name}</span>
          </div>
        )}

        <button
          type="button"
          className="icon-btn"
          onClick={handleOpenModal}
          title="Open or create project directory"
        >
          <Plus size={14} strokeWidth={1.7} />
          <span>Project</span>
        </button>

        {activeGit?.is_repo && activeGit.current_branch && (
          <button
            type="button"
            className="git-pill"
            onClick={toggleGitDrawer}
            title="Toggle Git branches drawer"
          >
            <GitBranch size={12} strokeWidth={1.7} />
            <span>{activeGit.current_branch}</span>
          </button>
        )}

        <select
          className="theme-select"
          value={theme}
          onChange={(e) => setTheme(e.target.value as ThemeId)}
          aria-label="Color theme"
        >
          {THEME_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>

        <button
          type="button"
          className="icon-btn"
          onClick={() => {
            setAvailableFonts(detectAvailableMonoFonts());
            setSettingsOpen(true);
          }}
          title="Terminal font & appearance settings"
        >
          <SlidersHorizontal size={13} strokeWidth={1.7} />
        </button>

        {import.meta.env.DEV && (
          <button
            type="button"
            className={`icon-btn ${pickerActive ? 'active' : ''}`}
            onClick={togglePicker}
            title="Dev Element Picker"
          >
            <Crosshair size={13} strokeWidth={1.7} />
            <span>Picker</span>
          </button>
        )}
      </header>

      {modalOpen && (
        <div className="modal-backdrop" onClick={() => setModalOpen(false)}>
          <form
            className="modal"
            style={{ width: 540 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleAdd}
          >
            <strong>Open or Create Project</strong>

            <div>
              <label htmlFor="proj-path">Directory Path (created automatically if missing)</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  id="proj-path"
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
                  placeholder={IS_WINDOWS ? 'C:\\Projects\\my-app' : '~/Projects/my-app'}
                  autoFocus
                />
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => void handleBrowse()}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap' }}
                >
                  <FolderOpen size={13} strokeWidth={1.7} />
                  <span>Browse</span>
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 160px', gap: 8 }}>
              <div>
                <label htmlFor="proj-name">Display Name (optional)</label>
                <input
                  id="proj-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Defaults to folder name"
                />
              </div>
              <div>
                <label htmlFor="proj-default-cli">Default CLI</label>
                <select
                  id="proj-default-cli"
                  value={defaultAgent}
                  onChange={(e) => setDefaultAgent(e.target.value as AgentType)}
                >
                  {selectableAgents.map((agent) => (
                    <option key={agent} value={agent}>
                      {agent}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 8,
                }}
              >
                <div className="cli-filter-bar">
                  <button
                    type="button"
                    className={`cli-chip ${cliFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setCliFilter('all')}
                  >
                    <span>All</span>
                  </button>
                  {cliAgentsPresent.map((agent) => (
                    <button
                      key={agent}
                      type="button"
                      className={`cli-chip ${cliFilter === agent ? 'active' : ''}`}
                      onClick={() => setCliFilter(agent)}
                    >
                      <Terminal size={11} strokeWidth={1.7} />
                      <span>{agent}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => void refreshDiscoveredProjects()}
                  title="Rescan CLI projects"
                >
                  <RefreshCw size={12} strokeWidth={1.7} />
                </button>
              </div>

              <div style={{ maxHeight: 190, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                {filteredDiscovered.length === 0 ? (
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)', padding: '6px 0' }}>
                    No matching CLI project folders detected.
                  </div>
                ) : (
                  filteredDiscovered.map((item) => {
                    const existingProj = registeredByPath.get(item.path);
                    return (
                      <div
                        key={item.path}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '6px 8px',
                          borderRadius: 5,
                          background: 'var(--bg-app)',
                          border: '1px solid var(--border)',
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                            <Folder size={12} strokeWidth={1.7} />
                            <span style={{ fontWeight: 500 }}>{item.name}</span>
                            {item.agents.map((ag) => (
                              <span key={ag} className="agent-tag">
                                {ag}
                              </span>
                            ))}
                            <span style={{ fontSize: 10.5, color: 'var(--text-muted)', fontFamily: 'var(--mono)' }}>
                              {item.session_count} sess
                            </span>
                          </div>
                          <div
                            style={{
                              fontSize: 10.5,
                              color: 'var(--text-muted)',
                              fontFamily: 'var(--mono)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {item.path}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          {existingProj && (
                            <button
                              type="button"
                              className="icon-btn"
                              title="Remove project sessions"
                              onClick={() => {
                                setPurgeCliSessions(true);
                                setDeleteTarget(existingProj);
                              }}
                            >
                              <Trash2 size={12} strokeWidth={1.7} />
                            </button>
                          )}
                          <button
                            type="button"
                            className={existingProj ? 'btn-ghost' : 'btn-primary'}
                            onClick={() => void handleOpenDiscovered(item)}
                          >
                            {existingProj ? 'Open Tab' : 'Open'}
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn-ghost" onClick={() => setModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={!path.trim()}>
                Open / Create
              </button>
            </div>
          </form>
        </div>
      )}

      {settingsOpen && (
        <div className="modal-backdrop" onClick={() => setSettingsOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <strong>Terminal & Appearance Settings</strong>
            <div>
              <label htmlFor="font-preset">Available Monospace Fonts ({availableFonts.length})</label>
              <select
                id="font-preset"
                value={terminalFontFamily}
                onChange={(e) => setTerminalFont(e.target.value, terminalFontSize)}
              >
                {availableFonts.map((preset) => (
                  <option key={preset.label} value={preset.value}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="font-custom">Custom Font Family CSS</label>
              <input
                id="font-custom"
                value={terminalFontFamily}
                onChange={(e) => setTerminalFont(e.target.value, terminalFontSize)}
              />
            </div>
            <div>
              <label htmlFor="font-size">Font Size ({terminalFontSize}px)</label>
              <input
                id="font-size"
                type="range"
                min={MIN_FONT_SIZE}
                max={MAX_FONT_SIZE}
                value={terminalFontSize}
                onChange={(e) => setTerminalFont(terminalFontFamily, Number(e.target.value))}
              />
            </div>
            <div>
              <label htmlFor="line-height">Line Height ({terminalLineHeight.toFixed(2)})</label>
              <input
                id="line-height"
                type="range"
                min={1.0}
                max={1.6}
                step={0.05}
                value={terminalLineHeight}
                onChange={(e) =>
                  setTerminalAppearance(Number(e.target.value), cursorStyle, cursorBlink)
                }
              />
            </div>
            <div>
              <label>Cursor Style</label>
              <div className="cli-filter-bar">
                {[CursorStyle.Bar, CursorStyle.Block, CursorStyle.Underline].map((style) => (
                  <button
                    key={style}
                    type="button"
                    className={`cli-chip ${cursorStyle === style ? 'active' : ''}`}
                    onClick={() => setTerminalAppearance(terminalLineHeight, style, cursorBlink)}
                  >
                    {style}
                  </button>
                ))}
              </div>
            </div>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                cursor: 'pointer',
                color: 'var(--text-primary)',
                fontSize: 12,
              }}
            >
              <input
                type="checkbox"
                checked={cursorBlink}
                onChange={(e) =>
                  setTerminalAppearance(terminalLineHeight, cursorStyle, e.target.checked)
                }
                style={{ width: 'auto' }}
              />
              <span>Blinking cursor</span>
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn-primary" onClick={() => setSettingsOpen(false)}>
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="modal-backdrop" onClick={() => setDeleteTarget(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <strong>Remove Project Sessions?</strong>
            <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Are you sure you want to remove <strong>{deleteTarget.name}</strong> and its saved
              sessions? Your source code directory on disk (<code>{deleteTarget.path}</code>) will{' '}
              <strong>not</strong> be deleted.
            </p>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                cursor: 'pointer',
                color: 'var(--text-primary)',
                fontSize: 12,
              }}
            >
              <input
                type="checkbox"
                checked={purgeCliSessions}
                onChange={(e) => setPurgeCliSessions(e.target.checked)}
                style={{ width: 'auto' }}
              />
              <span>Also clean up CLI session storage folder for this project</span>
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button type="button" className="btn-ghost" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                style={{ background: 'var(--accent-red)', color: '#140606' }}
                onClick={() => void handleConfirmDelete()}
              >
                Remove Sessions
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
