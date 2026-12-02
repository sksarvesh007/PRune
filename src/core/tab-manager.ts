import {
  getBrowser,
  getExtensionVersion,
  safeCloseTab,
  safeCreateNotification,
  safeGetTab,
  safeSendTabMessage,
  safeSetBadge,
} from '../shared/browser';
import { BADGE_COLORS } from '../shared/constants';
import type {
  ActivityAction,
  ActivityLogEntry,
  ContentInspectionResponse,
  ExtensionSettings,
  ExtensionSnapshot,
  PrDetectionSource,
  PrIdentifier,
  PrInspectionResult,
  PrState,
  PrTabRecord,
  ScanSummary,
} from '../shared/types';
import { evaluateTabDecision } from './decision';
import type { GitHubPrClient } from './github-client';
import { isRepoExcluded, parseGitHubPrUrl } from './pr-url';
import type { ExtensionStorage } from './storage';

export interface BrowserTabsAdapter {
  queryAll(): Promise<Array<{ id?: number | undefined; windowId?: number | undefined; url?: string | undefined; title?: string | undefined }>>;
  getTab(tabId: number): Promise<{ id?: number | undefined; windowId?: number | undefined; url?: string | undefined; title?: string | undefined } | null>;
  closeTab(tabId: number): Promise<boolean>;
  inspectTabContent(tabId: number): Promise<ContentInspectionResponse | null>;
  notify(options: { id?: string; title: string; message: string }): Promise<void>;
  setBadge(text: string, color: string): Promise<void>;
  getVersion(): string;
}

export function createBrowserTabsAdapter(): BrowserTabsAdapter {
  const browser = getBrowser();
  return {
    queryAll: () => browser.tabs.query({}),
    getTab: (tabId) => safeGetTab(tabId),
    closeTab: (tabId) => safeCloseTab(tabId),
    inspectTabContent: (tabId) =>
      safeSendTabMessage<ContentInspectionResponse>(tabId, { type: 'INSPECT_PR_TAB' }),
    notify: (options) => safeCreateNotification(options),
    setBadge: (text, color) => safeSetBadge(text, color),
    getVersion: () => getExtensionVersion(),
  };
}

export interface TabManagerOptions {
  storage: ExtensionStorage;
  githubClient: GitHubPrClient;
  tabsAdapter?: BrowserTabsAdapter;
  now?: () => number;
  allowLocalhost?: boolean;
}

export class TabManager {
  private readonly storage: ExtensionStorage;
  private readonly githubClient: GitHubPrClient;
  private readonly tabs: BrowserTabsAdapter;
  private readonly now: () => number;
  private readonly allowLocalhost: boolean | undefined;

  private readonly closingTabIds = new Set<number>();
  private activeScanPromise: Promise<ScanSummary> | null = null;
  private lastKnownTabRecords = new Map<number, PrTabRecord>();

  constructor(options: TabManagerOptions) {
    this.storage = options.storage;
    this.githubClient = options.githubClient;
    this.tabs = options.tabsAdapter ?? createBrowserTabsAdapter();
    this.now = options.now ?? Date.now;
    this.allowLocalhost = options.allowLocalhost;
  }

  private parseUrl(url: string | undefined): PrIdentifier | null {
    return parseGitHubPrUrl(
      url,
      this.allowLocalhost !== undefined ? { allowLocalhost: this.allowLocalhost } : undefined,
    );
  }

  async scanAllTabs(
    trigger: ScanSummary['trigger'],
    options?: { forceRefresh?: boolean },
  ): Promise<ScanSummary> {
    if (this.activeScanPromise) {
      return this.activeScanPromise;
    }

    const scanPromise = this.executeScan(trigger, options?.forceRefresh ?? trigger === 'manual').finally(
      () => {
        this.activeScanPromise = null;
      },
    );
    this.activeScanPromise = scanPromise;
    return scanPromise;
  }

  private async executeScan(
    trigger: ScanSummary['trigger'],
    forceRefresh: boolean,
  ): Promise<ScanSummary> {
    const settings = await this.storage.getSettings();
    const allTabs = await this.tabs.queryAll();

    const prTabs: Array<{
      tabId: number;
      windowId: number;
      url: string;
      title: string;
      pr: PrIdentifier;
    }> = [];

    for (const tab of allTabs) {
      if (typeof tab.id !== 'number' || !tab.url) continue;
      const pr = this.parseUrl(tab.url);
      if (!pr) continue;
      prTabs.push({
        tabId: tab.id,
        windowId: tab.windowId ?? 0,
        url: tab.url,
        title: tab.title ?? `${pr.repoFullName} #${pr.number}`,
        pr,
      });
    }

    // Reconcile pending closures against currently open PR tabs
    const existingPending = await this.storage.getPendingClosures();
    const openPrTabIds = new Set(prTabs.map((t) => t.tabId));
    let pendingClosures = existingPending.filter((item) => {
      if (!openPrTabIds.has(item.tabId)) return false;
      const liveTab = prTabs.find((t) => t.tabId === item.tabId);
      return liveTab ? liveTab.pr.key === item.prKey : false;
    });

    const nextRecords = new Map<number, PrTabRecord>();
    let mergedDetected = 0;
    let closedCount = 0;
    let errorCount = 0;
    const closedTabsForNotification: Array<{ pr: PrIdentifier; title: string }> = [];

    // Inspect PR tabs concurrently (client deduplicates same PR across multiple tabs)
    const results = await Promise.all(
      prTabs.map(async (tabInfo) => {
        const excluded = isRepoExcluded(tabInfo.pr.repoFullName, settings.excludedRepos);
        if (excluded) {
          return {
            tabInfo,
            excluded: true,
            inspection: null as PrInspectionResult | null,
          };
        }

        const inspection = await this.inspectTabPr(tabInfo.tabId, tabInfo.pr, { forceRefresh });
        return { tabInfo, excluded: false, inspection };
      }),
    );

    for (const item of results) {
      const { tabInfo, excluded, inspection } = item;

      if (excluded) {
        nextRecords.set(tabInfo.tabId, {
          tabId: tabInfo.tabId,
          windowId: tabInfo.windowId,
          url: tabInfo.url,
          pr: tabInfo.pr,
          title: tabInfo.title,
          state: 'unknown',
          excluded: true,
          pendingConfirmation: false,
        });
        continue;
      }

      const state = inspection?.state ?? 'unknown';
      const resolvedTitle = inspection?.title ?? tabInfo.title;
      if (state === 'merged') {
        mergedDetected += 1;
      }
      if (inspection?.error && state === 'unknown') {
        errorCount += 1;
      }

      // Re-fetch tab immediately before acting to guard against navigation race conditions
      const latestTab = await this.tabs.getTab(tabInfo.tabId);
      if (!latestTab) continue;

      const decision = evaluateTabDecision({
        pr: tabInfo.pr,
        latestTabUrl: latestTab.url,
        state,
        settings,
        ...(this.allowLocalhost !== undefined ? { allowLocalhost: this.allowLocalhost } : {}),
      });

      if (decision.action === 'abort') {
        continue;
      }

      if (decision.action === 'close') {
        const closed = await this.closeTabSafely(tabInfo.tabId, tabInfo.pr, resolvedTitle, tabInfo.url);
        if (closed) {
          closedCount += 1;
          closedTabsForNotification.push({ pr: tabInfo.pr, title: resolvedTitle });
          pendingClosures = pendingClosures.filter((p) => p.tabId !== tabInfo.tabId);
          continue;
        }
      }

      let isPending = false;
      if (decision.action === 'queue-confirmation') {
        isPending = true;
        if (!pendingClosures.some((p) => p.tabId === tabInfo.tabId && p.prKey === tabInfo.pr.key)) {
          pendingClosures.push({
            tabId: tabInfo.tabId,
            prKey: tabInfo.pr.key,
            repoFullName: tabInfo.pr.repoFullName,
            number: tabInfo.pr.number,
            title: resolvedTitle,
            url: tabInfo.url,
            detectedAt: this.now(),
          });
          await this.recordActivity({
            pr: tabInfo.pr,
            title: resolvedTitle,
            url: tabInfo.url,
            action: 'pending-confirmation',
          });
        }
      } else if (decision.action === 'keep-detected') {
        pendingClosures = pendingClosures.filter((p) => p.tabId !== tabInfo.tabId);
      }

      nextRecords.set(tabInfo.tabId, {
        tabId: tabInfo.tabId,
        windowId: tabInfo.windowId,
        url: tabInfo.url,
        pr: tabInfo.pr,
        title: resolvedTitle,
        state,
        excluded: false,
        pendingConfirmation: isPending,
        ...(inspection?.checkedAt !== undefined ? { lastCheckedAt: inspection.checkedAt } : {}),
        ...(inspection?.source ? { source: inspection.source } : {}),
        ...(inspection?.error ? { error: inspection.error } : {}),
      });
    }

    this.lastKnownTabRecords = nextRecords;
    await this.storage.setPendingClosures(pendingClosures);

    const summary: ScanSummary = {
      scannedAt: this.now(),
      openPrTabs: nextRecords.size + closedCount,
      mergedDetected,
      closedCount,
      pendingCount: pendingClosures.length,
      errorCount,
      trigger,
    };
    await this.storage.setLastScan(summary);

    await this.updateBadge(settings, nextRecords.size, pendingClosures.length);

    if (settings.notificationsEnabled && closedTabsForNotification.length > 0) {
      await this.sendClosedNotification(closedTabsForNotification);
    }

    return summary;
  }

  private async inspectTabPr(
    tabId: number,
    pr: PrIdentifier,
    options: { forceRefresh: boolean },
  ): Promise<PrInspectionResult> {
    const contentResponse = await this.tabs.inspectTabContent(tabId);

    if (contentResponse) {
      const contentPr = this.parseUrl(contentResponse.url);
      if (contentPr && contentPr.key === pr.key) {
        if (contentResponse.state === 'merged') {
          await this.storage.setCacheEntry({
            prKey: pr.key,
            state: 'merged',
            ...(contentResponse.title ? { title: contentResponse.title } : {}),
            checkedAt: this.now(),
            source: contentResponse.source,
          });
          return {
            pr,
            state: 'merged',
            ...(contentResponse.title ? { title: contentResponse.title } : {}),
            source: contentResponse.source,
            checkedAt: this.now(),
          };
        }

        if (contentResponse.state === 'closed') {
          await this.storage.setCacheEntry({
            prKey: pr.key,
            state: 'closed',
            ...(contentResponse.title ? { title: contentResponse.title } : {}),
            checkedAt: this.now(),
            source: contentResponse.source,
          });
          return {
            pr,
            state: 'closed',
            ...(contentResponse.title ? { title: contentResponse.title } : {}),
            source: contentResponse.source,
            checkedAt: this.now(),
          };
        }

        // If DOM says 'open', verify via GitHub client during periodic/manual scans
        // in case the PR was merged elsewhere while this tab sat open.
        if (contentResponse.state === 'open') {
          const clientCheck = await this.githubClient.checkPrState(pr, {
            forceRefresh: options.forceRefresh,
          });
          if (clientCheck.state !== 'unknown') {
            return clientCheck;
          }
          return {
            pr,
            state: 'open',
            ...(contentResponse.title ? { title: contentResponse.title } : {}),
            source: contentResponse.source,
            checkedAt: this.now(),
          };
        }
      }
    }

    // Content script unreachable (e.g., discarded tab) or DOM still loading/unknown
    return this.githubClient.checkPrState(pr, { forceRefresh: options.forceRefresh });
  }

  async handleContentStatePush(
    tabId: number,
    payload: { url: string; state: PrState; title?: string; source: PrDetectionSource },
  ): Promise<void> {
    const pr = this.parseUrl(payload.url);
    if (!pr) return;

    const settings = await this.storage.getSettings();
    const latestTab = await this.tabs.getTab(tabId);
    if (!latestTab) return;

    if (payload.state === 'merged' || payload.state === 'closed' || payload.state === 'open') {
      await this.storage.setCacheEntry({
        prKey: pr.key,
        state: payload.state,
        ...(payload.title ? { title: payload.title } : {}),
        checkedAt: this.now(),
        source: payload.source,
      });
    }

    const decision = evaluateTabDecision({
      pr,
      latestTabUrl: latestTab.url,
      state: payload.state,
      settings,
      ...(this.allowLocalhost !== undefined ? { allowLocalhost: this.allowLocalhost } : {}),
    });

    const resolvedTitle = payload.title ?? latestTab.title ?? `${pr.repoFullName} #${pr.number}`;

    if (decision.action === 'close') {
      const closed = await this.closeTabSafely(tabId, pr, resolvedTitle, payload.url);
      if (closed) {
        if (settings.notificationsEnabled) {
          await this.sendClosedNotification([{ pr, title: resolvedTitle }]);
        }
        await this.refreshBadgeFromStorage(settings);
      }
      return;
    }

    if (decision.action === 'queue-confirmation') {
      const pending = await this.storage.getPendingClosures();
      if (!pending.some((p) => p.tabId === tabId && p.prKey === pr.key)) {
        pending.push({
          tabId,
          prKey: pr.key,
          repoFullName: pr.repoFullName,
          number: pr.number,
          title: resolvedTitle,
          url: payload.url,
          detectedAt: this.now(),
        });
        await this.storage.setPendingClosures(pending);
        await this.recordActivity({
          pr,
          title: resolvedTitle,
          url: payload.url,
          action: 'pending-confirmation',
        });
        await this.refreshBadgeFromStorage(settings);
      }
      return;
    }

    if (decision.action === 'keep-detected') {
      await this.recordActivity({
        pr,
        title: resolvedTitle,
        url: payload.url,
        action: 'detected-merged',
        detail: 'Auto-close disabled',
      });
    } else if (decision.action === 'skip-excluded') {
      await this.recordActivity({
        pr,
        title: resolvedTitle,
        url: payload.url,
        action: 'skipped-excluded',
        detail: `Excluded repository: ${pr.repoFullName}`,
      });
    }
  }

  async confirmCloseTab(tabId: number): Promise<boolean> {
    const pending = await this.storage.getPendingClosures();
    const item = pending.find((p) => p.tabId === tabId);
    const tab = await this.tabs.getTab(tabId);
    if (!tab) {
      await this.storage.removePendingClosure(tabId);
      return false;
    }

    const pr = this.parseUrl(tab.url);
    if (!pr || (item && item.prKey !== pr.key)) {
      await this.storage.removePendingClosure(tabId);
      return false;
    }

    const closed = await this.closeTabSafely(
      tabId,
      pr,
      item?.title ?? tab.title ?? `${pr.repoFullName} #${pr.number}`,
      tab.url ?? item?.url ?? pr.canonicalUrl,
    );

    if (closed) {
      await this.storage.removePendingClosure(tabId);
      this.lastKnownTabRecords.delete(tabId);
      const settings = await this.storage.getSettings();
      await this.refreshBadgeFromStorage(settings);
    }
    return closed;
  }

  async confirmCloseAll(): Promise<number> {
    const pending = await this.storage.getPendingClosures();
    let closedCount = 0;
    for (const item of pending) {
      const ok = await this.confirmCloseTab(item.tabId);
      if (ok) closedCount += 1;
    }
    return closedCount;
  }

  async dismissPendingTab(tabId: number): Promise<void> {
    await this.storage.removePendingClosure(tabId);
    const existing = this.lastKnownTabRecords.get(tabId);
    if (existing) {
      this.lastKnownTabRecords.set(tabId, { ...existing, pendingConfirmation: false });
    }
    const settings = await this.storage.getSettings();
    await this.refreshBadgeFromStorage(settings);
  }

  async handleTabRemoved(tabId: number): Promise<void> {
    this.closingTabIds.delete(tabId);
    this.lastKnownTabRecords.delete(tabId);
    await this.storage.removePendingClosure(tabId);
    const settings = await this.storage.getSettings();
    await this.refreshBadgeFromStorage(settings);
  }

  async getSnapshot(): Promise<ExtensionSnapshot> {
    const [settings, activityLog, pendingClosures, lastScan, rateLimit, allTabs, cache] =
      await Promise.all([
        this.storage.getSettings(),
        this.storage.getActivityLog(),
        this.storage.getPendingClosures(),
        this.storage.getLastScan(),
        this.storage.getRateLimit(),
        this.tabs.queryAll(),
        this.storage.getAllCacheEntries(),
      ]);

    const pendingTabIds = new Set(pendingClosures.map((p) => p.tabId));
    const tabs: PrTabRecord[] = [];

    for (const tab of allTabs) {
      if (typeof tab.id !== 'number' || !tab.url) continue;
      const pr = this.parseUrl(tab.url);
      if (!pr) continue;

      const known = this.lastKnownTabRecords.get(tab.id);
      const cached = cache[pr.key];
      const excluded = isRepoExcluded(pr.repoFullName, settings.excludedRepos);

      const resolvedState: PrState = excluded
        ? 'unknown'
        : known && known.pr.key === pr.key
          ? known.state
          : cached?.state ?? 'unknown';

      const lastCheckedAt = known?.lastCheckedAt ?? cached?.checkedAt;
      const source = known?.source ?? cached?.source;
      const error = known?.error;

      tabs.push({
        tabId: tab.id,
        windowId: tab.windowId ?? 0,
        url: tab.url,
        pr,
        title: known?.title ?? cached?.title ?? tab.title ?? `${pr.repoFullName} #${pr.number}`,
        state: resolvedState,
        excluded,
        pendingConfirmation: pendingTabIds.has(tab.id),
        ...(lastCheckedAt !== undefined ? { lastCheckedAt } : {}),
        ...(source ? { source } : {}),
        ...(error ? { error } : {}),
      });
    }

    return {
      version: this.tabs.getVersion(),
      settings,
      tabs,
      pendingClosures,
      activityLog,
      lastScan,
      rateLimit,
      isScanning: this.activeScanPromise !== null,
    };
  }

  private async closeTabSafely(
    tabId: number,
    pr: PrIdentifier,
    title: string,
    url: string,
  ): Promise<boolean> {
    if (this.closingTabIds.has(tabId)) {
      return false;
    }

    this.closingTabIds.add(tabId);
    try {
      const latest = await this.tabs.getTab(tabId);
      if (!latest) return false;
      const latestPr = this.parseUrl(latest.url);
      if (!latestPr || latestPr.key !== pr.key) {
        return false;
      }

      const removed = await this.tabs.closeTab(tabId);
      if (removed) {
        this.lastKnownTabRecords.delete(tabId);
        await this.recordActivity({
          pr,
          title,
          url,
          action: 'closed',
        });
      }
      return removed;
    } finally {
      this.closingTabIds.delete(tabId);
    }
  }

  private async recordActivity(input: {
    pr: PrIdentifier;
    title: string;
    url: string;
    action: ActivityAction;
    detail?: string;
  }): Promise<void> {
    const entry: ActivityLogEntry = {
      id: `${this.now()}-${Math.random().toString(36).slice(2, 8)}`,
      prKey: input.pr.key,
      repoFullName: input.pr.repoFullName,
      number: input.pr.number,
      title: input.title,
      url: input.url,
      action: input.action,
      timestamp: this.now(),
      ...(input.detail ? { detail: input.detail } : {}),
    };
    await this.storage.appendActivity(entry);
  }

  private async sendClosedNotification(
    closedTabs: Array<{ pr: PrIdentifier; title: string }>,
  ): Promise<void> {
    if (closedTabs.length === 1 && closedTabs[0]) {
      const first = closedTabs[0];
      await this.tabs.notify({
        title: `PRune closed merged PR #${first.pr.number}`,
        message: `${first.pr.repoFullName}: ${first.title}`,
      });
      return;
    }

    await this.tabs.notify({
      title: `PRune closed ${closedTabs.length} merged PR tabs`,
      message: closedTabs.map((t) => `${t.pr.repoFullName}#${t.pr.number}`).slice(0, 4).join(', '),
    });
  }

  private async refreshBadgeFromStorage(settings: ExtensionSettings): Promise<void> {
    const [allTabs, pending] = await Promise.all([
      this.tabs.queryAll(),
      this.storage.getPendingClosures(),
    ]);
    let openPrCount = 0;
    for (const t of allTabs) {
      if (this.parseUrl(t.url)) openPrCount += 1;
    }
    await this.updateBadge(settings, openPrCount, pending.length);
  }

  async updateBadge(
    settings: ExtensionSettings,
    openPrCount: number,
    pendingCount: number,
  ): Promise<void> {
    if (pendingCount > 0) {
      await this.tabs.setBadge(String(pendingCount), BADGE_COLORS.pending);
      return;
    }
    if (!settings.autoCloseEnabled) {
      await this.tabs.setBadge(openPrCount > 0 ? String(openPrCount) : '', BADGE_COLORS.paused);
      return;
    }
    await this.tabs.setBadge(openPrCount > 0 ? String(openPrCount) : '', BADGE_COLORS.active);
  }
}
