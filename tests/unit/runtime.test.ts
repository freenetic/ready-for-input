import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearFocusHighlight,
  showFocusHighlight,
} from '../../src/content/highlight';
import {
  cancelPicker,
  isPickerActive,
  startPicker,
} from '../../src/content/picker';
import {
  KEY_TAB_VISITS,
  loadOverrides,
  resetAllSettings,
} from '../../src/core/storage';
import { DEFAULT_CONFIG } from '../../src/core/storage/defaults';
import {
  type FocusStatus,
  type TabLoadClaimResponse,
  formatStatusMessage,
} from '../../src/shared/messages';
import {
  installMockChrome,
  setElementRect,
  setViewport,
  type MockChromeController,
} from './helpers/dom-fixture';

describe('runtime modules: spa-bridge, highlight, picker & service-worker', () => {
  let mockChrome: MockChromeController;

  beforeEach(async () => {
    document.body.innerHTML = '';
    setViewport(window, 1280, 800);
    mockChrome = installMockChrome();
    await resetAllSettings();
  });

  afterEach(() => {
    cancelPicker();
    clearFocusHighlight();
    mockChrome.teardown();
    vi.restoreAllMocks();
  });

  it('spa-bridge is idempotent across double-injection and dispatches once per pushState/replaceState/popstate', async () => {
    // @ts-expect-error spa-bridge.ts is a self-executing IIFE script without exports
    await import('../../src/bridge/spa-bridge');
    vi.resetModules();
    // @ts-expect-error spa-bridge.ts is a self-executing IIFE script without exports
    await import('../../src/bridge/spa-bridge');

    let navCount = 0;
    const onNav = () => {
      navCount += 1;
    };
    window.addEventListener('just-start-typing:nav', onNav);

    try {
      const startPath = window.location.pathname;
      window.history.pushState({ step: 1 }, '', '/bridge-one');
      expect(window.location.pathname).toBe('/bridge-one');
      expect(navCount).toBe(1);

      window.history.replaceState({ step: 2 }, '', '/bridge-two');
      expect(window.location.pathname).toBe('/bridge-two');
      expect(navCount).toBe(2);

      window.dispatchEvent(new PopStateEvent('popstate'));
      expect(navCount).toBe(3);

      window.history.replaceState({}, '', startPath);
    } finally {
      window.removeEventListener('just-start-typing:nav', onNav);
    }
  });

  it('showFocusHighlight renders inside closed Shadow DOM and cleans up cleanly', () => {
    vi.useFakeTimers();
    try {
      const input = document.createElement('input');
      input.type = 'search';
      document.body.appendChild(input);
      setElementRect(input, { left: 40, top: 24, width: 300, height: 36 });

      showFocusHighlight(input, document, window);

      const host = document.querySelector('div[data-jst-highlight="true"]');
      expect(host).toBeTruthy();
      expect(host!.shadowRoot).toBeNull();
      expect(host!.getAttribute('aria-hidden')).toBe('true');

      vi.advanceTimersByTime(650);
      expect(
        document.querySelector('div[data-jst-highlight="true"]'),
      ).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('Element Picker supports open Shadow DOM inputs, pins >>> selector, focuses target, and handles Esc cancel', async () => {
    const host = document.createElement('custom-search-widget');
    host.id = 'widget-host';
    document.body.appendChild(host);

    const sr = host.attachShadow({ mode: 'open' });
    const shadowInput = document.createElement('input');
    shadowInput.id = 'shadow-box';
    shadowInput.type = 'text';
    sr.appendChild(shadowInput);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Menu';
    document.body.appendChild(btn);

    setElementRect(host, { left: 80, top: 30, width: 320, height: 40 });
    setElementRect(shadowInput, { left: 80, top: 30, width: 320, height: 40 });
    setElementRect(btn, { left: 420, top: 30, width: 80, height: 40 });

    // 1. Verify Esc cancels cleanly without persisting override
    const cancelSpy = vi.fn();
    startPicker({
      hostname: 'shadow.example',
      doc: document,
      win: window,
      onCancel: cancelSpy,
    });
    expect(isPickerActive()).toBe(true);
    const pickerHost = document.querySelector('div[data-jst-picker="true"]');
    expect(pickerHost).toBeTruthy();
    expect(pickerHost!.shadowRoot).toBeNull();

    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(isPickerActive()).toBe(false);
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(
      document.querySelector('div[data-jst-picker="true"]'),
    ).toBeNull();

    // 2. Pick input inside open Shadow DOM
    let pickedResult:
      | { element: Element; selector: string; focused: boolean }
      | undefined;
    startPicker({
      hostname: 'shadow.example',
      highlightRing: false,
      doc: document,
      win: window,
      onPicked: (res) => {
        pickedResult = res;
      },
    });

    // Clicking a non-input <button> must NOT close or pin
    btn.dispatchEvent(
      new MouseEvent('click', { bubbles: true, composed: true, clientX: 430, clientY: 40 }),
    );
    expect(isPickerActive()).toBe(true);
    expect(pickedResult).toBeUndefined();

    // Clicking the open Shadow DOM input pins >>> selector and focuses it
    shadowInput.dispatchEvent(
      new MouseEvent('click', { bubbles: true, composed: true, clientX: 120, clientY: 45 }),
    );

    await vi.waitFor(() => {
      expect(pickedResult).toBeDefined();
    });

    expect(pickedResult!.element).toBe(shadowInput);
    expect(pickedResult!.selector).toContain('>>>');
    expect(pickedResult!.focused).toBe(true);
    expect(isPickerActive()).toBe(false);

    const overrides = await loadOverrides();
    expect(overrides.selectors['shadow.example']).toBe(pickedResult!.selector);
  });

  it('service-worker updates per-tab badge via sender.tab.id and relays focus-best-input command safely', async () => {
    const runtimeMessageListeners: Array<
      (
        msg: unknown,
        sender: { tab?: { id?: number } },
        sendResponse: (res?: unknown) => void,
      ) => boolean | void
    > = [];
    const commandListeners: Array<(cmd: string) => void> = [];
    const tabRemovedListeners: Array<(tabId: number) => void> = [];

    const setBadgeText = vi.fn().mockResolvedValue(undefined);
    const setBadgeBackgroundColor = vi.fn().mockResolvedValue(undefined);
    const setTitle = vi.fn().mockResolvedValue(undefined);

    const c = (globalThis as { chrome: Record<string, unknown> }).chrome;
    const runtime = c.runtime as Record<string, unknown>;
    runtime.onInstalled = { addListener: vi.fn(), removeListener: vi.fn() };
    runtime.onStartup = { addListener: vi.fn(), removeListener: vi.fn() };
    runtime.onMessage = {
      addListener: (fn: (typeof runtimeMessageListeners)[number]) =>
        runtimeMessageListeners.push(fn),
      removeListener: vi.fn(),
    };
    const tabs = c.tabs as Record<string, unknown>;
    tabs.onRemoved = {
      addListener: (fn: (typeof tabRemovedListeners)[number]) =>
        tabRemovedListeners.push(fn),
      removeListener: vi.fn(),
    };
    const commands = c.commands as Record<string, unknown>;
    commands.onCommand = {
      addListener: (fn: (typeof commandListeners)[number]) =>
        commandListeners.push(fn),
      removeListener: vi.fn(),
    };
    c.action = {
      setBadgeText,
      setBadgeBackgroundColor,
      setTitle,
    };

    vi.resetModules();
    await import('../../src/background/service-worker');

    expect(runtimeMessageListeners).toHaveLength(1);
    expect(commandListeners).toHaveLength(1);

    const pausedStatus: FocusStatus = {
      code: 'paused_site',
      hostname: 'example.com',
      category: null,
      layer: null,
      hasOverride: false,
      message: formatStatusMessage('paused_site'),
      updatedAt: Date.now(),
    };
    runtimeMessageListeners[0]!(
      { type: 'jst:status-update', status: pausedStatus },
      { tab: { id: 42 } },
      () => {},
    );

    await vi.waitFor(() => {
      expect(setBadgeText).toHaveBeenCalledWith({ tabId: 42, text: '||' });
      expect(setBadgeBackgroundColor).toHaveBeenCalledWith({
        tabId: 42,
        color: '#64748b',
      });
    });

    const focusedStatus: FocusStatus = {
      ...pausedStatus,
      code: 'focused',
      category: 'search',
      layer: 'heuristic',
      message: formatStatusMessage('focused', 'search', 'heuristic'),
    };
    runtimeMessageListeners[0]!(
      { type: 'jst:status-update', status: focusedStatus },
      { tab: { id: 42 } },
      () => {},
    );

    await vi.waitFor(() => {
      expect(setBadgeText).toHaveBeenCalledWith({ tabId: 42, text: '' });
      expect(setTitle).toHaveBeenCalledWith({
        tabId: 42,
        title: 'Just Start Typing — Focused search box',
      });
    });

    // Command relay sends jst:refocus-now with bypassInteractionGuard: true
    mockChrome.setTabs([{ id: 42, active: true, windowId: 1 }]);
    commandListeners[0]!('focus-best-input');

    await vi.waitFor(() => {
      expect(mockChrome.tabMessageCalls).toContainEqual({
        tabId: 42,
        message: { type: 'jst:refocus-now', bypassInteractionGuard: true },
      });
    });

    // Restricted tab error during command relay is swallowed without unhandled rejection
    mockChrome.setTabMessageHandler(() => {
      throw new Error('Could not establish connection');
    });
    commandListeners[0]!('focus-best-input');
    await vi.waitFor(() => {
      expect(mockChrome.tabMessageCalls.length).toBeGreaterThanOrEqual(2);
    });

    // Clean up tab removal
    tabRemovedListeners[0]!(42);
    expect(DEFAULT_CONFIG.enabled).toBe(true);
  });

  it('service-worker enforces per_site, per_tab, every_page, back_forward, reset, and session persistence across SW reload', async () => {
    const setupServiceWorker = async () => {
      const runtimeMessageListeners: Array<
        (
          msg: unknown,
          sender: { tab?: { id?: number }; url?: string },
          sendResponse: (res?: unknown) => void,
        ) => boolean | void
      > = [];
      const tabRemovedListeners: Array<(tabId: number) => void> = [];

      const c = (globalThis as { chrome: Record<string, unknown> }).chrome;
      const runtime = c.runtime as Record<string, unknown>;
      runtime.onInstalled = { addListener: vi.fn(), removeListener: vi.fn() };
      runtime.onStartup = { addListener: vi.fn(), removeListener: vi.fn() };
      runtime.onMessage = {
        addListener: (fn: (typeof runtimeMessageListeners)[number]) =>
          runtimeMessageListeners.push(fn),
        removeListener: vi.fn(),
      };
      const tabs = c.tabs as Record<string, unknown>;
      tabs.onRemoved = {
        addListener: (fn: (typeof tabRemovedListeners)[number]) =>
          tabRemovedListeners.push(fn),
        removeListener: vi.fn(),
      };
      const commands = c.commands as Record<string, unknown>;
      commands.onCommand = { addListener: vi.fn(), removeListener: vi.fn() };
      c.action = {
        setBadgeText: vi.fn().mockResolvedValue(undefined),
        setBadgeBackgroundColor: vi.fn().mockResolvedValue(undefined),
        setTitle: vi.fn().mockResolvedValue(undefined),
      };

      vi.resetModules();
      await import('../../src/background/service-worker');

      const dispatchMessage = <T = unknown>(
        msg: unknown,
        sender: { tab?: { id?: number }; url?: string },
      ) =>
        new Promise<T>((resolve) => {
          runtimeMessageListeners[0]!(msg, sender, (res) => resolve(res as T));
        });

      return { dispatchMessage, tabRemovedListeners };
    };

    const sw1 = await setupServiceWorker();

    // 1. per_site: first load on www.amazon.com allowed; smile.amazon.com (same siteKey) blocked; youtube.com allowed
    expect(
      await sw1.dispatchMessage<TabLoadClaimResponse>(
        {
          type: 'jst:claim-tab-load',
          hostname: 'www.amazon.com',
          frequency: 'per_site',
        },
        { tab: { id: 10 } },
      ),
    ).toEqual({ allowed: true });

    expect(
      await sw1.dispatchMessage<TabLoadClaimResponse>(
        {
          type: 'jst:claim-tab-load',
          hostname: 'smile.amazon.com',
          frequency: 'per_site',
        },
        { tab: { id: 10 } },
      ),
    ).toEqual({ allowed: false, code: 'skipped_already_visited_site' });

    // Simulate MV3 service worker termination & reload: session storage preserves tab 10 visit
    const sw2 = await setupServiceWorker();
    expect(mockChrome.sessionData[KEY_TAB_VISITS]).toBeDefined();

    expect(
      await sw2.dispatchMessage<TabLoadClaimResponse>(
        {
          type: 'jst:claim-tab-load',
          hostname: 'www.amazon.com',
          frequency: 'per_site',
        },
        { tab: { id: 10 } },
      ),
    ).toEqual({ allowed: false, code: 'skipped_already_visited_site' });

    // Navigating same tab to different site resets site visit and allows focus once
    expect(
      await sw2.dispatchMessage<TabLoadClaimResponse>(
        {
          type: 'jst:claim-tab-load',
          hostname: 'www.youtube.com',
          frequency: 'per_site',
        },
        { tab: { id: 10 } },
      ),
    ).toEqual({ allowed: true });

    // Back/forward navigation to another site does not auto-focus
    expect(
      await sw2.dispatchMessage<TabLoadClaimResponse>(
        {
          type: 'jst:claim-tab-load',
          hostname: 'en.wikipedia.org',
          frequency: 'per_site',
          isBackForward: true,
        },
        { tab: { id: 10 } },
      ),
    ).toEqual({ allowed: false, code: 'skipped_already_visited_site' });

    // 2. per_tab: first page in tab 20 allowed; different site on tab 20 blocked
    expect(
      await sw2.dispatchMessage<TabLoadClaimResponse>(
        {
          type: 'jst:claim-tab-load',
          hostname: 'www.amazon.com',
          frequency: 'per_tab',
        },
        { tab: { id: 20 } },
      ),
    ).toEqual({ allowed: true });

    expect(
      await sw2.dispatchMessage<TabLoadClaimResponse>(
        {
          type: 'jst:claim-tab-load',
          hostname: 'www.youtube.com',
          frequency: 'per_tab',
        },
        { tab: { id: 20 } },
      ),
    ).toEqual({ allowed: false, code: 'skipped_already_visited_tab' });

    // 3. every_page: always allowed even on same site
    expect(
      await sw2.dispatchMessage<TabLoadClaimResponse>(
        {
          type: 'jst:claim-tab-load',
          hostname: 'www.youtube.com',
          frequency: 'every_page',
        },
        { tab: { id: 20 } },
      ),
    ).toEqual({ allowed: true });

    // 4. jst:reset-tab-visit: content script cannot reset another tab; extension page in a tab CAN
    expect(
      await sw2.dispatchMessage<{ ok: boolean }>(
        { type: 'jst:reset-tab-visit', tabId: 20 },
        { tab: { id: 99 }, url: 'https://untrusted.example/' },
      ),
    ).toEqual({ ok: true });
    expect(
      await sw2.dispatchMessage<TabLoadClaimResponse>(
        {
          type: 'jst:claim-tab-load',
          hostname: 'www.youtube.com',
          frequency: 'per_tab',
        },
        { tab: { id: 20 } },
      ),
    ).toEqual({ allowed: false, code: 'skipped_already_visited_tab' });

    expect(
      await sw2.dispatchMessage<{ ok: boolean }>(
        { type: 'jst:reset-tab-visit', tabId: 20 },
        {
          tab: { id: 99 },
          url: 'chrome-extension://test-jst-ext-id/src/popup/index.html?tabId=20',
        },
      ),
    ).toEqual({ ok: true });

    expect(
      await sw2.dispatchMessage<TabLoadClaimResponse>(
        {
          type: 'jst:claim-tab-load',
          hostname: 'www.youtube.com',
          frequency: 'per_tab',
        },
        { tab: { id: 20 } },
      ),
    ).toEqual({ allowed: true });

    // 5. onTabRemoved deletes tab record from session storage
    sw2.tabRemovedListeners[0]!(20);
    await vi.waitFor(() => {
      const stored = mockChrome.sessionData[KEY_TAB_VISITS] as Record<
        string,
        unknown
      >;
      expect(stored['20']).toBeUndefined();
      expect(stored['10']).toBeDefined();
    });
  });
});
