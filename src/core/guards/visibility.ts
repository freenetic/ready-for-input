import { getDeepActiveElement } from '../selector/shadow-dom';

export interface VisibilityOptions {
  minWidth?: number;
  minHeight?: number;
  requireAboveFold?: boolean;
}

export function isTabVisible(doc: Document): boolean {
  return doc.visibilityState === 'visible';
}

function getParentAcrossShadow(el: Element): Element | null {
  if (el.parentElement) {
    return el.parentElement;
  }
  const root = el.getRootNode();
  if (root && 'host' in root && (root as ShadowRoot).host instanceof Element) {
    return (root as ShadowRoot).host;
  }
  return null;
}

function isSrOnlyClipped(style: CSSStyleDeclaration, rect: DOMRect): boolean {
  if (rect.width <= 2 && rect.height <= 2) {
    return true;
  }
  if (
    (rect.width <= 2 || rect.height <= 2) &&
    style.overflow === 'hidden'
  ) {
    return true;
  }
  const clip = style.clip?.replace(/\s+/g, '');
  if (clip === 'rect(0px,0px,0px,0px)' || clip === 'rect(0,0,0,0)') {
    return true;
  }
  const clipPath = style.clipPath?.replace(/\s+/g, '').toLowerCase();
  if (clipPath === 'inset(50%)' || clipPath === 'inset(100%)') {
    return true;
  }
  return false;
}

function isNativeControlOrEditable(el: Element): boolean {
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (
    (el as HTMLElement).isContentEditable ||
    (el.hasAttribute('contenteditable') &&
      el.getAttribute('contenteditable')?.toLowerCase() !== 'false')
  ) {
    return true;
  }
  return false;
}

export function isElementVisibleAndFocusable(
  el: Element,
  doc: Document,
  win: Window,
  options: VisibilityOptions = {},
): boolean {
  if (!el || !el.isConnected) {
    return false;
  }

  const tag = el.tagName;
  if (tag === 'INPUT') {
    const input = el as HTMLInputElement;
    if (input.type?.toLowerCase() === 'hidden') {
      return false;
    }
    if (input.disabled || input.readOnly) {
      return false;
    }
  } else if (tag === 'TEXTAREA') {
    const ta = el as HTMLTextAreaElement;
    if (ta.disabled || ta.readOnly) {
      return false;
    }
  }

  if (
    el.hasAttribute('disabled') ||
    el.hasAttribute('readonly') ||
    el.hasAttribute('hidden') ||
    el.hasAttribute('inert') ||
    el.getAttribute('aria-hidden') === 'true' ||
    el.getAttribute('aria-disabled') === 'true'
  ) {
    return false;
  }

  // Non-native ARIA widget must be explicitly focusable via tabindex or contenteditable
  if (!isNativeControlOrEditable(el)) {
    const tabIdx = el.getAttribute('tabindex');
    if (tabIdx === null || Number.isNaN(Number(tabIdx)) || Number(tabIdx) < 0) {
      return false;
    }
  }

  // Walk ancestors (crossing shadow boundaries) for hidden/inert/aria-hidden/styles
  let current: Element | null = el;
  while (current) {
    if (
      current.hasAttribute('hidden') ||
      current.hasAttribute('inert') ||
      current.getAttribute('aria-hidden') === 'true' ||
      current.getAttribute('aria-disabled') === 'true'
    ) {
      return false;
    }

    try {
      const style = win.getComputedStyle(current);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.opacity === '0'
      ) {
        return false;
      }
    } catch {
      // Ignore getComputedStyle errors
    }

    if (current === doc.documentElement) {
      break;
    }
    current = getParentAcrossShadow(current);
  }

  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return false;
  }

  try {
    const selfStyle = win.getComputedStyle(el);
    if (isSrOnlyClipped(selfStyle, rect)) {
      return false;
    }
  } catch {
    // Ignore
  }

  if (
    typeof options.minWidth === 'number' &&
    rect.width < options.minWidth
  ) {
    return false;
  }

  if (
    typeof options.minHeight === 'number' &&
    rect.height < options.minHeight
  ) {
    return false;
  }

  if (options.requireAboveFold) {
    const vh = win.innerHeight || doc.documentElement?.clientHeight || 800;
    if (rect.top >= vh * 1.15 || rect.bottom <= 0) {
      return false;
    }
  }

  return true;
}

export function isElementFocused(el: Element, doc: Document): boolean {
  return getDeepActiveElement(doc) === el;
}
