import { useCallback, useEffect, useState } from 'react';
import { getBrowser } from '../../shared/browser';
import type { ExtensionSettings, ExtensionSnapshot, RuntimeMessage } from '../../shared/types';

export function useExtensionState() {
  const [snapshot, setSnapshot] = useState<ExtensionSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendMessage = useCallback(async <T,>(message: RuntimeMessage): Promise<T> => {
    const browser = getBrowser();
    const response: unknown = await browser.runtime.sendMessage(message);
    return response as T;
  }, []);

  const refresh = useCallback(async () => {
    try {
      const next = await sendMessage<ExtensionSnapshot>({ type: 'GET_SNAPSHOT' });
      setSnapshot(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach PRune background service');
    } finally {
      setLoading(false);
    }
  }, [sendMessage]);

  useEffect(() => {
    void refresh();

    const browser = getBrowser();
    const handleStorageChange = () => {
      void refresh();
    };

    browser.storage.onChanged.addListener(handleStorageChange);
    return () => {
      browser.storage.onChanged.removeListener(handleStorageChange);
    };
  }, [refresh]);

  const triggerScan = useCallback(async () => {
    setScanning(true);
    try {
      const result = await sendMessage<{ snapshot: ExtensionSnapshot }>({ type: 'TRIGGER_SCAN' });
      setSnapshot(result.snapshot);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scan failed');
    } finally {
      setScanning(false);
    }
  }, [sendMessage]);

  const updateSettings = useCallback(
    async (patch: Partial<ExtensionSettings>) => {
      const result = await sendMessage<{ snapshot: ExtensionSnapshot }>({
        type: 'UPDATE_SETTINGS',
        patch,
      });
      setSnapshot(result.snapshot);
    },
    [sendMessage],
  );

  const confirmCloseTab = useCallback(
    async (tabId: number) => {
      const result = await sendMessage<{ snapshot: ExtensionSnapshot }>({
        type: 'CONFIRM_CLOSE_TAB',
        tabId,
      });
      setSnapshot(result.snapshot);
    },
    [sendMessage],
  );

  const confirmCloseAll = useCallback(async () => {
    const result = await sendMessage<{ snapshot: ExtensionSnapshot }>({
      type: 'CONFIRM_CLOSE_ALL',
    });
    setSnapshot(result.snapshot);
  }, [sendMessage]);

  const dismissPendingTab = useCallback(
    async (tabId: number) => {
      const next = await sendMessage<ExtensionSnapshot>({
        type: 'DISMISS_PENDING_TAB',
        tabId,
      });
      setSnapshot(next);
    },
    [sendMessage],
  );

  const clearActivityLog = useCallback(async () => {
    const next = await sendMessage<ExtensionSnapshot>({ type: 'CLEAR_ACTIVITY_LOG' });
    setSnapshot(next);
  }, [sendMessage]);

  const openOptions = useCallback(async () => {
    await sendMessage({ type: 'OPEN_OPTIONS' });
  }, [sendMessage]);

  return {
    snapshot,
    loading,
    scanning,
    error,
    refresh,
    triggerScan,
    updateSettings,
    confirmCloseTab,
    confirmCloseAll,
    dismissPendingTab,
    clearActivityLog,
    openOptions,
  };
}
