#!/usr/bin/env node
/**
 * Dev-only zero-dependency icon generator for Daily Notes (Daymark).
 * Renders crisp anti-aliased RGBA PNGs directly from SDF vector geometry
 * using 4x4 supersampling and Node's built-in zlib.
 *
 * Usage: node scripts/generate-icons.mjs
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const assetsDir = path.join(rootDir, "www", "assets");

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// Signed distance to rounded rectangle centered at (cx, cy) with half-extents (hx, hy) and corner radius r
function sdRoundRect(px, py, cx, cy, hx, hy, r) {
  const dx = Math.abs(px - cx) - (hx - r);
  const dy = Math.abs(py - cy) - (hy - r);
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - r;
}

// Signed distance to a capsule (line segment with rounded caps)
function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

// Signed distance to upper semicircle arc centered at (cx, cy) with radius R (y <= cy)
function sdUpperSemicircle(px, py, cx, cy, R) {
  const dx = px - cx;
  const dy = py - cy;
  if (dy <= 0) {
    return Math.abs(Math.hypot(dx, dy) - R);
  }
  const dLeft = Math.hypot(px - (cx - R), py - cy);
  const dRight = Math.hypot(px - (cx + R), py - cy);
  return Math.min(dLeft, dRight);
}

// Alpha composite src RGBA (premultiplied or straight) over dst straight RGBA
function blendOver(dst, sr, sg, sb, sa) {
  const inv = 1 - sa;
  const outA = sa + dst[3] * inv;
  if (outA <= 1e-6) {
    dst[0] = dst[1] = dst[2] = dst[3] = 0;
    return;
  }
  dst[0] = (sr * sa + dst[0] * dst[3] * inv) / outA;
  dst[1] = (sg * sa + dst[1] * dst[3] * inv) / outA;
  dst[2] = (sb * sa + dst[2] * dst[3] * inv) / outA;
  dst[3] = outA;
}

function accentColor(nx, ny) {
  // Gradient from #5b6cff (bottom-left) to #22d3ee (top-right)
  const t = clamp((nx + (1 - ny)) * 0.5, 0, 1);
  return [
    lerp(91, 34, t),
    lerp(108, 211, t),
    lerp(255, 238, t),
  ];
}

function renderIcon(size, maskable = false) {
  const rgba = Buffer.alloc(size * size * 4);
  const sub = size <= 48 ? 4 : 3;
  const invSub = 1 / sub;
  const samples = sub * sub;

  // Normalize all geometry to a 512x512 virtual canvas
  const scale = 512 / size;
  const aa = 1.15 * scale; // anti-alias width in virtual units

  const pad = maskable ? 76 : 28;
  const tileHalf = (512 - pad * 2) / 2;
  const tileR = maskable ? 96 : 114;

  // Artwork transform: 70% scale inside maskable safe zone, 100% otherwise
  const artScale = maskable ? 0.70 : 1.0;
  const strokeScale = size <= 48 ? 1.18 : 1.0;

  const horizonY = 342;
  const horizonHalfLen = 136 * artScale;
  const horizonRadius = 17 * artScale * strokeScale;

  const arcCx = 214;
  const arcCy = 336;
  const arcR = 74;
  const checkEndX = 376;
  const checkEndY = 178;
  const markRadius = 19 * artScale * strokeScale;

  // Map virtual point into artwork space centered at (256, 256)
  const toArt = (vx, vy) => [
    256 + (vx - 256) / artScale,
    256 + (vy - 256) / artScale,
  ];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let accR = 0, accG = 0, accB = 0, accA = 0;

      for (let sy = 0; sy < sub; sy++) {
        for (let sx = 0; sx < sub; sx++) {
          const px = (x + (sx + 0.5) * invSub) * scale;
          const py = (y + (sy + 0.5) * invSub) * scale;

          const col = [0, 0, 0, 0];

          // 1. Background (opaque for maskable, soft drop shadow + squircle for standard)
          const bgGradT = clamp((px + py) / 1024, 0, 1);
          const bgR = lerp(247, 223, bgGradT);
          const bgG = lerp(250, 230, bgGradT);
          const bgB = lerp(254, 241, bgGradT);

          if (maskable) {
            col[0] = bgR;
            col[1] = bgG;
            col[2] = bgB;
            col[3] = 1;
          } else {
            // Soft outer neumorphic shadow
            const dDark = sdRoundRect(px - 7, py - 9, 256, 256, tileHalf, tileHalf, tileR);
            const aDark = (1 - smoothstep(-2, 22, dDark)) * 0.32;
            if (aDark > 0) blendOver(col, 138, 154, 178, aDark);

            const dLight = sdRoundRect(px + 5, py + 5, 256, 256, tileHalf, tileHalf, tileR);
            const aLight = (1 - smoothstep(-2, 18, dLight)) * 0.75;
            if (aLight > 0) blendOver(col, 255, 255, 255, aLight);
          }

          // 2. Squircle tile fill + subtle inner 1px highlight
          const dTile = sdRoundRect(px, py, 256, 256, tileHalf, tileHalf, tileR);
          const aTile = 1 - smoothstep(-aa, aa, dTile);
          if (aTile > 0) {
            // Slight raised bevel gradient
            const tGrad = clamp((px + py - pad * 2) / (tileHalf * 4), 0, 1);
            const tR = lerp(248, 223, tGrad);
            const tG = lerp(251, 230, tGrad);
            const tB = lerp(255, 241, tGrad);
            blendOver(col, tR, tG, tB, aTile);

            // Crisp top-left inner highlight rim
            if (dTile > -5 && dTile < 0.5) {
              const rimFactor = clamp(1 - (px + py) / 700, 0, 1) * 0.65;
              const rimAlpha = (1 - Math.abs(dTile + 2) / 3) * rimFactor * aTile;
              if (rimAlpha > 0) blendOver(col, 255, 255, 255, rimAlpha);
            }
          }

          // 3. Horizon line (40% opacity accent)
          const [ax, ay] = toArt(px, py);
          const dHoriz = sdSegment(ax, ay, 256 - 136, horizonY, 256 + 136, horizonY) - (horizonRadius / artScale);
          const aHoriz = (1 - smoothstep(-aa / artScale, aa / artScale, dHoriz)) * 0.40;
          if (aHoriz > 0) {
            const [ar, ag, ab] = accentColor(px / 512, py / 512);
            blendOver(col, ar, ag, ab, aHoriz);
          }

          // 4. Rising semicircle resolving into a checkmark
          const dArc = sdUpperSemicircle(ax, ay, arcCx, arcCy, arcR);
          const dCheck = sdSegment(ax, ay, arcCx + arcR, arcCy, checkEndX, checkEndY);
          const dMark = Math.min(dArc, dCheck) - (markRadius / artScale);
          const aMark = 1 - smoothstep(-aa / artScale, aa / artScale, dMark);
          if (aMark > 0) {
            const [ar, ag, ab] = accentColor(px / 512, py / 512);
            blendOver(col, ar, ag, ab, aMark);
          }

          accR += col[0] * col[3];
          accG += col[1] * col[3];
          accB += col[2] * col[3];
          accA += col[3];
        }
      }

      const idx = (y * size + x) * 4;
      const avgA = accA / samples;
      if (avgA > 1e-5) {
        rgba[idx] = Math.round(clamp(accR / accA, 0, 255));
        rgba[idx + 1] = Math.round(clamp(accG / accA, 0, 255));
        rgba[idx + 2] = Math.round(clamp(accB / accA, 0, 255));
        rgba[idx + 3] = Math.round(clamp(avgA * 255, 0, 255));
      }
    }
  }

  return encodePng(size, size, rgba);
}

// CRC32 table for PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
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
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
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
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

const specs = [
  { name: "icon-32.png", size: 32, maskable: false },
  { name: "icon-180.png", size: 180, maskable: false },
  { name: "icon-192.png", size: 192, maskable: false },
  { name: "icon-512.png", size: 512, maskable: false },
  { name: "icon-maskable-512.png", size: 512, maskable: true },
];

fs.mkdirSync(assetsDir, { recursive: true });
for (const spec of specs) {
  const buf = renderIcon(spec.size, spec.maskable);
  const outPath = path.join(assetsDir, spec.name);
  fs.writeFileSync(outPath, buf);
  console.log(`Generated ${path.relative(rootDir, outPath)} (${buf.length} bytes)`);
}
