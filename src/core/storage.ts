import { getBrowser } from '../shared/browser';
import { DEFAULT_SETTINGS, LIMITS, STORAGE_KEYS } from '../shared/constants';
import {
  ActivityLogEntrySchema,
  CachedPrEntrySchema,
  ExtensionSettingsPatchSchema,
  ExtensionSettingsSchema,
  PendingClosureItemSchema,
  RateLimitInfoSchema,
  ScanSummarySchema,
} from '../shared/schemas';
import type {
  ActivityLogEntry,
  CachedPrEntry,
  ExtensionSettings,
  PendingClosureItem,
  RateLimitInfo,
  ScanSummary,
} from '../shared/types';
import { normalizeRepoPattern } from './pr-url';
import type { GitHubClientStorage } from './github-client';

export interface KeyValueStorage {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

export function createBrowserStorageAdapter(): KeyValueStorage {
  const storageArea = getBrowser().storage.local;
  return {
    get: (keys) => storageArea.get(keys),
    set: (items) => storageArea.set(items),
    remove: (keys) => storageArea.remove(keys),
  };
}

export class ExtensionStorage implements GitHubClientStorage {
  private readonly kv: KeyValueStorage;

  constructor(kv?: KeyValueStorage) {
    this.kv = kv ?? createBrowserStorageAdapter();
  }

  async getSettings(): Promise<ExtensionSettings> {
    const raw = await this.kv.get(STORAGE_KEYS.settings);
    const parsed = ExtensionSettingsSchema.safeParse(raw[STORAGE_KEYS.settings]);
    if (!parsed.success) {
      return { ...DEFAULT_SETTINGS };
    }
    return {
      ...parsed.data,
      excludedRepos: this.normalizeExcludedRepos(parsed.data.excludedRepos),
    };
  }

  async updateSettings(
    patch: { [K in keyof ExtensionSettings]?: ExtensionSettings[K] | undefined },
  ): Promise<ExtensionSettings> {
    const current = await this.getSettings();
    const validatedPatch = ExtensionSettingsPatchSchema.parse(patch);
    const next: ExtensionSettings = {
      autoCloseEnabled: validatedPatch.autoCloseEnabled ?? current.autoCloseEnabled,
      confirmBeforeClose: validatedPatch.confirmBeforeClose ?? current.confirmBeforeClose,
      scanIntervalSeconds: validatedPatch.scanIntervalSeconds ?? current.scanIntervalSeconds,
      notificationsEnabled: validatedPatch.notificationsEnabled ?? current.notificationsEnabled,
      excludedRepos:
        validatedPatch.excludedRepos !== undefined
          ? this.normalizeExcludedRepos(validatedPatch.excludedRepos)
          : current.excludedRepos,
    };
    const validated = ExtensionSettingsSchema.parse(next);
    await this.kv.set({ [STORAGE_KEYS.settings]: validated });
    return validated;
  }

  private normalizeExcludedRepos(repos: readonly string[]): string[] {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of repos) {
      const normalized = normalizeRepoPattern(item);
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        result.push(normalized);
      }
    }
    return result;
  }

  async getActivityLog(): Promise<ActivityLogEntry[]> {
    const raw = await this.kv.get(STORAGE_KEYS.activityLog);
    const list = raw[STORAGE_KEYS.activityLog];
    if (!Array.isArray(list)) return [];
    const valid: ActivityLogEntry[] = [];
    for (const entry of list) {
      const parsed = ActivityLogEntrySchema.safeParse(entry);
      if (parsed.success) {
        valid.push(parsed.data as ActivityLogEntry);
      }
    }
    return valid;
  }

  async appendActivity(entry: ActivityLogEntry): Promise<ActivityLogEntry[]> {
    const current = await this.getActivityLog();
    const next = [entry, ...current].slice(0, LIMITS.maxActivityLogEntries);
    await this.kv.set({ [STORAGE_KEYS.activityLog]: next });
    return next;
  }

  async clearActivityLog(): Promise<void> {
    await this.kv.set({ [STORAGE_KEYS.activityLog]: [] });
  }

  async getPendingClosures(): Promise<PendingClosureItem[]> {
    const raw = await this.kv.get(STORAGE_KEYS.pendingClosures);
    const list = raw[STORAGE_KEYS.pendingClosures];
    if (!Array.isArray(list)) return [];
    const valid: PendingClosureItem[] = [];
    for (const item of list) {
      const parsed = PendingClosureItemSchema.safeParse(item);
      if (parsed.success) {
        valid.push(parsed.data);
      }
    }
    return valid;
  }

  async setPendingClosures(items: PendingClosureItem[]): Promise<void> {
    await this.kv.set({ [STORAGE_KEYS.pendingClosures]: items });
  }

  async removePendingClosure(tabId: number): Promise<PendingClosureItem[]> {
    const current = await this.getPendingClosures();
    const next = current.filter((item) => item.tabId !== tabId);
    await this.setPendingClosures(next);
    return next;
  }

  async getAllCacheEntries(): Promise<Record<string, CachedPrEntry>> {
    const raw = await this.kv.get(STORAGE_KEYS.prCache);
    const map = raw[STORAGE_KEYS.prCache];
    if (!map || typeof map !== 'object' || Array.isArray(map)) return {};
    const result: Record<string, CachedPrEntry> = {};
    for (const [k, v] of Object.entries(map as Record<string, unknown>)) {
      const parsed = CachedPrEntrySchema.safeParse(v);
      if (parsed.success) {
        result[k] = parsed.data as CachedPrEntry;
      }
    }
    return result;
  }

  async getCacheEntry(prKey: string): Promise<CachedPrEntry | null> {
    const all = await this.getAllCacheEntries();
    return all[prKey] ?? null;
  }

  async setCacheEntry(entry: CachedPrEntry): Promise<void> {
    const all = await this.getAllCacheEntries();
    all[entry.prKey] = entry;
    const entries = Object.values(all);
    if (entries.length > LIMITS.maxCachedEntries) {
      entries.sort((a, b) => b.checkedAt - a.checkedAt);
      const trimmed: Record<string, CachedPrEntry> = {};
      for (const item of entries.slice(0, LIMITS.maxCachedEntries)) {
        trimmed[item.prKey] = item;
      }
      await this.kv.set({ [STORAGE_KEYS.prCache]: trimmed });
      return;
    }
    await this.kv.set({ [STORAGE_KEYS.prCache]: all });
  }

  async getLastScan(): Promise<ScanSummary | null> {
    const raw = await this.kv.get(STORAGE_KEYS.lastScan);
    const parsed = ScanSummarySchema.safeParse(raw[STORAGE_KEYS.lastScan]);
    return parsed.success ? parsed.data : null;
  }

  async setLastScan(summary: ScanSummary): Promise<void> {
    await this.kv.set({ [STORAGE_KEYS.lastScan]: summary });
  }

  async getRateLimit(): Promise<RateLimitInfo | null> {
    const raw = await this.kv.get(STORAGE_KEYS.rateLimit);
    const parsed = RateLimitInfoSchema.safeParse(raw[STORAGE_KEYS.rateLimit]);
    return parsed.success ? (parsed.data as RateLimitInfo) : null;
  }

  async setRateLimit(info: RateLimitInfo | null): Promise<void> {
    if (!info) {
      await this.kv.remove(STORAGE_KEYS.rateLimit);
      return;
    }
    await this.kv.set({ [STORAGE_KEYS.rateLimit]: info });
  }
}
