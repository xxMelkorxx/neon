import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Copy,
  Folder,
  GitBranch as GitBranchIcon,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';

import { useAppStore } from '../../application/useAppStore';
import { GitBranch } from '../../domain/models';
import { BranchTreeNode, buildBranchTree } from '../../utils/gitTree';

interface GitBottomDrawerProps {
  height: number;
}

const BRANCHES_COL_WIDTH_KEY = 'agywarp_git_branches_width';
const DEFAULT_BRANCHES_WIDTH = 260;
const MIN_BRANCHES_WIDTH = 160;
const MAX_BRANCHES_WIDTH = 520;

function readSavedBranchesWidth(): number {
  try {
    const raw = window.localStorage.getItem(BRANCHES_COL_WIDTH_KEY);
    if (!raw) return DEFAULT_BRANCHES_WIDTH;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return DEFAULT_BRANCHES_WIDTH;
    return Math.min(MAX_BRANCHES_WIDTH, Math.max(MIN_BRANCHES_WIDTH, parsed));
  } catch {
    return DEFAULT_BRANCHES_WIDTH;
  }
}

interface BranchContextMenuState {
  branch: GitBranch;
  x: number;
  y: number;
}

/**
 * Collapsible PyCharm-style bottom Git panel showing Local & Remote branch trees,
 * recent commits, context-menu checkout, and inline branch creation.
 *
 * @param props - Drawer height in pixels.
 * @returns Rendered Git bottom drawer or null when collapsed.
 */
export const GitBottomDrawer: React.FC<GitBottomDrawerProps> = ({ height }) => {
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const gitDrawerOpen = useAppStore((s) => s.gitDrawerOpen);
  const gitStatusByProject = useAppStore((s) => s.gitStatusByProject);
  const toggleGitDrawer = useAppStore((s) => s.toggleGitDrawer);
  const refreshGitStatus = useAppStore((s) => s.refreshGitStatus);
  const checkoutBranch = useAppStore((s) => s.checkoutBranch);
  const createBranch = useAppStore((s) => s.createBranch);
  const showToast = useAppStore((s) => s.showToast);

  const [newBranch, setNewBranch] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [selectedBranch, setSelectedBranch] = useState<string | null>(null);
  const [branchesWidth, setBranchesWidth] = useState<number>(readSavedBranchesWidth);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    local: true,
    remote: true,
    'remote/origin': true,
  });
  const [contextMenu, setContextMenu] = useState<BranchContextMenuState | null>(null);

  const handleResizeBranches = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = branchesWidth;
    const onMove = (ev: MouseEvent) => {
      const next = Math.min(
        MAX_BRANCHES_WIDTH,
        Math.max(MIN_BRANCHES_WIDTH, startWidth + (ev.clientX - startX)),
      );
      setBranchesWidth(next);
      try {
        window.localStorage.setItem(BRANCHES_COL_WIDTH_KEY, String(next));
      } catch {
        // Ignore storage errors in restricted contexts.
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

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

  const status = activeProjectId ? gitStatusByProject[activeProjectId] : null;

  const { localTree, remoteTree, localCount, remoteCount } = useMemo(() => {
    const all = status?.branches ?? [];
    const query = branchFilter.trim().toLowerCase();
    const filtered = query ? all.filter((b) => b.name.toLowerCase().includes(query)) : all;
    const local = filtered.filter((b) => !b.is_remote);
    const remote = filtered.filter((b) => b.is_remote);
    return {
      localTree: buildBranchTree(local, 'local'),
      remoteTree: buildBranchTree(remote, 'remote'),
      localCount: local.length,
      remoteCount: remote.length,
    };
  }, [status?.branches, branchFilter]);

  if (!gitDrawerOpen) return null;

  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => ({ ...prev, [key]: !(prev[key] ?? true) }));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBranch.trim()) return;
    await createBranch(newBranch.trim());
    setNewBranch('');
  };

  const renderBranchNodes = (nodes: BranchTreeNode[], depth: number): React.ReactNode =>
    nodes.map((node) => {
      if (!node.branch) {
        const isOpen = expandedGroups[node.key] ?? true;
        return (
          <React.Fragment key={node.key}>
            <div
              className="branch-folder"
              style={{ paddingLeft: 8 + depth * 12 }}
              onClick={() => toggleGroup(node.key)}
              onContextMenu={(e) => e.preventDefault()}
            >
              {isOpen ? (
                <ChevronDown size={11} strokeWidth={1.7} />
              ) : (
                <ChevronRight size={11} strokeWidth={1.7} />
              )}
              <Folder size={12} strokeWidth={1.7} />
              <span className="branch-label">{node.label}</span>
            </div>
            {isOpen && renderBranchNodes(node.children, depth + 1)}
          </React.Fragment>
        );
      }

      const br = node.branch;
      const isSelected = selectedBranch === br.name;
      return (
        <div
          key={node.key}
          className={`branch-item ${br.is_current ? 'current' : ''} ${isSelected ? 'selected' : ''}`}
          style={{ paddingLeft: 10 + depth * 12 }}
          title={br.name}
          onClick={() => setSelectedBranch(br.name)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setSelectedBranch(br.name);
            setContextMenu({ branch: br, x: e.clientX, y: e.clientY });
          }}
        >
          <span className="branch-item-left">
            {br.is_remote ? (
              <Cloud size={11} strokeWidth={1.7} style={{ opacity: 0.75, flexShrink: 0 }} />
            ) : (
              <GitBranchIcon size={11} strokeWidth={1.7} style={{ flexShrink: 0 }} />
            )}
            <span className="branch-label">{node.label}</span>
          </span>
          {br.is_current && <span className="branch-head-tag">HEAD</span>}
        </div>
      );
    });

  return (
    <section className="bottom-drawer" style={{ height }} data-component="GitBottomDrawer">
      <div className="panel-header" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <GitBranchIcon size={13} strokeWidth={1.7} style={{ color: 'var(--accent)' }} />
          <span className="panel-title">Git Branches & History</span>
          {status?.current_branch && (
            <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--accent)' }}>
              ({status.current_branch})
            </span>
          )}
        </div>

        <form onSubmit={handleCreate} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <input
            type="text"
            className="search-input"
            style={{ width: 180, padding: '3px 7px' }}
            placeholder="New branch (feat/...)"
            value={newBranch}
            onChange={(e) => setNewBranch(e.target.value)}
            disabled={!status?.is_repo}
          />
          <button
            type="submit"
            className="btn-ghost"
            disabled={!status?.is_repo || !newBranch.trim()}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <Plus size={11} strokeWidth={1.7} />
            <span>Create</span>
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => void refreshGitStatus()}
            title="Refresh Git status"
          >
            <RefreshCw size={12} strokeWidth={1.7} />
          </button>
          <button type="button" className="icon-btn" onClick={toggleGitDrawer} title="Close Git">
            <X size={13} strokeWidth={1.7} />
          </button>
        </form>
      </div>

      {!status?.is_repo ? (
        <div className="empty-hint" style={{ padding: 14 }}>
          Current project folder is not a Git repository.
        </div>
      ) : (
        <div className="git-layout">
          <div
            className="git-branches-col"
            style={{ width: branchesWidth }}
            onContextMenu={(e) => e.preventDefault()}
          >
            <input
              type="text"
              className="search-input"
              style={{ width: '100%', padding: '3px 7px', marginBottom: 6 }}
              placeholder="Filter branches..."
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
            />

            <div className="branch-tree-scroll">
              <div className="branch-group-header" onClick={() => toggleGroup('local')}>
                {expandedGroups.local ? (
                  <ChevronDown size={11} strokeWidth={1.7} />
                ) : (
                  <ChevronRight size={11} strokeWidth={1.7} />
                )}
                <span>Local</span>
                <span className="branch-count">{localCount}</span>
              </div>
              {expandedGroups.local && renderBranchNodes(localTree, 1)}

              <div
                className="branch-group-header"
                style={{ marginTop: 6 }}
                onClick={() => toggleGroup('remote')}
              >
                {expandedGroups.remote ? (
                  <ChevronDown size={11} strokeWidth={1.7} />
                ) : (
                  <ChevronRight size={11} strokeWidth={1.7} />
                )}
                <span>Remote</span>
                <span className="branch-count">{remoteCount}</span>
              </div>
              {expandedGroups.remote &&
                (remoteTree.length > 0 ? (
                  renderBranchNodes(remoteTree, 1)
                ) : (
                  <div className="empty-hint" style={{ paddingLeft: 20 }}>
                    No remote branches
                  </div>
                ))}
            </div>

            <div className="git-branch-hint">Click: select · RMB: Checkout</div>
          </div>

          <div
            className="resizer-v"
            title="Drag to resize branches column"
            onMouseDown={handleResizeBranches}
          />

          <div className="git-graph-col">
            {status.commits.map((c) => (
              <div key={c.hash} className="commit-row">
                <span style={{ color: 'var(--accent)' }}>●</span>
                <button
                  type="button"
                  className="commit-hash"
                  title="Click to copy commit hash"
                  onClick={() => {
                    if (navigator.clipboard) void navigator.clipboard.writeText(c.hash);
                    showToast(`Copied commit ${c.hash}`);
                  }}
                >
                  {c.hash}
                </button>
                {c.refs && <span className="commit-ref">{c.refs}</span>}
                <span className="commit-msg">{c.message}</span>
                <span className="commit-time">{c.relative_time}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {contextMenu && (
        <div
          className="context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          {!contextMenu.branch.is_current && (
            <div
              className="ctx-item"
              onClick={() => {
                void checkoutBranch(contextMenu.branch.name);
                setContextMenu(null);
              }}
            >
              <span className="ctx-item-left">
                <Check size={13} strokeWidth={1.7} />
                <span>
                  {contextMenu.branch.is_remote
                    ? `Checkout '${contextMenu.branch.name}'`
                    : 'Checkout'}
                </span>
              </span>
            </div>
          )}
          <div
            className="ctx-item"
            onClick={() => {
              if (navigator.clipboard) {
                void navigator.clipboard.writeText(contextMenu.branch.name);
              }
              showToast(`Copied: ${contextMenu.branch.name}`);
              setContextMenu(null);
            }}
          >
            <span className="ctx-item-left">
              <Copy size={13} strokeWidth={1.7} />
              <span>Copy branch name</span>
            </span>
          </div>
        </div>
      )}
    </section>
  );
};
