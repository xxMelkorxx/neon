export interface TerminalLinkMatch {
  kind: 'url' | 'file';
  raw: string;
  target: string;
  start: number;
  end: number;
}

const URL_RE = /https?:\/\/[^\s<>"'`\]]+/g;
const TRAILING_PUNCT_RE = /[.,;:!?)]+$/;
const FILE_PATH_RE =
  /(?:[A-Za-z]:\\[^\s<>"'`\]]+|~\/|\/(?:Users|tmp|var|opt|etc|home|Applications)\/|\.{1,2}[\\/]|[A-Za-z0-9_.-]+[\\/])[A-Za-z0-9_./\\@-]+(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)?|\b[A-Za-z0-9_.-]+\.(?:tsx?|jsx?|rs|py|md|json|ya?ml|toml|css|scss|html|sh|zsh|ps1|bat|cmd|sql|txt|log|env|png|jpe?g|svg|pdf|zip)\b(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)?/g;

const LINE_SUFFIX_RE = /(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)$/;

function overlaps(start: number, end: number, existing: TerminalLinkMatch[]): boolean {
  return existing.some((m) => start < m.end && end > m.start);
}

/**
 * Extracts clickable HTTP(S) URLs and filesystem paths from a single terminal line.
 *
 * @param line - Plain text content of a terminal buffer line.
 * @returns Ordered non-overlapping list of URL and file-path matches.
 */
export function findTerminalLinks(line: string): TerminalLinkMatch[] {
  if (!line || line.trim().length === 0) return [];
  const matches: TerminalLinkMatch[] = [];

  URL_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = URL_RE.exec(line)) !== null) {
    const raw = m[0].replace(TRAILING_PUNCT_RE, '');
    if (raw.length <= 'https://'.length) continue;
    matches.push({
      kind: 'url',
      raw,
      target: raw,
      start: m.index,
      end: m.index + raw.length,
    });
  }

  FILE_PATH_RE.lastIndex = 0;
  while ((m = FILE_PATH_RE.exec(line)) !== null) {
    const raw = m[0].replace(TRAILING_PUNCT_RE, '');
    if (!raw || raw.startsWith('//')) continue;
    const start = m.index;
    const end = start + raw.length;
    if (overlaps(start, end, matches)) continue;
    const target = raw.replace(LINE_SUFFIX_RE, '');
    if (!target || target === '.' || target === '..') continue;
    matches.push({
      kind: 'file',
      raw,
      target,
      start,
      end,
    });
  }

  matches.sort((a, b) => a.start - b.start);
  return matches;
}

/**
 * Converts a detected file path into a project-relative path when it resides inside `projectPath`
 * or is already relative.
 *
 * @param targetPath - Detected file path (without `:line` suffix).
 * @param projectPath - Active project root directory.
 * @returns Project-relative POSIX path, or `null` if the path points outside the project.
 */
export function toProjectRelativePath(
  targetPath: string,
  projectPath?: string | null,
): string | null {
  const cleaned = targetPath.trim().replace(/^file:\/\//, '').replace(/\\/g, '/');
  if (!cleaned) return null;

  if (projectPath) {
    const normRoot = projectPath.replace(/\\/g, '/').replace(/\/+$/, '');
    if (cleaned.startsWith(`${normRoot}/`)) {
      return cleaned.slice(normRoot.length + 1);
    }
    if (
      /^[A-Za-z]:\//.test(normRoot) &&
      cleaned.toLowerCase().startsWith(`${normRoot.toLowerCase()}/`)
    ) {
      return cleaned.slice(normRoot.length + 1);
    }
  }

  if (cleaned.startsWith('/') || cleaned.startsWith('~') || /^[A-Za-z]:\//.test(cleaned)) {
    return null;
  }

  return cleaned.replace(/^\.\//, '');
}
