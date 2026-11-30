import { describe, expect, it } from 'vitest';

import { buildBranchTree } from '../../src/utils/gitTree';

describe('buildBranchTree', () => {
  it('groups slash-delimited branches into folders and sorts current branch first', () => {
    const tree = buildBranchTree(
      [
        { name: 'feat/git-panel', is_current: false, is_remote: false },
        { name: 'feat/explorer', is_current: false, is_remote: false },
        { name: 'main', is_current: true, is_remote: false },
        { name: 'dev', is_current: false, is_remote: false },
      ],
      'local',
    );

    expect(tree[0].label).toBe('feat');
    expect(tree[0].branch).toBeUndefined();
    expect(tree[0].children.map((c) => c.label)).toEqual(['explorer', 'git-panel']);
    expect(tree[1].label).toBe('main');
    expect(tree[1].branch?.is_current).toBe(true);
    expect(tree[2].label).toBe('dev');
  });
});
