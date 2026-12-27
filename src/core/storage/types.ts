export type TargetCategory = 'search' | 'prompt' | 'filter';
export type DisqualifiedCategory =
  | 'auth'
  | 'payment'
  | 'newsletter'
  | 'comment'
  | 'generic';
export type CandidateCategory = TargetCategory | DisqualifiedCategory;

export type SiteMode = 'blocklist' | 'allowlist';
export type FocusFrequency = 'per_site' | 'per_tab' | 'every_page';

export interface JustStartTypingConfig {
  schemaVersion: 1;
  enabled: boolean;
  siteMode: SiteMode;
  focusFrequency: FocusFrequency;
  targetCategories: TargetCategory[];
  hydrationTimeoutMs: number;
  settleDelayMs: number;
  spaRefocus: boolean;
  highlightRing: boolean;
  builtinExclusions: boolean;
}

export interface PausedSitesStore {
  schemaVersion: 1;
  hosts: string[];
}

export interface OverridesStore {
  schemaVersion: 1;
  selectors: Record<string, string>;
}

export interface JustStartTypingBundle {
  config: JustStartTypingConfig;
  paused: PausedSitesStore;
  overrides: OverridesStore;
}

export interface JustStartTypingExportV1 {
  app: 'just-start-typing';
  schemaVersion: 1;
  exportedAt: string;
  config: JustStartTypingConfig;
  pausedHosts: string[];
  customSelectors: Record<string, string>;
}

export type StorageBackend = 'sync' | 'local';
export type FallbackReason = 'quota' | 'sync_unavailable';

export interface StorageBackendStatus {
  backend: StorageBackend;
  fallbackReason?: FallbackReason;
}

export type ImportResult =
  | { ok: true; data: JustStartTypingBundle; warnings: string[] }
  | { ok: false; error: string };
