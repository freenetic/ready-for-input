# Ready for Input

Automatically focuses the primary text box on page load so you can type or dictate right away.

## Install

- **Chrome Web Store:** https://chromewebstore.google.com/detail/ready-for-input/bhddgdgenfimdebekachgopckbpdbcmk
- **Extension ID:** `bhddgdgenfimdebekachgopckbpdbcmk`

## Key features

- **Instant focus on arrival:** Moves focus to the primary search, filter, or AI prompt box when a page opens, without scrolling.
- **Quiet while you browse:** Focuses once per site by default so clicking between results or subpages never interrupts you. Switch between *First page per site*, *First page per tab only*, or *Every page load* in Settings.
- **Handles dynamic pages:** Briefly waits for inputs that finish loading after arrival, including fields inside open Shadow DOM components.
- **Full keyboard control:** Press `Escape` to leave the box at any time, or press `Alt+Shift+S` (customizable in browser shortcuts) to jump back into the main input on demand.
- **Pin a custom box:** Use **Pick box on this site** in the popup to remember a specific text field for any website.

## Safety & privacy

- Never auto-focuses password, sign-in, verification code, checkout, newsletter, or comment fields.
- Automatically stands down on active video players, online document editors, and canvas-based web apps.
- Cancels immediately if you already clicked, typed, scrolled, switched tabs, or have a modal dialog open.
- Runs 100% locally inside your browser with zero telemetry, zero accounts, and zero remote network requests.
- Requests minimal Manifest V3 permissions: `storage` and `activeTab` only.
- See [PRIVACY.md](PRIVACY.md) for the full privacy policy and [docs/store-listing.md](docs/store-listing.md) for permission justifications.

## Development

```powershell
npm ci
npm run lint
npm run typecheck
npm run test
npm run build
npm run test:e2e
npm run package
```
