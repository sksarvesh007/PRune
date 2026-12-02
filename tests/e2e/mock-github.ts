import type { BrowserContext, Route } from '@playwright/test';

export type MockPrState = 'open' | 'merged' | 'closed' | 'loading' | 'network-error' | 'api-500' | 'private-merged';

export interface MockPrRecord {
  owner: string;
  repo: string;
  number: number;
  title: string;
  state: MockPrState;
}

export class MockGitHubEnvironment {
  private readonly prs = new Map<string, MockPrRecord>();
  public apiRequestCount = 0;

  setPr(record: MockPrRecord): void {
    this.prs.set(`${record.owner.toLowerCase()}/${record.repo.toLowerCase()}#${record.number}`, record);
  }

  getPr(owner: string, repo: string, number: number): MockPrRecord | undefined {
    return this.prs.get(`${owner.toLowerCase()}/${repo.toLowerCase()}#${number}`);
  }

  prUrl(owner: string, repo: string, number: number, subPath = ''): string {
    return `https://github.com/${owner}/${repo}/pull/${number}${subPath}`;
  }

  renderPrHtml(pr: MockPrRecord): string {
    if (pr.state === 'loading') {
      return `<!doctype html>
        <html>
          <head><title>${pr.title} · Pull Request #${pr.number} · ${pr.owner}/${pr.repo}</title></head>
          <body>
            <div class="gh-header-title"><bdi class="js-issue-title">${pr.title}</bdi></div>
            <div class="gh-header-meta"><span class="State is-loading" aria-busy="true">Loading</span></div>
          </body>
        </html>`;
    }

    if (pr.state === 'network-error' || pr.state === 'api-500') {
      // Simulate page still showing open/ambiguous while backend API fails
      return `<!doctype html>
        <html>
          <head><title>${pr.title} · Pull Request #${pr.number} · ${pr.owner}/${pr.repo}</title></head>
          <body>
            <div class="gh-header-title"><bdi class="js-issue-title">${pr.title}</bdi></div>
            <div class="gh-header-meta">
              <span class="State State--open" title="Status: Open">Open</span>
            </div>
          </body>
        </html>`;
    }

    const effectiveState = pr.state === 'private-merged' ? 'merged' : pr.state;
    const jsonState = effectiveState.toUpperCase();
    const badgeClass =
      effectiveState === 'merged'
        ? 'State--merged'
        : effectiveState === 'closed'
          ? 'State--closed'
          : 'State--open';
    const badgeLabel =
      effectiveState === 'merged' ? 'Merged' : effectiveState === 'closed' ? 'Closed' : 'Open';

    const embeddedPayload = JSON.stringify({
      payload: {
        pullRequest: {
          number: pr.number,
          title: pr.title,
          state: jsonState,
          merged: effectiveState === 'merged',
          mergedAt: effectiveState === 'merged' ? '2026-12-02T12:00:00Z' : null,
        },
      },
    });

    return `<!doctype html>
      <html>
        <head><title>${pr.title} · Pull Request #${pr.number} · ${pr.owner}/${pr.repo}</title></head>
        <body>
          <main>
            <h1 class="gh-header-title"><bdi class="js-issue-title">${pr.title}</bdi></h1>
            <div class="gh-header-meta">
              <span class="State ${badgeClass}" title="Status: ${badgeLabel}">${badgeLabel}</span>
            </div>
            <div id="spa-actions">
              <button id="simulate-merge-btn" type="button">Merge pull request</button>
            </div>
          </main>
          <script type="application/json" data-target="react-app.embeddedData">${embeddedPayload}</script>
          <script>
            document.getElementById('simulate-merge-btn').addEventListener('click', () => {
              const badge = document.querySelector('.State');
              badge.className = 'State State--merged';
              badge.setAttribute('title', 'Status: Merged');
              badge.textContent = 'Merged';
              const dataEl = document.querySelector('script[data-target="react-app.embeddedData"]');
              dataEl.textContent = JSON.stringify({
                payload: {
                  pullRequest: {
                    number: ${pr.number},
                    title: ${JSON.stringify(pr.title)},
                    state: 'MERGED',
                    merged: true,
                    mergedAt: '2026-12-02T12:05:00Z'
                  }
                }
              });
            });
          </script>
        </body>
      </html>`;
  }

  async installRoutes(context: BrowserContext): Promise<void> {
    await context.route('https://github.com/**', async (route: Route) => {
      const url = new URL(route.request().url());
      const prMatch = /^\/([^/]+)\/([^/]+)\/pull\/(\d+)(?:\/.*)?$/.exec(url.pathname);
      if (prMatch && prMatch[1] && prMatch[2] && prMatch[3]) {
        const pr = this.getPr(prMatch[1], prMatch[2], Number.parseInt(prMatch[3], 10));
        if (!pr) {
          await route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>Not Found</h1>' });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: this.renderPrHtml(pr),
        });
        return;
      }

      // Unrelated GitHub pages (issues, repo root, discussions)
      await route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: `<!doctype html><html><head><title>GitHub Page</title></head><body><h1>GitHub: ${url.pathname}</h1></body></html>`,
      });
    });

    await context.route('https://api.github.com/**', async (route: Route) => {
      this.apiRequestCount += 1;
      const url = new URL(route.request().url());
      const apiMatch = /^\/repos\/([^/]+)\/([^/]+)\/pulls\/(\d+)$/.exec(url.pathname);
      if (!apiMatch || !apiMatch[1] || !apiMatch[2] || !apiMatch[3]) {
        await route.fulfill({ status: 404, contentType: 'application/json', body: '{"message":"Not Found"}' });
        return;
      }

      const pr = this.getPr(apiMatch[1], apiMatch[2], Number.parseInt(apiMatch[3], 10));
      if (!pr) {
        await route.fulfill({ status: 404, contentType: 'application/json', body: '{"message":"Not Found"}' });
        return;
      }

      if (pr.state === 'network-error') {
        await route.abort('failed');
        return;
      }

      if (pr.state === 'api-500') {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: '{"message":"Internal Server Error"}',
        });
        return;
      }

      if (pr.state === 'private-merged') {
        // Private repo returns 404 to unauthenticated API, forcing HTML session fallback
        await route.fulfill({
          status: 404,
          contentType: 'application/json',
          body: '{"message":"Not Found"}',
        });
        return;
      }

      const body =
        pr.state === 'merged'
          ? {
              number: pr.number,
              state: 'closed',
              merged: true,
              merged_at: '2026-12-02T12:00:00Z',
              title: pr.title,
            }
          : pr.state === 'closed'
            ? {
                number: pr.number,
                state: 'closed',
                merged: false,
                merged_at: null,
                title: pr.title,
              }
            : {
                number: pr.number,
                state: 'open',
                merged: false,
                merged_at: null,
                title: pr.title,
              };

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          ETag: `"mock-${pr.owner}-${pr.repo}-${pr.number}-${pr.state}"`,
        },
        body: JSON.stringify(body),
      });
    });
  }
}
