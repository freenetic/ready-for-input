/* global chrome, createImageBitmap, document, window */
import http from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { chromium } from '@playwright/test';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const DIST = resolve(ROOT, 'dist');
const OUT_DIR = resolve(ROOT, 'store-assets');
const ICON_SVG = readFileSync(resolve(ROOT, 'scripts/icon.svg'), 'utf8');

// Pure-Node 24-bit RGB (no alpha channel, colorType = 2) PNG encoder for CWS compliance
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = (CRC_TABLE[(c ^ (buf[i] ?? 0)) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbPng(width, height, rgbBuffer) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // Bit depth 8
  ihdr[9] = 2; // Color type 2 = Truecolor RGB (ZERO alpha channel)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // Filter None
    rgbBuffer.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

async function convertPngBufferToRgb24(converterPage, pngBuffer, expectedW, expectedH) {
  const b64 = pngBuffer.toString('base64');
  const { width, height, rgbBase64 } = await converterPage.evaluate(
    async ({ dataUrl, w, h }) => {
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const bmp = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bmp, 0, 0, w, h);
      bmp.close();

      const img = ctx.getImageData(0, 0, w, h).data;
      const rgb = new Uint8Array(w * h * 3);
      for (let i = 0, j = 0; i < img.length; i += 4, j += 3) {
        rgb[j] = img[i];
        rgb[j + 1] = img[i + 1];
        rgb[j + 2] = img[i + 2];
      }

      let binary = '';
      const chunkSize = 0x8000;
      for (let i = 0; i < rgb.length; i += chunkSize) {
        binary += String.fromCharCode(...rgb.subarray(i, i + chunkSize));
      }
      return { width: w, height: h, rgbBase64: btoa(binary) };
    },
    { dataUrl: `data:image/png;base64,${b64}`, w: expectedW, h: expectedH },
  );

  const rgbBuf = Buffer.from(rgbBase64, 'base64');
  const outPng = encodeRgbPng(width, height, rgbBuf);

  // Strict CWS sanity check: exact dimensions & colorType === 2 (RGB, no alpha)
  const wCheck = outPng.readUInt32BE(16);
  const hCheck = outPng.readUInt32BE(20);
  const colorType = outPng[25];
  if (wCheck !== expectedW || hCheck !== expectedH || colorType !== 2) {
    throw new Error(
      `PNG verification failed: got ${wCheck}x${hCheck} colorType=${colorType}`,
    );
  }
  return outPng;
}

function startDemoServer() {
  const storefrontHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Northstar Gear — Online Store</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; }
    header { background: #1e293b; color: #fff; padding: 14px 24px; display: flex; align-items: center; gap: 20px; }
    .logo { font-weight: 800; font-size: 18px; letter-spacing: -0.02em; white-space: nowrap; }
    .logo span { color: #7dd3fc; }
    form { flex: 1; max-width: 560px; display: flex; gap: 0; }
    #twotabsearchtextbox {
      flex: 1; height: 40px; padding: 0 14px; border: 2px solid #6366f1; border-right: 0;
      border-radius: 8px 0 0 8px; font-size: 15px; color: #0f172a; background: #fff;
      outline: none; box-shadow: 0 0 0 4px rgba(99, 102, 241, 0.35);
    }
    .search-btn {
      height: 40px; padding: 0 18px; border: none; border-radius: 0 8px 8px 0;
      background: #4f46e5; color: #fff; font-weight: 600; font-size: 14px;
    }
    .nav-links { display: flex; gap: 16px; font-size: 13px; color: #cbd5e1; margin-left: auto; }
    main { padding: 24px; max-width: 960px; }
    h2 { margin: 0 0 14px; font-size: 18px; color: #0f172a; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; }
    .thumb { height: 96px; border-radius: 8px; background: linear-gradient(135deg, #e0e7ff, #f1f5f9); margin-bottom: 12px; }
    .title { font-weight: 600; font-size: 14px; margin-bottom: 4px; }
    .price { color: #4338ca; font-weight: 700; font-size: 14px; }
  </style>
</head>
<body>
  <header role="banner">
    <div class="logo">Northstar<span>Gear</span></div>
    <form role="search" action="/s" method="get">
      <input id="twotabsearchtextbox" type="search" role="searchbox" aria-label="Search store" placeholder="Search headphones, keyboards, backpacks..." />
      <button class="search-btn" type="submit">Search</button>
    </form>
    <div class="nav-links"><span>Deals</span><span>Orders</span><span>Cart (0)</span></div>
  </header>
  <main>
    <h2>Popular Gear</h2>
    <div class="grid">
      <div class="card"><div class="thumb"></div><div class="title">Studio Wireless Headphones</div><div class="price">$189.00</div></div>
      <div class="card"><div class="thumb"></div><div class="title">Compact Mechanical Keyboard</div><div class="price">$129.00</div></div>
      <div class="card"><div class="thumb"></div><div class="title">USB-C Travel Dock</div><div class="price">$64.00</div></div>
      <div class="card"><div class="thumb"></div><div class="title">4K Desk Monitor Light</div><div class="price">$79.00</div></div>
      <div class="card"><div class="thumb"></div><div class="title">Ergonomic Vertical Mouse</div><div class="price">$58.00</div></div>
      <div class="card"><div class="thumb"></div><div class="title">Minimalist Laptop Sleeve</div><div class="price">$39.00</div></div>
    </div>
  </main>
</body>
</html>`;

  const pickerHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Workspace Docs — Custom Box Demo</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; }
    header { background: #ffffff; border-bottom: 1px solid #e2e8f0; padding: 14px 24px; display: flex; align-items: center; justify-content: space-between; margin-top: 56px; }
    .brand { font-weight: 700; font-size: 17px; color: #0f172a; }
    main { max-width: 820px; margin: 28px auto; padding: 0 24px; }
    .panel { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 24px; box-shadow: 0 2px 8px rgba(15,23,42,0.04); }
    h1 { margin: 0 0 8px; font-size: 20px; }
    p { margin: 0 0 18px; color: #475569; font-size: 14px; }
    #custom-jump {
      width: 100%; height: 44px; padding: 0 14px; border: 1px solid #94a3b8;
      border-radius: 8px; font-size: 15px; background: #fff; color: #0f172a;
    }
    .list { margin-top: 20px; display: grid; gap: 10px; }
    .row { padding: 12px 14px; border-radius: 8px; background: #f1f5f9; font-size: 13.5px; color: #334155; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  <header>
    <div class="brand">Internal Knowledge Base</div>
    <div style="font-size: 13px; color: #64748b;">v4.2 Workspace</div>
  </header>
  <main>
    <div class="panel">
      <h1>Quick Command &amp; Lookup</h1>
      <p>Type a ticket ID, runbook title, or component name to jump directly to it.</p>
      <input id="custom-jump" type="text" placeholder="Enter ticket ID or runbook..." />
      <div class="list">
        <div class="row"><span>OPS-142 · Release Checklist</span><span>Updated 2h ago</span></div>
        <div class="row"><span>ENG-884 · Keyboard Navigation Guide</span><span>Updated yesterday</span></div>
        <div class="row"><span>SEC-019 · Manifest V3 Permissions Audit</span><span>Updated 3d ago</span></div>
      </div>
    </div>
  </main>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (url.pathname === '/picker-demo') {
      res.end(pickerHtml);
      return;
    }
    res.end(storefrontHtml);
  });

  return new Promise((resolvePromise) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolvePromise({
        port: addr.port,
        url: (p) => `http://127.0.0.1:${addr.port}${p}`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

function buildShowcaseHtml({
  badge,
  headline,
  subhead,
  primaryImgB64,
  secondaryImgB64,
  darkTheme = false,
  pills = [],
}) {
  const bg = darkTheme
    ? 'linear-gradient(135deg, #0b1120 0%, #172554 55%, #1e1b4b 100%)'
    : 'linear-gradient(135deg, #eef2ff 0%, #f8fafc 48%, #e0f2fe 100%)';
  const titleColor = darkTheme ? '#f8fafc' : '#0f172a';
  const subColor = darkTheme ? '#cbd5e1' : '#475569';
  const badgeBg = darkTheme ? 'rgba(99, 102, 241, 0.25)' : '#e0e7ff';
  const badgeColor = darkTheme ? '#c7d2fe' : '#3730a3';
  const pillBg = darkTheme ? 'rgba(15, 23, 42, 0.72)' : 'rgba(255, 255, 255, 0.9)';
  const pillBorder = darkTheme ? 'rgba(148, 163, 184, 0.28)' : '#cbd5e1';
  const pillText = darkTheme ? '#e2e8f0' : '#1e293b';

  const pillsHtml =
    pills.length > 0
      ? `<div class="pills">${pills.map((p) => `<span class="pill">${p}</span>`).join('')}</div>`
      : '';

  const secondaryHtml = secondaryImgB64
    ? `<div class="popup-float">
         <img src="data:image/png;base64,${secondaryImgB64}" alt="Extension Popup" />
       </div>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; }
    html, body {
      width: 1280px;
      height: 800px;
      margin: 0;
      padding: 0;
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: ${bg};
    }
    .canvas {
      width: 1280px;
      height: 800px;
      padding: 40px 56px 36px;
      display: flex;
      flex-direction: column;
      gap: 22px;
    }
    .hero {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 24px;
    }
    .hero-copy {
      max-width: 900px;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 5px 12px;
      border-radius: 999px;
      background: ${badgeBg};
      color: ${badgeColor};
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.02em;
      text-transform: uppercase;
      margin-bottom: 10px;
    }
    .badge svg { width: 18px; height: 18px; display: block; }
    h1 {
      margin: 0;
      font-size: 38px;
      line-height: 1.15;
      letter-spacing: -0.025em;
      color: ${titleColor};
      font-weight: 800;
    }
    .subhead {
      margin: 8px 0 0;
      font-size: 17px;
      line-height: 1.4;
      color: ${subColor};
      font-weight: 500;
    }
    .pills {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 12px;
    }
    .pill {
      padding: 5px 11px;
      border-radius: 999px;
      background: ${pillBg};
      border: 1px solid ${pillBorder};
      color: ${pillText};
      font-size: 12.5px;
      font-weight: 600;
    }
    .stage {
      position: relative;
      flex: 1;
      min-height: 0;
      display: flex;
      align-items: stretch;
      justify-content: center;
    }
    .browser-frame {
      width: 100%;
      height: 100%;
      border-radius: 16px;
      overflow: hidden;
      border: 1px solid ${darkTheme ? 'rgba(148, 163, 184, 0.28)' : 'rgba(15, 23, 42, 0.14)'};
      box-shadow: 0 24px 60px rgba(15, 23, 42, ${darkTheme ? '0.55' : '0.16'});
      background: ${darkTheme ? '#0b1120' : '#ffffff'};
      display: flex;
      flex-direction: column;
    }
    .chrome-bar {
      height: 36px;
      padding: 0 14px;
      display: flex;
      align-items: center;
      gap: 8px;
      background: ${darkTheme ? '#111827' : '#f1f5f9'};
      border-bottom: 1px solid ${darkTheme ? '#1e293b' : '#e2e8f0'};
      flex-shrink: 0;
    }
    .dot { width: 10px; height: 10px; border-radius: 50%; }
    .dot-r { background: #f87171; }
    .dot-y { background: #fbbf24; }
    .dot-g { background: #34d399; }
    .url-pill {
      margin-left: 10px;
      padding: 3px 12px;
      border-radius: 999px;
      background: ${darkTheme ? '#1e293b' : '#ffffff'};
      color: ${darkTheme ? '#94a3b8' : '#64748b'};
      font-size: 12px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .frame-body {
      flex: 1;
      min-height: 0;
      overflow: hidden;
      background: ${darkTheme ? '#0b1120' : '#f8fafc'};
    }
    .frame-body img {
      width: 100%;
      height: auto;
      display: block;
    }
    .popup-float {
      position: absolute;
      top: 46px;
      right: 26px;
      width: 342px;
      border-radius: 14px;
      overflow: hidden;
      border: 1px solid rgba(15, 23, 42, 0.16);
      box-shadow: 0 22px 50px rgba(15, 23, 42, 0.28);
      background: #f8fafc;
    }
    .popup-float img {
      width: 100%;
      height: auto;
      display: block;
    }
  </style>
</head>
<body>
  <div class="canvas">
    <div class="hero">
      <div class="hero-copy">
        <div class="badge">${ICON_SVG}<span>${badge}</span></div>
        <h1>${headline}</h1>
        <p class="subhead">${subhead}</p>
        ${pillsHtml}
      </div>
    </div>
    <div class="stage">
      <div class="browser-frame">
        <div class="chrome-bar">
          <span class="dot dot-r"></span>
          <span class="dot dot-y"></span>
          <span class="dot dot-g"></span>
          <span class="url-pill">${darkTheme ? 'Ready for Input — Settings (Dark Mode)' : 'Ready for Input · Chrome Extension'}</span>
        </div>
        <div class="frame-body">
          <img src="data:image/png;base64,${primaryImgB64}" alt="Showcase" />
        </div>
      </div>
      ${secondaryHtml}
    </div>
  </div>
</body>
</html>`;
}

function buildPromoTileHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; }
    html, body {
      width: 440px;
      height: 280px;
      margin: 0;
      padding: 0;
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: linear-gradient(135deg, #312e81 0%, #4338ca 48%, #2563eb 100%);
      color: #ffffff;
    }
    .tile {
      width: 440px;
      height: 280px;
      padding: 28px 32px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      gap: 14px;
      position: relative;
    }
    .glow {
      position: absolute;
      width: 260px;
      height: 260px;
      border-radius: 50%;
      background: radial-gradient(circle, rgba(125, 211, 252, 0.25) 0%, rgba(125, 211, 252, 0) 70%);
      top: -40px;
      left: 90px;
      pointer-events: none;
    }
    .icon-wrap {
      width: 78px;
      height: 78px;
      border-radius: 20px;
      box-shadow: 0 14px 32px rgba(15, 23, 42, 0.35);
      position: relative;
      z-index: 1;
    }
    .icon-wrap svg { width: 78px; height: 78px; display: block; }
    h1 {
      margin: 0;
      font-size: 30px;
      font-weight: 800;
      letter-spacing: -0.025em;
      line-height: 1.15;
      position: relative;
      z-index: 1;
    }
    p {
      margin: 0;
      font-size: 14.5px;
      line-height: 1.38;
      color: #e0e7ff;
      max-width: 340px;
      font-weight: 500;
      position: relative;
      z-index: 1;
    }
  </style>
</head>
<body>
  <div class="tile">
    <div class="glow"></div>
    <div class="icon-wrap">${ICON_SVG}</div>
    <h1>Ready for Input</h1>
    <p>Auto-focus the primary text box on page load—ready to type or dictate, 100% private.</p>
  </div>
</body>
</html>`;
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const server = await startDemoServer();

  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    viewport: { width: 1168, height: 600 },
    deviceScaleFactor: 1,
    args: [
      `--disable-extensions-except=${DIST}`,
      `--load-extension=${DIST}`,
    ],
  });

  try {
    let [sw] = context.serviceWorkers();
    if (!sw) {
      sw = await context.waitForEvent('serviceworker', { timeout: 15_000 });
    }
    const extensionId = new URL(sw.url()).hostname;

    const converterPage = await context.newPage();
    await converterPage.goto('about:blank');

    // --- Capture 1: Real Storefront auto-focused + Real Popup ---
    const storePage = await context.newPage();
    await storePage.setViewportSize({ width: 1168, height: 540 });
    await storePage.goto(server.url('/store'));
    await storePage.bringToFront();
    await storePage.waitForFunction(
      () => document.activeElement?.id === 'twotabsearchtextbox',
      { timeout: 5_000 },
    );
    await storePage.keyboard.type('wireless headphones');

    const storeShot = await storePage.screenshot({ type: 'png' });

    const storeTabId = await sw.evaluate(async () => {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      return tabs[0]?.id ?? null;
    });

    const popupPage = await context.newPage();
    await popupPage.setViewportSize({ width: 340, height: 420 });
    await popupPage.goto(
      `chrome-extension://${extensionId}/src/popup/index.html?tabId=${storeTabId}`,
    );
    await popupPage.waitForSelector('.rfi-popup__hostname');
    await popupPage.evaluate(() => {
      const el = document.querySelector('.rfi-popup__hostname');
      if (el) el.textContent = 'northstargear.com';
    });
    const popupBox = await popupPage.locator('.rfi-popup').boundingBox();
    const popupShot = await popupPage.screenshot({
      type: 'png',
      clip: popupBox
        ? {
            x: Math.floor(popupBox.x),
            y: Math.floor(popupBox.y),
            width: Math.ceil(popupBox.width),
            height: Math.ceil(popupBox.height),
          }
        : undefined,
    });
    await popupPage.close();
    await storePage.close();

    // --- Capture 2: Real Element Picker HUD + Hover Highlight ---
    const pickerPage = await context.newPage();
    await pickerPage.setViewportSize({ width: 1168, height: 540 });
    await context.route('https://wiki.internal.example/**', async (route) => {
      const resp = await fetch(server.url('/picker-demo'));
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: await resp.text(),
      });
    });
    await pickerPage.goto('https://wiki.internal.example/docs');
    await pickerPage.bringToFront();
    await pickerPage.waitForTimeout(300);

    const pickerTabId = await sw.evaluate(async () => {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      return tabs[0]?.id ?? null;
    });
    await sw.evaluate(async (tabId) => {
      await chrome.tabs.sendMessage(tabId, { type: 'rfi:start-picker' });
    }, pickerTabId);

    await pickerPage.waitForSelector('div[data-rfi-picker="true"]', {
      state: 'attached',
    });
    await pickerPage.locator('#custom-jump').hover();
    await pickerPage.waitForTimeout(150);
    const pickerShot = await pickerPage.screenshot({ type: 'png' });
    await pickerPage.close();

    // --- Seed clean demo settings for Options captures (Light & Dark) ---
    await sw.evaluate(async () => {
      await chrome.storage.sync.set({
        rfi_config_v1: {
          schemaVersion: 1,
          enabled: true,
          siteMode: 'blocklist',
          focusFrequency: 'per_site',
          targetCategories: ['search', 'prompt', 'filter'],
          hydrationTimeoutMs: 2500,
          settleDelayMs: 0,
          spaRefocus: true,
          highlightRing: true,
          builtinExclusions: true,
        },
        rfi_paused_v1: {
          schemaVersion: 1,
          hosts: ['docs.internal.example', 'news.ycombinator.com'],
        },
        rfi_overrides_v1: {
          schemaVersion: 1,
          selectors: {
            'wiki.internal.example': '#custom-jump',
          },
        },
      });
    });

    // --- Capture 3: Real Options Page (Light Mode, scrolled cleanly to Behavior Settings) ---
    const optLightPage = await context.newPage();
    await optLightPage.emulateMedia({ colorScheme: 'light' });
    await optLightPage.setViewportSize({ width: 1168, height: 540 });
    await optLightPage.goto(
      `chrome-extension://${extensionId}/src/options/index.html`,
    );
    await optLightPage.waitForSelector('#rfi-behavior-heading');
    await optLightPage.evaluate(() => {
      const heading = document.getElementById('rfi-behavior-heading');
      const section = heading?.closest('section');
      if (section) {
        const top = section.getBoundingClientRect().top + window.scrollY - 16;
        window.scrollTo(0, Math.max(0, top));
      }
    });
    await optLightPage.waitForTimeout(150);
    const optLightShot = await optLightPage.screenshot({ type: 'png' });
    await optLightPage.close();

    // --- Capture 4: Real Options Page (Dark Mode, top view showing Paused Sites & Pinned Boxes) ---
    const optDarkPage = await context.newPage();
    await optDarkPage.emulateMedia({ colorScheme: 'dark' });
    await optDarkPage.setViewportSize({ width: 1168, height: 540 });
    await optDarkPage.goto(
      `chrome-extension://${extensionId}/src/options/index.html`,
    );
    await optDarkPage.waitForSelector('#rfi-paused-heading');
    await optDarkPage.waitForTimeout(150);
    const optDarkShot = await optDarkPage.screenshot({ type: 'png' });
    await optDarkPage.close();

    // --- Render Showcase Compositions at 1280x800 and convert to 24-bit RGB PNG ---
    const renderPage = await context.newPage();

    const showcases = [
      {
        filename: 'screenshot-1-instant-focus.png',
        html: buildShowcaseHtml({
          badge: 'Ready for Input',
          headline: 'Open any site. Ready for input.',
          subhead:
            'Automatically focuses the primary search, filter, or AI prompt box—ready to type or dictate right away.',
          primaryImgB64: storeShot.toString('base64'),
          secondaryImgB64: popupShot.toString('base64'),
        }),
      },
      {
        filename: 'screenshot-2-element-picker.png',
        html: buildShowcaseHtml({
          badge: 'Custom Pinned Boxes',
          headline: 'Pin any text box in two clicks.',
          subhead:
            'Click Pick box on this site, then click any input—including open Shadow DOM fields.',
          primaryImgB64: pickerShot.toString('base64'),
        }),
      },
      {
        filename: 'screenshot-3-options-light.png',
        html: buildShowcaseHtml({
          badge: 'Smart Frequency Controls',
          headline: 'Focuses once per site — never nags.',
          subhead:
            'Choose First page per site, First page per tab only, or Every page load in Settings.',
          primaryImgB64: optLightShot.toString('base64'),
        }),
      },
      {
        filename: 'screenshot-4-options-dark.png',
        html: buildShowcaseHtml({
          badge: 'Privacy-First & Dark Mode',
          headline: 'Private by design. Zero data collected.',
          subhead:
            '100% offline inside your browser with minimal permissions, paused sites, and JSON backup.',
          primaryImgB64: optDarkShot.toString('base64'),
          darkTheme: true,
          pills: [
            'Zero telemetry',
            'No accounts or servers',
            'Minimal MV3 permissions',
            'Automatic dark mode',
          ],
        }),
      },
    ];

    await renderPage.setViewportSize({ width: 1280, height: 800 });
    for (const item of showcases) {
      await renderPage.setContent(item.html, { waitUntil: 'load' });
      const rawPng = await renderPage.screenshot({ type: 'png' });
      const rgb24Png = await convertPngBufferToRgb24(
        converterPage,
        rawPng,
        1280,
        800,
      );
      const outPath = resolve(OUT_DIR, item.filename);
      writeFileSync(outPath, rgb24Png);
      console.log(
        `[store-assets] Wrote ${outPath} (1280x800, 24-bit RGB, ${rgb24Png.length} bytes)`,
      );
    }

    // --- Render 440x280 Small Promo Tile ---
    await renderPage.setViewportSize({ width: 440, height: 280 });
    await renderPage.setContent(buildPromoTileHtml(), { waitUntil: 'load' });
    const rawPromo = await renderPage.screenshot({ type: 'png' });
    const rgb24Promo = await convertPngBufferToRgb24(
      converterPage,
      rawPromo,
      440,
      280,
    );
    const promoPath = resolve(OUT_DIR, 'promo-small-440x280.png');
    writeFileSync(promoPath, rgb24Promo);
    console.log(
      `[store-assets] Wrote ${promoPath} (440x280, 24-bit RGB, ${rgb24Promo.length} bytes)`,
    );

    await renderPage.close();
    await converterPage.close();
  } finally {
    await context.close();
    await server.close();
  }
}

main().catch((err) => {
  console.error('[store-assets] Failed:', err);
  process.exit(1);
});
