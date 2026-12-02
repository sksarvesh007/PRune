# Chrome Web Store Submission Kit

Use the files in `store/` and `releases/` when uploading **PRune** in the Chrome Web Store Developer Dashboard (`https://chrome.google.com/webstore/devconsole`).

## Upload Package

- **Package ZIP:** `releases/prune-chromium-v1.0.1.zip`

## Store Listing

- **Name:** `PRune`
- **Summary (132 chars max):** `Automatically detect and close merged GitHub Pull Request tabs while keeping open and unmerged tabs untouched.`
- **Category:** `Workflow & Planning` (or `Developer Tools`)
- **Language:** `English`

### Detailed Description

```text
PRune keeps your browser clean by detecting GitHub Pull Request tabs that have been merged and closing them automatically.

How it works:
• Detects GitHub PR tabs across overview, /files, /commits, and /checks sub-routes while ignoring issues, discussions, and repo pages.
• Identifies merged PRs using structured page state, GitHub REST API ETag caching, and same-origin session fallback for private repositories.
• Never mistakes closed-but-unmerged PRs for merged PRs, and never closes a tab on network errors or ambiguous states.
• Supports live SPA merges, optional confirmation before closing, repository exclusions (owner/repo or owner/*), configurable scan intervals, and desktop notifications.

Privacy & Security:
• 100% client-side — no backend server, no analytics, no stored GitHub tokens, and no credential collection.
• Open source (MIT): https://github.com/sksarvesh007/PRune
```

## Graphic Assets

- **Store Icon (`128x128`):** `store/icon-128.png`
- **Screenshot (`1280x800`):** `store/screenshot-popup-1280x800.png`
- **Small Promo Tile (`440x280`):** `store/promo-tile-440x280.png`

## Privacy Practices & Permission Justifications

- **Single Purpose:**
  `Automatically detect merged GitHub Pull Request tabs and close them (or queue them for confirmation) according to user preferences.`

- **`tabs` permission:**
  `Required to inspect open tab URLs for GitHub Pull Request paths (/pull/{number}), re-verify the tab URL right before closure, and close tabs whose PRs are confirmed merged.`

- **`storage` permission:**
  `Required to persist user settings (auto-close toggle, confirmation mode, scan interval, excluded repositories, notification preference), PR state cache, and local activity history.`

- **`alarms` permission:**
  `Required to schedule periodic Manifest V3 background checks for idle Pull Request tabs without running continuous timers.`

- **`notifications` permission:**
  `Used only when enabled by the user to display a local desktop notification when merged PR tabs are closed.`

- **Host permissions (`https://github.com/*`, `https://api.github.com/*`):**
  `Used to run the PR inspection content script on GitHub Pull Request pages and query PR merge status via GitHub's API or the user's existing authenticated GitHub browser session.`

- **Remote Code:** `No, I am not using Remote code.`

- **Data Usage Certification:**
  `PRune does not collect, transmit, or sell any user data, browsing history, or GitHub credentials. All detection and settings storage occur locally in the user's browser.`
