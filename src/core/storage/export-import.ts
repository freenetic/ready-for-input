import { validateSelector } from '../selector/resolver';
import { MAX_IMPORT_BYTES } from './defaults';
import { migrateConfig, normalizeHostname } from './migrations';
import type {
  ImportResult,
  JustStartTypingBundle,
  JustStartTypingExportV1,
} from './types';

const FORBIDDEN_HOST_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function exportSettings(bundle: JustStartTypingBundle): string {
  const payload: JustStartTypingExportV1 = {
    app: 'just-start-typing',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    config: migrateConfig(bundle.config),
    pausedHosts: [...bundle.paused.hosts].sort(),
    customSelectors: { ...bundle.overrides.selectors },
  };
  return JSON.stringify(payload, null, 2);
}

export function parseImportJson(rawJson: string): ImportResult {
  if (typeof rawJson !== 'string' || rawJson.trim().length === 0) {
    return { ok: false, error: 'Please choose a non-empty backup file.' };
  }

  const byteLength = new TextEncoder().encode(rawJson).length;
  if (byteLength > MAX_IMPORT_BYTES) {
    return {
      ok: false,
      error: 'Backup file is too large (maximum size is 256 KB).',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return {
      ok: false,
      error: 'This file is not valid JSON and could not be imported.',
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      error: 'Backup file must contain a JSON object.',
    };
  }

  if (parsed.app !== 'just-start-typing') {
    return {
      ok: false,
      error: 'This file does not appear to be a Just Start Typing backup.',
    };
  }

  if (parsed.schemaVersion !== 1) {
    return {
      ok: false,
      error: 'This backup version is not supported by this version of Just Start Typing.',
    };
  }

  if (!isPlainObject(parsed.config)) {
    return {
      ok: false,
      error: 'Backup file is missing valid settings configuration.',
    };
  }

  if (!Array.isArray(parsed.pausedHosts)) {
    return {
      ok: false,
      error: 'Backup file has an invalid paused sites list.',
    };
  }

  if (!isPlainObject(parsed.customSelectors)) {
    return {
      ok: false,
      error: 'Backup file has an invalid custom pinned boxes list.',
    };
  }

  const warnings: string[] = [];

  if (parsed.config.siteMode === 'allowlist') {
    warnings.push(
      'Allowlist mode is not enabled in v1; site mode was set to blocklist.',
    );
  }

  const config = migrateConfig(parsed.config);

  const normalizedHosts = new Set<string>();
  for (const rawHost of parsed.pausedHosts) {
    if (typeof rawHost !== 'string') {
      return {
        ok: false,
        error: 'Paused sites list contains a non-text entry.',
      };
    }
    if (FORBIDDEN_HOST_KEYS.has(rawHost.trim().toLowerCase())) {
      return {
        ok: false,
        error: `Paused sites list contains an invalid domain: "${rawHost}".`,
      };
    }
    const normalized = normalizeHostname(rawHost);
    if (!normalized || FORBIDDEN_HOST_KEYS.has(normalized)) {
      return {
        ok: false,
        error: `Paused sites list contains an invalid domain: "${rawHost}".`,
      };
    }
    normalizedHosts.add(normalized);
  }

  const selectors: Record<string, string> = {};
  for (const rawHost of Object.keys(parsed.customSelectors)) {
    if (FORBIDDEN_HOST_KEYS.has(rawHost.trim().toLowerCase())) {
      return {
        ok: false,
        error: `Custom pinned boxes contain an invalid domain: "${rawHost}".`,
      };
    }
    const rawSelector = parsed.customSelectors[rawHost];
    const host = normalizeHostname(rawHost);
    if (!host || FORBIDDEN_HOST_KEYS.has(host)) {
      return {
        ok: false,
        error: `Custom pinned boxes contain an invalid domain: "${rawHost}".`,
      };
    }
    if (typeof rawSelector !== 'string') {
      return {
        ok: false,
        error: `Custom selector for "${host}" must be text.`,
      };
    }
    const trimmed = rawSelector.trim();
    const validation = validateSelector(trimmed);
    if (!validation.valid) {
      return {
        ok: false,
        error: `Custom selector for "${host}" is invalid: ${validation.reason ?? 'invalid CSS selector'}`,
      };
    }
    selectors[host] = trimmed;
  }

  return {
    ok: true,
    data: {
      config,
      paused: {
        schemaVersion: 1,
        hosts: Array.from(normalizedHosts).sort(),
      },
      overrides: {
        schemaVersion: 1,
        selectors,
      },
    },
    warnings,
  };
}
