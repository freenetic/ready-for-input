import fs from 'node:fs';
import {
  expect,
  getActiveTabId,
  getActiveTabStatus,
  getExtensionServiceWorker,
  resetExtensionStorage,
  test,
} from './extension-fixture';
import { type FixtureServer, startFixtureServer } from './server';

let server: FixtureServer;

test.beforeAll(async () => {
  server = await startFixtureServer();
});

test.afterAll(async () => {
  await server.close();
});

test.beforeEach(async ({ extensionContext, extensionId }) => {
  await resetExtensionStorage(extensionContext, extensionId);
});

test.describe('Just Start Typing v1 Chromium MV3 E2E', () => {
  test('1. Auto-focuses Amazon-like search box on load, accepts typing, and blurs on Escape', async ({
    extensionContext,
  }) => {
    const page = await extensionContext.newPage();
    await page.goto(server.url('/amazon'));

    await expect
      .poll(async () => page.evaluate(() => document.activeElement?.id ?? null))
      .toBe('twotabsearchtextbox');

    await page.keyboard.type('headphones');
    await expect(page.locator('#twotabsearchtextbox')).toHaveValue(
      'headphones',
    );

    await page.keyboard.press('Escape');
    await expect
      .poll(async () => page.evaluate(() => document.activeElement?.id ?? null))
      .not.toBe('twotabsearchtextbox');

    // Highlight ring overlay cleans up automatically without mutating host input
    await expect(
      page.locator('div[data-jst-highlight="true"]'),
    ).toHaveCount(0, { timeout: 2_000 });
  });

  test('2a. Delayed hydration auto-focuses input mounted ~600ms after load', async ({
    extensionContext,
  }) => {
    const page = await extensionContext.newPage();
    await page.goto(server.url('/delayed'));

    await expect
      .poll(
        async () => page.evaluate(() => document.activeElement?.id ?? null),
        { timeout: 4_000 },
      )
      .toBe('delayed-search');

    await page.keyboard.type('mechanical keyboard');
    await expect(page.locator('#delayed-search')).toHaveValue(
      'mechanical keyboard',
    );
  });

  test('2b. Clicking before delayed hydration aborts auto-focus', async ({
    extensionContext,
    extensionId,
  }) => {
    const page = await extensionContext.newPage();
    await page.goto(server.url('/delayed'));
    await page.bringToFront();

    await page.locator('#interaction-target').click();
    await expect
      .poll(async () => (await getActiveTabStatus(extensionContext, extensionId))?.code)
      .toBe('skipped_user_interacted');
    await page.locator('#delayed-search').waitFor({ state: 'visible' });

    const activeId = await page.evaluate(
      () => document.activeElement?.id ?? null,
    );
    expect(activeId).not.toBe('delayed-search');
  });

  test('2c. Scrolling > 40px before delayed hydration aborts auto-focus', async ({
    extensionContext,
    extensionId,
  }) => {
    const page = await extensionContext.newPage();
    await page.goto(server.url('/delayed'));
    await page.bringToFront();

    await page.evaluate(() => {
      window.scrollTo(0, 150);
    });
    await expect
      .poll(async () => (await getActiveTabStatus(extensionContext, extensionId))?.code)
      .toBe('skipped_user_interacted');
    await page.locator('#delayed-search').waitFor({ state: 'visible' });

    const activeId = await page.evaluate(
      () => document.activeElement?.id ?? null,
    );
    expect(activeId).not.toBe('delayed-search');
  });

  test('3. Open Shadow DOM input is auto-focused and receives typing', async ({
    extensionContext,
  }) => {
    const page = await extensionContext.newPage();
    await page.goto(server.url('/shadow'));

    await expect
      .poll(async () =>
        page.evaluate(() => {
          const host = document.querySelector('#shadow-host');
          return host?.shadowRoot?.activeElement?.id ?? null;
        }),
      )
      .toBe('shadow-search');

    await page.keyboard.type('rust');

    const shadowValue = await page.evaluate(() => {
      const host = document.querySelector('#shadow-host');
      const input = host?.shadowRoot?.querySelector(
        '#shadow-search',
      ) as HTMLInputElement | null;
      return input?.value ?? '';
    });
    expect(shadowValue).toBe('rust');
  });

  test('4a. Default per_site mode focuses initial site load, stays silent on product-1 -> product-2 and SPA navs, and focuses once when navigating tab to a different site', async ({
    extensionContext,
    extensionId,
  }) => {
    const page = await extensionContext.newPage();
    await page.goto(server.url('/amazon'));
    await page.bringToFront();

    // 1. Initial load on 127.0.0.1 focuses the search box
    await expect
      .poll(async () => page.evaluate(() => document.activeElement?.id ?? null))
      .toBe('twotabsearchtextbox');

    // 2. Navigating to product-1 on the same site must NOT re-focus
    await page.locator('#to-product-1').click();
    await page.waitForURL('**/amazon/product-1');
    await expect
      .poll(async () => (await getActiveTabStatus(extensionContext, extensionId))?.code)
      .toBe('skipped_already_visited_site');
    expect(
      await page.evaluate(() => document.activeElement?.tagName ?? null),
    ).toBe('BODY');

    // 3. Navigating from product-1 to product-2 on the same site must NOT re-focus
    await page.locator('#to-product-2').click();
    await page.waitForURL('**/amazon/product-2');
    await expect
      .poll(async () => (await getActiveTabStatus(extensionContext, extensionId))?.code)
      .toBe('skipped_already_visited_site');
    expect(
      await page.evaluate(() => document.activeElement?.tagName ?? null),
    ).toBe('BODY');

    // 4. Navigating the SAME tab to a different site (localhost) focuses once on entry
    await page.goto(server.url('/amazon', true));
    await expect
      .poll(async () => page.evaluate(() => document.activeElement?.id ?? null))
      .toBe('twotabsearchtextbox');

    // 5. Clicking product-1 on localhost stays quiet
    await page.locator('#to-product-1').click();
    await page.waitForURL('**/amazon/product-1');
    await expect
      .poll(async () => (await getActiveTabStatus(extensionContext, extensionId))?.code)
      .toBe('skipped_already_visited_site');
    expect(
      await page.evaluate(() => document.activeElement?.tagName ?? null),
    ).toBe('BODY');

    // 6. Verify session storage recorded tab visit
    const sw = await getExtensionServiceWorker(extensionContext, extensionId);
    const sessionCount = await sw.evaluate(async () => {
      const data = await chrome.storage.session.get(['jst_tab_visits_v1']);
      const visits = data.jst_tab_visits_v1 as Record<string, unknown> | undefined;
      return visits ? Object.keys(visits).length : 0;
    });
    expect(sessionCount).toBeGreaterThanOrEqual(1);

    // 7. In default per_site mode, SPA pushState navigation on same site does NOT re-focus
    const spaPage = await extensionContext.newPage();
    await spaPage.goto(server.url('/spa'));
    await spaPage.bringToFront();
    await expect
      .poll(async () =>
        spaPage.evaluate(() => document.activeElement?.id ?? null),
      )
      .toBe('spa-search-home');

    await spaPage.locator('main h1').click();
    await spaPage.locator('#view-go-catalog').click();
    await spaPage.locator('#spa-search-catalog').waitFor({ state: 'visible' });
    await spaPage.waitForTimeout(350);
    expect(
      await spaPage.evaluate(() => document.activeElement?.id ?? null),
    ).not.toBe('spa-search-catalog');
  });

  test('4b. per_tab mode focuses only the first page in a tab, stays silent across different sites, while refocus command still works on demand', async ({
    extensionContext,
    extensionId,
  }) => {
    const sw = await getExtensionServiceWorker(extensionContext, extensionId);
    await sw.evaluate(async () => {
      const data = await chrome.storage.sync.get(['jst_config_v1']);
      const cfg = data.jst_config_v1 as Record<string, unknown>;
      await chrome.storage.sync.set({
        jst_config_v1: { ...cfg, focusFrequency: 'per_tab' },
      });
    });

    const page = await extensionContext.newPage();
    await page.goto(server.url('/amazon'));
    await page.bringToFront();
    await expect
      .poll(async () => page.evaluate(() => document.activeElement?.id ?? null))
      .toBe('twotabsearchtextbox');

    // Navigating same tab to a different site (localhost) stays silent under per_tab
    await page.goto(server.url('/amazon', true));
    await expect
      .poll(async () => (await getActiveTabStatus(extensionContext, extensionId))?.code)
      .toBe('skipped_already_visited_tab');
    expect(
      await page.evaluate(() => document.activeElement?.tagName ?? null),
    ).toBe('BODY');

    // Manual refocus shortcut relay still works on demand
    await sw.evaluate(async () => {
      const tabs = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      const tabId = tabs[0]?.id;
      if (typeof tabId !== 'number') {
        throw new Error('No active tab found');
      }
      await chrome.tabs.sendMessage(tabId, {
        type: 'jst:refocus-now',
        bypassInteractionGuard: true,
      });
    });
    await expect
      .poll(async () => page.evaluate(() => document.activeElement?.id ?? null))
      .toBe('twotabsearchtextbox');
  });

  test('4c. every_page mode re-focuses on SPA pushState pathname changes, ignores hash-only, and skips /watch media route', async ({
    extensionContext,
    extensionId,
  }) => {
    const sw = await getExtensionServiceWorker(extensionContext, extensionId);
    await sw.evaluate(async () => {
      const data = await chrome.storage.sync.get(['jst_config_v1']);
      const cfg = data.jst_config_v1 as Record<string, unknown>;
      await chrome.storage.sync.set({
        jst_config_v1: { ...cfg, focusFrequency: 'every_page' },
      });
    });

    const page = await extensionContext.newPage();
    await page.goto(server.url('/spa'));
    await page.bringToFront();

    await expect
      .poll(async () => page.evaluate(() => document.activeElement?.id ?? null))
      .toBe('spa-search-home');

    // Blur by clicking main area
    await page.locator('main h1').click();
    await expect
      .poll(async () => page.evaluate(() => document.activeElement?.id ?? null))
      .not.toBe('spa-search-home');

    // Navigate via pushState to /spa/catalog (link inside #spa-view unmounts on route change)
    await page.locator('#view-go-catalog').click();
    await expect
      .poll(
        async () => page.evaluate(() => document.activeElement?.id ?? null),
        { timeout: 3_000 },
      )
      .toBe('spa-search-catalog');

    // Blur onto body and perform hash-only navigation (#section-2) — must NOT steal focus
    await page.locator('main h1').click();
    await page.evaluate(() => {
      history.pushState({}, '', '#section-2');
    });
    await page.waitForTimeout(350);
    const afterHashActive = await page.evaluate(
      () => document.activeElement?.tagName ?? null,
    );
    expect(afterHashActive).toBe('BODY');

    // Navigate via pushState to /spa/watch?v=123 with large <video> — must skip
    await page.locator('#view-go-watch').click();
    await page.locator('#spa-video-player').waitFor({ state: 'visible' });
    await expect
      .poll(async () => (await getActiveTabStatus(extensionContext, extensionId))?.code)
      .toBe('skipped_media_player');
    const onWatchActive = await page.evaluate(
      () => document.activeElement?.tagName ?? null,
    );
    expect(onWatchActive).toBe('BODY');
  });

  const trapCases: Array<{ name: string; path: string; waitFor?: string }> = [
    { name: 'login form', path: '/trap/login' },
    { name: 'checkout form', path: '/trap/checkout' },
    { name: 'newsletter footer', path: '/trap/newsletter' },
    { name: 'comment textarea', path: '/trap/comment' },
    { name: 'collapsed icon-only header', path: '/trap/collapsed-icon' },
    {
      name: 'blocking aria-modal dialog',
      path: '/trap/modal',
      waitFor: '#blocking-dialog',
    },
    {
      name: 'large video player (>35% viewport)',
      path: '/trap/video',
      waitFor: '#main-player',
    },
  ];

  for (const trap of trapCases) {
    test(`5. Trap page does not steal focus: ${trap.name}`, async ({
      extensionContext,
      extensionId,
    }) => {
      const page = await extensionContext.newPage();
      await page.goto(server.url(trap.path));
      await page.bringToFront();
      if (trap.waitFor) {
        await page.locator(trap.waitFor).waitFor({ state: 'visible' });
      }
      await expect
        .poll(async () => (await getActiveTabStatus(extensionContext, extensionId)) !== null)
        .toBe(true);
      await page.waitForTimeout(300);

      const activeTag = await page.evaluate(
        () => document.activeElement?.tagName ?? null,
      );
      expect(activeTag).toBe('BODY');
    });
  }

  test('6a. Already-focused input causes Just Start Typing to stand down', async ({
    extensionContext,
    extensionId,
  }) => {
    const page = await extensionContext.newPage();
    await page.goto(server.url('/already-focused'));
    await page.bringToFront();
    await expect
      .poll(async () => (await getActiveTabStatus(extensionContext, extensionId))?.code)
      .toBe('skipped_already_focused');

    const activeId = await page.evaluate(
      () => document.activeElement?.id ?? null,
    );
    expect(activeId).toBe('prefilled-input');
  });

  test('6b. Background tab opened without focus does not steal focus from active foreground tab', async ({
    extensionContext,
    extensionId,
  }) => {
    const fgPage = await extensionContext.newPage();
    await fgPage.goto(server.url('/already-focused'));
    await fgPage.bringToFront();

    await expect
      .poll(async () => fgPage.evaluate(() => document.activeElement?.id ?? null))
      .toBe('prefilled-input');

    const sw = await getExtensionServiceWorker(extensionContext, extensionId);
    const bgPagePromise = extensionContext.waitForEvent('page');
    const bgUrl = server.url('/amazon');
    const createdTab = await sw.evaluate(async (url) => {
      return chrome.tabs.create({ url, active: false });
    }, bgUrl);

    const bgPage = await bgPagePromise;
    await bgPage.waitForLoadState('load');
    await bgPage.waitForTimeout(450);

    // Background tab remains inactive and foreground tab retains focus & keyboard input
    const tabStates = await sw.evaluate(async (bgId) => {
      const tabs = await chrome.tabs.query({ currentWindow: true });
      const bg = tabs.find((t) => t.id === bgId);
      const active = tabs.find((t) => t.active);
      return { bgActive: bg?.active ?? null, activeId: active?.id ?? null };
    }, createdTab.id);

    expect(tabStates.bgActive).toBe(false);
    expect(tabStates.activeId).not.toBe(createdTab.id);

    const fgActiveId = await fgPage.evaluate(
      () => document.activeElement?.id ?? null,
    );
    expect(fgActiveId).toBe('prefilled-input');

    await fgPage.keyboard.type('still-focused');
    await expect(fgPage.locator('#prefilled-input')).toHaveValue(
      'still-focused',
    );
  });

  test('7a. Popup displays live status, pauses site across reloads, and resumes site', async ({
    extensionContext,
    extensionId,
  }) => {
    const targetPage = await extensionContext.newPage();
    await targetPage.goto(server.url('/amazon'));
    await targetPage.bringToFront();

    await expect
      .poll(async () =>
        targetPage.evaluate(() => document.activeElement?.id ?? null),
      )
      .toBe('twotabsearchtextbox');

    const targetTabId = await getActiveTabId(extensionContext, extensionId);
    const popupPage = await extensionContext.newPage();
    await popupPage.goto(
      `chrome-extension://${extensionId}/src/popup/index.html?tabId=${targetTabId}`,
    );

    await expect(popupPage.locator('.jst-popup__hostname')).toHaveText(
      '127.0.0.1',
    );
    await expect(popupPage.getByText('Focused search box')).toBeVisible();

    // Pause on this site
    await popupPage
      .getByRole('button', { name: 'Pause on this site' })
      .click();
    await expect(popupPage.getByText('Paused on this site')).toBeVisible();
    await expect(
      popupPage.getByRole('button', { name: 'Resume on this site' }),
    ).toBeVisible();

    // Reload target page while paused -> must NOT focus
    await targetPage.bringToFront();
    await targetPage.reload();
    await expect
      .poll(async () => (await getActiveTabStatus(extensionContext, extensionId))?.code)
      .toBe('paused_site');
    const pausedActiveId = await targetPage.evaluate(
      () => document.activeElement?.id ?? null,
    );
    expect(pausedActiveId).not.toBe('twotabsearchtextbox');

    // Resume from popup
    await popupPage.bringToFront();
    await popupPage
      .getByRole('button', { name: 'Resume on this site' })
      .click();

    await targetPage.bringToFront();
    await targetPage.reload();
    await expect
      .poll(async () =>
        targetPage.evaluate(() => document.activeElement?.id ?? null),
      )
      .toBe('twotabsearchtextbox');
  });

  test('7b. Element Picker pins ambiguous box and reload auto-focuses it via Layer 1 override', async ({
    extensionContext,
    extensionId,
  }) => {
    const targetPage = await extensionContext.newPage();
    await targetPage.goto(server.url('/custom-picker'));
    await targetPage.bringToFront();
    await targetPage.waitForTimeout(400);

    const beforeActiveId = await targetPage.evaluate(
      () => document.activeElement?.id ?? null,
    );
    expect(beforeActiveId).not.toBe('custom-jump');

    const targetTabId = await getActiveTabId(extensionContext, extensionId);
    const popupPage = await extensionContext.newPage();
    await popupPage.goto(
      `chrome-extension://${extensionId}/src/popup/index.html?tabId=${targetTabId}`,
    );

    await expect(popupPage.getByText('No text box found')).toBeVisible();
    await popupPage
      .getByRole('button', { name: 'Pick box on this site' })
      .click();

    await targetPage.bringToFront();
    const pickerHost = targetPage.locator(
      'div[data-jst-picker="true"]',
    );
    await pickerHost.waitFor({ state: 'attached' });

    const customInput = targetPage.locator('#custom-jump');
    await customInput.hover();
    await customInput.click();

    await expect(pickerHost).toHaveCount(0);
    await expect
      .poll(async () =>
        targetPage.evaluate(() => document.activeElement?.id ?? null),
      )
      .toBe('custom-jump');

    // Reload and verify Layer 1 pinned override focuses #custom-jump automatically
    await targetPage.reload();
    await expect
      .poll(async () =>
        targetPage.evaluate(() => document.activeElement?.id ?? null),
      )
      .toBe('custom-jump');

    await targetPage.keyboard.type('pinned-ok');
    await expect(customInput).toHaveValue('pinned-ok');

    // Popup reflects pinned box state and allows clearing it
    await popupPage.bringToFront();
    await popupPage.reload();
    await expect(popupPage.getByText('Pinned box', { exact: true })).toBeVisible();
    await popupPage
      .getByRole('button', { name: 'Clear pinned box' })
      .click();
    await expect(popupPage.getByText('Pinned box', { exact: true })).toHaveCount(
      0,
    );

    await targetPage.bringToFront();
    await targetPage.reload();
    await targetPage.waitForTimeout(400);
    const afterClearActiveId = await targetPage.evaluate(
      () => document.activeElement?.id ?? null,
    );
    expect(afterClearActiveId).not.toBe('custom-jump');
  });

  test('7c. Options page manages paused sites, pinned selectors, behavior settings, JSON export/import, and reset', async ({
    extensionContext,
    extensionId,
  }) => {
    // Seed an override first via service worker so we can test inline edit & delete
    const sw = await getExtensionServiceWorker(extensionContext, extensionId);
    await sw.evaluate(async () => {
      await chrome.storage.sync.set({
        jst_overrides_v1: {
          schemaVersion: 1,
          selectors: {
            'custom.example.com': '#initial-box',
          },
        },
      });
    });

    const optionsPage = await extensionContext.newPage();
    await optionsPage.goto(
      `chrome-extension://${extensionId}/src/options/index.html`,
    );

    // 1. Paused sites: add, filter, resume
    await optionsPage.locator('#jst-add-paused-input').fill('Example.ORG');
    await optionsPage.getByRole('button', { name: 'Pause site' }).click();
    await expect(optionsPage.getByText('example.org')).toBeVisible();

    await optionsPage.locator('#jst-paused-filter').fill('example');
    await expect(optionsPage.getByText('example.org')).toBeVisible();
    await optionsPage.locator('#jst-paused-filter').fill('');

    await optionsPage
      .getByRole('button', { name: 'Resume on example.org' })
      .click();
    await expect(optionsPage.getByText('example.org')).toHaveCount(0);

    // 2. Custom pinned boxes: invalid selector validation, valid edit, delete
    await expect(optionsPage.getByText('custom.example.com')).toBeVisible();
    await optionsPage
      .getByRole('button', { name: 'Edit pinned box for custom.example.com' })
      .click();

    const selectorInput = optionsPage.locator(
      '#jst-edit-selector-custom\\.example\\.com',
    );
    await selectorInput.fill('div[unclosed');
    await expect(optionsPage.locator('[id^="jst-edit-error-"]')).toBeVisible();

    await selectorInput.fill('#updated-box');
    await optionsPage.getByRole('button', { name: 'Save' }).click();
    await expect(optionsPage.locator('code', { hasText: '#updated-box' })).toBeVisible();

    await optionsPage
      .getByRole('button', {
        name: 'Remove pinned box for custom.example.com',
      })
      .click();
    await expect(optionsPage.getByText('custom.example.com')).toHaveCount(0);

    // 3. Behavior settings persistence (focusFrequency + hydration timeout)
    const perTabRadio = optionsPage.getByRole('radio', {
      name: /First page per tab only/i,
    });
    await perTabRadio.check();

    const hydrationInput = optionsPage.locator('#jst-hydration-number');
    await hydrationInput.fill('3000');
    await hydrationInput.dispatchEvent('change');
    await optionsPage.reload();
    await expect(
      optionsPage.getByRole('radio', { name: /First page per tab only/i }),
    ).toBeChecked();
    await expect(optionsPage.locator('#jst-hydration-number')).toHaveValue(
      '3000',
    );

    // 4. JSON Export & Import round-trip
    await optionsPage.locator('#jst-add-paused-input').fill('backup-site.test');
    await optionsPage.getByRole('button', { name: 'Pause site' }).click();
    await expect(optionsPage.getByText('backup-site.test')).toBeVisible();

    const [download] = await Promise.all([
      optionsPage.waitForEvent('download'),
      optionsPage.getByRole('button', { name: 'Export settings' }).click(),
    ]);
    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    const exportedJson = JSON.parse(
      fs.readFileSync(downloadPath as string, 'utf-8'),
    ) as {
      app: string;
      schemaVersion: number;
      pausedHosts: string[];
      config: { hydrationTimeoutMs: number; focusFrequency: string };
    };
    expect(exportedJson.app).toBe('just-start-typing');
    expect(exportedJson.schemaVersion).toBe(1);
    expect(exportedJson.pausedHosts).toContain('backup-site.test');
    expect(exportedJson.config.hydrationTimeoutMs).toBe(3000);
    expect(exportedJson.config.focusFrequency).toBe('per_tab');

    // Reset to defaults (two-step inline confirmation)
    await optionsPage
      .getByRole('button', { name: 'Reset all settings' })
      .click();
    await optionsPage.getByRole('button', { name: 'Confirm reset' }).click();
    await expect(
      optionsPage.getByText('All settings have been reset to defaults.'),
    ).toBeVisible();
    await expect(optionsPage.getByText('backup-site.test')).toHaveCount(0);
    await expect(
      optionsPage.getByRole('radio', { name: /First page per site/i }),
    ).toBeChecked();
    await expect(optionsPage.locator('#jst-hydration-number')).toHaveValue(
      '2500',
    );

    // Import exported backup file and verify settings return
    await optionsPage
      .locator('input[type="file"][aria-label="Import settings"]')
      .setInputFiles(downloadPath as string);
    await expect(
      optionsPage.getByText('Settings imported successfully.'),
    ).toBeVisible();
    await expect(optionsPage.getByText('backup-site.test')).toBeVisible();
    await expect(
      optionsPage.getByRole('radio', { name: /First page per tab only/i }),
    ).toBeChecked();
    await expect(optionsPage.locator('#jst-hydration-number')).toHaveValue(
      '3000',
    );
  });

  test('7d. Focus-best-input command / shortcut recovers focus after user clicks elsewhere', async ({
    extensionContext,
    extensionId,
  }) => {
    const page = await extensionContext.newPage();
    await page.goto(server.url('/amazon'));
    await page.bringToFront();

    await expect
      .poll(async () => page.evaluate(() => document.activeElement?.id ?? null))
      .toBe('twotabsearchtextbox');

    // Click outside to blur and mark userInteracted
    await page.locator('main h1').click();
    await expect
      .poll(async () => page.evaluate(() => document.activeElement?.id ?? null))
      .not.toBe('twotabsearchtextbox');

    // Try keyboard shortcut first; if headless shell intercepts OS-level chrome.commands,
    // verify the service worker command relay path cleanly as well.
    await page.keyboard.press('Alt+Shift+S');
    const focusedViaKey = await page
      .evaluate(() => document.activeElement?.id === 'twotabsearchtextbox')
      .catch(() => false);

    if (!focusedViaKey) {
      const sw = await getExtensionServiceWorker(extensionContext, extensionId);
      await sw.evaluate(async () => {
        const tabs = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });
        const tabId = tabs[0]?.id;
        if (typeof tabId !== 'number') {
          throw new Error('No active tab found for command relay');
        }
        await chrome.tabs.sendMessage(tabId, {
          type: 'jst:refocus-now',
          bypassInteractionGuard: true,
        });
      });
    }

    await expect
      .poll(async () => page.evaluate(() => document.activeElement?.id ?? null))
      .toBe('twotabsearchtextbox');
  });

  test('7e. Element Picker pins an input inside open Shadow DOM (>>> selector) and reload auto-focuses it', async ({
    extensionContext,
    extensionId,
  }) => {
    const targetPage = await extensionContext.newPage();
    await targetPage.goto(server.url('/shadow-picker'));
    await targetPage.bringToFront();

    await expect
      .poll(async () => (await getActiveTabStatus(extensionContext, extensionId))?.code)
      .toBe('skipped_no_match');

    const targetTabId = await getActiveTabId(extensionContext, extensionId);
    const popupPage = await extensionContext.newPage();
    await popupPage.goto(
      `chrome-extension://${extensionId}/src/popup/index.html?tabId=${targetTabId}`,
    );

    await popupPage.getByRole('button', { name: 'Pick box on this site' }).click();

    await targetPage.bringToFront();
    const pickerHost = targetPage.locator('div[data-jst-picker="true"]');
    await pickerHost.waitFor({ state: 'attached' });

    const shadowInput = targetPage.locator('#picker-shadow-host >>> #shadow-custom-jump');
    await shadowInput.hover();
    await shadowInput.click();

    await expect(pickerHost).toHaveCount(0);

    const sw = await getExtensionServiceWorker(extensionContext, extensionId);
    const storedSelector = await sw.evaluate(async () => {
      const data = await chrome.storage.sync.get(['jst_overrides_v1']);
      const overrides = data.jst_overrides_v1 as
        | { selectors?: Record<string, string> }
        | undefined;
      return overrides?.selectors?.['127.0.0.1'] ?? null;
    });
    expect(storedSelector).toContain('>>>');

    await targetPage.reload();
    await expect
      .poll(async () =>
        targetPage.evaluate(() => {
          const host = document.querySelector('#picker-shadow-host');
          return host?.shadowRoot?.activeElement?.id ?? null;
        }),
      )
      .toBe('shadow-custom-jump');

    await targetPage.keyboard.type('shadow-pinned');
    await expect(shadowInput).toHaveValue('shadow-pinned');
  });

  test('8. Built-in excluded web app (figma.com) skips auto-focus unless builtinExclusions is disabled', async ({
    extensionContext,
    extensionId,
  }) => {
    await extensionContext.route('https://www.figma.com/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><html><body>
          <header><form role="search"><input id="figma-search" type="search" placeholder="Search files" /></form></header>
        </body></html>`,
      });
    });

    const page = await extensionContext.newPage();
    await page.goto('https://www.figma.com/file/abc123');
    await page.bringToFront();

    await expect
      .poll(async () => (await getActiveTabStatus(extensionContext, extensionId))?.code)
      .toBe('skipped_excluded_app');
    const activeTag = await page.evaluate(
      () => document.activeElement?.tagName ?? null,
    );
    expect(activeTag).toBe('BODY');

    // Disabling builtinExclusions allows focusing on the same page
    const sw = await getExtensionServiceWorker(extensionContext, extensionId);
    await sw.evaluate(async () => {
      const data = await chrome.storage.sync.get(['jst_config_v1']);
      const cfg = data.jst_config_v1 as Record<string, unknown>;
      await chrome.storage.sync.set({
        jst_config_v1: { ...cfg, builtinExclusions: false },
      });
    });

    await page.reload();
    await expect
      .poll(async () => page.evaluate(() => document.activeElement?.id ?? null))
      .toBe('figma-search');
  });

  test('9. Layer 1 override waits during delayed hydration even when Layer 3 fallback exists, and falls through on timeout', async ({
    extensionContext,
    extensionId,
  }) => {
    const sw = await getExtensionServiceWorker(extensionContext, extensionId);
    await sw.evaluate(async () => {
      const data = await chrome.storage.sync.get(['jst_config_v1']);
      const cfg = data.jst_config_v1 as Record<string, unknown>;
      await chrome.storage.sync.set({
        jst_config_v1: { ...cfg, hydrationTimeoutMs: 900 },
        jst_overrides_v1: {
          schemaVersion: 1,
          selectors: { '127.0.0.1': '#late-pinned-input' },
        },
      });
    });

    // Case A: override mounts at 450ms -> must focus #late-pinned-input, NOT #fallback-search
    const pageA = await extensionContext.newPage();
    await pageA.goto(server.url('/override-hydration?mount=true'));
    await pageA.bringToFront();

    await expect
      .poll(
        async () => pageA.evaluate(() => document.activeElement?.id ?? null),
        { timeout: 3_000 },
      )
      .toBe('late-pinned-input');
    const statusA = await getActiveTabStatus(extensionContext, extensionId);
    expect(statusA?.layer).toBe('override');

    // Case B: override never mounts -> after 900ms hydration timeout, falls through to Layer 3 #fallback-search
    const pageB = await extensionContext.newPage();
    await pageB.goto(server.url('/override-hydration?mount=false'));
    await pageB.bringToFront();

    await expect
      .poll(
        async () => pageB.evaluate(() => document.activeElement?.id ?? null),
        { timeout: 4_000 },
      )
      .toBe('fallback-search');
    const statusB = await getActiveTabStatus(extensionContext, extensionId);
    expect(statusB?.layer).toBe('heuristic');
  });
});
