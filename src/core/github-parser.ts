import type { PrDetectionSource, PrState } from '../shared/types';

export interface ParsedPrPageResult {
  state: PrState;
  title?: string;
  source: PrDetectionSource;
}

const VALID_JSON_STATES = new Set(['MERGED', 'OPEN', 'CLOSED']);

function mapStructuredStateString(raw: unknown): PrState | null {
  if (typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase();
  if (!VALID_JSON_STATES.has(upper)) return null;
  if (upper === 'MERGED') return 'merged';
  if (upper === 'CLOSED') return 'closed';
  if (upper === 'OPEN') return 'open';
  return null;
}

function findPullRequestPayloadInObject(
  value: unknown,
  expectedPrNumber?: number,
  depth = 0,
): { state: PrState; title?: string } | null {
  if (depth > 8 || value === null || typeof value !== 'object') return null;

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findPullRequestPayloadInObject(item, expectedPrNumber, depth + 1);
      if (found) return found;
    }
    return null;
  }

  const record = value as Record<string, unknown>;
  const recordNumber = typeof record.number === 'number' ? record.number : undefined;
  const numberMatches = expectedPrNumber === undefined || recordNumber === undefined || recordNumber === expectedPrNumber;

  if (numberMatches) {
    // Pattern 1: { merged: true/false, state: "closed" | "open" | "MERGED", merged_at?: ... }
    if (typeof record.merged === 'boolean') {
      const title = typeof record.title === 'string' ? record.title.trim() : undefined;
      if (record.merged === true) {
        return title ? { state: 'merged', title } : { state: 'merged' };
      }
      if (typeof record.state === 'string') {
        const lower = record.state.toLowerCase();
        if (lower === 'closed') {
          return title ? { state: 'closed', title } : { state: 'closed' };
        }
        if (lower === 'open') {
          return title ? { state: 'open', title } : { state: 'open' };
        }
      }
    }

    // Pattern 2: GitHub GraphQL/embedded React payload: { state: "MERGED" | "OPEN" | "CLOSED", mergedAt?: ... }
    if (typeof record.state === 'string' && ('mergedAt' in record || 'isDraft' in record || 'headRefName' in record || 'baseRefName' in record || recordNumber !== undefined)) {
      const mapped = mapStructuredStateString(record.state);
      if (mapped) {
        // Double-check mergedAt consistency if closed
        if (mapped === 'closed' && typeof record.mergedAt === 'string' && record.mergedAt.length > 0) {
          const title = typeof record.title === 'string' ? record.title.trim() : undefined;
          return title ? { state: 'merged', title } : { state: 'merged' };
        }
        const title = typeof record.title === 'string' ? record.title.trim() : undefined;
        return title ? { state: mapped, title } : { state: mapped };
      }
    }
  }

  // Recurse into known GitHub payload keys first, then general keys
  const priorityKeys = ['payload', 'pullRequest', 'pull_request', 'issue', 'data', 'props', 'initialData'];
  for (const key of priorityKeys) {
    if (key in record) {
      const found = findPullRequestPayloadInObject(record[key], expectedPrNumber, depth + 1);
      if (found) return found;
    }
  }

  for (const [key, child] of Object.entries(record)) {
    if (priorityKeys.includes(key)) continue;
    if (child && typeof child === 'object') {
      const found = findPullRequestPayloadInObject(child, expectedPrNumber, depth + 1);
      if (found) return found;
    }
  }

  return null;
}

export function extractStateFromJsonString(
  jsonText: string,
  expectedPrNumber?: number,
): { state: PrState; title?: string } | null {
  try {
    const parsed: unknown = JSON.parse(jsonText);
    return findPullRequestPayloadInObject(parsed, expectedPrNumber);
  } catch {
    return null;
  }
}

function classifyBadgeElement(el: Element): PrState | null {
  const classList = el.classList;
  const text = (el.textContent ?? '').trim().toLowerCase();
  const titleAttr = (el.getAttribute('title') ?? '').trim().toLowerCase();
  const ariaLabel = (el.getAttribute('aria-label') ?? '').trim().toLowerCase();
  const combinedLabel = `${text} ${titleAttr} ${ariaLabel}`;

  // Reject loading / busy indicators
  if (el.getAttribute('aria-busy') === 'true' || classList.contains('is-loading')) {
    return 'loading';
  }

  // Merged requires explicit merged class or merged label, and must NOT say closed/open
  const hasMergedSignal =
    classList.contains('State--merged') ||
    /\bmerged\b/.test(text) ||
    /status:\s*merged\b/.test(titleAttr) ||
    /\bmerged\b/.test(ariaLabel);

  const hasClosedSignal =
    classList.contains('State--closed') ||
    /\bclosed\b/.test(text) ||
    /status:\s*closed\b/.test(titleAttr);

  const hasOpenSignal =
    classList.contains('State--open') ||
    classList.contains('State--draft') ||
    /\bopen\b|\bdraft\b/.test(text) ||
    /status:\s*(open|draft)\b/.test(titleAttr);

  // Conflict check: never guess merged if conflicting signals appear on the same badge
  if (hasMergedSignal && !hasClosedSignal && !hasOpenSignal) {
    return 'merged';
  }
  if (hasClosedSignal && !hasMergedSignal && !hasOpenSignal) {
    return 'closed';
  }
  if (hasOpenSignal && !hasMergedSignal && !hasClosedSignal) {
    return 'open';
  }

  // Fallback for exact text match when no State--* class is present (e.g., React Primer Label)
  if (combinedLabel.trim() === 'merged') return 'merged';
  if (combinedLabel.trim() === 'closed') return 'closed';
  if (combinedLabel.trim() === 'open' || combinedLabel.trim() === 'draft') return 'open';

  return null;
}

function extractTitleFromDocument(doc: Document): string | undefined {
  const selectors = [
    '.gh-header-title .js-issue-title',
    '[data-testid="issue-title"]',
    'h1 bdi.js-issue-title',
    '.gh-header-title',
  ];

  for (const selector of selectors) {
    const el = doc.querySelector(selector);
    const text = el?.textContent?.trim();
    if (text) return text;
  }

  const docTitle = doc.title?.trim();
  if (docTitle) {
    const cleaned = docTitle.replace(/\s*·\s*Pull Request #\d+.*$/i, '').trim();
    if (cleaned) return cleaned;
  }

  return undefined;
}

export function parsePrStateFromDocument(
  doc: Document,
  expectedPrNumber?: number,
): ParsedPrPageResult {
  const title = extractTitleFromDocument(doc);

  // Check if the page is visibly still loading/hydrating
  if (doc.readyState === 'loading') {
    return title
      ? { state: 'loading', title, source: 'content-dom-badge' }
      : { state: 'loading', source: 'content-dom-badge' };
  }

  // 1. Highest priority: Structured embedded JSON scripts (GitHub React / Turbo payloads)
  const jsonScripts = doc.querySelectorAll(
    'script[type="application/json"][data-target*="embeddedData"], script[type="application/json"][data-prune-pr], script[type="application/json"]',
  );
  for (const script of jsonScripts) {
    const content = script.textContent?.trim();
    if (!content) continue;
    const found = extractStateFromJsonString(content, expectedPrNumber);
    if (found) {
      const resolvedTitle = found.title ?? title;
      return resolvedTitle
        ? { state: found.state, title: resolvedTitle, source: 'content-embedded-json' }
        : { state: found.state, source: 'content-embedded-json' };
    }
  }

  // 2. Second priority: Structured Primer State badge selectors
  const badgeCandidates = doc.querySelectorAll(
    '.gh-header-meta .State, [data-testid="header-state"], [data-testid="state-badge"], .State--merged, .State--closed, .State--open, .State--draft, span.State',
  );

  const detectedStates = new Set<PrState>();
  for (const badge of badgeCandidates) {
    const state = classifyBadgeElement(badge);
    if (state) detectedStates.add(state);
  }

  if (detectedStates.has('loading')) {
    return title
      ? { state: 'loading', title, source: 'content-dom-badge' }
      : { state: 'loading', source: 'content-dom-badge' };
  }

  // Only accept if all detected header badges agree unambiguously!
  if (detectedStates.size === 1) {
    const [singleState] = detectedStates;
    if (singleState) {
      return title
        ? { state: singleState, title, source: 'content-dom-badge' }
        : { state: singleState, source: 'content-dom-badge' };
    }
  }

  // Ambiguous or missing
  return title
    ? { state: 'unknown', title, source: 'content-dom-badge' }
    : { state: 'unknown', source: 'content-dom-badge' };
}

function decodeBasicHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

/**
 * Service-worker-safe HTML parser (does not require DOMParser, which is absent in MV3 Service Workers).
 */
export function parsePrStateFromHtml(
  html: string,
  expectedPrNumber?: number,
): ParsedPrPageResult {
  if (!html || typeof html !== 'string') {
    return { state: 'unknown', source: 'github-html' };
  }

  // Extract <title>
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const fallbackTitle = titleMatch?.[1]
    ? decodeBasicHtmlEntities(titleMatch[1]).replace(/\s*·\s*Pull Request #\d+.*$/i, '').trim()
    : undefined;

  // 1. Check embedded <script type="application/json"> payloads
  const scriptRegex = /<script\b[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let scriptMatch: RegExpExecArray | null;
  while ((scriptMatch = scriptRegex.exec(html)) !== null) {
    const jsonText = scriptMatch[1]?.trim();
    if (!jsonText) continue;
    const found = extractStateFromJsonString(jsonText, expectedPrNumber);
    if (found) {
      const title = found.title ?? fallbackTitle;
      return title
        ? { state: found.state, title, source: 'github-html' }
        : { state: found.state, source: 'github-html' };
    }
  }

  // 2. Check structured Primer state badges in HTML
  const hasMergedBadge = /\bclass=["'][^"']*\bState--merged\b[^"']*["']/i.test(html);
  const hasClosedBadge = /\bclass=["'][^"']*\bState--closed\b[^"']*["']/i.test(html);
  const hasOpenBadge = /\bclass=["'][^"']*\bState--open\b[^"']*["']|\bclass=["'][^"']*\bState--draft\b[^"']*["']/i.test(
    html,
  );

  const signals = [
    hasMergedBadge ? 'merged' : null,
    hasClosedBadge ? 'closed' : null,
    hasOpenBadge ? 'open' : null,
  ].filter((s): s is 'merged' | 'closed' | 'open' => s !== null);

  if (signals.length === 1 && signals[0]) {
    return fallbackTitle
      ? { state: signals[0], title: fallbackTitle, source: 'github-html' }
      : { state: signals[0], source: 'github-html' };
  }

  return fallbackTitle
    ? { state: 'unknown', title: fallbackTitle, source: 'github-html' }
    : { state: 'unknown', source: 'github-html' };
}
