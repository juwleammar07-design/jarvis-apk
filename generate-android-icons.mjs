// Generates crisp Arc Reactor Android launcher icons for all mipmap densities (zero external deps).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const resDir = path.resolve('android/app/src/main/res');

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([signature, makeChunk('IHDR', ihdr), makeChunk('IDAT', zlib.deflateSync(raw, { level: 9 })), makeChunk('IEND', Buffer.alloc(0))]);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function renderIcon(size, { shape = 'square', foreground = false } = {}) {
  const buf = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const scale = foreground ? 0.62 : 0.9;
  const half = (size / 2) * scale;
  const cornerR = shape === 'round' ? size / 2 : shape === 'square' ? size * 0.2 : 0;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      let maskAlpha = 1;
      if (!foreground && cornerR > 0) {
        if (shape === 'round') {
          maskAlpha = clamp01(size / 2 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy) + 0.5);
        } else {
          const qx = Math.abs(x - cx + 0.5) - (size / 2 - cornerR);
          const qy = Math.abs(y - cy + 0.5) - (size / 2 - cornerR);
          const dist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - cornerR;
          maskAlpha = clamp01(0.5 - dist);
        }
      }
      if (maskAlpha <= 0) continue;

      const dx = (x + 0.5 - cx) / half;
      const dy = (y + 0.5 - cy) / half;
      const r = Math.hypot(dx, dy);
      let theta = Math.atan2(dy, dx);
      if (theta < 0) theta += Math.PI * 2;

      const bgMix = clamp01(1 - r * 0.85);
      let R = foreground ? 0 : 2 + 12 * bgMix * bgMix;
      let G = foreground ? 0 : 6 + 38 * bgMix * bgMix;
      let B = foreground ? 0 : 14 + 68 * bgMix * bgMix;
      let outA = foreground ? 0 : maskAlpha;

      const addGlow = (intensity, cr, cg, cb) => {
        R += intensity * cr;
        G += intensity * cg;
        B += intensity * cb;
        if (foreground) outA = Math.min(1, outA + intensity * 1.15);
      };

      const outerSeg = Math.exp(-Math.pow((r - 0.78) / 0.024, 2));
      const segFrac = ((theta * 8) / (Math.PI * 2)) % 1;
      addGlow(outerSeg * (segFrac < 0.72 ? 1 : 0.08) * 0.95, 0, 229, 255);
      addGlow(Math.exp(-Math.pow((r - 0.78) / 0.09, 2)) * 0.18, 0, 185, 255);

      const housing = Math.exp(-Math.pow((r - 0.61) / 0.026, 2));
      addGlow(housing * 1.15, 0, 229, 255);

      if (r > 0.42 && r < 0.62) {
        const rm = clamp01((r - 0.43) / 0.025) * clamp01((0.6 - r) / 0.025);
        const cf = Math.abs((((theta * 10) / (Math.PI * 2)) % 1) - 0.5);
        addGlow(rm * (Math.exp(-Math.pow(cf / 0.13, 4)) * 0.95 + Math.exp(-Math.pow(cf / 0.24, 2)) * 0.3), 130, 232, 255);
      }

      addGlow(Math.exp(-Math.pow((r - 0.43) / 0.02, 2)) * 1.0, 0, 229, 255);
      addGlow(Math.exp(-(r * r) / 0.11) * 0.85, 0, 200, 255);
      addGlow(Math.exp(-Math.pow((r - 0.23) / 0.024, 2)) * 1.35, 210, 248, 255);
      addGlow(Math.exp(-(r * r) / 0.026) * 1.65, 255, 255, 255);

      buf[idx] = Math.min(255, Math.max(0, Math.round(R)));
      buf[idx + 1] = Math.min(255, Math.max(0, Math.round(G)));
      buf[idx + 2] = Math.min(255, Math.max(0, Math.round(B)));
      buf[idx + 3] = Math.round(Math.min(1, outA * maskAlpha) * 255);
    }
  }
  return encodePNG(size, size, buf);
}

const densities = [
  { name: 'mipmap-mdpi', launcher: 48, fg: 108 },
  { name: 'mipmap-hdpi', launcher: 72, fg: 162 },
  { name: 'mipmap-xhdpi', launcher: 96, fg: 216 },
  { name: 'mipmap-xxhdpi', launcher: 144, fg: 324 },
  { name: 'mipmap-xxxhdpi', launcher: 192, fg: 432 },
];

for (const d of densities) {
  const dir = path.join(resDir, d.name);
  if (!fs.existsSync(dir)) continue;
  fs.writeFileSync(path.join(dir, 'ic_launcher.png'), renderIcon(d.launcher, { shape: 'square' }));
  fs.writeFileSync(path.join(dir, 'ic_launcher_round.png'), renderIcon(d.launcher, { shape: 'round' }));
  fs.writeFileSync(path.join(dir, 'ic_launcher_foreground.png'), renderIcon(d.fg, { foreground: true }));
  console.log(`Updated Android icons in ${d.name}`);
}

const bgXmlPath = path.join(resDir, 'values', 'ic_launcher_background.xml');
if (fs.existsSync(bgXmlPath)) {
  fs.writeFileSync(
    bgXmlPath,
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#02060D</color>\n</resources>\n`
  );
}
console.log('Android adaptive icon background set to #02060D');
