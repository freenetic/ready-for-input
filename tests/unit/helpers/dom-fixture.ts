import {
  KEY_CONFIG,
  KEY_OVERRIDES,
  KEY_PAUSED,
  KEY_STORAGE_BACKEND,
} from '../../../src/core/storage/defaults';

export interface RectInit {
  left?: number;
  top?: number;
  width: number;
  height: number;
}

export function makeDOMRect(init: RectInit): DOMRect {
  const left = init.left ?? 0;
  const top = init.top ?? 0;
  const width = init.width;
  const height = init.height;
  const right = left + width;
  const bottom = top + height;

  return {
    x: left,
    y: top,
    left,
    top,
    right,
    bottom,
    width,
    height,
    toJSON() {
      return {
        x: left,
        y: top,
        left,
        top,
        right,
        bottom,
        width,
        height,
      };
    },
  } as DOMRect;
}

export function setElementRect(el: Element, init: RectInit): void {
  const rect = makeDOMRect(init);
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => rect,
  });
}

export function setViewport(
  win: Window,
  width = 1280,
  height = 800,
): void {
  Object.defineProperty(win, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  });
  Object.defineProperty(win, 'innerHeight', {
    configurable: true,
    writable: true,
    value: height,
  });
}

export function setVisibilityState(
  doc: Document,
  state: DocumentVisibilityState,
): void {
  Object.defineProperty(doc, 'visibilityState', {
    configurable: true,
    value: state,
  });
}

function isExplicitlyHiddenForRect(el: Element): boolean {
  if (el.hasAttribute('hidden') || el.hasAttribute('inert')) {
    return true;
  }
  if (el.getAttribute('aria-hidden') === 'true') {
    return true;
  }
  if (
    el.tagName === 'INPUT' &&
    (el as HTMLInputElement).type?.toLowerCase() === 'hidden'
  ) {
    return true;
  }
  const styleAttr = (el.getAttribute('style') ?? '').toLowerCase();
  if (
    styleAttr.includes('display: none') ||
    styleAttr.includes('display:none') ||
    styleAttr.includes('visibility: hidden') ||
    styleAttr.includes('visibility:hidden')
  ) {
    return true;
  }
  const cls = typeof el.className === 'string' ? el.className : '';
  if (/\bsr-only\b|\bvisually-hidden\b/.test(cls)) {
    return true;
  }
  return false;
}

export function assignDefaultVisibleRects(
  root: Document | ShadowRoot | Element,
  defaultRect: RectInit = { left: 120, top: 48, width: 360, height: 38 },
): void {
  const controls = root.querySelectorAll(
    'input, textarea, [contenteditable], [role="searchbox"], [role="textbox"], [role="combobox"], button, select',
  );
  controls.forEach((el, index) => {
    if (isExplicitlyHiddenForRect(el)) {
      return;
    }
    const inFooter = Boolean(el.closest('footer'));
    const top = inFooter
      ? 680 + index * 10
      : (defaultRect.top ?? 48) + index * 4;
    setElementRect(el, {
      left: defaultRect.left ?? 120,
      top,
      width: defaultRect.width,
      height: defaultRect.height,
    });
  });

  const all = root.querySelectorAll('*');
  all.forEach((el) => {
    if (el.shadowRoot) {
      assignDefaultVisibleRects(el.shadowRoot, defaultRect);
    }
  });
}

export interface FixtureOptions {
  html: string;
  viewportWidth?: number;
  viewportHeight?: number;
  visibilityState?: DocumentVisibilityState;
  autoAssignRects?: boolean;
  defaultRect?: RectInit;
}

export function setupDomFixture(options: FixtureOptions): {
  doc: Document;
  win: Window;
} {
  setViewport(
    window,
    options.viewportWidth ?? 1280,
    options.viewportHeight ?? 800,
  );
  setVisibilityState(document, options.visibilityState ?? 'visible');
  document.body.innerHTML = options.html;

  if (options.autoAssignRects !== false) {
    assignDefaultVisibleRects(document, options.defaultRect);
  }

  return { doc: document, win: window };
}

export type StorageChangeMap = Record<
  string,
  { oldValue?: unknown; newValue?: unknown }
>;
export type MockStorageListener = (
  changes: StorageChangeMap,
  areaName: string,
) => void;

export interface MockTabInfo {
  id?: number;
  url?: string;
  active?: boolean;
  windowId?: number;
}

export interface MockCommandInfo {
  name?: string;
  description?: string;
  shortcut?: string;
}

export interface MockTabMessageCall {
  tabId: number;
  message: unknown;
}

export type MockTabMessageHandler = (
  tabId: number,
  message: unknown,
) => unknown | Promise<unknown>;

export interface MockChromeOptions {
  omitSync?: boolean;
  syncGetError?: string | null;
  syncSetError?: string | null;
  initialSync?: Record<string, unknown>;
  initialLocal?: Record<string, unknown>;
  initialSession?: Record<string, unknown>;
  tabs?: MockTabInfo[];
  commands?: MockCommandInfo[];
  onTabMessage?: MockTabMessageHandler;
}

export interface MockChromeController {
  syncData: Record<string, unknown>;
  localData: Record<string, unknown>;
  sessionData: Record<string, unknown>;
  syncSetCalls: Array<Record<string, unknown>>;
  localSetCalls: Array<Record<string, unknown>>;
  tabMessageCalls: MockTabMessageCall[];
  openOptionsPageCalls: number;
  setSyncSetError: (message: string | null) => void;
  setSyncGetError: (message: string | null) => void;
  setOmitSync: (omit: boolean) => void;
  setTabs: (tabs: MockTabInfo[]) => void;
  setCommands: (commands: MockCommandInfo[]) => void;
  setTabMessageHandler: (handler: MockTabMessageHandler | null) => void;
  reset: () => void;
  teardown: () => void;
}

function cloneValue<T>(val: T): T {
  if (val === undefined) return val;
  return JSON.parse(JSON.stringify(val)) as T;
}

export function installMockChrome(
  options: MockChromeOptions = {},
): MockChromeController {
  let syncData: Record<string, unknown> = cloneValue(options.initialSync ?? {});
  let localData: Record<string, unknown> = cloneValue(
    options.initialLocal ?? {},
  );
  let sessionData: Record<string, unknown> = cloneValue(
    options.initialSession ?? {},
  );
  let syncSetError: string | null = options.syncSetError ?? null;
  let syncGetError: string | null = options.syncGetError ?? null;
  let omitSync = options.omitSync ?? false;
  let mockTabs: MockTabInfo[] = cloneValue(
    options.tabs ?? [{ id: 1, url: 'https://example.com/', active: true, windowId: 1 }],
  );
  let mockCommands: MockCommandInfo[] = cloneValue(
    options.commands ?? [
      { name: 'focus-best-input', description: 'Focus text box', shortcut: 'Alt+Shift+S' },
    ],
  );
  let tabMessageHandler: MockTabMessageHandler | null =
    options.onTabMessage ?? null;
  const syncSetCalls: Array<Record<string, unknown>> = [];
  const localSetCalls: Array<Record<string, unknown>> = [];
  const tabMessageCalls: MockTabMessageCall[] = [];
  let openOptionsPageCalls = 0;
  const storageListeners = new Set<MockStorageListener>();

  const runtimeState: {
    id: string;
    lastError: { message: string } | undefined;
    openOptionsPage: () => Promise<void>;
  } = {
    id: 'test-rfi-ext-id',
    lastError: undefined,
    openOptionsPage() {
      openOptionsPageCalls += 1;
      return Promise.resolve();
    },
  };

  function emitStorageChanges(
    areaName: 'sync' | 'local' | 'session',
    changes: StorageChangeMap,
  ): void {
    if (Object.keys(changes).length === 0) return;
    for (const listener of storageListeners) {
      listener(changes, areaName);
    }
  }

  function createArea(areaName: 'sync' | 'local' | 'session') {
    const getStore = () =>
      areaName === 'sync'
        ? syncData
        : areaName === 'local'
          ? localData
          : sessionData;
    const setStore = (next: Record<string, unknown>) => {
      if (areaName === 'sync') syncData = next;
      else if (areaName === 'local') localData = next;
      else sessionData = next;
    };

    return {
      get(
        keys: string | string[] | Record<string, unknown> | null,
        cb?: (items: Record<string, unknown>) => void,
      ) {
        const err = areaName === 'sync' ? syncGetError : null;
        if (err) {
          runtimeState.lastError = { message: err };
          cb?.({});
          runtimeState.lastError = undefined;
          return Promise.reject(new Error(err));
        }

        const store = getStore();
        const result: Record<string, unknown> = {};

        if (keys === null || keys === undefined) {
          for (const [k, v] of Object.entries(store)) {
            result[k] = cloneValue(v);
          }
        } else if (typeof keys === 'string') {
          if (keys in store) {
            result[keys] = cloneValue(store[keys]);
          }
        } else if (Array.isArray(keys)) {
          for (const k of keys) {
            if (k in store) {
              result[k] = cloneValue(store[k]);
            }
          }
        } else {
          for (const [k, defVal] of Object.entries(keys)) {
            result[k] = k in store ? cloneValue(store[k]) : cloneValue(defVal);
          }
        }

        runtimeState.lastError = undefined;
        cb?.(result);
        return Promise.resolve(result);
      },

      set(items: Record<string, unknown>, cb?: () => void) {
        if (areaName === 'sync') {
          syncSetCalls.push(cloneValue(items));
        } else if (areaName === 'local') {
          localSetCalls.push(cloneValue(items));
        }

        const err = areaName === 'sync' ? syncSetError : null;
        if (err) {
          runtimeState.lastError = { message: err };
          cb?.();
          runtimeState.lastError = undefined;
          return Promise.reject(new Error(err));
        }

        const store = getStore();
        const changes: StorageChangeMap = {};
        for (const [k, v] of Object.entries(items)) {
          changes[k] = {
            oldValue: cloneValue(store[k]),
            newValue: cloneValue(v),
          };
          store[k] = cloneValue(v);
        }
        setStore(store);

        runtimeState.lastError = undefined;
        cb?.();
        emitStorageChanges(areaName, changes);
        return Promise.resolve();
      },

      remove(keys: string | string[], cb?: () => void) {
        const list = typeof keys === 'string' ? [keys] : keys;
        const store = getStore();
        const changes: StorageChangeMap = {};
        for (const k of list) {
          if (k in store) {
            changes[k] = {
              oldValue: cloneValue(store[k]),
              newValue: undefined,
            };
            delete store[k];
          }
        }
        runtimeState.lastError = undefined;
        cb?.();
        emitStorageChanges(areaName, changes);
        return Promise.resolve();
      },
    };
  }

  const localArea = createArea('local');
  const syncArea = createArea('sync');
  const sessionArea = createArea('session');

  const storageObj: Record<string, unknown> = {
    local: localArea,
    session: sessionArea,
    onChanged: {
      addListener(fn: MockStorageListener) {
        storageListeners.add(fn);
      },
      removeListener(fn: MockStorageListener) {
        storageListeners.delete(fn);
      },
    },
  };

  Object.defineProperty(storageObj, 'sync', {
    configurable: true,
    enumerable: true,
    get() {
      return omitSync ? undefined : syncArea;
    },
  });

  const tabsObj = {
    query(
      _queryInfo: Record<string, unknown>,
      cb?: (tabs: MockTabInfo[]) => void,
    ) {
      const snapshot = cloneValue(mockTabs);
      runtimeState.lastError = undefined;
      cb?.(snapshot);
      return Promise.resolve(snapshot);
    },
    sendMessage(
      tabId: number,
      message: unknown,
      cb?: (response: unknown) => void,
    ) {
      tabMessageCalls.push({ tabId, message: cloneValue(message) });
      if (!tabMessageHandler) {
        runtimeState.lastError = undefined;
        cb?.(undefined);
        return Promise.resolve(undefined);
      }
      return Promise.resolve(tabMessageHandler(tabId, message)).then(
        (response) => {
          runtimeState.lastError = undefined;
          cb?.(response);
          return response;
        },
        (err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          runtimeState.lastError = { message: msg };
          cb?.(undefined);
          runtimeState.lastError = undefined;
          return Promise.reject(err);
        },
      );
    },
  };

  const commandsObj = {
    getAll(cb?: (commands: MockCommandInfo[]) => void) {
      const snapshot = cloneValue(mockCommands);
      runtimeState.lastError = undefined;
      cb?.(snapshot);
      return Promise.resolve(snapshot);
    },
  };

  const previousChrome = (globalThis as { chrome?: unknown }).chrome;
  (globalThis as { chrome?: unknown }).chrome = {
    runtime: runtimeState,
    storage: storageObj,
    tabs: tabsObj,
    commands: commandsObj,
  };

  return {
    get syncData() {
      return syncData;
    },
    get localData() {
      return localData;
    },
    get sessionData() {
      return sessionData;
    },
    syncSetCalls,
    localSetCalls,
    tabMessageCalls,
    get openOptionsPageCalls() {
      return openOptionsPageCalls;
    },
    setSyncSetError(msg: string | null) {
      syncSetError = msg;
    },
    setSyncGetError(msg: string | null) {
      syncGetError = msg;
    },
    setOmitSync(omit: boolean) {
      omitSync = omit;
    },
    setTabs(tabs: MockTabInfo[]) {
      mockTabs = cloneValue(tabs);
    },
    setCommands(commands: MockCommandInfo[]) {
      mockCommands = cloneValue(commands);
    },
    setTabMessageHandler(handler: MockTabMessageHandler | null) {
      tabMessageHandler = handler;
    },
    reset() {
      syncData = {};
      localData = {};
      sessionData = {};
      syncSetCalls.length = 0;
      localSetCalls.length = 0;
      tabMessageCalls.length = 0;
      openOptionsPageCalls = 0;
      syncSetError = null;
      syncGetError = null;
      omitSync = false;
      tabMessageHandler = null;
    },
    teardown() {
      storageListeners.clear();
      if (previousChrome === undefined) {
        delete (globalThis as { chrome?: unknown }).chrome;
      } else {
        (globalThis as { chrome?: unknown }).chrome = previousChrome;
      }
    },
  };
}

export const ALL_STORAGE_KEYS = [
  KEY_CONFIG,
  KEY_PAUSED,
  KEY_OVERRIDES,
  KEY_STORAGE_BACKEND,
] as const;
