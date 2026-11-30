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
