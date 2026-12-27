import type {
  OverridesStore,
  PausedSitesStore,
  ReadyForInputBundle,
  ReadyForInputConfig,
} from './types';

export const KEY_CONFIG = 'rfi_config_v1';
export const KEY_PAUSED = 'rfi_paused_v1';
export const KEY_OVERRIDES = 'rfi_overrides_v1';
export const KEY_STORAGE_BACKEND = 'rfi_storage_backend_v1';
export const KEY_TAB_VISITS = 'rfi_tab_visits_v1';

export const SYNC_ITEM_QUOTA_BYTES = 8192;
export const SAFE_ITEM_BYTES = 7600;
export const MAX_IMPORT_BYTES = 256 * 1024;

export const ALL_TARGET_CATEGORIES = ['search', 'prompt', 'filter'] as const;
export const ALL_FOCUS_FREQUENCIES = [
  'per_site',
  'per_tab',
  'every_page',
] as const;

export const DEFAULT_CONFIG: Readonly<ReadyForInputConfig> =
  Object.freeze<ReadyForInputConfig>({
    schemaVersion: 1,
    enabled: true,
    siteMode: 'blocklist',
    focusFrequency: 'per_site',
    targetCategories: ['search', 'prompt', 'filter'],
    hydrationTimeoutMs: 2500,
    settleDelayMs: 0,
    spaRefocus: true,
    highlightRing: true,
    builtinExclusions: true,
  });

export const DEFAULT_PAUSED: Readonly<PausedSitesStore> =
  Object.freeze<PausedSitesStore>({
    schemaVersion: 1,
    hosts: [],
  });

export const DEFAULT_OVERRIDES: Readonly<OverridesStore> =
  Object.freeze<OverridesStore>({
    schemaVersion: 1,
    selectors: {},
  });

export function createDefaultConfig(): ReadyForInputConfig {
  return {
    ...DEFAULT_CONFIG,
    targetCategories: [...DEFAULT_CONFIG.targetCategories],
  };
}

export function createDefaultPaused(): PausedSitesStore {
  return {
    schemaVersion: 1,
    hosts: [],
  };
}

export function createDefaultOverrides(): OverridesStore {
  return {
    schemaVersion: 1,
    selectors: {},
  };
}

export function createDefaultBundle(): ReadyForInputBundle {
  return {
    config: createDefaultConfig(),
    paused: createDefaultPaused(),
    overrides: createDefaultOverrides(),
  };
}
