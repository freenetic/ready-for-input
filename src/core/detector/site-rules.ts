import { isElementVisibleAndFocusable } from '../guards/visibility';
import { resolveSelectorAll } from '../selector/resolver';
import type { TargetCategory } from '../storage/types';
import type { SiteRule } from './types';

function exactOrSubdomain(domain: string): (host: string) => boolean {
  return (host: string) => host === domain || host.endsWith(`.${domain}`);
}

const AMAZON_HOST_REGEX = /^([a-z0-9-]+\.)*amazon\.[a-z.]{2,}$/;
const GOOGLE_HOST_REGEX = /^([a-z0-9-]+\.)*google\.[a-z.]{2,}$/;
const EBAY_HOST_REGEX = /^([a-z0-9-]+\.)*ebay\.[a-z.]{2,}$/;

export const BUNDLED_SITE_RULES: readonly SiteRule[] = [
  {
    id: 'amazon',
    hostMatches: (h) => AMAZON_HOST_REGEX.test(h),
    category: 'search',
    selectors: ['#twotabsearchtextbox', 'input[name="field-keywords"]'],
  },
  {
    id: 'youtube',
    hostMatches: exactOrSubdomain('youtube.com'),
    category: 'search',
    selectors: [
      'input[name="search_query"]',
      '#search-input input',
      '.ytSearchboxComponentInput',
    ],
  },
  {
    id: 'wikipedia',
    hostMatches: exactOrSubdomain('wikipedia.org'),
    category: 'search',
    selectors: ['#searchInput', 'input[name="search"]'],
  },
  {
    id: 'reddit',
    hostMatches: exactOrSubdomain('reddit.com'),
    category: 'search',
    selectors: [
      'faceplate-search-input >>> input',
      'reddit-search-large >>> faceplate-search-input >>> input',
      '#header-search-bar',
      'input[name="q"]',
    ],
  },
  {
    id: 'chatgpt',
    hostMatches: (h) =>
      exactOrSubdomain('chatgpt.com')(h) || h === 'chat.openai.com',
    category: 'prompt',
    selectors: [
      '#prompt-textarea',
      'div[contenteditable="true"]#prompt-textarea',
      'textarea[data-id="root"]',
    ],
  },
  {
    id: 'claude',
    hostMatches: exactOrSubdomain('claude.ai'),
    category: 'prompt',
    selectors: [
      'div.ProseMirror[contenteditable="true"]',
      '[contenteditable="true"][role="textbox"]',
    ],
  },
  {
    id: 'perplexity',
    hostMatches: exactOrSubdomain('perplexity.ai'),
    category: 'prompt',
    selectors: ['textarea[placeholder]', 'textarea'],
  },
  {
    id: 'ebay',
    hostMatches: (h) => EBAY_HOST_REGEX.test(h),
    category: 'search',
    selectors: ['#gh-ac', 'input[name="_nkw"]'],
  },
  {
    id: 'mdn',
    hostMatches: (h) => h === 'developer.mozilla.org',
    category: 'search',
    selectors: ['#top-nav-search-input', 'input[type="search"][name="q"]'],
  },
  {
    id: 'stackoverflow',
    hostMatches: exactOrSubdomain('stackoverflow.com'),
    category: 'search',
    selectors: ['input[name="q"]', '.s-input__search'],
  },
  {
    id: 'google',
    hostMatches: (h) =>
      GOOGLE_HOST_REGEX.test(h) && h !== 'docs.google.com',
    category: 'search',
    selectors: ['textarea[name="q"]', 'input[name="q"]'],
  },
  {
    id: 'bing',
    hostMatches: exactOrSubdomain('bing.com'),
    category: 'search',
    selectors: ['#sb_form_q', 'textarea[name="q"]', 'input[name="q"]'],
  },
  {
    id: 'duckduckgo',
    hostMatches: exactOrSubdomain('duckduckgo.com'),
    category: 'search',
    selectors: [
      '#searchbox_input',
      '#search_form_input_homepage',
      '#search_form_input',
      'input[name="q"]',
    ],
  },
  {
    id: 'walmart',
    hostMatches: exactOrSubdomain('walmart.com'),
    category: 'search',
    selectors: [
      'input[type="search"][name="q"]',
      'input[aria-label*="Search"]',
      'input[type="search"]',
    ],
  },
  {
    id: 'target',
    hostMatches: exactOrSubdomain('target.com'),
    category: 'search',
    selectors: [
      '#search',
      'input[data-test="@web/Search/SearchInput"]',
      'input[type="search"]',
    ],
  },
  {
    id: 'bestbuy',
    hostMatches: exactOrSubdomain('bestbuy.com'),
    category: 'search',
    selectors: ['#gh-search-input', 'input[type="search"]'],
  },
  {
    id: 'hackernews',
    hostMatches: (h) => h === 'news.ycombinator.com',
    category: 'search',
    selectors: ['input[name="q"]'],
  },
  {
    id: 'github',
    hostMatches: exactOrSubdomain('github.com'),
    category: 'search',
    selectors: [
      '#query-builder-test',
      'input[name="q"]',
      'input.header-search-input',
    ],
  },
  {
    id: 'npmjs',
    hostMatches: exactOrSubdomain('npmjs.com'),
    category: 'search',
    selectors: ['input[type="search"][name="q"]', 'input[name="q"]'],
  },
];

export interface SiteRuleMatch {
  ruleId: string;
  category: TargetCategory;
  element: Element;
}

export function findSiteRuleMatch(
  doc: Document,
  win: Window,
  hostname: string,
  allowedCategories?: ReadonlySet<TargetCategory>,
): SiteRuleMatch | null {
  const host = hostname.toLowerCase().replace(/\.+$/, '');
  if (!host) {
    return null;
  }

  for (const rule of BUNDLED_SITE_RULES) {
    if (!rule.hostMatches(host)) {
      continue;
    }
    if (allowedCategories && !allowedCategories.has(rule.category)) {
      continue;
    }

    for (const selector of rule.selectors) {
      const candidates = resolveSelectorAll(doc, selector);
      for (const el of candidates) {
        if (
          el.tagName === 'INPUT' &&
          (el as HTMLInputElement).type?.toLowerCase() === 'password'
        ) {
          continue;
        }
        if (
          isElementVisibleAndFocusable(el, doc, win, {
            minWidth: 40,
            minHeight: 16,
          })
        ) {
          return {
            ruleId: rule.id,
            category: rule.category,
            element: el,
          };
        }
      }
    }
  }

  return null;
}
