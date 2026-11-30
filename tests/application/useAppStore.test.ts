import { describe, expect, it } from 'vitest';

import { createAppStore } from '../../src/application/useAppStore';
import {
  AgentType,
  RightPanelTab,
  SessionStatus,
  SessionTagColor,
  ThemeId,
} from '../../src/domain/enums';
import { MockBackendClient } from '../../src/infrastructure/mock_client';

describe('useAppStore', () => {
  it('bootstraps projects and sessions and supports sleep/wake and color tags', async () => {
    const store = createAppStore(new MockBackendClient());
    await store.getState().bootstrap();

    const initial = store.getState();
    expect(initial.projects.length).toBeGreaterThan(0);
    expect(initial.activeProjectId).toBe(initial.projects[0].id);

    const created = await store.getState().createSession('Test Agent', AgentType.Agy);
    expect(created.status).toBe(SessionStatus.Active);

    await store.getState().setSessionTagColor(created.id, SessionTagColor.Red);
    const tagged = store.getState().sessionsByProject[initial.activeProjectId!]?.find(
      (s) => s.id === created.id,
    );
    expect(tagged?.tag_color).toBe(SessionTagColor.Red);

    await store.getState().sleepSession(created.id, 'saved output');
    const slept = store.getState().sessionsByProject[initial.activeProjectId!]?.find(
      (s) => s.id === created.id,
    );
    expect(slept?.status).toBe(SessionStatus.Sleeping);
    expect(store.getState().snapshotsBySession[created.id]?.scrollback_text).toBe('saved output');

    await store.getState().wakeSession(created.id);
    const woke = store.getState().sessionsByProject[initial.activeProjectId!]?.find(
      (s) => s.id === created.id,
    );
    expect(woke?.status).toBe(SessionStatus.Active);

    store.getState().setTheme(ThemeId.CyberViolet);
    expect(store.getState().theme).toBe(ThemeId.CyberViolet);
  });

  it('supports explorer/git panels, file preview, prompt insert, and git branch operations', async () => {
    const store = createAppStore(new MockBackendClient());
    await store.getState().bootstrap();

    const projectId = store.getState().activeProjectId!;
    const initialExplorerOpen = store.getState().explorerPanelOpen;
    expect(store.getState().gitDrawerOpen).toBe(false);

    store.getState().toggleExplorerPanel();
    store.getState().toggleGitDrawer();
    expect(store.getState().explorerPanelOpen).toBe(!initialExplorerOpen);
    expect(store.getState().gitDrawerOpen).toBe(true);

    await store.getState().refreshGitStatus(projectId);
    const initialGit = store.getState().gitStatusByProject[projectId];
    expect(initialGit?.is_repo).toBe(true);
    expect(initialGit?.current_branch).toBe('main');

    await store.getState().createBranch('feat/workspace-panels');
    const afterCreate = store.getState().gitStatusByProject[projectId];
    expect(afterCreate?.current_branch).toBe('feat/workspace-panels');
    expect(afterCreate?.branches.some((b) => b.name === 'feat/workspace-panels' && b.is_current)).toBe(
      true,
    );

    await store.getState().checkoutBranch('main');
    expect(store.getState().gitStatusByProject[projectId]?.current_branch).toBe('main');

    await store.getState().openFilePreview('project', 'README.md', 'README.md');
    expect(store.getState().previewFile?.name).toBe('README.md');
    expect(store.getState().previewFile?.content).toContain('# README.md');

    store.getState().closeFilePreview();
    expect(store.getState().previewFile).toBeNull();

    store.getState().queuePromptInsert('@README.md ');
    expect(store.getState().pendingPromptInsert).toBe('@README.md ');
    store.getState().queuePromptInsert(null);
    expect(store.getState().pendingPromptInsert).toBeNull();
  });

  it('supports right tool panel, rules/mcp toggles, issues, and CLI handoff', async () => {
    const store = createAppStore(new MockBackendClient());
    await store.getState().bootstrap();

    store.getState().setRightPanelTab(RightPanelTab.Rules);
    expect(store.getState().rightPanelTab).toBe(RightPanelTab.Rules);

    await store.getState().refreshIntelligence();
    expect(store.getState().rules.length).toBeGreaterThan(0);
    expect(store.getState().mcpServers.length).toBeGreaterThan(0);
    expect(store.getState().skills.length).toBeGreaterThan(0);

    const firstRule = store.getState().rules[0];
    await store.getState().toggleRule(firstRule.path, false);
    expect(store.getState().rules.find((r) => r.path === firstRule.path)?.enabled).toBe(false);

    const firstMcp = store.getState().mcpServers[0];
    await store.getState().toggleMcpServer(firstMcp.source_path, firstMcp.name, false);
    expect(store.getState().mcpServers.find((m) => m.name === firstMcp.name)?.enabled).toBe(false);

    await store.getState().refreshIssues();
    expect(store.getState().issuesResponse?.configured).toBe(false);

    const activeId = store.getState().activeSessionId!;
    await store.getState().handoffSession(activeId, AgentType.Claude, 'Finish tests');
    expect(store.getState().activeSessionId).not.toBe(activeId);
    expect(store.getState().pendingPromptInsert).toContain('Finish tests');
  });
});
