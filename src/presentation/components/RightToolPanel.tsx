import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, Minimize2, RefreshCw, X } from 'lucide-react';

import { useAppStore } from '../../application/useAppStore';
import { AgentType, RightPanelTab, SessionStatus } from '../../domain/enums';
import { Project, Session } from '../../domain/models';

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
};

/**
 * Resizable right-side modular panel rendering Rules/Memory, MCP Servers, Skills,
 * and Session Settings + CLI Handoff tabs.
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
  const installedAgents = useAppStore((s) => s.installedAgents);
  const refreshIntelligence = useAppStore((s) => s.refreshIntelligence);
  const toggleRule = useAppStore((s) => s.toggleRule);
  const toggleMcpServer = useAppStore((s) => s.toggleMcpServer);
  const queuePromptInsert = useAppStore((s) => s.queuePromptInsert);
  const handoffSession = useAppStore((s) => s.handoffSession);
  const showToast = useAppStore((s) => s.showToast);

  const [skillFilter, setSkillFilter] = useState('');
  const [handoffTarget, setHandoffTarget] = useState<AgentType>(AgentType.Claude);
  const [handoffNote, setHandoffNote] = useState('');

  useEffect(() => {
    if (!rightPanelTab || !project || rightPanelTab === RightPanelTab.Settings) {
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
          {session && <span className="scope-badge project">{session.agent_type}</span>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            type="button"
            className="icon-btn"
            title="Refresh"
            onClick={() => void refreshIntelligence()}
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
                <label
                  key={`${srv.source_path}:${srv.name}`}
                  className={`intel-card ${srv.enabled ? '' : 'disabled'}`}
                >
                  <div className="intel-card-top">
                    <input
                      type="checkbox"
                      checked={srv.enabled}
                      title={srv.enabled ? 'Disable in config' : 'Enable in config'}
                      onChange={(e) =>
                        void toggleMcpServer(srv.source_path, srv.name, e.target.checked)
                      }
                    />
                    <span className="intel-card-name" title={srv.source_path}>
                      {srv.name}
                    </span>
                    <span className={`scope-badge ${srv.scope}`}>{srv.scope}</span>
                    <span className="scope-badge">{srv.is_http ? 'HTTP' : 'STDIO'}</span>
                  </div>
                  <div className="intel-card-meta">
                    <span className="intel-path" title={srv.command}>
                      {srv.command} {srv.args.join(' ')}
                    </span>
                  </div>
                </label>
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
      </div>
    </section>
  );
};
