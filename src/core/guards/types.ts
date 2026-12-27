import type { JustStartTypingConfig } from '../storage/types';

export type GuardRejectionCode =
  | 'paused_global'
  | 'paused_site'
  | 'skipped_excluded_app'
  | 'skipped_media_player'
  | 'skipped_hidden_tab'
  | 'skipped_user_interacted'
  | 'skipped_already_focused'
  | 'skipped_modal_open';

export type GuardResult =
  | { allowed: true }
  | { allowed: false; code: GuardRejectionCode };

export interface SafetyGuardContext {
  doc: Document;
  win: Window;
  hostname: string;
  pathname: string;
  config: JustStartTypingConfig;
  pausedHosts: readonly string[];
  userInteracted: boolean;
  bypassInteractionGuard?: boolean;
}
