import {
  AgentMode,
  AgentType,
  EffortLevel,
  GitFileStatus,
  IssueTrackerKind,
  RuleScope,
  SessionStatus,
  SessionTagColor,
  ThemeId,
} from './enums';

export interface AppConfig {
  app: {
    theme: ThemeId;
    auto_cleanup_sessions: boolean;
  };
  terminal: {
    font_family: string;
    font_size: number;
    copy_on_select: boolean;
    scrollback_lines: number;
    resize_debounce_ms: number;
  };
  sessions: {
    default_agent: AgentType;
    auto_sleep_enabled: boolean;
    auto_sleep_minutes: number;
    idle_check_interval_sec: number;
    snapshot_max_bytes: number;
  };
}

export interface Project {
  id: string;
  name: string;
  path: string;
  default_agent: AgentType;
  sort_order: number;
  created_at: string;
}

export interface DiscoveredProject {
  name: string;
  path: string;
  source_agent: AgentType;
  agents: AgentType[];
  session_count: number;
}

export interface Session {
  id: string;
  project_id: string;
  name: string;
  agent_type: AgentType;
  external_uuid: string | null;
  status: SessionStatus;
  tag_color: SessionTagColor | null;
  pinned: boolean;
  is_empty: boolean;
  model: string | null;
  effort: EffortLevel;
  mode: AgentMode;
  last_active_at: string;
  created_at: string;
}

export interface SessionSnapshot {
  session_id: string;
  scrollback_text: string;
  updated_at: string;
}

export interface SessionMetrics {
  ram_mb: number;
  disk_bytes: number;
  is_open_externally: boolean;
  proxy_stale?: boolean;
}

export interface PtyOutputEvent {
  session_id: string;
  data: string;
}

export interface PtyExitEvent {
  session_id: string;
  exit_code: number | null;
}

export interface UpdateSessionMetaPayload {
  session_id: string;
  name?: string;
  tag_color?: SessionTagColor | null;
  pinned?: boolean;
  external_uuid?: string | null;
  model?: string | null;
  effort?: EffortLevel;
  mode?: AgentMode;
}

export interface FileEntry {
  name: string;
  relative_path: string;
  is_dir: boolean;
  size_bytes: number;
}

export interface GitBranch {
  name: string;
  is_current: boolean;
  is_remote: boolean;
}

export interface GitCommit {
  hash: string;
  message: string;
  refs: string;
  relative_time: string;
}

export interface GitStatusSummary {
  is_repo: boolean;
  current_branch: string | null;
  branches: GitBranch[];
  commits: GitCommit[];
  file_statuses: Record<string, GitFileStatus>;
}

export interface PreviewFileState {
  source: 'project' | 'brain';
  name: string;
  relativePath: string;
  content: string;
}

export interface RuleItem {
  id: string;
  name: string;
  path: string;
  scope: RuleScope;
  enabled: boolean;
  estimated_tokens: number;
  size_bytes: number;
}

export interface McpServerItem {
  name: string;
  command: string;
  args: string[];
  enabled: boolean;
  scope: RuleScope;
  source_path: string;
  is_http: boolean;
}

export interface SkillItem {
  name: string;
  description: string;
  path: string;
  scope: RuleScope;
  invocation: string;
}

export interface TrackerIssue {
  key: string;
  title: string;
  description: string;
  status: string;
  issue_type: string | null;
  assignee: string | null;
  epic_key: string | null;
  fix_versions: string[];
  url: string | null;
}

export interface IssueFilter {
  query?: string | null;
  status?: string | null;
  assignee?: string | null;
  issue_type?: string | null;
  release?: string | null;
  epic?: string | null;
}

export interface IssueListResponse {
  provider: IssueTrackerKind;
  configured: boolean;
  issues: TrackerIssue[];
  available_statuses: string[];
  available_releases: string[];
}

export interface TrackerConfigView {
  tracker_kind: IssueTrackerKind;
  base_url: string;
  project_key: string;
  email: string;
  has_token: boolean;
  configured: boolean;
}

export interface TrackerConfigInput {
  tracker_kind: IssueTrackerKind;
  base_url: string;
  project_key: string;
  email: string;
  api_token: string | null;
}

export interface HandoffResult {
  session: Session;
  summary_preview: string;
}
