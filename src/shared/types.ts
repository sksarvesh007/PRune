export type PrSubRoute = 'overview' | 'files' | 'commits' | 'checks';

export interface PrIdentifier {
  owner: string;
  repo: string;
  number: number;
  subRoute: PrSubRoute;
  canonicalUrl: string;
  repoFullName: string;
  key: string;
}

export type PrState = 'open' | 'merged' | 'closed' | 'loading' | 'unknown';

export type PrDetectionSource =
  | 'content-embedded-json'
  | 'content-dom-badge'
  | 'github-api'
  | 'github-html'
  | 'cache';

export interface PrInspectionResult {
  pr: PrIdentifier;
  state: PrState;
  title?: string;
  source: PrDetectionSource;
  checkedAt: number;
  etag?: string;
  error?: string;
}

export interface PrTabRecord {
  tabId: number;
  windowId: number;
  url: string;
  pr: PrIdentifier;
  title: string;
  state: PrState;
  excluded: boolean;
  pendingConfirmation: boolean;
  lastCheckedAt?: number;
  source?: PrDetectionSource;
  error?: string;
}

export interface PendingClosureItem {
  tabId: number;
  prKey: string;
  repoFullName: string;
  number: number;
  title: string;
  url: string;
  detectedAt: number;
}

export type ActivityAction =
  | 'closed'
  | 'detected-merged'
  | 'pending-confirmation'
  | 'skipped-excluded'
  | 'error';

export interface ActivityLogEntry {
  id: string;
  prKey: string;
  repoFullName: string;
  number: number;
  title: string;
  url: string;
  action: ActivityAction;
  timestamp: number;
  detail?: string;
}

export interface ExtensionSettings {
  autoCloseEnabled: boolean;
  confirmBeforeClose: boolean;
  scanIntervalSeconds: number;
  excludedRepos: string[];
  notificationsEnabled: boolean;
}

export interface CachedPrEntry {
  prKey: string;
  state: Exclude<PrState, 'loading'>;
  title?: string;
  etag?: string;
  checkedAt: number;
  source: PrDetectionSource;
}

export interface RateLimitInfo {
  limitedUntil: number;
  remaining?: number;
  reason?: string;
}

export interface ScanSummary {
  scannedAt: number;
  openPrTabs: number;
  mergedDetected: number;
  closedCount: number;
  pendingCount: number;
  errorCount: number;
  trigger: 'manual' | 'alarm' | 'tab-event' | 'content-push' | 'startup';
}

export interface ExtensionSnapshot {
  version: string;
  settings: ExtensionSettings;
  tabs: PrTabRecord[];
  pendingClosures: PendingClosureItem[];
  activityLog: ActivityLogEntry[];
  lastScan: ScanSummary | null;
  rateLimit: RateLimitInfo | null;
  isScanning: boolean;
}

export type RuntimeMessage =
  | { type: 'GET_SNAPSHOT' }
  | { type: 'TRIGGER_SCAN' }
  | { type: 'UPDATE_SETTINGS'; patch: Partial<ExtensionSettings> }
  | { type: 'CONFIRM_CLOSE_TAB'; tabId: number }
  | { type: 'CONFIRM_CLOSE_ALL' }
  | { type: 'DISMISS_PENDING_TAB'; tabId: number }
  | { type: 'CLEAR_ACTIVITY_LOG' }
  | { type: 'OPEN_OPTIONS' }
  | {
      type: 'PR_STATE_CHANGED';
      url: string;
      state: PrState;
      title?: string;
      source: PrDetectionSource;
    }
  | { type: 'INSPECT_PR_TAB' };

export interface ContentInspectionResponse {
  url: string;
  state: PrState;
  title?: string;
  source: PrDetectionSource;
}
