/**
 * Raster of site/public/favicon.svg: orange rounded tile, white arrow into a tray.
 * Writes build/icon.png, build/icon.ico, build/icon.icns and build/icons/*.png.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const build = path.join(root, 'build');

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(size, rgba) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// favicon.svg paths, viewBox 0 0 24 24, stroke 1.7
const LINES = [
  [12, 5.6, 12, 13.8],
  [8.6, 10.6, 12, 14],
  [12, 14, 15.4, 10.6],
  [6.4, 13.4, 6.4, 17.4],
  [6.4, 17.4, 17.6, 17.4],
  [17.6, 17.4, 17.6, 13.4],
];
const ORANGE = [0xe4, 0x53, 0x1c];

function render(size) {
  const out = Buffer.alloc(size * size * 4);
  const ss = size >= 512 ? 2 : 4;
  const scale = size / 24;
  const radius = 6.5 * scale;
  const stroke = 1.7 * scale;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let glyph = 0;
      let bg = 0;
      const n = ss * ss;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const fx = x + (sx + 0.5) / ss;
          const fy = y + (sy + 0.5) / ss;
          const gx = fx / scale;
          const gy = fy / scale;
          let d = Infinity;
          for (const [ax, ay, bx, by] of LINES) d = Math.min(d, segDist(gx, gy, ax, ay, bx, by));
          if (d * scale <= stroke / 2) glyph += 1;
          const qx = Math.max(Math.abs(fx - size / 2) - (size / 2 - radius), 0);
          const qy = Math.max(Math.abs(fy - size / 2) - (size / 2 - radius), 0);
          if (Math.hypot(qx, qy) <= radius) bg += 1;
        }
      }
      const ga = glyph / n;
      const ba = bg / n;
      const i = (y * size + x) * 4;
      out[i] = Math.round(ORANGE[0] * (1 - ga) + 255 * ga);
      out[i + 1] = Math.round(ORANGE[1] * (1 - ga) + 255 * ga);
      out[i + 2] = Math.round(ORANGE[2] * (1 - ga) + 255 * ga);
      out[i + 3] = Math.round(255 * ba);
    }
  }
  return encodePng(size, out);
}

function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const entries = Buffer.alloc(16 * pngs.length);
  let offset = 6 + entries.length;
  const parts = [header, entries];
  pngs.forEach((p, i) => {
    const e = entries.subarray(i * 16, (i + 1) * 16);
    e[0] = p.size >= 256 ? 0 : p.size;
    e[1] = p.size >= 256 ? 0 : p.size;
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(p.buf.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += p.buf.length;
    parts.push(p.buf);
  });
  return Buffer.concat(parts);
}

fs.mkdirSync(build, { recursive: true });
const iconsDir = path.join(build, 'icons');
fs.mkdirSync(iconsDir, { recursive: true });

const cache = new Map();
const png = (size) => {
  if (!cache.has(size)) {
    process.stdout.write(`render ${size}\n`);
    cache.set(size, render(size));
  }
  return cache.get(size);
};

const icoSizes = [16, 24, 32, 48, 64, 128, 256];
fs.writeFileSync(path.join(build, 'icon.ico'), ico(icoSizes.map((size) => ({ size, buf: png(size) }))));
fs.writeFileSync(path.join(build, 'icon.png'), png(512));
for (const size of [16, 32, 48, 64, 128, 256, 512, 1024]) fs.writeFileSync(path.join(iconsDir, `${size}x${size}.png`), png(size));

const iconset = path.join(build, 'icon.iconset');
fs.rmSync(iconset, { recursive: true, force: true });
fs.mkdirSync(iconset);
const icnsMap = [
  ['icon_16x16.png', 16],
  ['icon_16x16@2x.png', 32],
  ['icon_32x32.png', 32],
  ['icon_32x32@2x.png', 64],
  ['icon_128x128.png', 128],
  ['icon_128x128@2x.png', 256],
  ['icon_256x256.png', 256],
  ['icon_256x256@2x.png', 512],
  ['icon_512x512.png', 512],
  ['icon_512x512@2x.png', 1024],
];
for (const [name, size] of icnsMap) fs.writeFileSync(path.join(iconset, name), png(size));
const made = spawnSync('iconutil', ['-c', 'icns', iconset, '-o', path.join(build, 'icon.icns')], { stdio: 'inherit' });
if (made.status !== 0) process.exit(made.status || 1);
fs.rmSync(iconset, { recursive: true, force: true });
console.log('icons ready');
