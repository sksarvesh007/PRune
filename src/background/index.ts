import type { Runtime, Tabs } from 'webextension-polyfill';
import { GitHubPrClient } from '../core/github-client';
import { parseGitHubPrUrl } from '../core/pr-url';
import { ExtensionStorage } from '../core/storage';
import { TabManager } from '../core/tab-manager';
import { getBrowser, openOptionsPageSafe } from '../shared/browser';
import { ALARM_NAMES, LIMITS } from '../shared/constants';
import { RuntimeMessageSchema } from '../shared/schemas';

const browser = getBrowser();
const storage = new ExtensionStorage();
const githubClient = new GitHubPrClient({ storage });
const tabManager = new TabManager({ storage, githubClient });

async function syncPeriodicAlarm(): Promise<void> {
  try {
    const settings = await storage.getSettings();
    await browser.alarms.clear(ALARM_NAMES.periodicScan);

    if (!settings.autoCloseEnabled) {
      return;
    }

    const desiredMinutes = Math.max(
      LIMITS.minAlarmMinutesChromium,
      settings.scanIntervalSeconds / 60,
    );

    try {
      await browser.alarms.create(ALARM_NAMES.periodicScan, {
        delayInMinutes: desiredMinutes,
        periodInMinutes: desiredMinutes,
      });
    } catch {
      // Fallback for older Chromium variants enforcing a strict 1-minute alarm floor
      const safeMinutes = Math.max(1, Math.ceil(settings.scanIntervalSeconds / 60));
      await browser.alarms.create(ALARM_NAMES.periodicScan, {
        delayInMinutes: safeMinutes,
        periodInMinutes: safeMinutes,
      });
    }
  } catch {
    // Ignore alarm registration errors in restricted contexts
  }
}

async function handleStartupOrInstall(trigger: 'startup' | 'alarm'): Promise<void> {
  await syncPeriodicAlarm();
  await tabManager.scanAllTabs(trigger, { forceRefresh: false });
}

browser.runtime.onInstalled.addListener(() => {
  void handleStartupOrInstall('startup');
});

browser.runtime.onStartup.addListener(() => {
  void handleStartupOrInstall('startup');
});

browser.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAMES.periodicScan) {
    void tabManager.scanAllTabs('alarm', { forceRefresh: false });
  }
});

let tabUpdateDebounceTimer: ReturnType<typeof setTimeout> | null = null;

browser.tabs.onUpdated.addListener((_tabId: number, changeInfo: Tabs.OnUpdatedChangeInfoType, tab: Tabs.Tab) => {
  const url = changeInfo.url ?? tab.url;
  if (!url) return;

  const isPr = parseGitHubPrUrl(url) !== null;
  if (!isPr) return;

  if (changeInfo.status !== 'complete' && !changeInfo.url) {
    return;
  }

  if (tabUpdateDebounceTimer) {
    clearTimeout(tabUpdateDebounceTimer);
  }
  tabUpdateDebounceTimer = setTimeout(() => {
    tabUpdateDebounceTimer = null;
    void tabManager.scanAllTabs('tab-event', { forceRefresh: false });
  }, 250);
});

browser.tabs.onRemoved.addListener((tabId: number) => {
  void tabManager.handleTabRemoved(tabId);
});

browser.runtime.onMessage.addListener((rawMessage: unknown, sender: Runtime.MessageSender) => {
  const parsed = RuntimeMessageSchema.safeParse(rawMessage);
  if (!parsed.success) {
    return undefined;
  }

  const msg = parsed.data;

  switch (msg.type) {
    case 'GET_SNAPSHOT':
      return tabManager.getSnapshot();

    case 'TRIGGER_SCAN':
      return tabManager.scanAllTabs('manual', { forceRefresh: true }).then(async (summary) => ({
        summary,
        snapshot: await tabManager.getSnapshot(),
      }));

    case 'UPDATE_SETTINGS':
      return storage.updateSettings(msg.patch).then(async (settings) => {
        await syncPeriodicAlarm();
        await tabManager.scanAllTabs('tab-event', { forceRefresh: false });
        return { settings, snapshot: await tabManager.getSnapshot() };
      });

    case 'CONFIRM_CLOSE_TAB':
      return tabManager.confirmCloseTab(msg.tabId).then(async (closed) => ({
        closed,
        snapshot: await tabManager.getSnapshot(),
      }));

    case 'CONFIRM_CLOSE_ALL':
      return tabManager.confirmCloseAll().then(async (closedCount) => ({
        closedCount,
        snapshot: await tabManager.getSnapshot(),
      }));

    case 'DISMISS_PENDING_TAB':
      return tabManager.dismissPendingTab(msg.tabId).then(() => tabManager.getSnapshot());

    case 'CLEAR_ACTIVITY_LOG':
      return storage.clearActivityLog().then(() => tabManager.getSnapshot());

    case 'OPEN_OPTIONS':
      return openOptionsPageSafe().then(() => ({ ok: true }));

    case 'PR_STATE_CHANGED': {
      const tabId = sender.tab?.id;
      if (typeof tabId !== 'number') {
        return Promise.resolve({ ok: false });
      }
      return tabManager
        .handleContentStatePush(tabId, {
          url: msg.url,
          state: msg.state,
          source: msg.source,
          ...(msg.title ? { title: msg.title } : {}),
        })
        .then(() => ({ ok: true }));
    }

    case 'INSPECT_PR_TAB':
      return undefined;
  }
});

// Ensure periodic alarm exists whenever service worker wakes up
void syncPeriodicAlarm();
