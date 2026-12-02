# Changelog

All notable changes to **PRune** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [1.0.1] - 2026-12-03

### Changed
- Refined minimalist curved-branch and prune-slash logo across extension icons (`16x16`, `32x32`, `48x48`, `128x128`) and UI components.

### Added
- Chrome Web Store submission kit under `store/` (`icon-128.png`, `promo-tile-440x280.png`, `screenshot-popup-1280x800.png`, and `CHROME_WEB_STORE.md`).

## [1.0.0] - 2026-12-03

### Added
- Cross-browser Manifest V3 architecture supporting Chrome, Edge, Brave (`dist/chromium`), and Firefox (`dist/firefox`).
- GitHub Pull Request URL parser supporting `/pull/{number}`, `/files`, `/commits`, and `/checks` sub-routes while ignoring issues, discussions, and unrelated pages.
- Multi-layer merged PR detector combining embedded GitHub JSON payloads, Primer state badges, `api.github.com` with `ETag` caching and rate-limit backoff, and same-origin HTML fallback for private repositories.
- Safe tab closure engine with live URL re-verification, concurrent scan deduplication, duplicate closure guards, and optional confirmation queue.
- Developer-focused popup and full options UI built with React, shared design tokens, live status metrics, repository exclusions (`owner/repo` and `owner/*`), and recent activity log.
- Zod-validated settings persistence and MV3 `alarms`-based background lifecycle.
- Vitest unit and integration test suites plus Playwright E2E suites for Chromium and Firefox (via Firefox RDP temporary add-on installation) against a deterministic mock GitHub environment.
- Packaging scripts for `.zip` (Chromium) and `.xpi` (Firefox) plus version synchronization utility.
