import { SessionActivityState, SessionStatus } from '../domain/enums';
import { Session, SessionMetrics } from '../domain/models';

const OSC_NOTIFY_RE = /\x1b\](?:9|99|777);/;
const APPROVAL_PATTERNS: ReadonlyArray<RegExp> = [
  /\b(?:allow\s+once|always\s+allow|allow\s+for\s+this\s+session|yes,\s*allow)\b/i,
  /\bdo\s+you\s+want\s+to\s+(?:proceed|continue|run|allow)\b/i,
  /\b(?:run\s+this\s+command|execute\s+this\s+command|approve\s+this)\b/i,
  /\bbypasssandbox\b/i,
  /\bpress\s+enter\s+to\s+(?:confirm|continue|allow)\b/i,
  /\bwaiting\s+for\s+(?:your\s+)?(?:confirmation|approval|input)\b/i,
  /\[(?:y\/n|Y\/n|y\/N)\]|\((?:y\/n|Y\/n|y\/N)\)/,
  /(?:\ballow\b.*\bdeny\b|\bapprove\b.*\breject\b|\baccept\b.*\breject\b)/is,
];

/**
 * Checks whether a raw PTY output chunk contains a terminal bell (`BEL`)
 * or an OSC desktop notification sequence (`OSC 9`, `OSC 99`, `OSC 777`).
 *
 * @param chunk - Raw PTY stdout chunk.
 * @returns `true` if a notification control sequence is present.
 */
export function hasTerminalBellOrOscNotification(chunk: string): boolean {
  if (!chunk) return false;
  if (OSC_NOTIFY_RE.test(chunk)) return true;
  // Standalone BEL outside an OSC terminator (`ESC ] ... BEL`).
  if (chunk.includes('\x07') && !chunk.includes('\x1b]')) {
    return true;
  }
  return false;
}

/**
 * Inspects the trailing lines of a terminal buffer to detect interactive approval
 * or confirmation prompts emitted by AI CLI agents (`agy`, `claude`, `qwen`).
 *
 * @param tailText - Last ~12 visible lines from the terminal viewport.
 * @returns `true` if the agent appears to be waiting for user confirmation.
 */
export function detectApprovalPrompt(tailText: string): boolean {
  const trimmed = tailText.trim();
  if (!trimmed) return false;
  return APPROVAL_PATTERNS.some((pattern) => pattern.test(trimmed));
}

const ACTIVITY_PRIORITY: Record<SessionActivityState, number> = {
  [SessionActivityState.Idle]: 0,
  [SessionActivityState.Done]: 1,
  [SessionActivityState.Thinking]: 2,
  [SessionActivityState.Approval]: 3,
  [SessionActivityState.Error]: 4,
};

/**
 * Resolves the effective activity state of a single session, elevating stale-proxy
 * conditions to `Error` and returning `Idle` for sleeping sessions.
 *
 * @param session - Target session.
 * @param activityBySession - Live activity state map.
 * @param metricsBySession - Runtime metrics map.
 * @returns Effective `SessionActivityState`.
 */
export function resolveSessionActivityState(
  session: Session,
  activityBySession: Record<string, SessionActivityState>,
  metricsBySession: Record<string, SessionMetrics>,
): SessionActivityState {
  if (session.status !== SessionStatus.Active) return SessionActivityState.Idle;
  if (metricsBySession[session.id]?.proxy_stale) return SessionActivityState.Error;
  return activityBySession[session.id] ?? SessionActivityState.Idle;
}

/**
 * Computes the highest-priority activity state across all active sessions in a project
 * for rendering the project tab indicator dot.
 *
 * @param sessions - Sessions belonging to the project.
 * @param activityBySession - Live activity state map.
 * @param metricsBySession - Runtime metrics map.
 * @returns Highest-priority `SessionActivityState` (`Error > Approval > Thinking > Done > Idle`).
 */
export function resolveProjectActivityState(
  sessions: Session[],
  activityBySession: Record<string, SessionActivityState>,
  metricsBySession: Record<string, SessionMetrics>,
): SessionActivityState {
  let highest = SessionActivityState.Idle;
  for (const s of sessions) {
    const state = resolveSessionActivityState(s, activityBySession, metricsBySession);
    if (ACTIVITY_PRIORITY[state] > ACTIVITY_PRIORITY[highest]) {
      highest = state;
    }
  }
  return highest;
}
