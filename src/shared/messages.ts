import type { DetectionLayer } from '../core/detector/types';
import { ALL_FOCUS_FREQUENCIES } from '../core/storage/defaults';
import type {
  CandidateCategory,
  FocusFrequency,
} from '../core/storage/types';

const VALID_FREQUENCIES = new Set<string>(ALL_FOCUS_FREQUENCIES);

export type FocusStatusCode =
  | 'focused'
  | 'paused_global'
  | 'paused_site'
  | 'skipped_excluded_app'
  | 'skipped_media_player'
  | 'skipped_hidden_tab'
  | 'skipped_user_interacted'
  | 'skipped_already_focused'
  | 'skipped_modal_open'
  | 'skipped_already_visited_site'
  | 'skipped_already_visited_tab'
  | 'skipped_no_match'
  | 'skipped_focus_failed'
  | 'restricted_page';

export interface FocusStatus {
  code: FocusStatusCode;
  hostname: string;
  category: CandidateCategory | null;
  layer: DetectionLayer | null;
  hasOverride: boolean;
  message: string;
  updatedAt: number;
}

export interface TabLoadClaimResponse {
  allowed: boolean;
  code?: 'skipped_already_visited_site' | 'skipped_already_visited_tab';
}

export type RuntimeMessage =
  | { type: 'rfi:status-update'; status: FocusStatus }
  | { type: 'rfi:get-status' }
  | { type: 'rfi:refocus-now'; bypassInteractionGuard?: boolean }
  | { type: 'rfi:start-picker' }
  | { type: 'rfi:cancel-picker' }
  | { type: 'rfi:clear-override'; hostname: string }
  | {
      type: 'rfi:claim-tab-load';
      hostname: string;
      frequency: FocusFrequency;
      isBackForward?: boolean;
    }
  | { type: 'rfi:reset-tab-visit'; tabId?: number };

export function formatStatusMessage(
  code: FocusStatusCode,
  category: CandidateCategory | null = null,
  layer: DetectionLayer | null = null,
): string {
  switch (code) {
    case 'focused': {
      if (category === 'prompt') return 'Focused AI prompt box';
      if (category === 'filter') return 'Focused filter box';
      if (category === 'search') return 'Focused search box';
      if (layer === 'override') return 'Focused pinned box';
      return 'Focused text box';
    }
    case 'paused_global':
      return 'Paused globally';
    case 'paused_site':
      return 'Paused on this site';
    case 'skipped_excluded_app':
      return 'Skipped: excluded web app';
    case 'skipped_media_player':
      return 'Skipped: video player page';
    case 'skipped_hidden_tab':
      return 'Skipped: hidden tab';
    case 'skipped_user_interacted':
      return 'Skipped: you interacted first';
    case 'skipped_already_focused':
      return 'Skipped: already focused';
    case 'skipped_modal_open':
      return 'Skipped: popup dialog open';
    case 'skipped_already_visited_site':
      return 'Skipped: only first page per site';
    case 'skipped_already_visited_tab':
      return 'Skipped: only first page per tab';
    case 'skipped_no_match':
      return 'No text box found';
    case 'skipped_focus_failed':
      return 'Could not focus box';
    case 'restricted_page':
      return 'Browser system page';
  }
}

export function isRuntimeMessage(value: unknown): value is RuntimeMessage {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const msg = value as { type?: unknown };
  if (typeof msg.type !== 'string') {
    return false;
  }

  switch (msg.type) {
    case 'rfi:get-status':
    case 'rfi:start-picker':
    case 'rfi:cancel-picker':
      return true;
    case 'rfi:refocus-now':
      return (
        !('bypassInteractionGuard' in msg) ||
        typeof (msg as { bypassInteractionGuard?: unknown })
          .bypassInteractionGuard === 'boolean' ||
        (msg as { bypassInteractionGuard?: unknown }).bypassInteractionGuard ===
          undefined
      );
    case 'rfi:clear-override':
      return typeof (msg as { hostname?: unknown }).hostname === 'string';
    case 'rfi:claim-tab-load': {
      const claim = msg as {
        hostname?: unknown;
        frequency?: unknown;
        isBackForward?: unknown;
      };
      return (
        typeof claim.hostname === 'string' &&
        typeof claim.frequency === 'string' &&
        VALID_FREQUENCIES.has(claim.frequency) &&
        (claim.isBackForward === undefined ||
          typeof claim.isBackForward === 'boolean')
      );
    }
    case 'rfi:reset-tab-visit': {
      const reset = msg as { tabId?: unknown };
      return (
        reset.tabId === undefined ||
        (typeof reset.tabId === 'number' &&
          Number.isSafeInteger(reset.tabId) &&
          reset.tabId >= 0)
      );
    }
    case 'rfi:status-update': {
      const status = (msg as { status?: unknown }).status;
      return Boolean(
        status &&
          typeof status === 'object' &&
          typeof (status as { code?: unknown }).code === 'string' &&
          typeof (status as { hostname?: unknown }).hostname === 'string' &&
          typeof (status as { message?: unknown }).message === 'string',
      );
    }
    default:
      return false;
  }
}
