import { describe, expect, it } from 'vitest';

import { createAppStore } from '../../src/application/useAppStore';
import { AgentType, SessionStatus, SessionTagColor, ThemeId } from '../../src/domain/enums';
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
});
