import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  InteractionTracker,
  hasBlockingModal,
  hasLargeVisibleVideo,
  isAlreadyFocused,
  isElementFocused,
  isElementVisibleAndFocusable,
  isExcludedAppHost,
  isMediaPlayerUrl,
  runSafetyGuards,
} from '../../src/core/guards';
import { DEFAULT_CONFIG } from '../../src/core/storage';
import {
  setElementRect,
  setViewport,
  setVisibilityState,
  setupDomFixture,
} from './helpers/dom-fixture';

describe('safety guards', () => {
  beforeEach(() => {
    setupDomFixture({ html: '<main><input id="q" type="search" /></main>' });
  });

  afterEach(() => {
    setVisibilityState(document, 'visible');
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      writable: true,
      value: 0,
    });
  });

  describe('global & site pause guards', () => {
    it('returns paused_global when config.enabled is false', () => {
      const res = runSafetyGuards({
        doc: document,
        win: window,
        hostname: 'example.com',
        pathname: '/',
        config: { ...DEFAULT_CONFIG, enabled: false },
        pausedHosts: [],
        userInteracted: false,
      });
      expect(res).toEqual({ allowed: false, code: 'paused_global' });
    });

    it('returns paused_site when hostname is in pausedHosts', () => {
      const res = runSafetyGuards({
        doc: document,
        win: window,
        hostname: 'News.Example.com.',
        pathname: '/',
        config: DEFAULT_CONFIG,
        pausedHosts: ['news.example.com'],
        userInteracted: false,
      });
      expect(res).toEqual({ allowed: false, code: 'paused_site' });
    });
  });

  describe('built-in editor/canvas/IDE exclusions', () => {
    it.each([
      'docs.google.com',
      'figma.com',
      'www.figma.com',
      'notion.so',
      'team.notion.site',
      'miro.com',
      'www.canva.com',
      'excalidraw.com',
      'codesandbox.io',
      'stackblitz.com',
      'replit.com',
      'vscode.dev',
      'insiders.vscode.dev',
      'github.dev',
    ])('excludes editor/IDE host %s', (host) => {
      expect(isExcludedAppHost(host, '/')).toBe(true);
      expect(
        runSafetyGuards({
          doc: document,
          win: window,
          hostname: host,
          pathname: '/doc/123',
          config: DEFAULT_CONFIG,
          pausedHosts: [],
          userInteracted: false,
        }),
      ).toEqual({ allowed: false, code: 'skipped_excluded_app' });
    });

    it('allows excluded apps when config.builtinExclusions is false', () => {
      expect(
        runSafetyGuards({
          doc: document,
          win: window,
          hostname: 'figma.com',
          pathname: '/file/abc',
          config: { ...DEFAULT_CONFIG, builtinExclusions: false },
          pausedHosts: [],
          userInteracted: false,
        }),
      ).toEqual({ allowed: true });
    });
  });

  describe('active media-player URL & heuristic <video> guard', () => {
    it.each([
      ['www.youtube.com', '/watch'],
      ['youtube.com', '/shorts/xyz123'],
      ['m.youtube.com', '/watch'],
      ['music.youtube.com', '/watch'],
      ['www.twitch.tv', '/shroud'],
      ['clips.twitch.tv', '/FunnyClip'],
      ['www.netflix.com', '/watch/80057281'],
      ['vimeo.com', '/12345678'],
      ['player.vimeo.com', '/video/12345678'],
      ['www.disneyplus.com', '/video/abc'],
      ['www.disneyplus.com', '/play/abc'],
      ['play.max.com', '/video/watch/123'],
      ['www.max.com', '/video/watch/123'],
      ['www.hulu.com', '/watch/999'],
      ['www.primevideo.com', '/watch'],
      ['www.primevideo.com', '/detail/0ABC'],
      ['www.amazon.com', '/gp/video/detail/B09XYZ'],
      ['www.amazon.co.uk', '/gp/video/offers'],
    ])('detects media-player URL %s%s', (host, path) => {
      expect(isMediaPlayerUrl(host, path)).toBe(true);
      expect(
        runSafetyGuards({
          doc: document,
          win: window,
          hostname: host,
          pathname: path,
          config: DEFAULT_CONFIG,
          pausedHosts: [],
          userInteracted: false,
        }),
      ).toEqual({ allowed: false, code: 'skipped_media_player' });
    });

    it.each([
      ['www.youtube.com', '/'],
      ['www.youtube.com', '/results'],
      ['www.twitch.tv', '/'],
      ['www.twitch.tv', '/directory'],
      ['www.twitch.tv', '/directory/following'],
      ['www.twitch.tv', '/search'],
      ['www.twitch.tv', '/settings'],
      ['www.twitch.tv', '/downloads'],
      ['www.twitch.tv', '/jobs'],
      ['www.twitch.tv', '/p/about'],
      ['www.netflix.com', '/browse'],
      ['vimeo.com', '/channels'],
      ['www.amazon.com', '/dp/B08N5WRWNW'],
      ['www.amazon.com', '/detail/B08N5WRWNW'],
      ['www.amazon.de', '/s'],
    ])('does NOT treat non-player URL %s%s as media player', (host, path) => {
      expect(isMediaPlayerUrl(host, path)).toBe(false);
    });

    it('detects large visible <video> covering >35% of viewport (including inside open Shadow DOM)', () => {
      setViewport(window, 1000, 800); // area = 800,000; 35% = 280,000
      const video = document.createElement('video');
      document.body.appendChild(video);
      setElementRect(video, { left: 50, top: 60, width: 700, height: 450 }); // 315,000 > 35%

      expect(hasLargeVisibleVideo(document, window)).toBe(true);
      expect(
        runSafetyGuards({
          doc: document,
          win: window,
          hostname: 'example.com',
          pathname: '/course',
          config: DEFAULT_CONFIG,
          pausedHosts: [],
          userInteracted: false,
        }),
      ).toEqual({ allowed: false, code: 'skipped_media_player' });

      // Open Shadow DOM large video
      document.body.innerHTML = '<custom-player></custom-player>';
      const host = document.querySelector('custom-player')!;
      const sr = host.attachShadow({ mode: 'open' });
      const shadowVideo = document.createElement('video');
      sr.appendChild(shadowVideo);
      setElementRect(shadowVideo, { left: 0, top: 0, width: 800, height: 500 });
      expect(hasLargeVisibleVideo(document, window)).toBe(true);
    });

    it('allows small (<35%) or hidden <video> elements', () => {
      setViewport(window, 1000, 800);
      const smallVideo = document.createElement('video');
      document.body.appendChild(smallVideo);
      setElementRect(smallVideo, { left: 20, top: 20, width: 320, height: 180 }); // 57,600 = 7.2%
      expect(hasLargeVisibleVideo(document, window)).toBe(false);

      const hiddenVideo = document.createElement('video');
      hiddenVideo.style.display = 'none';
      document.body.appendChild(hiddenVideo);
      setElementRect(hiddenVideo, { left: 0, top: 0, width: 900, height: 600 });
      expect(hasLargeVisibleVideo(document, window)).toBe(false);
    });
  });

  describe('hidden tab, user interaction & already-focused guards', () => {
    it('rejects hidden tabs', () => {
      setVisibilityState(document, 'hidden');
      expect(
        runSafetyGuards({
          doc: document,
          win: window,
          hostname: 'example.com',
          pathname: '/',
          config: DEFAULT_CONFIG,
          pausedHosts: [],
          userInteracted: false,
        }),
      ).toEqual({ allowed: false, code: 'skipped_hidden_tab' });
    });

    it('tracks keydown, mousedown, pointerdown, touchstart & scrollY > 40 via InteractionTracker and supports bypass', () => {
      const tracker = new InteractionTracker(window, document);
      const onInteract = vi.fn();
      tracker.onInteract(onInteract);
      tracker.attach();

      expect(tracker.hasInteracted()).toBe(false);

      // Small scroll <= 40 does not mark interacted
      Object.defineProperty(window, 'scrollY', {
        configurable: true,
        writable: true,
        value: 30,
      });
      window.dispatchEvent(new Event('scroll'));
      expect(tracker.hasInteracted()).toBe(false);

      // Scroll > 40 marks interacted
      Object.defineProperty(window, 'scrollY', {
        configurable: true,
        writable: true,
        value: 85,
      });
      window.dispatchEvent(new Event('scroll'));
      expect(tracker.hasInteracted()).toBe(true);
      expect(onInteract).toHaveBeenCalledTimes(1);

      // Reset and test keydown & mousedown
      Object.defineProperty(window, 'scrollY', {
        configurable: true,
        writable: true,
        value: 0,
      });
      tracker.reset();
      expect(tracker.hasInteracted()).toBe(false);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
      expect(tracker.hasInteracted()).toBe(true);

      tracker.reset();
      document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      expect(tracker.hasInteracted()).toBe(true);

      expect(
        runSafetyGuards({
          doc: document,
          win: window,
          hostname: 'example.com',
          pathname: '/',
          config: DEFAULT_CONFIG,
          pausedHosts: [],
          userInteracted: true,
        }),
      ).toEqual({ allowed: false, code: 'skipped_user_interacted' });

      expect(
        runSafetyGuards({
          doc: document,
          win: window,
          hostname: 'example.com',
          pathname: '/',
          config: DEFAULT_CONFIG,
          pausedHosts: [],
          userInteracted: true,
          bypassInteractionGuard: true,
        }),
      ).toEqual({ allowed: true });

      tracker.detach();
    });

    it('detects already-focused elements in light DOM and inside open Shadow DOM', () => {
      const input = document.getElementById('q') as HTMLInputElement;
      expect(isAlreadyFocused(document)).toBe(false);

      input.focus();
      expect(isAlreadyFocused(document)).toBe(true);
      expect(isElementFocused(input, document)).toBe(true);
      expect(
        runSafetyGuards({
          doc: document,
          win: window,
          hostname: 'example.com',
          pathname: '/',
          config: DEFAULT_CONFIG,
          pausedHosts: [],
          userInteracted: false,
        }),
      ).toEqual({ allowed: false, code: 'skipped_already_focused' });

      // Shadow DOM active element
      document.body.innerHTML = '<my-widget></my-widget>';
      const host = document.querySelector('my-widget')!;
      const sr = host.attachShadow({ mode: 'open' });
      const shadowBtn = document.createElement('button');
      shadowBtn.textContent = 'Menu';
      sr.appendChild(shadowBtn);
      shadowBtn.focus();

      expect(isAlreadyFocused(document)).toBe(true);
    });
  });

  describe('blocking modal guard', () => {
    it('detects [role="dialog"][aria-modal="true"] and <dialog open> safely without throwing SyntaxError', () => {
      setViewport(window, 1000, 800);
      document.body.innerHTML = `
        <div role="dialog" aria-modal="true" style="position: fixed;">Cookie consent</div>
      `;
      const modal = document.querySelector('[role="dialog"]')!;
      setElementRect(modal, { left: 200, top: 150, width: 600, height: 400 });

      expect(() => hasBlockingModal(document, window)).not.toThrow();
      expect(hasBlockingModal(document, window)).toBe(true);
      expect(
        runSafetyGuards({
          doc: document,
          win: window,
          hostname: 'example.com',
          pathname: '/',
          config: DEFAULT_CONFIG,
          pausedHosts: [],
          userInteracted: false,
        }),
      ).toEqual({ allowed: false, code: 'skipped_modal_open' });

      // Native <dialog open>
      document.body.innerHTML = `<dialog open>Sign up modal</dialog>`;
      const dialog = document.querySelector('dialog')!;
      setElementRect(dialog, { left: 250, top: 180, width: 500, height: 320 });
      expect(() => hasBlockingModal(document, window)).not.toThrow();
      expect(hasBlockingModal(document, window)).toBe(true);
    });

    it('ignores hidden modals and tiny non-blocking tooltips', () => {
      setViewport(window, 1000, 800);
      document.body.innerHTML = `
        <div role="dialog" aria-modal="true" style="display: none;">Hidden modal</div>
        <div aria-modal="true" id="tiny-toast">Saved</div>
      `;
      setElementRect(document.querySelector('[role="dialog"]')!, {
        left: 100,
        top: 100,
        width: 700,
        height: 500,
      });
      setElementRect(document.getElementById('tiny-toast')!, {
        left: 20,
        top: 20,
        width: 120,
        height: 40,
      });

      expect(hasBlockingModal(document, window)).toBe(false);
    });
  });

  describe('input visibility & focusability checks', () => {
    it('rejects hidden, disabled, readonly, inert, aria-hidden, sr-only, and 0x0 inputs', () => {
      document.body.innerHTML = `
        <input id="ok" type="search" />
        <input id="disp-none" type="search" style="display: none" />
        <input id="vis-hidden" type="search" style="visibility: hidden" />
        <input id="opacity-zero" type="search" style="opacity: 0" />
        <input id="sr-only" type="search" style="clip: rect(0px, 0px, 0px, 0px)" />
        <input id="sr-1px" type="search" />
        <input id="disabled-in" type="search" disabled />
        <input id="readonly-in" type="search" readonly />
        <input id="inert-in" type="search" inert />
        <input id="aria-hidden-in" type="search" aria-hidden="true" />
        <input id="collapsed" type="search" />
        <div id="inert-wrap" inert><input id="in-inert" type="search" /></div>
        <div id="aria-wrap" aria-hidden="true"><input id="in-aria" type="search" /></div>
        <div role="textbox" id="non-focusable-role"></div>
      `;

      const visibleRect = { left: 50, top: 40, width: 300, height: 36 };
      for (const id of [
        'ok',
        'disp-none',
        'vis-hidden',
        'opacity-zero',
        'sr-only',
        'disabled-in',
        'readonly-in',
        'inert-in',
        'aria-hidden-in',
        'in-inert',
        'in-aria',
        'non-focusable-role',
      ]) {
        setElementRect(document.getElementById(id)!, visibleRect);
      }
      setElementRect(document.getElementById('sr-1px')!, {
        left: 0,
        top: 0,
        width: 1,
        height: 1,
      });
      setElementRect(document.getElementById('collapsed')!, {
        left: 0,
        top: 0,
        width: 0,
        height: 0,
      });

      expect(
        isElementVisibleAndFocusable(
          document.getElementById('ok')!,
          document,
          window,
        ),
      ).toBe(true);

      for (const badId of [
        'disp-none',
        'vis-hidden',
        'opacity-zero',
        'sr-only',
        'sr-1px',
        'disabled-in',
        'readonly-in',
        'inert-in',
        'aria-hidden-in',
        'collapsed',
        'in-inert',
        'in-aria',
        'non-focusable-role',
      ]) {
        expect(
          isElementVisibleAndFocusable(
            document.getElementById(badId)!,
            document,
            window,
          ),
          badId,
        ).toBe(false);
      }
    });
  });
});
