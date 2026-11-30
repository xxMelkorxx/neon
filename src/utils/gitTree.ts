import { GitBranch } from '../domain/models';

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
