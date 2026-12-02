import { parseGitHubPrUrl } from '../core/pr-url';
import { parsePrStateFromDocument } from '../core/github-parser';
import { getBrowser } from '../shared/browser';
import { RuntimeMessageSchema } from '../shared/schemas';
import type { ContentInspectionResponse, PrState } from '../shared/types';

declare global {
  interface Window {
    __PRUNE_CONTENT_INITIALIZED__?: boolean;
  }
}

function initContentScript(): void {
  if (window.__PRUNE_CONTENT_INITIALIZED__) return;
  window.__PRUNE_CONTENT_INITIALIZED__ = true;

  const browser = getBrowser();
  let lastReportedPrKey: string | null = null;
  let lastReportedState: PrState | null = null;
  let inspectDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  let observer: MutationObserver | null = null;

  function inspectCurrentPage(): ContentInspectionResponse | null {
    const currentUrl = window.location.href;
    const pr = parseGitHubPrUrl(currentUrl);
    if (!pr) return null;

    const parsed = parsePrStateFromDocument(document, pr.number);
    return {
      url: currentUrl,
      state: parsed.state,
      ...(parsed.title ? { title: parsed.title } : {}),
      source: parsed.source,
    };
  }

  function evaluateAndNotify(): void {
    const currentUrl = window.location.href;
    const pr = parseGitHubPrUrl(currentUrl);

    if (!pr) {
      lastReportedPrKey = null;
      lastReportedState = null;
      return;
    }

    const inspection = inspectCurrentPage();
    if (!inspection) return;

    if (inspection.state === 'loading' || inspection.state === 'unknown') {
      return;
    }

    const stateChanged =
      lastReportedPrKey !== pr.key || lastReportedState !== inspection.state;

    if (!stateChanged) {
      return;
    }

    lastReportedPrKey = pr.key;
    lastReportedState = inspection.state;

    // Only proactively push when merged (or transitioning into a definite state)
    if (inspection.state === 'merged') {
      void browser.runtime
        .sendMessage({
          type: 'PR_STATE_CHANGED',
          url: inspection.url,
          state: inspection.state,
          ...(inspection.title ? { title: inspection.title } : {}),
          source: inspection.source,
        })
        .catch(() => {
          // Ignore transient errors if extension context is reloading
        });
    }
  }

  function scheduleInspection(delayMs = 150): void {
    if (inspectDebounceTimer) {
      clearTimeout(inspectDebounceTimer);
    }
    inspectDebounceTimer = setTimeout(() => {
      inspectDebounceTimer = null;
      evaluateAndNotify();
    }, delayMs);
  }

  const onNavEvent = (): void => {
    lastReportedState = null;
    scheduleInspection(200);
  };

  browser.runtime.onMessage.addListener((rawMessage: unknown) => {
    const parsed = RuntimeMessageSchema.safeParse(rawMessage);
    if (!parsed.success || parsed.data.type !== 'INSPECT_PR_TAB') {
      return undefined;
    }

    const result = inspectCurrentPage();
    if (!result) {
      return Promise.resolve({
        url: window.location.href,
        state: 'unknown',
        source: 'content-dom-badge',
      } satisfies ContentInspectionResponse);
    }
    return Promise.resolve(result);
  });

  window.addEventListener('turbo:load', onNavEvent);
  window.addEventListener('turbo:render', onNavEvent);
  window.addEventListener('pjax:end', onNavEvent);
  window.addEventListener('popstate', onNavEvent);
  window.addEventListener('hashchange', onNavEvent);

  const startObserver = (): void => {
    if (observer || !document.body) return;
    observer = new MutationObserver(() => {
      if (parseGitHubPrUrl(window.location.href)) {
        scheduleInspection(250);
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'title', 'aria-label'],
    });
  };

  const cleanup = (): void => {
    if (inspectDebounceTimer) {
      clearTimeout(inspectDebounceTimer);
      inspectDebounceTimer = null;
    }
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    window.removeEventListener('turbo:load', onNavEvent);
    window.removeEventListener('turbo:render', onNavEvent);
    window.removeEventListener('pjax:end', onNavEvent);
    window.removeEventListener('popstate', onNavEvent);
    window.removeEventListener('hashchange', onNavEvent);
    window.removeEventListener('pagehide', cleanup);
  };

  window.addEventListener('pagehide', cleanup);

  startObserver();
  scheduleInspection(100);
}

initContentScript();
