import { isTestMode } from '../shared/env';
import type { PrIdentifier, PrSubRoute } from '../shared/types';

const ALLOWED_PROD_HOSTS = new Set(['github.com']);
const ALLOWED_TEST_HOSTS = new Set(['github.com', '127.0.0.1', 'localhost']);

const PR_PATH_REGEX =
  /^\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/([1-9]\d*)(?:\/(files|commits|checks)(?:\/[^/?#]*)?)?\/?$/;

const RESERVED_OWNER_NAMES = new Set([
  'about',
  'account',
  'apps',
  'collections',
  'contact',
  'customer-stories',
  'enterprise',
  'events',
  'explore',
  'features',
  'gist',
  'issues',
  'login',
  'logout',
  'marketplace',
  'new',
  'notifications',
  'organizations',
  'orgs',
  'pricing',
  'pulls',
  'search',
  'security',
  'sessions',
  'settings',
  'signup',
  'sponsors',
  'team',
  'topics',
  'trending',
  'users',
]);

export interface ParsePrUrlOptions {
  allowLocalhost?: boolean;
}

export function parseGitHubPrUrl(
  rawUrl: string | undefined | null,
  options?: ParsePrUrlOptions,
): PrIdentifier | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  const allowLocal = options?.allowLocalhost ?? isTestMode();
  const allowedHosts = allowLocal ? ALLOWED_TEST_HOSTS : ALLOWED_PROD_HOSTS;

  if (!allowedHosts.has(parsed.hostname.toLowerCase())) {
    return null;
  }

  const isLocalHost = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  if (parsed.protocol !== 'https:' && !(allowLocal && isLocalHost && parsed.protocol === 'http:')) {
    return null;
  }

  const match = PR_PATH_REGEX.exec(parsed.pathname);
  if (!match) return null;

  const owner = match[1];
  const repo = match[2];
  const numStr = match[3];
  const subRouteRaw = match[4];

  if (!owner || !repo || !numStr) return null;
  if (RESERVED_OWNER_NAMES.has(owner.toLowerCase())) return null;

  const prNumber = Number.parseInt(numStr, 10);
  if (!Number.isSafeInteger(prNumber) || prNumber <= 0) return null;

  const subRoute: PrSubRoute =
    subRouteRaw === 'files' || subRouteRaw === 'commits' || subRouteRaw === 'checks'
      ? subRouteRaw
      : 'overview';

  const repoFullName = `${owner}/${repo}`;
  const canonicalUrl = `${parsed.origin}/${owner}/${repo}/pull/${prNumber}`;
  const key = `${repoFullName.toLowerCase()}#${prNumber}`;

  return {
    owner,
    repo,
    number: prNumber,
    subRoute,
    canonicalUrl,
    repoFullName,
    key,
  };
}

export function normalizeRepoPattern(raw: string): string | null {
  let cleaned = raw.trim();
  if (!cleaned) return null;

  // Strip full GitHub URL if a user pastes https://github.com/owner/repo
  const urlMatch = /^https?:\/\/(?:www\.)?github\.com\/([^/?#]+)\/([^/?#]+)/i.exec(cleaned);
  if (urlMatch && urlMatch[1] && urlMatch[2]) {
    cleaned = `${urlMatch[1]}/${urlMatch[2]}`;
  }

  cleaned = cleaned.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '');
  const parts = cleaned.split('/');
  if (parts.length !== 2) return null;

  const owner = parts[0]?.trim();
  const repo = parts[1]?.trim();
  if (!owner || !repo) return null;

  if (!/^[A-Za-z0-9_.-]+$/.test(owner)) return null;
  if (repo !== '*' && !/^[A-Za-z0-9_.-]+$/.test(repo)) return null;

  return `${owner.toLowerCase()}/${repo.toLowerCase()}`;
}

export function isRepoExcluded(repoFullName: string, excludedRepos: readonly string[]): boolean {
  const normalizedTarget = repoFullName.trim().toLowerCase();
  const slashIdx = normalizedTarget.indexOf('/');
  if (slashIdx <= 0) return false;
  const targetOwner = normalizedTarget.slice(0, slashIdx);

  for (const rawPattern of excludedRepos) {
    const pattern = normalizeRepoPattern(rawPattern);
    if (!pattern) continue;
    if (pattern === normalizedTarget) return true;
    if (pattern === `${targetOwner}/*`) return true;
  }

  return false;
}
