import { getDeepActiveElement } from '../selector/shadow-dom';
import { isExcludedAppHost } from './exclusions';
import { isMediaPlayerPage } from './media';
import { hasBlockingModal } from './modal';
import type { GuardResult, SafetyGuardContext } from './types';
import { isTabVisible } from './visibility';

const INTERACTIVE_ROLES = new Set([
  'textbox',
  'searchbox',
  'combobox',
  'button',
  'link',
  'menuitem',
]);

export function isEditableOrInteractive(el: Element): boolean {
  const tag = el.tagName;
  if (tag === 'INPUT') {
    return (el as HTMLInputElement).type?.toLowerCase() !== 'hidden';
  }
  if (
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    tag === 'BUTTON' ||
    tag === 'SUMMARY'
  ) {
    return true;
  }
  if (tag === 'A' && el.hasAttribute('href')) {
    return true;
  }
  if (
    (el as HTMLElement).isContentEditable ||
    (el.hasAttribute('contenteditable') &&
      el.getAttribute('contenteditable')?.toLowerCase() !== 'false')
  ) {
    return true;
  }
  const role = el.getAttribute('role')?.toLowerCase();
  if (role && INTERACTIVE_ROLES.has(role)) {
    return true;
  }
  const tabindex = el.getAttribute('tabindex');
  if (tabindex !== null && tabindex !== '-1') {
    return true;
  }
  return false;
}

export function isAlreadyFocused(doc: Document): boolean {
  const active = getDeepActiveElement(doc);
  if (!active || active === doc.body || active === doc.documentElement) {
    return false;
  }
  return isEditableOrInteractive(active);
}

export function runSafetyGuards(ctx: SafetyGuardContext): GuardResult {
  if (!ctx.config.enabled) {
    return { allowed: false, code: 'paused_global' };
  }

  const host = ctx.hostname.toLowerCase().replace(/\.+$/, '');
  if (host && ctx.pausedHosts.includes(host)) {
    return { allowed: false, code: 'paused_site' };
  }

  if (ctx.config.builtinExclusions) {
    if (isExcludedAppHost(host, ctx.pathname)) {
      return { allowed: false, code: 'skipped_excluded_app' };
    }
    if (isMediaPlayerPage(ctx.doc, ctx.win, host, ctx.pathname)) {
      return { allowed: false, code: 'skipped_media_player' };
    }
  }

  if (!isTabVisible(ctx.doc)) {
    return { allowed: false, code: 'skipped_hidden_tab' };
  }

  if (!ctx.bypassInteractionGuard && ctx.userInteracted) {
    return { allowed: false, code: 'skipped_user_interacted' };
  }

  if (isAlreadyFocused(ctx.doc)) {
    return { allowed: false, code: 'skipped_already_focused' };
  }

  if (hasBlockingModal(ctx.doc, ctx.win)) {
    return { allowed: false, code: 'skipped_modal_open' };
  }

  return { allowed: true };
}

export type {
  GuardRejectionCode,
  GuardResult,
  SafetyGuardContext,
} from './types';
export { isExcludedAppHost } from './exclusions';
export {
  hasLargeVisibleVideo,
  isMediaPlayerPage,
  isMediaPlayerUrl,
} from './media';
export {
  isElementFocused,
  isElementVisibleAndFocusable,
  isTabVisible,
  type VisibilityOptions,
} from './visibility';
export { InteractionTracker } from './interaction';
export { hasBlockingModal } from './modal';
export { getSiteKey } from './site-key';
