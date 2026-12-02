import type { ReactElement } from 'react';
import type { ActivityAction, ActivityLogEntry } from '../../shared/types';

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

function getActionBadge(action: ActivityAction): { label: string; className: string } {
  switch (action) {
    case 'closed':
      return { label: 'Closed', className: 'badge badge--merged' };
    case 'pending-confirmation':
      return { label: 'Confirm', className: 'badge badge--merged' };
    case 'detected-merged':
      return { label: 'Merged', className: 'badge badge--merged' };
    case 'skipped-excluded':
      return { label: 'Excluded', className: 'badge badge--muted' };
    case 'error':
      return { label: 'Error', className: 'badge badge--closed' };
  }
}

interface ActivityListProps {
  entries: ActivityLogEntry[];
  limit?: number;
  onClear?: () => Promise<void>;
}

export function ActivityList({ entries, limit, onClear }: ActivityListProps): ReactElement {
  const visible = limit !== undefined ? entries.slice(0, limit) : entries;

  return (
    <div className="card">
      <div className="section-header">
        <span className="section-title">Recent activity</span>
        {entries.length > 0 && onClear ? (
          <button
            type="button"
            className="link-btn"
            data-testid="clear-activity-btn"
            onClick={() => void onClear()}
          >
            Clear
          </button>
        ) : null}
      </div>

      {visible.length === 0 ? (
        <div className="empty-state" data-testid="activity-empty">
          No closed or detected merged PRs recorded yet.
        </div>
      ) : (
        <div className="list-stack" data-testid="activity-list">
          {visible.map((entry) => {
            const badge = getActionBadge(entry.action);
            return (
              <div key={entry.id} className="list-row">
                <div className="list-row-main">
                  <div className="list-row-title" title={entry.title}>
                    {entry.title}
                  </div>
                  <div className="list-row-meta">
                    {entry.repoFullName}#{entry.number} · {formatRelativeTime(entry.timestamp)}
                  </div>
                </div>
                <span className={badge.className}>{badge.label}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
