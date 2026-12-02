import { vi } from 'vitest';

// Provide a minimal WebExtension runtime stub so modules importing src/shared/browser
// can load cleanly in Vitest without triggering webextension-polyfill's environment guard.
if (typeof (globalThis as Record<string, unknown>).chrome === 'undefined') {
  (globalThis as Record<string, unknown>).chrome = {
    runtime: {
      id: 'prune-vitest-extension',
      getManifest: () => ({ version: '1.0.0' }),
      getURL: (p: string) => `chrome-extension://prune-vitest-extension/${p}`,
      sendMessage: vi.fn(),
      onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
    },
    storage: {
      local: {
        get: vi.fn(() => Promise.resolve({})),
        set: vi.fn(() => Promise.resolve(undefined)),
        remove: vi.fn(() => Promise.resolve(undefined)),
      },
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
    tabs: {
      query: vi.fn(() => Promise.resolve([])),
      get: vi.fn(() => Promise.resolve(null)),
      remove: vi.fn(() => Promise.resolve(undefined)),
      sendMessage: vi.fn(() => Promise.resolve(null)),
    },
    alarms: {
      create: vi.fn(() => Promise.resolve(undefined)),
      clear: vi.fn(() => Promise.resolve(true)),
      onAlarm: { addListener: vi.fn() },
    },
    notifications: {
      create: vi.fn(() => Promise.resolve('')),
    },
    action: {
      setBadgeText: vi.fn(() => Promise.resolve(undefined)),
      setBadgeBackgroundColor: vi.fn(() => Promise.resolve(undefined)),
    },
  };
}
