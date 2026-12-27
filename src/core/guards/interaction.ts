export class InteractionTracker {
  private readonly win: Window;
  private readonly doc: Document;
  private readonly scrollThreshold: number;
  private interacted = false;
  private attached = false;
  private readonly listeners: Set<() => void> = new Set();

  private readonly onDirectInteraction = () => {
    this.markInteracted();
  };

  private readonly onScroll = () => {
    const scrollY =
      this.win.scrollY ||
      this.doc.documentElement?.scrollTop ||
      this.doc.body?.scrollTop ||
      0;
    if (scrollY > this.scrollThreshold) {
      this.markInteracted();
    }
  };

  constructor(win: Window, doc: Document, scrollThreshold = 40) {
    this.win = win;
    this.doc = doc;
    this.scrollThreshold = scrollThreshold;
  }

  attach(): void {
    if (this.attached) return;
    this.attached = true;

    this.doc.addEventListener('keydown', this.onDirectInteraction, {
      capture: true,
      passive: true,
    });
    this.doc.addEventListener('mousedown', this.onDirectInteraction, {
      capture: true,
      passive: true,
    });
    this.doc.addEventListener('pointerdown', this.onDirectInteraction, {
      capture: true,
      passive: true,
    });
    this.doc.addEventListener('touchstart', this.onDirectInteraction, {
      capture: true,
      passive: true,
    });
    this.win.addEventListener('scroll', this.onScroll, {
      capture: true,
      passive: true,
    });
  }

  detach(): void {
    if (!this.attached) return;
    this.attached = false;

    this.doc.removeEventListener('keydown', this.onDirectInteraction, {
      capture: true,
    });
    this.doc.removeEventListener('mousedown', this.onDirectInteraction, {
      capture: true,
    });
    this.doc.removeEventListener('pointerdown', this.onDirectInteraction, {
      capture: true,
    });
    this.doc.removeEventListener('touchstart', this.onDirectInteraction, {
      capture: true,
    });
    this.win.removeEventListener('scroll', this.onScroll, {
      capture: true,
    });
  }

  markInteracted(): void {
    if (this.interacted) return;
    this.interacted = true;
    for (const cb of this.listeners) {
      try {
        cb();
      } catch {
        // Ignore subscriber error
      }
    }
  }

  hasInteracted(): boolean {
    if (this.interacted) {
      return true;
    }
    const scrollY =
      this.win.scrollY ||
      this.doc.documentElement?.scrollTop ||
      this.doc.body?.scrollTop ||
      0;
    if (scrollY > this.scrollThreshold) {
      this.interacted = true;
      return true;
    }
    return false;
  }

  reset(): void {
    this.interacted = false;
  }

  onInteract(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }
}
