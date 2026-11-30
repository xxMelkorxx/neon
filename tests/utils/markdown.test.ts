import { describe, expect, it } from 'vitest';

import { normalizeJiraAndMarkdown } from '../../src/utils/markdown';

describe('normalizeJiraAndMarkdown', () => {
  it('converts Jira code blocks, inline monospace, bold, headings, and links into Markdown', () => {
    const jira = [
      'h2. Migration Hygiene',
      '{*}Сейчас{*}: *1. {{op.get_bind()}} at module level*',
      '{code:python}',
      'alembic -c simplecv\\_api/alembic.ini heads',
      '{code}',
      'See [Docs|https://example.com/docs] for details.',
    ].join('\n');

    const md = normalizeJiraAndMarkdown(jira);
    expect(md).toContain('## Migration Hygiene');
    expect(md).toContain('**Сейчас**: **1. `op.get_bind()` at module level**');
    expect(md).toContain('```python');
    expect(md).toContain('alembic -c simplecv_api/alembic.ini heads');
    expect(md).toContain('[Docs](https://example.com/docs)');
  });
});
