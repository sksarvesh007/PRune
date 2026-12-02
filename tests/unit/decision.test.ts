import { describe, expect, it } from 'vitest';
import { evaluateTabDecision } from '../../src/core/decision';
import { parseGitHubPrUrl } from '../../src/core/pr-url';
import { DEFAULT_SETTINGS } from '../../src/shared/constants';

describe('evaluateTabDecision', () => {
  const pr = parseGitHubPrUrl('https://github.com/org/repo/pull/42');

  it('closes confirmed merged PR when auto-close is enabled and confirmation is off', () => {
    expect(
      evaluateTabDecision({
        pr,
        latestTabUrl: 'https://github.com/org/repo/pull/42/files',
        state: 'merged',
        settings: DEFAULT_SETTINGS,
      }),
    ).toEqual({ action: 'close', reason: 'confirmed-merged' });
  });

  it('never closes open, closed-unmerged, loading, or unknown PRs', () => {
    expect(
      evaluateTabDecision({ pr, state: 'open', settings: DEFAULT_SETTINGS }),
    ).toEqual({ action: 'keep', reason: 'open' });

    expect(
      evaluateTabDecision({ pr, state: 'closed', settings: DEFAULT_SETTINGS }),
    ).toEqual({ action: 'keep', reason: 'closed-unmerged' });

    expect(
      evaluateTabDecision({ pr, state: 'loading', settings: DEFAULT_SETTINGS }),
    ).toEqual({ action: 'keep', reason: 'uncertain' });

    expect(
      evaluateTabDecision({ pr, state: 'unknown', settings: DEFAULT_SETTINGS }),
    ).toEqual({ action: 'keep', reason: 'uncertain' });
  });

  it('respects autoCloseEnabled=false and confirmBeforeClose=true', () => {
    expect(
      evaluateTabDecision({
        pr,
        state: 'merged',
        settings: { ...DEFAULT_SETTINGS, autoCloseEnabled: false },
      }),
    ).toEqual({ action: 'keep-detected', reason: 'auto-close-disabled' });

    expect(
      evaluateTabDecision({
        pr,
        state: 'merged',
        settings: { ...DEFAULT_SETTINGS, confirmBeforeClose: true },
      }),
    ).toEqual({ action: 'queue-confirmation', reason: 'confirmation-required' });
  });

  it('respects repository exclusions and aborts if tab navigated away', () => {
    expect(
      evaluateTabDecision({
        pr,
        state: 'merged',
        settings: { ...DEFAULT_SETTINGS, excludedRepos: ['org/repo'] },
      }),
    ).toEqual({ action: 'skip-excluded', reason: 'repo-excluded' });

    expect(
      evaluateTabDecision({
        pr,
        latestTabUrl: 'https://github.com/org/repo/issues/42',
        state: 'merged',
        settings: DEFAULT_SETTINGS,
      }),
    ).toEqual({ action: 'abort', reason: 'navigated-away' });

    expect(
      evaluateTabDecision({
        pr,
        latestTabUrl: 'https://github.com/org/repo/pull/99',
        state: 'merged',
        settings: DEFAULT_SETTINGS,
      }),
    ).toEqual({ action: 'abort', reason: 'navigated-away' });
  });
});
