import React, { useEffect, useState } from 'react';
import { FileText, X } from 'lucide-react';

import { useAppStore } from '../../application/useAppStore';

interface FilePreviewPaneProps {
  width: number;
}

function renderMarkdownBlocks(content: string): React.ReactNode[] {
  const lines = content.split('\n');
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

    if (line.startsWith('# ')) {
      nodes.push(<h1 key={idx}>{line.slice(2)}</h1>);
    } else if (line.startsWith('## ')) {
      nodes.push(<h2 key={idx}>{line.slice(3)}</h2>);
    } else if (line.startsWith('### ')) {
      nodes.push(<h3 key={idx}>{line.slice(4)}</h3>);
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      nodes.push(
        <div key={idx} className="preview-li">
          • {line.slice(2)}
        </div>,
      );
    } else if (line.trim().length > 0) {
      nodes.push(<p key={idx}>{line}</p>);
    }
  });

  return nodes;
}

/**
 * Warp-style split right file viewer supporting `Rendered` (Markdown) and `Raw` modes.
 *
 * @param props - Pane width in pixels.
 * @returns Rendered file preview pane or null when closed.
 */
export const FilePreviewPane: React.FC<FilePreviewPaneProps> = ({ width }) => {
  const previewFile = useAppStore((s) => s.previewFile);
  const closeFilePreview = useAppStore((s) => s.closeFilePreview);
  const [viewMode, setViewMode] = useState<'rendered' | 'raw'>('rendered');

  useEffect(() => {
    if (!previewFile) return;
    setViewMode(previewFile.name.toLowerCase().endsWith('.md') ? 'rendered' : 'raw');
  }, [previewFile]);

  if (!previewFile) return null;

  const isMarkdown = previewFile.name.toLowerCase().endsWith('.md');

  return (
    <section className="file-preview-pane" style={{ width }} data-component="FilePreviewPane">
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
          <FileText size={13} strokeWidth={1.7} style={{ color: 'var(--accent)', flexShrink: 0 }} />
          <span className="preview-filename" title={previewFile.relativePath}>
            {previewFile.name}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {isMarkdown && (
            <div className="subtabs">
              <button
                type="button"
                className={`subtab ${viewMode === 'rendered' ? 'active' : ''}`}
                onClick={() => setViewMode('rendered')}
              >
                Rendered
              </button>
              <button
                type="button"
                className={`subtab ${viewMode === 'raw' ? 'active' : ''}`}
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
          <div className="preview-rendered">{renderMarkdownBlocks(previewFile.content)}</div>
        ) : (
          <pre className="preview-raw">{previewFile.content}</pre>
        )}
      </div>
    </section>
  );
};
