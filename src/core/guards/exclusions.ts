const EXCLUDED_APP_HOSTS = [
  'docs.google.com',
  'figma.com',
  'notion.so',
  'notion.site',
  'miro.com',
  'canva.com',
  'excalidraw.com',
  'codesandbox.io',
  'stackblitz.com',
  'replit.com',
  'vscode.dev',
  'insiders.vscode.dev',
  'github.dev',
] as const;

function matchesHostOrSubdomain(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

export function isExcludedAppHost(
  hostname: string,
  _pathname = '/',
): boolean {
  if (!hostname) {
    return false;
  }
  const normalized = hostname.toLowerCase().replace(/\.+$/, '');
  for (const domain of EXCLUDED_APP_HOSTS) {
    if (matchesHostOrSubdomain(normalized, domain)) {
      return true;
    }
  }
  return false;
}
