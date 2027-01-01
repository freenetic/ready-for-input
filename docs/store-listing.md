# Chrome Web Store Listing — Ready for Input

Ready-to-submit store listing copy, single-purpose statement, and Manifest V3 permission justifications for Ready for Input v1.

---

## Store Metadata

- **Extension Name:** Ready for Input — Auto-Focus Search & Inputs *(manifest display name: `Ready for Input`)*
- **Chrome Web Store URL:** https://chromewebstore.google.com/detail/ready-for-input/bhddgdgenfimdebekachgopckbpdbcmk
- **Extension ID:** `bhddgdgenfimdebekachgopckbpdbcmk`
- **Category:** Productivity
- **Pricing:** Free
- **Short Description (max 132 chars):**
  > Automatically focuses the primary text box on page load so you can type or dictate right away.

---

## Detailed Description

Ready for Input automatically places your cursor in the main text box when a page opens, so you can type or dictate immediately without reaching for the mouse.

### Key features

- **Instant focus on arrival:** Moves focus to the primary search, filter, or prompt input when you first open a website in a tab, without scrolling the page.
- **Quiet while you browse:** Focuses once per site by default so clicking between results or subpages never interrupts you. You can switch between first page per site, first page per tab, or every page load in Settings.
- **Handles dynamic pages:** Briefly waits for inputs that finish loading after the page opens, including inputs inside shadow DOM components.
- **Full keyboard control:** Press `Escape` to leave the box at any time, or press `Alt+Shift+S` (customizable in browser shortcuts) to jump back into the main input on demand.
- **Pin a custom box:** Use **Pick box on this site** in the popup to remember a specific text field for any website.

### Built-in safety checks

- **Leaves sensitive forms alone:** Never auto-focuses password, sign-in, verification code, checkout, newsletter, or comment fields.
- **Protects media playback and web apps:** Automatically stands down on active video players, online document editors, and canvas-based web apps so their keyboard shortcuts keep working.
- **Respects your actions:** Cancels immediately if you already clicked, typed, scrolled, switched tabs, or have a modal dialog open. Only focuses visible text boxes and never clicks collapsed icon buttons.

### Privacy

- Works 100% locally inside your browser with zero remote network requests, zero analytics, and no user accounts.
- Preferences, paused domains, and pinned selectors are saved only in your browser's built-in storage, with local JSON export and import in Settings.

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
