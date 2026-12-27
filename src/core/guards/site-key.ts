const IPV4_REGEX = /^\d{1,3}(?:\.\d{1,3}){3}$/;

// Common two-label public suffixes and multi-tenant hosting suffixes where
// distinct sites live at the third label (e.g. amazon.co.uk, alice.github.io).
const THREE_LABEL_SUFFIXES = new Set([
  // Country-code 2nd-level TLDs
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'me.uk',
  'net.uk',
  'com.au',
  'net.au',
  'org.au',
  'edu.au',
  'gov.au',
  'co.nz',
  'org.nz',
  'co.jp',
  'ne.jp',
  'or.jp',
  'ac.jp',
  'go.jp',
  'com.br',
  'org.br',
  'net.br',
  'com.mx',
  'org.mx',
  'co.in',
  'net.in',
  'org.in',
  'gov.in',
  'ac.in',
  'com.cn',
  'net.cn',
  'org.cn',
  'com.tw',
  'org.tw',
  'com.hk',
  'com.sg',
  'co.kr',
  'or.kr',
  'co.za',
  'co.il',
  'com.tr',
  'com.ar',
  'com.co',
  'com.pe',
  'com.my',
  'co.id',
  'co.th',
  'com.vn',
  'com.ph',
  'com.ua',
  'com.pl',
  'com.es',
  'com.fr',
  'com.de',
  'com.it',
  'com.ru',
  // Multi-tenant static/app hosting suffixes
  'github.io',
  'gitlab.io',
  'vercel.app',
  'netlify.app',
  'pages.dev',
  'web.app',
  'firebaseapp.com',
  'herokuapp.com',
  'fly.dev',
  'onrender.com',
  'workers.dev',
]);

/**
 * Derives a normalized site key (registrable site / eTLD+1 approximation) so
 * subdomains of the same site (e.g. www.amazon.com and smile.amazon.com) share
 * one per-site visit slot while distinct hosts (127.0.0.1 vs localhost,
 * alice.github.io vs bob.github.io) remain separate.
 */
export function getSiteKey(hostname: string): string {
  const cleaned = hostname.trim().toLowerCase().replace(/\.+$/, '');
  if (!cleaned) {
    return '';
  }

  if (
    !cleaned.includes('.') ||
    cleaned.includes(':') ||
    IPV4_REGEX.test(cleaned)
  ) {
    return cleaned;
  }

  const labels = cleaned.split('.').filter((part) => part.length > 0);
  if (labels.length <= 2) {
    return labels.join('.');
  }

  const lastTwo = `${labels[labels.length - 2]}.${labels[labels.length - 1]}`;
  if (THREE_LABEL_SUFFIXES.has(lastTwo) && labels.length >= 3) {
    return `${labels[labels.length - 3]}.${lastTwo}`;
  }

  return lastTwo;
}
