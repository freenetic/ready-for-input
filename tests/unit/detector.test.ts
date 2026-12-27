import { beforeEach, describe, expect, it } from 'vitest';
import {
  MIN_CONFIDENCE_THRESHOLD,
  classifyAndScoreCandidate,
  detectBestInput,
  getOverrideSelectorForHost,
  hasValidOverride,
  type DetectionLayer,
} from '../../src/core/detector';
import { DEFAULT_OVERRIDES, type CandidateCategory, type OverridesStore } from '../../src/core/storage';
import {
  assignDefaultVisibleRects,
  setElementRect,
  setupDomFixture,
} from './helpers/dom-fixture';

interface PositiveCase {
  name: string;
  hostname: string;
  html: string;
  setupShadow?: () => Element;
  expectedLayer: DetectionLayer;
  expectedCategory: CandidateCategory;
  expectedSelector?: string;
}

interface NegativeTrapCase {
  name: string;
  hostname: string;
  html: string;
  setupRects?: () => void;
}

function buildRedditShadowDom(): Element {
  const host = document.createElement('faceplate-search-input');
  document.querySelector('header')!.appendChild(host);
  const sr = host.attachShadow({ mode: 'open' });
  const input = document.createElement('input');
  input.type = 'search';
  input.placeholder = 'Search Reddit';
  sr.appendChild(input);
  assignDefaultVisibleRects(document);
  return input;
}

describe('3-layer detection engine & 30+ realistic page fixtures / traps', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  const positiveCases: PositiveCase[] = [
    {
      name: 'Amazon (#twotabsearchtextbox)',
      hostname: 'www.amazon.com',
      html: `<header><form role="search"><input id="twotabsearchtextbox" type="text" name="field-keywords" placeholder="Search Amazon" /></form></header>`,
      expectedLayer: 'site-rule',
      expectedCategory: 'search',
      expectedSelector: '#twotabsearchtextbox',
    },
    {
      name: 'YouTube Home (input[name="search_query"])',
      hostname: 'www.youtube.com',
      html: `<header><form><input name="search_query" type="text" placeholder="Search" /></form></header>`,
      expectedLayer: 'site-rule',
      expectedCategory: 'search',
      expectedSelector: 'input[name="search_query"]',
    },
    {
      name: 'YouTube Modern Searchbox (.ytSearchboxComponentInput)',
      hostname: 'www.youtube.com',
      html: `<header><input class="ytSearchboxComponentInput" type="text" placeholder="Search" /></header>`,
      expectedLayer: 'site-rule',
      expectedCategory: 'search',
      expectedSelector: '.ytSearchboxComponentInput',
    },
    {
      name: 'Wikipedia (#searchInput)',
      hostname: 'en.wikipedia.org',
      html: `<header><form><input id="searchInput" name="search" type="search" placeholder="Search Wikipedia" /></form></header>`,
      expectedLayer: 'site-rule',
      expectedCategory: 'search',
      expectedSelector: '#searchInput',
    },
    {
      name: 'Reddit Open Shadow DOM (faceplate-search-input >>> input)',
      hostname: 'www.reddit.com',
      html: `<header></header>`,
      setupShadow: buildRedditShadowDom,
      expectedLayer: 'site-rule',
      expectedCategory: 'search',
    },
    {
      name: 'ChatGPT (#prompt-textarea)',
      hostname: 'chatgpt.com',
      html: `<main><div id="prompt-textarea" contenteditable="true" role="textbox"></div></main>`,
      expectedLayer: 'site-rule',
      expectedCategory: 'prompt',
      expectedSelector: '#prompt-textarea',
    },
    {
      name: 'Claude (div.ProseMirror[contenteditable="true"])',
      hostname: 'claude.ai',
      html: `<main><div class="ProseMirror" contenteditable="true" aria-label="Write your prompt to Claude"></div></main>`,
      expectedLayer: 'site-rule',
      expectedCategory: 'prompt',
      expectedSelector: 'div.ProseMirror[contenteditable="true"]',
    },
    {
      name: 'Perplexity (textarea)',
      hostname: 'www.perplexity.ai',
      html: `<main><textarea placeholder="Ask anything..."></textarea></main>`,
      expectedLayer: 'site-rule',
      expectedCategory: 'prompt',
      expectedSelector: 'textarea',
    },
    {
      name: 'eBay (#gh-ac)',
      hostname: 'www.ebay.com',
      html: `<header><input id="gh-ac" type="text" name="_nkw" placeholder="Search for anything" /></header>`,
      expectedLayer: 'site-rule',
      expectedCategory: 'search',
      expectedSelector: '#gh-ac',
    },
    {
      name: 'MDN (#top-nav-search-input)',
      hostname: 'developer.mozilla.org',
      html: `<header><input id="top-nav-search-input" type="search" name="q" /></header>`,
      expectedLayer: 'site-rule',
      expectedCategory: 'search',
      expectedSelector: '#top-nav-search-input',
    },
    {
      name: 'Stack Overflow (input[name="q"])',
      hostname: 'stackoverflow.com',
      html: `<header><form><input name="q" type="text" class="s-input__search" placeholder="Search..." /></form></header>`,
      expectedLayer: 'site-rule',
      expectedCategory: 'search',
      expectedSelector: 'input[name="q"]',
    },
    {
      name: 'Google (textarea[name="q"])',
      hostname: 'www.google.com',
      html: `<main><form><textarea name="q" title="Search"></textarea></form></main>`,
      expectedLayer: 'site-rule',
      expectedCategory: 'search',
      expectedSelector: 'textarea[name="q"]',
    },
    {
      name: 'Bing (#sb_form_q)',
      hostname: 'www.bing.com',
      html: `<main><form><input id="sb_form_q" name="q" type="search" /></form></main>`,
      expectedLayer: 'site-rule',
      expectedCategory: 'search',
      expectedSelector: '#sb_form_q',
    },
    {
      name: 'DuckDuckGo (#searchbox_input)',
      hostname: 'duckduckgo.com',
      html: `<main><form><input id="searchbox_input" name="q" type="text" /></form></main>`,
      expectedLayer: 'site-rule',
      expectedCategory: 'search',
      expectedSelector: '#searchbox_input',
    },
    {
      name: 'Walmart (input[type="search"][name="q"])',
      hostname: 'www.walmart.com',
      html: `<header><input type="search" name="q" aria-label="Search Walmart" /></header>`,
      expectedLayer: 'site-rule',
      expectedCategory: 'search',
      expectedSelector: 'input[type="search"][name="q"]',
    },
    {
      name: 'Target (#search)',
      hostname: 'www.target.com',
      html: `<header><input id="search" type="search" data-test="@web/Search/SearchInput" /></header>`,
      expectedLayer: 'site-rule',
      expectedCategory: 'search',
      expectedSelector: '#search',
    },
    {
      name: 'Best Buy (#gh-search-input)',
      hostname: 'www.bestbuy.com',
      html: `<header><input id="gh-search-input" type="search" /></header>`,
      expectedLayer: 'site-rule',
      expectedCategory: 'search',
      expectedSelector: '#gh-search-input',
    },
    {
      name: 'Hacker News (input[name="q"])',
      hostname: 'news.ycombinator.com',
      html: `<footer><form>Search: <input name="q" type="text" /></form></footer>`,
      expectedLayer: 'site-rule',
      expectedCategory: 'search',
      expectedSelector: 'input[name="q"]',
    },
    {
      name: 'GitHub (#query-builder-test)',
      hostname: 'github.com',
      html: `<header><input id="query-builder-test" name="q" type="text" /></header>`,
      expectedLayer: 'site-rule',
      expectedCategory: 'search',
      expectedSelector: '#query-builder-test',
    },
    {
      name: 'npmjs.com (input[type="search"][name="q"])',
      hostname: 'www.npmjs.com',
      html: `<header><input type="search" name="q" placeholder="Search packages" /></header>`,
      expectedLayer: 'site-rule',
      expectedCategory: 'search',
      expectedSelector: 'input[type="search"][name="q"]',
    },
    {
      name: 'Layer 2 miss falls through to Layer 3 heuristic',
      hostname: 'www.amazon.com',
      html: `<header><search><input id="redesigned-store-search" type="search" placeholder="Search catalog" /></search></header>`,
      expectedLayer: 'heuristic',
      expectedCategory: 'search',
      expectedSelector: '#redesigned-store-search',
    },
    {
      name: 'Generic blog/docs search (Layer 3 heuristic)',
      hostname: 'docs.myframework.dev',
      html: `<header><form role="search"><input id="docs-search" type="search" placeholder="Search documentation" /><button type="submit">Go</button></form></header>`,
      expectedLayer: 'heuristic',
      expectedCategory: 'search',
      expectedSelector: '#docs-search',
    },
    {
      name: 'Filter table input (category: filter)',
      hostname: 'console.internal.example',
      html: `<main><div class="toolbar"><input id="table-filter" type="text" aria-label="Filter items" placeholder="Filter by name..." /></div></main>`,
      expectedLayer: 'heuristic',
      expectedCategory: 'filter',
      expectedSelector: '#table-filter',
    },
    {
      name: 'Generic AI prompt textarea (category: prompt)',
      hostname: 'ai.workspace.example',
      html: `<main><textarea id="ai-box" placeholder="Ask anything about your workspace..."></textarea><button type="submit">Send</button></main>`,
      expectedLayer: 'heuristic',
      expectedCategory: 'prompt',
      expectedSelector: '#ai-box',
    },
    {
      name: 'Non-English search: Spanish "Buscar..."',
      hostname: 'tienda.ejemplo.es',
      html: `<header><form><input id="buscador" type="text" placeholder="Buscar productos..." /><button type="submit">Buscar</button></form></header>`,
      expectedLayer: 'heuristic',
      expectedCategory: 'search',
      expectedSelector: '#buscador',
    },
    {
      name: 'Non-English search: Japanese aria-label="検索"',
      hostname: 'example.jp',
      html: `<header><form><input id="jp-q" type="text" aria-label="検索" /><button type="submit">検索</button></form></header>`,
      expectedLayer: 'heuristic',
      expectedCategory: 'search',
      expectedSelector: '#jp-q',
    },
    {
      name: 'Non-English search: French "Rechercher..."',
      hostname: 'exemple.fr',
      html: `<header><form><input id="fr-q" type="text" placeholder="Rechercher..." /><button type="submit">OK</button></form></header>`,
      expectedLayer: 'heuristic',
      expectedCategory: 'search',
      expectedSelector: '#fr-q',
    },
    {
      name: '"Search by PIN" with explicit search context is NOT disqualified',
      hostname: 'parts.example.com',
      html: `<main><form role="search"><input id="pin-search" type="search" placeholder="Search by PIN" /><button type="submit">Search</button></form></main>`,
      expectedLayer: 'heuristic',
      expectedCategory: 'search',
      expectedSelector: '#pin-search',
    },
  ];

  it.each(positiveCases)('positive fixture: $name', (tc) => {
    const { doc, win } = setupDomFixture({ html: tc.html });
    const shadowTarget = tc.setupShadow?.();

    const result = detectBestInput({
      doc,
      win,
      hostname: tc.hostname,
      overrides: DEFAULT_OVERRIDES,
    });

    expect(result.matched).toBe(true);
    expect(result.layer).toBe(tc.expectedLayer);
    expect(result.category).toBe(tc.expectedCategory);
    if (shadowTarget) {
      expect(result.element).toBe(shadowTarget);
    } else if (tc.expectedSelector) {
      expect(result.element).toBe(doc.querySelector(tc.expectedSelector));
    }
  });

  describe('Layer 1 custom overrides & hydration pending behavior', () => {
    it('prioritizes Layer 1 custom override over Layer 2 site-rule & Layer 3 heuristic', () => {
      const { doc, win } = setupDomFixture({
        html: `
          <header><input id="twotabsearchtextbox" type="search" placeholder="Search Amazon" /></header>
          <main><input id="custom-filter" type="text" placeholder="Filter orders" /></main>
        `,
      });
      const overrides: OverridesStore = {
        schemaVersion: 1,
        selectors: { 'www.amazon.com': '#custom-filter' },
      };

      expect(hasValidOverride('WWW.Amazon.COM', overrides)).toBe(true);
      expect(getOverrideSelectorForHost('www.amazon.com', overrides)).toBe(
        '#custom-filter',
      );

      const res = detectBestInput({
        doc,
        win,
        hostname: 'www.amazon.com',
        overrides,
      });
      expect(res.matched).toBe(true);
      expect(res.layer).toBe('override');
      expect(res.score).toBe(1000);
      expect(res.element).toBe(doc.getElementById('custom-filter'));
    });

    it('returns pendingOverride: true while waitForOverride is set and override is not yet mounted', () => {
      const { doc, win } = setupDomFixture({
        html: `<header><input id="fallback-search" type="search" placeholder="Search" /></header>`,
      });
      const overrides: OverridesStore = {
        schemaVersion: 1,
        selectors: { 'app.example.com': '#late-mounted-box' },
      };

      const pending = detectBestInput({
        doc,
        win,
        hostname: 'app.example.com',
        overrides,
        waitForOverride: true,
      });
      expect(pending.matched).toBe(false);
      expect(pending.pendingOverride).toBe(true);

      // Once hydration window expires (waitForOverride: false), falls through cleanly
      const fallback = detectBestInput({
        doc,
        win,
        hostname: 'app.example.com',
        overrides,
        waitForOverride: false,
      });
      expect(fallback.matched).toBe(true);
      expect(fallback.layer).toBe('heuristic');
      expect(fallback.element).toBe(doc.getElementById('fallback-search'));
    });
  });

  const negativeTraps: NegativeTrapCase[] = [
    {
      name: 'Login form (username + password)',
      hostname: 'auth.example.com',
      html: `
        <main>
          <form action="/login">
            <label for="user">Username or Email</label>
            <input id="user" type="text" name="username" autocomplete="username" />
            <input id="pass" type="password" name="password" autocomplete="current-password" />
            <button type="submit">Sign in</button>
          </form>
        </main>
      `,
    },
    {
      name: '2FA / OTP verification code input',
      hostname: 'verify.example.com',
      html: `
        <main>
          <form>
            <label for="otp">Verification code</label>
            <input id="otp" type="text" autocomplete="one-time-code" placeholder="Enter 6-digit OTP" />
            <button type="submit">Verify</button>
          </form>
        </main>
      `,
    },
    {
      name: 'Checkout / credit card / CVV form',
      hostname: 'shop.example.com',
      html: `
        <main>
          <form action="/checkout">
            <input id="card" type="text" autocomplete="cc-number" placeholder="Card number" />
            <input id="cvv" type="text" name="cvv" placeholder="CVV" />
            <input id="promo" type="text" name="promo_code" placeholder="Promo code" />
            <button type="submit">Pay now</button>
          </form>
        </main>
      `,
    },
    {
      name: 'Newsletter footer email & text subscribe input',
      hostname: 'blog.example.com',
      html: `
        <footer>
          <form>
            <input id="nl-email" type="email" placeholder="Subscribe to our newsletter" />
            <input id="nl-text" type="text" name="mailing_list" placeholder="Enter your email for updates" />
            <button type="submit">Subscribe</button>
          </form>
        </footer>
      `,
    },
    {
      name: 'Comment / reply textarea',
      hostname: 'forum.example.com',
      html: `
        <main>
          <form>
            <textarea id="comment-box" name="comment" placeholder="Leave a reply..."></textarea>
            <button type="submit">Post comment</button>
          </form>
        </main>
      `,
    },
    {
      name: 'Bare "Your message" contact textarea (must NOT be treated as AI prompt)',
      hostname: 'agency.example.com',
      html: `
        <main>
          <form action="/contact">
            <input type="text" name="name" placeholder="Your name" />
            <textarea id="contact-msg" name="message" placeholder="Your message"></textarea>
            <button type="submit">Send</button>
          </form>
        </main>
      `,
    },
    {
      name: 'Collapsed icon-only header search button (no visible input)',
      hostname: 'minimal.example.com',
      html: `
        <header>
          <button id="open-search" type="button" aria-label="Search">🔍</button>
        </header>
      `,
    },
    {
      name: 'Hidden / sr-only / inert / aria-hidden search inputs',
      hostname: 'hidden.example.com',
      html: `
        <header>
          <input id="s1" type="search" style="display: none" placeholder="Search" />
          <input id="s2" type="search" class="sr-only" placeholder="Search" />
          <input id="s3" type="search" inert placeholder="Search" />
          <input id="s4" type="search" aria-hidden="true" placeholder="Search" />
        </header>
      `,
      setupRects: () => {
        setElementRect(document.getElementById('s1')!, { left: 10, top: 10, width: 200, height: 32 });
        setElementRect(document.getElementById('s2')!, { left: 0, top: 0, width: 1, height: 1 });
        setElementRect(document.getElementById('s3')!, { left: 10, top: 10, width: 200, height: 32 });
        setElementRect(document.getElementById('s4')!, { left: 10, top: 10, width: 200, height: 32 });
      },
    },
    {
      name: 'Low-confidence generic form below MIN_CONFIDENCE_THRESHOLD',
      hostname: 'profile.example.com',
      html: `
        <main>
          <form>
            <input id="city" type="text" name="city" placeholder="City" />
            <input id="zip" type="text" name="postal" placeholder="Postal code" />
          </form>
        </main>
      `,
    },
    {
      name: 'Non-editable [contenteditable="false"] with tabindex="0" and search aria-label',
      hostname: 'docs.example.com',
      html: `
        <header>
          <div id="fake-search" contenteditable="false" tabindex="0" aria-label="Search docs">Search</div>
        </header>
      `,
    },
  ];

  it.each(negativeTraps)('negative trap (no focus stealing): $name', (tc) => {
    const { doc, win } = setupDomFixture({ html: tc.html });
    tc.setupRects?.();

    const result = detectBestInput({
      doc,
      win,
      hostname: tc.hostname,
      overrides: DEFAULT_OVERRIDES,
    });

    expect(result.matched).toBe(false);
    expect(result.element).toBeNull();
  });

  it('verifies candidate disqualification categories and MIN_CONFIDENCE_THRESHOLD directly', () => {
    const { doc, win } = setupDomFixture({
      html: `
        <form id="login"><input id="u" type="text" name="user" /><input id="p" type="password" /></form>
        <input id="cvv" type="text" name="cvv" />
        <input id="nl" type="text" placeholder="Join our newsletter" />
        <textarea id="msg" placeholder="Your message"></textarea>
        <input id="plain" type="text" placeholder="City" />
      `,
    });

    expect(classifyAndScoreCandidate(doc.getElementById('u')!, doc, win).category).toBe('auth');
    expect(classifyAndScoreCandidate(doc.getElementById('cvv')!, doc, win).category).toBe('payment');
    expect(classifyAndScoreCandidate(doc.getElementById('nl')!, doc, win).category).toBe('newsletter');
    expect(classifyAndScoreCandidate(doc.getElementById('msg')!, doc, win).category).toBe('comment');

    const generic = classifyAndScoreCandidate(doc.getElementById('plain')!, doc, win);
    expect(generic.category).toBe('generic');
    expect(generic.score).toBeLessThan(MIN_CONFIDENCE_THRESHOLD);
  });
});
