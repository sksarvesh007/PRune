import { describe, expect, it } from 'vitest';
import { ExtensionStorage, type KeyValueStorage } from '../../src/core/storage';
import { DEFAULT_SETTINGS, LIMITS, STORAGE_KEYS } from '../../src/shared/constants';

export function createMemoryKv(): KeyValueStorage {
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

describe('ExtensionStorage', () => {
  it('returns default settings and falls back safely on corrupted storage', async () => {
    const kv = createMemoryKv();
    const storage = new ExtensionStorage(kv);

    expect(await storage.getSettings()).toEqual(DEFAULT_SETTINGS);

    await kv.set({
      [STORAGE_KEYS.settings]: { autoCloseEnabled: 'not-a-boolean', scanIntervalSeconds: -10 },
    });
    expect(await storage.getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('persists settings updates and deduplicates excluded repositories', async () => {
    const kv = createMemoryKv();
    const storage = new ExtensionStorage(kv);

    const updated = await storage.updateSettings({
      autoCloseEnabled: false,
      confirmBeforeClose: true,
      scanIntervalSeconds: 120,
      excludedRepos: ['https://github.com/Org/Repo', 'org/repo', 'other/*'],
    });

    expect(updated).toEqual({
      autoCloseEnabled: false,
      confirmBeforeClose: true,
      scanIntervalSeconds: 120,
      excludedRepos: ['org/repo', 'other/*'],
      notificationsEnabled: true,
    });

    expect(await storage.getSettings()).toEqual(updated);
  });

  it('caps activity log at maxActivityLogEntries', async () => {
    const kv = createMemoryKv();
    const storage = new ExtensionStorage(kv);

    for (let i = 1; i <= LIMITS.maxActivityLogEntries + 10; i++) {
      await storage.appendActivity({
        id: `entry-${i}`,
        prKey: `org/repo#${i}`,
        repoFullName: 'org/repo',
        number: i,
        title: `PR ${i}`,
        url: `https://github.com/org/repo/pull/${i}`,
        action: 'closed',
        timestamp: i,
      });
    }

    const log = await storage.getActivityLog();
    expect(log).toHaveLength(LIMITS.maxActivityLogEntries);
    expect(log[0]?.number).toBe(LIMITS.maxActivityLogEntries + 10);
  });
});
