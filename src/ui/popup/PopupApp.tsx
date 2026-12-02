import { useState, type ReactElement } from 'react';
import type { PrTabRecord } from '../../shared/types';
import { ActivityList } from '../components/ActivityList';
import { PruneLogo } from '../components/PruneLogo';
import { SettingsForm } from '../components/SettingsForm';
import { ToggleSwitch } from '../components/ToggleSwitch';
import { useExtensionState } from '../hooks/useExtensionState';

type PopupView = 'overview' | 'settings';

function getTabBadge(tab: PrTabRecord): { label: string; className: string } {
  if (tab.excluded) return { label: 'Excluded', className: 'badge badge--muted' };
  if (tab.pendingConfirmation) return { label: 'Confirm', className: 'badge badge--merged' };
  switch (tab.state) {
    case 'merged':
      return { label: 'Merged', className: 'badge badge--merged' };
    case 'open':
      return { label: 'Open', className: 'badge badge--open' };
    case 'closed':
      return { label: 'Closed', className: 'badge badge--closed' };
    case 'loading':
      return { label: 'Checking', className: 'badge badge--muted' };
    case 'unknown':
      return { label: 'Unchecked', className: 'badge badge--muted' };
  }
}

export function PopupApp(): ReactElement {
  const {
    snapshot,
    loading,
    scanning,
    error,
    triggerScan,
    updateSettings,
    confirmCloseTab,
    confirmCloseAll,
    dismissPendingTab,
    clearActivityLog,
    openOptions,
  } = useExtensionState();

  const [view, setView] = useState<PopupView>('overview');

  if (loading || !snapshot) {
    return (
      <div className="popup-shell">
        <div className="card" style={{ textAlign: 'center', padding: '24px 16px' }}>
          <span className="setting-desc">Loading PRune…</span>
        </div>
      </div>
    );
  }

  const { settings, tabs, pendingClosures, activityLog, lastScan, rateLimit } = snapshot;

  const openPrCount = tabs.length;
  const currentMergedCount = tabs.filter((t) => t.state === 'merged').length;
  const mergedCount = Math.max(currentMergedCount, lastScan?.mergedDetected ?? 0);

  const statusPill = !settings.autoCloseEnabled
    ? { label: 'Paused', dotClass: 'status-dot status-dot--paused' }
    : rateLimit && rateLimit.limitedUntil > Date.now()
      ? { label: 'Rate-limited', dotClass: 'status-dot status-dot--warning' }
      : { label: 'Active', dotClass: 'status-dot status-dot--active' };

  return (
    <div className="popup-shell">
      <header className="header">
        <div className="brand">
          <PruneLogo size={26} />
          <div className="brand-text">
            <span className="brand-name">PRune</span>
            <span className="brand-tagline">Prune merged PR tabs</span>
          </div>
        </div>

        <div className="header-actions">
          <span className="status-pill" data-testid="extension-status-pill">
            <span className={statusPill.dotClass} />
            <span>{statusPill.label}</span>
          </span>
          <button
            type="button"
            className="btn-icon"
            title="Open full settings page"
            aria-label="Open full settings page"
            data-testid="open-options-btn"
            onClick={() => void openOptions()}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M6.5 1.75h3l.4 1.65a5 5 0 0 1 1.28.74l1.6-.56 1.5 2.6-1.2 1.12a5.2 5.2 0 0 1 0 1.4l1.2 1.12-1.5 2.6-1.6-.56a5 5 0 0 1-1.28.74L9.5 14.25h-3l-.4-1.65a5 5 0 0 1-1.28-.74l-1.6.56-1.5-2.6 1.2-1.12a5.2 5.2 0 0 1 0-1.4L1.72 6.18l1.5-2.6 1.6.56a5 5 0 0 1 1.28-.74L6.5 1.75Z"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeLinejoin="round"
              />
              <circle cx="8" cy="8" r="2" stroke="currentColor" strokeWidth="1.25" />
            </svg>
          </button>
        </div>
      </header>

      <div className="segmented" role="tablist" aria-label="Popup sections">
        <button
          type="button"
          role="tab"
          aria-selected={view === 'overview'}
          data-testid="tab-overview"
          className={`segmented-btn ${view === 'overview' ? 'is-active' : ''}`}
          onClick={() => setView('overview')}
        >
          Overview
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'settings'}
          data-testid="tab-settings"
          className={`segmented-btn ${view === 'settings' ? 'is-active' : ''}`}
          onClick={() => setView('settings')}
        >
          Settings
        </button>
      </div>

      {error ? (
        <div className="banner banner--warning" data-testid="popup-error-banner">
          {error}
        </div>
      ) : null}

      {view === 'overview' ? (
        <>
          <div className="metrics-grid">
            <div className="metric-card">
              <div className="metric-label">Open PR Tabs</div>
              <div className="metric-value" data-testid="metric-open-prs">
                {openPrCount}
              </div>
            </div>
            <div className="metric-card">
              <div className="metric-label">Merged Detected</div>
              <div className="metric-value" data-testid="metric-merged-prs">
                {mergedCount}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="action-bar">
              <div className="auto-close-indicator">
                <ToggleSwitch
                  checked={settings.autoCloseEnabled}
                  label="Toggle automatic cleanup"
                  testId="quick-auto-close-toggle"
                  onChange={(autoCloseEnabled) => {
                    void updateSettings({ autoCloseEnabled });
                  }}
                />
                <span data-testid="auto-close-status-text">
                  Auto-cleanup: <strong>{settings.autoCloseEnabled ? 'Enabled' : 'Disabled'}</strong>
                </span>
              </div>

              <button
                type="button"
                className="btn btn-primary"
                disabled={scanning}
                data-testid="scan-now-btn"
                onClick={() => void triggerScan()}
              >
                {scanning ? 'Scanning…' : 'Scan Tabs'}
              </button>
            </div>
            {lastScan ? (
              <div className="setting-desc" style={{ marginTop: 8 }} data-testid="last-scan-summary">
                Last scan: {lastScan.openPrTabs} PR tab{lastScan.openPrTabs === 1 ? '' : 's'} checked
                {lastScan.closedCount > 0 ? ` · ${lastScan.closedCount} closed` : ''}
                {lastScan.pendingCount > 0 ? ` · ${lastScan.pendingCount} awaiting confirmation` : ''}
              </div>
            ) : null}
          </div>

          {pendingClosures.length > 0 ? (
            <div className="card" data-testid="pending-closures-card">
              <div className="section-header">
                <span className="section-title">Awaiting confirmation ({pendingClosures.length})</span>
                <button
                  type="button"
                  className="link-btn"
                  data-testid="confirm-close-all-btn"
                  onClick={() => void confirmCloseAll()}
                >
                  Close all
                </button>
              </div>
              <div className="list-stack">
                {pendingClosures.map((item) => (
                  <div key={`${item.tabId}-${item.prKey}`} className="list-row">
                    <div className="list-row-main">
                      <div className="list-row-title" title={item.title}>
                        {item.title}
                      </div>
                      <div className="list-row-meta">
                        {item.repoFullName}#{item.number}
                      </div>
                    </div>
                    <div className="pending-actions">
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ padding: '4px 8px', fontSize: 11 }}
                        data-testid={`confirm-close-${item.number}`}
                        onClick={() => void confirmCloseTab(item.tabId)}
                      >
                        Close
                      </button>
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: '4px 8px', fontSize: 11 }}
                        data-testid={`dismiss-pending-${item.number}`}
                        onClick={() => void dismissPendingTab(item.tabId)}
                      >
                        Keep
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="card">
            <div className="section-header">
              <span className="section-title">Tracked PR tabs</span>
              <span className="setting-desc">{openPrCount} open</span>
            </div>
            {tabs.length === 0 ? (
              <div className="empty-state" data-testid="tracked-tabs-empty">
                No GitHub Pull Request tabs currently open.
              </div>
            ) : (
              <div className="list-stack" data-testid="tracked-tabs-list">
                {tabs.slice(0, 6).map((tab) => {
                  const badge = getTabBadge(tab);
                  return (
                    <div key={tab.tabId} className="list-row">
                      <div className="list-row-main">
                        <div className="list-row-title" title={tab.title}>
                          {tab.title}
                        </div>
                        <div className="list-row-meta">
                          {tab.pr.repoFullName}#{tab.pr.number}
                        </div>
                      </div>
                      <span className={badge.className}>{badge.label}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <ActivityList entries={activityLog} limit={5} onClear={clearActivityLog} />
        </>
      ) : (
        <SettingsForm settings={settings} onUpdate={updateSettings} compact />
      )}

      <footer className="footer">
        <span>PRune v{snapshot.version}</span>
        <button
          type="button"
          className="link-btn"
          onClick={() => void openOptions()}
        >
          Full settings
        </button>
      </footer>
    </div>
  );
}
