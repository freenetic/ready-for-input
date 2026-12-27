# Chrome Web Store Listing — Ready for Input

Ready-to-submit store listing copy, single-purpose statement, and Manifest V3 permission justifications for Ready for Input v1.

---

## Store Metadata

- **Extension Name:** Ready for Input — Auto-Focus Search & Inputs *(manifest display name: `Ready for Input`)*
- **Category:** Productivity
- **Pricing:** Free
- **Short Description (max 132 chars):**
  > Automatically focuses the primary text box on page load so you can type or dictate right away.

---

## Detailed Description

Stop reaching for the mouse every time a page loads. Ready for Input automatically puts your cursor in the main search bar, filter box, or AI prompt box as soon as a page opens—so you can type or dictate immediately.

Whether you open a store, documentation site, search engine, or AI assistant, Ready for Input finds the right input cleanly and stays out of your way everywhere else.

### What Ready for Input Does

- **Start right away:** Moves keyboard focus straight to the primary search, filter, or AI prompt box when you first open a site in a tab—ready for typing or voice dictation without scrolling the page.
- **Stays out of your way as you browse:** Focuses once on initial site entry by default so clicking through search results or product pages never steals focus (configurable in Settings to *First page per site*, *First page per tab only*, or *Every page load*).
- **Works on modern dynamic websites:** Waits briefly for slow-loading inputs to appear, reaches inside embedded page components, and optionally re-focuses on single-page app navigations in *Every page load* mode.
- **Press `Esc` to step back:** Need page-level keyboard shortcuts instead? Press `Escape` to leave the box cleanly.
- **Jump back anytime:** Press `Alt+Shift+S` (customizable in browser shortcuts) to focus the best search or prompt box whenever you need it.
- **Pin any box in two clicks:** If a niche site uses an unusual layout, click **Pick box on this site** in the popup and click the text box you want Ready for Input to remember for that domain.

### Built-In Safety Guards (Never Steals Focus)

Ready for Input is engineered to never interrupt you or land on the wrong field:

- **Skips sensitive and unrelated forms:** Password, login, two-factor/OTP, payment/checkout, newsletter signup, and comment boxes are never auto-focused.
- **Never interrupts video playback:** Skips active video player pages (such as YouTube `/watch` and `/shorts`, Twitch channels, Netflix, and large visible video players) so `Space`, `k`, and `f` playback shortcuts keep working.
- **Skips web editors and canvases:** Automatically stands down on tools like Google Docs, Figma, Notion, Miro, Canva, and VS Code Web.
- **Respects your hands:** If you already clicked, typed, scrolled down, switched to another tab, or opened a popup dialog, Ready for Input cancels immediately.
- **Never opens collapsed menus:** Ready for Input only focuses visible text boxes—it never clicks hidden magnifying-glass icon buttons.

### Privacy-First by Design

- **Zero data collection:** No analytics, no telemetry, no user accounts, and no ads.
- **100% offline inside your browser:** Ready for Input makes zero remote network requests.
- **Local & Chrome Sync storage only:** Your preferences, paused domains, and custom pinned boxes stay in your browser's built-in storage (with JSON export and import on the Options page).

---

## Chrome Web Store Privacy & Compliance Fields

### Single-Purpose Statement

> Ready for Input has a single purpose: automatically detecting and focusing the primary visible search, filter, or AI prompt text box on web pages so users can begin typing or dictating without using a mouse, while letting users pause sites or pin custom text boxes locally.

---

## Permission Justifications

### 1. `storage`
- **Justification:** Required to save the user's extension preferences (such as global On/Off state, hydration wait time, subtle focus ring toggle, and built-in exclusion toggle), their list of paused site hostnames, and any custom CSS / Shadow DOM selectors they pin with the Element Picker. Data is stored under keys `rfi_config_v1`, `rfi_paused_v1`, and `rfi_overrides_v1` in `chrome.storage.sync`, with automatic fallback to `chrome.storage.local` if sync storage is unavailable or exceeds per-item limits.

### 2. `activeTab`
- **Justification:** Required so that when the user explicitly clicks the Ready for Input toolbar icon or activates the Element Picker on the current tab, the popup can inspect the active tab's state (or report a clean empty state on restricted browser pages) and allow the user to pause the current host or pin a box on that page.

### 3. Content Script Host Matches (`http://*/*` and `https://*/*`, `all_frames: false`)
- **Justification:** Users visit search bars, documentation filters, storefronts, and AI tools across arbitrary websites on the open web. Ready for Input runs two minimal top-frame-only content scripts (`bridge.js` at `document_start` in `world: "MAIN"` to signal SPA `history.pushState`/`replaceState` events, and `content.js` at `document_end` in the isolated world to evaluate safety guards, locate the primary search/filter/prompt box, and apply focus locally). All DOM inspection happens strictly inside the user's browser tab; no page content, form inputs, or URLs are ever transmitted off-device.

### 4. Permissions Intentionally Omitted (Least-Privilege Design)
- **No `"tabs"` permission:** Background badge updates use `sender.tab.id` from content-script status messages, and popup status is queried directly from the active tab without reading browsing history across tabs.
- **No `"webNavigation"` permission:** Single-page navigation detection uses a lightweight `history.pushState`/`replaceState` notifier + `popstate` listener inside the page, verified directly against `window.location.pathname` in the isolated content script.
- **No `"scripting"` permission or `<all_urls>` host permissions:** Scripts are declared statically in `manifest.json` for `http://*/*` and `https://*/*` (`all_frames: false`) only.
- **No `web_accessible_resources`:** Both the optional focus highlight ring and the Element Picker HUD render inside closed Shadow DOM (`attachShadow({ mode: 'closed' })`) with inline styles, exposing zero extension resources to host web pages.

---

## Screenshots / Promotional Checklist (For Submission)

1. **Popup View (Active Site):** Shows Ready for Input enabled, current site hostname, plain-language status badge (*"Focused search box"*), *Pause on this site*, and *Pick box on this site*.
2. **Element Picker in Action:** Shows the closed Shadow DOM top HUD (*"Click any text box to always focus it on <host> · Press Esc to cancel"*) and hover highlight outline.
3. **Options Page:** Shows Paused Sites manager, Custom Pinned Boxes table, Behavior settings, and JSON Backup/Reset controls in light and dark themes.
