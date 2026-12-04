import React from 'react';

import { useAppStore } from '../../application/useAppStore';
import { Session } from '../../domain/models';
import { formatBytes } from '../../utils/tokens';

interface StatusBarProps {
  session: Session | null;
}

/**
 * Bottom status bar summarizing active agent settings and aggregate memory/disk metrics.
 *
 * @param props - Active session metadata.
 * @returns Rendered status bar element.
 */
export const StatusBar: React.FC<StatusBarProps> = ({ session }) => {
  const config = useAppStore((s) => s.config);
  const autoSleepEnabled = useAppStore((s) => s.autoSleepEnabled);
  const toggleAutoSleep = useAppStore((s) => s.toggleAutoSleep);
  const metricsBySession = useAppStore((s) => s.metricsBySession);

  const metrics = Object.values(metricsBySession);
  const totalRamMb = metrics.reduce((sum, m) => sum + m.ram_mb, 0);
  const totalDiskBytes = metrics.reduce((sum, m) => sum + m.disk_bytes, 0);
  const sleepMinutes = config?.sessions.auto_sleep_minutes ?? 60;

  return (
    <footer className="statusbar" data-component="StatusBar">
      <div className="status-group">
        <span style={{ color: 'var(--accent-amber)' }}>
          {session ? `${session.agent_type} · ${session.name}` : 'No active session'}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={autoSleepEnabled}
          className={`status-toggle ${autoSleepEnabled ? 'on' : ''}`}
          onClick={toggleAutoSleep}
          title={
            autoSleepEnabled
              ? `Auto-sleep ON: unpinned idle sessions hibernate after ${sleepMinutes}m. Click to disable.`
              : 'Auto-sleep OFF: sessions stay awake until hibernated manually. Click to enable.'
          }
        >
          <span className="status-switch" aria-hidden="true">
            <span className="status-switch-thumb" />
          </span>
          <span>Auto-sleep: {autoSleepEnabled ? `${sleepMinutes}m` : 'OFF'}</span>
        </button>
        <span>Auto-cleanup: {config?.app.auto_cleanup_sessions ? 'ON' : 'OFF'}</span>
      </div>
      <div className="status-group">
        <span>Active RAM: {totalRamMb} MB</span>
        <span>Sessions Disk: {formatBytes(totalDiskBytes)}</span>
      </div>
    </footer>
  );
};
