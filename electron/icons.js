import zlib from 'node:zlib';
import { nativeImage } from 'electron';

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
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
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function segDist(px, py, [ax, ay, bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// Glyph on a 16-unit grid: arrow dropping into an open tray.
const GLYPH = [
  [8, 2.4, 8, 9.4],
  [4.9, 6.5, 8, 9.6],
  [11.1, 6.5, 8, 9.6],
  [2.6, 9.6, 2.6, 13.1],
  [2.6, 13.1, 13.4, 13.1],
  [13.4, 13.1, 13.4, 9.6],
];

function render(size, { color, background, stroke = 1.55, inset = 0 }) {
  const out = Buffer.alloc(size * size * 4);
  const ss = 4;
  const scale = (16 - inset * 2) / size;
  const radius = size * 0.23;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let glyph = 0;
      let bg = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const fx = x + (sx + 0.5) / ss;
          const fy = y + (sy + 0.5) / ss;
          const gx = fx * scale + inset;
          const gy = fy * scale + inset;
          let d = Infinity;
          for (const s of GLYPH) d = Math.min(d, segDist(gx, gy, s));
          if (d <= stroke / 2) glyph += 1;
          if (background) {
            const qx = Math.max(Math.abs(fx - size / 2) - (size / 2 - radius), 0);
            const qy = Math.max(Math.abs(fy - size / 2) - (size / 2 - radius), 0);
            if (Math.hypot(qx, qy) <= radius) bg += 1;
          }
        }
      }
      const ga = glyph / (ss * ss);
      const ba = bg / (ss * ss);
      const i = (y * size + x) * 4;
      if (background) {
        out[i] = Math.round(background[0] * (1 - ga) + color[0] * ga);
        out[i + 1] = Math.round(background[1] * (1 - ga) + color[1] * ga);
        out[i + 2] = Math.round(background[2] * (1 - ga) + color[2] * ga);
        out[i + 3] = Math.round(255 * ba);
      } else {
        out[i] = color[0];
        out[i + 1] = color[1];
        out[i + 2] = color[2];
        out[i + 3] = Math.round(255 * ga);
      }
    }
  }
  return encodePng(size, out);
}

export function trayImage() {
  const isMac = process.platform === 'darwin';
  const color = isMac ? [0, 0, 0] : [255, 106, 43];
  const img = nativeImage.createEmpty();
  img.addRepresentation({ scaleFactor: 1, width: 16, height: 16, buffer: render(16, { color }) });
  img.addRepresentation({ scaleFactor: 2, width: 32, height: 32, buffer: render(32, { color }) });
  if (isMac) img.setTemplateImage(true);
  return img;
}

export function appIcon(size = 512) {
  return nativeImage.createFromBuffer(render(size, { color: [255, 247, 240], background: [236, 88, 34], stroke: 1.35, inset: -3.2 }));
}
