export const MAX_SELECTOR_LENGTH = 512;
export const MAX_SELECTOR_SEGMENTS = 10;

export interface SelectorValidationResult {
  valid: boolean;
  reason?: string;
}

export function splitSelectorSegments(selector: string): string[] {
  const segments: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let bracketDepth = 0;
  let parenDepth = 0;

  for (let i = 0; i < selector.length; i += 1) {
    const ch = selector[i];
    if (ch === undefined) continue;

    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }

    if (ch === '\\') {
      current += ch;
      escaped = true;
      continue;
    }

    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      current += ch;
      continue;
    }

    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      current += ch;
      continue;
    }

    if (!inSingle && !inDouble) {
      if (ch === '[') bracketDepth += 1;
      else if (ch === ']' && bracketDepth > 0) bracketDepth -= 1;
      else if (ch === '(') parenDepth += 1;
      else if (ch === ')' && parenDepth > 0) parenDepth -= 1;

      if (
        bracketDepth === 0 &&
        parenDepth === 0 &&
        selector.slice(i, i + 3) === '>>>'
      ) {
        segments.push(current.trim());
        current = '';
        i += 2;
        continue;
      }
    }

    current += ch;
  }

  segments.push(current.trim());
  return segments;
}

function hasBalancedDelimiters(segment: string): boolean {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let brackets = 0;
  let parens = 0;

  for (let i = 0; i < segment.length; i += 1) {
    const ch = segment[i];
    if (ch === undefined) continue;

    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
    } else if (!inSingle && !inDouble) {
      if (ch === '[') brackets += 1;
      else if (ch === ']') {
        brackets -= 1;
        if (brackets < 0) return false;
      } else if (ch === '(') parens += 1;
      else if (ch === ')') {
        parens -= 1;
        if (parens < 0) return false;
      }
    }
  }

  return !escaped && !inSingle && !inDouble && brackets === 0 && parens === 0;
}

function isValidCssSegment(segment: string): boolean {
  if (!segment || !hasBalancedDelimiters(segment)) {
    return false;
  }

  // Validate syntax against an isolated DocumentFragment when DOM is available.
  if (
    typeof document !== 'undefined' &&
    typeof document.createDocumentFragment === 'function'
  ) {
    try {
      document.createDocumentFragment().querySelector(segment);
      return true;
    } catch {
      return false;
    }
  }

  // Non-DOM fallback (e.g. MV3 Service Worker): reject obvious syntax errors.
  if (/^[>+~,]/.test(segment) || /[>+~,]$/.test(segment)) {
    return false;
  }
  return true;
}

export function validateSelector(selector: string): SelectorValidationResult {
  if (typeof selector !== 'string') {
    return { valid: false, reason: 'Selector must be text.' };
  }

  const trimmed = selector.trim();
  if (trimmed.length === 0) {
    return { valid: false, reason: 'Selector cannot be empty.' };
  }

  if (trimmed.length > MAX_SELECTOR_LENGTH) {
    return {
      valid: false,
      reason: `Selector is too long (maximum ${MAX_SELECTOR_LENGTH} characters).`,
    };
  }

  const segments = splitSelectorSegments(trimmed);
  if (segments.length > MAX_SELECTOR_SEGMENTS) {
    return {
      valid: false,
      reason: `Selector has too many nested >>> parts (maximum ${MAX_SELECTOR_SEGMENTS}).`,
    };
  }

  for (const seg of segments) {
    if (seg.length === 0) {
      return {
        valid: false,
        reason: 'Selector cannot contain an empty >>> segment.',
      };
    }
    if (!isValidCssSegment(seg)) {
      return {
        valid: false,
        reason: 'Selector syntax is not valid CSS.',
      };
    }
  }

  return { valid: true };
}

export function resolveSelectorAll(doc: Document, selector: string): Element[] {
  const validation = validateSelector(selector);
  if (!validation.valid) {
    return [];
  }

  const segments = splitSelectorSegments(selector.trim());
  let currentRoots: Array<Document | ShadowRoot> = [doc];

  for (let i = 0; i < segments.length - 1; i += 1) {
    const seg = segments[i];
    if (!seg) return [];
    const nextRoots: ShadowRoot[] = [];
    const seenRoots = new Set<ShadowRoot>();

    for (const root of currentRoots) {
      try {
        const hosts = root.querySelectorAll(seg);
        for (let j = 0; j < hosts.length; j += 1) {
          const host = hosts[j];
          if (host?.shadowRoot && !seenRoots.has(host.shadowRoot)) {
            seenRoots.add(host.shadowRoot);
            nextRoots.push(host.shadowRoot);
          }
        }
      } catch {
        return [];
      }
    }

    if (nextRoots.length === 0) {
      return [];
    }
    currentRoots = nextRoots;
  }

  const finalSeg = segments[segments.length - 1];
  if (!finalSeg) {
    return [];
  }

  const results: Element[] = [];
  const seenElements = new Set<Element>();

  for (const root of currentRoots) {
    try {
      const matches = root.querySelectorAll(finalSeg);
      for (let i = 0; i < matches.length; i += 1) {
        const match = matches[i];
        if (match && !seenElements.has(match)) {
          seenElements.add(match);
          results.push(match);
        }
      }
    } catch {
      return [];
    }
  }

  return results;
}

export function resolveSelector(
  doc: Document,
  selector: string,
): Element | null {
  const all = resolveSelectorAll(doc, selector);
  return all[0] ?? null;
}
