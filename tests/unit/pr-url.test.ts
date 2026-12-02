import { describe, expect, it } from 'vitest';
import { isRepoExcluded, normalizeRepoPattern, parseGitHubPrUrl } from '../../src/core/pr-url';

describe('parseGitHubPrUrl', () => {
  it('parses standard PR URLs and subroutes', () => {
    const base = parseGitHubPrUrl('https://github.com/vercel/next.js/pull/12345');
    expect(base).toEqual({
      owner: 'vercel',
      repo: 'next.js',
      number: 12345,
      subRoute: 'overview',
      canonicalUrl: 'https://github.com/vercel/next.js/pull/12345',
      repoFullName: 'vercel/next.js',
      key: 'vercel/next.js#12345',
    });

    expect(parseGitHubPrUrl('https://github.com/org/repo/pull/42/files')?.subRoute).toBe('files');
    expect(parseGitHubPrUrl('https://github.com/org/repo/pull/42/files/abc123..def456?w=1')?.subRoute).toBe('files');
    expect(parseGitHubPrUrl('https://github.com/org/repo/pull/42/commits')?.subRoute).toBe('commits');
    expect(parseGitHubPrUrl('https://github.com/org/repo/pull/42/commits/abc1234')?.subRoute).toBe('commits');
    expect(parseGitHubPrUrl('https://github.com/org/repo/pull/42/checks#step:1:1')?.subRoute).toBe('checks');
  });

  it('ignores unrelated GitHub URLs and non-GitHub URLs', () => {
    const nonPrUrls = [
      'https://github.com/vercel/next.js',
      'https://github.com/vercel/next.js/pulls',
      'https://github.com/vercel/next.js/pull/new',
      'https://github.com/vercel/next.js/pull/0',
      'https://github.com/vercel/next.js/issues/123',
      'https://github.com/vercel/next.js/discussions/45',
      'https://github.com/vercel/next.js/actions/runs/999',
      'https://github.com/orgs/vercel/teams',
      'https://github.com/pulls',
      'https://gitlab.com/org/repo/-/merge_requests/10',
      'http://github.com/org/repo/pull/10',
      'not-a-url',
      '',
      null,
      undefined,
    ];

    for (const url of nonPrUrls) {
      expect(parseGitHubPrUrl(url)).toBeNull();
    }
  });

  it('supports localhost only when allowLocalhost is enabled', () => {
    expect(parseGitHubPrUrl('http://127.0.0.1:4123/acme/web/pull/7')).toBeNull();
    expect(
      parseGitHubPrUrl('http://127.0.0.1:4123/acme/web/pull/7/files', { allowLocalhost: true }),
    ).toMatchObject({
      owner: 'acme',
      repo: 'web',
      number: 7,
      subRoute: 'files',
      key: 'acme/web#7',
    });
  });
});

describe('repository exclusions', () => {
  it('normalizes exact repos, wildcards, and pasted GitHub URLs', () => {
    expect(normalizeRepoPattern('  Facebook/React ')).toBe('facebook/react');
    expect(normalizeRepoPattern('https://github.com/Vercel/Next.js/pulls')).toBe('vercel/next.js');
    expect(normalizeRepoPattern('my-org/*')).toBe('my-org/*');
    expect(normalizeRepoPattern('invalid')).toBeNull();
    expect(normalizeRepoPattern('a/b/c')).toBeNull();
  });

  it('matches exact repositories and org wildcards case-insensitively', () => {
    const excluded = ['Facebook/React', 'internal-org/*'];
    expect(isRepoExcluded('facebook/react', excluded)).toBe(true);
    expect(isRepoExcluded('INTERNAL-ORG/secret-service', excluded)).toBe(true);
    expect(isRepoExcluded('facebook/jest', excluded)).toBe(false);
    expect(isRepoExcluded('vercel/next.js', excluded)).toBe(false);
  });
});
