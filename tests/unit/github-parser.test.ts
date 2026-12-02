import { describe, expect, it } from 'vitest';
import {
  extractStateFromJsonString,
  parsePrStateFromDocument,
  parsePrStateFromHtml,
} from '../../src/core/github-parser';

function createDom(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('github-parser', () => {
  it('detects merged PR from embedded JSON payload', () => {
    const html = `
      <html>
        <head><title>Fix hydration · Pull Request #88 · acme/app</title></head>
        <body>
          <script type="application/json" data-target="react-app.embeddedData">
            {"payload":{"pullRequest":{"number":88,"title":"Fix hydration","state":"MERGED","mergedAt":"2026-12-01T10:00:00Z"}}}
          </script>
        </body>
      </html>
    `;
    const docResult = parsePrStateFromDocument(createDom(html), 88);
    expect(docResult).toEqual({
      state: 'merged',
      title: 'Fix hydration',
      source: 'content-embedded-json',
    });

    const htmlResult = parsePrStateFromHtml(html, 88);
    expect(htmlResult).toEqual({
      state: 'merged',
      title: 'Fix hydration',
      source: 'github-html',
    });
  });

  it('distinguishes closed-but-unmerged PR from merged PR in both JSON and DOM badges', () => {
    const closedJsonHtml = `
      <html>
        <body>
          <script type="application/json">
            {"pullRequest":{"number":12,"title":"Abandoned RFC","state":"CLOSED","merged":false,"mergedAt":null}}
          </script>
        </body>
      </html>
    `;
    expect(parsePrStateFromDocument(createDom(closedJsonHtml), 12).state).toBe('closed');
    expect(parsePrStateFromHtml(closedJsonHtml, 12).state).toBe('closed');

    const closedBadgeHtml = `
      <html>
        <head><title>Abandoned RFC · Pull Request #12 · acme/app</title></head>
        <body>
          <div class="gh-header-meta">
            <span class="State State--closed" title="Status: Closed">Closed</span>
          </div>
        </body>
      </html>
    `;
    expect(parsePrStateFromDocument(createDom(closedBadgeHtml), 12).state).toBe('closed');
    expect(parsePrStateFromHtml(closedBadgeHtml, 12).state).toBe('closed');
  });

  it('detects open and draft PRs without falsely marking merged', () => {
    const openBadgeHtml = `
      <html>
        <body>
          <div class="gh-header-meta">
            <span class="State State--open" title="Status: Open">Open</span>
          </div>
        </body>
      </html>
    `;
    expect(parsePrStateFromDocument(createDom(openBadgeHtml), 5).state).toBe('open');
    expect(parsePrStateFromHtml(openBadgeHtml, 5).state).toBe('open');

    const draftBadgeHtml = `
      <html>
        <body>
          <div class="gh-header-meta">
            <span class="State State--draft" title="Status: Draft">Draft</span>
          </div>
        </body>
      </html>
    `;
    expect(parsePrStateFromDocument(createDom(draftBadgeHtml), 5).state).toBe('open');
  });

  it('returns unknown or loading on conflicting badges or PR number mismatch', () => {
    const conflictingHtml = `
      <html>
        <body>
          <div class="gh-header-meta">
            <span class="State State--open">Open</span>
            <span class="State State--merged">Merged</span>
          </div>
        </body>
      </html>
    `;
    expect(parsePrStateFromDocument(createDom(conflictingHtml), 99).state).toBe('unknown');
    expect(parsePrStateFromHtml(conflictingHtml, 99).state).toBe('unknown');

    const wrongNumberJson = JSON.stringify({
      pullRequest: { number: 100, state: 'MERGED', title: 'Other PR' },
    });
    expect(extractStateFromJsonString(wrongNumberJson, 99)).toBeNull();
  });
});
