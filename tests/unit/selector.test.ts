import { beforeEach, describe, expect, it } from 'vitest';
import {
  MAX_SELECTOR_LENGTH,
  MAX_SELECTOR_SEGMENTS,
  collectOpenShadowRoots,
  generateSelector,
  getDeepActiveElement,
  querySelectorAllDeep,
  resolveSelector,
  resolveSelectorAll,
  splitSelectorSegments,
  validateSelector,
} from '../../src/core/selector';

describe('selector generator, resolver & shadow DOM utilities', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  describe('CSS selector generation & escaping', () => {
    it('generates #id selector and uses CSS.escape() on special characters/colons', () => {
      document.body.innerHTML = `
        <header>
          <input id="search:main.box[0]" type="search" />
        </header>
      `;
      const input = document.querySelector('input')!;
      const selector = generateSelector(input, document);

      expect(selector).toBeTruthy();
      expect(selector!.startsWith('#')).toBe(true);
      expect(selector).toContain('\\:');
      expect(resolveSelector(document, selector!)).toBe(input);
      expect(resolveSelectorAll(document, selector!)).toEqual([input]);
    });

    it.each([
      ':r0:',
      ':r1a:',
      'radix-123',
      'headlessui-combobox-input-1',
      'mui-5',
      'ember42',
      'react-aria-99',
    ])(
      'avoids unstable auto-generated id "%s" when stable attributes or path exist',
      (unstableId) => {
        document.body.innerHTML = `
          <div class="search-shell">
            <input id="${unstableId}" name="query" data-testid="global-search" type="search" />
          </div>
        `;
        const input = document.querySelector('input')!;
        const selector = generateSelector(input, document);

        expect(selector).toBeTruthy();
        expect(selector).not.toContain(unstableId.replace(/:/g, '\\:'));
        expect(selector).not.toContain(unstableId);
        expect(resolveSelector(document, selector!)).toBe(input);
      },
    );

    it('falls back to structural nth-of-type path when no ID or unique attributes exist', () => {
      document.body.innerHTML = `
        <main id="app-shell">
          <form>
            <input type="text" />
            <input type="text" />
          </form>
        </main>
      `;
      const inputs = document.querySelectorAll('input');
      const second = inputs[1]!;
      const selector = generateSelector(second, document);

      expect(selector).toBeTruthy();
      expect(selector).toContain(':nth-of-type(2)');
      expect(resolveSelectorAll(document, selector!)).toEqual([second]);
    });
  });

  describe('open Shadow DOM >>> generation, resolution & deep helpers', () => {
    it('generates and resolves >>> selectors across multi-level nested open shadow roots', () => {
      const outerHost = document.createElement('reddit-search-large');
      outerHost.id = 'reddit-search';
      document.body.appendChild(outerHost);

      const outerShadow = outerHost.attachShadow({ mode: 'open' });
      const innerHost = document.createElement('faceplate-search-input');
      outerShadow.appendChild(innerHost);

      const innerShadow = innerHost.attachShadow({ mode: 'open' });
      const deepHost = document.createElement('rfi-inner-field');
      innerShadow.appendChild(deepHost);

      const deepShadow = deepHost.attachShadow({ mode: 'open' });
      const input = document.createElement('input');
      input.setAttribute('type', 'search');
      input.setAttribute('aria-label', 'Search Reddit');
      deepShadow.appendChild(input);

      const generated = generateSelector(input, document);
      expect(generated).toBeTruthy();
      expect(generated).toContain('>>>');
      expect(generated!.split('>>>')).toHaveLength(4);
      expect(resolveSelector(document, generated!)).toBe(input);
      expect(resolveSelectorAll(document, generated!)).toEqual([input]);

      // Also verify direct manual >>> chain with spaces/newlines
      expect(
        resolveSelector(
          document,
          'reddit-search-large >>> faceplate-search-input >>> rfi-inner-field >>> input[type="search"]',
        ),
      ).toBe(input);
    });

    it('returns null from generateSelector for elements inside closed shadow DOM', () => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const closed = host.attachShadow({ mode: 'closed' });
      const input = document.createElement('input');
      closed.appendChild(input);

      expect(generateSelector(input, document)).toBeNull();
    });

    it('collects open shadow roots, queries deeply, and tracks getDeepActiveElement', () => {
      const host = document.createElement('search-shell');
      document.body.appendChild(host);
      const sr1 = host.attachShadow({ mode: 'open' });

      const nested = document.createElement('search-input');
      sr1.appendChild(nested);
      const sr2 = nested.attachShadow({ mode: 'open' });

      const input = document.createElement('input');
      input.type = 'search';
      sr2.appendChild(input);

      expect(collectOpenShadowRoots(document)).toHaveLength(2);
      expect(querySelectorAllDeep(document, 'input')).toEqual([input]);

      input.focus();
      expect(getDeepActiveElement(document)).toBe(input);
    });
  });

  describe('validation, bounds & malformed CSS safety', () => {
    it('keeps >>> inside quoted attribute strings intact when splitting segments', () => {
      const sel = 'input[placeholder="Go >>> Search"]';
      expect(splitSelectorSegments(sel)).toEqual([sel]);
      expect(validateSelector(sel)).toEqual({ valid: true });
    });

    it('rejects selectors > 512 chars, > 10 segments, empty segments, and malformed CSS without throwing', () => {
      const tooLong = `input#${'a'.repeat(MAX_SELECTOR_LENGTH)}`;
      expect(tooLong.length).toBeGreaterThan(MAX_SELECTOR_LENGTH);
      expect(validateSelector(tooLong).valid).toBe(false);
      expect(resolveSelector(document, tooLong)).toBeNull();

      const tooManySegments = Array.from(
        { length: MAX_SELECTOR_SEGMENTS + 1 },
        (_, i) => `div.s${i}`,
      ).join(' >>> ');
      expect(validateSelector(tooManySegments).valid).toBe(false);
      expect(resolveSelector(document, tooManySegments)).toBeNull();

      const maxAllowedSegments = Array.from(
        { length: MAX_SELECTOR_SEGMENTS },
        (_, i) => `div.s${i}`,
      ).join(' >>> ');
      expect(validateSelector(maxAllowedSegments).valid).toBe(true);

      const invalidCases = [
        '',
        '   ',
        'div >>> ',
        ' >>> input',
        'div >>>  >>> input',
        'input[unclosed',
        'div:not(.ok',
        'input[placeholder="unterminated]',
        '##double-hash',
        'div >',
        '> div',
      ];

      for (const bad of invalidCases) {
        expect(() => validateSelector(bad)).not.toThrow();
        expect(validateSelector(bad).valid).toBe(false);
        expect(() => resolveSelector(document, bad)).not.toThrow();
        expect(resolveSelector(document, bad)).toBeNull();
        expect(resolveSelectorAll(document, bad)).toEqual([]);
      }
    });
  });
});
