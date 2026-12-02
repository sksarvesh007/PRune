import { useState, type FormEvent, type ReactElement } from 'react';
import { normalizeRepoPattern } from '../../core/pr-url';
import type { ExtensionSettings } from '../../shared/types';
import { ToggleSwitch } from './ToggleSwitch';

interface SettingsFormProps {
  settings: ExtensionSettings;
  onUpdate: (patch: Partial<ExtensionSettings>) => Promise<void>;
  compact?: boolean;
}

const INTERVAL_OPTIONS = [
  { label: '15 seconds', value: 15 },
  { label: '30 seconds', value: 30 },
  { label: '1 minute', value: 60 },
  { label: '2 minutes', value: 120 },
  { label: '5 minutes', value: 300 },
  { label: '15 minutes', value: 900 },
];

export function SettingsForm({ settings, onUpdate, compact = false }: SettingsFormProps): ReactElement {
  const [repoInput, setRepoInput] = useState('');
  const [repoError, setRepoError] = useState<string | null>(null);

  const handleAddRepo = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    const normalized = normalizeRepoPattern(repoInput);
    if (!normalized) {
      setRepoError('Enter a repository like "owner/repo" or "owner/*"');
      return;
    }
    if (settings.excludedRepos.includes(normalized)) {
      setRepoError('Repository is already excluded');
      return;
    }
    setRepoError(null);
    setRepoInput('');
    await onUpdate({ excludedRepos: [...settings.excludedRepos, normalized] });
  };

  const handleRemoveRepo = async (repo: string): Promise<void> => {
    await onUpdate({
      excludedRepos: settings.excludedRepos.filter((item) => item !== repo),
    });
  };

  return (
    <div className="card">
      <div className="setting-row">
        <div>
          <div className="setting-label">Automatic cleanup</div>
          <div className="setting-desc">Automatically close tabs when their PR is confirmed merged</div>
        </div>
        <ToggleSwitch
          checked={settings.autoCloseEnabled}
          label="Automatic cleanup"
          testId="setting-auto-close"
          onChange={(autoCloseEnabled) => {
            void onUpdate({ autoCloseEnabled });
          }}
        />
      </div>

      <div className="setting-row">
        <div>
          <div className="setting-label">Confirm before closing</div>
          <div className="setting-desc">Hold merged PR tabs in a confirmation queue instead of closing immediately</div>
        </div>
        <ToggleSwitch
          checked={settings.confirmBeforeClose}
          label="Confirm before closing"
          testId="setting-confirm-close"
          onChange={(confirmBeforeClose) => {
            void onUpdate({ confirmBeforeClose });
          }}
        />
      </div>

      <div className="setting-row">
        <div>
          <div className="setting-label">Check interval</div>
          <div className="setting-desc">Background scan cadence for idle PR tabs</div>
        </div>
        <select
          aria-label="Check interval"
          data-testid="setting-interval"
          className="select-input"
          value={settings.scanIntervalSeconds}
          onChange={(e) => {
            void onUpdate({ scanIntervalSeconds: Number.parseInt(e.target.value, 10) });
          }}
        >
          {INTERVAL_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      <div className="setting-row">
        <div>
          <div className="setting-label">Desktop notifications</div>
          <div className="setting-desc">Notify when PRune closes merged PR tabs</div>
        </div>
        <ToggleSwitch
          checked={settings.notificationsEnabled}
          label="Desktop notifications"
          testId="setting-notifications"
          onChange={(notificationsEnabled) => {
            void onUpdate({ notificationsEnabled });
          }}
        />
      </div>

      <div className="setting-row" style={{ display: 'block' }}>
        <div className="setting-label">Excluded repositories</div>
        <div className="setting-desc">
          Tabs from these repositories will never be closed automatically (supports <code>owner/repo</code> or{' '}
          <code>owner/*</code>).
        </div>

        <form className="input-row" onSubmit={(e) => void handleAddRepo(e)}>
          <input
            type="text"
            className="text-input"
            placeholder="e.g. vercel/next.js or my-org/*"
            aria-label="Exclude repository"
            data-testid="exclude-repo-input"
            value={repoInput}
            onChange={(e) => {
              setRepoInput(e.target.value);
              if (repoError) setRepoError(null);
            }}
          />
          <button type="submit" className="btn" data-testid="exclude-repo-add-btn">
            Add
          </button>
        </form>

        {repoError ? (
          <div className="error-text" data-testid="exclude-repo-error">
            {repoError}
          </div>
        ) : null}

        {settings.excludedRepos.length > 0 ? (
          <div className="chip-list" data-testid="excluded-repo-list">
            {settings.excludedRepos.map((repo) => (
              <span key={repo} className="chip">
                <span>{repo}</span>
                <button
                  type="button"
                  className="chip-remove"
                  aria-label={`Remove ${repo}`}
                  data-testid={`remove-repo-${repo}`}
                  onClick={() => void handleRemoveRepo(repo)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        ) : !compact ? (
          <div className="setting-desc" style={{ marginTop: 8 }}>
            No repositories excluded yet.
          </div>
        ) : null}
      </div>
    </div>
  );
}
