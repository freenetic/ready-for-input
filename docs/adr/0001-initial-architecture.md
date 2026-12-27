# ADR 0001: Initial Architecture for Just Start Typing v1

- **Status:** Accepted
- **Date:** 2026-12-25

## Context
Just Start Typing is a public, privacy-first Chromium Manifest V3 extension that automatically detects and focuses the primary search, filter, or AI prompt text box after page load or SPA navigation. Because it runs on arbitrary websites, it must balance high detection accuracy with strict privacy guarantees, minimal permissions, zero host-page DOM/CSS interference, resilience against Chrome sync storage quotas, and clean maintainability.

## Decisions

### 1. Vite 6 Multi-Pass Build + Preact + Semantic CSS
- **Decision:** Use TypeScript 5 (`strict: true`), Preact for Popup/Options UI, handcrafted Semantic CSS with CSS custom properties (`prefers-color-scheme`), and a 4-pass programmatic Vite 6 build (`scripts/build.mjs`) with `publicDir: false` on every pass.
- **Rationale:** MV3 requires self-contained non-ESM content scripts (`content.js` and `bridge.js` as IIFEs without dynamic chunk imports or `web_accessible_resources`), an ESM service worker (`background.js`), and multi-page HTML/ESM UI bundles (`src/popup/index.html`, `src/options/index.html`). Preact keeps bundle size tiny (~3 KB) with fast startup for toolbar popups. Semantic CSS avoids utility-framework overhead while guaranteeing crisp light/dark theming and WCAG AA contrast.

### 2. Minimal MV3 Permissions & Trust Boundaries
- **Decision:** Request only `["storage", "activeTab"]` in `public/manifest.json`. Omit `"tabs"`, `"webNavigation"`, `"scripting"`, `<all_urls>`, and `web_accessible_resources`.
- **Rationale:** Users installing a productivity extension expect minimal permissions. Content scripts declare `http://*/*` and `https://*/*` (`all_frames: false`), report tab status to the service worker using `sender.tab.id`, and isolate `history.pushState`/`replaceState` monkey-patching into a minimal `world: "MAIN"` script (`bridge.js`) that only emits a signal event (`just-start-typing:nav`). The isolated content script treats bridge events strictly as untrusted hints and reads `window.location.pathname` directly.

### 3. 3-Layer Detection Engine & Hard Safety Guards
- **Decision:** Evaluate safety guards first (pause state, built-in editor/IDE exclusions, media player routes & large `<video>` viewport coverage, tab visibility, user interaction, already-focused controls, blocking modal dialogs), then run detection in three prioritized layers:
  1. Layer 1: User-pinned custom selector per normalized hostname (supporting standard CSS and `>>>` open Shadow DOM chains).
  2. Layer 2: Curated top-site rules (e.g., Amazon, YouTube, Wikipedia, Reddit Shadow DOM, ChatGPT, Claude, Perplexity, MDN, Google, etc.), falling through cleanly if unmatched.
  3. Layer 3: General DOM heuristic scorer with explicit category tagging (`search`, `prompt`, `filter` vs. disqualified `auth`, `payment`, `newsletter`, `comment`, `generic`) and a strict confidence threshold (`MIN_CONFIDENCE_THRESHOLD = 45`).
- **Rationale:** Layer 1 empowers power users on niche sites, Layer 2 ensures instant accuracy on high-traffic sites, and Layer 3 handles the long tail safely while preventing focus-stealing on login, OTP, checkout, newsletter, and comment forms.

### 4. Closed Shadow DOM Isolation for Injected UI
- **Decision:** Render both the optional focus highlight ring (`src/content/highlight.ts`) and the interactive Element Picker HUD (`src/content/picker.ts`) inside `attachShadow({ mode: 'closed' })` with inline `<style>` strings.
- **Rationale:** Host page stylesheets cannot leak into Just Start Typing UI, host scripts cannot tamper with Just Start Typing overlays, and no external CSS files need to be exposed via `web_accessible_resources`.

### 5. 3-Key Versioned Storage Schema with Atomic Local Fallback & Session Tab Tracking
- **Decision:** Partition persistent state into `jst_config_v1` (including `focusFrequency`: `'per_site'` default, `'per_tab'`, or `'every_page'`), `jst_paused_v1`, and `jst_overrides_v1` in `chrome.storage.sync`, enforcing a 7,600-byte per-item safety cap and switching atomically across all three keys to `chrome.storage.local` (tracked via `jst_storage_backend_v1`) on quota overflow or sync unavailability. Persist transient per-tab visit records (`jst_tab_visits_v1`) in `chrome.storage.session` inside the service worker so initial-load-only behavior survives MV3 service worker idle restarts without polluting host page `sessionStorage` or requesting extra permissions.
- **Rationale:** `chrome.storage.sync` enforces an 8,192-byte per-item limit. Separating config, paused sites, and overrides prevents large override/pause lists from crowding settings and guarantees consistent fallback without split-brain reads.

### 6. v2 Extensibility Boundaries
- **Decision:** Model `siteMode` (`'blocklist' | 'allowlist'`) and `targetCategories` (`TargetCategory[]`) in `JustStartTypingConfig`, and isolate Chrome APIs in `src/platform/chrome.ts`, while locking v1 runtime behavior to blocklist mode and search/prompt/filter targets.
- **Rationale:** Allows future v2 features (allowlist mode, optional broader input modes, Firefox MV3 port) without breaking schema migrations or rewriting the scoring engine.

## Consequences
- Every build produces deterministic assets under `dist/` and a lean Chrome Web Store `.zip` under `release/` with zero sourcemaps or test files.
- Cross-context synchronization relies uniformly on `chrome.storage.onChanged` rather than ad-hoc broadcast messages.
- All core logic in `src/core/` remains pure/injectable for fast `jsdom` unit testing alongside real Chromium Playwright E2E verification.
