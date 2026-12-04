import React, { useEffect, useState } from 'react';
import { FileText, X } from 'lucide-react';

import { useAppStore } from '../../application/useAppStore';
import {
  isMarkdownTableSeparator,
  normalizeJiraAndMarkdown,
  parseMarkdownTableAlignments,
  parseMarkdownTableRow,
} from '../../utils/markdown';

interface FilePreviewPaneProps {
  width: number;
}

const INLINE_TOKEN_RE =
  /(<br\s*\/?>|`[^`]+`|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*\n]+\*|\[[^\]]+\]\(https?:\/\/[^)]+\)|https?:\/\/[^\s<>)]+)/gi;

function renderInlineMarkdown(
  text: string,
  onOpenUrl: (url: string) => void,
): React.ReactNode[] {
  const parts = text.split(INLINE_TOKEN_RE);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (/^<br\s*\/?>$/i.test(part)) {
      return <br key={idx} />;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className="preview-inline-code">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} style={{ color: 'var(--text-primary)' }}>
          {renderInlineMarkdown(part.slice(2, -2), onOpenUrl)}
        </strong>
      );
    }
    if (part.startsWith('~~') && part.endsWith('~~') && part.length > 4) {
      return (
        <del key={idx} style={{ opacity: 0.7 }}>
          {renderInlineMarkdown(part.slice(2, -2), onOpenUrl)}
        </del>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={idx}>{renderInlineMarkdown(part.slice(1, -1), onOpenUrl)}</em>;
    }
    const linkMatch = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
    if (linkMatch) {
      const [, label, url] = linkMatch;
      return (
        <button
          key={idx}
          type="button"
          className="preview-link"
          title={url}
          onClick={() => onOpenUrl(url)}
        >
          {label}
        </button>
      );
    }
    if (part.startsWith('http://') || part.startsWith('https://')) {
      return (
        <button
          key={idx}
          type="button"
          className="preview-link"
          title={part}
          onClick={() => onOpenUrl(part)}
        >
          {part}
        </button>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderMarkdownBlocks(
  rawContent: string,
  onOpenUrl: (url: string) => void,
): React.ReactNode[] {
  const normalized = normalizeJiraAndMarkdown(rawContent);
  const lines = normalized.split('\n');
  const nodes: React.ReactNode[] = [];
  let inCode = false;
  let codeLines: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      if (inCode) {
        nodes.push(
          <pre key={`code-${i}`} className="preview-code-block">
            {codeLines.join('\n')}
          </pre>,
        );
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }

    if (inCode) {
      codeLines.push(line);
      continue;
    }

    // GFM pipe table: header row followed by delimiter row (`|---|---|`).
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isMarkdownTableSeparator(lines[i + 1])
    ) {
      const headers = parseMarkdownTableRow(line);
      const alignments = parseMarkdownTableAlignments(lines[i + 1]);
      const bodyRows: string[][] = [];
      let j = i + 2;
      while (j < lines.length) {
        const rowLine = lines[j].trim();
        if (!rowLine || !rowLine.includes('|')) break;
        bodyRows.push(parseMarkdownTableRow(lines[j]));
        j += 1;
      }

      nodes.push(
        <div key={`tbl-${i}`} className="preview-table-wrap">
          <table className="preview-table">
            <thead>
              <tr>
                {headers.map((cell, cIdx) => (
                  <th key={cIdx} style={{ textAlign: alignments[cIdx] ?? 'left' }}>
                    {renderInlineMarkdown(cell, onOpenUrl)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bodyRows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} style={{ textAlign: alignments[cIdx] ?? 'left' }}>
                      {renderInlineMarkdown(row[cIdx] ?? '', onOpenUrl)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      i = j - 1;
      continue;
    }

    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      nodes.push(<hr key={i} className="preview-hr" />);
    } else if (line.startsWith('# ')) {
      nodes.push(<h1 key={i}>{renderInlineMarkdown(line.slice(2), onOpenUrl)}</h1>);
    } else if (line.startsWith('## ')) {
      nodes.push(<h2 key={i}>{renderInlineMarkdown(line.slice(3), onOpenUrl)}</h2>);
    } else if (line.startsWith('### ')) {
      nodes.push(<h3 key={i}>{renderInlineMarkdown(line.slice(4), onOpenUrl)}</h3>);
    } else if (/^#{4,6}\s+/.test(line)) {
      nodes.push(<h3 key={i}>{renderInlineMarkdown(line.replace(/^#{4,6}\s+/, ''), onOpenUrl)}</h3>);
    } else if (trimmed.startsWith('> ')) {
      nodes.push(
        <blockquote key={i} className="preview-quote">
          {renderInlineMarkdown(trimmed.slice(2), onOpenUrl)}
        </blockquote>,
      );
    } else if (/^\s*[-*]\s+\[([ xX])\]\s+/.test(line)) {
      const indent = line.search(/\S/);
      const checked = /^\s*[-*]\s+\[[xX]\]\s+/.test(line);
      const body = line.replace(/^\s*[-*]\s+\[[ xX]\]\s+/, '');
      nodes.push(
        <div key={i} className="preview-li" style={{ paddingLeft: 8 + Math.min(indent, 6) * 6 }}>
          {checked ? '☑ ' : '☐ '}
          {renderInlineMarkdown(body, onOpenUrl)}
        </div>,
      );
    } else if (/^\s*[-*]\s+/.test(line)) {
      const indent = line.search(/\S/);
      const body = line.replace(/^\s*[-*]\s+/, '');
      nodes.push(
        <div key={i} className="preview-li" style={{ paddingLeft: 8 + Math.min(indent, 6) * 6 }}>
          • {renderInlineMarkdown(body, onOpenUrl)}
        </div>,
      );
    } else if (/^\s*\d+\.\s+/.test(line)) {
      const indent = line.search(/\S/);
      const numMatch = line.match(/^\s*(\d+\.)\s+(.*)$/);
      nodes.push(
        <div key={i} className="preview-li" style={{ paddingLeft: 8 + Math.min(indent, 6) * 6 }}>
          {numMatch ? `${numMatch[1]} ` : ''}
          {renderInlineMarkdown(numMatch ? numMatch[2] : trimmed, onOpenUrl)}
        </div>,
      );
    } else if (trimmed.length > 0) {
      nodes.push(<p key={i}>{renderInlineMarkdown(line, onOpenUrl)}</p>);
    }
  }

  if (inCode && codeLines.length > 0) {
    nodes.push(
      <pre key="code-tail" className="preview-code-block">
        {codeLines.join('\n')}
      </pre>,
    );
  }

  return nodes;
}

/**
 * Warp-style split right file viewer supporting `Rendered` (Markdown + Jira Wiki) and `Raw` modes.
 *
 * @param props - Pane width in pixels.
 * @returns Rendered file preview pane or null when closed.
 */
export const FilePreviewPane: React.FC<FilePreviewPaneProps> = ({ width }) => {
  const client = useAppStore((s) => s.client);
  const previewFile = useAppStore((s) => s.previewFile);
  const closeFilePreview = useAppStore((s) => s.closeFilePreview);
  const showToast = useAppStore((s) => s.showToast);
  const [viewMode, setViewMode] = useState<'rendered' | 'raw'>('rendered');

  useEffect(() => {
    if (!previewFile) return;
    setViewMode(previewFile.name.toLowerCase().endsWith('.md') ? 'rendered' : 'raw');
  }, [previewFile]);

  if (!previewFile) return null;

  const isMarkdown = previewFile.name.toLowerCase().endsWith('.md');
  const handleOpenUrl = (url: string) => {
    void client.openExternalUrl(url).catch((err) => showToast(String(err)));
  };

  return (
    <section className="file-preview-pane" style={{ width }} data-component="FilePreviewPane">
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
          <FileText size={13} strokeWidth={1.7} style={{ color: 'var(--accent)', flexShrink: 0 }} />
          <span className="preview-filename" title={previewFile.relativePath}>
            {previewFile.name}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {isMarkdown && (
            <div className="subtabs" style={{ flexShrink: 0 }}>
              <button
                type="button"
                className={`subtab ${viewMode === 'rendered' ? 'active' : ''}`}
                style={{ flex: 'none' }}
                onClick={() => setViewMode('rendered')}
              >
                Rendered
              </button>
              <button
                type="button"
                className={`subtab ${viewMode === 'raw' ? 'active' : ''}`}
                style={{ flex: 'none' }}
                onClick={() => setViewMode('raw')}
              >
                Raw
              </button>
            </div>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={closeFilePreview}
            title="Close preview"
          >
            <X size={13} strokeWidth={1.7} />
          </button>
        </div>
      </div>

      <div className="preview-body">
        {viewMode === 'rendered' && isMarkdown ? (
          <div className="preview-rendered">
            {renderMarkdownBlocks(previewFile.content, handleOpenUrl)}
          </div>
        ) : (
          <pre className="preview-raw">{previewFile.content}</pre>
        )}
      </div>
    </section>
  );
};
