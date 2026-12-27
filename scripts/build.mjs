import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import preact from '@preact/preset-vite';
import { build } from 'vite';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const DIST = resolve(ROOT, 'dist');

async function runBuild() {
  console.log('[build] Pass 1/4: UI pages (popup + options)...');
  await build({
    root: ROOT,
    base: './',
    publicDir: false,
    logLevel: 'warn',
    plugins: [preact()],
    build: {
      outDir: DIST,
      emptyOutDir: true,
      minify: true,
      sourcemap: false,
      target: 'es2022',
      rollupOptions: {
        input: {
          popup: resolve(ROOT, 'src/popup/index.html'),
          options: resolve(ROOT, 'src/options/index.html'),
        },
      },
    },
  });

  console.log('[build] Pass 2/4: Background service worker (ESM)...');
  await build({
    root: ROOT,
    publicDir: false,
    logLevel: 'warn',
    build: {
      outDir: DIST,
      emptyOutDir: false,
      minify: true,
      sourcemap: false,
      target: 'es2022',
      rollupOptions: {
        input: resolve(ROOT, 'src/background/service-worker.ts'),
        output: {
          format: 'es',
          entryFileNames: 'background.js',
          inlineDynamicImports: true,
        },
      },
    },
  });

  console.log('[build] Pass 3/4: Content script (IIFE)...');
  await build({
    root: ROOT,
    publicDir: false,
    logLevel: 'warn',
    build: {
      outDir: DIST,
      emptyOutDir: false,
      minify: true,
      sourcemap: false,
      target: 'es2022',
      rollupOptions: {
        input: resolve(ROOT, 'src/content/index.ts'),
        output: {
          format: 'iife',
          name: 'JustStartTypingContent',
          entryFileNames: 'content.js',
          inlineDynamicImports: true,
        },
      },
    },
  });

  console.log('[build] Pass 4/4: MAIN-world SPA bridge (IIFE)...');
  await build({
    root: ROOT,
    publicDir: false,
    logLevel: 'warn',
    build: {
      outDir: DIST,
      emptyOutDir: false,
      minify: true,
      sourcemap: false,
      target: 'es2022',
      rollupOptions: {
        input: resolve(ROOT, 'src/bridge/spa-bridge.ts'),
        output: {
          format: 'iife',
          name: 'JustStartTypingBridge',
          entryFileNames: 'bridge.js',
          inlineDynamicImports: true,
        },
      },
    },
  });

  console.log('[build] Copying static extension assets...');
  copyFileSync(resolve(ROOT, 'public/manifest.json'), resolve(DIST, 'manifest.json'));

  const srcIconsDir = resolve(ROOT, 'public/icons');
  const distIconsDir = resolve(DIST, 'icons');
  mkdirSync(distIconsDir, { recursive: true });
  for (const file of readdirSync(srcIconsDir)) {
    if (file.endsWith('.png')) {
      copyFileSync(resolve(srcIconsDir, file), resolve(distIconsDir, file));
    }
  }

  const requiredFiles = [
    'manifest.json',
    'background.js',
    'content.js',
    'bridge.js',
    'icons/16.png',
    'icons/32.png',
    'icons/48.png',
    'icons/128.png',
    'src/popup/index.html',
    'src/options/index.html',
  ];

  for (const rel of requiredFiles) {
    if (!existsSync(resolve(DIST, rel))) {
      throw new Error(`Build verification failed: missing dist/${rel}`);
    }
  }

  console.log('[build] Build completed cleanly in dist/.');
}

runBuild().catch((err) => {
  console.error('[build] Failed:', err);
  process.exit(1);
});
