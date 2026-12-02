import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, expect, test, type BrowserContext, type Worker } from '@playwright/test';
import { MockGitHubEnvironment } from './mock-github';

const CHROMIUM_EXT_PATH = path.resolve(process.cwd(), 'dist/chromium');

async function launchExtensionContext(userDataDir: string): Promise<{
  context: BrowserContext;
  extensionId: string;
  getServiceWorker: () => Promise<Worker>;
}> {
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    args: [
      `--disable-extensions-except=${CHROMIUM_EXT_PATH}`,
      `--load-extension=${CHROMIUM_EXT_PATH}`,
    ],
  });

  const getServiceWorker = async (): Promise<Worker> => {
    const existing = context.serviceWorkers()[0];
    if (existing) return existing;
    return context.waitForEvent('serviceworker');
  };

  const sw = await getServiceWorker();
  const extensionId = new URL(sw.url()).host;
  return { context, extensionId, getServiceWorker };
}

function makeTempProfileDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'prune-e2e-'));
}

test.describe('PRune Chromium Extension E2E', () => {
  test('auto-closes merged PR tabs (initial + SPA merge), keeps open, closed-unmerged, and unrelated tabs untouched', async () => {
    const userDataDir = makeTempProfileDir();
    const { context, extensionId } = await launchExtensionContext(userDataDir);
    const mock = new MockGitHubEnvironment();

    try {
      mock.setPr({ owner: 'acme', repo: 'web', number: 101, title: 'Already merged PR', state: 'merged' });
      mock.setPr({ owner: 'acme', repo: 'web', number: 102, title: 'Open PR', state: 'open' });
      mock.setPr({ owner: 'acme', repo: 'web', number: 103, title: 'Closed unmerged PR', state: 'closed' });
      mock.setPr({ owner: 'acme', repo: 'web', number: 104, title: 'Live SPA merge PR', state: 'open' });

      await mock.installRoutes(context);

      // Open unrelated GitHub tabs, open PR, closed-unmerged PR, and live-merge PR first
      const issuePage = await context.newPage();
      await issuePage.goto('https://github.com/acme/web/issues/50');

      const repoPage = await context.newPage();
      await repoPage.goto('https://github.com/acme/web');

      const discussionsPage = await context.newPage();
      await discussionsPage.goto('https://github.com/acme/web/discussions/12');

      const openPrPage = await context.newPage();
      await openPrPage.goto(mock.prUrl('acme', 'web', 102, '/files'));

      const closedUnmergedPage = await context.newPage();
      await closedUnmergedPage.goto(mock.prUrl('acme', 'web', 103, '/commits'));

      const spaMergePage = await context.newPage();
      await spaMergePage.goto(mock.prUrl('acme', 'web', 104));

      // Open an already-merged PR tab -> should auto-close
      const mergedPage = await context.newPage();
      const mergedClosedPromise = mergedPage.waitForEvent('close');
      await mergedPage.goto(mock.prUrl('acme', 'web', 101));
      await mergedClosedPromise;

      // Simulate user clicking Merge in SPA page -> content script detects DOM/JSON transition and closes tab
      const spaClosedPromise = spaMergePage.waitForEvent('close');
      await spaMergePage.click('#simulate-merge-btn');
      await spaClosedPromise;

      // Verify remaining tabs are untouched
      expect(issuePage.isClosed()).toBe(false);
      expect(repoPage.isClosed()).toBe(false);
      expect(discussionsPage.isClosed()).toBe(false);
      expect(openPrPage.isClosed()).toBe(false);
      expect(closedUnmergedPage.isClosed()).toBe(false);

      // Check popup metrics & activity log
      const popup = await context.newPage();
      await popup.goto(`chrome-extension://${extensionId}/popup.html`);
      await expect(popup.getByTestId('extension-status-pill')).toContainText('Active');
      await expect(popup.getByTestId('metric-open-prs')).toHaveText('2');
      await expect(popup.getByTestId('activity-list')).toContainText('acme/web#101');
      await expect(popup.getByTestId('activity-list')).toContainText('acme/web#104');
    } finally {
      await context.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  test('disabling auto-cleanup prevents tab closure, and manual scan + confirmation queue work end-to-end', async () => {
    const userDataDir = makeTempProfileDir();
    const { context, extensionId } = await launchExtensionContext(userDataDir);
    const mock = new MockGitHubEnvironment();

    try {
      mock.setPr({ owner: 'acme', repo: 'api', number: 201, title: 'Merged while paused', state: 'merged' });
      mock.setPr({ owner: 'acme', repo: 'api', number: 202, title: 'Merged second PR', state: 'merged' });
      await mock.installRoutes(context);

      // Disable auto-cleanup via popup first
      const popup = await context.newPage();
      await popup.goto(`chrome-extension://${extensionId}/popup.html`);
      await popup.getByTestId('quick-auto-close-toggle').click();
      await expect(popup.getByTestId('auto-close-status-text')).toContainText('Disabled');
      await expect(popup.getByTestId('extension-status-pill')).toContainText('Paused');

      // Open two merged PRs while auto-close is disabled -> must NOT close
      const pr1 = await context.newPage();
      await pr1.goto(mock.prUrl('acme', 'api', 201));
      const pr2 = await context.newPage();
      await pr2.goto(mock.prUrl('acme', 'api', 202));

      await popup.bringToFront();
      await popup.getByTestId('scan-now-btn').click();
      await expect(popup.getByTestId('metric-open-prs')).toHaveText('2');
      await expect(popup.getByTestId('metric-merged-prs')).toHaveText('2');
      expect(pr1.isClosed()).toBe(false);
      expect(pr2.isClosed()).toBe(false);

      // Enable confirm-before-close + re-enable auto-close
      await popup.getByTestId('tab-settings').click();
      await popup.getByTestId('setting-confirm-close').click();
      await popup.getByTestId('setting-auto-close').click();
      await popup.getByTestId('tab-overview').click();

      await popup.getByTestId('scan-now-btn').click();
      await expect(popup.getByTestId('pending-closures-card')).toBeVisible();
      expect(pr1.isClosed()).toBe(false);
      expect(pr2.isClosed()).toBe(false);

      // Confirm closing PR #201 only, keep PR #202
      const pr1Closed = pr1.waitForEvent('close');
      await popup.getByTestId('confirm-close-201').click();
      await pr1Closed;
      expect(pr2.isClosed()).toBe(false);

      await popup.getByTestId('dismiss-pending-202').click();
      await expect(popup.getByTestId('pending-closures-card')).toBeHidden();
      expect(pr2.isClosed()).toBe(false);

      // Turn off confirmation mode (keep auto-close paused first so we can test manual scan explicitly)
      await popup.getByTestId('tab-settings').click();
      await popup.getByTestId('setting-auto-close').click();
      await popup.getByTestId('setting-confirm-close').click();

      // Now open a 3rd PR that starts open, then merges remotely on mock GitHub API
      mock.setPr({ owner: 'acme', repo: 'api', number: 203, title: 'Remotely merged PR', state: 'open' });
      const pr3 = await context.newPage();
      await pr3.goto(mock.prUrl('acme', 'api', 203));

      await popup.bringToFront();
      await popup.getByTestId('setting-auto-close').click();
      await popup.getByTestId('tab-overview').click();

      // Re-open or keep pr3 open, flip backend state to merged, and trigger manual scan
      mock.setPr({ owner: 'acme', repo: 'api', number: 203, title: 'Remotely merged PR', state: 'merged' });
      const pr3Closed = pr3.waitForEvent('close');
      await popup.getByTestId('scan-now-btn').click();
      await pr3Closed;
    } finally {
      await context.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  test('respects repository exclusions and closes multiple merged PRs simultaneously', async () => {
    const userDataDir = makeTempProfileDir();
    const { context, extensionId } = await launchExtensionContext(userDataDir);
    const mock = new MockGitHubEnvironment();

    try {
      mock.setPr({ owner: 'protected-org', repo: 'core', number: 1, title: 'Excluded PR', state: 'merged' });
      mock.setPr({ owner: 'acme', repo: 'svc-a', number: 10, title: 'Merged A', state: 'merged' });
      mock.setPr({ owner: 'acme', repo: 'svc-b', number: 20, title: 'Merged B', state: 'merged' });
      await mock.installRoutes(context);

      // Pause auto-close temporarily, add exclusion, open all 3, then re-enable and scan
      const popup = await context.newPage();
      await popup.goto(`chrome-extension://${extensionId}/popup.html`);
      await popup.getByTestId('quick-auto-close-toggle').click();

      await popup.getByTestId('tab-settings').click();
      await popup.getByTestId('exclude-repo-input').fill('protected-org/*');
      await popup.getByTestId('exclude-repo-add-btn').click();
      await expect(popup.getByTestId('excluded-repo-list')).toContainText('protected-org/*');

      const excludedPr = await context.newPage();
      await excludedPr.goto(mock.prUrl('protected-org', 'core', 1));
      const mergedA = await context.newPage();
      await mergedA.goto(mock.prUrl('acme', 'svc-a', 10));
      const mergedB = await context.newPage();
      await mergedB.goto(mock.prUrl('acme', 'svc-b', 20));

      await popup.bringToFront();
      const closedA = mergedA.waitForEvent('close');
      const closedB = mergedB.waitForEvent('close');
      await popup.getByTestId('setting-auto-close').click();
      await Promise.all([closedA, closedB]);

      expect(excludedPr.isClosed()).toBe(false);
    } finally {
      await context.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  test('never closes tabs on network/API failures and persists settings across browser & service worker restarts', async () => {
    const userDataDir = makeTempProfileDir();
    const mock = new MockGitHubEnvironment();
    mock.setPr({ owner: 'acme', repo: 'flaky', number: 500, title: 'Network failing PR', state: 'network-error' });
    mock.setPr({ owner: 'acme', repo: 'flaky', number: 501, title: 'API 500 PR', state: 'api-500' });
    mock.setPr({ owner: 'acme', repo: 'good', number: 700, title: 'Merged after restart', state: 'merged' });

    // Session 1: configure settings, verify network failures never close tabs, test SW restart
    {
      const { context, extensionId, getServiceWorker } = await launchExtensionContext(userDataDir);
      try {
        await mock.installRoutes(context);

        const errPage1 = await context.newPage();
        await errPage1.goto(mock.prUrl('acme', 'flaky', 500));
        const errPage2 = await context.newPage();
        await errPage2.goto(mock.prUrl('acme', 'flaky', 501));

        const popup = await context.newPage();
        await popup.goto(`chrome-extension://${extensionId}/popup.html`);
        await popup.getByTestId('scan-now-btn').click();

        expect(errPage1.isClosed()).toBe(false);
        expect(errPage2.isClosed()).toBe(false);

        // Configure persistent settings via popup UI
        await popup.getByTestId('tab-settings').click();
        await popup.getByTestId('setting-interval').selectOption('120');
        await popup.getByTestId('setting-notifications').click();
        await popup.getByTestId('exclude-repo-input').fill('keep-org/important');
        await popup.getByTestId('exclude-repo-add-btn').click();
        await expect(popup.getByTestId('excluded-repo-list')).toContainText('keep-org/important');

        // Terminate the MV3 background service worker and verify extension wakes up & works!
        await getServiceWorker();
        const cdp = await context.newCDPSession(popup);
        await cdp.send('ServiceWorker.enable');
        await cdp.send('ServiceWorker.stopAllWorkers');
        await cdp.detach();

        // Trigger popup scan again (wakes service worker cleanly)
        await popup.getByTestId('tab-overview').click();
        await popup.getByTestId('scan-now-btn').click();
        await getServiceWorker();
        await expect(popup.getByTestId('metric-open-prs')).toHaveText('2');
        expect(errPage1.isClosed()).toBe(false);
        expect(errPage2.isClosed()).toBe(false);
      } finally {
        await context.close();
      }
    }

    // Session 2: relaunch persistent browser context (browser reload) and verify settings persisted!
    {
      const { context, extensionId } = await launchExtensionContext(userDataDir);
      try {
        await mock.installRoutes(context);

        const optionsPage = await context.newPage();
        await optionsPage.goto(`chrome-extension://${extensionId}/options.html`);
        await expect(optionsPage.getByTestId('setting-interval')).toHaveValue('120');
        await expect(optionsPage.getByTestId('setting-notifications')).toHaveAttribute('aria-checked', 'false');
        await expect(optionsPage.getByTestId('excluded-repo-list')).toContainText('keep-org/important');

        // Also verify extension still closes a merged PR after browser restart
        const mergedAfterRestart = await context.newPage();
        const closed = mergedAfterRestart.waitForEvent('close');
        await mergedAfterRestart.goto(mock.prUrl('acme', 'good', 700));
        await closed;
      } finally {
        await context.close();
        fs.rmSync(userDataDir, { recursive: true, force: true });
      }
    }
  });
});
