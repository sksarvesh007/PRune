import type { ExtensionSettings, PrIdentifier, PrState } from '../shared/types';
import { isRepoExcluded, parseGitHubPrUrl } from './pr-url';

export type TabDecision =
  | { action: 'ignore'; reason: 'not-pr-url' }
  | { action: 'skip-excluded'; reason: 'repo-excluded' }
  | { action: 'abort'; reason: 'navigated-away' }
  | { action: 'keep'; reason: 'open' | 'closed-unmerged' | 'uncertain' }
  | { action: 'keep-detected'; reason: 'auto-close-disabled' }
  | { action: 'queue-confirmation'; reason: 'confirmation-required' }
  | { action: 'close'; reason: 'confirmed-merged' };

export interface EvaluateTabDecisionInput {
  pr: PrIdentifier | null;
  latestTabUrl?: string | undefined;
  state: PrState;
  settings: ExtensionSettings;
  allowLocalhost?: boolean;
}

export function evaluateTabDecision(input: EvaluateTabDecisionInput): TabDecision {
  const { pr, latestTabUrl, state, settings, allowLocalhost } = input;

  if (!pr) {
    return { action: 'ignore', reason: 'not-pr-url' };
  }

  if (isRepoExcluded(pr.repoFullName, settings.excludedRepos)) {
    return { action: 'skip-excluded', reason: 'repo-excluded' };
  }

  if (latestTabUrl !== undefined) {
    const currentPr = parseGitHubPrUrl(
      latestTabUrl,
      allowLocalhost !== undefined ? { allowLocalhost } : undefined,
    );
    if (!currentPr || currentPr.key !== pr.key) {
      return { action: 'abort', reason: 'navigated-away' };
    }
  }

  if (state === 'open') {
    return { action: 'keep', reason: 'open' };
  }

  if (state === 'closed') {
    return { action: 'keep', reason: 'closed-unmerged' };
  }

  if (state !== 'merged') {
    return { action: 'keep', reason: 'uncertain' };
  }

  if (!settings.autoCloseEnabled) {
    return { action: 'keep-detected', reason: 'auto-close-disabled' };
  }

  if (settings.confirmBeforeClose) {
    return { action: 'queue-confirmation', reason: 'confirmation-required' };
  }

  return { action: 'close', reason: 'confirmed-merged' };
}
