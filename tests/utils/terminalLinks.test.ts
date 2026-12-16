import { describe, expect, it } from 'vitest';

import { findTerminalLinks, toProjectRelativePath } from '../../src/utils/terminalLinks';

describe('terminalLinks', () => {
  it('extracts URLs and trims trailing punctuation', () => {
    const line = 'See https://github.com/xxMelkorxx/neon. for details.';
    const links = findTerminalLinks(line);
    expect(links).toHaveLength(1);
    expect(links[0].kind).toBe('url');
    expect(links[0].target).toBe('https://github.com/xxMelkorxx/neon');
  });

  it('extracts relative and absolute file paths with optional line numbers', () => {
    const line = 'Edited src/App.tsx:42 and /Users/user/Documents/MyProjects/ai-app/README.md#L10-L20';
    const links = findTerminalLinks(line);
    expect(links.map((l) => [l.kind, l.target])).toEqual([
      ['file', 'src/App.tsx'],
      ['file', '/Users/user/Documents/MyProjects/ai-app/README.md'],
    ]);
  });

  it('resolves project-relative paths cleanly', () => {
    expect(
      toProjectRelativePath(
        '/Users/user/Documents/MyProjects/ai-app/src/App.tsx',
        '/Users/user/Documents/MyProjects/ai-app',
      ),
    ).toBe('src/App.tsx');
    expect(toProjectRelativePath('./src/utils/markdown.ts', '/repo')).toBe('src/utils/markdown.ts');
    expect(toProjectRelativePath('/tmp/other.txt', '/repo')).toBeNull();
  });

  it('extracts and normalizes Windows paths', () => {
    const line = 'Updated C:\\Users\\dev\\neon\\src\\App.tsx:18 and src\\utils\\platform.ts';
    const links = findTerminalLinks(line);
    expect(links.map((l) => [l.kind, l.target])).toEqual([
      ['file', 'C:\\Users\\dev\\neon\\src\\App.tsx'],
      ['file', 'src\\utils\\platform.ts'],
    ]);
    expect(
      toProjectRelativePath('C:\\Users\\dev\\neon\\src\\App.tsx', 'c:\\Users\\dev\\neon'),
    ).toBe('src/App.tsx');
    expect(toProjectRelativePath('D:\\other\\file.txt', 'C:\\Users\\dev\\neon')).toBeNull();
  });
});
