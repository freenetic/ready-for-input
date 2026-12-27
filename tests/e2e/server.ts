import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FixtureServer {
  baseUrl: string;
  localhostUrl: string;
  port: number;
  url: (pathname: string, useLocalhost?: boolean) => string;
  close: () => Promise<void>;
}

function htmlPage(title: string, body: string, headExtra = ''): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    <style>
      *, *::before, *::after { box-sizing: border-box; }
      body {
        margin: 0;
        font-family: system-ui, -apple-system, sans-serif;
        color: #111827;
        background: #f8fafc;
        line-height: 1.5;
      }
      header {
        background: #ffffff;
        border-bottom: 1px solid #e2e8f0;
        padding: 14px 24px;
        display: flex;
        align-items: center;
        gap: 16px;
      }
      main {
        max-width: 960px;
        margin: 24px auto;
        padding: 0 24px;
      }
      input[type="text"],
      input[type="search"],
      input[type="email"],
      input[type="password"],
      textarea {
        font: inherit;
        padding: 8px 12px;
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        min-width: 240px;
        min-height: 36px;
      }
      button {
        font: inherit;
        padding: 8px 14px;
        border-radius: 6px;
        border: 1px solid #cbd5e1;
        background: #ffffff;
        cursor: pointer;
      }
    </style>
    ${headExtra}
  </head>
  <body>
    ${body}
  </body>
</html>`;
}

function renderRoute(pathname: string, searchParams?: URLSearchParams): string {
  switch (pathname) {
    case '/amazon':
      return htmlPage(
        'ShopMart — Online Store',
        `
        <header role="banner">
          <strong style="font-size: 18px;">ShopMart</strong>
          <form role="search" action="/s" method="get" style="display:flex;gap:8px;flex:1;max-width:600px;">
            <input
              id="twotabsearchtextbox"
              type="search"
              name="field-keywords"
              role="searchbox"
              aria-label="Search Amazon"
              placeholder="Search products, brands, and more"
              style="flex:1;"
            />
            <button id="nav-search-submit-button" type="submit">Search</button>
          </form>
        </header>
        <main>
          <h1>Featured Deals</h1>
          <p>Browse electronics, books, and everyday essentials.</p>
          <p><a id="to-product-1" href="/amazon/product-1">View Headphones Deal</a></p>
        </main>
        `,
      );

    case '/amazon/product-1':
      return htmlPage(
        'ShopMart — Wireless Headphones',
        `
        <header role="banner">
          <strong style="font-size: 18px;">ShopMart</strong>
          <form role="search" action="/s" method="get" style="display:flex;gap:8px;flex:1;max-width:600px;">
            <input
              id="twotabsearchtextbox"
              type="search"
              name="field-keywords"
              role="searchbox"
              aria-label="Search Amazon"
              placeholder="Search products, brands, and more"
              style="flex:1;"
            />
            <button id="nav-search-submit-button" type="submit">Search</button>
          </form>
        </header>
        <main>
          <h1>Wireless Headphones</h1>
          <p>Product detail page 1.</p>
          <p><a id="to-product-2" href="/amazon/product-2">View Earbuds Pro</a></p>
        </main>
        `,
      );

    case '/amazon/product-2':
      return htmlPage(
        'ShopMart — Earbuds Pro',
        `
        <header role="banner">
          <strong style="font-size: 18px;">ShopMart</strong>
          <form role="search" action="/s" method="get" style="display:flex;gap:8px;flex:1;max-width:600px;">
            <input
              id="twotabsearchtextbox"
              type="search"
              name="field-keywords"
              role="searchbox"
              aria-label="Search Amazon"
              placeholder="Search products, brands, and more"
              style="flex:1;"
            />
            <button id="nav-search-submit-button" type="submit">Search</button>
          </form>
        </header>
        <main>
          <h1>Earbuds Pro</h1>
          <p>Product detail page 2.</p>
        </main>
        `,
      );

    case '/delayed':
      return htmlPage(
        'Delayed Hydration Store',
        `
        <header role="banner">
          <strong>HydrateApp</strong>
          <div id="mount-point" style="flex:1;">Loading search...</div>
        </header>
        <main style="height: 2000px;">
          <h1>Catalog</h1>
          <p>Content below header.</p>
          <button id="interaction-target" type="button" style="margin-top: 24px;">
            Browse categories
          </button>
        </main>
        <script>
          setTimeout(() => {
            const mount = document.getElementById('mount-point');
            if (!mount) return;
            mount.innerHTML = '';
            const form = document.createElement('form');
            form.setAttribute('role', 'search');
            form.style.display = 'flex';
            form.style.gap = '8px';
            const input = document.createElement('input');
            input.id = 'delayed-search';
            input.type = 'search';
            input.name = 'q';
            input.setAttribute('aria-label', 'Search catalog');
            input.placeholder = 'Search catalog...';
            input.style.width = '320px';
            const btn = document.createElement('button');
            btn.type = 'submit';
            btn.textContent = 'Go';
            form.appendChild(input);
            form.appendChild(btn);
            mount.appendChild(form);
          }, 600);
        </script>
        `,
      );

    case '/shadow':
      return htmlPage(
        'Forum — Open Shadow DOM',
        `
        <header role="banner">
          <strong>ForumHub</strong>
          <forum-search-box id="shadow-host" style="display:block;flex:1;max-width:460px;"></forum-search-box>
        </header>
        <main>
          <h1>Popular Discussions</h1>
          <p>Community posts and threads.</p>
        </main>
        <script>
          class ForumSearchBox extends HTMLElement {
            constructor() {
              super();
              const shadow = this.attachShadow({ mode: 'open' });
              const style = document.createElement('style');
              style.textContent =
                'form { display: flex; gap: 8px; } input { width: 100%; height: 36px; padding: 6px 12px; border: 1px solid #cbd5e1; border-radius: 6px; font: inherit; }';
              const form = document.createElement('form');
              form.setAttribute('role', 'search');
              const input = document.createElement('input');
              input.id = 'shadow-search';
              input.type = 'search';
              input.setAttribute('aria-label', 'Search ForumHub');
              input.placeholder = 'Search discussions';
              form.appendChild(input);
              shadow.appendChild(style);
              shadow.appendChild(form);
            }
          }
          customElements.define('forum-search-box', ForumSearchBox);
        </script>
        `,
      );

    case '/spa':
    case '/spa/catalog':
    case '/spa/watch':
      return htmlPage(
        'StreamApp SPA',
        `
        <header role="banner" id="spa-header">
          <strong>StreamApp</strong>
          <nav style="display:flex;gap:12px;">
            <a href="/spa" id="nav-home">Home</a>
            <a href="/spa/catalog" id="nav-catalog">Catalog</a>
            <a href="#section-2" id="nav-hash">Section 2</a>
            <a href="/spa/watch?v=123" id="nav-watch">Watch</a>
          </nav>
          <div id="spa-search-slot" style="margin-left:auto;"></div>
        </header>
        <main id="spa-main" style="min-height: 1200px;">
          <div id="spa-view"></div>
          <section id="section-2" style="margin-top: 240px;">
            <h2>Section 2</h2>
          </section>
        </main>
        <script>
          function renderSpa(path) {
            const slot = document.getElementById('spa-search-slot');
            const view = document.getElementById('spa-view');
            if (!slot || !view) return;

            slot.innerHTML = '';
            view.innerHTML = '';

            const form = document.createElement('form');
            form.setAttribute('role', 'search');
            const input = document.createElement('input');
            input.type = 'search';
            input.setAttribute('aria-label', 'Search StreamApp');
            input.placeholder = 'Search StreamApp';
            input.style.width = '280px';

            if (path.startsWith('/spa/catalog')) {
              input.id = 'spa-search-catalog';
              const h1 = document.createElement('h1');
              h1.textContent = 'Catalog View';
              const watchLink = document.createElement('a');
              watchLink.id = 'view-go-watch';
              watchLink.href = '/spa/watch?v=123';
              watchLink.textContent = 'Open Video Player';
              watchLink.addEventListener('click', (e) => {
                e.preventDefault();
                window.spaNavigate('/spa/watch?v=123');
              });
              view.appendChild(h1);
              view.appendChild(watchLink);
            } else if (path.startsWith('/spa/watch')) {
              input.id = 'spa-search-watch';
              const h1 = document.createElement('h1');
              h1.textContent = 'Now Playing';
              const video = document.createElement('video');
              video.id = 'spa-video-player';
              video.setAttribute('controls', '');
              video.style.display = 'block';
              video.style.width = '960px';
              video.style.height = '540px';
              video.style.background = '#0f172a';
              view.appendChild(h1);
              view.appendChild(video);
            } else {
              input.id = 'spa-search-home';
              const h1 = document.createElement('h1');
              h1.textContent = 'Home View';
              const catalogLink = document.createElement('a');
              catalogLink.id = 'view-go-catalog';
              catalogLink.href = '/spa/catalog';
              catalogLink.textContent = 'Browse Catalog';
              catalogLink.addEventListener('click', (e) => {
                e.preventDefault();
                window.spaNavigate('/spa/catalog');
              });
              view.appendChild(h1);
              view.appendChild(catalogLink);
            }

            form.appendChild(input);
            slot.appendChild(form);
          }

          window.spaNavigate = function (nextUrl) {
            history.pushState({}, '', nextUrl);
            renderSpa(window.location.pathname);
          };

          document.getElementById('nav-home')?.addEventListener('click', (e) => {
            e.preventDefault();
            window.spaNavigate('/spa');
          });
          document.getElementById('nav-catalog')?.addEventListener('click', (e) => {
            e.preventDefault();
            window.spaNavigate('/spa/catalog');
          });
          document.getElementById('nav-watch')?.addEventListener('click', (e) => {
            e.preventDefault();
            window.spaNavigate('/spa/watch?v=123');
          });

          renderSpa(window.location.pathname);
        </script>
        `,
      );

    case '/trap/login':
      return htmlPage(
        'Sign In',
        `
        <main>
          <h1>Sign in to your account</h1>
          <form action="/login" method="post" style="display:flex;flex-direction:column;gap:12px;max-width:340px;">
            <label>
              Username or email
              <input id="login-username" type="text" name="username" autocomplete="username" />
            </label>
            <label>
              Password
              <input id="login-password" type="password" name="password" autocomplete="current-password" />
            </label>
            <button type="submit">Sign in</button>
          </form>
        </main>
        `,
      );

    case '/trap/checkout':
      return htmlPage(
        'Checkout',
        `
        <main>
          <h1>Payment details</h1>
          <form action="/checkout" method="post" style="display:flex;flex-direction:column;gap:12px;max-width:360px;">
            <label>
              Card number
              <input id="cc-number" type="text" name="cardnumber" autocomplete="cc-number" placeholder="1234 5678 9012 3456" />
            </label>
            <label>
              CVV
              <input id="cc-cvv" type="text" name="cvv" autocomplete="cc-csc" placeholder="123" />
            </label>
            <button type="submit">Pay now</button>
          </form>
        </main>
        `,
      );

    case '/trap/newsletter':
      return htmlPage(
        'Editorial Blog',
        `
        <main>
          <h1>Latest Articles</h1>
          <p>Read our latest engineering essays without a site search bar.</p>
        </main>
        <footer style="margin-top: 80px; padding: 24px; background: #fff; border-top: 1px solid #e2e8f0;">
          <form action="/subscribe" method="post" style="display:flex;gap:8px;align-items:center;">
            <label for="newsletter-email">Subscribe to our newsletter</label>
            <input id="newsletter-email" type="text" name="newsletter" placeholder="Enter your email for updates" />
            <button type="submit">Subscribe</button>
          </form>
        </footer>
        `,
      );

    case '/trap/comment':
      return htmlPage(
        'Article Discussion',
        `
        <main>
          <h1>Understanding Browser Focus</h1>
          <p>Share your thoughts below.</p>
          <form action="/comment" method="post" style="display:flex;flex-direction:column;gap:10px;max-width:480px;">
            <label for="comment-box">Leave a comment</label>
            <textarea id="comment-box" name="comment" rows="4" placeholder="Write a comment..."></textarea>
            <button type="submit">Post comment</button>
          </form>
        </main>
        `,
      );

    case '/trap/collapsed-icon':
      return htmlPage(
        'Minimal Site — Collapsed Search',
        `
        <header role="banner" style="justify-content:space-between;">
          <strong>MinimalBrand</strong>
          <button id="search-icon-btn" type="button" aria-label="Open search">
            🔍
          </button>
        </header>
        <main>
          <h1>Welcome</h1>
          <p>The search bar is collapsed behind an icon button.</p>
        </main>
        `,
      );

    case '/trap/modal':
      return htmlPage(
        'Modal Overlay Page',
        `
        <header role="banner">
          <strong>NewsPortal</strong>
          <form role="search" style="display:flex;gap:8px;">
            <input id="behind-modal-search" type="search" aria-label="Search site" placeholder="Search..." />
            <button type="submit">Search</button>
          </form>
        </header>
        <main>
          <h1>Headlines</h1>
        </main>
        <div
          id="blocking-dialog"
          role="dialog"
          aria-modal="true"
          aria-label="Cookie preferences"
          style="position:fixed;left:15%;top:15%;width:70%;height:60%;background:#fff;border:2px solid #0f172a;padding:24px;z-index:1000;"
        >
          <h2>Privacy Notice</h2>
          <p>Please review your preferences before continuing.</p>
          <button type="button" id="accept-modal">Accept</button>
        </div>
        `,
      );

    case '/trap/video':
      return htmlPage(
        'Video Watch Page',
        `
        <header role="banner">
          <strong>ClipTube</strong>
          <form role="search" style="display:flex;gap:8px;">
            <input id="video-page-search" type="search" aria-label="Search videos" placeholder="Search videos..." />
            <button type="submit">Search</button>
          </form>
        </header>
        <main>
          <video
            id="main-player"
            controls
            style="display:block;width:960px;height:540px;background:#0f172a;"
          ></video>
        </main>
        `,
      );

    case '/already-focused':
      return htmlPage(
        'Already Focused Page',
        `
        <header role="banner">
          <strong>NoteWorkspace</strong>
          <form role="search" style="display:flex;gap:8px;">
            <input id="secondary-search" type="search" aria-label="Search notes" placeholder="Search notes..." />
            <button type="submit">Search</button>
          </form>
        </header>
        <main>
          <h1>Quick Entry</h1>
          <label for="prefilled-input">Title</label>
          <input id="prefilled-input" type="text" name="title" placeholder="Document title" />
        </main>
        <script>
          document.getElementById('prefilled-input').focus();
        </script>
        `,
      );

    case '/custom-picker':
      return htmlPage(
        'Custom Box Page',
        `
        <header role="banner">
          <strong>CustomApp</strong>
        </header>
        <main style="margin-top: 120px;">
          <h1>Workspace Jump</h1>
          <p>This box has generic attributes so Just Start Typing will not auto-focus it without pinning.</p>
          <input
            id="custom-jump"
            data-testid="custom-jump"
            type="text"
            value=""
            style="width:280px;height:38px;"
          />
        </main>
        `,
      );

    case '/shadow-picker':
      return htmlPage(
        'Shadow Picker Page',
        `
        <header role="banner">
          <strong>ShadowPickerApp</strong>
        </header>
        <main style="margin-top: 120px;">
          <h1>Open Shadow Input</h1>
          <shadow-picker-widget id="picker-shadow-host" style="display:block;width:320px;"></shadow-picker-widget>
        </main>
        <script>
          class ShadowPickerWidget extends HTMLElement {
            constructor() {
              super();
              const sr = this.attachShadow({ mode: 'open' });
              const input = document.createElement('input');
              input.id = 'shadow-custom-jump';
              input.type = 'text';
              input.style.width = '280px';
              input.style.height = '38px';
              input.style.padding = '8px 12px';
              input.style.border = '1px solid #cbd5e1';
              input.style.borderRadius = '6px';
              sr.appendChild(input);
            }
          }
          customElements.define('shadow-picker-widget', ShadowPickerWidget);
        </script>
        `,
      );

    case '/override-hydration': {
      const shouldMount = searchParams?.get('mount') !== 'false';
      return htmlPage(
        'Override Hydration Precedence',
        `
        <header role="banner">
          <strong>OverrideWaitApp</strong>
          <form role="search" style="display:flex;gap:8px;">
            <input id="fallback-search" type="search" aria-label="Search fallback" placeholder="Search fallback" />
            <button type="submit">Go</button>
          </form>
        </header>
        <main style="margin-top: 80px;">
          <div id="late-mount"></div>
        </main>
        <script>
          if (${shouldMount ? 'true' : 'false'}) {
            setTimeout(() => {
              const mount = document.getElementById('late-mount');
              if (!mount) return;
              const pinned = document.createElement('input');
              pinned.id = 'late-pinned-input';
              pinned.type = 'text';
              pinned.style.width = '280px';
              pinned.style.height = '38px';
              mount.appendChild(pinned);
            }, 450);
          }
        </script>
        `,
      );
    }

    default:
      return htmlPage(
        'Not Found',
        `<main><h1>404</h1><p>Unknown route: ${pathname}</p></main>`,
      );
  }
}

export async function startFixtureServer(): Promise<FixtureServer> {
  const server = http.createServer((req, res) => {
    const rawUrl = req.url ?? '/';
    const parsed = new URL(rawUrl, 'http://127.0.0.1');
    const html = renderRoute(parsed.pathname, parsed.searchParams);

    res.statusCode = html.includes('Unknown route:') ? 404 : 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(html);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address() as AddressInfo;
  const port = addr.port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const localhostUrl = `http://localhost:${port}`;

  return {
    baseUrl,
    localhostUrl,
    port,
    url: (pathname: string, useLocalhost = false) =>
      `${useLocalhost ? localhostUrl : baseUrl}${pathname.startsWith('/') ? pathname : `/${pathname}`}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
