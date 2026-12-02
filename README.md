<p align="center">
  <img src="store/icon-128.png" width="88" height="88" alt="PRune minimalist logo" />
</p>

<h1 align="center">PRune</h1>

<p align="center">
  <strong>Automatically prune your merged GitHub Pull Request tabs.</strong>
</p>

<p align="center">
  <a href="https://github.com/sksarvesh007/PRune/releases/tag/v1.0.1">Release v1.0.1</a> ·
  <a href="LICENSE">MIT License</a> ·
  <a href="store/CHROME_WEB_STORE.md">Chrome Web Store Kit</a>
</p>

PRune is a lightweight, client-side, cross-browser extension that detects GitHub Pull Request tabs whose PRs have been merged and closes them automatically — keeping your browser uncluttered without touching open PRs, closed-but-unmerged PRs, or unrelated tabs.

<p align="center">
  <img src="store/screenshot-popup-1280x800.png" alt="PRune extension popup and overview" width="100%" />
</p>

---

## Features

- **Accurate GitHub PR URL Detection**: Supports PR overview pages and sub-routes (`/files`, `/commits`, `/checks`) across multiple repositories while ignoring issues, discussions, repo roots, and non-PR pages.
- **Reliable Merged-State Detection**: Combines structured embedded JSON inspection, GitHub Primer state badge verification, REST API checks with `ETag` caching & rate-limit backoff, and same-origin authenticated HTML fallback for private repositories.
- **Safe by Default**: Never closes a tab unless the PR is positively confirmed as `merged`. Closed-but-unmerged PRs, open/draft PRs, network failures, API errors, and tabs that navigate away during detection are never closed.
- **SPA & Live Merge Aware**: Watches GitHub Turbo/PJAX/History transitions and DOM mutations so merging a PR directly in a tab prunes it promptly.
- **Configurable Controls**:
  - Toggle automatic cleanup on/off.
  - Optional confirmation queue before closing merged tabs.
  - Configurable background scan interval.
  - Manual "Scan Tabs" trigger.
  - Repository exclusion list (supports `owner/repo` and `owner/*` wildcards).
  - Desktop notification toggle.
- **Polished Developer UI**: Minimal popup and dedicated settings page sharing one design system, live PR tab status, metrics, confirmation queue, and recent activity log.
- **100% Client-Side & Private**: No backend, no stored GitHub tokens, and no credential collection.

---

## Browser Compatibility

| Browser | Manifest | Status |
| --- | --- | --- |
| **Google Chrome** | Manifest V3 (`service_worker`) | Built & verified via Playwright Chromium E2E |
| **Microsoft Edge** | Manifest V3 (`service_worker`) | Compatible with Chromium build (`dist/chromium`) |
| **Brave** | Manifest V3 (`service_worker`) | Compatible with Chromium build (`dist/chromium`) |
| **Mozilla Firefox** | Manifest V3 (`background.scripts` + Gecko ID) | Built, validated with `web-ext lint`, & verified via Playwright Firefox RDP E2E |

---

## Installation

### From Source (Developer / Unpacked Mode)

1. Install dependencies and build:
   ```bash
   pnpm install
   pnpm build
   ```
2. **Chrome / Edge / Brave**:
   - Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`).
   - Enable **Developer mode**.
   - Click **Load unpacked** and select `dist/chromium`.
3. **Firefox**:
   - Open `about:debugging#/runtime/this-firefox`.
   - Click **Load Temporary Add-on…** and select `dist/firefox/manifest.json`.

### Packaged Archives

Generate versioned release packages (`.zip` for Chromium browsers and `.xpi` for Firefox):

```bash
pnpm build
pnpm package
```

Artifacts are written to `releases/prune-chromium-v<version>.zip` and `releases/prune-firefox-v<version>.xpi`.

---

## Development & Build Scripts

| Script | Description |
| --- | --- |
| `pnpm dev` | Watch mode build for Chromium (`dist/chromium`) |
| `pnpm dev:firefox` | Watch mode build for Firefox (`dist/firefox`) |
| `pnpm build` | Production build for both `dist/chromium` and `dist/firefox` |
| `pnpm build:chromium` | Production build for Chromium only |
| `pnpm build:firefox` | Production build for Firefox only |
| `pnpm package` | Package `dist/chromium` (`.zip`) and `dist/firefox` (`.xpi`) into `releases/` |
| `pnpm version:sync <semver>` | Synchronize `package.json` and `manifests/manifest.base.json` version |
| `pnpm typecheck` | Run strict TypeScript type checking (`tsc --noEmit`) |
| `pnpm lint` | Run ESLint across `src`, `tests`, `scripts`, and config files |
| `pnpm lint:firefox` | Run Mozilla `web-ext lint` on `dist/firefox` |
| `pnpm test` | Run all Vitest unit and integration tests |
| `pnpm test:unit` | Run unit tests only |
| `pnpm test:integration` | Run integration tests only |
| `pnpm test:e2e` | Run Playwright E2E tests across Chromium and Firefox |
| `pnpm test:e2e:chromium` | Run Playwright E2E tests in Chromium |
| `pnpm test:e2e:firefox` | Run Playwright E2E tests in Firefox |
| `pnpm verify` | Run `typecheck`, `lint`, `build`, `lint:firefox`, `test`, and `test:e2e` |

---

## Architecture

```
src/
├── background/
│   └── index.ts           # MV3 service worker / Firefox event page entry, alarms, tab & message listeners
├── content/
│   └── index.ts           # GitHub content script (Turbo/PJAX/SPA navigation + debounced MutationObserver)
├── core/
│   ├── decision.ts        # Pure tab closure decision engine
│   ├── github-client.ts   # Deduplicated GitHub REST API + ETag + rate-limit + HTML fallback client
│   ├── github-parser.ts   # Service-worker-safe HTML/JSON parser & DOM structured state inspector
│   ├── pr-url.ts          # GitHub PR URL parser, sub-route matcher, and repo exclusion matcher
│   ├── storage.ts         # Zod-validated browser.storage.local persistence layer
│   └── tab-manager.ts     # Scan orchestration, race-condition guards, confirmation queue, notifications
├── shared/
│   ├── browser.ts         # webextension-polyfill wrapper & cross-browser safe API helpers
│   ├── constants.ts       # Defaults, storage keys, alarm names, cache TTLs, badge colors
│   ├── env.ts             # Compile-time target/test-mode accessors
│   ├── schemas.ts         # Zod schemas for settings, messages, cache, and API responses
│   └── types.ts           # Shared TypeScript domain interfaces
└── ui/
    ├── components/        # Shared React UI components (PruneLogo, ToggleSwitch, SettingsForm, ActivityList)
    ├── hooks/             # useExtensionState hook with live storage.onChanged synchronization
    ├── options/           # Full settings page (options.html)
    ├── popup/             # Extension popup UI (popup.html)
    └── styles/            # Shared design tokens and stylesheet
```

### Detection Flow

1. **URL Filtering (`pr-url.ts`)**: Matches `https://github.com/{owner}/{repo}/pull/{number}` and `/files`, `/commits`, `/checks`. Non-PR GitHub routes (issues, repo root, discussions, `/pulls`) are ignored.
2. **Content Inspection (`content/index.ts` + `github-parser.ts`)**: Reads embedded React/Turbo JSON payloads first and structured Primer state badges second. Rejects loading/ambiguous states.
3. **API & Private-Repo Fallback (`github-client.ts`)**: Checks `https://api.github.com/repos/{owner}/{repo}/pulls/{number}` using `If-None-Match` (`ETag`) caching and honors `X-RateLimit-*` / `Retry-After` headers. If the API returns `401`/`403`/`404` (such as for private repositories), falls back to a same-origin `credentials: 'include'` fetch of the PR page using the user's active GitHub browser session.
4. **Safe Closure (`decision.ts` + `tab-manager.ts`)**: Re-queries the live tab URL right before calling `tabs.remove(tabId)` to prevent closing a tab if the user navigated away while detection was in flight, and guards against concurrent duplicate closures.

---

## Permissions Explained

| Permission | Purpose |
| --- | --- |
| `tabs` | Read open tab URLs to locate GitHub PR tabs and close confirmed merged PR tabs |
| `storage` | Persist user settings, repository exclusions, PR state cache, pending confirmations, and activity history locally |
| `alarms` | Schedule periodic MV3-safe background checks without persistent polling timers |
| `notifications` | Show optional desktop notifications when merged PR tabs are closed |
| `https://github.com/*` | Run the content script on GitHub PR pages and perform session-backed HTML checks for private repositories |
| `https://api.github.com/*` | Query GitHub's REST API for PR merge state with `ETag` conditional requests |

PRune does **not** store GitHub tokens, collect credentials, or send data to any third-party server.

---

## Versioning & Releases

PRune follows [Semantic Versioning](https://semver.org/). Keep `package.json`, `manifests/manifest.base.json`, and `CHANGELOG.md` synchronized via:

```bash
pnpm version:sync 1.0.0
```

---

## Known Limitations

- **Minimum Background Alarm Interval**: Chromium MV3 enforces a minimum periodic `chrome.alarms` floor (30s on modern Chromium, 60s on older versions) for packed extensions; active tabs still trigger immediate detection via content scripts and tab navigation events.
- **Unauthenticated REST API Rate Limits**: Without a token, `api.github.com` allows 60 requests/hour per IP. PRune mitigates this using `ETag` conditional requests, response caching, in-flight deduplication, and same-origin HTML fallback when rate-limited.
- **Playwright Firefox Extension UI Pages**: Playwright's Firefox Juggler protocol cannot directly navigate a Playwright `Page` to `moz-extension://` URLs; therefore, Firefox E2E tests verify full extension loading via Firefox RDP, background/content execution, multi-tab closure, SPA merge detection, and private-repo fallback, while extension popup/options UI interaction is verified end-to-end in Playwright Chromium and Vitest.
- **Edge & Brave Automated Execution**: Edge and Brave share the Chromium MV3 build (`dist/chromium`) and APIs; automated E2E runs execute against Playwright Chromium and Firefox, while Edge/Brave compatibility is structural rather than separately executed in CI.

---

## License

[MIT](LICENSE)
