import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const DIST = resolve(ROOT, 'dist');
const RELEASE_DIR = resolve(ROOT, 'release');

const REQUIRED_ENTRIES = [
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

function collectFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = resolve(dir, entry);
    const st = statSync(fullPath);
    if (st.isDirectory()) {
      results.push(...collectFiles(fullPath));
    } else if (st.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

function shouldExclude(relPosix) {
  if (relPosix.endsWith('.map')) return true;
  if (relPosix.endsWith('.ts') || relPosix.endsWith('.tsx')) return true;
  if (relPosix === 'tests' || relPosix.startsWith('tests/')) return true;
  if (relPosix.startsWith('.')) return true;
  return false;
}

async function runPackage() {
  if (!existsSync(DIST)) {
    throw new Error('dist/ does not exist. Run "npm run build" before packaging.');
  }

  const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));
  const manifest = JSON.parse(readFileSync(resolve(DIST, 'manifest.json'), 'utf8'));

  if (manifest.version !== pkg.version) {
    throw new Error(
      `Version mismatch: package.json (${pkg.version}) !== dist/manifest.json (${manifest.version})`,
    );
  }

  const zip = new JSZip();
  const files = collectFiles(DIST);
  const includedEntries = new Set();

  for (const fullPath of files) {
    const relPosix = relative(DIST, fullPath).replace(/\\/g, '/');
    if (shouldExclude(relPosix)) {
      continue;
    }
    const content = readFileSync(fullPath);
    zip.file(relPosix, content, {
      date: new Date('2026-01-01T00:00:00Z'),
    });
    includedEntries.add(relPosix);
  }

  for (const req of REQUIRED_ENTRIES) {
    if (!includedEntries.has(req)) {
      throw new Error(`Package verification failed: missing required entry "${req}"`);
    }
  }

  for (const entry of includedEntries) {
    if (entry.endsWith('.map') || entry.endsWith('.ts') || entry.startsWith('tests/')) {
      throw new Error(`Package verification failed: forbidden dev/map entry "${entry}"`);
    }
  }

  mkdirSync(RELEASE_DIR, { recursive: true });
  const zipName = `just-start-typing-v${manifest.version}.zip`;
  const zipPath = resolve(RELEASE_DIR, zipName);
  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });

  writeFileSync(zipPath, buffer);
  console.log(
    `[package] Created ${zipPath} (${includedEntries.size} files, ${buffer.length} bytes)`,
  );
}

runPackage().catch((err) => {
  console.error('[package] Failed:', err);
  process.exit(1);
});
