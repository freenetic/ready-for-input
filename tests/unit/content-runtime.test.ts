import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  resetAllSettings,
  saveConfig,
  setHostOverride,
} from '../../src/core/storage';
import { DEFAULT_CONFIG } from '../../src/core/storage/defaults';
import { type FocusStatus } from '../../src/shared/messages';
import {
  installMockChrome,
  setElementRect,
  setViewport,
  type MockChromeController,
} from './helpers/dom-fixture';

describe('content orchestrator integration: override hydration wait, SPA nav & Escape blur', () => {
  let mockChrome: MockChromeController;
  let messageListener:
    | ((
        msg: unknown,
        sender: unknown,
        sendResponse: (res?: unknown) => void,
      ) => boolean | void)
    | null = null;
  const sentStatuses: FocusStatus[] = [];

  beforeAll(async () => {
    setViewport(window, 1280, 800);
    window.history.replaceState({}, '', '/start');

    mockChrome = installMockChrome();
    const c = (globalThis as { chrome: Record<string, unknown> }).chrome;
    const runtime = c.runtime as Record<string, unknown>;
    runtime.onMessage = {
      addListener: (fn: NonNullable<typeof messageListener>) => {
        messageListener = fn;
      },
      removeListener: vi.fn(),
    };
    runtime.sendMessage = vi.fn((msg: { type?: string; status?: FocusStatus }) => {
      if (msg?.type === 'rfi:status-update' && msg.status) {
        sentStatuses.push(msg.status);
      }
      return Promise.resolve(undefined);
    });

    await resetAllSettings();
    await saveConfig({
      ...DEFAULT_CONFIG,
      focusFrequency: 'every_page',
      hydrationTimeoutMs: 600,
      settleDelayMs: 0,
      highlightRing: false,
      spaRefocus: true,
    });
    await setHostOverride('localhost', '#late-pinned-box');

    // Mount a Layer 3 fallback search input immediately at document_end
    document.body.innerHTML = `
      <header>
        <form role="search">
          <input id="fallback-search" type="search" placeholder="Search fallback" />
        </form>
      </header>
      <main id="mount"></main>
    `;
    setElementRect(document.getElementById('fallback-search')!, {
      left: 80,
      top: 24,
      width: 300,
      height: 36,
    });

    // @ts-expect-error spa-bridge.ts is a self-executing IIFE script without exports
    await import('../../src/bridge/spa-bridge');
    await import('../../src/content/index');
  });

  afterAll(() => {
    mockChrome.teardown();
  });

  async function queryStatus(): Promise<FocusStatus> {
    return new Promise<FocusStatus>((resolve) => {
      messageListener!({ type: 'rfi:get-status' }, {}, (res) => {
        resolve(res as FocusStatus);
      });
    });
  }

  it('waits for Layer 1 override during hydration when Layer 3 fallback exists, then focuses mounted override', async () => {
    // Allow initial pass to start watching (fallback-search must NOT be focused while waiting!)
    await new Promise((r) => setTimeout(r, 80));
    expect(document.activeElement?.id).not.toBe('fallback-search');

    // Mount the pinned override before hydrationTimeoutMs (600ms) expires
    const pinned = document.createElement('input');
    pinned.id = 'late-pinned-box';
    pinned.type = 'text';
    document.getElementById('mount')!.appendChild(pinned);
    setElementRect(pinned, { left: 100, top: 140, width: 320, height: 38 });

    await vi.waitFor(
      () => {
        expect(document.activeElement).toBe(pinned);
      },
      { timeout: 1_500 },
    );

    const status = await queryStatus();
    expect(status.code).toBe('focused');
    expect(status.layer).toBe('override');
  });

  it('blurs auto-focused element cleanly on Escape even after typing', async () => {
    const pinned = document.getElementById('late-pinned-box') as HTMLInputElement;
    expect(document.activeElement).toBe(pinned);

    // Typing updates value and marks user interaction, but Escape still blurs the auto-focused element
    pinned.value = 'query';
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(document.activeElement).toBe(pinned);

    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(document.activeElement).not.toBe(pinned);
  });

  it('falls through to Layer 3 fallback if Layer 1 override never mounts before hydrationTimeoutMs expires', async () => {
    document.getElementById('late-pinned-box')?.remove();
    document.body.focus();
    (document.activeElement as HTMLElement | null)?.blur?.();

    // Navigate to a new SPA path to trigger a fresh pass
    window.history.pushState({}, '', '/fallback-route');

    await vi.waitFor(
      () => {
        expect(document.activeElement?.id).toBe('fallback-search');
      },
      { timeout: 2_000 },
    );

    const status = await queryStatus();
    expect(status.code).toBe('focused');
    expect(status.layer).toBe('heuristic');
  });

  it('ignores hash-only pushState and aborts SPA refocus while user is typing in an editable input', async () => {
    const fallback = document.getElementById('fallback-search') as HTMLInputElement;
    fallback.blur();

    const custom = document.createElement('input');
    custom.id = 'user-typing-box';
    custom.type = 'text';
    document.getElementById('mount')!.appendChild(custom);
    setElementRect(custom, { left: 100, top: 200, width: 260, height: 36 });

    // Hash-only navigation must NOT steal focus onto fallback-search
    window.history.pushState({}, '', '/fallback-route#details');
    await new Promise((r) => setTimeout(r, 250));
    expect(document.activeElement?.id).not.toBe('fallback-search');

    // Pathname navigation while user is typing inside custom input must NOT steal focus
    custom.focus();
    expect(document.activeElement).toBe(custom);
    window.history.pushState({}, '', '/typing-route');
    await new Promise((r) => setTimeout(r, 250));
    expect(document.activeElement).toBe(custom);
  });

  it('does NOT trigger SPA refocus when focusFrequency is per_site (default)', async () => {
    await saveConfig({
      ...DEFAULT_CONFIG,
      focusFrequency: 'per_site',
      hydrationTimeoutMs: 600,
      settleDelayMs: 0,
      highlightRing: false,
      spaRefocus: true,
    });
    // Allow subscribeSettingsChanged reload to apply
    await new Promise((r) => setTimeout(r, 50));

    document.body.focus();
    (document.activeElement as HTMLElement | null)?.blur?.();

    window.history.pushState({}, '', '/per-site-spa-next');
    await new Promise((r) => setTimeout(r, 300));
    expect(document.activeElement?.id).not.toBe('fallback-search');
  });
});
