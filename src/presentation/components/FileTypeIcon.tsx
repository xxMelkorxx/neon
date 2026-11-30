import React from 'react';
import {
  Box,
  Database,
  File,
  FileCode,
  FileCode2,
  FileJson,
  FileText,
  GitBranch,
  Image,
  Lock,
  Settings,
  Terminal,
} from 'lucide-react';

interface FileTypeIconProps {
  filename: string;
}

const ICON_SIZE = 13;
const ICON_STROKE = 1.7;

/**
 * Renders a color-coded icon matching a file's extension or well-known filename.
 *
 * @param props - Target filename.
 * @returns Styled Lucide icon element.
 */
export const FileTypeIcon: React.FC<FileTypeIconProps> = ({ filename }) => {
  const lower = filename.toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : '';

  if (lower === 'dockerfile' || lower.startsWith('docker-compose')) {
    return <Box size={ICON_SIZE} strokeWidth={ICON_STROKE} style={{ color: '#38bdf8', flexShrink: 0 }} />;
  }
  if (lower === '.gitignore' || lower === '.gitattributes' || lower === '.gitmodules') {
    return <GitBranch size={ICON_SIZE} strokeWidth={ICON_STROKE} style={{ color: '#f0883e', flexShrink: 0 }} />;
  }
  if (lower.endsWith('.lock') || lower === 'package-lock.json' || lower === 'yarn.lock') {
    return <Lock size={ICON_SIZE} strokeWidth={ICON_STROKE} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />;
  }

  switch (ext) {
    case 'ts':
    case 'tsx':
      return <FileCode size={ICON_SIZE} strokeWidth={ICON_STROKE} style={{ color: '#60a5fa', flexShrink: 0 }} />;
    case 'js':
    case 'jsx':
    case 'mjs':
    case 'cjs':
      return <FileCode size={ICON_SIZE} strokeWidth={ICON_STROKE} style={{ color: '#facc15', flexShrink: 0 }} />;
    case 'rs':
      return <FileCode size={ICON_SIZE} strokeWidth={ICON_STROKE} style={{ color: '#fb923c', flexShrink: 0 }} />;
    case 'py':
      return <FileCode size={ICON_SIZE} strokeWidth={ICON_STROKE} style={{ color: '#34d399', flexShrink: 0 }} />;
    case 'go':
    case 'java':
    case 'kt':
    case 'swift':
    case 'c':
    case 'cpp':
    case 'h':
    case 'hpp':
      return <FileCode size={ICON_SIZE} strokeWidth={ICON_STROKE} style={{ color: '#22d3ee', flexShrink: 0 }} />;
    case 'sh':
    case 'bash':
    case 'zsh':
      return <Terminal size={ICON_SIZE} strokeWidth={ICON_STROKE} style={{ color: '#4ade80', flexShrink: 0 }} />;
    case 'json':
    case 'jsonl':
      return <FileJson size={ICON_SIZE} strokeWidth={ICON_STROKE} style={{ color: '#fbbf24', flexShrink: 0 }} />;
    case 'yaml':
    case 'yml':
    case 'toml':
    case 'ini':
    case 'env':
    case 'cfg':
      return <Settings size={ICON_SIZE} strokeWidth={ICON_STROKE} style={{ color: '#a78bfa', flexShrink: 0 }} />;
    case 'css':
    case 'scss':
    case 'less':
    case 'html':
    case 'xml':
    case 'vue':
    case 'svelte':
      return <FileCode2 size={ICON_SIZE} strokeWidth={ICON_STROKE} style={{ color: '#f472b6', flexShrink: 0 }} />;
    case 'md':
    case 'mdx':
    case 'txt':
    case 'rst':
      return <FileText size={ICON_SIZE} strokeWidth={ICON_STROKE} style={{ color: '#93c5fd', flexShrink: 0 }} />;
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'gif':
    case 'webp':
    case 'svg':
    case 'ico':
      return <Image size={ICON_SIZE} strokeWidth={ICON_STROKE} style={{ color: '#c084fc', flexShrink: 0 }} />;
    case 'sql':
    case 'db':
    case 'sqlite':
    case 'sqlite3':
      return <Database size={ICON_SIZE} strokeWidth={ICON_STROKE} style={{ color: '#2dd4bf', flexShrink: 0 }} />;
    default:
      return <File size={ICON_SIZE} strokeWidth={ICON_STROKE} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />;
  }
};
