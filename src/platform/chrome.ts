export type StorageAreaName = 'sync' | 'local' | 'session';

export interface StorageChangeRecord {
  oldValue?: unknown;
  newValue?: unknown;
}

export type StorageChangesMap = Record<string, StorageChangeRecord>;
export type StorageChangedListener = (
  changes: StorageChangesMap,
  areaName: string,
) => void;

export interface TabSummary {
  id?: number;
  url?: string;
  active?: boolean;
  windowId?: number;
}

export interface CommandInfo {
  name?: string;
  description?: string;
  shortcut?: string;
}

export interface MessageSender {
  tab?: TabSummary;
  frameId?: number;
  id?: string;
  url?: string;
}

type ChromeGlobal = typeof chrome;

function getChrome(): ChromeGlobal | undefined {
  if (typeof globalThis === 'undefined') {
    return undefined;
  }
  const candidate = (globalThis as { chrome?: ChromeGlobal }).chrome;
  return candidate;
}

function getLastErrorMessage(c: ChromeGlobal | undefined): string | null {
  const err = c?.runtime?.lastError;
  if (!err) {
    return null;
  }
  return typeof err.message === 'string' && err.message.length > 0
    ? err.message
    : 'Chrome runtime error';
}

export function isExtensionContextAvailable(): boolean {
  const c = getChrome();
  return Boolean(c?.runtime?.id);
}

export function hasStorageArea(area: StorageAreaName): boolean {
  const c = getChrome();
  const storageArea = c?.storage?.[area];
  return Boolean(
    storageArea &&
      typeof storageArea.get === 'function' &&
      typeof storageArea.set === 'function',
  );
}

export async function storageGet(
  area: StorageAreaName,
  keys: string | string[] | Record<string, unknown> | null,
): Promise<Record<string, unknown>> {
  const c = getChrome();
  const storageArea = c?.storage?.[area];
  if (!storageArea || typeof storageArea.get !== 'function') {
    throw new Error(`chrome.storage.${area} is unavailable`);
  }

  return new Promise<Record<string, unknown>>((resolve, reject) => {
    let settled = false;
    const finish = (items: Record<string, unknown> | undefined) => {
      if (settled) return;
      settled = true;
      const errMsg = getLastErrorMessage(c);
      if (errMsg) {
        reject(new Error(errMsg));
        return;
      }
      resolve(items ?? {});
    };

    try {
      const maybePromise = storageArea.get(
        keys as string | string[],
        (items: Record<string, unknown>) => finish(items),
      ) as unknown;

      if (
        maybePromise &&
        typeof (maybePromise as Promise<Record<string, unknown>>).then === 'function'
      ) {
        (maybePromise as Promise<Record<string, unknown>>).then(
          (items) => finish(items),
          (err: unknown) => {
            if (!settled) {
              settled = true;
              reject(err instanceof Error ? err : new Error(String(err)));
            }
          },
        );
      }
    } catch (err) {
      if (!settled) {
        settled = true;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    }
  });
}

export async function storageSet(
  area: StorageAreaName,
  items: Record<string, unknown>,
): Promise<void> {
  const c = getChrome();
  const storageArea = c?.storage?.[area];
  if (!storageArea || typeof storageArea.set !== 'function') {
    throw new Error(`chrome.storage.${area} is unavailable`);
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      const errMsg = getLastErrorMessage(c);
      if (errMsg) {
        reject(new Error(errMsg));
        return;
      }
      resolve();
    };

    try {
      const maybePromise = storageArea.set(items, () => finish()) as unknown;
      if (
        maybePromise &&
        typeof (maybePromise as Promise<void>).then === 'function'
      ) {
        (maybePromise as Promise<void>).then(
          () => finish(),
          (err: unknown) => {
            if (!settled) {
              settled = true;
              reject(err instanceof Error ? err : new Error(String(err)));
            }
          },
        );
      }
    } catch (err) {
      if (!settled) {
        settled = true;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    }
  });
}

export async function storageRemove(
  area: StorageAreaName,
  keys: string | string[],
): Promise<void> {
  const c = getChrome();
  const storageArea = c?.storage?.[area];
  if (!storageArea || typeof storageArea.remove !== 'function') {
    return;
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      const errMsg = getLastErrorMessage(c);
      if (errMsg) {
        reject(new Error(errMsg));
        return;
      }
      resolve();
    };

    try {
      const maybePromise = storageArea.remove(keys, () => finish()) as unknown;
      if (
        maybePromise &&
        typeof (maybePromise as Promise<void>).then === 'function'
      ) {
        (maybePromise as Promise<void>).then(
          () => finish(),
          (err: unknown) => {
            if (!settled) {
              settled = true;
              reject(err instanceof Error ? err : new Error(String(err)));
            }
          },
        );
      }
    } catch (err) {
      if (!settled) {
        settled = true;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    }
  });
}

export function onStorageChanged(listener: StorageChangedListener): () => void {
  const c = getChrome();
  const event = c?.storage?.onChanged;
  if (!event || typeof event.addListener !== 'function') {
    return () => {};
  }
  const wrapped = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    listener(changes, areaName);
  };
  event.addListener(wrapped);
  return () => {
    try {
      event.removeListener?.(wrapped);
    } catch {
      // Ignore listener teardown errors in partial test mocks
    }
  };
}

export async function runtimeSendMessage<TResponse = unknown>(
  message: unknown,
): Promise<TResponse | undefined> {
  const c = getChrome();
  const send = c?.runtime?.sendMessage;
  if (typeof send !== 'function') {
    return undefined;
  }

  return new Promise<TResponse | undefined>((resolve, reject) => {
    let settled = false;
    const finish = (res: TResponse | undefined) => {
      if (settled) return;
      settled = true;
      const errMsg = getLastErrorMessage(c);
      if (errMsg) {
        reject(new Error(errMsg));
        return;
      }
      resolve(res);
    };

    try {
      const runtime = c?.runtime;
      if (!runtime) {
        finish(undefined);
        return;
      }
      const maybePromise = (
        runtime.sendMessage as unknown as (
          msg: unknown,
          cb?: (res: TResponse) => void,
        ) => unknown
      )(message, (res: TResponse) => finish(res));
      if (
        maybePromise &&
        typeof (maybePromise as Promise<TResponse>).then === 'function'
      ) {
        (maybePromise as Promise<TResponse>).then(
          (res) => finish(res),
          (err: unknown) => {
            if (!settled) {
              settled = true;
              reject(err instanceof Error ? err : new Error(String(err)));
            }
          },
        );
      }
    } catch (err) {
      if (!settled) {
        settled = true;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    }
  });
}

export function onRuntimeMessage(
  listener: (
    message: unknown,
    sender: MessageSender,
    sendResponse: (response?: unknown) => void,
  ) => boolean | void,
): () => void {
  const c = getChrome();
  const event = c?.runtime?.onMessage;
  if (!event || typeof event.addListener !== 'function') {
    return () => {};
  }
  const wrapped = (
    message: unknown,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response?: unknown) => void,
  ): boolean | void => {
    return listener(
      message,
      {
        tab: sender.tab
          ? {
              id: sender.tab.id,
              url: sender.tab.url,
              active: sender.tab.active,
              windowId: sender.tab.windowId,
            }
          : undefined,
        frameId: sender.frameId,
        id: sender.id,
        url: sender.url,
      },
      sendResponse,
    );
  };
  event.addListener(wrapped);
  return () => {
    try {
      event.removeListener?.(wrapped);
    } catch {
      // Ignore listener teardown errors
    }
  };
}

export function onRuntimeInstalled(listener: () => void): () => void {
  const c = getChrome();
  const event = c?.runtime?.onInstalled;
  if (!event || typeof event.addListener !== 'function') {
    return () => {};
  }
  const wrapped = () => listener();
  event.addListener(wrapped);
  return () => {
    try {
      event.removeListener?.(wrapped);
    } catch {
      // Ignore
    }
  };
}

export function onRuntimeStartup(listener: () => void): () => void {
  const c = getChrome();
  const event = c?.runtime?.onStartup;
  if (!event || typeof event.addListener !== 'function') {
    return () => {};
  }
  const wrapped = () => listener();
  event.addListener(wrapped);
  return () => {
    try {
      event.removeListener?.(wrapped);
    } catch {
      // Ignore
    }
  };
}

export async function openOptionsPage(): Promise<void> {
  const c = getChrome();
  const openFn = c?.runtime?.openOptionsPage;
  if (typeof openFn !== 'function') {
    return;
  }
  try {
    await openFn.call(c?.runtime);
  } catch {
    // Ignore when unavailable
  }
}

export async function queryTabs(
  queryInfo: chrome.tabs.QueryInfo,
): Promise<TabSummary[]> {
  const c = getChrome();
  const queryFn = c?.tabs?.query;
  if (typeof queryFn !== 'function') {
    return [];
  }

  return new Promise<TabSummary[]>((resolve) => {
    let settled = false;
    const finish = (tabs: chrome.tabs.Tab[] | undefined) => {
      if (settled) return;
      settled = true;
      const errMsg = getLastErrorMessage(c);
      if (errMsg || !Array.isArray(tabs)) {
        resolve([]);
        return;
      }
      resolve(
        tabs.map((tab) => ({
          id: tab.id,
          url: tab.url,
          active: tab.active,
          windowId: tab.windowId,
        })),
      );
    };

    try {
      const tabsApi = c?.tabs;
      if (!tabsApi) {
        finish([]);
        return;
      }
      const maybePromise = (
        tabsApi.query as unknown as (
          info: chrome.tabs.QueryInfo,
          cb?: (tabs: chrome.tabs.Tab[]) => void,
        ) => unknown
      )(queryInfo, (tabs: chrome.tabs.Tab[]) => finish(tabs));
      if (
        maybePromise &&
        typeof (maybePromise as Promise<chrome.tabs.Tab[]>).then === 'function'
      ) {
        (maybePromise as Promise<chrome.tabs.Tab[]>).then(
          (tabs) => finish(tabs),
          () => finish([]),
        );
      }
    } catch {
      finish([]);
    }
  });
}

export async function sendMessageToTab<TResponse = unknown>(
  tabId: number,
  message: unknown,
): Promise<TResponse | undefined> {
  const c = getChrome();
  const sendFn = c?.tabs?.sendMessage;
  if (typeof sendFn !== 'function' || typeof tabId !== 'number' || tabId < 0) {
    return undefined;
  }

  return new Promise<TResponse | undefined>((resolve, reject) => {
    let settled = false;
    const finish = (res: TResponse | undefined) => {
      if (settled) return;
      settled = true;
      const errMsg = getLastErrorMessage(c);
      if (errMsg) {
        reject(new Error(errMsg));
        return;
      }
      resolve(res);
    };

    try {
      const tabsApi = c?.tabs;
      if (!tabsApi) {
        finish(undefined);
        return;
      }
      const maybePromise = (
        tabsApi.sendMessage as unknown as (
          id: number,
          msg: unknown,
          cb?: (res: TResponse) => void,
        ) => unknown
      )(tabId, message, (res: TResponse) => finish(res));
      if (
        maybePromise &&
        typeof (maybePromise as Promise<TResponse>).then === 'function'
      ) {
        (maybePromise as Promise<TResponse>).then(
          (res) => finish(res),
          (err: unknown) => {
            if (!settled) {
              settled = true;
              reject(err instanceof Error ? err : new Error(String(err)));
            }
          },
        );
      }
    } catch (err) {
      if (!settled) {
        settled = true;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    }
  });
}

export function onTabRemoved(
  listener: (tabId: number) => void,
): () => void {
  const c = getChrome();
  const event = c?.tabs?.onRemoved;
  if (!event || typeof event.addListener !== 'function') {
    return () => {};
  }
  const wrapped = (tabId: number) => listener(tabId);
  event.addListener(wrapped);
  return () => {
    try {
      event.removeListener?.(wrapped);
    } catch {
      // Ignore
    }
  };
}

export async function getAllCommands(): Promise<CommandInfo[]> {
  const c = getChrome();
  const getAllFn = c?.commands?.getAll;
  if (typeof getAllFn !== 'function') {
    return [];
  }
  return new Promise<CommandInfo[]>((resolve) => {
    let settled = false;
    const finish = (cmds: chrome.commands.Command[] | undefined) => {
      if (settled) return;
      settled = true;
      const errMsg = getLastErrorMessage(c);
      if (errMsg || !Array.isArray(cmds)) {
        resolve([]);
        return;
      }
      resolve(
        cmds.map((cmd) => ({
          name: cmd.name,
          description: cmd.description,
          shortcut: cmd.shortcut,
        })),
      );
    };

    try {
      const maybePromise = getAllFn.call(c?.commands, (cmds) =>
        finish(cmds),
      ) as unknown;
      if (
        maybePromise &&
        typeof (maybePromise as Promise<chrome.commands.Command[]>).then ===
          'function'
      ) {
        (maybePromise as Promise<chrome.commands.Command[]>).then(
          (cmds) => finish(cmds),
          () => finish([]),
        );
      }
    } catch {
      finish([]);
    }
  });
}

export function onCommand(listener: (command: string) => void): () => void {
  const c = getChrome();
  const event = c?.commands?.onCommand;
  if (!event || typeof event.addListener !== 'function') {
    return () => {};
  }
  const wrapped = (command: string) => listener(command);
  event.addListener(wrapped);
  return () => {
    try {
      event.removeListener?.(wrapped);
    } catch {
      // Ignore
    }
  };
}

export async function setActionBadgeText(
  tabId: number,
  text: string,
): Promise<void> {
  const c = getChrome();
  const action = c?.action;
  if (!action || typeof action.setBadgeText !== 'function') {
    return;
  }
  try {
    await action.setBadgeText({ tabId, text });
  } catch {
    // Ignore when tab closed or unavailable
  }
}

export async function setActionBadgeColor(
  tabId: number,
  color: string,
): Promise<void> {
  const c = getChrome();
  const action = c?.action;
  if (!action || typeof action.setBadgeBackgroundColor !== 'function') {
    return;
  }
  try {
    await action.setBadgeBackgroundColor({ tabId, color });
  } catch {
    // Ignore when tab closed or unavailable
  }
}

export async function setActionTitle(
  tabId: number,
  title: string,
): Promise<void> {
  const c = getChrome();
  const action = c?.action;
  if (!action || typeof action.setTitle !== 'function') {
    return;
  }
  try {
    await action.setTitle({ tabId, title });
  } catch {
    // Ignore when tab closed or unavailable
  }
}
