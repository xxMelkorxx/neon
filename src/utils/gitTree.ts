import { GitFileStatus } from '../domain/enums';
import { GitBranch } from '../domain/models';

const STATUS_PRIORITY: Record<GitFileStatus, number> = {
  [GitFileStatus.Ignored]: 1,
  [GitFileStatus.Untracked]: 2,
  [GitFileStatus.Added]: 3,
  [GitFileStatus.Modified]: 4,
  [GitFileStatus.Conflicted]: 5,
};

/**
 * Returns the POSIX parent directory path for a relative path, or `""` for root entries.
 *
 * @param relativePath - Relative path inside a workspace root.
 * @returns Parent directory path.
 */
export function parentDirOf(relativePath: string): string {
  const idx = relativePath.lastIndexOf('/');
  return idx === -1 ? '' : relativePath.slice(0, idx);
}

/**
 * Propagates file-level Git statuses upward to ancestor directories by priority.
 *
 * @param rawStatuses - Map of relative paths to `GitFileStatus`.
 * @returns Enriched status map including ancestor directories.
 */
export function buildEffectiveGitStatusMap(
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

/**
 * Resolves the effective Git status for a file or directory, inheriting `Ignored` from ancestors.
 *
 * @param relativePath - Relative path to evaluate.
 * @param statusMap - Status map produced by `buildEffectiveGitStatusMap`.
 * @returns Effective `GitFileStatus` or `null`.
 */
export function resolveEntryGitStatus(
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

export interface BranchTreeNode {
  key: string;
  label: string;
  branch?: GitBranch;
  children: BranchTreeNode[];
}

/**
 * Groups flat Git branch names into a hierarchical PyCharm-style folder tree split on `/`.
 *
 * @param branches - Flat list of local or remote `GitBranch` items.
 * @param prefix - Unique key prefix (`local` or `remote`).
 * @returns Sorted tree nodes with folders first and leaf branches alphabetically.
 */
export function buildBranchTree(branches: GitBranch[], prefix: string): BranchTreeNode[] {
  const root: BranchTreeNode = { key: prefix, label: prefix, children: [] };

  for (const branch of branches) {
    const segments = branch.name.split('/').filter(Boolean);
    if (segments.length === 0) continue;

    let cursor = root;
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      const isLeaf = i === segments.length - 1;
      const nodeKey = `${cursor.key}/${seg}`;

      if (isLeaf) {
        cursor.children.push({
          key: `${nodeKey}#leaf`,
          label: seg,
          branch,
          children: [],
        });
      } else {
        let folder = cursor.children.find((child) => !child.branch && child.label === seg);
        if (!folder) {
          folder = { key: nodeKey, label: seg, children: [] };
          cursor.children.push(folder);
        }
        cursor = folder;
      }
    }
  }

  const sortNodes = (nodes: BranchTreeNode[]) => {
    nodes.sort((a, b) => {
      const aFolder = !a.branch;
      const bFolder = !b.branch;
      if (aFolder !== bFolder) return aFolder ? -1 : 1;
      if (a.branch?.is_current !== b.branch?.is_current) {
        return a.branch?.is_current ? -1 : 1;
      }
      return a.label.localeCompare(b.label);
    });
    for (const node of nodes) {
      if (node.children.length > 0) sortNodes(node.children);
    }
  };

  sortNodes(root.children);
  return root.children;
}
