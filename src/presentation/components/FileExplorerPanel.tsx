import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AtSign,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  Folder,
  PenLine,
  RefreshCw,
  Trash2,
} from 'lucide-react';

import { useAppStore } from '../../application/useAppStore';
import { GitFileStatus } from '../../domain/enums';
import { FileEntry, Project, Session } from '../../domain/models';
import { formatBytes } from '../../utils/tokens';
import { FileTypeIcon } from './FileTypeIcon';

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.userAgent);

const STATUS_PRIORITY: Record<GitFileStatus, number> = {
  [GitFileStatus.Ignored]: 1,
  [GitFileStatus.Untracked]: 2,
  [GitFileStatus.Added]: 3,
  [GitFileStatus.Modified]: 4,
  [GitFileStatus.Conflicted]: 5,
};

function parentDirOf(relativePath: string): string {
  const idx = relativePath.lastIndexOf('/');
  return idx === -1 ? '' : relativePath.slice(0, idx);
}

function buildEffectiveGitStatusMap(
  rawStatuses: Record<string, GitFileStatus>,
): Record<string, GitFileStatus> {
  const result: Record<string, GitFileStatus> = { ...rawStatuses };
  for (const [path, status] of Object.entries(rawStatuses)) {
    if (status === GitFileStatus.Ignored) continue;
    let dir = parentDirOf(path);
    while (dir) {
      const existing = result[dir];
      if (!existing || STATUS_PRIORITY[status] > STATUS_PRIORITY[existing]) {
        result[dir] = status;
      }
      dir = parentDirOf(dir);
    }
  }
  return result;
}

function resolveEntryGitStatus(
  relativePath: string,
  statusMap: Record<string, GitFileStatus>,
): GitFileStatus | null {
  if (statusMap[relativePath]) return statusMap[relativePath];
  let dir = parentDirOf(relativePath);
  while (dir) {
    if (statusMap[dir] === GitFileStatus.Ignored) {
      return GitFileStatus.Ignored;
    }
    dir = parentDirOf(dir);
  }
  return null;
}

interface FileExplorerPanelProps {
  width: number;
  project: Project | null;
  session: Session | null;
}

type ExplorerMode = 'project' | 'brain';

interface ContextMenuState {
  entry: FileEntry;
  source: ExplorerMode;
  x: number;
  y: number;
}

/**
 * Expandable File Explorer supporting both Project files and Session Brain/Scratch storage
 * with click-to-insert `@path`, `Option+Click` right preview, context menu, and modal editing.
 *
 * @param props - Panel width, active project, and active session.
 * @returns Rendered file explorer panel.
 */
export const FileExplorerPanel: React.FC<FileExplorerPanelProps> = ({
  width,
  project,
  session,
}) => {
  const client = useAppStore((s) => s.client);
  const previewFile = useAppStore((s) => s.previewFile);
  const openFilePreview = useAppStore((s) => s.openFilePreview);
  const closeFilePreview = useAppStore((s) => s.closeFilePreview);
  const queuePromptInsert = useAppStore((s) => s.queuePromptInsert);
  const gitStatusByProject = useAppStore((s) => s.gitStatusByProject);
  const refreshGitStatus = useAppStore((s) => s.refreshGitStatus);
  const showToast = useAppStore((s) => s.showToast);

  const [mode, setMode] = useState<ExplorerMode>('project');
  const activeGit = project ? gitStatusByProject[project.id] : undefined;
  const effectiveGitStatuses = useMemo(() => {
    if (mode !== 'project' || !activeGit?.is_repo) return null;
    return buildEffectiveGitStatusMap(activeGit.file_statuses ?? {});
  }, [mode, activeGit]);
  const [entriesByDir, setEntriesByDir] = useState<Record<string, FileEntry[]>>({});
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [editModal, setEditModal] = useState<{
    source: ExplorerMode;
    entry: FileEntry;
    content: string;
  } | null>(null);
  const [renameModal, setRenameModal] = useState<{
    source: ExplorerMode;
    entry: FileEntry;
    newName: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    source: ExplorerMode;
    entry: FileEntry;
  } | null>(null);

  const loadDirectory = useCallback(
    async (dirPath: string, targetMode: ExplorerMode) => {
      try {
        let items: FileEntry[] = [];
        if (targetMode === 'project' && project) {
          items = await client.listProjectFiles(project.id, dirPath);
        } else if (targetMode === 'brain' && session) {
          items = await client.listBrainFiles(session.id, dirPath);
        }
        setEntriesByDir((prev) => ({ ...prev, [dirPath]: items }));
      } catch (err) {
        showToast(String(err));
      }
    },
    [client, project, session, showToast],
  );

  useEffect(() => {
    setEntriesByDir({});
    setExpandedDirs({});
    void loadDirectory('', mode);
  }, [mode, project?.id, session?.id, loadDirectory]);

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

  const handleToggleDir = (entry: FileEntry) => {
    const nextOpen = !expandedDirs[entry.relative_path];
    setExpandedDirs((prev) => ({ ...prev, [entry.relative_path]: nextOpen }));
    if (nextOpen && !entriesByDir[entry.relative_path]) {
      void loadDirectory(entry.relative_path, mode);
    }
  };

  const handleOpenModalEditor = async (entry: FileEntry, source: ExplorerMode) => {
    try {
      let content = '';
      if (source === 'project' && project) {
        content = await client.readProjectFile(project.id, entry.relative_path);
      } else if (source === 'brain' && session) {
        content = await client.readBrainFile(session.id, entry.relative_path);
      }
      setEditModal({ source, entry, content });
    } catch (err) {
      showToast(String(err));
    }
  };

  const handleSaveModalEditor = async () => {
    if (!editModal) return;
    try {
      if (editModal.source === 'project' && project) {
        await client.writeProjectFile(project.id, editModal.entry.relative_path, editModal.content);
        void refreshGitStatus(project.id);
      } else if (editModal.source === 'brain' && session) {
        await client.writeBrainFile(session.id, editModal.entry.relative_path, editModal.content);
      }
      if (previewFile?.relativePath === editModal.entry.relative_path) {
        await openFilePreview(editModal.source, editModal.entry.name, editModal.entry.relative_path);
      }
      showToast(`Saved ${editModal.entry.name}`);
      setEditModal(null);
    } catch (err) {
      showToast(String(err));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      const { source, entry } = deleteTarget;
      if (source === 'project' && project) {
        await client.deleteProjectEntry(project.id, entry.relative_path);
        void refreshGitStatus(project.id);
      } else if (source === 'brain' && session) {
        await client.deleteBrainEntry(session.id, entry.relative_path);
      }
      if (previewFile?.relativePath === entry.relative_path) {
        closeFilePreview();
      }
      showToast(`Deleted ${entry.name}`);
      setDeleteTarget(null);
      await loadDirectory(parentDirOf(entry.relative_path), source);
    } catch (err) {
      showToast(String(err));
    }
  };

  const handleConfirmRename = async () => {
    if (!renameModal) return;
    const trimmed = renameModal.newName.trim();
    if (!trimmed || trimmed === renameModal.entry.name) {
      setRenameModal(null);
      return;
    }
    try {
      const { source, entry } = renameModal;
      let nextRel = entry.relative_path;
      if (source === 'project' && project) {
        nextRel = await client.renameProjectEntry(project.id, entry.relative_path, trimmed);
        void refreshGitStatus(project.id);
      } else if (source === 'brain' && session) {
        nextRel = await client.renameBrainEntry(session.id, entry.relative_path, trimmed);
      }
      if (previewFile?.relativePath === entry.relative_path && !entry.is_dir) {
        await openFilePreview(source, trimmed, nextRel);
      }
      showToast(`Renamed to ${trimmed}`);
      setRenameModal(null);
      await loadDirectory(parentDirOf(entry.relative_path), source);
    } catch (err) {
      showToast(String(err));
    }
  };

  const handleRevealInFileManager = async (entry: FileEntry, source: ExplorerMode) => {
    try {
      if (source === 'project' && project) {
        await client.revealProjectEntry(project.id, entry.relative_path);
      } else if (source === 'brain' && session) {
        await client.revealBrainEntry(session.id, entry.relative_path);
      }
    } catch (err) {
      showToast(String(err));
    }
  };

  const renderTree = (dirPath: string, depth: number): React.ReactNode => {
    const items = entriesByDir[dirPath] ?? [];
    return items.map((entry) => {
      const isExpanded = Boolean(expandedDirs[entry.relative_path]);
      const isSelected = previewFile?.relativePath === entry.relative_path;
      const gitStatus = effectiveGitStatuses
        ? resolveEntryGitStatus(entry.relative_path, effectiveGitStatuses)
        : null;
      const gitClass = gitStatus ? `git-${gitStatus}` : '';

      return (
        <React.Fragment key={entry.relative_path}>
          <div
            className={`tree-item ${isSelected ? 'selected' : ''} ${gitClass}`}
            style={{ paddingLeft: 8 + depth * 14 }}
            onClick={(e) => {
              if (entry.is_dir) {
                handleToggleDir(entry);
                return;
              }
              if (e.altKey) {
                void openFilePreview(mode, entry.name, entry.relative_path);
              } else if (mode === 'brain') {
                void handleOpenModalEditor(entry, 'brain');
              } else {
                queuePromptInsert(`@${entry.relative_path}`);
                showToast(`Inserted @${entry.relative_path}`);
              }
            }}
            onDoubleClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!entry.is_dir) {
                void openFilePreview(mode, entry.name, entry.relative_path);
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setContextMenu({ entry, source: mode, x: e.clientX, y: e.clientY });
            }}
          >
            {entry.is_dir ? (
              isExpanded ? (
                <ChevronDown size={12} strokeWidth={1.7} />
              ) : (
                <ChevronRight size={12} strokeWidth={1.7} />
              )
            ) : (
              <span style={{ width: 12, display: 'inline-block' }} />
            )}
            {entry.is_dir ? (
              <Folder size={13} strokeWidth={1.7} style={{ flexShrink: 0 }} />
            ) : (
              <FileTypeIcon filename={entry.name} />
            )}
            <span className="tree-name" title={entry.relative_path}>
              {entry.name}
            </span>
            {!entry.is_dir && <span className="tree-size">{formatBytes(entry.size_bytes)}</span>}
            {mode === 'brain' && (
              <button
                type="button"
                className="tree-del"
                title="Delete from session storage"
                onClick={(e) => {
                  e.stopPropagation();
                  setDeleteTarget({ source: 'brain', entry });
                }}
              >
                <Trash2 size={11} strokeWidth={1.7} />
              </button>
            )}
          </div>
          {entry.is_dir && isExpanded && renderTree(entry.relative_path, depth + 1)}
        </React.Fragment>
      );
    });
  };

  const rootItems = entriesByDir[''] ?? [];

  return (
    <section className="side-panel" style={{ width }} data-component="FileExplorerPanel">
      <div className="panel-header">
        <div className="subtabs" style={{ flex: 1 }}>
          <button
            type="button"
            className={`subtab ${mode === 'project' ? 'active' : ''}`}
            title="Project"
            onClick={() => setMode('project')}
          >
            Project
          </button>
          <button
            type="button"
            className={`subtab ${mode === 'brain' ? 'active' : ''}`}
            title="Brain / Scratch"
            onClick={() => setMode('brain')}
          >
            Brain / Scratch
          </button>
        </div>
        <button
          type="button"
          className="icon-btn"
          title="Refresh files"
          onClick={() => {
            void loadDirectory('', mode);
            if (mode === 'project' && project) void refreshGitStatus(project.id);
          }}
        >
          <RefreshCw size={12} strokeWidth={1.7} />
        </button>
      </div>

      <div className="panel-body" onContextMenu={(e) => e.preventDefault()}>
        {mode === 'project' && !project ? (
          <div className="empty-hint">Select a project to browse files.</div>
        ) : mode === 'brain' && !session ? (
          <div className="empty-hint">Select a session to inspect its storage.</div>
        ) : rootItems.length === 0 ? (
          <div className="empty-hint">
            {mode === 'brain' ? 'No Brain/Scratch files for this session.' : 'Directory is empty.'}
          </div>
        ) : (
          renderTree('', 0)
        )}
      </div>

      <div className="explorer-hint">
        {mode === 'project'
          ? 'Click: @prompt · ⌥+Click: preview · RMB: menu'
          : 'Click: edit · ⌥+Click: preview · Trash: delete'}
      </div>

      {contextMenu && (
        <div
          className="context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          {!contextMenu.entry.is_dir && (
            <>
              <div
                className="ctx-item"
                onClick={() => {
                  void openFilePreview(
                    contextMenu.source,
                    contextMenu.entry.name,
                    contextMenu.entry.relative_path,
                  );
                  setContextMenu(null);
                }}
              >
                <span className="ctx-item-left">
                  <Eye size={13} strokeWidth={1.7} />
                  <span>Open on right</span>
                </span>
                <span className="ctx-kbd">⌥+Click</span>
              </div>
              <div
                className="ctx-item"
                onClick={() => {
                  queuePromptInsert(`@${contextMenu.entry.relative_path}`);
                  setContextMenu(null);
                }}
              >
                <span className="ctx-item-left">
                  <AtSign size={13} strokeWidth={1.7} />
                  <span>Insert into PromptBar</span>
                </span>
              </div>
              <div
                className="ctx-item"
                onClick={() => {
                  void handleOpenModalEditor(contextMenu.entry, contextMenu.source);
                  setContextMenu(null);
                }}
              >
                <span className="ctx-item-left">
                  <Edit3 size={13} strokeWidth={1.7} />
                  <span>Edit in modal</span>
                </span>
              </div>
              <div className="ctx-sep" />
            </>
          )}
          <div
            className="ctx-item"
            onClick={() => {
              const full =
                contextMenu.source === 'project' && project
                  ? `${project.path}/${contextMenu.entry.relative_path}`
                  : contextMenu.entry.relative_path;
              if (navigator.clipboard) void navigator.clipboard.writeText(full);
              showToast(`Copied: ${full}`);
              setContextMenu(null);
            }}
          >
            <span className="ctx-item-left">
              <Copy size={13} strokeWidth={1.7} />
              <span>Copy path</span>
            </span>
          </div>
          <div
            className="ctx-item"
            onClick={() => {
              void handleRevealInFileManager(contextMenu.entry, contextMenu.source);
              setContextMenu(null);
            }}
          >
            <span className="ctx-item-left">
              <ExternalLink size={13} strokeWidth={1.7} />
              <span>{IS_MAC ? 'Reveal in Finder' : 'Show in Explorer'}</span>
            </span>
          </div>
          <div className="ctx-sep" />
          <div
            className="ctx-item"
            onClick={() => {
              setRenameModal({
                source: contextMenu.source,
                entry: contextMenu.entry,
                newName: contextMenu.entry.name,
              });
              setContextMenu(null);
            }}
          >
            <span className="ctx-item-left">
              <PenLine size={13} strokeWidth={1.7} />
              <span>Rename</span>
            </span>
          </div>
          <div
            className="ctx-item danger"
            onClick={() => {
              setDeleteTarget({ source: contextMenu.source, entry: contextMenu.entry });
              setContextMenu(null);
            }}
          >
            <span className="ctx-item-left">
              <Trash2 size={13} strokeWidth={1.7} />
              <span>Delete</span>
            </span>
          </div>
        </div>
      )}

      {editModal && (
        <div className="modal-backdrop" onClick={() => setEditModal(null)}>
          <div className="modal" style={{ width: 580 }} onClick={(e) => e.stopPropagation()}>
            <strong>{editModal.entry.relative_path}</strong>
            <textarea
              className="modal-code-editor"
              value={editModal.content}
              onChange={(e) => setEditModal({ ...editModal, content: e.target.value })}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn-ghost" onClick={() => setEditModal(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => void handleSaveModalEditor()}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {renameModal && (
        <div className="modal-backdrop" onClick={() => setRenameModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <strong>Rename {renameModal.entry.is_dir ? 'Folder' : 'File'}</strong>
            <input
              type="text"
              className="modal-input"
              autoFocus
              value={renameModal.newName}
              onChange={(e) => setRenameModal({ ...renameModal, newName: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleConfirmRename();
                if (e.key === 'Escape') setRenameModal(null);
              }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn-ghost" onClick={() => setRenameModal(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => void handleConfirmRename()}
              >
                Rename
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="modal-backdrop" onClick={() => setDeleteTarget(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <strong>
              Delete {deleteTarget.entry.is_dir ? 'Folder' : 'File'}?
            </strong>
            <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Permanently delete <code>{deleteTarget.entry.relative_path}</code>
              {deleteTarget.source === 'brain'
                ? ' from session storage? This frees disk space without changing active LLM context tokens.'
                : ' from disk? This action cannot be undone.'}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn-ghost" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                style={{ background: 'var(--accent-red)', color: '#140606' }}
                onClick={() => void handleConfirmDelete()}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
