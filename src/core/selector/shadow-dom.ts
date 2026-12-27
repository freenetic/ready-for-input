export function getDeepActiveElement(doc: Document): Element | null {
  let active: Element | null = doc.activeElement;
  let depth = 0;
  const maxDepth = 20;

  while (active && active.shadowRoot && depth < maxDepth) {
    const inner = active.shadowRoot.activeElement;
    if (!inner || inner === active) {
      break;
    }
    active = inner;
    depth += 1;
  }

  return active;
}

export function collectOpenShadowRoots(
  root: Document | ShadowRoot | Element,
  maxRoots = 500,
): ShadowRoot[] {
  const roots: ShadowRoot[] = [];
  const visited = new Set<ShadowRoot>();
  const queue: Array<Document | ShadowRoot | Element> = [root];

  while (queue.length > 0 && roots.length < maxRoots) {
    const current = queue.shift();
    if (!current) continue;

    if ('shadowRoot' in current && current.shadowRoot) {
      const sr = current.shadowRoot;
      if (!visited.has(sr)) {
        visited.add(sr);
        roots.push(sr);
        queue.push(sr);
      }
    }

    let children: NodeListOf<Element> | HTMLCollection;
    try {
      children = current.querySelectorAll('*');
    } catch {
      continue;
    }

    for (let i = 0; i < children.length; i += 1) {
      const el = children[i];
      if (!el) continue;
      if (el.shadowRoot && !visited.has(el.shadowRoot)) {
        visited.add(el.shadowRoot);
        roots.push(el.shadowRoot);
        queue.push(el.shadowRoot);
        if (roots.length >= maxRoots) {
          break;
        }
      }
    }
  }

  return roots;
}

export function querySelectorAllDeep(
  root: Document | ShadowRoot | Element,
  selector: string,
): Element[] {
  const results: Element[] = [];
  const seen = new Set<Element>();

  const queryInto = (container: Document | ShadowRoot | Element) => {
    try {
      const matches = container.querySelectorAll(selector);
      for (let i = 0; i < matches.length; i += 1) {
        const el = matches[i];
        if (el && !seen.has(el)) {
          seen.add(el);
          results.push(el);
        }
      }
    } catch {
      // Ignore invalid selector errors
    }
  };

  queryInto(root);

  const shadowRoots = collectOpenShadowRoots(root);
  for (const sr of shadowRoots) {
    queryInto(sr);
  }

  return results;
}
