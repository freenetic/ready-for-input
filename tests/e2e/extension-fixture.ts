import fs from 'node:fs';
import path from 'node:path';
import {
  type BrowserContext,
  type Worker,
  chromium,
  test as base,
} from '@playwright/test';

export interface ExtensionFixtures {
  extensionContext: BrowserContext;
  extensionId: string;
}

export function getDistPath(): string {
  const distPath = path.resolve(process.cwd(), 'dist');
  const manifestPath = path.join(distPath, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(
      `Built extension not found at ${manifestPath}. Run "npm run build" before E2E tests.`,
    );
  }
  return distPath;
}

export async function getExtensionServiceWorker(
  context: BrowserContext,
  extensionId?: string,
): Promise<Worker> {
  const existing = context
    .serviceWorkers()
    .find((w) => !extensionId || w.url().includes(extensionId));
  if (existing) {
    return existing;
  }

  // Waking the SW via an extension page ensures waitForEvent resolves even if SW went idle
  if (extensionId) {
    const swPromise = context.waitForEvent('serviceworker', {
      predicate: (w) => w.url().includes(extensionId),
      timeout: 10_000,
    });
    const wakePage = await context.newPage();
    await wakePage.goto(`chrome-extension://${extensionId}/src/options/index.html`);
    const sw = await swPromise;
    await wakePage.close();
    return sw;
  }

  return context.waitForEvent('serviceworker', { timeout: 10_000 });
}

export async function resetExtensionStorage(
  context: BrowserContext,
  extensionId: string,
): Promise<void> {
  const sw = await getExtensionServiceWorker(context, extensionId);
  await sw.evaluate(async () => {
    await chrome.storage.sync.clear();
    await chrome.storage.local.clear();
    if (chrome.storage.session) {
      await chrome.storage.session.clear();
    }
    await chrome.storage.sync.set({
      jst_config_v1: {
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
      },
      jst_paused_v1: {
        schemaVersion: 1,
        hosts: [],
      },
      jst_overrides_v1: {
        schemaVersion: 1,
        selectors: {},
      },
    });
    await chrome.storage.local.set({
      jst_storage_backend_v1: 'sync',
    });
  });
}

export async function getActiveTabId(
  context: BrowserContext,
  extensionId: string,
): Promise<number> {
  const sw = await getExtensionServiceWorker(context, extensionId);
  const tabId = await sw.evaluate(async () => {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs[0]?.id ?? null;
  });
  if (typeof tabId !== 'number' || tabId < 0) {
    throw new Error(`Could not resolve active tab id (got ${String(tabId)})`);
  }
  return tabId;
}

export interface TabFocusStatus {
  code: string;
  hostname: string;
  category: string | null;
  layer: string | null;
  hasOverride: boolean;
  message: string;
  updatedAt: number;
}

export async function getActiveTabStatus(
  context: BrowserContext,
  extensionId: string,
): Promise<TabFocusStatus | null> {
  const sw = await getExtensionServiceWorker(context, extensionId);
  return sw.evaluate(async () => {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tabId = tabs[0]?.id;
    if (typeof tabId !== 'number' || tabId < 0) {
      return null;
    }
    try {
      const res = await chrome.tabs.sendMessage(tabId, {
        type: 'jst:get-status',
      });
      return (res as TabFocusStatus | undefined) ?? null;
    } catch {
      return null;
    }
  });
}

export const test = base.extend<ExtensionFixtures>({
  // eslint-disable-next-line no-empty-pattern
  extensionContext: async ({}, use) => {
    const distPath = getDistPath();
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      viewport: { width: 1280, height: 720 },
      args: [
        `--disable-extensions-except=${distPath}`,
        `--load-extension=${distPath}`,
      ],
    });

    try {
      await use(context);
    } finally {
      await context.close();
    }
  },

  extensionId: async ({ extensionContext }, use) => {
    let [sw] = extensionContext.serviceWorkers();
    if (!sw) {
      sw = await extensionContext.waitForEvent('serviceworker', {
        timeout: 15_000,
      });
    }
    const url = new URL(sw.url());
    await use(url.hostname);
  },
});

export { expect } from '@playwright/test';
