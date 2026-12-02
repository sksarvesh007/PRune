import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { MockGitHubEnvironment } from '../tests/e2e/mock-github.ts';

const rootDir = process.cwd();
const storeDir = path.join(rootDir, 'store');
const extDir = path.join(rootDir, 'dist/chromium');

async function run() {
  fs.mkdirSync(storeDir, { recursive: true });
  fs.copyFileSync(path.join(extDir, 'icons/icon-128.png'), path.join(storeDir, 'icon-128.png'));

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-store-assets-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    colorScheme: 'dark',
    args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
  });

  try {
    const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const extensionId = new URL(sw.url()).host;

    const mock = new MockGitHubEnvironment();
    mock.setPr({ owner: 'vercel', repo: 'next.js', number: 74812, title: 'fix(router): stabilize prefetch cache', state: 'merged' });
    mock.setPr({ owner: 'facebook', repo: 'react', number: 31904, title: 'feat(scheduler): refine lane priority', state: 'open' });
    mock.setPr({ owner: 'tailwindlabs', repo: 'tailwindcss', number: 15280, title: 'docs: clarify container query variants', state: 'closed' });
    await mock.installRoutes(context);

    const openPr = await context.newPage();
    await openPr.goto(mock.prUrl('facebook', 'react', 31904, '/files'));

    const closedPr = await context.newPage();
    await closedPr.goto(mock.prUrl('tailwindlabs', 'tailwindcss', 15280));

    const mergedPr = await context.newPage();
    const mergedClosed = mergedPr.waitForEvent('close');
    await mergedPr.goto(mock.prUrl('vercel', 'next.js', 74812));
    await mergedClosed;

    // 1. Capture real popup screenshot directly from the loaded extension
    const popupPage = await context.newPage();
    await popupPage.setViewportSize({ width: 380, height: 610 });
    await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);
    await popupPage.waitForSelector('[data-testid="activity-list"]');
    await popupPage.getByTestId('scan-now-btn').click();
    await popupPage.waitForTimeout(300);
    const popupBuffer = await popupPage.screenshot({ fullPage: true });
    const popupBase64 = popupBuffer.toString('base64');

    const iconBase64 = fs.readFileSync(path.join(extDir, 'icons/icon-128.png')).toString('base64');

    // 2. Render crisp 440x280 Chrome Web Store small promo tile
    const promoPage = await context.newPage();
    await promoPage.setViewportSize({ width: 440, height: 280 });
    await promoPage.setContent(`<!doctype html>
      <html>
        <body style="margin:0;width:440px;height:280px;background:#0b1120;color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Inter',sans-serif;display:flex;align-items:center;justify-content:center;overflow:hidden;">
          <div style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:14px;padding:24px;">
            <img src="data:image/png;base64,${iconBase64}" width="76" height="76" style="display:block;" />
            <div>
              <div style="font-size:28px;font-weight:700;letter-spacing:-0.03em;line-height:1.1;">PRune</div>
              <div style="margin-top:6px;font-size:13px;color:#94a3b8;max-width:300px;line-height:1.45;">
                Automatically close merged GitHub Pull Request tabs.
              </div>
            </div>
            <div style="display:flex;gap:8px;margin-top:2px;">
              <span style="font-size:11px;padding:3px 9px;border-radius:999px;background:rgba(16,185,129,0.14);color:#34d399;border:1px solid rgba(16,185,129,0.3);">Zero Tokens</span>
              <span style="font-size:11px;padding:3px 9px;border-radius:999px;background:rgba(139,92,246,0.14);color:#c4b5fd;border:1px solid rgba(139,92,246,0.3);">MV3 · Client-Side</span>
            </div>
          </div>
        </body>
      </html>`);
    await promoPage.screenshot({ path: path.join(storeDir, 'promo-tile-440x280.png') });

    // 3. Render 1280x800 Chrome Web Store screenshot embedding the live popup capture
    const showcasePage = await context.newPage();
    await showcasePage.setViewportSize({ width: 1280, height: 800 });
    await showcasePage.setContent(`<!doctype html>
      <html>
        <body style="margin:0;width:1280px;height:800px;background:#090e1a;color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Inter',sans-serif;display:flex;align-items:center;justify-content:center;">
          <div style="display:flex;align-items:center;gap:64px;padding:48px 72px;">
            <div style="max-width:480px;">
              <div style="display:inline-flex;align-items:center;gap:8px;font-size:12px;font-weight:600;color:#34d399;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.28);padding:5px 12px;border-radius:999px;margin-bottom:20px;">
                <img src="data:image/png;base64,${iconBase64}" width="16" height="16" />
                <span>Open-Source · Manifest V3</span>
              </div>
              <h1 style="font-size:42px;line-height:1.12;letter-spacing:-0.03em;margin:0 0 16px;color:#f8fafc;">Keep only active Pull Requests open.</h1>
              <p style="font-size:16px;line-height:1.6;color:#94a3b8;margin:0 0 24px;">
                PRune automatically detects merged GitHub Pull Request tabs and closes them safely, leaving open PRs, closed-unmerged PRs, and issues untouched.
              </p>
              <ul style="list-style:none;padding:0;margin:0;display:grid;gap:12px;font-size:14px;color:#cbd5e1;">
                <li><span style="color:#10b981;font-weight:700;margin-right:8px;">✓</span>Detects live SPA merges and /files, /commits, /checks tabs</li>
                <li><span style="color:#10b981;font-weight:700;margin-right:8px;">✓</span>Optional confirmation queue &amp; repository exclusions</li>
                <li><span style="color:#10b981;font-weight:700;margin-right:8px;">✓</span>100% client-side — never stores tokens or credentials</li>
              </ul>
            </div>
            <div style="border-radius:14px;overflow:hidden;border:1px solid #1e293b;box-shadow:0 28px 80px rgba(0,0,0,0.6);">
              <img src="data:image/png;base64,${popupBase64}" style="display:block;width:380px;height:auto;" />
            </div>
          </div>
        </body>
      </html>`);
    await showcasePage.screenshot({ path: path.join(storeDir, 'screenshot-popup-1280x800.png') });
    console.log('Generated Chrome Web Store assets in store/');
  } finally {
    await context.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
