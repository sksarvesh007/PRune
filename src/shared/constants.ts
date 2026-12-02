import type { ExtensionSettings } from './types';

export const DEFAULT_SETTINGS: ExtensionSettings = {
  autoCloseEnabled: true,
  confirmBeforeClose: false,
  scanIntervalSeconds: 60,
  excludedRepos: [],
  notificationsEnabled: true,
};

export const STORAGE_KEYS = {
  settings: 'prune.settings',
  activityLog: 'prune.activityLog',
  pendingClosures: 'prune.pendingClosures',
  prCache: 'prune.prCache',
  lastScan: 'prune.lastScan',
  rateLimit: 'prune.rateLimit',
} as const;

export const ALARM_NAMES = {
  periodicScan: 'prune:periodic-scan',
} as const;

export const LIMITS = {
  maxActivityLogEntries: 50,
  maxCachedEntries: 200,
  prCacheTtlMs: 30_000,
  mergedCacheTtlMs: 120_000,
  fetchTimeoutMs: 8_000,
  minAlarmMinutesChromium: 0.5,
  minAlarmMinutesFirefox: 0.5,
} as const;

export const BADGE_COLORS = {
  active: '#10b981',
  pending: '#8b5cf6',
  paused: '#64748b',
  warning: '#f59e0b',
} as const;
