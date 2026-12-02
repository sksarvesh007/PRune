import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, firefox, test, type BrowserContext } from '@playwright/test';
import { getFreePort, installFirefoxTempAddon } from './firefox-rdp';
import { MockGitHubEnvironment } from './mock-github';

const FIREFOX_EXT_PATH = path.resolve(process.cwd(), 'dist/firefox');
const FIREFOX_ADDON_ID = 'prune@sksarvesh007.dev';

async function launchFirefoxWithExtension(userDataDir: string): Promise<{
  context: BrowserContext;
  extensionBaseUrl: string;
}> {
  const rdpPort = await getFreePort();
  const context = await firefox.launchPersistentContext(userDataDir, {
    headless: true,
    args: ['-start-debugger-server', String(rdpPort)],
    firefoxUserPrefs: {
      'devtools.debugger.remote-enabled': true,
      'devtools.debugger.prompt-connection': false,
      'xpinstall.signatures.required': false,
    },
  });

  const { extensionBaseUrl } = await installFirefoxTempAddon(
    rdpPort,
    FIREFOX_EXT_PATH,
    FIREFOX_ADDON_ID,
  );

  // Brief settle for background event page & content script registration
  await new Promise((r) => setTimeout(r, 300));
  return { context, extensionBaseUrl };
}

function makeTempProfileDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'prune-ff-e2e-'));
}

test.describe('PRune Firefox Extension E2E', () => {
  test('auto-closes merged PR tabs (initial, SPA merge, and multiple simultaneous) while preserving open, closed-unmerged, API-error, and unrelated tabs', async () => {
    const userDataDir = makeTempProfileDir();
    const { context, extensionBaseUrl } = await launchFirefoxWithExtension(userDataDir);
    const mock = new MockGitHubEnvironment();

    try {
      expect(extensionBaseUrl).toMatch(/^moz-extension:\/\//);

      mock.setPr({ owner: 'acme', repo: 'ff-app', number: 11, title: 'FF Merged PR 1', state: 'merged' });
      mock.setPr({ owner: 'acme', repo: 'ff-app', number: 12, title: 'FF Open PR', state: 'open' });
      mock.setPr({ owner: 'acme', repo: 'ff-app', number: 13, title: 'FF Closed Unmerged', state: 'closed' });
      mock.setPr({ owner: 'acme', repo: 'ff-app', number: 14, title: 'FF SPA Merge PR', state: 'open' });
      mock.setPr({ owner: 'acme', repo: 'ff-app', number: 15, title: 'FF Merged PR 2', state: 'merged' });
      mock.setPr({ owner: 'acme', repo: 'ff-app', number: 16, title: 'FF API 500 PR', state: 'api-500' });
      mock.setPr({ owner: 'private-org', repo: 'vault', number: 21, title: 'FF Private Merged PR', state: 'private-merged' });
      await mock.installRoutes(context);

      const issuePage = await context.newPage();
      await issuePage.goto('https://github.com/acme/ff-app/issues/1');

      const openPage = await context.newPage();
      await openPage.goto(mock.prUrl('acme', 'ff-app', 12, '/files'));

      const closedPage = await context.newPage();
      await closedPage.goto(mock.prUrl('acme', 'ff-app', 13, '/commits'));

      const errorPage = await context.newPage();
      await errorPage.goto(mock.prUrl('acme', 'ff-app', 16));

      const spaMergePage = await context.newPage();
      await spaMergePage.goto(mock.prUrl('acme', 'ff-app', 14));

      // Open two merged PRs + one private merged PR simultaneously -> all three should close automatically
      const mergedPage1 = await context.newPage();
      const mergedPage2 = await context.newPage();
      const privateMergedPage = await context.newPage();
      const closed1 = mergedPage1.waitForEvent('close');
      const closed2 = mergedPage2.waitForEvent('close');
      const closedPrivate = privateMergedPage.waitForEvent('close');
      await Promise.all([
        mergedPage1.goto(mock.prUrl('acme', 'ff-app', 11)),
        mergedPage2.goto(mock.prUrl('acme', 'ff-app', 15, '/checks')),
        privateMergedPage.goto(mock.prUrl('private-org', 'vault', 21)),
      ]);
      await Promise.all([closed1, closed2, closedPrivate]);

      // Trigger live SPA merge -> content script detects transition and closes tab
      const spaClosed = spaMergePage.waitForEvent('close');
      await spaMergePage.click('#simulate-merge-btn');
      await spaClosed;

      // Verify non-merged tabs remain untouched
      expect(issuePage.isClosed()).toBe(false);
      expect(openPage.isClosed()).toBe(false);
      expect(closedPage.isClosed()).toBe(false);
      expect(errorPage.isClosed()).toBe(false);
    } finally {
      await context.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });
});
