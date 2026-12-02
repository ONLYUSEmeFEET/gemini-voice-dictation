/**
 * Pure Node.js PNG generator for the Chrome Web Store Small Promo Tile (440x280).
 * Uses signed-distance-field rendering for crisp anti-aliased geometry with zero native deps.
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(__dirname, '../store-assets');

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
  ihdr[8] = 8;
  ihdr[9] = 6;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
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

function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function sdCapsule(px, py, ax, ay, bx, by, r) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay || 1));
  return Math.hypot(pax - bax * h, pay - bay * h) - r;
}

function blend(bg, fg, alpha) {
  const a = clamp(alpha);
  return [
    bg[0] * (1 - a) + fg[0] * a,
    bg[1] * (1 - a) + fg[1] * a,
    bg[2] * (1 - a) + fg[2] * a,
  ];
}

function renderPromoTile(width, height) {
  const rgba = Buffer.alloc(width * height * 4);
  const cx = width * 0.5;
  const cy = height * 0.5;
  const scale = height * 0.5; // 140 px = 1.0 unit
  const aa = 1.2 / scale;

  const waveHeights = [0.16, 0.28, 0.42, 0.24, 0.36, 0.18];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const v = y / height;
      const px = (x - cx) / scale;
      const py = (y - cy) / scale;

      // Deep slate-indigo gradient backdrop with soft Gemini radial glow
      let col = [
        11 + u * 16 + (1 - v) * 8,
        18 + u * 28 + v * 14,
        36 + u * 54 + (1 - v) * 26,
      ];

      const glow1 = Math.exp(-((px + 0.35) ** 2 + (py + 0.1) ** 2) * 1.1) * 0.52;
      const glow2 = Math.exp(-((px - 0.55) ** 2 + (py - 0.2) ** 2) * 1.3) * 0.36;
      col = blend(col, [59, 130, 246], glow1);
      col = blend(col, [56, 189, 248], glow2);

      // Subtle concentric acoustic rings centered on badge
      const distCenter = Math.hypot(px, py);
      for (const ringR of [0.76, 1.04, 1.32]) {
        const ringDist = Math.abs(distCenter - ringR) - 0.008;
        const ringAlpha = (1 - smoothstep(-aa, aa, ringDist)) * (0.15 - (ringR - 0.76) * 0.12);
        col = blend(col, [147, 197, 253], ringAlpha);
      }

      // Flanking animated-style audio waveform bars (left & right of center badge)
      for (let side of [-1, 1]) {
        for (let i = 0; i < waveHeights.length; i++) {
          const bx = side * (0.76 + i * 0.12);
          const halfH = waveHeights[i] * 0.55;
          const barDist = sdCapsule(px, py, bx, -halfH, bx, halfH, 0.026);
          const barAlpha = (1 - smoothstep(-aa, aa, barDist)) * (0.72 - i * 0.09);
          col = blend(col, [96, 165, 250], barAlpha);
        }
      }

      // Central rounded-square Gemini icon badge
      const badgeSize = 0.52;
      const badgeDist = sdRoundedBox(px, py, badgeSize, badgeSize, 0.18);
      if (badgeDist < 0.08) {
        // Soft drop shadow behind badge
        const shadowAlpha = (1 - smoothstep(-0.02, 0.12, badgeDist)) * 0.42;
        col = blend(col, [2, 6, 23], shadowAlpha);
      }

      const badgeAlpha = 1 - smoothstep(-aa, aa, badgeDist);
      if (badgeAlpha > 0) {
        const lx = px / badgeSize;
        const ly = py / badgeSize;
        const g = clamp((lx * 0.5 + ly * 0.5 + 1) * 0.5);
        let br = 38 + g * (37 - 38) + (1 - g) * 40;
        let bg = 92 + g * (186 - 92);
        let bb = 248 - g * 18;

        const innerGlow = Math.exp(-((lx + 0.45) ** 2 + (ly + 0.45) ** 2) * 2.2) * 35;
        br = Math.min(255, br + innerGlow);
        bg = Math.min(255, bg + innerGlow * 0.8);
        bb = Math.min(255, bb + innerGlow * 0.4);

        // Microphone glyph inside badge
        const capD = sdCapsule(lx, ly, 0, -0.34, 0, 0.04, 0.20);
        const dyArc = ly - 0.02;
        const arcRing = Math.abs(Math.hypot(lx, dyArc) - 0.35) - 0.065;
        const cradleD = dyArc >= 0
          ? arcRing
          : Math.min(
              sdCapsule(lx, ly, -0.35, -0.02, -0.35, 0.02, 0.065),
              sdCapsule(lx, ly, 0.35, -0.02, 0.35, 0.02, 0.065)
            );
        const stemD = sdCapsule(lx, ly, 0, 0.37, 0, 0.56, 0.065);
        const baseD = sdCapsule(lx, ly, -0.22, 0.57, 0.22, 0.57, 0.065);
        const micD = Math.min(capD, cradleD, stemD, baseD);
        const micA = 1 - smoothstep(-aa * 2, aa * 2, micD);

        // 4-point Gemini sparkle
        const sx = lx - 0.48;
        const sy = ly + 0.48;
        const starD = Math.pow(Math.abs(sx), 0.55) + Math.pow(Math.abs(sy), 0.55) - Math.pow(0.21, 0.55);
        const starA = (1 - smoothstep(-aa * 2.2, aa * 2.2, starD)) * 0.95;

        const fgA = clamp(Math.max(micA, starA));
        const badgeCol = blend([br, bg, bb], [255, 255, 255], fgA);
        col = blend(col, badgeCol, badgeAlpha);
      }

      // Subtle glossy border around badge
      const borderDist = Math.abs(badgeDist) - 0.006;
      const borderAlpha = (1 - smoothstep(-aa, aa, borderDist)) * 0.35;
      col = blend(col, [191, 219, 254], borderAlpha);

      const idx = (y * width + x) * 4;
      rgba[idx] = Math.round(clamp(col[0], 0, 255));
      rgba[idx + 1] = Math.round(clamp(col[1], 0, 255));
      rgba[idx + 2] = Math.round(clamp(col[2], 0, 255));
      rgba[idx + 3] = 255;
    }
  }

  return encodePng(width, height, rgba);
}

mkdirSync(outDir, { recursive: true });
const png = renderPromoTile(440, 280);
const outPath = resolve(outDir, 'promo-small-440x280.png');
writeFileSync(outPath, png);
console.log(`Generated CWS Small Promo Tile (440x280): ${outPath}`);
