# Privacy Policy for Just Start Typing

**Effective Date:** December 25, 2026  
**Applies To:** Just Start Typing (Manifest V3 Browser Extension for Chromium-based browsers)

Just Start Typing is built on a simple principle: your browsing stays on your device. Just Start Typing collects no personal data, sends no network requests, and includes no analytics, ads, or user accounts.

---

## 1. Zero Data Collection

Just Start Typing does **not** collect, read for tracking, store remotely, sell, or share any user data. Specifically:

- **Zero telemetry or analytics:** No usage metrics, crash reports, clickstreams, or diagnostics are collected.
- **Zero remote network requests:** Just Start Typing never contacts any external server, API, or third-party service. Everything runs 100% locally inside your browser.
- **Zero user accounts:** No sign-up, login, email address, or profile is required or supported.
- **Zero tracking or advertising:** Just Start Typing never tracks your browsing history, page contents, or keystrokes.

---

## 2. What Is Stored Locally (and in Your Browser Sync)

Just Start Typing stores only the settings you choose so the extension remembers how you want it to behave. By default, settings are saved via `chrome.storage.sync` so your preferences can follow your browser profile if you enable browser sync. If browser sync is unavailable or a setting list approaches Chrome's per-item sync size limit, Just Start Typing automatically switches to `chrome.storage.local` on your device.

Only the following local storage keys are used:

| Storage Key | Storage Area | Purpose |
| :--- | :--- | :--- |
| `jst_config_v1` | `sync` (or `local` fallback) | General behavior preferences (global On/Off state, dynamic-page wait timeout, settle delay, navigation re-focus toggle, subtle focus ring toggle, and built-in editor/video exclusions toggle). |
| `jst_paused_v1` | `sync` (or `local` fallback) | List of website hostnames (e.g., `example.com`) where you chose to pause Just Start Typing. Full URLs and page paths are never stored here. |
| `jst_overrides_v1` | `sync` (or `local` fallback) | Custom CSS or open Shadow DOM selectors you manually pinned for specific hostnames using the Element Picker or Options page. |
| `jst_storage_backend_v1` | `local` only | Internal flag (`"sync"` or `"local"`) ensuring consistent reads and writes if storage falls back to your local device. |
| `jst_tab_visits_v1` | `session` (memory only) | Temporary per-tab site keys used to limit auto-focus to the initial load per site or per tab. Never synced or written to disk; cleared automatically when a tab or browser closes. |

### Backup Export & Import

If you use **Export settings** or **Import settings** on the Options page, the JSON backup file is created and read directly inside your browser on your local device. Nothing is uploaded anywhere.

---

## 3. Permissions & Page Access Explained

Just Start Typing requests the smallest set of Manifest V3 permissions needed to work:

- **`storage`**: Used solely to save and read your preferences, paused site hostnames, and pinned box selectors listed above.
- **`activeTab`**: Used only when you open the toolbar popup or launch the Element Picker on the current tab so Just Start Typing can display the current site's status or let you pin a box.
- **Content scripts on `http://*/*` and `https://*/*` (`all_frames: false`)**: Runs locally in top-level web pages to detect visible search, filter, or AI prompt boxes, move keyboard focus to them, and detect single-page navigation changes (`history.pushState` / `replaceState`) so search boxes re-focus on new pages. All inspection happens strictly inside your browser tab—page content, typed text, and browsing activity never leave your device.

Just Start Typing intentionally does **not** request `"tabs"`, `"webNavigation"`, `"scripting"`, `<all_urls>`, or `web_accessible_resources`.

---

## 4. Sensitive Inputs & Built-In Protections

To keep you safe and avoid interrupting what you are doing, Just Start Typing:

- Automatically skips password, login, two-factor/OTP, credit card/checkout, newsletter, and comment fields.
- Automatically skips active video player pages (such as YouTube `/watch` and `/shorts` or pages with large visible video players) and web editors/IDEs (such as Google Docs, Figma, Notion, and VS Code Web).
- Never records or inspects what you type into any text box.

---

## 5. Managing or Deleting Your Data

You are always in control of your local settings:

- **Pause or resume any site** in one click from the toolbar popup or Options page.
- **Delete pinned selectors** individually from the popup or Options page.
- **Reset all settings** to defaults at any time from the Options page.
- **Uninstall Just Start Typing** from your browser's Extensions page to remove all local extension storage. (If you previously enabled browser sync, you can clear synced browser data through your browser's sync settings.)

---

## 6. Changes to This Policy

If Just Start Typing ever changes how data or permissions are used in a future version, this `PRIVACY.md` file will be updated alongside that release.
