export type BrowserEngine = 'chromium' | 'firefox';

export function getTargetEngine(): BrowserEngine {
  if (typeof __PRUNE_TARGET__ !== 'undefined') {
    return __PRUNE_TARGET__;
  }
  if (typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes('firefox')) {
    return 'firefox';
  }
  return 'chromium';
}

export function isTestMode(): boolean {
  return typeof __PRUNE_TEST_MODE__ !== 'undefined' && __PRUNE_TEST_MODE__;
}
