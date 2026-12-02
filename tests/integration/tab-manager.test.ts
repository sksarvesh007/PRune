import { describe, expect, it, vi } from 'vitest';
import { GitHubPrClient } from '../../src/core/github-client';
import { ExtensionStorage, type KeyValueStorage } from '../../src/core/storage';
import { type BrowserTabsAdapter, TabManager } from '../../src/core/tab-manager';
import type { ContentInspectionResponse } from '../../src/shared/types';

function resolveFetchUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function createMemoryKv(): KeyValueStorage {
  const store = new Map<string, unknown>();
  return {
    get(keys) {
      const keyList = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of keyList) {
        if (store.has(k)) out[k] = store.get(k);
      }
      return Promise.resolve(out);
    },
    set(items) {
      for (const [k, v] of Object.entries(items)) {
        store.set(k, structuredClone(v));
      }
      return Promise.resolve();
    },
    remove(keys) {
      const keyList = Array.isArray(keys) ? keys : [keys];
      for (const k of keyList) {
        store.delete(k);
      }
      return Promise.resolve();
    },
  };
}

interface FakeTab {
  id: number;
  windowId: number;
  url: string;
  title: string;
  contentResponse: ContentInspectionResponse | null;
}

function createHarness(initialTabs: FakeTab[], fetchImpl: typeof fetch) {
  const tabs = new Map<number, FakeTab>(initialTabs.map((t) => [t.id, { ...t }]));
  const closedTabIds: number[] = [];
  const notifications: Array<{ title: string; message: string }> = [];
  const badgeUpdates: Array<{ text: string; color: string }> = [];

  const kv = createMemoryKv();
  const storage = new ExtensionStorage(kv);
  const githubClient = new GitHubPrClient({
    storage,
    fetchImpl,
    timeoutMs: 100,
  });

  const tabsAdapter: BrowserTabsAdapter = {
    queryAll() {
      return Promise.resolve(
        [...tabs.values()].map((t) => ({
          id: t.id,
          windowId: t.windowId,
          url: t.url,
          title: t.title,
        })),
      );
    },
    getTab(tabId) {
      const t = tabs.get(tabId);
      return Promise.resolve(t ? { id: t.id, windowId: t.windowId, url: t.url, title: t.title } : null);
    },
    closeTab(tabId) {
      if (!tabs.has(tabId)) return Promise.resolve(false);
      tabs.delete(tabId);
      closedTabIds.push(tabId);
      return Promise.resolve(true);
    },
    inspectTabContent(tabId) {
      return Promise.resolve(tabs.get(tabId)?.contentResponse ?? null);
    },
    notify(opts) {
      notifications.push({ title: opts.title, message: opts.message });
      return Promise.resolve();
    },
    setBadge(text, color) {
      badgeUpdates.push({ text, color });
      return Promise.resolve();
    },
    getVersion() {
      return '1.0.0';
    },
  };

  const manager = new TabManager({ storage, githubClient, tabsAdapter });

  return {
    tabs,
    closedTabIds,
    notifications,
    badgeUpdates,
    storage,
    githubClient,
    manager,
  };
}

describe('TabManager + GitHubPrClient integration', () => {
  it('closes only merged PR tabs across subroutes and keeps open, closed-unmerged, and unrelated tabs', async () => {
    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = resolveFetchUrl(input);
      if (url.endsWith('/pulls/10')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ number: 10, state: 'closed', merged: true, merged_at: '2026-12-01T00:00:00Z', title: 'Merged feature' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (url.endsWith('/pulls/11')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ number: 11, state: 'open', merged: false, merged_at: null, title: 'Open feature' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (url.endsWith('/pulls/12')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ number: 12, state: 'closed', merged: false, merged_at: null, title: 'Closed unmerged' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(new Response('Not found', { status: 404 }));
    });

    const harness = createHarness(
      [
        {
          id: 1,
          windowId: 1,
          url: 'https://github.com/acme/web/pull/10/files',
          title: 'Merged feature',
          contentResponse: {
            url: 'https://github.com/acme/web/pull/10/files',
            state: 'merged',
            title: 'Merged feature',
            source: 'content-embedded-json',
          },
        },
        {
          id: 2,
          windowId: 1,
          url: 'https://github.com/acme/web/pull/11/commits',
          title: 'Open feature',
          contentResponse: {
            url: 'https://github.com/acme/web/pull/11/commits',
            state: 'open',
            title: 'Open feature',
            source: 'content-dom-badge',
          },
        },
        {
          id: 3,
          windowId: 1,
          url: 'https://github.com/acme/web/pull/12/checks',
          title: 'Closed unmerged',
          contentResponse: {
            url: 'https://github.com/acme/web/pull/12/checks',
            state: 'closed',
            title: 'Closed unmerged',
            source: 'content-dom-badge',
          },
        },
        {
          id: 4,
          windowId: 1,
          url: 'https://github.com/acme/web/issues/10',
          title: 'Issue 10',
          contentResponse: null,
        },
        {
          id: 5,
          windowId: 1,
          url: 'https://example.com',
          title: 'Example',
          contentResponse: null,
        },
      ],
      fetchMock,
    );

    const summary = await harness.manager.scanAllTabs('manual');
    expect(summary.closedCount).toBe(1);
    expect(summary.mergedDetected).toBe(1);
    expect(harness.closedTabIds).toEqual([1]);
    expect([...harness.tabs.keys()]).toEqual([2, 3, 4, 5]);
    expect(harness.notifications).toHaveLength(1);
  });

  it('handles private repos via same-origin HTML fallback when API returns 404', async () => {
    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = resolveFetchUrl(input);
      if (url.startsWith('https://api.github.com/')) {
        return Promise.resolve(new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 }));
      }
      if (url === 'https://github.com/private-org/secret/pull/77') {
        return Promise.resolve(
          new Response(
            `<html><head><title>Secret fix · Pull Request #77</title></head><body><span class="State State--merged">Merged</span></body></html>`,
            { status: 200, headers: { 'Content-Type': 'text/html' } },
          ),
        );
      }
      return Promise.resolve(new Response('Not found', { status: 404 }));
    });

    const harness = createHarness(
      [
        {
          id: 10,
          windowId: 1,
          url: 'https://github.com/private-org/secret/pull/77',
          title: 'Secret fix',
          contentResponse: null, // simulates discarded tab
        },
      ],
      fetchMock,
    );

    const summary = await harness.manager.scanAllTabs('manual');
    expect(summary.closedCount).toBe(1);
    expect(harness.closedTabIds).toEqual([10]);
  });

  it('never closes tabs on API errors, network failures, timeouts, or rate limits', async () => {
    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = resolveFetchUrl(input);
      if (url.includes('/pulls/1')) {
        return Promise.reject(new Error('Network unreachable'));
      }
      if (url.includes('/pulls/2')) {
        return Promise.resolve(
          new Response('rate limited', {
            status: 403,
            headers: { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + 120) },
          }),
        );
      }
      // Simulate slow/hanging request that hits AbortController timeout
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    });

    const harness = createHarness(
      [
        { id: 1, windowId: 1, url: 'https://github.com/org/repo/pull/1', title: 'PR 1', contentResponse: null },
        { id: 2, windowId: 1, url: 'https://github.com/org/repo/pull/2', title: 'PR 2', contentResponse: null },
        { id: 3, windowId: 1, url: 'https://github.com/org/repo/pull/3', title: 'PR 3', contentResponse: null },
      ],
      fetchMock,
    );

    const summary = await harness.manager.scanAllTabs('manual');
    expect(summary.closedCount).toBe(0);
    expect(harness.closedTabIds).toEqual([]);
    expect(harness.tabs.size).toBe(3);
  });

  it('aborts closure if tab navigates away during async detection', async () => {
    let harnessRef: ReturnType<typeof createHarness> | null = null;

    const fetchMock = vi.fn<typeof fetch>(() => {
      // Simulate user navigating tab 1 away to an issue while GitHub API fetch is in flight
      const tab = harnessRef?.tabs.get(1);
      if (tab) {
        tab.url = 'https://github.com/org/repo/issues/55';
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({ number: 55, state: 'closed', merged: true, merged_at: '2026-12-01T00:00:00Z' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });

    harnessRef = createHarness(
      [
        {
          id: 1,
          windowId: 1,
          url: 'https://github.com/org/repo/pull/55',
          title: 'PR 55',
          contentResponse: {
            url: 'https://github.com/org/repo/pull/55',
            state: 'open',
            source: 'content-dom-badge',
          },
        },
      ],
      fetchMock,
    );

    const summary = await harnessRef.manager.scanAllTabs('manual');
    expect(summary.closedCount).toBe(0);
    expect(harnessRef.closedTabIds).toEqual([]);
    expect(harnessRef.tabs.has(1)).toBe(true);
  });

  it('coalesces duplicate concurrent scan requests and handles multiple tabs of the same PR', async () => {
    let apiCalls = 0;
    const fetchMock = vi.fn<typeof fetch>(async () => {
      apiCalls += 1;
      await new Promise((r) => setTimeout(r, 15));
      return new Response(
        JSON.stringify({ number: 9, state: 'closed', merged: true, merged_at: '2026-12-01T00:00:00Z', title: 'Shared PR' }),
        { status: 200, headers: { 'Content-Type': 'application/json', ETag: '"etag-9"' } },
      );
    });

    const harness = createHarness(
      [
        { id: 1, windowId: 1, url: 'https://github.com/org/repo/pull/9', title: 'PR 9', contentResponse: null },
        { id: 2, windowId: 1, url: 'https://github.com/org/repo/pull/9/files', title: 'PR 9 files', contentResponse: null },
      ],
      fetchMock,
    );

    const [s1, s2] = await Promise.all([
      harness.manager.scanAllTabs('manual'),
      harness.manager.scanAllTabs('manual'),
    ]);

    expect(s1).toEqual(s2);
    expect(apiCalls).toBe(1);
    expect(harness.closedTabIds).toEqual([1, 2]);
  });

  it('queues merged PRs when confirmBeforeClose is enabled and closes on confirmation', async () => {
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({ number: 33, state: 'closed', merged: true, merged_at: '2026-12-01T00:00:00Z', title: 'Needs confirm' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const harness = createHarness(
      [
        {
          id: 7,
          windowId: 1,
          url: 'https://github.com/org/repo/pull/33',
          title: 'Needs confirm',
          contentResponse: {
            url: 'https://github.com/org/repo/pull/33',
            state: 'merged',
            title: 'Needs confirm',
            source: 'content-embedded-json',
          },
        },
      ],
      fetchMock,
    );

    await harness.storage.updateSettings({ confirmBeforeClose: true });
    const summary = await harness.manager.scanAllTabs('manual');

    expect(summary.closedCount).toBe(0);
    expect(summary.pendingCount).toBe(1);
    expect(harness.tabs.has(7)).toBe(true);

    const closed = await harness.manager.confirmCloseTab(7);
    expect(closed).toBe(true);
    expect(harness.closedTabIds).toEqual([7]);
    expect(await harness.storage.getPendingClosures()).toEqual([]);
  });
});
