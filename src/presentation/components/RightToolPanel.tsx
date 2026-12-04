import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  BookmarkPlus,
  Copy,
  ExternalLink,
  Eye,
  Minimize2,
  RefreshCw,
  Send,
  Settings,
  X,
} from 'lucide-react';

import { useAppStore } from '../../application/useAppStore';
import {
  AgentType,
  IssueTrackerKind,
  RightPanelTab,
  SessionStatus,
} from '../../domain/enums';
import { IssueFilter, Project, Session, TrackerIssue } from '../../domain/models';

const COMMON_ISSUE_TYPES = ['Story', 'Task', 'Bug', 'Epic', 'Sub-task'] as const;
const SAVED_TRACKER_TABS_KEY = 'neon_tracker_tabs_v1';

interface SavedTrackerTab {
  id: string;
  name: string;
  filter: IssueFilter;
}

function loadSavedTrackerTabs(projectId: string): SavedTrackerTab[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(SAVED_TRACKER_TABS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, SavedTrackerTab[]>;
    return parsed[projectId] ?? [];
  } catch {
    return [];
  }
}

function persistSavedTrackerTabs(projectId: string, tabs: SavedTrackerTab[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(SAVED_TRACKER_TABS_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, SavedTrackerTab[]>) : {};
    parsed[projectId] = tabs;
    window.localStorage.setItem(SAVED_TRACKER_TABS_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore storage quota errors.
  }
}

function issueTypeClass(issueType: string | null): string {
  const lower = (issueType ?? '').toLowerCase();
  if (lower.includes('bug')) return 'type-bug';
  if (lower.includes('story')) return 'type-story';
  if (lower.includes('epic')) return 'type-epic';
  return 'type-task';
}

interface RightToolPanelProps {
  width: number;
  project: Project | null;
  session: Session | null;
}

const TAB_TITLES: Record<RightPanelTab, string> = {
  [RightPanelTab.Rules]: 'Rules & Memory',
  [RightPanelTab.Mcp]: 'MCP Servers',
  [RightPanelTab.Skills]: 'Skills & Plugins',
  [RightPanelTab.Settings]: 'Session Settings & Handoff',
  [RightPanelTab.Tasks]: 'Tasks (Issue Tracker)',
};

/**
 * Resizable right-side modular panel rendering Rules/Memory, MCP Servers, Skills,
 * Session Settings + CLI Handoff, and External Issue Tracker tabs.
 *
 * @param props - Panel width, active project, and active session.
 * @returns Rendered panel or null when closed.
 */
export const RightToolPanel: React.FC<RightToolPanelProps> = ({ width, project, session }) => {
  const client = useAppStore((s) => s.client);
  const rightPanelTab = useAppStore((s) => s.rightPanelTab);
  const setRightPanelTab = useAppStore((s) => s.setRightPanelTab);
  const rules = useAppStore((s) => s.rules);
  const mcpServers = useAppStore((s) => s.mcpServers);
  const skills = useAppStore((s) => s.skills);
  const trackerConfig = useAppStore((s) => s.trackerConfig);
  const issuesResponse = useAppStore((s) => s.issuesResponse);
  const issuesError = useAppStore((s) => s.issuesError);
  const installedAgents = useAppStore((s) => s.installedAgents);
  const refreshIntelligence = useAppStore((s) => s.refreshIntelligence);
  const toggleRule = useAppStore((s) => s.toggleRule);
  const toggleMcpServer = useAppStore((s) => s.toggleMcpServer);
  const refreshTrackerConfig = useAppStore((s) => s.refreshTrackerConfig);
  const configureIssueTracker = useAppStore((s) => s.configureIssueTracker);
  const refreshIssues = useAppStore((s) => s.refreshIssues);
  const queuePromptInsert = useAppStore((s) => s.queuePromptInsert);
  const openIssuePreview = useAppStore((s) => s.openIssuePreview);
  const handoffSession = useAppStore((s) => s.handoffSession);
  const showToast = useAppStore((s) => s.showToast);

  const [skillFilter, setSkillFilter] = useState('');
  const [issueQuery, setIssueQuery] = useState('');
  const [issueStatus, setIssueStatus] = useState('');
  const [issueAssignee, setIssueAssignee] = useState('');
  const [issueType, setIssueType] = useState('');
  const [issueRelease, setIssueRelease] = useState('');
  const [issueEpic, setIssueEpic] = useState('');
  const [savedTabs, setSavedTabs] = useState<SavedTrackerTab[]>([]);
  const [activeTrackerTabId, setActiveTrackerTabId] = useState<string>('all');
  const [savingTabOpen, setSavingTabOpen] = useState(false);
  const [newTabName, setNewTabName] = useState('');
  const [issueContextMenu, setIssueContextMenu] = useState<{
    issue: TrackerIssue;
    x: number;
    y: number;
  } | null>(null);
  const [editingTracker, setEditingTracker] = useState(false);
  const [trackerKind, setTrackerKind] = useState<IssueTrackerKind>(IssueTrackerKind.Jira);
  const [trackerBaseUrl, setTrackerBaseUrl] = useState('');
  const [trackerProjectKey, setTrackerProjectKey] = useState('');
  const [trackerEmail, setTrackerEmail] = useState('');
  const [trackerToken, setTrackerToken] = useState('');
  const [handoffTarget, setHandoffTarget] = useState<AgentType>(AgentType.Claude);
  const [handoffNote, setHandoffNote] = useState('');

  useEffect(() => {
    if (!issueContextMenu) return;
    const close = () => setIssueContextMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIssueContextMenu(null);
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [issueContextMenu]);

  const buildCurrentIssueFilter = (): IssueFilter => ({
    query: issueQuery.trim() || null,
    status: issueStatus.trim() || null,
    assignee: issueAssignee.trim() || null,
    issue_type: issueType.trim() || null,
    release: issueRelease.trim() || null,
    epic: issueEpic.trim() || null,
  });

  useEffect(() => {
    if (!trackerConfig) return;
    setTrackerKind(
      trackerConfig.tracker_kind === IssueTrackerKind.None
        ? IssueTrackerKind.Jira
        : trackerConfig.tracker_kind,
    );
    setTrackerBaseUrl(trackerConfig.base_url);
    setTrackerProjectKey(trackerConfig.project_key);
    setTrackerEmail(trackerConfig.email);
  }, [trackerConfig]);

  useEffect(() => {
    if (!project) {
      setSavedTabs([]);
      return;
    }
    setSavedTabs(loadSavedTrackerTabs(project.id));
    setActiveTrackerTabId('all');
    setSavingTabOpen(false);
  }, [project?.id]);

  const applyTrackerFilter = (filter: IssueFilter, tabId: string) => {
    setActiveTrackerTabId(tabId);
    setIssueQuery(filter.query ?? '');
    setIssueStatus(filter.status ?? '');
    setIssueAssignee(filter.assignee ?? '');
    setIssueType(filter.issue_type ?? '');
    setIssueRelease(filter.release ?? '');
    setIssueEpic(filter.epic ?? '');
    void refreshIssues(filter, project?.id);
  };

  const handleSaveCurrentTab = () => {
    if (!project || !newTabName.trim()) return;
    const created: SavedTrackerTab = {
      id: `tab-${Date.now()}`,
      name: newTabName.trim().slice(0, 28),
      filter: buildCurrentIssueFilter(),
    };
    const next = [...savedTabs, created];
    setSavedTabs(next);
    persistSavedTrackerTabs(project.id, next);
    setActiveTrackerTabId(created.id);
    setNewTabName('');
    setSavingTabOpen(false);
    showToast(`Saved tracker tab "${created.name}"`);
  };

  const handleDeleteSavedTab = (tabId: string) => {
    if (!project) return;
    const next = savedTabs.filter((t) => t.id !== tabId);
    setSavedTabs(next);
    persistSavedTrackerTabs(project.id, next);
    if (activeTrackerTabId === tabId) {
      applyTrackerFilter({}, 'all');
    }
  };

  const isAuthBlocked = Boolean(
    issuesError &&
      /401|403|captcha|unauthorized|authentication denied/i.test(issuesError),
  );

  useEffect(() => {
    if (rightPanelTab !== RightPanelTab.Tasks || !project) return;
    setEditingTracker(false);
    void refreshTrackerConfig(project.id);
    if (!isAuthBlocked) {
      void refreshIssues(undefined, project.id);
    }
  }, [rightPanelTab, project?.id, refreshTrackerConfig, refreshIssues]);

  useEffect(() => {
    if (
      !rightPanelTab ||
      !project ||
      rightPanelTab === RightPanelTab.Tasks ||
      rightPanelTab === RightPanelTab.Settings
    ) {
      return;
    }
    void refreshIntelligence(project.id, session?.agent_type);
  }, [rightPanelTab, project?.id, session?.agent_type, refreshIntelligence]);

  const activeRulesTokens = useMemo(
    () => rules.filter((r) => r.enabled).reduce((acc, r) => acc + r.estimated_tokens, 0),
    [rules],
  );

  const filteredSkills = useMemo(() => {
    const q = skillFilter.trim().toLowerCase();
    if (!q) return skills;
    return skills.filter(
      (s) =>
        s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q),
    );
  }, [skills, skillFilter]);

  if (!rightPanelTab) return null;

  const handleCompactSession = async () => {
    if (!session || session.status !== SessionStatus.Active) {
      showToast('Wake the session first to run /compact');
      return;
    }
    try {
      await client.ptyWrite(session.id, '/compact\r');
      showToast('Sent /compact to active CLI');
    } catch (err) {
      showToast(String(err));
    }
  };

  return (
    <section
      className="side-panel right-tool-panel"
      style={{ width }}
      data-component="RightToolPanel"
    >
      <div className="panel-header" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <span className="panel-title">{TAB_TITLES[rightPanelTab]}</span>
          {session && rightPanelTab !== RightPanelTab.Tasks && (
            <span className="scope-badge project">{session.agent_type}</span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {rightPanelTab === RightPanelTab.Tasks && (
            <button
              type="button"
              className="icon-btn"
              title="Configure Issue Tracker"
              onClick={() => setEditingTracker((prev) => !prev)}
            >
              <Settings size={12} strokeWidth={1.7} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            title="Refresh"
            onClick={() => {
              if (rightPanelTab === RightPanelTab.Tasks) {
                void refreshIssues(buildCurrentIssueFilter(), project?.id);
              } else {
                void refreshIntelligence();
              }
            }}
          >
            <RefreshCw size={12} strokeWidth={1.7} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Close panel"
            onClick={() => setRightPanelTab(null)}
          >
            <X size={13} strokeWidth={1.7} />
          </button>
        </div>
      </div>

      <div className="panel-body">
        {rightPanelTab === RightPanelTab.Rules && (
          <div className="right-panel-section">
            <div className="token-overhead-bar">
              <span>Active rules overhead</span>
              <strong>~{activeRulesTokens.toLocaleString()} tok</strong>
            </div>
            {rules.length === 0 ? (
              <div className="empty-hint">
                No AGENTS.md, CLAUDE.md, or .agents/rules/*.md files found.
              </div>
            ) : (
              rules.map((rule) => (
                <label key={rule.id} className={`intel-card ${rule.enabled ? '' : 'disabled'}`}>
                  <div className="intel-card-top">
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={(e) => void toggleRule(rule.path, e.target.checked)}
                    />
                    <span className="intel-card-name" title={rule.path}>
                      {rule.name}
                    </span>
                    <span className={`scope-badge ${rule.scope}`}>{rule.scope}</span>
                  </div>
                  <div className="intel-card-meta">
                    <span>~{rule.estimated_tokens} tok</span>
                    <span className="intel-path" title={rule.path}>
                      {rule.path}
                    </span>
                  </div>
                </label>
              ))
            )}
          </div>
        )}

        {rightPanelTab === RightPanelTab.Mcp && (
          <div className="right-panel-section">
            {mcpServers.length === 0 ? (
              <div className="empty-hint">
                No MCP servers configured in .mcp.json or ~/.gemini / ~/.claude configs.
              </div>
            ) : (
              mcpServers.map((srv) => (
                <div
                  key={`${srv.source_path}:${srv.name}`}
                  className={`intel-card ${srv.enabled ? '' : 'disabled'}`}
                >
                  <div className="intel-card-top">
                    <span className={`status-dot ${srv.enabled ? 'on' : 'off'}`} />
                    <span className="intel-card-name" title={srv.source_path}>
                      {srv.name}
                    </span>
                    <span className={`scope-badge ${srv.scope}`}>{srv.scope}</span>
                    <span className="scope-badge">{srv.is_http ? 'HTTP' : 'STDIO'}</span>
                    <input
                      type="checkbox"
                      checked={srv.enabled}
                      title={srv.enabled ? 'Disable server' : 'Enable server'}
                      onChange={(e) =>
                        void toggleMcpServer(srv.source_path, srv.name, e.target.checked)
                      }
                    />
                  </div>
                  <div className="intel-card-meta">
                    <span className="intel-path" title={srv.command}>
                      {srv.command} {srv.args.join(' ')}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {rightPanelTab === RightPanelTab.Skills && (
          <div className="right-panel-section">
            <input
              type="text"
              className="search-input"
              style={{ width: '100%', marginBottom: 8 }}
              placeholder="Filter skills..."
              value={skillFilter}
              onChange={(e) => setSkillFilter(e.target.value)}
            />
            {filteredSkills.length === 0 ? (
              <div className="empty-hint">No matching skills found.</div>
            ) : (
              filteredSkills.map((skill) => (
                <div key={skill.path} className="intel-card">
                  <div className="intel-card-top">
                    <span className="intel-card-name">{skill.name}</span>
                    <span className={`scope-badge ${skill.scope}`}>{skill.scope}</span>
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ padding: '2px 6px', fontSize: 10.5 }}
                      onClick={() => {
                        queuePromptInsert(`${skill.invocation} `);
                        showToast(`Inserted ${skill.invocation}`);
                      }}
                    >
                      Use
                    </button>
                  </div>
                  {skill.description && (
                    <div className="intel-card-desc">{skill.description}</div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {rightPanelTab === RightPanelTab.Settings && (
          <div className="right-panel-section">
            {!session ? (
              <div className="empty-hint">Select a session to configure settings or hand off.</div>
            ) : (
              <>
                <div className="settings-block">
                  <div className="settings-heading">Active Session ({session.agent_type})</div>
                  <div className="intel-card-meta">
                    <span>Model: {session.model ?? 'default'}</span>
                  </div>
                  <div className="intel-card-meta">
                    <span>Effort: {session.effort}</span>
                    <span>Mode: {session.mode}</span>
                  </div>
                  <button
                    type="button"
                    className="btn-ghost"
                    title="Send /compact to active session"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 5,
                      marginTop: 4,
                    }}
                    onClick={() => void handleCompactSession()}
                  >
                    <Minimize2 size={12} strokeWidth={1.7} />
                    <span>Compact Context (/compact)</span>
                  </button>
                </div>

                <div className="settings-block" style={{ marginTop: 12 }}>
                  <div className="settings-heading">
                    <ArrowRightLeft size={12} strokeWidth={1.7} />
                    <span>Handoff to Another CLI</span>
                  </div>
                  <p className="intel-card-desc" style={{ marginBottom: 6 }}>
                    Spawns a new session on another CLI and loads a summary of this session into
                    PromptBar.
                  </p>
                  <label className="settings-field">
                    <span>Target CLI</span>
                    <select
                      className="modal-input"
                      value={handoffTarget}
                      onChange={(e) => setHandoffTarget(e.target.value as AgentType)}
                    >
                      {(installedAgents.length > 0
                        ? installedAgents
                        : Object.values(AgentType)
                      ).map((ag) => (
                        <option key={ag} value={ag}>
                          {ag}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="settings-field">
                    <span>Focus note (optional)</span>
                    <input
                      type="text"
                      className="modal-input"
                      placeholder="e.g. Finish unit tests and fix lint"
                      value={handoffNote}
                      onChange={(e) => setHandoffNote(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ width: '100%', marginTop: 6 }}
                    onClick={() => {
                      void handoffSession(session.id, handoffTarget, handoffNote);
                      setHandoffNote('');
                    }}
                  >
                    Handoff to {handoffTarget}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {rightPanelTab === RightPanelTab.Tasks && (
          <div className="right-panel-section">
            {issuesError && (
              <div
                className="intel-card"
                style={{
                  borderColor: 'var(--accent-red)',
                  background: 'rgba(255, 85, 114, 0.08)',
                }}
              >
                <div className="intel-card-top">
                  <strong style={{ color: 'var(--accent-red)', fontSize: 11, flex: 1 }}>
                    Connection Error
                  </strong>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Copy error details"
                    onClick={() => {
                      if (navigator.clipboard) void navigator.clipboard.writeText(issuesError);
                      showToast('Copied error to clipboard');
                    }}
                  >
                    <Copy size={11} strokeWidth={1.7} />
                  </button>
                </div>
                <pre
                  className="preview-raw"
                  style={{
                    fontSize: 10.5,
                    color: 'var(--text-primary)',
                    maxHeight: 160,
                    overflowY: 'auto',
                    userSelect: 'text',
                    WebkitUserSelect: 'text',
                  }}
                >
                  {issuesError}
                </pre>
              </div>
            )}

            {!issuesResponse?.configured || editingTracker ? (
              <form
                className="settings-block"
                onSubmit={(e) => {
                  e.preventDefault();
                  void configureIssueTracker({
                    tracker_kind: trackerKind,
                    base_url: trackerBaseUrl,
                    project_key: trackerProjectKey,
                    email: trackerEmail,
                    api_token: trackerToken.trim() || null,
                  }).then(() => {
                    setTrackerToken('');
                    setEditingTracker(false);
                  });
                }}
              >
                <div className="settings-heading">
                  Connect Tracker ({project?.name ?? 'Project'})
                </div>
                <label className="settings-field">
                  <span>Provider</span>
                  <select
                    className="modal-input"
                    value={trackerKind}
                    onChange={(e) => setTrackerKind(e.target.value as IssueTrackerKind)}
                  >
                    <option value={IssueTrackerKind.Jira}>Jira (Cloud / Server / DC)</option>
                    <option value={IssueTrackerKind.Linear}>Linear</option>
                    <option value={IssueTrackerKind.None}>Disabled</option>
                  </select>
                </label>

                {trackerKind === IssueTrackerKind.Jira && (
                  <>
                    <label className="settings-field">
                      <span>Base URL</span>
                      <input
                        type="text"
                        className="modal-input"
                        placeholder="https://jira.company.com"
                        value={trackerBaseUrl}
                        onChange={(e) => setTrackerBaseUrl(e.target.value)}
                      />
                    </label>
                    <label className="settings-field">
                      <span>Project Key (optional)</span>
                      <input
                        type="text"
                        className="modal-input"
                        placeholder="e.g. PROJ"
                        value={trackerProjectKey}
                        onChange={(e) => setTrackerProjectKey(e.target.value)}
                      />
                    </label>
                    <label className="settings-field">
                      <span>Email (Jira Cloud only; leave empty for Server/DC PAT)</span>
                      <input
                        type="text"
                        className="modal-input"
                        placeholder="user@company.com (optional)"
                        value={trackerEmail}
                        onChange={(e) => setTrackerEmail(e.target.value)}
                      />
                    </label>
                  </>
                )}

                {trackerKind !== IssueTrackerKind.None && (
                  <>
                    <label className="settings-field">
                      <span>
                        {trackerKind === IssueTrackerKind.Linear
                          ? 'Personal API Key'
                          : 'PAT / API Token'}
                        {trackerConfig?.has_token ? ' (saved — leave blank to keep)' : ''}
                      </span>
                      <input
                        type="password"
                        className="modal-input"
                        placeholder="Paste token..."
                        value={trackerToken}
                        onChange={(e) => setTrackerToken(e.target.value)}
                      />
                    </label>

                    <div className="intel-card" style={{ fontSize: 11, lineHeight: 1.45 }}>
                      <strong style={{ color: 'var(--accent)', fontSize: 10.5 }}>
                        Required Token Permissions (Read-Only):
                      </strong>
                      {trackerKind === IssueTrackerKind.Jira ? (
                        <div className="intel-card-desc">
                          • <strong>Jira Server / DC (PAT)</strong>: read access to Browse Projects
                          &amp; Issues (leave Email empty for Bearer PAT).
                          <br />• <strong>Jira Cloud (API Token)</strong>: enter your Atlassian
                          Email + API token (if scoped: <code>read:jira-work</code>).
                        </div>
                      ) : (
                        <div className="intel-card-desc">
                          • <strong>Linear Personal API Key</strong>: <code>read</code> scope
                          (Settings → Security &amp; Access → Personal API keys).
                        </div>
                      )}
                      <div className="intel-card-meta">
                        Stored locally with 0600 permissions outside the repo.
                      </div>
                    </div>
                  </>
                )}

                <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                  <button type="submit" className="btn-primary" style={{ flex: 1 }}>
                    Save &amp; Connect
                  </button>
                  {issuesResponse?.configured && (
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => setEditingTracker(false)}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            ) : (
              <>
                <div className="tracker-tabs">
                  <button
                    type="button"
                    className={`tracker-tab ${activeTrackerTabId === 'all' ? 'active' : ''}`}
                    onClick={() => applyTrackerFilter({}, 'all')}
                  >
                    All
                  </button>
                  {savedTabs.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      className={`tracker-tab ${activeTrackerTabId === tab.id ? 'active' : ''}`}
                      onClick={() => applyTrackerFilter(tab.filter, tab.id)}
                    >
                      <span>{tab.name}</span>
                      <span
                        className="tracker-tab-del"
                        title="Remove saved tab"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteSavedTab(tab.id);
                        }}
                      >
                        <X size={10} strokeWidth={1.8} />
                      </span>
                    </button>
                  ))}
                  <button
                    type="button"
                    className="tracker-tab add"
                    title="Save current filters as a tab"
                    onClick={() => setSavingTabOpen((prev) => !prev)}
                  >
                    <BookmarkPlus size={11} strokeWidth={1.7} />
                    <span>Save tab</span>
                  </button>
                </div>

                {savingTabOpen && (
                  <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                    <input
                      type="text"
                      className="modal-input"
                      autoFocus
                      placeholder="Tab name (e.g. My Stories, Rel 0.7)"
                      value={newTabName}
                      onChange={(e) => setNewTabName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveCurrentTab();
                        }
                        if (e.key === 'Escape') setSavingTabOpen(false);
                      }}
                    />
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ padding: '4px 10px' }}
                      onClick={handleSaveCurrentTab}
                    >
                      Save
                    </button>
                  </div>
                )}

                <form
                  className="settings-block"
                  style={{ marginBottom: 8 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void refreshIssues(buildCurrentIssueFilter(), project?.id);
                  }}
                >
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      type="text"
                      className="search-input"
                      style={{ flex: 1 }}
                      placeholder={`Key or text (${issuesResponse.provider})...`}
                      value={issueQuery}
                      onChange={(e) => setIssueQuery(e.target.value)}
                    />
                    <button type="submit" className="btn-primary" style={{ padding: '4px 10px' }}>
                      Find
                    </button>
                  </div>

                  <div className="issue-filters-grid">
                    <select
                      className="modal-input"
                      title="Filter by issue type"
                      value={issueType}
                      onChange={(e) => {
                        const val = e.target.value;
                        setIssueType(val);
                        void refreshIssues(
                          { ...buildCurrentIssueFilter(), issue_type: val || null },
                          project?.id,
                        );
                      }}
                    >
                      <option value="">Type: All</option>
                      {Array.from(
                        new Set([
                          ...COMMON_ISSUE_TYPES,
                          ...(issuesResponse.issues
                            .map((i) => i.issue_type)
                            .filter(Boolean) as string[]),
                        ]),
                      ).map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>

                    <select
                      className="modal-input"
                      title="Filter by status"
                      value={issueStatus}
                      onChange={(e) => {
                        const val = e.target.value;
                        setIssueStatus(val);
                        void refreshIssues(
                          { ...buildCurrentIssueFilter(), status: val || null },
                          project?.id,
                        );
                      }}
                    >
                      <option value="">Status: All</option>
                      {(issuesResponse.available_statuses ?? []).map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>

                    <select
                      className="modal-input"
                      title="Filter by release / fixVersion"
                      value={issueRelease}
                      onChange={(e) => {
                        const val = e.target.value;
                        setIssueRelease(val);
                        void refreshIssues(
                          { ...buildCurrentIssueFilter(), release: val || null },
                          project?.id,
                        );
                      }}
                    >
                      <option value="">Release: All</option>
                      {(issuesResponse.available_releases ?? []).map((rel) => (
                        <option key={rel} value={rel}>
                          {rel}
                        </option>
                      ))}
                    </select>

                    <input
                      type="text"
                      className="modal-input"
                      placeholder="Assignee (or 'me')"
                      title="Filter by user name or type 'me' for current user"
                      value={issueAssignee}
                      onChange={(e) => setIssueAssignee(e.target.value)}
                    />

                    <input
                      type="text"
                      className="modal-input"
                      placeholder="Epic / Parent key"
                      title="Filter by Epic or Parent issue key"
                      value={issueEpic}
                      onChange={(e) => setIssueEpic(e.target.value)}
                    />
                  </div>

                  <div style={{ display: 'flex', gap: 6, justifyContent: 'space-between' }}>
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ fontSize: 10.5, padding: '2px 7px' }}
                      onClick={() => {
                        const next = issueAssignee === 'me' ? '' : 'me';
                        setIssueAssignee(next);
                        void refreshIssues(
                          { ...buildCurrentIssueFilter(), assignee: next || null },
                          project?.id,
                        );
                      }}
                    >
                      {issueAssignee === 'me' ? '✓ Assigned to me' : 'Assigned to me'}
                    </button>
                    {(issueQuery ||
                      issueStatus ||
                      issueAssignee ||
                      issueType ||
                      issueRelease ||
                      issueEpic) && (
                      <button
                        type="button"
                        className="btn-ghost"
                        style={{ fontSize: 10.5, padding: '2px 7px' }}
                        onClick={() => {
                          setIssueQuery('');
                          setIssueStatus('');
                          setIssueAssignee('');
                          setIssueType('');
                          setIssueRelease('');
                          setIssueEpic('');
                          void refreshIssues(undefined, project?.id);
                        }}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </form>

                {issuesResponse.issues.length === 0 ? (
                  <div className="empty-hint">No issues matched current filters.</div>
                ) : (
                  issuesResponse.issues.map((issue) => (
                    <div
                      key={issue.key}
                      className="intel-card"
                      style={{ cursor: 'pointer', userSelect: 'none', WebkitUserSelect: 'none' }}
                      onDoubleClick={() => openIssuePreview(issue)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setIssueContextMenu({ issue, x: e.clientX, y: e.clientY });
                      }}
                    >
                      <div className="intel-card-top">
                        <span
                          className="commit-ref"
                          style={{ cursor: 'pointer' }}
                          title="Click to copy issue key"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (navigator.clipboard) void navigator.clipboard.writeText(issue.key);
                            showToast(`Copied ${issue.key}`);
                          }}
                        >
                          {issue.key}
                        </span>
                        {issue.issue_type && (
                          <span className={`scope-badge ${issueTypeClass(issue.issue_type)}`}>
                            {issue.issue_type}
                          </span>
                        )}
                        <span className="scope-badge" style={{ marginLeft: 'auto' }}>
                          {issue.status}
                        </span>
                      </div>
                      <div className="intel-card-name" style={{ marginTop: 4, whiteSpace: 'normal' }}>
                        {issue.title}
                      </div>
                      <div className="intel-card-meta" style={{ flexWrap: 'wrap', gap: 6 }}>
                        {issue.assignee && <span>@{issue.assignee}</span>}
                        {issue.epic_key && <span>Epic: {issue.epic_key}</span>}
                        {issue.fix_versions.length > 0 && (
                          <span>Rel: {issue.fix_versions.join(', ')}</span>
                        )}
                      </div>
                    </div>
                  ))
                )}

                {issueContextMenu && (
                  <div
                    className="context-menu"
                    style={{ left: issueContextMenu.x, top: issueContextMenu.y }}
                    onClick={(e) => e.stopPropagation()}
                    onContextMenu={(e) => e.preventDefault()}
                  >
                    <div
                      className="ctx-item"
                      onClick={() => {
                        openIssuePreview(issueContextMenu.issue);
                        setIssueContextMenu(null);
                      }}
                    >
                      <span className="ctx-item-left">
                        <Eye size={13} strokeWidth={1.7} />
                        <span>Preview description</span>
                      </span>
                    </div>
                    <div
                      className="ctx-item"
                      onClick={() => {
                        const i = issueContextMenu.issue;
                        const snippet = `Work on ${i.key} (${i.issue_type ?? 'Issue'}): ${i.title}${
                          i.description ? `\n\n${i.description}` : ''
                        }`;
                        queuePromptInsert(snippet);
                        showToast(`Inserted ${i.key} into PromptBar`);
                        setIssueContextMenu(null);
                      }}
                    >
                      <span className="ctx-item-left">
                        <Send size={13} strokeWidth={1.7} />
                        <span>Send to PromptBar</span>
                      </span>
                    </div>
                    <div
                      className="ctx-item"
                      onClick={() => {
                        if (navigator.clipboard) {
                          void navigator.clipboard.writeText(issueContextMenu.issue.key);
                        }
                        showToast(`Copied ${issueContextMenu.issue.key}`);
                        setIssueContextMenu(null);
                      }}
                    >
                      <span className="ctx-item-left">
                        <Copy size={13} strokeWidth={1.7} />
                        <span>Copy issue key</span>
                      </span>
                    </div>
                    {issueContextMenu.issue.url && (
                      <div
                        className="ctx-item"
                        onClick={() => {
                          void client
                            .openExternalUrl(issueContextMenu.issue.url!)
                            .catch((err) => showToast(String(err)));
                          setIssueContextMenu(null);
                        }}
                      >
                        <span className="ctx-item-left">
                          <ExternalLink size={13} strokeWidth={1.7} />
                          <span>Open in browser</span>
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
