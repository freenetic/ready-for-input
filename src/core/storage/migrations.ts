import { validateSelector } from '../selector/resolver';
import {
  ALL_FOCUS_FREQUENCIES,
  ALL_TARGET_CATEGORIES,
  createDefaultConfig,
  createDefaultOverrides,
  createDefaultPaused,
} from './defaults';
import type {
  FocusFrequency,
  OverridesStore,
  PausedSitesStore,
  JustStartTypingBundle,
  JustStartTypingConfig,
  TargetCategory,
} from './types';

// Matches `scheme://...` or opaque `scheme:...` where what follows `:` is NOT a bare numeric port.
// This ensures `localhost:3000` and `example.com:8080` are parsed as bare `host:port`,
// while `http:`, `https:`, `chrome://`, `about:blank`, `javascript:...`, `data:...`, `localhost:abc`
// are handled by the scheme branch.
const EXPLICIT_SCHEME_REGEX = /^([a-zA-Z][a-zA-Z0-9+.-]*):(?:\/\/.*|(?!\d+$).*)$/;
const BARE_IPV6_HOST_PORT_REGEX = /^\[[^\]]+\](?::(\d+))?$/;
// eslint-disable-next-line no-control-regex
const WHITESPACE_OR_CONTROL_REGEX = /[\s\u0000-\u001f\u007f]/;
const VALID_CATEGORIES = new Set<string>(ALL_TARGET_CATEGORIES);
const VALID_FOCUS_FREQUENCIES = new Set<string>(ALL_FOCUS_FREQUENCIES);
const FORBIDDEN_HOST_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isValidPortString(portStr: string): boolean {
  if (!/^\d{1,5}$/.test(portStr)) {
    return false;
  }
  const portNum = Number(portStr);
  return portNum >= 1 && portNum <= 65535;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clampInt(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  const rounded = Math.round(value);
  if (rounded < min) return min;
  if (rounded > max) return max;
  return rounded;
}

export function normalizeHostname(input: string): string | null {
  if (typeof input !== 'string') {
    return null;
  }

  const trimmed = input.trim();
  if (trimmed.length === 0 || WHITESPACE_OR_CONTROL_REGEX.test(trimmed)) {
    return null;
  }

  let parsed: URL;
  const schemeMatch = EXPLICIT_SCHEME_REGEX.exec(trimmed);

  if (schemeMatch) {
    const scheme = schemeMatch[1]?.toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') {
      return null;
    }
    try {
      parsed = new URL(trimmed);
    } catch {
      return null;
    }
  } else {
    if (
      trimmed.includes('/') ||
      trimmed.includes('?') ||
      trimmed.includes('#') ||
      trimmed.includes('@')
    ) {
      return null;
    }

    if (trimmed.startsWith('[')) {
      const ipv6Match = BARE_IPV6_HOST_PORT_REGEX.exec(trimmed);
      if (!ipv6Match) {
        return null;
      }
      const portStr = ipv6Match[1];
      if (portStr !== undefined && !isValidPortString(portStr)) {
        return null;
      }
    } else if (trimmed.includes(':')) {
      const colonIdx = trimmed.indexOf(':');
      const lastColonIdx = trimmed.lastIndexOf(':');
      if (colonIdx !== lastColonIdx) {
        return null;
      }
      const hostPart = trimmed.slice(0, colonIdx);
      const portPart = trimmed.slice(colonIdx + 1);
      if (!hostPart || !isValidPortString(portPart)) {
        return null;
      }
    }

    try {
      parsed = new URL(`http://${trimmed}`);
    } catch {
      return null;
    }
    if (parsed.pathname !== '/' || parsed.search !== '' || parsed.hash !== '') {
      return null;
    }
  }

  const normalized = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (
    normalized.length === 0 ||
    normalized.length > 253 ||
    normalized.startsWith('.') ||
    normalized.includes('..') ||
    FORBIDDEN_HOST_KEYS.has(normalized)
  ) {
    return null;
  }

  return normalized;
}

export function migrateConfig(raw: unknown): JustStartTypingConfig {
  const defaults = createDefaultConfig();
  if (!isPlainObject(raw)) {
    return defaults;
  }

  const categories: TargetCategory[] = [];
  if (Array.isArray(raw.targetCategories)) {
    const seen = new Set<TargetCategory>();
    for (const entry of raw.targetCategories) {
      if (typeof entry === 'string' && VALID_CATEGORIES.has(entry)) {
        const cat = entry as TargetCategory;
        if (!seen.has(cat)) {
          seen.add(cat);
          categories.push(cat);
        }
      }
    }
  }

  return {
    schemaVersion: 1,
    enabled:
      typeof raw.enabled === 'boolean' ? raw.enabled : defaults.enabled,
    // Locked to 'blocklist' in v1
    siteMode: 'blocklist',
    focusFrequency:
      typeof raw.focusFrequency === 'string' &&
      VALID_FOCUS_FREQUENCIES.has(raw.focusFrequency)
        ? (raw.focusFrequency as FocusFrequency)
        : defaults.focusFrequency,
    targetCategories:
      categories.length > 0 ? categories : [...defaults.targetCategories],
    hydrationTimeoutMs: clampInt(
      raw.hydrationTimeoutMs,
      0,
      10000,
      defaults.hydrationTimeoutMs,
    ),
    settleDelayMs: clampInt(
      raw.settleDelayMs,
      0,
      2000,
      defaults.settleDelayMs,
    ),
    spaRefocus:
      typeof raw.spaRefocus === 'boolean'
        ? raw.spaRefocus
        : defaults.spaRefocus,
    highlightRing:
      typeof raw.highlightRing === 'boolean'
        ? raw.highlightRing
        : defaults.highlightRing,
    builtinExclusions:
      typeof raw.builtinExclusions === 'boolean'
        ? raw.builtinExclusions
        : defaults.builtinExclusions,
  };
}

export function migratePaused(raw: unknown): PausedSitesStore {
  const defaults = createDefaultPaused();
  if (!isPlainObject(raw) || !Array.isArray(raw.hosts)) {
    return defaults;
  }

  const seen = new Set<string>();
  for (const item of raw.hosts) {
    if (typeof item !== 'string') continue;
    const normalized = normalizeHostname(item);
    if (normalized && !FORBIDDEN_HOST_KEYS.has(normalized)) {
      seen.add(normalized);
    }
  }

  return {
    schemaVersion: 1,
    hosts: Array.from(seen).sort(),
  };
}

export function migrateOverrides(raw: unknown): OverridesStore {
  const defaults = createDefaultOverrides();
  if (!isPlainObject(raw) || !isPlainObject(raw.selectors)) {
    return defaults;
  }

  const selectors: Record<string, string> = {};
  for (const rawHost of Object.keys(raw.selectors)) {
    if (FORBIDDEN_HOST_KEYS.has(rawHost.toLowerCase())) {
      continue;
    }
    const rawSelector = raw.selectors[rawHost];
    const host = normalizeHostname(rawHost);
    if (
      !host ||
      FORBIDDEN_HOST_KEYS.has(host) ||
      typeof rawSelector !== 'string'
    ) {
      continue;
    }
    const trimmedSelector = rawSelector.trim();
    if (!validateSelector(trimmedSelector).valid) {
      continue;
    }
    selectors[host] = trimmedSelector;
  }

  return {
    schemaVersion: 1,
    selectors,
  };
}

export function migrateSettings(raw: unknown): JustStartTypingBundle {
  if (!isPlainObject(raw)) {
    return {
      config: createDefaultConfig(),
      paused: createDefaultPaused(),
      overrides: createDefaultOverrides(),
    };
  }

  return {
    config: migrateConfig(raw.config),
    paused: migratePaused(raw.paused),
    overrides: migrateOverrides(raw.overrides),
  };
}
