import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  KEY_CONFIG,
  KEY_OVERRIDES,
  KEY_PAUSED,
  KEY_STORAGE_BACKEND,
  exportSettings,
  resetAllSettings,
  saveAllSettings,
  setHostOverride,
  setHostPaused,
} from '../../../src/core/storage';
import { DEFAULT_CONFIG } from '../../../src/core/storage/defaults';
import { Options } from '../../../src/options/Options';
import { installMockChrome, type MockChromeController } from '../helpers/dom-fixture';

describe('Options UI component', () => {
  let mockChrome: MockChromeController;

  beforeEach(async () => {
    mockChrome = installMockChrome();
    await resetAllSettings();
  });

  afterEach(() => {
    cleanup();
    mockChrome.teardown();
  });

  it('manages Paused Sites: validates invalid domains, normalizes host:port, filters, and resumes', async () => {
    await setHostPaused('alpha.example.com', true);
    render(<Options />);

    expect(await screen.findByText('alpha.example.com')).toBeTruthy();

    const addInput = screen.getByLabelText('Website domain to pause');
    const addBtn = screen.getByRole('button', { name: 'Pause site' });

    // Invalid input: path/spaces and chrome://
    fireEvent.input(addInput, { target: { value: 'not a host / path' } });
    fireEvent.click(addBtn);
    expect(
      await screen.findByText('Enter a website domain like example.com.'),
    ).toBeTruthy();

    fireEvent.input(addInput, { target: { value: 'chrome://settings' } });
    fireEvent.click(addBtn);
    expect(
      await screen.findByText('Enter a website domain like example.com.'),
    ).toBeTruthy();

    // Valid host:port -> normalizes to example.com
    fireEvent.input(addInput, { target: { value: 'Example.COM:3000' } });
    fireEvent.click(addBtn);

    expect(await screen.findByText('example.com')).toBeTruthy();
    expect(mockChrome.syncData[KEY_PAUSED]).toEqual({
      schemaVersion: 1,
      hosts: ['alpha.example.com', 'example.com'],
    });

    // Search filter
    const filterInput = screen.getByLabelText('Filter paused sites');
    fireEvent.input(filterInput, { target: { value: 'alpha' } });
    expect(screen.getByText('alpha.example.com')).toBeTruthy();
    expect(screen.queryByText('example.com')).toBeNull();

    // Empty search match message
    fireEvent.input(filterInput, { target: { value: 'nonexistent' } });
    expect(
      screen.getByText('No paused sites match "nonexistent".'),
    ).toBeTruthy();

    // Clear filter and resume example.com
    fireEvent.input(filterInput, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Resume on example.com' }));

    await waitFor(() => {
      expect(screen.queryByText('example.com')).toBeNull();
    });
    expect(mockChrome.syncData[KEY_PAUSED]).toEqual({
      schemaVersion: 1,
      hosts: ['alpha.example.com'],
    });
  });

  it('manages Custom Pinned Boxes: live selector validation, Save, Cancel, and Remove', async () => {
    await setHostOverride('reddit.com', 'faceplate-search-input >>> input');
    await setHostOverride('docs.site', '#docs-search');

    render(<Options />);
    expect(await screen.findByText('faceplate-search-input >>> input')).toBeTruthy();

    // Edit reddit.com
    fireEvent.click(
      screen.getByRole('button', { name: 'Edit pinned box for reddit.com' }),
    );
    const editInput = screen.getByLabelText('Selector for reddit.com');

    // Invalid CSS syntax
    fireEvent.input(editInput, { target: { value: 'input[unclosed' } });
    expect(screen.getByText('Selector syntax is not valid CSS.')).toBeTruthy();

    // >512 chars error
    fireEvent.input(editInput, { target: { value: `#${'x'.repeat(520)}` } });
    expect(screen.getByText(/Selector is too long/i)).toBeTruthy();

    // Cancel reverts without saving
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('faceplate-search-input >>> input')).toBeTruthy();
    expect(mockChrome.syncData[KEY_OVERRIDES]).toEqual({
      schemaVersion: 1,
      selectors: {
        'docs.site': '#docs-search',
        'reddit.com': 'faceplate-search-input >>> input',
      },
    });

    // Edit again and save valid selector
    fireEvent.click(
      screen.getByRole('button', { name: 'Edit pinned box for reddit.com' }),
    );
    const editInput2 = screen.getByLabelText('Selector for reddit.com');
    fireEvent.input(editInput2, { target: { value: '#header-search-bar' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('#header-search-bar')).toBeTruthy();
    expect(mockChrome.syncData[KEY_OVERRIDES]).toEqual({
      schemaVersion: 1,
      selectors: {
        'docs.site': '#docs-search',
        'reddit.com': '#header-search-bar',
      },
    });

    // Remove docs.site
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove pinned box for docs.site' }),
    );
    await waitFor(() => {
      expect(screen.queryByText('docs.site')).toBeNull();
    });
    expect(mockChrome.syncData[KEY_OVERRIDES]).toEqual({
      schemaVersion: 1,
      selectors: { 'reddit.com': '#header-search-bar' },
    });
  });

  it('persists Behavior settings changes (focusFrequency, timeouts, spaRefocus, highlightRing, builtinExclusions)', async () => {
    render(<Options />);
    const hydrationInput = (await screen.findByLabelText(
      'Wait for dynamic pages',
    )) as HTMLInputElement;
    const settleInput = screen.getByLabelText(
      'Delay before focusing',
    ) as HTMLInputElement;

    const perSiteRadio = screen.getByRole('radio', {
      name: /First page per site/i,
    }) as HTMLInputElement;
    const perTabRadio = screen.getByRole('radio', {
      name: /First page per tab only/i,
    }) as HTMLInputElement;
    const everyPageRadio = screen.getByRole('radio', {
      name: /Every page load/i,
    }) as HTMLInputElement;

    // Default is per_site, and SPA refocus switch is disabled until every_page is chosen
    expect(perSiteRadio.checked).toBe(true);
    const spaSwitch = screen.getByRole('switch', {
      name: 'Re-focus when navigating inside single-page sites',
    }) as HTMLButtonElement;
    expect(spaSwitch.disabled).toBe(true);

    // Switch to per_tab and verify persistence
    fireEvent.click(perTabRadio);
    await waitFor(() => {
      expect(mockChrome.syncData[KEY_CONFIG]).toMatchObject({
        focusFrequency: 'per_tab',
      });
    });
    expect(spaSwitch.disabled).toBe(true);

    // Switch to every_page -> unlocks SPA refocus switch
    fireEvent.click(everyPageRadio);
    await waitFor(() => {
      expect(spaSwitch.disabled).toBe(false);
    });

    fireEvent.change(hydrationInput, { target: { value: '4200' } });
    fireEvent.change(settleInput, { target: { value: '300' } });

    const ringSwitch = screen.getByRole('switch', {
      name: 'Show subtle focus ring',
    });
    const exclusionsSwitch = screen.getByRole('switch', {
      name: 'Skip web editors and video players automatically',
    });

    fireEvent.click(spaSwitch);
    fireEvent.click(ringSwitch);
    fireEvent.click(exclusionsSwitch);

    await waitFor(() => {
      expect(mockChrome.syncData[KEY_CONFIG]).toMatchObject({
        focusFrequency: 'every_page',
        hydrationTimeoutMs: 4200,
        settleDelayMs: 300,
        spaRefocus: false,
        highlightRing: false,
        builtinExclusions: false,
      });
    });
  });

  it('exports settings and validates JSON import (success & malformed/invalid error without corrupting state)', async () => {
    await setHostPaused('keep.example', true);

    const createObjectURL = vi.fn(() => 'blob:mock-export');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectURL,
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    render(<Options />);
    await screen.findByText('keep.example');

    // Export
    fireEvent.click(screen.getByRole('button', { name: 'Export settings' }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Backup file downloaded.')).toBeTruthy();

    const fileInput = screen.getByLabelText('Import settings');

    // Malformed JSON -> inline error, existing settings intact
    const badFile = new File(['{not valid json'], 'bad.json', {
      type: 'application/json',
    });
    fireEvent.change(fileInput, { target: { files: [badFile] } });

    expect(
      await screen.findByText(
        'This file is not valid JSON and could not be imported.',
      ),
    ).toBeTruthy();
    expect(mockChrome.syncData[KEY_PAUSED]).toEqual({
      schemaVersion: 1,
      hosts: ['keep.example'],
    });

    // Wrong schema/app -> error, existing settings intact
    const wrongAppFile = new File(
      [JSON.stringify({ app: 'nope', schemaVersion: 1 })],
      'wrong.json',
      { type: 'application/json' },
    );
    fireEvent.change(fileInput, { target: { files: [wrongAppFile] } });
    expect(
      await screen.findByText(
        'This file does not appear to be a Just Start Typing backup.',
      ),
    ).toBeTruthy();

    // Valid JSON import -> updates all settings
    const importedJson = exportSettings({
      config: { ...DEFAULT_CONFIG, hydrationTimeoutMs: 5500, highlightRing: false },
      paused: { schemaVersion: 1, hosts: ['imported.example'] },
      overrides: { schemaVersion: 1, selectors: { 'wiki.org': '#searchInput' } },
    });
    const goodFile = new File([importedJson], 'backup.json', {
      type: 'application/json',
    });
    fireEvent.change(fileInput, { target: { files: [goodFile] } });

    expect(
      await screen.findByText('Settings imported successfully.'),
    ).toBeTruthy();
    expect(screen.getByText('imported.example')).toBeTruthy();
    expect(screen.getByText('#searchInput')).toBeTruthy();
    expect(mockChrome.syncData[KEY_CONFIG]).toMatchObject({
      hydrationTimeoutMs: 5500,
      highlightRing: false,
    });
  });

  it('uses two-step inline confirmation (no window.confirm) to reset all settings', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    await saveAllSettings({
      config: { ...DEFAULT_CONFIG, enabled: false, hydrationTimeoutMs: 6000 },
      paused: { schemaVersion: 1, hosts: ['paused.site'] },
      overrides: { schemaVersion: 1, selectors: { 'pin.site': '#q' } },
    });

    render(<Options />);
    expect(await screen.findByText('paused.site')).toBeTruthy();
    expect(screen.getByText('#q')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Reset all settings' }));
    expect(confirmSpy).not.toHaveBeenCalled();

    // Cancel keeps settings
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('paused.site')).toBeTruthy();

    // Confirm resets everything
    fireEvent.click(screen.getByRole('button', { name: 'Reset all settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm reset' }));

    expect(
      await screen.findByText('All settings have been reset to defaults.'),
    ).toBeTruthy();
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(mockChrome.syncData[KEY_CONFIG]).toEqual(DEFAULT_CONFIG);
    expect(mockChrome.syncData[KEY_PAUSED]).toEqual({
      schemaVersion: 1,
      hosts: [],
    });
    expect(mockChrome.syncData[KEY_OVERRIDES]).toEqual({
      schemaVersion: 1,
      selectors: {},
    });
  });

  it('displays local-storage fallback notice when jst_storage_backend_v1 is local', async () => {
    mockChrome.localData[KEY_STORAGE_BACKEND] = 'local';
    mockChrome.localData[KEY_CONFIG] = DEFAULT_CONFIG;
    mockChrome.localData[KEY_PAUSED] = { schemaVersion: 1, hosts: [] };
    mockChrome.localData[KEY_OVERRIDES] = { schemaVersion: 1, selectors: {} };

    render(<Options />);

    expect(
      await screen.findByText(
        /Synced storage is full or unavailable, so your settings are saved on this device\./i,
      ),
    ).toBeTruthy();
  });
});
