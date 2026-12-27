import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_CONFIG,
  DEFAULT_OVERRIDES,
  DEFAULT_PAUSED,
  KEY_CONFIG,
  KEY_OVERRIDES,
  KEY_PAUSED,
  KEY_STORAGE_BACKEND,
  MAX_IMPORT_BYTES,
  SAFE_ITEM_BYTES,
  SYNC_ITEM_QUOTA_BYTES,
  createDefaultBundle,
  exportSettings,
  getStorageBackendStatus,
  loadAllSettings,
  loadConfig,
  loadOverrides,
  loadPaused,
  migrateConfig,
  migrateOverrides,
  migratePaused,
  migrateSettings,
  normalizeHostname,
  parseImportJson,
  removeHostOverride,
  resetAllSettings,
  saveAllSettings,
  saveConfig,
  saveOverrides,
  savePaused,
  setHostOverride,
  setHostPaused,
  subscribeSettingsChanged,
} from '../../src/core/storage';
import { installMockChrome, type MockChromeController } from './helpers/dom-fixture';

describe('storage schema, normalization, quota fallback & export/import', () => {
  let mockChrome: MockChromeController;

  beforeEach(async () => {
    mockChrome = installMockChrome();
    await resetAllSettings();
    mockChrome.syncSetCalls.length = 0;
    mockChrome.localSetCalls.length = 0;
  });

  afterEach(() => {
    mockChrome.teardown();
  });

  describe('defaults & constants', () => {
    it('exposes expected default config, paused, overrides, and quota constants', () => {
      expect(SYNC_ITEM_QUOTA_BYTES).toBe(8192);
      expect(SAFE_ITEM_BYTES).toBe(7600);
      expect(MAX_IMPORT_BYTES).toBe(256 * 1024);

      expect(DEFAULT_CONFIG).toEqual({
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
      expect(DEFAULT_PAUSED).toEqual({ schemaVersion: 1, hosts: [] });
      expect(DEFAULT_OVERRIDES).toEqual({ schemaVersion: 1, selectors: {} });

      const bundle = createDefaultBundle();
      expect(bundle.config).toEqual(DEFAULT_CONFIG);
      expect(bundle.paused).toEqual(DEFAULT_PAUSED);
      expect(bundle.overrides).toEqual(DEFAULT_OVERRIDES);
    });
  });

  describe('normalizeHostname', () => {
    it.each([
      ['Example.COM', 'example.com'],
      ['  WWW.Amazon.COM.  ', 'www.amazon.com'],
      ['https://news.ycombinator.com/newest?p=2#top', 'news.ycombinator.com'],
      ['http://DOCS.EXAMPLE.ORG:8080/guide', 'docs.example.org'],
      ['localhost:3000', 'localhost'],
      ['127.0.0.1:4173', '127.0.0.1'],
      ['http://127.0.0.1:4173/index.html', '127.0.0.1'],
      ['[::1]:8080', '[::1]'],
      ['sub.domain.co.uk.', 'sub.domain.co.uk'],
    ])('normalizes valid input %s -> %s', (input, expected) => {
      expect(normalizeHostname(input)).toBe(expected);
    });

    it.each([
      ['chrome://extensions'],
      ['edge://settings'],
      ['about:blank'],
      [['javascript', 'alert(1)'].join(':')],
      ['data:text/html,hello'],
      ['file:///C:/test.html'],
      ['example.com/path'],
      ['example.com?query=1'],
      ['example.com#hash'],
      ['user@example.com'],
      [''],
      ['   '],
      ['bad host.com'],
      ['bad\nhost.com'],
      ['.leadingdot.com'],
      ['double..dot.com'],
      [`${'a'.repeat(250)}.com`],
    ])('rejects invalid or unsafe hostname input %s', (input) => {
      expect(normalizeHostname(input)).toBeNull();
    });

    it('rejects non-string inputs safely', () => {
      expect(normalizeHostname(null as unknown as string)).toBeNull();
      expect(normalizeHostname(undefined as unknown as string)).toBeNull();
      expect(normalizeHostname(123 as unknown as string)).toBeNull();
    });

    it.each([
      ['__proto__'],
      ['constructor'],
      ['prototype'],
      ['https://__proto__/path'],
      ['constructor:3000'],
      ['prototype:8080'],
      ['__PROTO__.'],
    ])('rejects prototype-polluting key %s', (input) => {
      expect(normalizeHostname(input)).toBeNull();
    });
  });

  describe('3-key storage, SAFE_ITEM_BYTES fallback & no split-brain invariant', () => {
    it('stores config, paused, and overrides under 3 separate sync keys', async () => {
      await saveConfig({ ...DEFAULT_CONFIG, hydrationTimeoutMs: 3200 });
      await setHostPaused('WWW.Reddit.com', true);
      await setHostOverride('Example.com', '#search-box');

      expect(Object.keys(mockChrome.syncData).sort()).toEqual(
        [KEY_CONFIG, KEY_OVERRIDES, KEY_PAUSED].sort(),
      );
      expect(mockChrome.localData[KEY_STORAGE_BACKEND]).toBe('sync');

      const bundle = await loadAllSettings();
      expect(bundle.config.hydrationTimeoutMs).toBe(3200);
      expect(bundle.paused.hosts).toEqual(['www.reddit.com']);
      expect(bundle.overrides.selectors).toEqual({ 'example.com': '#search-box' });
      expect(await getStorageBackendStatus()).toEqual({ backend: 'sync' });
    });

    it('falls back to local storage atomically when serialized item exceeds SAFE_ITEM_BYTES and prevents split-brain until resetAllSettings()', async () => {
      // Seed initial sync data across all 3 keys
      await saveConfig({ ...DEFAULT_CONFIG, settleDelayMs: 250 });
      await setHostOverride('docs.site', '#docs-search');
      await setHostPaused('initial.example', true);
      expect(await getStorageBackendStatus()).toEqual({ backend: 'sync' });

      // Exceed SAFE_ITEM_BYTES (7600 B) on jst_paused_v1
      const manyHosts = Array.from(
        { length: 420 },
        (_, i) => `host-${String(i).padStart(4, '0')}.example.com`,
      );
      const serializedSize = new TextEncoder().encode(
        JSON.stringify({ [KEY_PAUSED]: { schemaVersion: 1, hosts: manyHosts } }),
      ).length;
      expect(serializedSize).toBeGreaterThan(SAFE_ITEM_BYTES);

      const status = await savePaused({ schemaVersion: 1, hosts: manyHosts });
      expect(status).toEqual({ backend: 'local', fallbackReason: 'quota' });

      // All 3 keys were copied to local and marker set to 'local'
      expect(mockChrome.localData[KEY_STORAGE_BACKEND]).toBe('local');
      expect(mockChrome.localData[KEY_CONFIG]).toMatchObject({ settleDelayMs: 250 });
      expect(mockChrome.localData[KEY_OVERRIDES]).toEqual({
        schemaVersion: 1,
        selectors: { 'docs.site': '#docs-search' },
      });
      expect(mockChrome.localData[KEY_PAUSED]).toEqual({
        schemaVersion: 1,
        hosts: manyHosts,
      });

      // Mutate sync data out-of-band to verify reads do NOT read stale sync (no split-brain)
      mockChrome.syncData[KEY_CONFIG] = {
        ...DEFAULT_CONFIG,
        hydrationTimeoutMs: 9999,
      };
      mockChrome.syncData[KEY_OVERRIDES] = {
        schemaVersion: 1,
        selectors: { 'stale.sync': '#stale' },
      };

      const syncCallsBefore = mockChrome.syncSetCalls.length;

      // Subsequent small writes for ALL 3 keys must route exclusively to local
      const cfgStatus = await saveConfig({
        ...DEFAULT_CONFIG,
        hydrationTimeoutMs: 1800,
        settleDelayMs: 250,
      });
      const ovRes = await setHostOverride('local-only.test', 'input[name="q"]');
      expect(cfgStatus).toEqual({ backend: 'local', fallbackReason: 'quota' });
      expect(ovRes.status).toEqual({ backend: 'local', fallbackReason: 'quota' });
      expect(mockChrome.syncSetCalls.length).toBe(syncCallsBefore);

      // Reads come strictly from local (ignoring stale sync)
      expect((await loadConfig()).hydrationTimeoutMs).toBe(1800);
      expect((await loadPaused()).hosts).toHaveLength(420);
      expect((await loadOverrides()).selectors).toEqual({
        'docs.site': '#docs-search',
        'local-only.test': 'input[name="q"]',
      });

      // Reset clears fallback marker back to 'sync'
      const resetRes = await resetAllSettings();
      expect(resetRes.status).toEqual({ backend: 'sync' });
      expect(mockChrome.localData[KEY_STORAGE_BACKEND]).toBe('sync');
      expect(await getStorageBackendStatus()).toEqual({ backend: 'sync' });
      expect((await loadAllSettings()).paused.hosts).toEqual([]);
    });

    it('falls back all 3 keys to local when chrome.storage.sync.set throws/errors', async () => {
      await saveConfig({ ...DEFAULT_CONFIG, highlightRing: false });
      await setHostPaused('alpha.example', true);

      mockChrome.setSyncSetError('QUOTA_BYTES_PER_ITEM quota exceeded');
      const status = await saveOverrides({
        schemaVersion: 1,
        selectors: { 'beta.example': '#search' },
      });

      expect(status).toEqual({ backend: 'local', fallbackReason: 'quota' });
      expect(mockChrome.localData[KEY_STORAGE_BACKEND]).toBe('local');
      expect(mockChrome.localData[KEY_CONFIG]).toMatchObject({
        highlightRing: false,
      });
      expect(mockChrome.localData[KEY_PAUSED]).toEqual({
        schemaVersion: 1,
        hosts: ['alpha.example'],
      });
      expect(mockChrome.localData[KEY_OVERRIDES]).toEqual({
        schemaVersion: 1,
        selectors: { 'beta.example': '#search' },
      });

      // Works cleanly even when sync remains errored
      mockChrome.setSyncSetError(null);
      expect(await loadOverrides()).toEqual({
        schemaVersion: 1,
        selectors: { 'beta.example': '#search' },
      });
    });

    it('handles unavailable sync area cleanly via local backend', async () => {
      mockChrome.setOmitSync(true);

      const status = await saveAllSettings({
        config: { ...DEFAULT_CONFIG, spaRefocus: false },
        paused: { schemaVersion: 1, hosts: ['Example.org'] },
        overrides: { schemaVersion: 1, selectors: { 'Example.org': '#q' } },
      });

      expect(status).toEqual({
        backend: 'local',
        fallbackReason: 'sync_unavailable',
      });
      const loaded = await loadAllSettings();
      expect(loaded.config.spaRefocus).toBe(false);
      expect(loaded.paused.hosts).toEqual(['example.org']);
      expect(loaded.overrides.selectors).toEqual({ 'example.org': '#q' });
    });
  });

  describe('corrupted storage recovery', () => {
    it('recovers safely from null, primitives, out-of-range numbers, invalid siteMode, and bad hosts/selectors', async () => {
      expect(migrateConfig(null)).toEqual(DEFAULT_CONFIG);
      expect(migrateConfig('corrupt')).toEqual(DEFAULT_CONFIG);
      expect(migrateConfig(42)).toEqual(DEFAULT_CONFIG);
      expect(migrateConfig([])).toEqual(DEFAULT_CONFIG);

      const recoveredCfg = migrateConfig({
        schemaVersion: 99,
        enabled: 'yes',
        siteMode: 'allowlist',
        targetCategories: ['search', 'bogus', 'search', 'prompt'],
        hydrationTimeoutMs: 999999,
        settleDelayMs: -50,
        spaRefocus: 0,
        highlightRing: false,
        builtinExclusions: null,
      });
      expect(recoveredCfg).toEqual({
        schemaVersion: 1,
        enabled: true,
        siteMode: 'blocklist',
        focusFrequency: 'per_site',
        targetCategories: ['search', 'prompt'],
        hydrationTimeoutMs: 10000,
        settleDelayMs: 0,
        spaRefocus: true,
        highlightRing: false,
        builtinExclusions: true,
      });

      expect(migrateConfig({ targetCategories: ['invalid'] }).targetCategories).toEqual([
        'search',
        'prompt',
        'filter',
      ]);

      expect(migratePaused('bad')).toEqual(DEFAULT_PAUSED);
      expect(
        migratePaused({
          hosts: [
            'HTTPS://Zeta.example/path',
            'alpha.example.',
            'ALPHA.EXAMPLE',
            'chrome://settings',
            123,
            'bad host',
          ],
        }),
      ).toEqual({
        schemaVersion: 1,
        hosts: ['alpha.example', 'zeta.example'],
      });

      expect(migrateOverrides(null)).toEqual(DEFAULT_OVERRIDES);
      expect(
        migrateOverrides({
          selectors: {
            'Good.Example': '  #search-input  ',
            'chrome://bad': '#x',
            'badselector.example': 'div[unclosed',
            'toolong.example': `#${'a'.repeat(520)}`,
            'empty.example': '   ',
            'num.example': 42,
          },
        }),
      ).toEqual({
        schemaVersion: 1,
        selectors: { 'good.example': '#search-input' },
      });

      expect(migrateSettings(undefined)).toEqual(createDefaultBundle());

      // Also verify recovery end-to-end through loadAllSettings()
      mockChrome.syncData[KEY_CONFIG] = {
        siteMode: 'allowlist',
        hydrationTimeoutMs: -100,
        settleDelayMs: 9999,
      };
      mockChrome.syncData[KEY_PAUSED] = { hosts: ['BAD HOST', 'VALID.COM'] };
      mockChrome.syncData[KEY_OVERRIDES] = {
        selectors: { 'valid.com': 'input[', 'ok.com': '#q' },
      };

      const loaded = await loadAllSettings();
      expect(loaded.config.siteMode).toBe('blocklist');
      expect(loaded.config.hydrationTimeoutMs).toBe(0);
      expect(loaded.config.settleDelayMs).toBe(2000);
      expect(loaded.paused.hosts).toEqual(['valid.com']);
      expect(loaded.overrides.selectors).toEqual({ 'ok.com': '#q' });
    });
  });

  describe('host helpers & change subscriptions', () => {
    it('adds/removes paused hosts and overrides with validation and emits change notifications', async () => {
      const listener = vi.fn();
      const unsub = subscribeSettingsChanged(listener);

      await setHostPaused('https://News.YCombinator.com/item?id=1', true);
      expect((await loadPaused()).hosts).toEqual(['news.ycombinator.com']);

      await setHostPaused('news.ycombinator.com', false);
      expect((await loadPaused()).hosts).toEqual([]);

      await expect(setHostPaused('chrome://extensions', true)).rejects.toThrow();

      await setHostOverride('Example.com', '  input[name="q"]  ');
      expect((await loadOverrides()).selectors).toEqual({
        'example.com': 'input[name="q"]',
      });

      await expect(setHostOverride('example.com', 'div[')).rejects.toThrow();

      await removeHostOverride('EXAMPLE.COM');
      expect((await loadOverrides()).selectors).toEqual({});

      expect(listener).toHaveBeenCalled();
      unsub();
    });

    it('preserves all hosts on concurrent setHostPaused and setHostOverride calls', async () => {
      await Promise.all([
        setHostPaused('alpha.example', true),
        setHostPaused('beta.example', true),
        setHostPaused('gamma.example', true),
      ]);
      expect((await loadPaused()).hosts).toEqual([
        'alpha.example',
        'beta.example',
        'gamma.example',
      ]);

      await Promise.all([
        setHostOverride('alpha.example', '#a'),
        setHostOverride('beta.example', '#b'),
        setHostOverride('gamma.example', '#c'),
      ]);
      expect((await loadOverrides()).selectors).toEqual({
        'alpha.example': '#a',
        'beta.example': '#b',
        'gamma.example': '#c',
      });

      await Promise.all([
        removeHostOverride('alpha.example'),
        setHostOverride('delta.example', '#d'),
      ]);
      expect((await loadOverrides()).selectors).toEqual({
        'beta.example': '#b',
        'gamma.example': '#c',
        'delta.example': '#d',
      });
    });

    it('blocks prototype-key injection in migrateOverrides, parseImportJson, and removeHostOverride', async () => {
      const protoPayload = JSON.parse(
        '{"selectors":{"__proto__":"#evil","constructor":"#ctor","prototype":"#proto","ok.example":"#q"}}',
      );
      const migrated = migrateOverrides(protoPayload);
      expect(Object.keys(migrated.selectors)).toEqual(['ok.example']);
      expect(Object.getPrototypeOf(migrated.selectors)).toBe(Object.prototype);
      expect(
        Object.prototype.hasOwnProperty.call(migrated.selectors, 'constructor'),
      ).toBe(false);
      expect(
        Object.prototype.hasOwnProperty.call(migrated.selectors, 'prototype'),
      ).toBe(false);

      const badImportPaused = parseImportJson(
        JSON.stringify({
          app: 'just-start-typing',
          schemaVersion: 1,
          config: DEFAULT_CONFIG,
          pausedHosts: ['__proto__', 'constructor'],
          customSelectors: {},
        }),
      );
      expect(badImportPaused.ok).toBe(false);

      const badImportOverrides = parseImportJson(
        '{"app":"just-start-typing","schemaVersion":1,"config":' +
          JSON.stringify(DEFAULT_CONFIG) +
          ',"pausedHosts":[],"customSelectors":{"__proto__":"#evil","constructor":"#ctor"}}',
      );
      expect(badImportOverrides.ok).toBe(false);

      const syncCallsBefore = mockChrome.syncSetCalls.length;
      const removed = await removeHostOverride('constructor');
      expect(removed.overrides.selectors).toEqual({});
      expect(mockChrome.syncSetCalls.length).toBe(syncCallsBefore);
    });
  });

  describe('JSON export & import validation', () => {
    it('roundtrips valid settings cleanly via exportSettings and parseImportJson', () => {
      const bundle = {
        config: {
          ...DEFAULT_CONFIG,
          focusFrequency: 'per_tab' as const,
          hydrationTimeoutMs: 4000,
          settleDelayMs: 150,
          highlightRing: false,
        },
        paused: {
          schemaVersion: 1 as const,
          hosts: ['docs.example.com', 'news.example.com'],
        },
        overrides: {
          schemaVersion: 1 as const,
          selectors: {
            'reddit.com': 'faceplate-search-input >>> input',
          },
        },
      };

      const exported = exportSettings(bundle);
      const parsedObj = JSON.parse(exported);
      expect(parsedObj.app).toBe('just-start-typing');
      expect(parsedObj.schemaVersion).toBe(1);

      const imported = parseImportJson(exported);
      expect(imported.ok).toBe(true);
      if (imported.ok) {
        expect(imported.warnings).toEqual([]);
        expect(imported.data).toEqual(bundle);
      }
    });

    it('migrates legacy v1 backups without focusFrequency to per_site and rejects invalid values safely', () => {
      expect(DEFAULT_CONFIG.focusFrequency).toBe('per_site');

      const legacyConfig = { ...DEFAULT_CONFIG } as Record<string, unknown>;
      delete legacyConfig.focusFrequency;

      const legacyRes = parseImportJson(
        JSON.stringify({
          app: 'just-start-typing',
          schemaVersion: 1,
          config: legacyConfig,
          pausedHosts: [],
          customSelectors: {},
        }),
      );
      expect(legacyRes.ok).toBe(true);
      if (legacyRes.ok) {
        expect(legacyRes.data.config.focusFrequency).toBe('per_site');
      }

      const invalidFreqRes = parseImportJson(
        JSON.stringify({
          app: 'just-start-typing',
          schemaVersion: 1,
          config: { ...DEFAULT_CONFIG, focusFrequency: 'invalid_mode' },
          pausedHosts: [],
          customSelectors: {},
        }),
      );
      expect(invalidFreqRes.ok).toBe(true);
      if (invalidFreqRes.ok) {
        expect(invalidFreqRes.data.config.focusFrequency).toBe('per_site');
      }
    });

    it('warns and coerces siteMode=allowlist to blocklist on import', () => {
      const raw = JSON.stringify({
        app: 'just-start-typing',
        schemaVersion: 1,
        config: { ...DEFAULT_CONFIG, siteMode: 'allowlist' },
        pausedHosts: [],
        customSelectors: {},
      });

      const res = parseImportJson(raw);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.data.config.siteMode).toBe('blocklist');
        expect(res.warnings.length).toBeGreaterThan(0);
      }
    });

    it('rejects oversized (>256 KB), malformed, wrong app/version, and invalid host/selector payloads', () => {
      expect(parseImportJson('')).toMatchObject({ ok: false });
      expect(parseImportJson('{not json')).toMatchObject({ ok: false });
      expect(parseImportJson('[]')).toMatchObject({ ok: false });

      const oversized = JSON.stringify({
        app: 'just-start-typing',
        schemaVersion: 1,
        config: DEFAULT_CONFIG,
        pausedHosts: ['a'.repeat(MAX_IMPORT_BYTES + 100)],
        customSelectors: {},
      });
      expect(parseImportJson(oversized)).toMatchObject({
        ok: false,
        error: expect.stringMatching(/256 KB/i),
      });

      expect(
        parseImportJson(
          JSON.stringify({
            app: 'other-extension',
            schemaVersion: 1,
            config: DEFAULT_CONFIG,
            pausedHosts: [],
            customSelectors: {},
          }),
        ),
      ).toMatchObject({ ok: false });

      expect(
        parseImportJson(
          JSON.stringify({
            app: 'just-start-typing',
            schemaVersion: 2,
            config: DEFAULT_CONFIG,
            pausedHosts: [],
            customSelectors: {},
          }),
        ),
      ).toMatchObject({ ok: false });

      expect(
        parseImportJson(
          JSON.stringify({
            app: 'just-start-typing',
            schemaVersion: 1,
            config: DEFAULT_CONFIG,
            pausedHosts: ['chrome://settings'],
            customSelectors: {},
          }),
        ),
      ).toMatchObject({ ok: false });

      expect(
        parseImportJson(
          JSON.stringify({
            app: 'just-start-typing',
            schemaVersion: 1,
            config: DEFAULT_CONFIG,
            pausedHosts: [],
            customSelectors: { 'example.com': 'input[broken' },
          }),
        ),
      ).toMatchObject({ ok: false });

      expect(
        parseImportJson(
          JSON.stringify({
            app: 'just-start-typing',
            schemaVersion: 1,
            config: DEFAULT_CONFIG,
            pausedHosts: [],
            customSelectors: { [['javascript', 'alert(1)'].join(':')]: '#q' },
          }),
        ),
      ).toMatchObject({ ok: false });
    });
  });
});
