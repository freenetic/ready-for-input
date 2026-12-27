import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  KEY_CONFIG,
  KEY_OVERRIDES,
  KEY_PAUSED,
  resetAllSettings,
  saveConfig,
  setHostOverride,
  setHostPaused,
} from '../../../src/core/storage';
import { DEFAULT_CONFIG } from '../../../src/core/storage/defaults';
import { Popup } from '../../../src/popup/Popup';
import { type FocusStatus, formatStatusMessage } from '../../../src/shared/messages';
import { installMockChrome, type MockChromeController } from '../helpers/dom-fixture';

function makeStatus(overrides: Partial<FocusStatus> = {}): FocusStatus {
  const code = overrides.code ?? 'focused';
  const category = overrides.category !== undefined ? overrides.category : 'search';
  const layer = overrides.layer !== undefined ? overrides.layer : 'site-rule';
  return {
    code,
    hostname: 'www.amazon.com',
    category,
    layer,
    hasOverride: false,
    message: overrides.message ?? formatStatusMessage(code, category, layer),
    updatedAt: Date.now(),
    ...overrides,
  };
}

describe('Popup UI component', () => {
  let mockChrome: MockChromeController;

  beforeEach(async () => {
    window.history.replaceState({}, '', '/');
    mockChrome = installMockChrome({
      tabs: [{ id: 7, url: 'https://www.amazon.com/', active: true, windowId: 1 }],
      commands: [
        {
          name: 'focus-best-input',
          description: 'Focus text box',
          shortcut: 'Ctrl+Shift+F',
        },
      ],
    });
    await resetAllSettings();
  });

  afterEach(() => {
    cleanup();
    mockChrome.teardown();
  });

  it('renders focused status, hostname, global switch, shortcut from commands.getAll(), and opens Settings', async () => {
    mockChrome.setTabMessageHandler((_tabId, msg) => {
      if ((msg as { type: string }).type === 'jst:get-status') {
        return makeStatus();
      }
      return undefined;
    });

    render(<Popup />);

    expect(await screen.findByText('www.amazon.com')).toBeTruthy();
    expect(screen.getByText('Focused search box')).toBeTruthy();
    expect(screen.getByText('Ctrl+Shift+F')).toBeTruthy();

    const globalSwitch = screen.getByRole('switch', {
      name: 'Enable Just Start Typing globally',
    });
    expect(globalSwitch.getAttribute('aria-checked')).toBe('true');

    expect(screen.getByRole('button', { name: 'Pause on this site' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pick box on this site' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Clear pinned box' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(mockChrome.openOptionsPageCalls).toBe(1);
  });

  it('toggles global switch (persisting enabled: false and updating status) and toggles site pause/resume', async () => {
    mockChrome.setTabMessageHandler((_tabId, msg) => {
      const typed = msg as { type: string };
      if (typed.type === 'jst:get-status') {
        return makeStatus({ hostname: 'news.ycombinator.com' });
      }
      if (typed.type === 'jst:refocus-now') {
        return makeStatus({ hostname: 'news.ycombinator.com', code: 'focused' });
      }
      return undefined;
    });

    render(<Popup />);
    expect(await screen.findByText('news.ycombinator.com')).toBeTruthy();

    // Pause on this site
    fireEvent.click(screen.getByRole('button', { name: 'Pause on this site' }));

    await waitFor(() => {
      expect(screen.getByText('Paused on this site')).toBeTruthy();
      expect(
        screen.getByRole('button', { name: 'Resume on this site' }),
      ).toBeTruthy();
    });
    expect(mockChrome.syncData[KEY_PAUSED]).toEqual({
      schemaVersion: 1,
      hosts: ['news.ycombinator.com'],
    });

    // Resume on this site -> triggers jst:refocus-now and restores focused status
    fireEvent.click(screen.getByRole('button', { name: 'Resume on this site' }));
    await waitFor(() => {
      expect(screen.getByText('Focused search box')).toBeTruthy();
      expect(
        screen.getByRole('button', { name: 'Pause on this site' }),
      ).toBeTruthy();
    });
    expect(mockChrome.syncData[KEY_PAUSED]).toEqual({
      schemaVersion: 1,
      hosts: [],
    });

    // Toggle global switch off
    const globalSwitch = screen.getByRole('switch', {
      name: 'Enable Just Start Typing globally',
    });
    fireEvent.click(globalSwitch);

    await waitFor(() => {
      expect(globalSwitch.getAttribute('aria-checked')).toBe('false');
      expect(screen.getByText('Paused globally')).toBeTruthy();
    });
    expect(mockChrome.syncData[KEY_CONFIG]).toMatchObject({ enabled: false });
  });

  it('sends jst:start-picker to targetTabId and closes popup when opened normally', async () => {
    const closeSpy = vi.spyOn(window, 'close').mockImplementation(() => {});
    mockChrome.setTabMessageHandler((_tabId, msg) => {
      if ((msg as { type: string }).type === 'jst:get-status') {
        return makeStatus({ hostname: 'example.com' });
      }
      return { ok: true };
    });

    render(<Popup />);
    await screen.findByText('example.com');

    fireEvent.click(screen.getByRole('button', { name: 'Pick box on this site' }));

    await waitFor(() => {
      expect(mockChrome.tabMessageCalls).toContainEqual({
        tabId: 7,
        message: { type: 'jst:start-picker' },
      });
      expect(closeSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('shows Clear pinned box when override exists, removes override, and sends jst:clear-override', async () => {
    await setHostOverride('example.com', '#custom-search');

    mockChrome.setTabMessageHandler((_tabId, msg) => {
      const typed = msg as { type: string };
      if (typed.type === 'jst:get-status') {
        return makeStatus({
          hostname: 'example.com',
          layer: 'override',
          hasOverride: true,
        });
      }
      if (typed.type === 'jst:clear-override') {
        return {
          ok: true,
          status: makeStatus({
            hostname: 'example.com',
            layer: 'heuristic',
            hasOverride: false,
          }),
        };
      }
      return undefined;
    });

    render(<Popup />);

    expect(await screen.findByText('Pinned box')).toBeTruthy();
    const clearBtn = screen.getByRole('button', { name: 'Clear pinned box' });
    fireEvent.click(clearBtn);

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Clear pinned box' })).toBeNull();
      expect(screen.queryByText('Pinned box')).toBeNull();
    });

    expect(mockChrome.syncData[KEY_OVERRIDES]).toEqual({
      schemaVersion: 1,
      selectors: {},
    });
    expect(mockChrome.tabMessageCalls).toContainEqual({
      tabId: 7,
      message: { type: 'jst:clear-override', hostname: 'example.com' },
    });
  });

  it('renders skipped_media_player and paused_site states accurately', async () => {
    mockChrome.setTabMessageHandler((_tabId, msg) => {
      if ((msg as { type: string }).type === 'jst:get-status') {
        return makeStatus({
          code: 'skipped_media_player',
          hostname: 'www.youtube.com',
          category: null,
          layer: null,
        });
      }
      return undefined;
    });

    render(<Popup />);
    expect(await screen.findByText('www.youtube.com')).toBeTruthy();
    expect(screen.getByText('Skipped: video player page')).toBeTruthy();

    cleanup();
    await setHostPaused('docs.example.com', true);
    mockChrome.setTabMessageHandler((_tabId, msg) => {
      if ((msg as { type: string }).type === 'jst:get-status') {
        return makeStatus({
          code: 'focused',
          hostname: 'docs.example.com',
        });
      }
      return undefined;
    });

    render(<Popup />);
    expect(await screen.findByText('docs.example.com')).toBeTruthy();
    expect(screen.getByText('Paused on this site')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Resume on this site' })).toBeTruthy();
  });

  it('renders graceful restricted-page empty state on chrome://settings and unreachable tabs while keeping Global toggle and Settings accessible', async () => {
    mockChrome.setTabs([
      { id: 9, url: 'chrome://settings', active: true, windowId: 1 },
    ]);

    render(<Popup />);

    expect(await screen.findByText('Cannot focus on this page')).toBeTruthy();
    expect(screen.getByText('Browser system page')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pick box on this site' })).toBeNull();

    // Global switch and Settings remain interactive
    const globalSwitch = screen.getByRole('switch', {
      name: 'Enable Just Start Typing globally',
    });
    fireEvent.click(globalSwitch);
    await waitFor(() => {
      expect(mockChrome.syncData[KEY_CONFIG]).toMatchObject({ enabled: false });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(mockChrome.openOptionsPageCalls).toBe(1);

    // Also test unreachable content script on regular http tab
    cleanup();
    await saveConfig({ ...DEFAULT_CONFIG, enabled: true });
    mockChrome.setTabs([
      { id: 12, url: 'https://chromewebstore.google.com/detail/xyz', active: true, windowId: 1 },
    ]);
    mockChrome.setTabMessageHandler(() => {
      throw new Error('Receiving end does not exist');
    });

    render(<Popup />);
    expect(await screen.findByText('Cannot focus on this page')).toBeTruthy();
  });
});
