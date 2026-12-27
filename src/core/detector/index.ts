import { isElementVisibleAndFocusable } from '../guards/visibility';
import { resolveSelector, validateSelector } from '../selector/resolver';
import { normalizeHostname } from '../storage/migrations';
import type { OverridesStore, TargetCategory } from '../storage/types';
import { classifyAndScoreCandidate, scoreHeuristicCandidates } from './scorer';
import { findSiteRuleMatch } from './site-rules';
import type { DetectOptions, DetectionResult } from './types';

export function getOverrideSelectorForHost(
  hostname: string,
  overrides: OverridesStore,
): string | null {
  const normalized = normalizeHostname(hostname);
  if (!normalized || !Object.hasOwn(overrides.selectors, normalized)) {
    return null;
  }
  const selector = overrides.selectors[normalized];
  if (!selector || !validateSelector(selector).valid) {
    return null;
  }
  return selector;
}

export function hasValidOverride(
  hostname: string,
  overrides: OverridesStore,
): boolean {
  return getOverrideSelectorForHost(hostname, overrides) !== null;
}

export function detectBestInput(options: DetectOptions): DetectionResult {
  const { doc, win, hostname, overrides, targetCategories, waitForOverride } =
    options;
  const normalizedHost =
    normalizeHostname(hostname) ?? hostname.toLowerCase().replace(/\.+$/, '');
  const allowedSet: ReadonlySet<TargetCategory> | undefined =
    targetCategories && targetCategories.length > 0
      ? new Set(targetCategories)
      : undefined;

  // Layer 1: Custom pinned selector for current hostname
  const overrideSelector = getOverrideSelectorForHost(normalizedHost, overrides);
  if (overrideSelector) {
    const el = resolveSelector(doc, overrideSelector);
    if (
      el &&
      isElementVisibleAndFocusable(el, doc, win, {
        minWidth: 1,
        minHeight: 1,
      })
    ) {
      const classified = classifyAndScoreCandidate(el, doc, win);
      const category =
        classified.category === 'prompt' || classified.category === 'filter'
          ? classified.category
          : 'search';
      return {
        matched: true,
        element: el,
        category,
        layer: 'override',
        score: 1000,
        rejectedReasons: [],
      };
    }

    if (waitForOverride) {
      return {
        matched: false,
        element: null,
        category: null,
        layer: null,
        score: 0,
        pendingOverride: true,
        rejectedReasons: ['override_pending_hydration'],
      };
    }
  }

  // Layer 2: Curated bundled top-site rules
  const siteRuleMatch = findSiteRuleMatch(doc, win, normalizedHost, allowedSet);
  if (siteRuleMatch) {
    return {
      matched: true,
      element: siteRuleMatch.element,
      category: siteRuleMatch.category,
      layer: 'site-rule',
      score: 500,
      rejectedReasons: [],
    };
  }

  // Layer 3: General DOM heuristic scorer
  const heuristic = scoreHeuristicCandidates(doc, win, allowedSet);
  if (heuristic.best) {
    return {
      matched: true,
      element: heuristic.best.element,
      category: heuristic.best.category,
      layer: 'heuristic',
      score: heuristic.best.score,
      rejectedReasons: heuristic.rejectedReasons,
    };
  }

  return {
    matched: false,
    element: null,
    category: null,
    layer: null,
    score: 0,
    rejectedReasons: heuristic.rejectedReasons,
  };
}

export type {
  DetectOptions,
  DetectionCandidate,
  DetectionLayer,
  DetectionResult,
  SiteRule,
} from './types';
export { BUNDLED_SITE_RULES, findSiteRuleMatch } from './site-rules';
export {
  MIN_CONFIDENCE_THRESHOLD,
  classifyAndScoreCandidate,
  collectCandidateElements,
  scoreHeuristicCandidates,
} from './scorer';
