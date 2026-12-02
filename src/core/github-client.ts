import { isTestMode } from '../shared/env';
import { LIMITS } from '../shared/constants';
import { GitHubApiPullResponseSchema } from '../shared/schemas';
import type {
  CachedPrEntry,
  PrIdentifier,
  PrInspectionResult,
  PrState,
  RateLimitInfo,
} from '../shared/types';
import { parsePrStateFromHtml } from './github-parser';

export interface GitHubClientStorage {
  getCacheEntry(prKey: string): Promise<CachedPrEntry | null>;
  setCacheEntry(entry: CachedPrEntry): Promise<void>;
  getRateLimit(): Promise<RateLimitInfo | null>;
  setRateLimit(info: RateLimitInfo | null): Promise<void>;
}

export interface GitHubClientOptions {
  fetchImpl?: typeof fetch;
  storage: GitHubClientStorage;
  now?: () => number;
  timeoutMs?: number;
  apiBaseUrl?: string;
}

export class GitHubPrClient {
  private readonly fetchImpl: typeof fetch;
  private readonly storage: GitHubClientStorage;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private readonly apiBaseUrlOverride: string | undefined;
  private readonly inFlight = new Map<string, Promise<PrInspectionResult>>();

  constructor(options: GitHubClientOptions) {
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.storage = options.storage;
    this.now = options.now ?? Date.now;
    this.timeoutMs = options.timeoutMs ?? LIMITS.fetchTimeoutMs;
    this.apiBaseUrlOverride = options.apiBaseUrl;
  }

  private resolveApiUrl(pr: PrIdentifier): string {
    if (this.apiBaseUrlOverride) {
      return `${this.apiBaseUrlOverride.replace(/\/$/, '')}/repos/${pr.owner}/${pr.repo}/pulls/${pr.number}`;
    }
    const url = new URL(pr.canonicalUrl);
    if (isTestMode() && (url.hostname === '127.0.0.1' || url.hostname === 'localhost')) {
      return `${url.origin}/api/repos/${pr.owner}/${pr.repo}/pulls/${pr.number}`;
    }
    return `https://api.github.com/repos/${pr.owner}/${pr.repo}/pulls/${pr.number}`;
  }

  async checkPrState(
    pr: PrIdentifier,
    options?: { forceRefresh?: boolean },
  ): Promise<PrInspectionResult> {
    const forceRefresh = options?.forceRefresh ?? false;

    if (!forceRefresh) {
      const cached = await this.storage.getCacheEntry(pr.key);
      if (cached) {
        const ttl = cached.state === 'merged' || cached.state === 'closed'
          ? LIMITS.mergedCacheTtlMs
          : LIMITS.prCacheTtlMs;
        if (this.now() - cached.checkedAt < ttl) {
          return {
            pr,
            state: cached.state,
            ...(cached.title ? { title: cached.title } : {}),
            source: 'cache',
            checkedAt: cached.checkedAt,
            ...(cached.etag ? { etag: cached.etag } : {}),
          };
        }
      }
    }

    const existingPromise = this.inFlight.get(pr.key);
    if (existingPromise) {
      return existingPromise;
    }

    const promise = this.performCheck(pr).finally(() => {
      this.inFlight.delete(pr.key);
    });
    this.inFlight.set(pr.key, promise);
    return promise;
  }

  private async performCheck(pr: PrIdentifier): Promise<PrInspectionResult> {
    const rateLimit = await this.storage.getRateLimit();
    const cached = await this.storage.getCacheEntry(pr.key);

    if (rateLimit && rateLimit.limitedUntil > this.now()) {
      // Rate-limited on api.github.com: attempt same-origin HTML fallback (uses session/no REST quota)
      const htmlFallback = await this.fetchHtmlState(pr);
      if (htmlFallback.state !== 'unknown') {
        await this.persistCache(pr.key, htmlFallback);
        return htmlFallback;
      }
      return {
        pr,
        state: 'unknown',
        ...(cached?.title ? { title: cached.title } : {}),
        source: 'github-api',
        checkedAt: this.now(),
        error: rateLimit.reason ?? 'GitHub API rate limit active',
      };
    }

    const apiResult = await this.fetchApiState(pr, cached?.etag, cached);
    if (apiResult.state !== 'unknown') {
      await this.persistCache(pr.key, apiResult);
      return apiResult;
    }

    // Fallback to same-origin PR HTML (handles private repos with browser cookies or API 404/401/403)
    const htmlResult = await this.fetchHtmlState(pr);
    if (htmlResult.state !== 'unknown') {
      await this.persistCache(pr.key, htmlResult);
      return htmlResult;
    }

    return {
      pr,
      state: 'unknown',
      ...(htmlResult.title ?? apiResult.title ? { title: htmlResult.title ?? apiResult.title } : {}),
      source: apiResult.source,
      checkedAt: this.now(),
      ...(apiResult.error ?? htmlResult.error ? { error: apiResult.error ?? htmlResult.error } : {}),
    };
  }

  private async persistCache(prKey: string, result: PrInspectionResult): Promise<void> {
    if (result.state === 'loading' || result.state === 'unknown') return;
    await this.storage.setCacheEntry({
      prKey,
      state: result.state,
      ...(result.title ? { title: result.title } : {}),
      ...(result.etag ? { etag: result.etag } : {}),
      checkedAt: result.checkedAt,
      source: result.source,
    });
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(url, {
        ...init,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchApiState(
    pr: PrIdentifier,
    etag: string | undefined,
    cached: CachedPrEntry | null,
  ): Promise<PrInspectionResult> {
    const apiUrl = this.resolveApiUrl(pr);
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
    };
    if (etag) {
      headers['If-None-Match'] = etag;
    }

    try {
      const response = await this.fetchWithTimeout(apiUrl, {
        method: 'GET',
        headers,
      });

      const remainingHeader = response.headers.get('X-RateLimit-Remaining');
      const resetHeader = response.headers.get('X-RateLimit-Reset');
      const retryAfterHeader = response.headers.get('Retry-After');

      if (response.status === 403 || response.status === 429) {
        const isRateLimit =
          response.status === 429 || remainingHeader === '0' || retryAfterHeader !== null;
        if (isRateLimit) {
          const resetMs = resetHeader
            ? Number.parseInt(resetHeader, 10) * 1000
            : retryAfterHeader
              ? this.now() + Number.parseInt(retryAfterHeader, 10) * 1000
              : this.now() + 60_000;
          await this.storage.setRateLimit({
            limitedUntil: Number.isFinite(resetMs) ? resetMs : this.now() + 60_000,
            remaining: 0,
            reason: `GitHub API rate limit (${response.status})`,
          });
        }
        return {
          pr,
          state: 'unknown',
          source: 'github-api',
          checkedAt: this.now(),
          error: `GitHub API returned ${response.status}`,
        };
      }

      if (response.status === 304 && cached) {
        const refreshed: PrInspectionResult = {
          pr,
          state: cached.state,
          ...(cached.title ? { title: cached.title } : {}),
          source: 'github-api',
          checkedAt: this.now(),
          ...(etag ? { etag } : {}),
        };
        return refreshed;
      }

      if (!response.ok) {
        return {
          pr,
          state: 'unknown',
          source: 'github-api',
          checkedAt: this.now(),
          error: `GitHub API returned HTTP ${response.status}`,
        };
      }

      // Clear rate limit when API succeeds
      await this.storage.setRateLimit(null);

      const json: unknown = await response.json();
      const parsed = GitHubApiPullResponseSchema.safeParse(json);
      if (!parsed.success || parsed.data.number !== pr.number) {
        return {
          pr,
          state: 'unknown',
          source: 'github-api',
          checkedAt: this.now(),
          error: 'Unexpected GitHub API payload',
        };
      }

      const data = parsed.data;
      let state: PrState = 'unknown';
      if (data.merged === true || (data.state.toLowerCase() === 'closed' && Boolean(data.merged_at))) {
        state = 'merged';
      } else if (data.state.toLowerCase() === 'closed' && data.merged === false) {
        state = 'closed';
      } else if (data.state.toLowerCase() === 'open') {
        state = 'open';
      }

      const responseEtag = response.headers.get('ETag') ?? undefined;
      return {
        pr,
        state,
        ...(data.title ? { title: data.title } : {}),
        source: 'github-api',
        checkedAt: this.now(),
        ...(responseEtag ? { etag: responseEtag } : {}),
      };
    } catch (err) {
      return {
        pr,
        state: 'unknown',
        source: 'github-api',
        checkedAt: this.now(),
        error: err instanceof Error ? err.message : 'GitHub API request failed',
      };
    }
  }

  private async fetchHtmlState(pr: PrIdentifier): Promise<PrInspectionResult> {
    try {
      const response = await this.fetchWithTimeout(pr.canonicalUrl, {
        method: 'GET',
        credentials: 'include',
        headers: {
          Accept: 'text/html,application/xhtml+xml',
        },
      });

      if (!response.ok) {
        return {
          pr,
          state: 'unknown',
          source: 'github-html',
          checkedAt: this.now(),
          error: `GitHub page returned HTTP ${response.status}`,
        };
      }

      const html = await response.text();
      const parsed = parsePrStateFromHtml(html, pr.number);
      return {
        pr,
        state: parsed.state,
        ...(parsed.title ? { title: parsed.title } : {}),
        source: 'github-html',
        checkedAt: this.now(),
      };
    } catch (err) {
      return {
        pr,
        state: 'unknown',
        source: 'github-html',
        checkedAt: this.now(),
        error: err instanceof Error ? err.message : 'GitHub HTML request failed',
      };
    }
  }
}
