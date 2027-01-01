# Ready for Input — Repository Rules & Architecture Guide

## Product Scope & Privacy Posture
- **Ready for Input v1** is a free, privacy-first Chromium Manifest V3 extension that automatically focuses the primary search, filter, or AI prompt text box on page load so you can type or dictate right away.
- **Zero telemetry, zero accounts, zero remote network calls.** All settings live locally in `chrome.storage.sync` with automatic `chrome.storage.local` fallback.
- **Minimal MV3 permissions:** `["storage", "activeTab"]` only. Never add `"tabs"`, `"webNavigation"`, `"scripting"`, `<all_urls>`, or `web_accessible_resources`.

## Distribution & Project Links
- **Chrome Web Store:** https://chromewebstore.google.com/detail/ready-for-input/bhddgdgenfimdebekachgopckbpdbcmk
- **Chrome Web Store Extension ID:** `bhddgdgenfimdebekachgopckbpdbcmk`
- **GitHub Repository:** https://github.com/freenetic/ready-for-input
- **Local Workspace:** `C:\Projects\ReadyForInput`

## Tech Stack
- **Language & UI:** TypeScript 5 (`strict: true`), Preact (`jsxImportSource: "preact"`), handcrafted Semantic CSS with CSS custom properties (`prefers-color-scheme`).
- **Build & Packaging:** Vite 6 multi-pass build (`scripts/build.mjs`), pure Node deterministic PNG icons (`scripts/generate-icons.mjs`), pure JS CWS packager (`scripts/package.mjs`).
- **Quality & Testing:** ESLint 9 (flat config), Vitest (`jsdom`), Playwright (Chromium MV3 extension harness).

## Directory Map
- `src/platform/` — Chrome extension API wrappers (`chrome.ts`) isolating browser bindings for future v2 ports.
- `src/core/storage/` — 3-key versioned schema (`rfi_config_v1`, `rfi_paused_v1`, `rfi_overrides_v1`), migrations, quota fallback, JSON export/import, hostname normalization.
- `src/core/guards/` — Safety guards (global/site pause, built-in editor exclusions, active media player URL + `<video>` viewport guard, visibility, user interaction, already-focused, blocking modal).
- `src/core/selector/` — Standard CSS + `>>>` open Shadow DOM selector generator and safe resolver.
- `src/core/detector/` — 3-layer detection engine (Layer 1 user overrides -> Layer 2 top-site rules -> Layer 3 DOM heuristic scorer).
- `src/shared/` — Typed runtime message contracts (`FocusStatus`, `RuntimeMessage`).
- `src/bridge/` — Minimal `world: "MAIN"` `history.pushState`/`replaceState` event notifier (`bridge.js`).
- `src/content/` — Isolated-world orchestrator, closed Shadow DOM highlight ring, and closed Shadow DOM Element Picker.
- `src/background/` — MV3 service worker (per-tab status badge via `sender.tab.id`, `chrome.storage.session` `rfi_tab_visits_v1` initial-load tracking for `focusFrequency`, `focus-best-input` shortcut relay).
- `src/ui/`, `src/popup/`, `src/options/` — Preact + Semantic CSS Popup and Options pages.
- `tests/unit/` — Vitest unit and DOM fixture tests.
- `tests/e2e/` — Playwright real-Chromium extension tests against a local fixture HTTP server.
- `scripts/` — Build, icon generation, and CWS zip packaging scripts.
- `public/` — Static `manifest.json` and generated icons copied into `dist/`.

## Non-Negotiable Coding Invariants
- Never use `eval`, `new Function`, or `innerHTML` with untrusted host page text.
- Treat `MAIN`-world bridge events as untrusted hints; always read `window.location.pathname` directly in the isolated content script.
- Always render injected UI (focus highlight ring & Element Picker HUD) inside `attachShadow({ mode: 'closed' })` with inline `<style>` strings (no external CSS files imported in `content.js`).
- Wrap every selector evaluation in `try/catch` and enforce length/segment bounds.
- Never focus auth, password, 2FA/OTP, payment/checkout, newsletter, or comment inputs in v1.
- Never click collapsed search icon buttons; focus only visible qualifying boxes via `focus({ preventScroll: true })`.

## Canonical Commands
- `npm run lint` — Run ESLint across the repository (zero warnings/errors).
- `npm run typecheck` — Run `tsc --noEmit`.
- `npm run test` — Run Vitest unit & fixture tests.
- `npm run build` — Run the 4-pass Vite build into `dist/`.
- `npm run test:e2e` — Run Playwright Chromium MV3 end-to-end tests against `dist/`.
- `npm run package` — Package `dist/` into `release/ready-for-input-v<version>.zip`.
- `npm run icons` — Regenerate `public/icons/{16,32,48,128}.png` deterministically.
