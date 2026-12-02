import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockBrowser = {
  runtime: {
    getManifest: vi.fn(() => ({ version: '1.0.0' })),
    getURL: vi.fn((p: string) => `chrome-extension://test/${p}`),
    openOptionsPage: vi.fn(),
  },
  tabs: {
    sendMessage: vi.fn(),
    get: vi.fn(),
    remove: vi.fn(),
    create: vi.fn(),
  },
  notifications: {
    create: vi.fn(),
  },
  action: {
    setBadgeText: vi.fn(),
    setBadgeBackgroundColor: vi.fn(),
  },
};

vi.mock('webextension-polyfill', () => ({
  default: mockBrowser,
}));

describe('browser compatibility helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('handles tab errors gracefully without throwing', async () => {
    const compat = await import('../../src/shared/browser');

    mockBrowser.tabs.sendMessage.mockRejectedValueOnce(new Error('Receiving end does not exist'));
    expect(await compat.safeSendTabMessage(1, { type: 'INSPECT_PR_TAB' })).toBeNull();

    mockBrowser.tabs.get.mockRejectedValueOnce(new Error('No tab with id'));
    expect(await compat.safeGetTab(999)).toBeNull();

    mockBrowser.tabs.remove.mockRejectedValueOnce(new Error('Tab already closed'));
    expect(await compat.safeCloseTab(999)).toBe(false);

    mockBrowser.tabs.remove.mockResolvedValueOnce(undefined);
    expect(await compat.safeCloseTab(2)).toBe(true);
  });

  it('falls back to tabs.create when openOptionsPage throws', async () => {
    const compat = await import('../../src/shared/browser');
    mockBrowser.runtime.openOptionsPage.mockRejectedValueOnce(new Error('Not supported'));
    mockBrowser.tabs.create.mockResolvedValueOnce({});

    await compat.openOptionsPageSafe();
    expect(mockBrowser.tabs.create).toHaveBeenCalledWith({
      url: 'chrome-extension://test/options.html',
    });
  });

  it('handles notification and badge errors silently', async () => {
    const compat = await import('../../src/shared/browser');
    mockBrowser.notifications.create.mockRejectedValueOnce(new Error('Blocked'));
    mockBrowser.action.setBadgeText.mockRejectedValueOnce(new Error('No badge'));

    await expect(
      compat.safeCreateNotification({ title: 'PRune', message: 'Closed' }),
    ).resolves.toBeUndefined();
    await expect(compat.safeSetBadge('1', '#10b981')).resolves.toBeUndefined();
  });
});
