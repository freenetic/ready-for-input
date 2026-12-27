import { isElementFocused, isElementVisibleAndFocusable } from '../core/guards/visibility';
import { generateSelector } from '../core/selector/generator';
import { resolveSelector, resolveSelectorAll } from '../core/selector/resolver';
import { setHostOverride } from '../core/storage/adapter';
import { showFocusHighlight } from './highlight';

const NON_TEXT_INPUT_TYPES = new Set([
  'hidden',
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'file',
  'image',
  'color',
  'range',
  'date',
  'datetime-local',
  'month',
  'time',
  'week',
]);

const ELIGIBLE_ROLES = new Set(['searchbox', 'textbox', 'combobox']);

const PICKER_STYLES = `
:host {
  all: initial;
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  pointer-events: none;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}

.rfi-picker-hud {
  position: fixed;
  top: 14px;
  left: 50%;
  transform: translateX(-50%);
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: min(92vw, 720px);
  padding: 10px 14px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.94);
  color: #f8fafc;
  border: 1px solid rgba(148, 163, 184, 0.35);
  box-shadow: 0 10px 30px rgba(15, 23, 42, 0.32);
  font-size: 13px;
  line-height: 1.35;
  font-weight: 500;
  backdrop-filter: blur(8px);
}

.rfi-picker-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: #6366f1;
  flex-shrink: 0;
  box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.28);
}

.rfi-picker-copy {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rfi-picker-host {
  font-weight: 600;
}

.rfi-picker-hint {
  flex-shrink: 0;
  white-space: nowrap;
}

.rfi-picker-cancel {
  appearance: none;
  border: 1px solid rgba(148, 163, 184, 0.4);
  background: rgba(255, 255, 255, 0.08);
  color: #f8fafc;
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
}

.rfi-picker-cancel:hover {
  background: rgba(255, 255, 255, 0.16);
}

.rfi-picker-cancel:focus-visible {
  outline: 2px solid #818cf8;
  outline-offset: 2px;
}

.rfi-picker-hover {
  position: fixed;
  box-sizing: border-box;
  pointer-events: none;
  border: 2px solid #4f46e5;
  background: rgba(79, 70, 229, 0.12);
  box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.2);
  border-radius: 6px;
  display: none;
}

@media (prefers-color-scheme: dark) {
  .rfi-picker-hover {
    border-color: #818cf8;
    background: rgba(129, 140, 248, 0.16);
    box-shadow: 0 0 0 3px rgba(129, 140, 248, 0.25);
  }
}
`;

export interface PickerStartOptions {
  hostname: string;
  highlightRing?: boolean;
  doc?: Document;
  win?: Window;
  onPicked?: (result: {
    element: Element;
    selector: string;
    focused: boolean;
  }) => void;
  onCancel?: () => void;
}

interface ActivePickerSession {
  cancel: () => void;
}

let activeSession: ActivePickerSession | null = null;

export function isPickerActive(): boolean {
  return activeSession !== null;
}

export function cancelPicker(): void {
  if (activeSession) {
    activeSession.cancel();
  }
}

function getParentAcrossShadow(el: Element): Element | null {
  if (el.parentElement) {
    return el.parentElement;
  }
  const root = el.getRootNode();
  if (root && 'host' in root && (root as ShadowRoot).host instanceof Element) {
    return (root as ShadowRoot).host;
  }
  return null;
}

function isPickerEligibleElement(
  el: Element,
  doc: Document,
  win: Window,
  pickerHost: Element,
): boolean {
  if (el === pickerHost || pickerHost.contains(el)) {
    return false;
  }

  const tag = el.tagName;
  let eligibleControl = false;

  if (tag === 'INPUT') {
    const inputType = ((el as HTMLInputElement).type || 'text')
      .toLowerCase()
      .trim();
    eligibleControl = !NON_TEXT_INPUT_TYPES.has(inputType);
  } else if (tag === 'TEXTAREA') {
    eligibleControl = true;
  } else if (
    el.hasAttribute('contenteditable') &&
    el.getAttribute('contenteditable')?.toLowerCase() !== 'false'
  ) {
    eligibleControl = true;
  } else {
    const role = el.getAttribute('role')?.toLowerCase().trim();
    if (role && ELIGIBLE_ROLES.has(role)) {
      eligibleControl = true;
    }
  }

  if (!eligibleControl) {
    return false;
  }

  return isElementVisibleAndFocusable(el, doc, win, {
    minWidth: 16,
    minHeight: 14,
  });
}

function deepElementFromPoint(
  doc: Document,
  clientX: number,
  clientY: number,
): Element | null {
  if (typeof doc.elementFromPoint !== 'function') {
    return null;
  }

  let current = doc.elementFromPoint(clientX, clientY);
  let depth = 0;
  while (
    current &&
    current.shadowRoot &&
    typeof current.shadowRoot.elementFromPoint === 'function' &&
    depth < 12
  ) {
    const inner = current.shadowRoot.elementFromPoint(clientX, clientY);
    if (!inner || inner === current) {
      break;
    }
    current = inner;
    depth += 1;
  }
  return current;
}

function findEligibleTarget(
  event: MouseEvent,
  doc: Document,
  win: Window,
  pickerHost: Element,
): Element | null {
  if (typeof event.composedPath === 'function') {
    const path = event.composedPath();
    for (const node of path) {
      if (node === pickerHost) {
        return null;
      }
      if (node instanceof Element) {
        if (isPickerEligibleElement(node, doc, win, pickerHost)) {
          return node;
        }
      }
    }
  }

  const deepEl = deepElementFromPoint(doc, event.clientX, event.clientY);
  let current: Element | null = deepEl;
  let steps = 0;
  while (current && steps < 15) {
    if (current === pickerHost) {
      return null;
    }
    if (isPickerEligibleElement(current, doc, win, pickerHost)) {
      return current;
    }
    current = getParentAcrossShadow(current);
    steps += 1;
  }

  return null;
}

export function startPicker(options: PickerStartOptions): void {
  cancelPicker();

  const doc = options.doc ?? document;
  const win = options.win ?? window;
  const { hostname } = options;

  if (!doc.documentElement) {
    options.onCancel?.();
    return;
  }

  const host = doc.createElement('div');
  host.setAttribute('data-rfi-picker', 'true');
  if (typeof host.attachShadow !== 'function') {
    options.onCancel?.();
    return;
  }

  const shadow = host.attachShadow({ mode: 'closed' });

  const styleEl = doc.createElement('style');
  styleEl.textContent = PICKER_STYLES;
  shadow.appendChild(styleEl);

  const hoverBox = doc.createElement('div');
  hoverBox.className = 'rfi-picker-hover';
  shadow.appendChild(hoverBox);

  const hud = doc.createElement('div');
  hud.className = 'rfi-picker-hud';
  hud.setAttribute('role', 'status');
  hud.setAttribute('aria-live', 'polite');

  const dot = doc.createElement('span');
  dot.className = 'rfi-picker-dot';
  dot.setAttribute('aria-hidden', 'true');

  const copy = doc.createElement('span');
  copy.className = 'rfi-picker-copy';
  const displayHost = hostname || 'this site';
  copy.appendChild(
    doc.createTextNode('Click any text box to always focus it on '),
  );
  const hostSpan = doc.createElement('span');
  hostSpan.className = 'rfi-picker-host';
  hostSpan.textContent = displayHost;
  copy.appendChild(hostSpan);

  const hint = doc.createElement('span');
  hint.className = 'rfi-picker-hint';
  hint.textContent = '\u00b7 Press Esc to cancel';

  const cancelBtn = doc.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'rfi-picker-cancel';
  cancelBtn.textContent = 'Cancel';

  hud.appendChild(dot);
  hud.appendChild(copy);
  hud.appendChild(hint);
  hud.appendChild(cancelBtn);
  shadow.appendChild(hud);

  doc.documentElement.appendChild(host);

  let hoveredElement: Element | null = null;
  let closed = false;
  let saving = false;

  const updateHoverBox = (target: Element | null) => {
    hoveredElement = target;
    if (!target || !target.isConnected) {
      hoverBox.style.display = 'none';
      return;
    }

    const rect = target.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      hoverBox.style.display = 'none';
      return;
    }

    hoverBox.style.display = 'block';
    hoverBox.style.left = `${Math.max(0, rect.left - 2)}px`;
    hoverBox.style.top = `${Math.max(0, rect.top - 2)}px`;
    hoverBox.style.width = `${rect.width + 4}px`;
    hoverBox.style.height = `${rect.height + 4}px`;
  };

  const cleanup = () => {
    if (closed) return;
    closed = true;
    doc.removeEventListener('mousemove', onMouseMove, true);
    doc.removeEventListener('pointerdown', onPointerDown, true);
    doc.removeEventListener('mousedown', onMouseDown, true);
    doc.removeEventListener('click', onClick, true);
    doc.removeEventListener('keydown', onKeyDown, true);
    win.removeEventListener('scroll', onViewportChange, true);
    win.removeEventListener('resize', onViewportChange, true);
    host.remove();
    if (activeSession === session) {
      activeSession = null;
    }
  };

  const cancel = () => {
    if (closed) return;
    cleanup();
    options.onCancel?.();
  };

  const isEventInsidePickerHost = (event: Event): boolean => {
    if (typeof event.composedPath === 'function') {
      return event.composedPath().includes(host);
    }
    return event.target === host;
  };

  const onMouseMove = (event: MouseEvent) => {
    if (closed || saving) return;
    if (isEventInsidePickerHost(event)) {
      updateHoverBox(null);
      return;
    }
    const target = findEligibleTarget(event, doc, win, host);
    updateHoverBox(target);
  };

  const onViewportChange = () => {
    if (closed) return;
    if (hoveredElement) {
      updateHoverBox(hoveredElement);
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    if (closed || isEventInsidePickerHost(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  };

  const onMouseDown = (event: MouseEvent) => {
    if (closed || isEventInsidePickerHost(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  };

  const onClick = async (event: MouseEvent) => {
    if (closed || saving) return;
    if (isEventInsidePickerHost(event)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    const target = findEligibleTarget(event, doc, win, host) ?? hoveredElement;
    if (!target) {
      copy.textContent = `That isn't a text box \u2014 click a search or text input on ${displayHost}`;
      return;
    }

    const selector = generateSelector(target, doc);
    if (!selector) {
      copy.textContent = 'Could not remember that box reliably \u2014 try another';
      return;
    }

    const matches = resolveSelectorAll(doc, selector);
    if (matches.length !== 1 || resolveSelector(doc, selector) !== target) {
      copy.textContent = 'Could not uniquely match that box \u2014 try another';
      return;
    }

    saving = true;
    try {
      await setHostOverride(hostname, selector);
    } catch {
      saving = false;
      copy.textContent = `Could not save pinned box for ${displayHost}`;
      return;
    }

    cleanup();

    try {
      (target as HTMLElement).focus({ preventScroll: true });
    } catch {
      // Ignore focus exceptions on exotic elements
    }

    const focused = isElementFocused(target, doc);
    if (focused && (options.highlightRing ?? true)) {
      showFocusHighlight(target, doc, win);
    }

    options.onPicked?.({ element: target, selector, focused });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (closed) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      cancel();
    }
  };

  cancelBtn.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    cancel();
  });

  doc.addEventListener('mousemove', onMouseMove, true);
  doc.addEventListener('pointerdown', onPointerDown, true);
  doc.addEventListener('mousedown', onMouseDown, true);
  doc.addEventListener('click', onClick, true);
  doc.addEventListener('keydown', onKeyDown, true);
  win.addEventListener('scroll', onViewportChange, true);
  win.addEventListener('resize', onViewportChange, true);

  const session: ActivePickerSession = { cancel };
  activeSession = session;
}
