import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { validateSelector } from '../core/selector';
import {
  exportSettings,
  getStorageBackendStatus,
  loadAllSettings,
  normalizeHostname,
  parseImportJson,
  removeHostOverride,
  resetAllSettings,
  saveAllSettings,
  saveConfig,
  setHostOverride,
  setHostPaused,
  subscribeSettingsChanged,
} from '../core/storage';
import { createDefaultBundle } from '../core/storage/defaults';
import type {
  FocusFrequency,
  ReadyForInputBundle,
  ReadyForInputConfig,
  StorageBackendStatus,
} from '../core/storage/types';
import { BrandMark, Switch } from '../ui/components';

const FOCUS_FREQUENCY_OPTIONS: ReadonlyArray<{
  value: FocusFrequency;
  title: string;
  description: string;
}> = [
  {
    value: 'per_site',
    title: 'First page per site',
    description:
      'Focuses once when you first open a site in a tab, then stays quiet as you browse other pages on that site.',
  },
  {
    value: 'per_tab',
    title: 'First page per tab only',
    description:
      'Focuses only on the very first web page loaded in a new tab.',
  },
  {
    value: 'every_page',
    title: 'Every page load',
    description: 'Focuses on every page load across websites.',
  },
];

const HYDRATION_MIN = 0;
const HYDRATION_MAX = 10000;
const SETTLE_MIN = 0;
const SETTLE_MAX = 2000;

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, Math.round(value)));
}

function formatBackupFilename(): string {
  const isoDate = new Date().toISOString().slice(0, 10);
  return `ready-for-input-backup-${isoDate}.json`;
}

async function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.onerror = () => {
      reject(new Error('Could not read the selected file.'));
    };
    reader.readAsText(file);
  });
}

export function Options() {
  const [bundle, setBundle] = useState<ReadyForInputBundle>(() =>
    createDefaultBundle(),
  );
  const [storageStatus, setStorageStatus] = useState<StorageBackendStatus>({
    backend: 'sync',
  });
  const [loading, setLoading] = useState<boolean>(true);

  // Paused sites state
  const [pausedSearch, setPausedSearch] = useState<string>('');
  const [newPausedHost, setNewPausedHost] = useState<string>('');
  const [pausedError, setPausedError] = useState<string | null>(null);

  // Custom pinned boxes state
  const [editingHost, setEditingHost] = useState<string | null>(null);
  const [editingSelector, setEditingSelector] = useState<string>('');
  const [editingError, setEditingError] = useState<string | null>(null);
  const [overrideError, setOverrideError] = useState<string | null>(null);

  // Behavior & backup feedback
  const [behaviorError, setBehaviorError] = useState<string | null>(null);
  const [backupFeedback, setBackupFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);
  const [confirmingReset, setConfirmingReset] = useState<boolean>(false);
  const importInputRef = useRef<HTMLInputElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const editBtnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const returnFocusHostRef = useRef<string | null>(null);
  const resetTriggerBtnRef = useRef<HTMLButtonElement>(null);
  const resetCancelBtnRef = useRef<HTMLButtonElement>(null);
  const wasConfirmingResetRef = useRef<boolean>(false);

  const refreshFromStorage = useCallback(async () => {
    try {
      const [loaded, backend] = await Promise.all([
        loadAllSettings(),
        getStorageBackendStatus(),
      ]);
      setBundle(loaded);
      setStorageStatus(backend);
    } catch {
      setBehaviorError('Could not load saved settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshFromStorage();
    const unsubscribe = subscribeSettingsChanged(() => {
      void refreshFromStorage();
    });
    return () => {
      unsubscribe();
    };
  }, [refreshFromStorage]);

  useEffect(() => {
    if (editingHost !== null) {
      editInputRef.current?.focus();
      return;
    }
    const hostToReturn = returnFocusHostRef.current;
    if (hostToReturn) {
      returnFocusHostRef.current = null;
      editBtnRefs.current.get(hostToReturn)?.focus();
    }
  }, [editingHost]);

  useEffect(() => {
    if (confirmingReset) {
      wasConfirmingResetRef.current = true;
      resetCancelBtnRef.current?.focus();
    } else if (wasConfirmingResetRef.current) {
      wasConfirmingResetRef.current = false;
      resetTriggerBtnRef.current?.focus();
    }
  }, [confirmingReset]);

  const filteredPausedHosts = useMemo(() => {
    const query = pausedSearch.trim().toLowerCase();
    if (!query) {
      return bundle.paused.hosts;
    }
    return bundle.paused.hosts.filter((host) =>
      host.toLowerCase().includes(query),
    );
  }, [bundle.paused.hosts, pausedSearch]);

  const overrideEntries = useMemo(() => {
    return Object.entries(bundle.overrides.selectors).sort(([a], [b]) =>
      a.localeCompare(b),
    );
  }, [bundle.overrides.selectors]);

  const handleAddPausedSite = async (event: Event) => {
    event.preventDefault();
    setPausedError(null);

    const normalized = normalizeHostname(newPausedHost);
    if (!normalized) {
      setPausedError('Enter a website domain like example.com.');
      return;
    }

    try {
      const result = await setHostPaused(normalized, true);
      setBundle((prev) => ({ ...prev, paused: result.paused }));
      setStorageStatus(result.status);
      setNewPausedHost('');
    } catch {
      setPausedError('Could not save paused site. Please try again.');
    }
  };

  const handleResumeSite = async (host: string) => {
    setPausedError(null);
    try {
      const result = await setHostPaused(host, false);
      setBundle((prev) => ({ ...prev, paused: result.paused }));
      setStorageStatus(result.status);
    } catch {
      setPausedError('Could not resume this site. Please try again.');
    }
  };

  const startEditingOverride = (host: string, selector: string) => {
    returnFocusHostRef.current = null;
    setOverrideError(null);
    setEditingHost(host);
    setEditingSelector(selector);
    setEditingError(null);
  };

  const cancelEditingOverride = () => {
    returnFocusHostRef.current = editingHost;
    setEditingHost(null);
    setEditingSelector('');
    setEditingError(null);
  };

  const handleSelectorDraftChange = (nextValue: string) => {
    setEditingSelector(nextValue);
    const validation = validateSelector(nextValue);
    setEditingError(
      validation.valid ? null : (validation.reason ?? 'Selector is not valid.'),
    );
  };

  const handleSaveOverride = async (host: string) => {
    const trimmed = editingSelector.trim();
    const validation = validateSelector(trimmed);
    if (!validation.valid) {
      setEditingError(validation.reason ?? 'Selector is not valid.');
      return;
    }

    try {
      const result = await setHostOverride(host, trimmed);
      setBundle((prev) => ({ ...prev, overrides: result.overrides }));
      setStorageStatus(result.status);
      returnFocusHostRef.current = host;
      setEditingHost(null);
      setEditingSelector('');
      setEditingError(null);
    } catch (err) {
      setEditingError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not save this selector.',
      );
    }
  };

  const handleRemoveOverride = async (host: string) => {
    setOverrideError(null);
    try {
      const result = await removeHostOverride(host);
      setBundle((prev) => ({ ...prev, overrides: result.overrides }));
      setStorageStatus(result.status);
      if (editingHost === host) {
        returnFocusHostRef.current = null;
        setEditingHost(null);
        setEditingSelector('');
        setEditingError(null);
      }
    } catch {
      setOverrideError('Could not remove pinned box. Please try again.');
    }
  };

  const updateConfig = async (patch: Partial<ReadyForInputConfig>) => {
    setBehaviorError(null);
    const nextConfig: ReadyForInputConfig = {
      ...bundle.config,
      ...patch,
    };
    setBundle((prev) => ({ ...prev, config: nextConfig }));
    try {
      const status = await saveConfig(nextConfig);
      setStorageStatus(status);
    } catch {
      setBehaviorError('Could not save behavior setting. Please try again.');
    }
  };

  const handleExport = () => {
    setBackupFeedback(null);
    try {
      const json = exportSettings(bundle);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = formatBackupFilename();
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 1000);
      setBackupFeedback({
        tone: 'success',
        text: 'Backup file downloaded.',
      });
    } catch {
      setBackupFeedback({
        tone: 'error',
        text: 'Could not export settings.',
      });
    }
  };

  const handleImportFile = async (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
      return;
    }

    setBackupFeedback(null);
    try {
      const rawText = await readFileAsText(file);
      const parsed = parseImportJson(rawText);
      if (!parsed.ok) {
        setBackupFeedback({
          tone: 'error',
          text: parsed.error,
        });
        return;
      }

      const nextStatus = await saveAllSettings(parsed.data);
      setBundle(parsed.data);
      setStorageStatus(nextStatus);
      returnFocusHostRef.current = null;
      setEditingHost(null);
      setEditingSelector('');
      setEditingError(null);
      setPausedError(null);

      const warningText =
        parsed.warnings.length > 0 ? ` ${parsed.warnings.join(' ')}` : '';
      setBackupFeedback({
        tone: 'success',
        text: `Settings imported successfully.${warningText}`,
      });
    } catch {
      setBackupFeedback({
        tone: 'error',
        text: 'Could not read or apply that backup file.',
      });
    } finally {
      input.value = '';
    }
  };

  const handleConfirmReset = async () => {
    setBackupFeedback(null);
    try {
      const result = await resetAllSettings();
      setBundle(result.bundle);
      setStorageStatus(result.status);
      setConfirmingReset(false);
      returnFocusHostRef.current = null;
      setEditingHost(null);
      setEditingSelector('');
      setEditingError(null);
      setPausedError(null);
      setBehaviorError(null);
      setBackupFeedback({
        tone: 'success',
        text: 'All settings have been reset to defaults.',
      });
    } catch {
      setBackupFeedback({
        tone: 'error',
        text: 'Could not reset settings. Please try again.',
      });
    }
  };

  return (
    <div class="rfi-options">
      <header class="rfi-options__header">
        <div class="rfi-options__brand">
          <BrandMark size={32} />
          <div>
            <h1 class="rfi-options__title">Ready for Input Settings</h1>
            <p class="rfi-options__subtitle">
              Manage paused sites, custom pinned boxes, and focus behavior.
            </p>
          </div>
        </div>
        <Switch
          checked={bundle.config.enabled}
          onChange={(next) => void updateConfig({ enabled: next })}
          label="Enable Ready for Input"
        />
      </header>

      <main class="rfi-options__main">
        {storageStatus.backend === 'local' ? (
          <div class="rfi-options__banner" role="status">
            Synced storage is full or unavailable, so your settings are saved on
            this device.
          </div>
        ) : null}

        {loading ? (
          <section class="rfi-options__section" aria-label="Loading settings">
            <p class="rfi-options__section-desc">Loading your settings...</p>
          </section>
        ) : (
          <>
            <section
              class="rfi-options__section"
              aria-labelledby="rfi-paused-heading"
            >
              <div class="rfi-options__section-head">
                <h2 id="rfi-paused-heading" class="rfi-options__section-title">
                  Paused Sites
                </h2>
                <p class="rfi-options__section-desc">
                  Ready for Input will not move focus automatically on these websites.
                </p>
              </div>

              <div class="rfi-options__toolbar">
                <div>
                  <label htmlFor="rfi-paused-filter" class="rfi-sr-only">
                    Filter paused sites
                  </label>
                  <input
                    id="rfi-paused-filter"
                    type="search"
                    class="rfi-input"
                    placeholder="Filter paused sites..."
                    value={pausedSearch}
                    onInput={(e) =>
                      setPausedSearch((e.currentTarget as HTMLInputElement).value)
                    }
                  />
                </div>

                <form
                  class="rfi-options__add-form"
                  onSubmit={(e) => void handleAddPausedSite(e)}
                  noValidate
                >
                  <div class="rfi-options__add-field">
                    <label htmlFor="rfi-add-paused-input" class="rfi-sr-only">
                      Website domain to pause
                    </label>
                    <input
                      id="rfi-add-paused-input"
                      type="text"
                      class="rfi-input"
                      placeholder="example.com"
                      value={newPausedHost}
                      aria-invalid={pausedError ? 'true' : 'false'}
                      aria-describedby={
                        pausedError ? 'rfi-paused-error' : undefined
                      }
                      onInput={(e) => {
                        setNewPausedHost(
                          (e.currentTarget as HTMLInputElement).value,
                        );
                        if (pausedError) setPausedError(null);
                      }}
                    />
                  </div>
                  <button type="submit" class="rfi-btn rfi-btn--primary">
                    Pause site
                  </button>
                </form>
              </div>

              {pausedError ? (
                <p
                  id="rfi-paused-error"
                  class="rfi-options__inline-error"
                  role="alert"
                >
                  {pausedError}
                </p>
              ) : null}

              {bundle.paused.hosts.length === 0 ? (
                <p class="rfi-options__empty">
                  No paused sites yet. Add a website above or pause a site from
                  the toolbar popup.
                </p>
              ) : filteredPausedHosts.length === 0 ? (
                <p class="rfi-options__empty">
                  No paused sites match "{pausedSearch.trim()}".
                </p>
              ) : (
                <ul class="rfi-options__list">
                  {filteredPausedHosts.map((host) => (
                    <li key={host} class="rfi-options__list-item">
                      <span class="rfi-options__host">{host}</span>
                      <button
                        type="button"
                        class="rfi-btn rfi-btn--secondary rfi-btn--sm"
                        aria-label={`Resume on ${host}`}
                        onClick={() => void handleResumeSite(host)}
                      >
                        Resume
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section
              class="rfi-options__section"
              aria-labelledby="rfi-overrides-heading"
            >
              <div class="rfi-options__section-head">
                <h2 id="rfi-overrides-heading" class="rfi-options__section-title">
                  Custom Pinned Boxes
                </h2>
                <p class="rfi-options__section-desc">
                  Pinned boxes take top priority on their matching website.
                </p>
              </div>

              {overrideError ? (
                <p class="rfi-options__inline-error" role="alert">
                  {overrideError}
                </p>
              ) : null}

              {overrideEntries.length === 0 ? (
                <p class="rfi-options__empty">
                  No custom pinned boxes saved yet. Open the Ready for Input popup
                  on any site and choose "Pick box on this site" to pin an
                  input.
                </p>
              ) : (
                <ul class="rfi-options__list">
                  {overrideEntries.map(([host, selector]) => {
                    const isEditing = editingHost === host;
                    return (
                      <li key={host} class="rfi-options__override-item">
                        <div class="rfi-options__override-top">
                          <span class="rfi-options__host">{host}</span>
                          {!isEditing ? (
                            <div class="rfi-options__override-actions">
                              <button
                                ref={(el) => {
                                  if (el) {
                                    editBtnRefs.current.set(host, el);
                                  } else {
                                    editBtnRefs.current.delete(host);
                                  }
                                }}
                                type="button"
                                class="rfi-btn rfi-btn--secondary rfi-btn--sm"
                                aria-label={`Edit pinned box for ${host}`}
                                onClick={() =>
                                  startEditingOverride(host, selector)
                                }
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                class="rfi-btn rfi-btn--danger-outline rfi-btn--sm"
                                aria-label={`Remove pinned box for ${host}`}
                                onClick={() => void handleRemoveOverride(host)}
                              >
                                Remove
                              </button>
                            </div>
                          ) : null}
                        </div>

                        {isEditing ? (
                          <div class="rfi-options__edit-box">
                            <label
                              htmlFor={`rfi-edit-selector-${host}`}
                              class="rfi-sr-only"
                            >
                              Selector for {host}
                            </label>
                            <input
                              ref={editInputRef}
                              id={`rfi-edit-selector-${host}`}
                              type="text"
                              class="rfi-input rfi-input--mono"
                              value={editingSelector}
                              aria-invalid={editingError ? 'true' : 'false'}
                              aria-describedby={
                                editingError
                                  ? `rfi-edit-error-${host}`
                                  : undefined
                              }
                              onInput={(e) =>
                                handleSelectorDraftChange(
                                  (e.currentTarget as HTMLInputElement).value,
                                )
                              }
                            />
                            {editingError ? (
                              <p
                                id={`rfi-edit-error-${host}`}
                                class="rfi-options__inline-error"
                                role="alert"
                              >
                                {editingError}
                              </p>
                            ) : null}
                            <div class="rfi-options__edit-actions">
                              <button
                                type="button"
                                class="rfi-btn rfi-btn--primary rfi-btn--sm"
                                onClick={() => void handleSaveOverride(host)}
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                class="rfi-btn rfi-btn--secondary rfi-btn--sm"
                                onClick={cancelEditingOverride}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <code class="rfi-options__code">{selector}</code>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section
              class="rfi-options__section"
              aria-labelledby="rfi-behavior-heading"
            >
              <div class="rfi-options__section-head">
                <h2 id="rfi-behavior-heading" class="rfi-options__section-title">
                  Behavior Settings
                </h2>
                <p class="rfi-options__section-desc">
                  Fine-tune how Ready for Input waits for pages and shows focus.
                </p>
              </div>

              {behaviorError ? (
                <p class="rfi-options__inline-error" role="alert">
                  {behaviorError}
                </p>
              ) : null}

              <div class="rfi-options__settings-list">
                <fieldset class="rfi-options__radio-group">
                  <legend class="rfi-options__field-label">
                    When to auto-focus
                  </legend>
                  <p class="rfi-options__field-desc">
                    Choose whether Ready for Input focuses once per website,
                    once per tab, or on every page load.
                  </p>
                  <div class="rfi-options__radio-list">
                    {FOCUS_FREQUENCY_OPTIONS.map((opt) => (
                      <label key={opt.value} class="rfi-options__radio-card">
                        <input
                          type="radio"
                          name="rfi-focus-frequency"
                          class="rfi-options__radio-input"
                          value={opt.value}
                          checked={bundle.config.focusFrequency === opt.value}
                          onChange={() =>
                            void updateConfig({ focusFrequency: opt.value })
                          }
                        />
                        <span class="rfi-options__radio-copy">
                          <span class="rfi-options__radio-title">
                            {opt.title}
                          </span>
                          <span class="rfi-options__radio-desc">
                            {opt.description}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>

                <hr class="rfi-options__divider" />

                <div class="rfi-options__range-group">
                  <div class="rfi-options__range-head">
                    <label
                      htmlFor="rfi-hydration-number"
                      class="rfi-options__field-label"
                    >
                      Wait for dynamic pages
                    </label>
                  </div>
                  <p class="rfi-options__field-desc">
                    How long to watch for search boxes that appear shortly after
                    a page loads.
                  </p>
                  <div class="rfi-options__range-controls">
                    <input
                      id="rfi-hydration-range"
                      type="range"
                      class="rfi-options__slider"
                      min={HYDRATION_MIN}
                      max={HYDRATION_MAX}
                      step={100}
                      value={bundle.config.hydrationTimeoutMs}
                      aria-label="Wait for dynamic pages slider"
                      onInput={(e) => {
                        const val = clampNumber(
                          Number((e.currentTarget as HTMLInputElement).value),
                          HYDRATION_MIN,
                          HYDRATION_MAX,
                        );
                        setBundle((prev) => ({
                          ...prev,
                          config: { ...prev.config, hydrationTimeoutMs: val },
                        }));
                      }}
                      onChange={(e) => {
                        const val = clampNumber(
                          Number((e.currentTarget as HTMLInputElement).value),
                          HYDRATION_MIN,
                          HYDRATION_MAX,
                        );
                        void updateConfig({ hydrationTimeoutMs: val });
                      }}
                    />
                    <div class="rfi-options__number-wrap">
                      <input
                        id="rfi-hydration-number"
                        type="number"
                        class="rfi-input rfi-options__number-input"
                        min={HYDRATION_MIN}
                        max={HYDRATION_MAX}
                        step={100}
                        value={bundle.config.hydrationTimeoutMs}
                        onChange={(e) => {
                          const input = e.currentTarget as HTMLInputElement;
                          const raw = input.value.trim();
                          const parsed =
                            raw === '' ? HYDRATION_MIN : Number(raw);
                          const clamped = clampNumber(
                            parsed,
                            HYDRATION_MIN,
                            HYDRATION_MAX,
                          );
                          input.value = String(clamped);
                          void updateConfig({ hydrationTimeoutMs: clamped });
                        }}
                      />
                      <span class="rfi-options__unit">ms</span>
                    </div>
                  </div>
                </div>

                <hr class="rfi-options__divider" />

                <div class="rfi-options__range-group">
                  <div class="rfi-options__range-head">
                    <label
                      htmlFor="rfi-settle-number"
                      class="rfi-options__field-label"
                    >
                      Delay before focusing
                    </label>
                  </div>
                  <p class="rfi-options__field-desc">
                    Optional brief pause before placing focus once a box is
                    ready.
                  </p>
                  <div class="rfi-options__range-controls">
                    <input
                      id="rfi-settle-range"
                      type="range"
                      class="rfi-options__slider"
                      min={SETTLE_MIN}
                      max={SETTLE_MAX}
                      step={50}
                      value={bundle.config.settleDelayMs}
                      aria-label="Delay before focusing slider"
                      onInput={(e) => {
                        const val = clampNumber(
                          Number((e.currentTarget as HTMLInputElement).value),
                          SETTLE_MIN,
                          SETTLE_MAX,
                        );
                        setBundle((prev) => ({
                          ...prev,
                          config: { ...prev.config, settleDelayMs: val },
                        }));
                      }}
                      onChange={(e) => {
                        const val = clampNumber(
                          Number((e.currentTarget as HTMLInputElement).value),
                          SETTLE_MIN,
                          SETTLE_MAX,
                        );
                        void updateConfig({ settleDelayMs: val });
                      }}
                    />
                    <div class="rfi-options__number-wrap">
                      <input
                        id="rfi-settle-number"
                        type="number"
                        class="rfi-input rfi-options__number-input"
                        min={SETTLE_MIN}
                        max={SETTLE_MAX}
                        step={50}
                        value={bundle.config.settleDelayMs}
                        onChange={(e) => {
                          const input = e.currentTarget as HTMLInputElement;
                          const raw = input.value.trim();
                          const parsed = raw === '' ? SETTLE_MIN : Number(raw);
                          const clamped = clampNumber(
                            parsed,
                            SETTLE_MIN,
                            SETTLE_MAX,
                          );
                          input.value = String(clamped);
                          void updateConfig({ settleDelayMs: clamped });
                        }}
                      />
                      <span class="rfi-options__unit">ms</span>
                    </div>
                  </div>
                </div>

                <hr class="rfi-options__divider" />

                <Switch
                  checked={bundle.config.spaRefocus}
                  onChange={(next) => void updateConfig({ spaRefocus: next })}
                  disabled={bundle.config.focusFrequency !== 'every_page'}
                  label="Re-focus when navigating inside single-page sites"
                  description="Applies when set to Every page load. Focuses the text box again when moving to a new page inside modern web apps."
                />

                <hr class="rfi-options__divider" />

                <Switch
                  checked={bundle.config.highlightRing}
                  onChange={(next) =>
                    void updateConfig({ highlightRing: next })
                  }
                  label="Show subtle focus ring"
                  description="Briefly highlight the box Ready for Input focused so it is easy to spot."
                />

                <hr class="rfi-options__divider" />

                <Switch
                  checked={bundle.config.builtinExclusions}
                  onChange={(next) =>
                    void updateConfig({ builtinExclusions: next })
                  }
                  label="Skip web editors and video players automatically"
                  description="Avoids stealing keyboard shortcuts on canvas tools, online documents, and active video players."
                />
              </div>
            </section>

            <section
              class="rfi-options__section"
              aria-labelledby="rfi-backup-heading"
            >
              <div class="rfi-options__section-head">
                <h2 id="rfi-backup-heading" class="rfi-options__section-title">
                  Backup &amp; Reset
                </h2>
                <p class="rfi-options__section-desc">
                  Export your settings to a backup file, restore a saved
                  backup, or start fresh.
                </p>
              </div>

              <div class="rfi-options__backup-actions">
                <button
                  type="button"
                  class="rfi-btn rfi-btn--secondary"
                  onClick={handleExport}
                >
                  Export settings
                </button>

                <label class="rfi-btn rfi-btn--secondary rfi-options__file-label">
                  <span>Import settings</span>
                  <input
                    ref={importInputRef}
                    type="file"
                    accept=".json,application/json"
                    class="rfi-options__file-input"
                    aria-label="Import settings"
                    onChange={(e) => void handleImportFile(e)}
                  />
                </label>

                {!confirmingReset ? (
                  <button
                    ref={resetTriggerBtnRef}
                    type="button"
                    class="rfi-btn rfi-btn--danger-outline"
                    onClick={() => {
                      setBackupFeedback(null);
                      setConfirmingReset(true);
                    }}
                  >
                    Reset all settings
                  </button>
                ) : null}
              </div>

              {confirmingReset ? (
                <div class="rfi-options__confirm-box" role="alert">
                  <span>
                    Reset all preferences, paused sites, and pinned boxes back
                    to defaults?
                  </span>
                  <div class="rfi-options__confirm-actions">
                    <button
                      type="button"
                      class="rfi-btn rfi-btn--danger rfi-btn--sm"
                      onClick={() => void handleConfirmReset()}
                    >
                      Confirm reset
                    </button>
                    <button
                      ref={resetCancelBtnRef}
                      type="button"
                      class="rfi-btn rfi-btn--secondary rfi-btn--sm"
                      onClick={() => setConfirmingReset(false)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}

              {backupFeedback ? (
                <p
                  class={`rfi-options__status-msg rfi-options__status-msg--${backupFeedback.tone}`}
                  role={backupFeedback.tone === 'error' ? 'alert' : 'status'}
                >
                  {backupFeedback.text}
                </p>
              ) : null}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
