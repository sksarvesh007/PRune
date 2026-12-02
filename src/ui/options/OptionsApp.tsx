import type { ReactElement } from 'react';
import { ActivityList } from '../components/ActivityList';
import { PruneLogo } from '../components/PruneLogo';
import { SettingsForm } from '../components/SettingsForm';
import { useExtensionState } from '../hooks/useExtensionState';

export function OptionsApp(): ReactElement {
  const {
    snapshot,
    loading,
    scanning,
    error,
    triggerScan,
    updateSettings,
    clearActivityLog,
  } = useExtensionState();

  if (loading || !snapshot) {
    return (
      <div className="options-shell">
        <div className="card" style={{ padding: 24, textAlign: 'center' }}>
          Loading PRune settings…
        </div>
      </div>
    );
  }

  return (
    <div className="options-shell">
      <header className="options-header">
        <div className="brand">
          <PruneLogo size={32} />
          <div className="brand-text">
            <span className="brand-name" style={{ fontSize: 18 }}>
              PRune Settings
            </span>
            <span className="brand-tagline">
              Automatically prune your merged GitHub Pull Request tabs · v{snapshot.version}
            </span>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          disabled={scanning}
          data-testid="options-scan-btn"
          onClick={() => void triggerScan()}
        >
          {scanning ? 'Scanning…' : 'Scan Open Tabs'}
        </button>
      </header>

      {error ? (
        <div className="banner banner--warning" style={{ marginBottom: 16 }}>
          {error}
        </div>
      ) : null}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <SettingsForm settings={snapshot.settings} onUpdate={updateSettings} />
        <ActivityList entries={snapshot.activityLog} onClear={clearActivityLog} />
      </div>
    </div>
  );
}
