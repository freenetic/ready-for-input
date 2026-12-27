const HIGHLIGHT_DURATION_MS = 620;
const RING_PADDING_PX = 3;

const HIGHLIGHT_STYLES = `
:host {
  all: initial;
  position: fixed;
  inset: 0;
  z-index: 2147483646;
  pointer-events: none;
}

.rfi-ring {
  position: fixed;
  box-sizing: border-box;
  pointer-events: none;
  border: 2px solid #4f46e5;
  box-shadow:
    0 0 0 3px rgba(79, 70, 229, 0.22),
    0 4px 14px rgba(79, 70, 229, 0.16);
  opacity: 0;
  transform-origin: center;
  animation: rfi-focus-pulse 600ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
}

@media (prefers-color-scheme: dark) {
  .rfi-ring {
    border-color: #818cf8;
    box-shadow:
      0 0 0 3px rgba(129, 140, 248, 0.28),
      0 4px 16px rgba(99, 102, 241, 0.22);
  }
}

@keyframes rfi-focus-pulse {
  0% {
    opacity: 0;
    transform: scale(0.985);
  }
  20% {
    opacity: 1;
    transform: scale(1.012);
  }
  55% {
    opacity: 0.92;
    transform: scale(1);
  }
  100% {
    opacity: 0;
    transform: scale(1.015);
  }
}

@media (prefers-reduced-motion: reduce) {
  .rfi-ring {
    animation: rfi-focus-fade 600ms ease-out forwards;
  }

  @keyframes rfi-focus-fade {
    0% {
      opacity: 0.95;
    }
    70% {
      opacity: 0.85;
    }
    100% {
      opacity: 0;
    }
  }
}
`;

let activeCleanup: (() => void) | null = null;

export function clearFocusHighlight(): void {
  if (activeCleanup) {
    const cleanup = activeCleanup;
    activeCleanup = null;
    cleanup();
  }
}

export function showFocusHighlight(
  target: Element,
  doc: Document = document,
  win: Window = window,
): void {
  clearFocusHighlight();

  if (!target || !target.isConnected || !doc.documentElement) {
    return;
  }

  const rect = target.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return;
  }

  const host = doc.createElement('div');
  host.setAttribute('data-rfi-highlight', 'true');
  host.setAttribute('aria-hidden', 'true');

  if (typeof host.attachShadow !== 'function') {
    return;
  }

  const shadow = host.attachShadow({ mode: 'closed' });

  const styleEl = doc.createElement('style');
  styleEl.textContent = HIGHLIGHT_STYLES;
  shadow.appendChild(styleEl);

  const ringEl = doc.createElement('div');
  ringEl.className = 'rfi-ring';

  const vw = win.innerWidth || doc.documentElement.clientWidth || 1280;
  const vh = win.innerHeight || doc.documentElement.clientHeight || 800;

  const left = Math.max(0, rect.left - RING_PADDING_PX);
  const top = Math.max(0, rect.top - RING_PADDING_PX);
  const right = Math.min(vw, rect.right + RING_PADDING_PX);
  const bottom = Math.min(vh, rect.bottom + RING_PADDING_PX);
  const width = Math.max(0, right - left);
  const height = Math.max(0, bottom - top);

  if (width <= 0 || height <= 0) {
    return;
  }

  let borderRadius = '8px';
  try {
    const computedRadius = win.getComputedStyle(target).borderRadius;
    if (computedRadius && computedRadius !== '0px') {
      borderRadius = computedRadius;
    }
  } catch {
    // Keep default borderRadius
  }

  ringEl.style.left = `${left}px`;
  ringEl.style.top = `${top}px`;
  ringEl.style.width = `${width}px`;
  ringEl.style.height = `${height}px`;
  ringEl.style.borderRadius = borderRadius;

  shadow.appendChild(ringEl);
  doc.documentElement.appendChild(host);

  let removed = false;
  const remove = () => {
    if (removed) return;
    removed = true;
    win.clearTimeout(timerId);
    host.remove();
    if (activeCleanup === remove) {
      activeCleanup = null;
    }
  };

  const timerId = win.setTimeout(remove, HIGHLIGHT_DURATION_MS);
  activeCleanup = remove;
}
