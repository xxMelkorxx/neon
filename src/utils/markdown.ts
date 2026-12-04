/**
 * Normalizes Jira Wiki Markup syntax (`{code}`, `{{mono}}`, `h2.`, `*bold*`, `[text|url]`, `\_`)
 * into standard Markdown so `FilePreviewPane` can render both Markdown and Jira descriptions cleanly.
 *
 * @param input - Raw Markdown or Jira Wiki Markup text.
 * @returns Normalized Markdown string.
 */
export function normalizeJiraAndMarkdown(input: string): string {
  let text = input.replace(/\r\n/g, '\n');

  // Convert Jira {code} / {code:lang} / {noformat} blocks into fenced Markdown code blocks.
  text = text.replace(/\{code(?::([^}\n]+))?\}/g, (_m, lang) => {
    const cleanLang = typeof lang === 'string' ? lang.split('|')[0].trim() : '';
    return `\n\`\`\`${cleanLang}\n`;
  });
  text = text.replace(/\{noformat\}/g, '\n```\n');

  const lines = text.split('\n');
  const out: string[] = [];
  let inCode = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('```')) {
      inCode = !inCode;
      out.push(trimmed);
      continue;
    }

    if (inCode) {
      out.push(rawLine.replace(/\\([_*{}[\]])/g, '$1'));
      continue;
    }

    let line = rawLine;

    // Jira headings: h1. .. h4.
    const headingMatch = line.match(/^\s*h([1-4])\.\s+(.*)$/);
    if (headingMatch) {
      const level = Number(headingMatch[1]);
      line = `${'#'.repeat(level)} ${headingMatch[2]}`;
    } else if (/^\s*bq\.\s+/.test(line)) {
      line = line.replace(/^\s*bq\.\s+/, '> ');
    } else if (/^\s*\*{2,}\s+/.test(line)) {
      line = line.replace(/^\s*\*{2,}\s+/, '  - ');
    }

    // Jira curly-brace inline emphasis: {*}bold{*}, {_}italic{_}, {-}strike{-}, {+}underline{+}
    line = line.replace(/\{\*\}([^*\n]+?)\{\*\}/g, '**$1**');
    line = line.replace(/\{_\}([^_\n]+?)\{_\}/g, '*$1*');
    line = line.replace(/\{-\}([^-\n]+?)\{-\}/g, '$1');
    line = line.replace(/\{\+\}([^+\n]+?)\{\+\}/g, '$1');

    // Jira inline monospace {{code}} -> `code`
    line = line.replace(/\{\{([^}]+)\}\}/g, '`$1`');

    // Jira links [label|https://...] -> [label](https://...)
    line = line.replace(/\[([^|\]]+)\|(https?:\/\/[^\]]+)\]/g, '[$1]($2)');

    // Jira bold *text* -> **text** (only when not already **bold** and not a list marker)
    line = line.replace(/(^|[\s(])\*([^*\n]+?)\*(?=[\s.,:;!?)}\]]|$)/g, '$1**$2**');

    // Unescape common Jira backslash escapes like \_
    line = line.replace(/\\([_*{}[\]])/g, '$1');

    out.push(line);
  }

  return out.join('\n');
}

/**
 * Checks whether a Markdown line is a GFM table separator row (e.g. `|---|:---:|---:|`).
 *
 * @param line - Candidate Markdown line.
 * @returns `true` if the line is a valid table delimiter row.
 */
export function isMarkdownTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  const stripped = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  const cells = stripped.split('|');
  return cells.length >= 1 && cells.every((cell) => /^\s*:?-{3,}:?\s*$/.test(cell));
}

/**
 * Parses a single GFM table row into cell strings while preserving pipes inside backticks
 * and escaped `\|` sequences.
 *
 * @param line - Raw Markdown table row.
 * @returns Array of trimmed cell strings.
 */
export function parseMarkdownTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let current = '';
  let inCode = false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === '\\' && i + 1 < trimmed.length && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      current += ch;
      continue;
    }
    if (ch === '|' && !inCode) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

/**
 * Parses column alignments from a GFM table separator row.
 *
 * @param line - Valid GFM separator row.
 * @returns Array of CSS `textAlign` values per column.
 */
export function parseMarkdownTableAlignments(line: string): Array<'left' | 'center' | 'right'> {
  return parseMarkdownTableRow(line).map((cell) => {
    const starts = cell.startsWith(':');
    const ends = cell.endsWith(':');
    if (starts && ends) return 'center';
    if (ends) return 'right';
    return 'left';
  });
}
