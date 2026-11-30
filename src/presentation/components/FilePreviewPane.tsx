import React, { useEffect, useState } from 'react';
import { FileText, X } from 'lucide-react';

import { useAppStore } from '../../application/useAppStore';
import { normalizeJiraAndMarkdown } from '../../utils/markdown';

interface FilePreviewPaneProps {
  width: number;
}

const INLINE_TOKEN_RE =
  /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^)]+\)|https?:\/\/[^\s<>)]+)/g;

function renderInlineMarkdown(
  text: string,
  onOpenUrl: (url: string) => void,
): React.ReactNode[] {
  const parts = text.split(INLINE_TOKEN_RE);
  return parts.map((part, idx) => {
    if (!part) return null;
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

  lines.forEach((line, idx) => {
    if (line.trim().startsWith('```')) {
      if (inCode) {
        nodes.push(
          <pre key={`code-${idx}`} className="preview-code-block">
            {codeLines.join('\n')}
          </pre>,
        );
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      return;
    }

    if (inCode) {
      codeLines.push(line);
      return;
    }

    const trimmed = line.trim();
    if (line.startsWith('# ')) {
      nodes.push(<h1 key={idx}>{renderInlineMarkdown(line.slice(2), onOpenUrl)}</h1>);
    } else if (line.startsWith('## ')) {
      nodes.push(<h2 key={idx}>{renderInlineMarkdown(line.slice(3), onOpenUrl)}</h2>);
    } else if (line.startsWith('### ')) {
      nodes.push(<h3 key={idx}>{renderInlineMarkdown(line.slice(4), onOpenUrl)}</h3>);
    } else if (line.startsWith('#### ')) {
      nodes.push(<h3 key={idx}>{renderInlineMarkdown(line.slice(5), onOpenUrl)}</h3>);
    } else if (trimmed.startsWith('> ')) {
      nodes.push(
        <blockquote key={idx} className="preview-quote">
          {renderInlineMarkdown(trimmed.slice(2), onOpenUrl)}
        </blockquote>,
      );
    } else if (/^\s*[-*]\s+/.test(line)) {
      const indent = line.search(/\S/);
      const body = line.replace(/^\s*[-*]\s+/, '');
      nodes.push(
        <div key={idx} className="preview-li" style={{ paddingLeft: 8 + Math.min(indent, 6) * 6 }}>
          • {renderInlineMarkdown(body, onOpenUrl)}
        </div>,
      );
    } else if (trimmed.length > 0) {
      nodes.push(<p key={idx}>{renderInlineMarkdown(line, onOpenUrl)}</p>);
    }
  });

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
