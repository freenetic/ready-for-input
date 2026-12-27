import {
  hasStorageArea,
  onStorageChanged,
  storageGet,
  storageRemove,
  storageSet,
} from '../../platform/chrome';
import {
  KEY_CONFIG,
  KEY_OVERRIDES,
  KEY_PAUSED,
  KEY_STORAGE_BACKEND,
  SAFE_ITEM_BYTES,
  createDefaultBundle,
} from './defaults';
import {
  migrateConfig,
  migrateOverrides,
  migratePaused,
  normalizeHostname,
} from './migrations';
import { validateSelector } from '../selector/resolver';
import type {
  FallbackReason,
  OverridesStore,
  PausedSitesStore,
  JustStartTypingBundle,
  JustStartTypingConfig,
  StorageBackend,
  StorageBackendStatus,
} from './types';

let lastFallbackReason: FallbackReason | undefined;
let writeQueue: Promise<void> = Promise.resolve();

function serializedByteSize(key: string, value: unknown): number {
  const json = JSON.stringify({ [key]: value });
  return new TextEncoder().encode(json).length;
}

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(task, task);
  writeQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function getActiveBackend(): Promise<StorageBackend> {
  if (hasStorageArea('local')) {
    try {
      const marker = await storageGet('local', [KEY_STORAGE_BACKEND]);
      if (marker[KEY_STORAGE_BACKEND] === 'local') {
        return 'local';
      }
    } catch {
      // Ignore local marker read error
    }
  }

  if (!hasStorageArea('sync')) {
    lastFallbackReason = lastFallbackReason ?? 'sync_unavailable';
    return 'local';
  }

  return 'sync';
}

export async function getStorageBackendStatus(): Promise<StorageBackendStatus> {
  const backend = await getActiveBackend();
  if (backend === 'local') {
    return {
      backend: 'local',
      fallbackReason:
        lastFallbackReason ??
        (hasStorageArea('sync') ? 'quota' : 'sync_unavailable'),
    };
  }
  return { backend: 'sync' };
}

async function readBundleFromArea(
  area: 'sync' | 'local',
): Promise<JustStartTypingBundle> {
  if (!hasStorageArea(area)) {
    return createDefaultBundle();
  }
  const items = await storageGet(area, [KEY_CONFIG, KEY_PAUSED, KEY_OVERRIDES]);
  return {
    config: migrateConfig(items[KEY_CONFIG]),
    paused: migratePaused(items[KEY_PAUSED]),
    overrides: migrateOverrides(items[KEY_OVERRIDES]),
  };
}

async function loadAllSettingsInternal(): Promise<JustStartTypingBundle> {
  const backend = await getActiveBackend();

  if (backend === 'local') {
    return readBundleFromArea('local');
  }

  try {
    return await readBundleFromArea('sync');
  } catch {
    lastFallbackReason = 'sync_unavailable';
    return readBundleFromArea('local');
  }
}

export async function loadAllSettings(): Promise<JustStartTypingBundle> {
  return loadAllSettingsInternal();
}

export async function loadConfig(): Promise<JustStartTypingConfig> {
  const bundle = await loadAllSettings();
  return bundle.config;
}

export async function loadPaused(): Promise<PausedSitesStore> {
  const bundle = await loadAllSettings();
  return bundle.paused;
}

export async function loadOverrides(): Promise<OverridesStore> {
  const bundle = await loadAllSettings();
  return bundle.overrides;
}

async function fallbackAllKeysToLocal(
  overrideKey: typeof KEY_CONFIG | typeof KEY_PAUSED | typeof KEY_OVERRIDES,
  overrideValue: JustStartTypingConfig | PausedSitesStore | OverridesStore,
  reason: FallbackReason,
): Promise<StorageBackendStatus> {
  let existing = createDefaultBundle();
  if (hasStorageArea('sync')) {
    try {
      existing = await readBundleFromArea('sync');
    } catch {
      if (hasStorageArea('local')) {
        try {
          existing = await readBundleFromArea('local');
        } catch {
          existing = createDefaultBundle();
        }
      }
    }
  } else if (hasStorageArea('local')) {
    try {
      existing = await readBundleFromArea('local');
    } catch {
      existing = createDefaultBundle();
    }
  }

  const payload: Record<string, unknown> = {
    [KEY_CONFIG]:
      overrideKey === KEY_CONFIG ? overrideValue : existing.config,
    [KEY_PAUSED]:
      overrideKey === KEY_PAUSED ? overrideValue : existing.paused,
    [KEY_OVERRIDES]:
      overrideKey === KEY_OVERRIDES ? overrideValue : existing.overrides,
    [KEY_STORAGE_BACKEND]: 'local',
  };

  lastFallbackReason = reason;

  if (hasStorageArea('local')) {
    await storageSet('local', payload);
  }

  return {
    backend: 'local',
    fallbackReason: reason,
  };
}

async function writeKeyInternal(
  key: typeof KEY_CONFIG | typeof KEY_PAUSED | typeof KEY_OVERRIDES,
  value: JustStartTypingConfig | PausedSitesStore | OverridesStore,
): Promise<StorageBackendStatus> {
  const backend = await getActiveBackend();

  if (backend === 'local') {
    if (hasStorageArea('local')) {
      await storageSet('local', {
        [key]: value,
        [KEY_STORAGE_BACKEND]: 'local',
      });
    }
    return {
      backend: 'local',
      fallbackReason:
        lastFallbackReason ??
        (hasStorageArea('sync') ? 'quota' : 'sync_unavailable'),
    };
  }

  const bytes = serializedByteSize(key, value);
  if (bytes > SAFE_ITEM_BYTES) {
    return fallbackAllKeysToLocal(key, value, 'quota');
  }

  try {
    await storageSet('sync', { [key]: value });
    return { backend: 'sync' };
  } catch {
    const reason: FallbackReason = hasStorageArea('sync')
      ? 'quota'
      : 'sync_unavailable';
    return fallbackAllKeysToLocal(key, value, reason);
  }
}

async function writeKey(
  key: typeof KEY_CONFIG | typeof KEY_PAUSED | typeof KEY_OVERRIDES,
  value: JustStartTypingConfig | PausedSitesStore | OverridesStore,
): Promise<StorageBackendStatus> {
  return enqueueWrite(() => writeKeyInternal(key, value));
}

export async function saveConfig(
  config: JustStartTypingConfig,
): Promise<StorageBackendStatus> {
  const migrated = migrateConfig(config);
  return writeKey(KEY_CONFIG, migrated);
}

export async function savePaused(
  paused: PausedSitesStore,
): Promise<StorageBackendStatus> {
  const migrated = migratePaused(paused);
  return writeKey(KEY_PAUSED, migrated);
}

export async function saveOverrides(
  overrides: OverridesStore,
): Promise<StorageBackendStatus> {
  const migrated = migrateOverrides(overrides);
  return writeKey(KEY_OVERRIDES, migrated);
}

export async function saveAllSettings(
  bundle: JustStartTypingBundle,
): Promise<StorageBackendStatus> {
  return enqueueWrite(async () => {
    const config = migrateConfig(bundle.config);
    const paused = migratePaused(bundle.paused);
    const overrides = migrateOverrides(bundle.overrides);

    const backend = await getActiveBackend();
    const exceedsQuota =
      serializedByteSize(KEY_CONFIG, config) > SAFE_ITEM_BYTES ||
      serializedByteSize(KEY_PAUSED, paused) > SAFE_ITEM_BYTES ||
      serializedByteSize(KEY_OVERRIDES, overrides) > SAFE_ITEM_BYTES;

    if (backend === 'local' || exceedsQuota) {
      const reason: FallbackReason =
        backend === 'local'
          ? (lastFallbackReason ??
            (hasStorageArea('sync') ? 'quota' : 'sync_unavailable'))
          : 'quota';
      lastFallbackReason = reason;
      if (hasStorageArea('local')) {
        await storageSet('local', {
          [KEY_CONFIG]: config,
          [KEY_PAUSED]: paused,
          [KEY_OVERRIDES]: overrides,
          [KEY_STORAGE_BACKEND]: 'local',
        });
      }
      return { backend: 'local', fallbackReason: reason };
    }

    try {
      await storageSet('sync', {
        [KEY_CONFIG]: config,
        [KEY_PAUSED]: paused,
        [KEY_OVERRIDES]: overrides,
      });
      return { backend: 'sync' };
    } catch {
      const reason: FallbackReason = hasStorageArea('sync')
        ? 'quota'
        : 'sync_unavailable';
      lastFallbackReason = reason;
      if (hasStorageArea('local')) {
        await storageSet('local', {
          [KEY_CONFIG]: config,
          [KEY_PAUSED]: paused,
          [KEY_OVERRIDES]: overrides,
          [KEY_STORAGE_BACKEND]: 'local',
        });
      }
      return { backend: 'local', fallbackReason: reason };
    }
  });
}

export async function setHostPaused(
  rawHost: string,
  pausedFlag: boolean,
): Promise<{ paused: PausedSitesStore; status: StorageBackendStatus }> {
  const host = normalizeHostname(rawHost);
  if (!host) {
    throw new Error('Enter a valid website domain (for example, example.com).');
  }
  return enqueueWrite(async () => {
    const current = (await loadAllSettingsInternal()).paused;
    const nextSet = new Set(current.hosts);
    if (pausedFlag) {
      nextSet.add(host);
    } else {
      nextSet.delete(host);
    }
    const next = migratePaused({
      schemaVersion: 1,
      hosts: Array.from(nextSet).sort(),
    });
    const status = await writeKeyInternal(KEY_PAUSED, next);
    return { paused: next, status };
  });
}

export async function setHostOverride(
  rawHost: string,
  rawSelector: string,
): Promise<{ overrides: OverridesStore; status: StorageBackendStatus }> {
  const host = normalizeHostname(rawHost);
  if (!host) {
    throw new Error('Enter a valid website domain (for example, example.com).');
  }
  const trimmed = rawSelector.trim();
  const validation = validateSelector(trimmed);
  if (!validation.valid) {
    throw new Error(validation.reason ?? 'Selector is not valid.');
  }

  return enqueueWrite(async () => {
    const current = (await loadAllSettingsInternal()).overrides;
    const next = migrateOverrides({
      schemaVersion: 1,
      selectors: {
        ...current.selectors,
        [host]: trimmed,
      },
    });
    const status = await writeKeyInternal(KEY_OVERRIDES, next);
    return { overrides: next, status };
  });
}

export async function removeHostOverride(
  rawHost: string,
): Promise<{ overrides: OverridesStore; status: StorageBackendStatus }> {
  const host = normalizeHostname(rawHost);
  return enqueueWrite(async () => {
    const current = (await loadAllSettingsInternal()).overrides;
    if (!host || !Object.hasOwn(current.selectors, host)) {
      return { overrides: current, status: await getStorageBackendStatus() };
    }
    const nextSelectors = { ...current.selectors };
    delete nextSelectors[host];
    const next: OverridesStore = {
      schemaVersion: 1,
      selectors: nextSelectors,
    };
    const status = await writeKeyInternal(KEY_OVERRIDES, next);
    return { overrides: next, status };
  });
}

export async function resetAllSettings(): Promise<{
  bundle: JustStartTypingBundle;
  status: StorageBackendStatus;
}> {
  return enqueueWrite(async () => {
    const defaults = createDefaultBundle();

    if (hasStorageArea('sync')) {
      try {
        await storageSet('sync', {
          [KEY_CONFIG]: defaults.config,
          [KEY_PAUSED]: defaults.paused,
          [KEY_OVERRIDES]: defaults.overrides,
        });
        lastFallbackReason = undefined;
        if (hasStorageArea('local')) {
          await storageRemove('local', [
            KEY_CONFIG,
            KEY_PAUSED,
            KEY_OVERRIDES,
          ]);
          await storageSet('local', { [KEY_STORAGE_BACKEND]: 'sync' });
        }
        return { bundle: defaults, status: { backend: 'sync' } };
      } catch {
        // Fall through to local defaults if sync fails
      }
    }

    lastFallbackReason = hasStorageArea('sync') ? 'quota' : 'sync_unavailable';
    if (hasStorageArea('local')) {
      await storageSet('local', {
        [KEY_CONFIG]: defaults.config,
        [KEY_PAUSED]: defaults.paused,
        [KEY_OVERRIDES]: defaults.overrides,
        [KEY_STORAGE_BACKEND]: 'local',
      });
    }

    return {
      bundle: defaults,
      status: { backend: 'local', fallbackReason: lastFallbackReason },
    };
  });
}

export function subscribeSettingsChanged(
  listener: () => void,
): () => void {
  const watchedKeys = new Set([
    KEY_CONFIG,
    KEY_PAUSED,
    KEY_OVERRIDES,
    KEY_STORAGE_BACKEND,
  ]);

  return onStorageChanged((changes, areaName) => {
    if (areaName !== 'sync' && areaName !== 'local') {
      return;
    }
    const keys = Object.keys(changes);
    if (keys.some((k) => watchedKeys.has(k))) {
      listener();
    }
  });
}
