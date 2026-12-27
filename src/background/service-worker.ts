import { getSiteKey } from '../core/guards/site-key';
import {
  type FocusFrequency,
  KEY_TAB_VISITS,
  loadAllSettings,
} from '../core/storage';
import {
  hasStorageArea,
  onCommand,
  onRuntimeInstalled,
  onRuntimeMessage,
  onRuntimeStartup,
  onTabRemoved,
  queryTabs,
  sendMessageToTab,
  setActionBadgeColor,
  setActionBadgeText,
  setActionTitle,
  storageGet,
  storageSet,
} from '../platform/chrome';
import {
  type FocusStatus,
  type TabLoadClaimResponse,
  isRuntimeMessage,
} from '../shared/messages';

const FOCUS_COMMAND = 'focus-best-input';
const PAUSED_BADGE_TEXT = '||';
const PAUSED_BADGE_COLOR = '#64748b';
const MAX_STORED_TAB_VISITS = 500;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

interface TabVisitRecord {
  lastSiteKey: string;
  hasLoadedAnyPage: boolean;
  updatedAt: number;
}

const tabStatusCache = new Map<number, FocusStatus>();
const tabVisits = new Map<number, TabVisitRecord>();
let visitsHydrated = false;
let visitQueue: Promise<unknown> = Promise.resolve();

function enqueueVisitOp<T>(fn: () => Promise<T>): Promise<T> {
  const next = visitQueue.then(fn, fn);
  visitQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function ensureVisitsHydrated(): Promise<void> {
  if (visitsHydrated) {
    return;
  }
  visitsHydrated = true;

  if (!hasStorageArea('session')) {
    return;
  }

  try {
    const raw = await storageGet('session', [KEY_TAB_VISITS]);
    const stored = raw[KEY_TAB_VISITS];
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
      return;
    }

    const recordMap = stored as Record<string, unknown>;
    for (const key of Object.keys(recordMap)) {
      if (FORBIDDEN_KEYS.has(key) || !/^\d+$/.test(key)) {
        continue;
      }
      const tabId = Number.parseInt(key, 10);
      if (!Number.isSafeInteger(tabId) || tabId < 0) {
        continue;
      }
      const entry = recordMap[key];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        continue;
      }
      const rec = entry as Record<string, unknown>;
      if (
        typeof rec.lastSiteKey === 'string' &&
        typeof rec.hasLoadedAnyPage === 'boolean'
      ) {
        const updatedAt =
          typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt)
            ? rec.updatedAt
            : Date.now();
        tabVisits.set(tabId, {
          lastSiteKey: rec.lastSiteKey,
          hasLoadedAnyPage: rec.hasLoadedAnyPage,
          updatedAt,
        });
      }
    }
  } catch {
    // Fall back gracefully to in-memory tracking if session storage fails
  }
}

async function persistTabVisits(): Promise<void> {
  if (tabVisits.size > MAX_STORED_TAB_VISITS) {
    const sorted = Array.from(tabVisits.entries()).sort(
      (a, b) => b[1].updatedAt - a[1].updatedAt,
    );
    tabVisits.clear();
    for (const [id, rec] of sorted.slice(0, MAX_STORED_TAB_VISITS)) {
      tabVisits.set(id, rec);
    }
  }

  if (!hasStorageArea('session')) {
    return;
  }

  const serialized: Record<string, TabVisitRecord> = {};
  for (const [tabId, rec] of tabVisits.entries()) {
    serialized[String(tabId)] = rec;
  }

  try {
    await storageSet('session', { [KEY_TAB_VISITS]: serialized });
  } catch {
    // Keep in-memory state if session storage write fails
  }
}

function evaluateAndRecordTabLoad(
  tabId: number,
  hostname: string,
  frequency: FocusFrequency,
  isBackForward: boolean,
): Promise<TabLoadClaimResponse> {
  return enqueueVisitOp(async () => {
    await ensureVisitsHydrated();

    const siteKey = getSiteKey(hostname);
    const existing = tabVisits.get(tabId);
    const now = Date.now();

    if (frequency === 'every_page') {
      tabVisits.set(tabId, {
        lastSiteKey: siteKey,
        hasLoadedAnyPage: true,
        updatedAt: now,
      });
      await persistTabVisits();
      return { allowed: true };
    }

    if (frequency === 'per_tab') {
      if (existing?.hasLoadedAnyPage) {
        tabVisits.set(tabId, {
          lastSiteKey: siteKey,
          hasLoadedAnyPage: true,
          updatedAt: now,
        });
        await persistTabVisits();
        return { allowed: false, code: 'skipped_already_visited_tab' };
      }

      tabVisits.set(tabId, {
        lastSiteKey: siteKey,
        hasLoadedAnyPage: true,
        updatedAt: now,
      });
      await persistTabVisits();
      if (isBackForward) {
        return { allowed: false, code: 'skipped_already_visited_tab' };
      }
      return { allowed: true };
    }

    // Default: 'per_site' — allow only the initial load when entering a site on this tab
    if (existing && existing.lastSiteKey === siteKey) {
      tabVisits.set(tabId, {
        ...existing,
        updatedAt: now,
      });
      await persistTabVisits();
      return { allowed: false, code: 'skipped_already_visited_site' };
    }

    tabVisits.set(tabId, {
      lastSiteKey: siteKey,
      hasLoadedAnyPage: true,
      updatedAt: now,
    });
    await persistTabVisits();

    if (isBackForward) {
      return { allowed: false, code: 'skipped_already_visited_site' };
    }

    return { allowed: true };
  });
}

function resetTabVisit(tabId: number): Promise<void> {
  return enqueueVisitOp(async () => {
    await ensureVisitsHydrated();
    if (tabVisits.delete(tabId)) {
      await persistTabVisits();
    }
  });
}

async function initializeStorage(): Promise<void> {
  try {
    await loadAllSettings();
  } catch {
    // Storage adapter handles fallbacks internally
  }
}

async function applyTabBadge(
  tabId: number,
  status: FocusStatus,
): Promise<void> {
  const isPaused =
    status.code === 'paused_global' || status.code === 'paused_site';

  if (isPaused) {
    await setActionBadgeColor(tabId, PAUSED_BADGE_COLOR);
    await setActionBadgeText(tabId, PAUSED_BADGE_TEXT);
  } else {
    await setActionBadgeText(tabId, '');
  }

  const title = status.message
    ? `Just Start Typing \u2014 ${status.message}`
    : 'Just Start Typing';
  await setActionTitle(tabId, title);
}

onRuntimeInstalled(() => {
  void initializeStorage();
});

onRuntimeStartup(() => {
  void initializeStorage();
});

onRuntimeMessage((rawMessage, sender, sendResponse) => {
  if (!isRuntimeMessage(rawMessage)) {
    return undefined;
  }

  if (rawMessage.type === 'jst:status-update') {
    const tabId = sender.tab?.id;
    if (typeof tabId === 'number' && tabId >= 0) {
      tabStatusCache.set(tabId, rawMessage.status);
      void applyTabBadge(tabId, rawMessage.status);
    }
    return undefined;
  }

  if (rawMessage.type === 'jst:claim-tab-load') {
    const tabId = sender.tab?.id;
    if (typeof tabId !== 'number' || tabId < 0) {
      sendResponse({ allowed: true } satisfies TabLoadClaimResponse);
      return undefined;
    }

    void evaluateAndRecordTabLoad(
      tabId,
      rawMessage.hostname,
      rawMessage.frequency,
      Boolean(rawMessage.isBackForward),
    )
      .then((res) => sendResponse(res))
      .catch(() => sendResponse({ allowed: true } satisfies TabLoadClaimResponse));
    return true;
  }

  if (rawMessage.type === 'jst:reset-tab-visit') {
    // Extension pages (Popup/Options, whether in action popover or a tab) may target an explicit tabId;
    // content scripts can only reset their own tab.
    const isExtensionPage =
      !sender.tab || Boolean(sender.url?.startsWith('chrome-extension://'));
    const targetTabId =
      isExtensionPage &&
      typeof rawMessage.tabId === 'number' &&
      rawMessage.tabId >= 0
        ? rawMessage.tabId
        : sender.tab?.id;
    if (typeof targetTabId !== 'number' || targetTabId < 0) {
      sendResponse({ ok: false });
      return undefined;
    }

    void resetTabVisit(targetTabId)
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  return undefined;
});

onTabRemoved((tabId) => {
  tabStatusCache.delete(tabId);
  void resetTabVisit(tabId);
});

onCommand((command) => {
  if (command !== FOCUS_COMMAND) {
    return;
  }

  void (async () => {
    try {
      const tabs = await queryTabs({ active: true, currentWindow: true });
      const activeTabId = tabs[0]?.id;
      if (typeof activeTabId !== 'number' || activeTabId < 0) {
        return;
      }

      await sendMessageToTab(activeTabId, {
        type: 'jst:refocus-now',
        bypassInteractionGuard: true,
      });
    } catch {
      // Restricted pages (chrome://, edge://, Web Store) have no content script; fail silently
    }
  })();
});
