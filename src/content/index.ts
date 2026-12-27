import {
  classifyAndScoreCandidate,
  detectBestInput,
  hasValidOverride,
} from '../core/detector';
import type { DetectionLayer } from '../core/detector/types';
import {
  InteractionTracker,
  isEditableOrInteractive,
  isElementFocused,
  isExcludedAppHost,
  runSafetyGuards,
} from '../core/guards';
import { getDeepActiveElement } from '../core/selector/shadow-dom';
import {
  loadAllSettings,
  normalizeHostname,
  removeHostOverride,
  subscribeSettingsChanged,
} from '../core/storage';
import { createDefaultBundle } from '../core/storage/defaults';
import type {
  CandidateCategory,
  JustStartTypingBundle,
} from '../core/storage/types';
import { onRuntimeMessage, runtimeSendMessage } from '../platform/chrome';
import {
  type FocusStatus,
  type FocusStatusCode,
  type TabLoadClaimResponse,
  formatStatusMessage,
  isRuntimeMessage,
} from '../shared/messages';
import { clearFocusHighlight, showFocusHighlight } from './highlight';
import { cancelPicker, isPickerActive, startPicker } from './picker';

const CONTENT_INSTALLED_SYMBOL = Symbol.for(
  'justStartTyping.contentScriptInstalled',
);
const SPA_DEBOUNCE_MS = 120;
const SPA_COOLDOWN_MS = 300;
const HYDRATION_THROTTLE_MS = 100;

type WindowWithContentFlag = Window & {
  [CONTENT_INSTALLED_SYMBOL]?: boolean;
};

function getNormalizedHost(): string {
  const raw = window.location.hostname || '';
  return normalizeHostname(raw) ?? raw.toLowerCase().replace(/\.+$/, '');
}

function isBackForwardNavigation(): boolean {
  try {
    const entries = performance.getEntriesByType(
      'navigation',
    ) as PerformanceNavigationTiming[];
    return entries[0]?.type === 'back_forward';
  } catch {
    return false;
  }
}

function isEditableTypingTarget(el: Element | null): boolean {
  if (!el || el === document.body || el === document.documentElement) {
    return false;
  }
  const tag = el.tagName;
  if (tag === 'INPUT') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return (
      type !== 'button' &&
      type !== 'submit' &&
      type !== 'reset' &&
      type !== 'checkbox' &&
      type !== 'radio' &&
      type !== 'hidden'
    );
  }
  if (tag === 'TEXTAREA') {
    return true;
  }
  if (
    (el as HTMLElement).isContentEditable ||
    (el.hasAttribute('contenteditable') &&
      el.getAttribute('contenteditable')?.toLowerCase() !== 'false')
  ) {
    return true;
  }
  const role = el.getAttribute('role')?.toLowerCase();
  if (role === 'textbox' || role === 'searchbox' || role === 'combobox') {
    return true;
  }
  return isEditableOrInteractive(el) && tag !== 'BODY' && tag !== 'A' && tag !== 'BUTTON';
}

(function initContentScript(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  const win = window as WindowWithContentFlag;
  if (win[CONTENT_INSTALLED_SYMBOL]) {
    return;
  }
  try {
    Object.defineProperty(win, CONTENT_INSTALLED_SYMBOL, {
      value: true,
      configurable: false,
      enumerable: false,
      writable: false,
    });
  } catch {
    win[CONTENT_INSTALLED_SYMBOL] = true;
  }

  // Attach interaction tracker immediately at document_end before async storage loads
  const tracker = new InteractionTracker(window, document, 40);
  tracker.attach();

  let currentBundle: JustStartTypingBundle = createDefaultBundle();
  let lastPathname = window.location.pathname;
  let lastSpaTriggerAt = 0;
  let spaDebounceTimer: number | null = null;
  let passToken = 0;

  let activeObserver: MutationObserver | null = null;
  let hydrationTimer: number | null = null;
  let hydrationThrottleTimer: number | null = null;
  let settleTimer: number | null = null;
  let interactUnsubscribe: (() => void) | null = null;

  let lastAutoFocusedElement: Element | null = null;
  let trackedBlurCleanup: (() => void) | null = null;

  let lastStatus: FocusStatus = {
    code: 'skipped_no_match',
    hostname: getNormalizedHost(),
    category: null,
    layer: null,
    hasOverride: false,
    message: formatStatusMessage('skipped_no_match', null, null),
    updatedAt: Date.now(),
  };

  function clearTrackedAutoFocus(): void {
    if (trackedBlurCleanup) {
      trackedBlurCleanup();
      trackedBlurCleanup = null;
    }
    lastAutoFocusedElement = null;
  }

  function setTrackedAutoFocus(el: Element): void {
    clearTrackedAutoFocus();
    lastAutoFocusedElement = el;
    const onBlur = () => {
      if (lastAutoFocusedElement === el) {
        lastAutoFocusedElement = null;
        trackedBlurCleanup = null;
      }
    };
    el.addEventListener('blur', onBlur);
    trackedBlurCleanup = () => {
      el.removeEventListener('blur', onBlur);
    };
  }

  function stopActivePassWatchers(): void {
    if (activeObserver) {
      activeObserver.disconnect();
      activeObserver = null;
    }
    if (hydrationTimer !== null) {
      window.clearTimeout(hydrationTimer);
      hydrationTimer = null;
    }
    if (hydrationThrottleTimer !== null) {
      window.clearTimeout(hydrationThrottleTimer);
      hydrationThrottleTimer = null;
    }
    if (settleTimer !== null) {
      window.clearTimeout(settleTimer);
      settleTimer = null;
    }
    if (interactUnsubscribe) {
      interactUnsubscribe();
      interactUnsubscribe = null;
    }
  }

  function publishStatus(
    code: FocusStatusCode,
    category: CandidateCategory | null = null,
    layer: DetectionLayer | null = null,
  ): FocusStatus {
    const hostname = getNormalizedHost();
    const status: FocusStatus = {
      code,
      hostname,
      category,
      layer,
      hasOverride: hasValidOverride(hostname, currentBundle.overrides),
      message: formatStatusMessage(code, category, layer),
      updatedAt: Date.now(),
    };
    lastStatus = status;
    void runtimeSendMessage({ type: 'jst:status-update', status }).catch(() => {
      // Background worker may be asleep or unavailable in unit context
    });
    return status;
  }

  function focusMatchedElement(
    element: Element,
    category: CandidateCategory | null,
    layer: DetectionLayer | null,
  ): FocusStatus {
    clearFocusHighlight();
    clearTrackedAutoFocus();

    try {
      (element as HTMLElement).focus({ preventScroll: true });
    } catch {
      return publishStatus('skipped_focus_failed', null, layer);
    }

    if (!isElementFocused(element, document)) {
      return publishStatus('skipped_focus_failed', null, layer);
    }

    setTrackedAutoFocus(element);
    if (currentBundle.config.highlightRing) {
      showFocusHighlight(element, document, window);
    }

    return publishStatus('focused', category, layer);
  }

  function startHydrationWatcher(
    token: number,
    hostname: string,
    overrideExists: boolean,
  ): void {
    const timeoutMs = currentBundle.config.hydrationTimeoutMs;
    if (timeoutMs <= 0 || !document.documentElement) {
      publishStatus('skipped_no_match');
      return;
    }

    const evaluateOnMutation = () => {
      if (token !== passToken || isPickerActive()) {
        stopActivePassWatchers();
        return;
      }

      const guard = runSafetyGuards({
        doc: document,
        win: window,
        hostname,
        pathname: window.location.pathname,
        config: currentBundle.config,
        pausedHosts: currentBundle.paused.hosts,
        userInteracted: tracker.hasInteracted(),
        bypassInteractionGuard: false,
      });

      if (!guard.allowed) {
        stopActivePassWatchers();
        publishStatus(guard.code);
        return;
      }

      const detection = detectBestInput({
        doc: document,
        win: window,
        hostname,
        overrides: currentBundle.overrides,
        targetCategories: currentBundle.config.targetCategories,
        waitForOverride: overrideExists,
      });

      if (detection.matched && detection.element) {
        stopActivePassWatchers();
        focusMatchedElement(
          detection.element,
          detection.category,
          detection.layer,
        );
      }
    };

    interactUnsubscribe = tracker.onInteract(() => {
      if (token !== passToken) return;
      stopActivePassWatchers();
      if (lastStatus.code !== 'focused') {
        publishStatus('skipped_user_interacted');
      }
    });

    activeObserver = new MutationObserver(() => {
      if (token !== passToken || isPickerActive()) {
        stopActivePassWatchers();
        return;
      }
      if (hydrationThrottleTimer !== null) {
        return;
      }
      hydrationThrottleTimer = window.setTimeout(() => {
        hydrationThrottleTimer = null;
        evaluateOnMutation();
      }, HYDRATION_THROTTLE_MS);
    });

    activeObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        'style',
        'class',
        'hidden',
        'disabled',
        'aria-hidden',
        'inert',
      ],
    });

    hydrationTimer = window.setTimeout(() => {
      if (token !== passToken) return;
      stopActivePassWatchers();
      if (isPickerActive()) return;

      const guard = runSafetyGuards({
        doc: document,
        win: window,
        hostname,
        pathname: window.location.pathname,
        config: currentBundle.config,
        pausedHosts: currentBundle.paused.hosts,
        userInteracted: tracker.hasInteracted(),
        bypassInteractionGuard: false,
      });

      if (!guard.allowed) {
        publishStatus(guard.code);
        return;
      }

      // Final check with waitForOverride=false so invalid/unmounted override falls through to Layer 2/3
      const finalResult = detectBestInput({
        doc: document,
        win: window,
        hostname,
        overrides: currentBundle.overrides,
        targetCategories: currentBundle.config.targetCategories,
        waitForOverride: false,
      });

      if (finalResult.matched && finalResult.element) {
        focusMatchedElement(
          finalResult.element,
          finalResult.category,
          finalResult.layer,
        );
      } else {
        publishStatus('skipped_no_match');
      }
    }, timeoutMs);
  }

  function executeDetectionAfterSettle(
    token: number,
    bypassInteractionGuard: boolean,
  ): FocusStatus {
    const hostname = getNormalizedHost();
    const guard = runSafetyGuards({
      doc: document,
      win: window,
      hostname,
      pathname: window.location.pathname,
      config: currentBundle.config,
      pausedHosts: currentBundle.paused.hosts,
      userInteracted: tracker.hasInteracted(),
      bypassInteractionGuard,
    });

    if (!guard.allowed) {
      return publishStatus(guard.code);
    }

    const overrideExists = hasValidOverride(hostname, currentBundle.overrides);
    const shouldWaitForOverride =
      overrideExists && currentBundle.config.hydrationTimeoutMs > 0;

    const result = detectBestInput({
      doc: document,
      win: window,
      hostname,
      overrides: currentBundle.overrides,
      targetCategories: currentBundle.config.targetCategories,
      waitForOverride: shouldWaitForOverride,
    });

    if (result.matched && result.element) {
      return focusMatchedElement(
        result.element,
        result.category,
        result.layer,
      );
    }

    if (bypassInteractionGuard) {
      // Manual refocus checks immediately; if nothing is mounted yet and hydration is configured, still watch briefly
      if (currentBundle.config.hydrationTimeoutMs > 0) {
        startHydrationWatcher(token, hostname, overrideExists);
        return lastStatus;
      }
      return publishStatus('skipped_no_match');
    }

    startHydrationWatcher(token, hostname, overrideExists);
    return lastStatus;
  }

  function runDetectionPass(options?: {
    bypassInteractionGuard?: boolean;
    skipSettleDelay?: boolean;
  }): Promise<FocusStatus> {
    stopActivePassWatchers();
    passToken += 1;
    const token = passToken;
    const bypassInteractionGuard = Boolean(options?.bypassInteractionGuard);
    const skipSettleDelay = Boolean(options?.skipSettleDelay);

    if (isPickerActive()) {
      return Promise.resolve(lastStatus);
    }

    const hostname = getNormalizedHost();
    const initialGuard = runSafetyGuards({
      doc: document,
      win: window,
      hostname,
      pathname: window.location.pathname,
      config: currentBundle.config,
      pausedHosts: currentBundle.paused.hosts,
      userInteracted: tracker.hasInteracted(),
      bypassInteractionGuard,
    });

    if (!initialGuard.allowed) {
      return Promise.resolve(publishStatus(initialGuard.code));
    }

    const settleMs = skipSettleDelay ? 0 : currentBundle.config.settleDelayMs;
    if (settleMs > 0) {
      return new Promise<FocusStatus>((resolve) => {
        settleTimer = window.setTimeout(() => {
          settleTimer = null;
          if (token !== passToken || isPickerActive()) {
            resolve(lastStatus);
            return;
          }
          resolve(executeDetectionAfterSettle(token, bypassInteractionGuard));
        }, settleMs);
      });
    }

    return Promise.resolve(
      executeDetectionAfterSettle(token, bypassInteractionGuard),
    );
  }

  // Document-level Escape blur handler for Just Start Typing's auto-focused element
  document.addEventListener(
    'keydown',
    (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isPickerActive()) {
        return;
      }
      if (!lastAutoFocusedElement) {
        return;
      }
      const active = getDeepActiveElement(document);
      if (active === lastAutoFocusedElement) {
        try {
          (lastAutoFocusedElement as HTMLElement).blur();
        } catch {
          // Ignore blur errors
        }
        clearTrackedAutoFocus();
      }
    },
    { capture: true },
  );

  // SPA Navigation Handler (treats MAIN-world event as an untrusted hint only)
  const scheduleSpaRefocus = () => {
    if (
      currentBundle.config.focusFrequency !== 'every_page' ||
      !currentBundle.config.spaRefocus
    ) {
      return;
    }

    const currentPath = window.location.pathname;
    if (currentPath === lastPathname) {
      return;
    }

    if (isEditableTypingTarget(getDeepActiveElement(document))) {
      lastPathname = currentPath;
      return;
    }

    if (spaDebounceTimer !== null) {
      window.clearTimeout(spaDebounceTimer);
      spaDebounceTimer = null;
    }

    const now = Date.now();
    const cooldownRemaining = Math.max(0, SPA_COOLDOWN_MS - (now - lastSpaTriggerAt));
    const waitMs = Math.max(SPA_DEBOUNCE_MS, cooldownRemaining);

    spaDebounceTimer = window.setTimeout(() => {
      spaDebounceTimer = null;

      if (
        currentBundle.config.focusFrequency !== 'every_page' ||
        !currentBundle.config.spaRefocus
      ) {
        return;
      }

      const settledPath = window.location.pathname;
      if (settledPath === lastPathname) {
        return;
      }

      if (isEditableTypingTarget(getDeepActiveElement(document))) {
        lastPathname = settledPath;
        return;
      }

      lastPathname = settledPath;
      lastSpaTriggerAt = Date.now();
      clearTrackedAutoFocus();
      tracker.reset();
      void runDetectionPass({ bypassInteractionGuard: false });
    }, waitMs);
  };

  window.addEventListener('just-start-typing:nav', scheduleSpaRefocus);
  window.addEventListener('popstate', scheduleSpaRefocus);

  async function runInitialLoadPass(): Promise<FocusStatus> {
    const host = getNormalizedHost();

    // Pre-claim blockers: paused or built-in excluded app loads must NOT consume the tab's initial-load slot
    if (!currentBundle.config.enabled) {
      return publishStatus('paused_global');
    }
    if (host && currentBundle.paused.hosts.includes(host)) {
      return publishStatus('paused_site');
    }
    if (
      currentBundle.config.builtinExclusions &&
      isExcludedAppHost(host, window.location.pathname)
    ) {
      return publishStatus('skipped_excluded_app');
    }

    const claim = await runtimeSendMessage<TabLoadClaimResponse>({
      type: 'jst:claim-tab-load',
      hostname: host,
      frequency: currentBundle.config.focusFrequency,
      isBackForward: isBackForwardNavigation(),
    }).catch(() => undefined);

    if (claim && typeof claim === 'object' && claim.allowed === false) {
      return publishStatus(claim.code ?? 'skipped_already_visited_site');
    }

    return runDetectionPass({ bypassInteractionGuard: false });
  }

  // Initial settings load + detection pass
  const initPromise = loadAllSettings()
    .then(async (bundle) => {
      currentBundle = bundle;
      await runInitialLoadPass();
    })
    .catch(() => {
      currentBundle = createDefaultBundle();
      return runInitialLoadPass();
    });

  // React to chrome.storage.onChanged across Popup / Options / other tabs
  subscribeSettingsChanged(() => {
    void loadAllSettings()
      .then((nextBundle) => {
        const wasPaused =
          !currentBundle.config.enabled ||
          currentBundle.paused.hosts.includes(getNormalizedHost());
        currentBundle = nextBundle;

        const host = getNormalizedHost();
        if (!currentBundle.config.enabled) {
          stopActivePassWatchers();
          passToken += 1;
          publishStatus('paused_global');
          return;
        }
        if (host && currentBundle.paused.hosts.includes(host)) {
          stopActivePassWatchers();
          passToken += 1;
          publishStatus('paused_site');
          return;
        }

        if (wasPaused) {
          void runtimeSendMessage({ type: 'jst:reset-tab-visit' }).catch(
            () => {},
          );
          tracker.reset();
          void runDetectionPass({ bypassInteractionGuard: false });
          return;
        }

        // Keep hasOverride fresh on cached status
        const hasOverrideNow = hasValidOverride(host, currentBundle.overrides);
        if (lastStatus.hasOverride !== hasOverrideNow) {
          lastStatus = {
            ...lastStatus,
            hasOverride: hasOverrideNow,
            hostname: host,
            updatedAt: Date.now(),
          };
          void runtimeSendMessage({
            type: 'jst:status-update',
            status: lastStatus,
          }).catch(() => {});
        }
      })
      .catch(() => {
        // Ignore transient storage reload errors
      });
  });

  // Runtime message handler (Popup & Background Service Worker)
  onRuntimeMessage((rawMessage, _sender, sendResponse) => {
    if (!isRuntimeMessage(rawMessage)) {
      return undefined;
    }

    switch (rawMessage.type) {
      case 'jst:get-status': {
        void initPromise
          .then(() => {
            const host = getNormalizedHost();
            const refreshed: FocusStatus = {
              ...lastStatus,
              hostname: host,
              hasOverride: hasValidOverride(host, currentBundle.overrides),
            };
            lastStatus = refreshed;
            sendResponse(refreshed);
          })
          .catch(() => {
            sendResponse(lastStatus);
          });
        return true;
      }

      case 'jst:refocus-now': {
        void initPromise
          .then(async () => {
            currentBundle = await loadAllSettings();
            const status = await runDetectionPass({
              bypassInteractionGuard: rawMessage.bypassInteractionGuard ?? true,
              skipSettleDelay: true,
            });
            sendResponse(status);
          })
          .catch(() => {
            sendResponse(lastStatus);
          });
        return true;
      }

      case 'jst:start-picker': {
        void initPromise
          .then(async () => {
            currentBundle = await loadAllSettings();
            stopActivePassWatchers();
            passToken += 1;
            clearTrackedAutoFocus();
            clearFocusHighlight();

            const host = getNormalizedHost();
            startPicker({
              hostname: host,
              highlightRing: currentBundle.config.highlightRing,
              doc: document,
              win: window,
              onPicked: async ({ element, focused }) => {
                try {
                  currentBundle = await loadAllSettings();
                } catch {
                  // Keep existing bundle if reload fails
                }

                // Clear this tab's visit record so reloading right after pinning verifies the new override
                void runtimeSendMessage({ type: 'jst:reset-tab-visit' }).catch(
                  () => {},
                );

                if (focused) {
                  setTrackedAutoFocus(element);
                  const classified = classifyAndScoreCandidate(
                    element,
                    document,
                    window,
                  );
                  const category: CandidateCategory =
                    classified.category === 'prompt' ||
                    classified.category === 'filter'
                      ? classified.category
                      : 'search';
                  publishStatus('focused', category, 'override');
                } else {
                  publishStatus('skipped_focus_failed', null, 'override');
                }
              },
              onCancel: () => {
                // Keep existing page state untouched on cancel
              },
            });

            sendResponse({ ok: true });
          })
          .catch(() => {
            sendResponse({ ok: false });
          });
        return true;
      }

      case 'jst:cancel-picker': {
        cancelPicker();
        sendResponse({ ok: true });
        return undefined;
      }

      case 'jst:clear-override': {
        void initPromise
          .then(async () => {
            const targetHost = rawMessage.hostname || getNormalizedHost();
            await removeHostOverride(targetHost);
            currentBundle = await loadAllSettings();
            const host = getNormalizedHost();
            lastStatus = {
              ...lastStatus,
              hostname: host,
              hasOverride: hasValidOverride(host, currentBundle.overrides),
              updatedAt: Date.now(),
            };
            void runtimeSendMessage({
              type: 'jst:status-update',
              status: lastStatus,
            }).catch(() => {});
            sendResponse({ ok: true, status: lastStatus });
          })
          .catch(() => {
            sendResponse({ ok: false, status: lastStatus });
          });
        return true;
      }

      default:
        return undefined;
    }
  });
})();
