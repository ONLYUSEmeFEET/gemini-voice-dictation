/**
 * Pure Node.js PNG icon generator (zero native deps).
 * Renders a crisp rounded Gemini-blue gradient tile with a clean white microphone
 * glyph and subtle sparkle accent at 16, 32, 48, and 128 px.
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const iconsDir = resolve(__dirname, '../public/icons');

// CRC32 table for PNG chunk integrity
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, min = 0, max = 1) {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

// Signed distance to rounded box centered at (0,0)
function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

// Signed distance to capsule from (ax, ay) to (bx, by) with radius r
function sdCapsule(px, py, ax, ay, bx, by, r) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay || 1));
  return Math.hypot(pax - bax * h, pay - bay * h) - r;
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const aa = 1.5 / size;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Normalized coordinates in [-1, 1]
      const nx = ((x + 0.5) / size) * 2 - 1;
      const ny = ((y + 0.5) / size) * 2 - 1;

      // Background rounded square
      const bgDist = sdRoundedBox(nx, ny, 0.92, 0.92, 0.36);
      const bgAlpha = 1 - smoothstep(-aa, aa, bgDist);

      // Gemini-inspired indigo -> royal blue -> cyan diagonal gradient
      const g = clamp((nx * 0.5 + ny * 0.5 + 1) * 0.5);
      let r = 38 + g * (37 - 38) + (1 - g) * 40;
      let gr = 92 + g * (186 - 92);
      let b = 248 - g * 18;

      // Subtle inner highlight near top-left
      const glow = Math.exp(-((nx + 0.45) ** 2 + (ny + 0.45) ** 2) * 2.2) * 35;
      r = Math.min(255, r + glow);
      gr = Math.min(255, gr + glow * 0.8);
      b = Math.min(255, b + glow * 0.4);

      // White microphone glyph:
      // 1. Mic capsule body
      const capsuleDist = sdCapsule(nx, ny, 0, -0.34, 0, 0.04, 0.20);
      // 2. U-shaped cradle arc (bottom semicircle around y = 0.02, radius 0.34)
      const dyArc = ny - 0.02;
      const distArcRing = Math.abs(Math.hypot(nx, dyArc) - 0.35) - 0.065;
      const cradleDist = dyArc >= 0
        ? distArcRing
        : Math.min(
            sdCapsule(nx, ny, -0.35, -0.02, -0.35, 0.02, 0.065),
            sdCapsule(nx, ny, 0.35, -0.02, 0.35, 0.02, 0.065)
          );
      // 3. Stem & base
      const stemDist = sdCapsule(nx, ny, 0, 0.37, 0, 0.56, 0.065);
      const baseDist = sdCapsule(nx, ny, -0.22, 0.57, 0.22, 0.57, 0.065);

      const micDist = Math.min(capsuleDist, cradleDist, stemDist, baseDist);
      const micAlpha = 1 - smoothstep(-aa * 1.1, aa * 1.1, micDist);

      // 4-point Gemini sparkle in top-right corner
      const sx = nx - 0.48;
      const sy = ny + 0.48;
      const starRadius = 0.21;
      const starDist = Math.pow(Math.abs(sx), 0.55) + Math.pow(Math.abs(sy), 0.55) - Math.pow(starRadius, 0.55);
      const starAlpha = (1 - smoothstep(-aa * 1.4, aa * 1.4, starDist)) * 0.95;

      const fgAlpha = clamp(Math.max(micAlpha, starAlpha));
      // Blend white glyph over gradient background
      const outR = Math.round(r * (1 - fgAlpha) + 255 * fgAlpha);
      const outG = Math.round(gr * (1 - fgAlpha) + 255 * fgAlpha);
      const outB = Math.round(b * (1 - fgAlpha) + 255 * fgAlpha);
      const outA = Math.round(bgAlpha * 255);

      const idx = (y * size + x) * 4;
      rgba[idx] = outR;
      rgba[idx + 1] = outG;
      rgba[idx + 2] = outB;
      rgba[idx + 3] = outA;
    }
  }

  return encodePng(size, size, rgba);
}

mkdirSync(iconsDir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const png = renderIcon(size);
  writeFileSync(resolve(iconsDir, `icon-${size}.png`), png);
}
console.log('Generated PNG icons (16, 32, 48, 128) in public/icons/');
