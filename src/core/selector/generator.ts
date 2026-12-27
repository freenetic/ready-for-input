import {
  MAX_SELECTOR_LENGTH,
  MAX_SELECTOR_SEGMENTS,
  resolveSelector,
  resolveSelectorAll,
  validateSelector,
} from './resolver';

const UNSTABLE_ID_REGEX =
  /^(:r[0-9a-z]+:|radix-|headlessui-|mui-|ember\d+|react-aria)/i;

const STABLE_ATTRS = [
  'data-testid',
  'data-test',
  'data-qa',
  'name',
  'aria-label',
  'placeholder',
  'type',
  'role',
] as const;

function escapeCssIdent(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`);
}

function escapeAttrValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function isUniqueInRoot(
  root: Document | ShadowRoot,
  selector: string,
  target: Element,
): boolean {
  try {
    const matches = root.querySelectorAll(selector);
    return matches.length === 1 && matches[0] === target;
  } catch {
    return false;
  }
}

function getNthOfTypeIndex(el: Element): number {
  const tagName = el.tagName;
  let index = 1;
  let sibling = el.previousElementSibling;
  while (sibling) {
    if (sibling.tagName === tagName) {
      index += 1;
    }
    sibling = sibling.previousElementSibling;
  }
  return index;
}

function hasSameTagSiblings(el: Element): boolean {
  const tagName = el.tagName;
  let prev = el.previousElementSibling;
  while (prev) {
    if (prev.tagName === tagName) return true;
    prev = prev.previousElementSibling;
  }
  let next = el.nextElementSibling;
  while (next) {
    if (next.tagName === tagName) return true;
    next = next.nextElementSibling;
  }
  return false;
}

function buildStepDescriptor(el: Element): string {
  const tag = el.tagName.toLowerCase();

  if (el.id && !UNSTABLE_ID_REGEX.test(el.id)) {
    return `${tag}#${escapeCssIdent(el.id)}`;
  }

  for (const attr of ['data-testid', 'data-test', 'data-qa', 'name'] as const) {
    const val = el.getAttribute(attr);
    if (val && val.length <= 80 && !/[\r\n]/.test(val)) {
      return `${tag}[${attr}="${escapeAttrValue(val)}"]`;
    }
  }

  if (hasSameTagSiblings(el)) {
    return `${tag}:nth-of-type(${getNthOfTypeIndex(el)})`;
  }

  return tag;
}

function generateSegmentForRoot(
  target: Element,
  root: Document | ShadowRoot,
): string | null {
  const tag = target.tagName.toLowerCase();

  // 1. Prefer stable #id
  if (target.id && !UNSTABLE_ID_REGEX.test(target.id)) {
    const idSel = `#${escapeCssIdent(target.id)}`;
    if (isUniqueInRoot(root, idSel, target)) {
      return idSel;
    }
  }

  // 2. Stable single attributes
  for (const attr of STABLE_ATTRS) {
    const val = target.getAttribute(attr);
    if (!val || val.length > 100 || /[\r\n]/.test(val)) continue;
    const attrSel = `${tag}[${attr}="${escapeAttrValue(val)}"]`;
    if (isUniqueInRoot(root, attrSel, target)) {
      return attrSel;
    }
  }

  // 3. Pair two stable attributes when single attribute isn't unique
  for (let i = 0; i < STABLE_ATTRS.length; i += 1) {
    const a1 = STABLE_ATTRS[i];
    if (!a1) continue;
    const v1 = target.getAttribute(a1);
    if (!v1 || v1.length > 60 || /[\r\n]/.test(v1)) continue;

    for (let j = i + 1; j < STABLE_ATTRS.length; j += 1) {
      const a2 = STABLE_ATTRS[j];
      if (!a2) continue;
      const v2 = target.getAttribute(a2);
      if (!v2 || v2.length > 60 || /[\r\n]/.test(v2)) continue;

      const pairSel = `${tag}[${a1}="${escapeAttrValue(v1)}"][${a2}="${escapeAttrValue(v2)}"]`;
      if (isUniqueInRoot(root, pairSel, target)) {
        return pairSel;
      }
    }
  }

  // 4. Ancestor-anchored CSS path within this root
  const parts: string[] = [];
  let current: Element | null = target;
  let steps = 0;

  while (current && steps < 12) {
    const step = buildStepDescriptor(current);
    parts.unshift(step);
    const candidate = parts.join(' > ');
    if (isUniqueInRoot(root, candidate, target)) {
      return candidate;
    }

    // Stop climbing if we hit a unique stable ID anchor inside the root
    if (
      current !== target &&
      current.id &&
      !UNSTABLE_ID_REGEX.test(current.id) &&
      isUniqueInRoot(root, `#${escapeCssIdent(current.id)}`, current)
    ) {
      parts[0] = `#${escapeCssIdent(current.id)}`;
      const anchored = parts.join(' > ');
      if (isUniqueInRoot(root, anchored, target)) {
        return anchored;
      }
    }

    current = current.parentElement;
    steps += 1;
  }

  // 5. Last resort: unstable ID if it is unique
  if (target.id) {
    const fallbackId = `#${escapeCssIdent(target.id)}`;
    if (isUniqueInRoot(root, fallbackId, target)) {
      return fallbackId;
    }
  }

  return null;
}

export function generateSelector(
  target: Element,
  doc: Document,
): string | null {
  if (!target || !doc) {
    return null;
  }

  // Build chain of (element, root) pairs from outermost host down to target
  const chain: Array<{ element: Element; root: Document | ShadowRoot }> = [];
  let current: Element | null = target;

  while (current) {
    const rootNode = current.getRootNode();
    if (rootNode === doc) {
      chain.unshift({ element: current, root: doc });
      break;
    }

    if (
      typeof ShadowRoot !== 'undefined' &&
      rootNode instanceof ShadowRoot &&
      rootNode.mode === 'open'
    ) {
      chain.unshift({ element: current, root: rootNode });
      current = rootNode.host;
      continue;
    }

    // Fallback check when ShadowRoot global check isn't matched (e.g. cross-realm)
    if (
      rootNode &&
      'host' in rootNode &&
      (rootNode as ShadowRoot).host instanceof Element &&
      (rootNode as ShadowRoot).host.shadowRoot === rootNode
    ) {
      const sr = rootNode as ShadowRoot;
      chain.unshift({ element: current, root: sr });
      current = sr.host;
      continue;
    }

    return null;
  }

  if (chain.length === 0 || chain.length > MAX_SELECTOR_SEGMENTS) {
    return null;
  }

  const segments: string[] = [];
  for (const link of chain) {
    const seg = generateSegmentForRoot(link.element, link.root);
    if (!seg) {
      return null;
    }
    segments.push(seg);
  }

  const fullSelector = segments.join(' >>> ');
  if (fullSelector.length > MAX_SELECTOR_LENGTH) {
    return null;
  }

  if (!validateSelector(fullSelector).valid) {
    return null;
  }

  const allMatches = resolveSelectorAll(doc, fullSelector);
  if (allMatches.length !== 1 || resolveSelector(doc, fullSelector) !== target) {
    return null;
  }

  return fullSelector;
}
