export enum AgentType {
  Agy = 'agy',
  Claude = 'claude',
  Qwen = 'qwen',
  Zsh = 'zsh',
}

export enum SessionStatus {
  Active = 'active',
  Sleeping = 'sleeping',
}

export enum SessionActivityState {
  Idle = 'idle',
  Thinking = 'thinking',
  Approval = 'approval',
  Done = 'done',
  Error = 'error',
}

export enum SessionTagColor {
  Green = 'green',
  Red = 'red',
  Amber = 'amber',
  Cyan = 'cyan',
  Purple = 'purple',
}

export enum ThemeId {
  NeonTeal = 'neon_teal',
  CyberViolet = 'cyber_violet',
  EmeraldMatrix = 'emerald_matrix',
  ArcticIce = 'arctic_ice',
  AmberCarbon = 'amber_carbon',
}

export enum EffortLevel {
  Low = 'low',
  Medium = 'medium',
  High = 'high',
  Xhigh = 'xhigh',
  Max = 'max',
}

export enum AgentMode {
  Auto = 'auto',
  Plan = 'plan',
  AcceptEdits = 'accept-edits',
}

export enum CursorStyle {
  Bar = 'bar',
  Block = 'block',
  Underline = 'underline',
}

export enum GitFileStatus {
  Modified = 'modified',
  Added = 'added',
  Untracked = 'untracked',
  Ignored = 'ignored',
  Conflicted = 'conflicted',
}

export enum RuleScope {
  Project = 'project',
  Global = 'global',
}

export enum RightPanelTab {
  Rules = 'rules',
  Mcp = 'mcp',
  Skills = 'skills',
  Settings = 'settings',
}

export const TERMINAL_DEFAULT_LINE_HEIGHT = 1.2;

export const AGENT_MODEL_PRESETS: Readonly<Record<AgentType, readonly string[]>> = {
  [AgentType.Agy]: [
    'Gemini 4 Neon',
    'Gemini 4 Carbon',
    'Gemini 4 Argon',
    'Gemini 4 Hydrogen',
    'Orchestrator (Neon)',
    'Orchestrator (Carbon)',
    'Orchestrator (Argon)',
    'Gemini 3.8 Flash',
    'Claude Opus 5.5',
    'Claude Sonnet 5.5',
    'GPT-OSS 120B',
  ],
  [AgentType.Claude]: ['Claude Opus 5.5', 'Claude Sonnet 5.5', 'Claude Sonnet 4', 'Claude Haiku 3.5'],
  [AgentType.Qwen]: ['Qwen3-Coder', 'Qwen3-235B', 'Qwen2.5-Coder'],
  [AgentType.Zsh]: [],
};

export const TERMINAL_THEME_PALETTES: Readonly<
  Record<ThemeId, { background: string; foreground: string; cursor: string; selection: string }>
> = {
  [ThemeId.NeonTeal]: {
    background: '#080e12',
    foreground: '#dce7ef',
    cursor: '#4ecdc4',
    selection: 'rgba(78, 205, 196, 0.28)',
  },
  [ThemeId.CyberViolet]: {
    background: '#090810',
    foreground: '#e4e1f5',
    cursor: '#a78bfa',
    selection: 'rgba(167, 139, 250, 0.28)',
  },
  [ThemeId.EmeraldMatrix]: {
    background: '#070d0b',
    foreground: '#daf0e7',
    cursor: '#34d399',
    selection: 'rgba(52, 211, 153, 0.28)',
  },
  [ThemeId.ArcticIce]: {
    background: '#070b12',
    foreground: '#e0ecfa',
    cursor: '#38bdf8',
    selection: 'rgba(56, 189, 248, 0.28)',
  },
  [ThemeId.AmberCarbon]: {
    background: '#0d0b09',
    foreground: '#efe7dc',
    cursor: '#f59e0b',
    selection: 'rgba(245, 158, 11, 0.28)',
  },
};

export const SESSION_TAG_PALETTE: ReadonlyArray<{
  id: SessionTagColor | null;
  label: string;
  hex: string | null;
}> = [
  { id: null, label: 'None', hex: null },
  { id: SessionTagColor.Green, label: 'In Progress', hex: '#4ade80' },
  { id: SessionTagColor.Red, label: 'Blocked', hex: '#f87171' },
  { id: SessionTagColor.Amber, label: 'Waiting', hex: '#f59e0b' },
  { id: SessionTagColor.Cyan, label: 'Research', hex: '#38bdf8' },
  { id: SessionTagColor.Purple, label: 'Review', hex: '#a78bfa' },
];

export const THEME_OPTIONS: ReadonlyArray<{ id: ThemeId; label: string }> = [
  { id: ThemeId.NeonTeal, label: 'Neon Teal' },
  { id: ThemeId.CyberViolet, label: 'Cyber Violet' },
  { id: ThemeId.EmeraldMatrix, label: 'Emerald Matrix' },
  { id: ThemeId.ArcticIce, label: 'Arctic Ice' },
  { id: ThemeId.AmberCarbon, label: 'Amber Carbon' },
];

export const MAX_SESSION_NAME_LENGTH = 64;
export const QUICK_TERM_PREFIX = 'quick-term:';
export const SESSIONS_PANEL_MIN_WIDTH = 200;
export const SESSIONS_PANEL_MAX_WIDTH = 440;
export const SESSIONS_PANEL_DEFAULT_WIDTH = 255;

export const TERMINAL_FONT_PRESETS: ReadonlyArray<{ label: string; value: string }> = [
  { label: 'JetBrains Mono', value: '"JetBrains Mono", "Cascadia Mono", "SF Mono", Menlo, Consolas, monospace' },
  { label: 'Cascadia Mono', value: '"Cascadia Mono", "Cascadia Code", Consolas, "JetBrains Mono", monospace' },
  { label: 'SF Mono', value: '"SF Mono", Menlo, Monaco, Consolas, monospace' },
  { label: 'Consolas', value: 'Consolas, "Cascadia Mono", Menlo, monospace' },
  { label: 'Menlo', value: 'Menlo, Monaco, Consolas, monospace' },
  { label: 'Fira Code', value: '"Fira Code", "JetBrains Mono", monospace' },
];
