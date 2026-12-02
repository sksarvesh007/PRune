# Security Policy

## Scope & Privacy Model

PRune is strictly client-side:
- Requests only minimal extension permissions (`tabs`, `storage`, `alarms`, `notifications`) and GitHub host permissions (`https://github.com/*`, `https://api.github.com/*`).
- Never stores GitHub personal access tokens or user credentials.
- Never transmits browsing history or tab URLs to any third-party backend.
- Never closes a browser tab unless the associated PR is positively verified as `merged`.

## Reporting a Vulnerability

If you discover a security or privacy issue, please open a private security advisory on GitHub or contact the maintainer rather than posting public exploit details before a fix is available.
