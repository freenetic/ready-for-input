import { useCallback, useEffect, useState } from 'preact/hooks';
import {
  loadAllSettings,
  normalizeHostname,
  removeHostOverride,
  saveConfig,
  setHostPaused,
  subscribeSettingsChanged,
} from '../core/storage';
import { createDefaultBundle } from '../core/storage/defaults';
import type { ReadyForInputBundle } from '../core/storage/types';
import {
  getAllCommands,
  openOptionsPage,
  queryTabs,
  runtimeSendMessage,
  sendMessageToTab,
} from '../platform/chrome';
import { type FocusStatus, formatStatusMessage } from '../shared/messages';
import { BrandMark, StatusBadge, Switch } from '../ui/components';

const DEFAULT_SHORTCUT = 'Alt+Shift+S';
const FOCUS_COMMAND_NAME = 'focus-best-input';

function isRestrictedUrl(url: string | undefined): boolean {
  if (!url) {
    return false;
  }
  const lower = url.trim().toLowerCase();
  if (
    lower.startsWith('chrome://') ||
    lower.startsWith('edge://') ||
    lower.startsWith('about:') ||
    lower.startsWith('chrome-extension://') ||
    lower.startsWith('devtools://') ||
    lower.startsWith('view-source:') ||
    lower.startsWith('file://')
  ) {
    return true;
  }
  if (
    lower.startsWith('https://chromewebstore.google.com') ||
    lower.startsWith('https://chrome.google.com/webstore')
  ) {
    return true;
  }
  return false;
}

function isRegularWebUrl(url: string | undefined): boolean {
  if (!url) {
    return false;
  }
  const lower = url.trim().toLowerCase();
  return (
    (lower.startsWith('http://') || lower.startsWith('https://')) &&
    !isRestrictedUrl(lower)
  );
}

function hasHostOverride(
  selectors: Record<string, string>,
  host: string,
): boolean {
  return Boolean(host) && Object.hasOwn(selectors, host);
}

function parseTabIdQueryParam(): {
  tabId: number | null;
  hasTabIdParam: boolean;
} {
  if (typeof window === 'undefined') {
    return { tabId: null, hasTabIdParam: false };
  }
  const params = new URLSearchParams(window.location.search);
  if (!params.has('tabId')) {
    return { tabId: null, hasTabIdParam: false };
  }
  const raw = params.get('tabId');
  if (!raw || !/^\d+$/.test(raw)) {
    return { tabId: null, hasTabIdParam: true };
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return { tabId: null, hasTabIdParam: true };
  }
  return { tabId: parsed, hasTabIdParam: true };
}

function makeRestrictedStatus(): FocusStatus {
  return {
    code: 'restricted_page',
    hostname: '',
    category: null,
    layer: null,
    hasOverride: false,
    message: formatStatusMessage('restricted_page', null, null),
    updatedAt: Date.now(),
  };
}

function reconcileStatusWithBundle(
  rawStatus: FocusStatus,
  nextBundle: ReadyForInputBundle,
): FocusStatus {
  if (rawStatus.code === 'restricted_page' || !rawStatus.hostname) {
    return makeRestrictedStatus();
  }

  const normalizedHost =
    normalizeHostname(rawStatus.hostname) ?? rawStatus.hostname.toLowerCase();
  const hasOverride = hasHostOverride(
    nextBundle.overrides.selectors,
    normalizedHost,
  );

  if (!nextBundle.config.enabled) {
    return {
      ...rawStatus,
      hostname: normalizedHost,
      code: 'paused_global',
      hasOverride,
      message: formatStatusMessage('paused_global', null, null),
    };
  }

  if (nextBundle.paused.hosts.includes(normalizedHost)) {
    return {
      ...rawStatus,
      hostname: normalizedHost,
      code: 'paused_site',
      hasOverride,
      message: formatStatusMessage('paused_site', null, null),
    };
  }

  return {
    ...rawStatus,
    hostname: normalizedHost,
    hasOverride,
  };
}

export function Popup() {
  const [bundle, setBundle] = useState<ReadyForInputBundle>(() =>
    createDefaultBundle(),
  );
  const [targetTabId, setTargetTabId] = useState<number | null>(null);
  const [hasTabIdParam, setHasTabIdParam] = useState<boolean>(false);
  const [status, setStatus] = useState<FocusStatus | null>(null);
  const [reloadNeeded, setReloadNeeded] = useState<boolean>(false);
  const [shortcut, setShortcut] = useState<string>(DEFAULT_SHORTCUT);
  const [loading, setLoading] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadPopupState = useCallback(async () => {
    try {
      const [loadedBundle, commands] = await Promise.all([
        loadAllSettings(),
        getAllCommands(),
      ]);
      setBundle(loadedBundle);

      const focusCmd = commands.find((c) => c.name === FOCUS_COMMAND_NAME);
      if (focusCmd?.shortcut && focusCmd.shortcut.trim().length > 0) {
        setShortcut(focusCmd.shortcut.trim());
      } else {
        setShortcut(DEFAULT_SHORTCUT);
      }

      const { tabId: paramTabId, hasTabIdParam: fromQuery } =
        parseTabIdQueryParam();
      setHasTabIdParam(fromQuery);

      let resolvedTabId: number | null = paramTabId;
      let tabUrl: string | undefined;

      if (resolvedTabId === null && !fromQuery) {
        const tabs = await queryTabs({ active: true, currentWindow: true });
        const activeTab = tabs[0];
        if (typeof activeTab?.id === 'number' && activeTab.id >= 0) {
          resolvedTabId = activeTab.id;
        }
        tabUrl = activeTab?.url;
      }

      setTargetTabId(resolvedTabId);

      if (resolvedTabId === null || isRestrictedUrl(tabUrl)) {
        setReloadNeeded(false);
        setStatus(makeRestrictedStatus());
        return;
      }

      try {
        const tabStatus = await sendMessageToTab<FocusStatus>(resolvedTabId, {
          type: 'rfi:get-status',
        });

        if (
          tabStatus &&
          typeof tabStatus.code === 'string' &&
          typeof tabStatus.hostname === 'string' &&
          tabStatus.hostname.length > 0 &&
          tabStatus.code !== 'restricted_page'
        ) {
          setReloadNeeded(false);
          setStatus(reconcileStatusWithBundle(tabStatus, loadedBundle));
        } else {
          setReloadNeeded(isRegularWebUrl(tabUrl));
          setStatus(makeRestrictedStatus());
        }
      } catch {
        setReloadNeeded(isRegularWebUrl(tabUrl));
        setStatus(makeRestrictedStatus());
      }
    } catch {
      setErrorMessage('Could not load Ready for Input settings.');
      setReloadNeeded(false);
      setStatus(makeRestrictedStatus());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPopupState();
    const unsubscribe = subscribeSettingsChanged(() => {
      void loadPopupState();
    });
    return () => {
      unsubscribe();
    };
  }, [loadPopupState]);

  const handleGlobalToggle = async (nextEnabled: boolean) => {
    setErrorMessage(null);
    setBusy(true);
    try {
      const nextConfig = { ...bundle.config, enabled: nextEnabled };
      await saveConfig(nextConfig);
      const nextBundle: ReadyForInputBundle = {
        ...bundle,
        config: nextConfig,
      };
      setBundle(nextBundle);

      if (
        targetTabId !== null &&
        status &&
        status.code !== 'restricted_page' &&
        status.hostname
      ) {
        if (!nextEnabled) {
          setStatus(reconcileStatusWithBundle(status, nextBundle));
        } else {
          await runtimeSendMessage({
            type: 'rfi:reset-tab-visit',
            tabId: targetTabId,
          }).catch(() => {});
          try {
            const refreshed = await sendMessageToTab<FocusStatus>(targetTabId, {
              type: 'rfi:refocus-now',
              bypassInteractionGuard: false,
            });
            if (refreshed && refreshed.hostname) {
              setStatus(reconcileStatusWithBundle(refreshed, nextBundle));
            } else {
              await loadPopupState();
            }
          } catch {
            await loadPopupState();
          }
        }
      }
    } catch {
      setErrorMessage('Could not update extension state. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSitePause = async () => {
    if (!status || !status.hostname || status.code === 'restricted_page') {
      return;
    }
    const hostname = status.hostname;
    const isCurrentlyPaused = bundle.paused.hosts.includes(hostname);
    const nextPausedFlag = !isCurrentlyPaused;

    setErrorMessage(null);
    setBusy(true);
    try {
      const { paused: updatedPaused } = await setHostPaused(
        hostname,
        nextPausedFlag,
      );
      const nextBundle: ReadyForInputBundle = {
        ...bundle,
        paused: updatedPaused,
      };
      setBundle(nextBundle);

      if (nextPausedFlag) {
        setStatus({
          ...status,
          code: 'paused_site',
          message: formatStatusMessage('paused_site', null, null),
          updatedAt: Date.now(),
        });
      } else if (targetTabId !== null && nextBundle.config.enabled) {
        await runtimeSendMessage({
          type: 'rfi:reset-tab-visit',
          tabId: targetTabId,
        }).catch(() => {});
        try {
          const refreshed = await sendMessageToTab<FocusStatus>(targetTabId, {
            type: 'rfi:refocus-now',
            bypassInteractionGuard: false,
          });
          if (refreshed && refreshed.hostname) {
            setStatus(reconcileStatusWithBundle(refreshed, nextBundle));
          } else {
            await loadPopupState();
          }
        } catch {
          await loadPopupState();
        }
      } else {
        setStatus(reconcileStatusWithBundle(status, nextBundle));
      }
    } catch {
      setErrorMessage('Could not update pause setting for this site.');
    } finally {
      setBusy(false);
    }
  };

  const handleStartPicker = async () => {
    if (targetTabId === null) {
      return;
    }
    setErrorMessage(null);
    setBusy(true);
    try {
      await sendMessageToTab(targetTabId, { type: 'rfi:start-picker' });
      if (!hasTabIdParam && typeof window !== 'undefined') {
        window.close();
      }
    } catch {
      setErrorMessage(
        'Could not start the box picker on this page. Try reloading the tab.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleClearOverride = async () => {
    if (!status || !status.hostname) {
      return;
    }
    const hostname = status.hostname;
    setErrorMessage(null);
    setBusy(true);
    try {
      const { overrides: updatedOverrides } =
        await removeHostOverride(hostname);
      const nextBundle: ReadyForInputBundle = {
        ...bundle,
        overrides: updatedOverrides,
      };
      setBundle(nextBundle);

      if (targetTabId !== null) {
        try {
          const res = await sendMessageToTab<{
            ok?: boolean;
            status?: FocusStatus;
          }>(targetTabId, {
            type: 'rfi:clear-override',
            hostname,
          });
          if (res?.status && res.status.hostname) {
            setStatus(reconcileStatusWithBundle(res.status, nextBundle));
          } else {
            setStatus(reconcileStatusWithBundle(status, nextBundle));
          }
        } catch {
          setStatus(reconcileStatusWithBundle(status, nextBundle));
        }
      } else {
        setStatus(reconcileStatusWithBundle(status, nextBundle));
      }
    } catch {
      setErrorMessage('Could not clear the pinned box for this site.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenSettings = () => {
    void openOptionsPage();
  };

  const isRestricted =
    !status || status.code === 'restricted_page' || !status.hostname;
  const currentHost = status?.hostname ?? '';
  const isSitePaused =
    Boolean(currentHost) && bundle.paused.hosts.includes(currentHost);
  const hasOverride =
    Boolean(currentHost) &&
    (Boolean(status?.hasOverride) ||
      hasHostOverride(bundle.overrides.selectors, currentHost));

  return (
    <div class="rfi-popup">
      <header class="rfi-popup__header">
        <div class="rfi-popup__brand">
          <BrandMark size={24} />
          <h1 class="rfi-popup__title">Ready for Input</h1>
        </div>
        <div class="rfi-popup__header-toggle">
          <span class="rfi-popup__toggle-state" aria-hidden="true">
            {bundle.config.enabled ? 'On' : 'Paused'}
          </span>
          <Switch
            checked={bundle.config.enabled}
            onChange={(next) => void handleGlobalToggle(next)}
            label="Enable Ready for Input globally"
            hideLabelText
            disabled={busy}
          />
        </div>
      </header>

      {errorMessage ? (
        <div class="rfi-popup__error" role="alert">
          {errorMessage}
        </div>
      ) : null}

      <main>
        {loading ? (
          <div class="rfi-popup__card">
            <p class="rfi-popup__loading">Checking current page...</p>
          </div>
        ) : isRestricted ? (
          <section class="rfi-popup__card" aria-label="Current page status">
            <StatusBadge
              code="restricted_page"
              message={
                reloadNeeded
                  ? 'Reload needed'
                  : formatStatusMessage('restricted_page')
              }
            />
            <p class="rfi-popup__empty-title">
              {reloadNeeded
                ? 'Reload this page to use Ready for Input'
                : 'Cannot focus on this page'}
            </p>
            <p class="rfi-popup__empty-body">
              {reloadNeeded
                ? 'This tab was opened before Ready for Input was installed or updated. Reload the page so Ready for Input can run here.'
                : 'Browser system pages and extension galleries do not allow extensions to run. Open any regular website to auto-focus text boxes or customize settings.'}
            </p>
          </section>
        ) : (
          <section class="rfi-popup__card" aria-label="Current site controls">
            <div class="rfi-popup__site-top">
              <div class="rfi-popup__site-meta">
                <span class="rfi-popup__site-kicker">Current site</span>
                <p class="rfi-popup__hostname">{currentHost}</p>
              </div>
              {hasOverride ? (
                <span class="rfi-popup__pinned-tag">Pinned box</span>
              ) : null}
            </div>

            <StatusBadge code={status.code} message={status.message} />

            <div class="rfi-popup__site-actions">
              <button
                type="button"
                class={
                  isSitePaused
                    ? 'rfi-btn rfi-btn--primary rfi-popup__btn-full'
                    : 'rfi-btn rfi-btn--secondary rfi-popup__btn-full'
                }
                disabled={busy}
                onClick={() => void handleToggleSitePause()}
              >
                {isSitePaused ? 'Resume on this site' : 'Pause on this site'}
              </button>

              <button
                type="button"
                class="rfi-btn rfi-btn--subtle rfi-popup__btn-full"
                disabled={busy}
                onClick={() => void handleStartPicker()}
              >
                Pick box on this site
              </button>

              {hasOverride ? (
                <button
                  type="button"
                  class="rfi-btn rfi-btn--danger-outline rfi-popup__btn-full"
                  disabled={busy}
                  onClick={() => void handleClearOverride()}
                >
                  Clear pinned box
                </button>
              ) : null}
            </div>
          </section>
        )}
      </main>

      <footer class="rfi-popup__footer">
        <span class="rfi-popup__shortcut">
          <span>Refocus:</span>
          <kbd class="rfi-popup__kbd">{shortcut}</kbd>
        </span>
        <button
          type="button"
          class="rfi-btn rfi-btn--link"
          onClick={handleOpenSettings}
        >
          Settings
        </button>
      </footer>
    </div>
  );
}
