import { querySelectorAllDeep } from '../selector/shadow-dom';

const MODAL_SELECTORS =
  '[role="dialog"][aria-modal="true"], [aria-modal="true"], dialog[open]';

export function hasBlockingModal(doc: Document, win: Window): boolean {
  const vw = win.innerWidth || doc.documentElement?.clientWidth || 0;
  const vh = win.innerHeight || doc.documentElement?.clientHeight || 0;
  const viewportArea = vw * vh;

  const candidates = new Set<Element>(
    querySelectorAllDeep(doc, MODAL_SELECTORS),
  );

  // Also attempt dialog:modal in an isolated try/catch (unsupported in jsdom)
  try {
    const modalEls = querySelectorAllDeep(doc, 'dialog:modal');
    for (const el of modalEls) {
      candidates.add(el);
    }
  } catch {
    // Ignore unsupported pseudo-class error
  }

  for (const el of candidates) {
    if (!el.isConnected) continue;
    if (el.hasAttribute('hidden')) continue;
    if (el.getAttribute('aria-hidden') === 'true') continue;

    let style: CSSStyleDeclaration | null = null;
    try {
      style = win.getComputedStyle(el);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.opacity === '0'
      ) {
        continue;
      }
    } catch {
      style = null;
    }

    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      continue;
    }

    if (vw > 0 && vh > 0 && viewportArea > 0) {
      const interLeft = Math.max(rect.left, 0);
      const interTop = Math.max(rect.top, 0);
      const interRight = Math.min(rect.right, vw);
      const interBottom = Math.min(rect.bottom, vh);
      const interArea =
        Math.max(0, interRight - interLeft) *
        Math.max(0, interBottom - interTop);

      if (interArea / viewportArea >= 0.25) {
        return true;
      }

      // Centered blocking dialog overlay (e.g., fixed/dialog covering center)
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const isCentered =
        centerX >= vw * 0.2 &&
        centerX <= vw * 0.8 &&
        centerY >= vh * 0.15 &&
        centerY <= vh * 0.85;
      const isOverlayElement =
        el.tagName === 'DIALOG' ||
        style?.position === 'fixed' ||
        el.getAttribute('role') === 'dialog';

      if (
        isOverlayElement &&
        isCentered &&
        rect.width >= 200 &&
        rect.height >= 120
      ) {
        return true;
      }
    } else if (rect.width >= 200 && rect.height >= 120) {
      return true;
    }
  }

  return false;
}
