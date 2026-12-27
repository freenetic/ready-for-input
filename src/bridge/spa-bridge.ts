const BRIDGE_INSTALLED_SYMBOL = Symbol.for('justStartTyping.spaBridgeInstalled');
const NAV_EVENT_NAME = 'just-start-typing:nav';

type WindowWithBridgeFlag = Window & {
  [BRIDGE_INSTALLED_SYMBOL]?: boolean;
};

function notifyNavigation(): void {
  try {
    window.dispatchEvent(new CustomEvent(NAV_EVENT_NAME));
  } catch {
    // Ignore dispatch errors in restricted environments
  }
}

(function installSpaBridge(): void {
  if (typeof window === 'undefined') {
    return;
  }

  const win = window as WindowWithBridgeFlag;
  if (win[BRIDGE_INSTALLED_SYMBOL]) {
    return;
  }

  try {
    Object.defineProperty(win, BRIDGE_INSTALLED_SYMBOL, {
      value: true,
      configurable: false,
      enumerable: false,
      writable: false,
    });
  } catch {
    win[BRIDGE_INSTALLED_SYMBOL] = true;
  }

  const hist = win.history;
  if (!hist) {
    return;
  }

  const originalPushState = hist.pushState;
  if (typeof originalPushState === 'function') {
    hist.pushState = function patchedPushState(
      this: History,
      ...args: Parameters<History['pushState']>
    ): void {
      const result = originalPushState.apply(this, args);
      notifyNavigation();
      return result;
    };
  }

  const originalReplaceState = hist.replaceState;
  if (typeof originalReplaceState === 'function') {
    hist.replaceState = function patchedReplaceState(
      this: History,
      ...args: Parameters<History['replaceState']>
    ): void {
      const result = originalReplaceState.apply(this, args);
      notifyNavigation();
      return result;
    };
  }

  win.addEventListener('popstate', notifyNavigation, { passive: true });
})();
