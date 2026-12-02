import browser, { type Browser } from 'webextension-polyfill';
export { getTargetEngine, isTestMode, type BrowserEngine } from './env';

export function getBrowser(): Browser {
  return browser;
}

export function getExtensionVersion(): string {
  try {
    return browser.runtime.getManifest().version;
  } catch {
    return '1.0.0';
  }
}

export async function safeSendTabMessage<T>(tabId: number, message: unknown): Promise<T | null> {
  try {
    const response = (await browser.tabs.sendMessage(tabId, message)) as T;
    return response ?? null;
  } catch {
    return null;
  }
}

export async function safeGetTab(tabId: number): Promise<browser.Tabs.Tab | null> {
  try {
    return await browser.tabs.get(tabId);
  } catch {
    return null;
  }
}

export async function safeCloseTab(tabId: number): Promise<boolean> {
  try {
    await browser.tabs.remove(tabId);
    return true;
  } catch {
    return false;
  }
}

export async function safeCreateNotification(options: {
  id?: string;
  title: string;
  message: string;
}): Promise<void> {
  try {
    if (!browser.notifications?.create) return;
    const iconUrl = browser.runtime.getURL('icons/icon-128.png');
    await browser.notifications.create(options.id, {
      type: 'basic',
      iconUrl,
      title: options.title,
      message: options.message,
    });
  } catch {
    // Notifications may be disabled at OS/browser level; never fail tab management because of it.
  }
}

export async function safeSetBadge(text: string, color: string): Promise<void> {
  try {
    const actionApi = browser.action ?? (browser as unknown as { browserAction?: typeof browser.action }).browserAction;
    if (!actionApi) return;
    await actionApi.setBadgeText({ text });
    await actionApi.setBadgeBackgroundColor({ color });
  } catch {
    // Ignore badge errors on browsers/contexts without action badge support.
  }
}

export async function openOptionsPageSafe(): Promise<void> {
  try {
    await browser.runtime.openOptionsPage();
  } catch {
    const url = browser.runtime.getURL('options.html');
    await browser.tabs.create({ url });
  }
}
