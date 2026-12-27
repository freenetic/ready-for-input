import { isElementVisibleAndFocusable } from '../guards/visibility';
import { querySelectorAllDeep } from '../selector/shadow-dom';
import type { CandidateCategory, TargetCategory } from '../storage/types';
import {
  AI_PROMPT_ASK_REGEX,
  AI_PROMPT_STRONG_REGEX,
  AUTH_AUTOCOMPLETE_REGEX,
  AUTH_CORE_REGEX,
  AUTH_PIN_REGEX,
  COMMENT_REGEX,
  EXPLICIT_SEARCH_CONTEXT_REGEX,
  FILTER_KEYWORDS_REGEX,
  NEWSLETTER_FOOTER_REGEX,
  NEWSLETTER_REGEX,
  PAYMENT_AUTOCOMPLETE_REGEX,
  PAYMENT_REGEX,
  SEARCH_KEYWORDS_REGEX,
  SHORT_QUERY_ATTR_REGEX,
} from './keywords';
import type { DetectionCandidate } from './types';

export const MIN_CONFIDENCE_THRESHOLD = 45;

const ELIGIBLE_INPUT_TYPES = new Set(['', 'text', 'search']);

function getLabelText(el: Element, doc: Document): string {
  const parts: string[] = [];

  if (el.id) {
    try {
      const escaped =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(el.id)
          : el.id.replace(/"/g, '\\"');
      const labels = doc.querySelectorAll(`label[for="${escaped}"]`);
      for (let i = 0; i < labels.length; i += 1) {
        const text = labels[i]?.textContent?.trim();
        if (text) parts.push(text);
      }
    } catch {
      // Ignore invalid selector
    }
  }

  const wrappingLabel = el.closest('label');
  if (wrappingLabel?.textContent) {
    parts.push(wrappingLabel.textContent.trim());
  }

  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    for (const refId of labelledBy.split(/\s+/)) {
      if (!refId) continue;
      const refEl = doc.getElementById(refId);
      if (refEl?.textContent) {
        parts.push(refEl.textContent.trim());
      }
    }
  }

  return parts.join(' ').slice(0, 300);
}

function getFormContextText(form: HTMLFormElement | null): string {
  if (!form) return '';
  const parts: string[] = [];
  if (form.id) parts.push(form.id);
  if (typeof form.className === 'string' && form.className) {
    parts.push(form.className);
  }
  const ariaLabel = form.getAttribute('aria-label');
  if (ariaLabel) parts.push(ariaLabel);
  const action = form.getAttribute('action');
  if (action) parts.push(action);

  const buttons = form.querySelectorAll('button, input[type="submit"]');
  for (let i = 0; i < Math.min(buttons.length, 4); i += 1) {
    const btn = buttons[i];
    if (!btn) continue;
    const text =
      btn.textContent?.trim() ||
      btn.getAttribute('value')?.trim() ||
      btn.getAttribute('aria-label')?.trim();
    if (text) parts.push(text);
  }

  return parts.join(' ').slice(0, 400);
}

function hasSearchLandmarkAncestor(el: Element): boolean {
  let current: Element | null = el;
  let depth = 0;
  while (current && depth < 6) {
    const tag = current.tagName;
    if (tag === 'SEARCH') {
      return true;
    }
    const role = current.getAttribute('role')?.toLowerCase();
    if (role === 'search') {
      return true;
    }
    if (tag === 'FORM' || tag === 'NAV' || tag === 'DIV' || tag === 'SECTION') {
      const idClass = `${current.id || ''} ${
        typeof current.className === 'string' ? current.className : ''
      }`;
      if (/(?:^|[\s_-])search(?:box|bar|form|wrap|container|input)?(?=$|[\s_-])/i.test(idClass)) {
        return true;
      }
    }
    current = current.parentElement;
    depth += 1;
  }
  return false;
}

function hasAdjacentSearchSubmit(el: Element): boolean {
  const form = el.closest('form');
  const container = form ?? el.parentElement;
  if (!container) return false;

  const buttons = container.querySelectorAll(
    'button, input[type="submit"], [role="button"]',
  );
  for (let i = 0; i < buttons.length; i += 1) {
    const btn = buttons[i];
    if (!btn || btn === el) continue;
    if (
      btn.tagName === 'BUTTON' &&
      (btn.getAttribute('type') === 'submit' || !btn.hasAttribute('type'))
    ) {
      return true;
    }
    if (btn.tagName === 'INPUT' && btn.getAttribute('type') === 'submit') {
      return true;
    }
    const btnText = `${btn.textContent ?? ''} ${btn.getAttribute('aria-label') ?? ''} ${btn.getAttribute('title') ?? ''}`;
    if (EXPLICIT_SEARCH_CONTEXT_REGEX.test(btnText)) {
      return true;
    }
  }
  return false;
}

function isEditableDivOrWidget(el: Element): boolean {
  if (el.tagName === 'TEXTAREA') return true;
  if (
    (el as HTMLElement).isContentEditable ||
    (el.hasAttribute('contenteditable') &&
      el.getAttribute('contenteditable')?.toLowerCase() !== 'false')
  ) {
    return true;
  }
  const role = el.getAttribute('role')?.toLowerCase();
  return role === 'textbox';
}

export function classifyAndScoreCandidate(
  el: Element,
  doc: Document,
  win: Window,
): DetectionCandidate {
  const tag = el.tagName;
  const inputType =
    tag === 'INPUT'
      ? ((el as HTMLInputElement).type || 'text').toLowerCase().trim()
      : '';
  const role = (el.getAttribute('role') || '').toLowerCase().trim();
  const ceAttr = el.getAttribute('contenteditable');
  const ceLower = ceAttr !== null ? ceAttr.toLowerCase().trim() : null;
  const isExplicitlyNonEditable = ceLower === 'false';
  const isActiveContentEditable =
    !isExplicitlyNonEditable &&
    ((el as HTMLElement).isContentEditable ||
      ceLower === '' ||
      ceLower === 'true' ||
      ceLower === 'plaintext-only');
  const isEligibleRole =
    !isExplicitlyNonEditable &&
    (role === 'searchbox' || role === 'textbox' || role === 'combobox');

  if (
    tag !== 'INPUT' &&
    tag !== 'TEXTAREA' &&
    !isActiveContentEditable &&
    !isEligibleRole
  ) {
    return {
      element: el,
      category: 'generic',
      score: -100,
      layer: 'heuristic',
      reasons: ['disqualified:non_editable_element'],
    };
  }
  const autocomplete = (el.getAttribute('autocomplete') || '').trim();
  const ariaLabel = el.getAttribute('aria-label') || '';
  const placeholder = el.getAttribute('placeholder') || '';
  const title = el.getAttribute('title') || '';
  const name = el.getAttribute('name') || '';
  const id = el.id || '';
  const testId =
    el.getAttribute('data-testid') || el.getAttribute('data-test') || '';
  const labelText = getLabelText(el, doc);
  const form = el.closest('form');
  const formContext = getFormContextText(form);

  const visibleLabelText = `${ariaLabel} ${placeholder} ${title} ${labelText}`;
  const attrText = `${name} ${id} ${testId}`;
  const combinedText = `${visibleLabelText} ${attrText}`;

  const hasPasswordInForm = Boolean(
    form && form.querySelector('input[type="password"]'),
  );
  const hasExplicitSearchContext =
    inputType === 'search' ||
    role === 'searchbox' ||
    EXPLICIT_SEARCH_CONTEXT_REGEX.test(visibleLabelText);

  // --- Hard Negative Disqualifiers ---
  if (tag === 'INPUT' && inputType === 'password') {
    return {
      element: el,
      category: 'auth',
      score: -100,
      layer: 'heuristic',
      reasons: ['disqualified:password_input'],
    };
  }

  if (AUTH_AUTOCOMPLETE_REGEX.test(autocomplete)) {
    return {
      element: el,
      category: 'auth',
      score: -100,
      layer: 'heuristic',
      reasons: ['disqualified:auth_autocomplete'],
    };
  }

  if (hasPasswordInForm) {
    return {
      element: el,
      category: 'auth',
      score: -100,
      layer: 'heuristic',
      reasons: ['disqualified:password_form_context'],
    };
  }

  if (PAYMENT_AUTOCOMPLETE_REGEX.test(autocomplete)) {
    return {
      element: el,
      category: 'payment',
      score: -100,
      layer: 'heuristic',
      reasons: ['disqualified:payment_autocomplete'],
    };
  }

  if (
    PAYMENT_REGEX.test(combinedText) ||
    (!hasExplicitSearchContext && PAYMENT_REGEX.test(formContext))
  ) {
    return {
      element: el,
      category: 'payment',
      score: -100,
      layer: 'heuristic',
      reasons: ['disqualified:payment_keywords'],
    };
  }

  const inFooter = Boolean(el.closest('footer'));

  if (
    NEWSLETTER_REGEX.test(combinedText) ||
    NEWSLETTER_REGEX.test(formContext) ||
    (inFooter &&
      (inputType === 'email' ||
        NEWSLETTER_FOOTER_REGEX.test(combinedText) ||
        NEWSLETTER_FOOTER_REGEX.test(formContext)))
  ) {
    return {
      element: el,
      category: 'newsletter',
      score: -100,
      layer: 'heuristic',
      reasons: ['disqualified:newsletter'],
    };
  }

  if (tag === 'INPUT' && inputType === 'email') {
    return {
      element: el,
      category: 'auth',
      score: -100,
      layer: 'heuristic',
      reasons: ['disqualified:email_input'],
    };
  }

  if (
    !hasExplicitSearchContext &&
    (AUTH_CORE_REGEX.test(combinedText) || AUTH_CORE_REGEX.test(formContext))
  ) {
    return {
      element: el,
      category: 'auth',
      score: -100,
      layer: 'heuristic',
      reasons: ['disqualified:auth_keywords'],
    };
  }

  if (!hasExplicitSearchContext && AUTH_PIN_REGEX.test(combinedText)) {
    return {
      element: el,
      category: 'auth',
      score: -100,
      layer: 'heuristic',
      reasons: ['disqualified:pin_auth'],
    };
  }

  const hasExplicitPromptCue =
    AI_PROMPT_STRONG_REGEX.test(visibleLabelText) ||
    AI_PROMPT_STRONG_REGEX.test(attrText);

  if (
    isEditableDivOrWidget(el) &&
    !hasExplicitSearchContext &&
    !hasExplicitPromptCue &&
    (COMMENT_REGEX.test(combinedText) || COMMENT_REGEX.test(formContext))
  ) {
    return {
      element: el,
      category: 'comment',
      score: -100,
      layer: 'heuristic',
      reasons: ['disqualified:comment_or_message'],
    };
  }

  // Non-eligible input types (e.g. number, date, tel, url, checkbox, etc.)
  if (tag === 'INPUT' && !ELIGIBLE_INPUT_TYPES.has(inputType)) {
    return {
      element: el,
      category: 'generic',
      score: -100,
      layer: 'heuristic',
      reasons: [`disqualified:input_type_${inputType}`],
    };
  }

  // --- Positive Scoring Signals ---
  let score = 0;
  const reasons: string[] = [];
  let category: CandidateCategory = 'generic';
  let hasSemanticSignal = false;

  if (inputType === 'search' || role === 'searchbox') {
    score += 45;
    category = 'search';
    hasSemanticSignal = true;
    reasons.push('signal:searchbox_or_type_search(+45)');
  }

  if (hasSearchLandmarkAncestor(el)) {
    score += 30;
    if (category === 'generic') category = 'search';
    hasSemanticSignal = true;
    reasons.push('signal:search_landmark(+30)');
  }

  if (SEARCH_KEYWORDS_REGEX.test(visibleLabelText)) {
    score += 35;
    if (category === 'generic') category = 'search';
    hasSemanticSignal = true;
    reasons.push('signal:search_visible_label(+35)');
  } else if (
    SEARCH_KEYWORDS_REGEX.test(attrText) ||
    SHORT_QUERY_ATTR_REGEX.test(name) ||
    SHORT_QUERY_ATTR_REGEX.test(id)
  ) {
    score += 25;
    if (category === 'generic') category = 'search';
    hasSemanticSignal = true;
    reasons.push('signal:search_attr(+25)');
  }

  if (FILTER_KEYWORDS_REGEX.test(visibleLabelText)) {
    score += 35;
    if (category === 'generic') category = 'filter';
    hasSemanticSignal = true;
    reasons.push('signal:filter_visible_label(+35)');
  } else if (FILTER_KEYWORDS_REGEX.test(attrText)) {
    score += 25;
    if (category === 'generic') category = 'filter';
    hasSemanticSignal = true;
    reasons.push('signal:filter_attr(+25)');
  }

  if (isEditableDivOrWidget(el)) {
    if (hasExplicitPromptCue) {
      score += 45;
      category = 'prompt';
      hasSemanticSignal = true;
      reasons.push('signal:ai_prompt_cue(+45)');
    } else if (AI_PROMPT_ASK_REGEX.test(visibleLabelText)) {
      score += 35;
      category = 'prompt';
      hasSemanticSignal = true;
      reasons.push('signal:ai_prompt_ask(+35)');
    }
  }

  if (hasAdjacentSearchSubmit(el)) {
    score += 15;
    reasons.push('signal:adjacent_submit(+15)');
  }

  const rect = el.getBoundingClientRect();
  if (el.closest('header, [role="banner"]')) {
    score += 15;
    reasons.push('signal:header_landmark(+15)');
  } else if (rect.top < 250 && rect.width >= 180) {
    score += 15;
    reasons.push('signal:hero_above_fold(+15)');
  } else if (rect.top < 450 && rect.width >= 180) {
    score += 10;
    reasons.push('signal:upper_viewport(+10)');
  }

  if (inFooter) {
    score -= 35;
    reasons.push('penalty:in_footer(-35)');
  }

  if (rect.width > 0 && rect.width < 90) {
    score -= 20;
    reasons.push('penalty:narrow_input(-20)');
  }

  const vh = win.innerHeight || doc.documentElement?.clientHeight || 800;
  if (rect.top >= vh) {
    score -= 30;
    reasons.push('penalty:below_fold(-30)');
  }

  // Without any search/filter/prompt semantic signal, keep category 'generic'
  if (!hasSemanticSignal) {
    return {
      element: el,
      category: 'generic',
      score: Math.min(score, MIN_CONFIDENCE_THRESHOLD - 1),
      layer: 'heuristic',
      reasons: [...reasons, 'disqualified:no_semantic_signal'],
    };
  }

  return {
    element: el,
    category,
    score,
    layer: 'heuristic',
    reasons,
  };
}

export function collectCandidateElements(doc: Document): Element[] {
  const nodes = querySelectorAllDeep(
    doc,
    'input, textarea, [contenteditable]:not([contenteditable="false"]), [role="searchbox"], [role="textbox"], [role="combobox"]',
  );
  const unique: Element[] = [];
  const seen = new Set<Element>();

  for (const el of nodes) {
    if (seen.has(el)) continue;
    if (el.getAttribute('contenteditable')?.toLowerCase().trim() === 'false') {
      continue;
    }
    seen.add(el);
    unique.push(el);
  }

  return unique;
}

export function scoreHeuristicCandidates(
  doc: Document,
  win: Window,
  allowedCategories?: ReadonlySet<TargetCategory>,
): {
  best: DetectionCandidate | null;
  candidates: DetectionCandidate[];
  rejectedReasons: string[];
} {
  const rawElements = collectCandidateElements(doc);
  const candidates: DetectionCandidate[] = [];
  const rejectedReasons: string[] = [];

  for (const el of rawElements) {
    if (
      !isElementVisibleAndFocusable(el, doc, win, {
        minWidth: 60,
        minHeight: 18,
        requireAboveFold: true,
      })
    ) {
      rejectedReasons.push(`hidden_or_below_fold:${el.tagName.toLowerCase()}`);
      continue;
    }

    const candidate = classifyAndScoreCandidate(el, doc, win);
    if (
      candidate.category === 'auth' ||
      candidate.category === 'payment' ||
      candidate.category === 'newsletter' ||
      candidate.category === 'comment' ||
      candidate.category === 'generic'
    ) {
      rejectedReasons.push(
        `${candidate.category}:${candidate.reasons.join(',')}`,
      );
      continue;
    }

    if (allowedCategories && !allowedCategories.has(candidate.category)) {
      rejectedReasons.push(`category_disabled:${candidate.category}`);
      continue;
    }

    candidates.push(candidate);
  }

  candidates.sort((a, b) => b.score - a.score);
  const top = candidates[0] ?? null;
  if (!top || top.score < MIN_CONFIDENCE_THRESHOLD) {
    if (top) {
      rejectedReasons.push(`below_threshold:${top.score}`);
    }
    return { best: null, candidates, rejectedReasons };
  }

  return { best: top, candidates, rejectedReasons };
}
