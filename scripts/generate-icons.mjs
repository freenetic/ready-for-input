import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const OUT_DIR = resolve(ROOT, 'public/icons');
const SIZES = [16, 32, 48, 128];
const SUPERSAMPLE = 4;

// Precompute CRC32 table for deterministic PNG chunk encoding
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
    const byte = buf[i] ?? 0;
    c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // Bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // Compression
  ihdr[11] = 0; // Filter
  ihdr[12] = 0; // Interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // Filter type None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function sdRoundedBox(px, py, cx, cy, halfW, halfH, r) {
  const dx = Math.abs(px - cx) - (halfW - r);
  const dy = Math.abs(py - cy) - (halfH - r);
  const outDist = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  const inDist = Math.min(Math.max(dx, dy), 0);
  return outDist + inDist - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp01((pax * bax + pay * bay) / (bax * bax + bay * bay));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function blendOver(dst, srcR, srcG, srcB, srcA) {
  const invA = 1 - srcA;
  dst[0] = srcR * srcA + dst[0] * invA;
  dst[1] = srcG * srcA + dst[1] * invA;
  dst[2] = srcB * srcA + dst[2] * invA;
  dst[3] = srcA + dst[3] * invA;
}

// Evaluates canonical 128x128 icon vector geometry at coordinates (x, y)
function sampleIcon(x, y, aaRadius) {
  const pixel = [0, 0, 0, 0];

  // 1. Rounded square badge: x,y in [4, 124], rx = 28
  const badgeDist = sdRoundedBox(x, y, 64, 64, 60, 60, 28);
  const badgeAlpha = 1 - smoothstep(-aaRadius, aaRadius, badgeDist);
  if (badgeAlpha > 0) {
    const t = clamp01((y - 4) / 120);
    // Vertical gradient: #4F46E5 -> #2563EB
    const bgR = (79 + (37 - 79) * t) / 255;
    const bgG = (70 + (99 - 70) * t) / 255;
    const bgB = (229 + (235 - 229) * t) / 255;
    blendOver(pixel, bgR, bgG, bgB, badgeAlpha);

    // Subtle inner highlight border (1.5px inset, 2px stroke, 18% white)
    const borderDist = Math.abs(sdRoundedBox(x, y, 64, 64, 58.5, 58.5, 26.5)) - 1.0;
    const borderAlpha = (1 - smoothstep(-aaRadius, aaRadius, borderDist)) * 0.18 * badgeAlpha;
    if (borderAlpha > 0) {
      blendOver(pixel, 1, 1, 1, borderAlpha);
    }
  }

  // 2. Soft sky-blue outer focus ring glow: x=15, y=33, w=98, h=62, rx=20, stroke 5, 45% #7DD3FC
  const auraDist = Math.abs(sdRoundedBox(x, y, 64, 64, 49, 31, 20)) - 2.5;
  const auraAlpha = (1 - smoothstep(-aaRadius, aaRadius, auraDist)) * 0.45;
  if (auraAlpha > 0) {
    blendOver(pixel, 125 / 255, 211 / 255, 252 / 255, auraAlpha);
  }

  // 3. Input box pill fill (14% white) + bold white stroke (8px)
  const boxSdf = sdRoundedBox(x, y, 64, 64, 44, 26, 15);
  const boxFillAlpha = (1 - smoothstep(-aaRadius, aaRadius, boxSdf)) * 0.14;
  if (boxFillAlpha > 0) {
    blendOver(pixel, 1, 1, 1, boxFillAlpha);
  }

  const boxStrokeDist = Math.abs(boxSdf) - 4.0;
  const boxStrokeAlpha = 1 - smoothstep(-aaRadius, aaRadius, boxStrokeDist);
  if (boxStrokeAlpha > 0) {
    blendOver(pixel, 1, 1, 1, boxStrokeAlpha);
  }

  // 4. Vertical typing caret: (44, 49) -> (44, 79), stroke width 9 (radius 4.5), #7DD3FC
  const caretDist = sdSegment(x, y, 44, 49, 44, 79) - 4.5;
  const caretAlpha = 1 - smoothstep(-aaRadius, aaRadius, caretDist);
  if (caretAlpha > 0) {
    blendOver(pixel, 125 / 255, 211 / 255, 252 / 255, caretAlpha);
  }

  // 5. Horizontal placeholder text line: (61, 64) -> (88, 64), stroke width 7 (radius 3.5), 55% white
  const textDist = sdSegment(x, y, 61, 64, 88, 64) - 3.5;
  const textAlpha = (1 - smoothstep(-aaRadius, aaRadius, textDist)) * 0.55;
  if (textAlpha > 0) {
    blendOver(pixel, 1, 1, 1, textAlpha);
  }

  return pixel;
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const scale = 128 / size;
  const aaRadius = 0.65 * scale;
  const invSamples = 1 / (SUPERSAMPLE * SUPERSAMPLE);

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;

      for (let sy = 0; sy < SUPERSAMPLE; sy += 1) {
        const y = (py + (sy + 0.5) / SUPERSAMPLE) * scale;
        for (let sx = 0; sx < SUPERSAMPLE; sx += 1) {
          const x = (px + (sx + 0.5) / SUPERSAMPLE) * scale;
          const [r, g, b, a] = sampleIcon(x, y, aaRadius);
          sumR += r * a;
          sumG += g * a;
          sumB += b * a;
          sumA += a;
        }
      }

      const avgA = sumA * invSamples;
      const offset = (py * size + px) * 4;
      if (avgA > 0) {
        const invAlpha = 1 / sumA;
        rgba[offset] = Math.round(clamp01(sumR * invAlpha) * 255);
        rgba[offset + 1] = Math.round(clamp01(sumG * invAlpha) * 255);
        rgba[offset + 2] = Math.round(clamp01(sumB * invAlpha) * 255);
        rgba[offset + 3] = Math.round(clamp01(avgA) * 255);
      } else {
        rgba[offset] = 0;
        rgba[offset + 1] = 0;
        rgba[offset + 2] = 0;
        rgba[offset + 3] = 0;
      }
    }
  }

  return encodePng(size, size, rgba);
}

mkdirSync(OUT_DIR, { recursive: true });
for (const size of SIZES) {
  const png = renderIcon(size);
  const outPath = resolve(OUT_DIR, `${size}.png`);
  writeFileSync(outPath, png);
  console.log(`Generated ${outPath} (${png.length} bytes)`);
}
