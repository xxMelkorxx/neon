import { describe, expect, it } from 'vitest';

import { AgentMode, AgentType, EffortLevel, SessionActivityState, SessionStatus } from '../../src/domain/enums';
import { Session } from '../../src/domain/models';
import {
  detectApprovalPrompt,
  hasTerminalBellOrOscNotification,
  resolveProjectActivityState,
} from '../../src/utils/attention';

function makeSession(id: string, status: SessionStatus): Session {
  return {
    id,
    project_id: 'p1',
    name: id,
    agent_type: AgentType.Agy,
    external_uuid: null,
    status,
    tag_color: null,
    pinned: false,
    is_empty: false,
    model: null,
    effort: EffortLevel.Medium,
    mode: AgentMode.Auto,
    last_active_at: '',
    created_at: '',
  };
}

describe('attention detector', () => {
  it('detects common CLI approval and confirmation prompts', () => {
    expect(detectApprovalPrompt('Run command?\n> Allow once   Always allow   Deny')).toBe(true);
    expect(detectApprovalPrompt('Do you want to proceed? [Y/n]')).toBe(true);
    expect(detectApprovalPrompt('Requires BypassSandbox approval')).toBe(true);
    expect(detectApprovalPrompt('Approve / Reject changes')).toBe(true);
  });

  it('does not trigger on regular coding output', () => {
    expect(detectApprovalPrompt('Compiling neon v0.1.0\nFinished release target')).toBe(false);
    expect(detectApprovalPrompt('const result = items.filter(Boolean);')).toBe(false);
  });

  it('detects standalone BEL and OSC desktop notifications', () => {
    expect(hasTerminalBellOrOscNotification('\x07')).toBe(true);
    expect(hasTerminalBellOrOscNotification('\x1b]9;Waiting for approval\x07')).toBe(true);
    expect(hasTerminalBellOrOscNotification('\x1b]0;Window title\x07')).toBe(false);
  });

  it('prioritizes project tab indicator states as Error > Approval > Thinking > Done > Idle', () => {
    const s1 = makeSession('s1', SessionStatus.Active);
    const s2 = makeSession('s2', SessionStatus.Active);
    const sleeping = makeSession('s3', SessionStatus.Sleeping);

    expect(
      resolveProjectActivityState(
        [s1, s2, sleeping],
        { s1: SessionActivityState.Done, s2: SessionActivityState.Thinking, s3: SessionActivityState.Approval },
        {},
      ),
    ).toBe(SessionActivityState.Thinking);

    expect(
      resolveProjectActivityState(
        [s1, s2],
        { s1: SessionActivityState.Thinking, s2: SessionActivityState.Approval },
        {},
      ),
    ).toBe(SessionActivityState.Approval);

    expect(
      resolveProjectActivityState(
        [s1, s2],
        { s1: SessionActivityState.Approval },
        { s2: { ram_mb: 100, disk_bytes: 0, is_open_externally: false, proxy_stale: true } },
      ),
    ).toBe(SessionActivityState.Error);
  });
});
