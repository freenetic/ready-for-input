import { querySelectorAllDeep } from '../selector/shadow-dom';

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
]);

const TWITCH_NON_PLAYER_EXACT = new Set([
  '/',
  '/directory',
  '/search',
  '/settings',
  '/downloads',
  '/jobs',
]);

const TWITCH_NON_PLAYER_PREFIXES = [
  '/directory/',
  '/search/',
  '/settings/',
  '/downloads/',
  '/jobs/',
  '/p/',
];

const AMAZON_HOST_REGEX = /^([a-z0-9-]+\.)*amazon\.[a-z.]{2,}$/;

function matchesDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

export function isMediaPlayerUrl(
  hostname: string,
  pathname = '/',
): boolean {
  if (!hostname) {
    return false;
  }
  const host = hostname.toLowerCase().replace(/\.+$/, '');
  const path = (pathname || '/').toLowerCase();

  // YouTube: /watch and /shorts/*
  if (YOUTUBE_HOSTS.has(host)) {
    return (
      path === '/watch' ||
      path.startsWith('/watch/') ||
      path === '/shorts' ||
      path.startsWith('/shorts/')
    );
  }

  // Twitch: channel/video/clip pages (NOT /, /directory, /search, /settings, /downloads, /jobs, /p/*)
  if (host === 'clips.twitch.tv') {
    return true;
  }
  if (matchesDomain(host, 'twitch.tv')) {
    if (TWITCH_NON_PLAYER_EXACT.has(path)) {
      return false;
    }
    for (const prefix of TWITCH_NON_PLAYER_PREFIXES) {
      if (path.startsWith(prefix)) {
        return false;
      }
    }
    return true;
  }

  // Netflix: /watch*
  if (matchesDomain(host, 'netflix.com')) {
    return path.startsWith('/watch');
  }

  // Vimeo: vimeo.com/<digits> or player.vimeo.com/*
  if (host === 'player.vimeo.com') {
    return true;
  }
  if (host === 'vimeo.com' || host === 'www.vimeo.com') {
    return /^\/\d+(?:\/|$)/.test(path);
  }

  // Disney+: /video/ or /play/
  if (matchesDomain(host, 'disneyplus.com')) {
    return (
      path === '/video' ||
      path.includes('/video/') ||
      path === '/play' ||
      path.includes('/play/')
    );
  }

  // Max: play.max.com/video/ or max.com/video/
  if (
    host === 'play.max.com' ||
    host === 'max.com' ||
    host === 'www.max.com'
  ) {
    return path.startsWith('/video/');
  }

  // Hulu: /watch/
  if (matchesDomain(host, 'hulu.com')) {
    return path === '/watch' || path.startsWith('/watch/');
  }

  // Prime Video: primevideo.com, *.primevideo.com, /gp/video/, amazon.*/gp/video/*
  // Never match bare /detail/ on amazon.* retail pages.
  if (matchesDomain(host, 'primevideo.com')) {
    return (
      path === '/watch' ||
      path.startsWith('/watch/') ||
      path.includes('/detail/') ||
      path.includes('/gp/video/')
    );
  }

  if (AMAZON_HOST_REGEX.test(host)) {
    return path.includes('/gp/video/');
  }

  if (path.includes('/gp/video/')) {
    return true;
  }

  return false;
}

export function hasLargeVisibleVideo(doc: Document, win: Window): boolean {
  const vw = win.innerWidth || doc.documentElement?.clientWidth || 0;
  const vh = win.innerHeight || doc.documentElement?.clientHeight || 0;
  if (vw <= 0 || vh <= 0) {
    return false;
  }

  const viewportArea = vw * vh;
  const videos = querySelectorAllDeep(doc, 'video');

  for (const video of videos) {
    if (!video.isConnected) continue;
    if (video.hasAttribute('hidden')) continue;
    if (video.getAttribute('aria-hidden') === 'true') continue;

    try {
      const style = win.getComputedStyle(video);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.opacity === '0'
      ) {
        continue;
      }
    } catch {
      // Proceed to rect check if getComputedStyle throws
    }

    const rect = video.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      continue;
    }

    const interLeft = Math.max(rect.left, 0);
    const interTop = Math.max(rect.top, 0);
    const interRight = Math.min(rect.right, vw);
    const interBottom = Math.min(rect.bottom, vh);

    const interW = Math.max(0, interRight - interLeft);
    const interH = Math.max(0, interBottom - interTop);
    const interArea = interW * interH;

    if (interArea > 0.35 * viewportArea) {
      return true;
    }
  }

  return false;
}

export function isMediaPlayerPage(
  doc: Document,
  win: Window,
  hostname: string,
  pathname: string,
): boolean {
  if (isMediaPlayerUrl(hostname, pathname)) {
    return true;
  }
  return hasLargeVisibleVideo(doc, win);
}
