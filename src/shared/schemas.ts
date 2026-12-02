import { z } from 'zod';

export const ExtensionSettingsSchema = z.object({
  autoCloseEnabled: z.boolean().default(true),
  confirmBeforeClose: z.boolean().default(false),
  scanIntervalSeconds: z.number().int().min(15).max(3600).default(60),
  excludedRepos: z.array(z.string().trim().min(1)).max(200).default([]),
  notificationsEnabled: z.boolean().default(true),
});

export const ExtensionSettingsPatchSchema = ExtensionSettingsSchema.partial();

export const PrStateSchema = z.enum(['open', 'merged', 'closed', 'loading', 'unknown']);

export const PrDetectionSourceSchema = z.enum([
  'content-embedded-json',
  'content-dom-badge',
  'github-api',
  'github-html',
  'cache',
]);

export const ActivityLogEntrySchema = z.object({
  id: z.string(),
  prKey: z.string(),
  repoFullName: z.string(),
  number: z.number().int().positive(),
  title: z.string(),
  url: z.string(),
  action: z.enum([
    'closed',
    'detected-merged',
    'pending-confirmation',
    'skipped-excluded',
    'error',
  ]),
  timestamp: z.number(),
  detail: z.string().optional(),
});

export const PendingClosureItemSchema = z.object({
  tabId: z.number().int(),
  prKey: z.string(),
  repoFullName: z.string(),
  number: z.number().int().positive(),
  title: z.string(),
  url: z.string(),
  detectedAt: z.number(),
});

export const CachedPrEntrySchema = z.object({
  prKey: z.string(),
  state: z.enum(['open', 'merged', 'closed', 'unknown']),
  title: z.string().optional(),
  etag: z.string().optional(),
  checkedAt: z.number(),
  source: PrDetectionSourceSchema,
});

export const ScanSummarySchema = z.object({
  scannedAt: z.number(),
  openPrTabs: z.number().int().nonnegative(),
  mergedDetected: z.number().int().nonnegative(),
  closedCount: z.number().int().nonnegative(),
  pendingCount: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
  trigger: z.enum(['manual', 'alarm', 'tab-event', 'content-push', 'startup']),
});

export const RateLimitInfoSchema = z.object({
  limitedUntil: z.number(),
  remaining: z.number().int().nonnegative().optional(),
  reason: z.string().optional(),
});

export const GitHubApiPullResponseSchema = z.object({
  number: z.number().int().positive(),
  state: z.string(),
  merged: z.boolean().optional(),
  merged_at: z.string().nullable().optional(),
  title: z.string().optional(),
});

export const RuntimeMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('GET_SNAPSHOT') }),
  z.object({ type: z.literal('TRIGGER_SCAN') }),
  z.object({ type: z.literal('UPDATE_SETTINGS'), patch: ExtensionSettingsPatchSchema }),
  z.object({ type: z.literal('CONFIRM_CLOSE_TAB'), tabId: z.number().int() }),
  z.object({ type: z.literal('CONFIRM_CLOSE_ALL') }),
  z.object({ type: z.literal('DISMISS_PENDING_TAB'), tabId: z.number().int() }),
  z.object({ type: z.literal('CLEAR_ACTIVITY_LOG') }),
  z.object({ type: z.literal('OPEN_OPTIONS') }),
  z.object({
    type: z.literal('PR_STATE_CHANGED'),
    url: z.string(),
    state: PrStateSchema,
    title: z.string().optional(),
    source: PrDetectionSourceSchema,
  }),
  z.object({ type: z.literal('INSPECT_PR_TAB') }),
]);
