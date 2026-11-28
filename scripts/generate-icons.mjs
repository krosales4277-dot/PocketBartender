// Generates Pocket Bartender's placeholder app icons (original art, drawn in code; no third-party assets).
// Run: npm run icons  → writes public/icons/*.png. The PNGs are committed so the build needs no extra step.
// Shape: an amber cocktail glass on the dark "bar at night" background (tokens: --color-bg, --color-accent).
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "icons");

const BG = [14, 13, 12];       // --color-bg (dark)
const ACCENT = [255, 180, 84]; // --color-accent (dark)
const CREAM = [245, 242, 236]; // --color-text (dark)

// CRC32 for PNG chunks
const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
/** @param {Uint8Array} buf */
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = (CRC_TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
/** @param {string} type @param {Buffer} data */
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
/** @param {number} size @param {Uint8Array} rgba */
function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; // 8-bit RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * Colour of the artwork at unit coordinates (0..1), or null for background.
 * @param {number} x @param {number} y
 * @returns {number[] | null}
 */
function art(x, y) {
  // Bowl: inverted triangle, rim y=0.27 from x 0.2..0.8, apex (0.5, 0.57)
  const top = 0.27, apex = 0.57;
  if (y >= top && y <= apex) {
    const half = 0.3 * (apex - y) / (apex - top);
    if (Math.abs(x - 0.5) <= half) return y < 0.31 ? CREAM : ACCENT; // rim highlight, then the drink
  }
  if (y > apex - 0.01 && y <= 0.75 && Math.abs(x - 0.5) <= 0.022) return CREAM; // stem
  if (y > 0.74 && y <= 0.785) {                                                 // base (rounded ends)
    const half = 0.15 - Math.max(0, (y - 0.765)) * 1.2;
    if (Math.abs(x - 0.5) <= half) return CREAM;
  }
  return null;
}

/**
 * @param {number} size
 * @param {{ scale: number, rounded: boolean }} opts  scale <1 keeps art inside the maskable safe zone
 */
function render(size, { scale, rounded }) {
  const rgba = new Uint8Array(size * size * 4);
  const S = 4; // 4x4 supersampling
  const radius = 0.2;
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      const u = (px + (sx + 0.5) / S) / size, v = (py + (sy + 0.5) / S) / size;
      if (rounded) { // transparent rounded corners for purpose "any"
        const dx = Math.max(radius - u, 0, u - (1 - radius)), dy = Math.max(radius - v, 0, v - (1 - radius));
        if (dx * dx + dy * dy > radius * radius) continue;
      }
      const ax = 0.5 + (u - 0.5) / scale, ay = 0.5 + (v - 0.5) / scale;
      const c = art(ax, ay) ?? BG;
      r += c[0] ?? 0; g += c[1] ?? 0; b += c[2] ?? 0; a += 255;
    }
    const n = S * S, i = (py * size + px) * 4;
    const cov = a / 255; // number of covered samples
    rgba[i] = cov ? Math.round(r / cov) : 0;
    rgba[i + 1] = cov ? Math.round(g / cov) : 0;
    rgba[i + 2] = cov ? Math.round(b / cov) : 0;
    rgba[i + 3] = Math.round(a / n);
  }
  return encodePng(size, rgba);
}

mkdirSync(OUT, { recursive: true });
const icons = [
  ["icon-192.png", 192, { scale: 1, rounded: true }],
  ["icon-512.png", 512, { scale: 1, rounded: true }],
  ["maskable-512.png", 512, { scale: 0.72, rounded: false }],     // art inside the 80% safe circle
  ["apple-touch-icon-180.png", 180, { scale: 0.9, rounded: false }], // iOS rounds the corners itself; no transparency
];
for (const [name, size, opts] of icons) {
  writeFileSync(join(OUT, /** @type {string} */ (name)), render(/** @type {number} */ (size), /** @type {any} */ (opts)));
  console.log(`wrote public/icons/${name}`);
}
