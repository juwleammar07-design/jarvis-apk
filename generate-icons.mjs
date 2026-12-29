// Zero-dependency PNG generator for crisp Arc Reactor PWA icons using built-in Node zlib.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const outDir = path.resolve('icons');
fs.mkdirSync(outDir, { recursive: true });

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
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter: None
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function renderArcReactor(size, { maskable = false } = {}) {
  const buf = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const scale = maskable ? 0.78 : 0.94;
  const half = (size / 2) * scale;
  const cornerR = maskable ? 0 : size * 0.21;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;

      // Rounded rect alpha mask (non-maskable)
      let alpha = 1;
      if (cornerR > 0) {
        const qx = Math.abs(x - cx + 0.5) - (size / 2 - cornerR);
        const qy = Math.abs(y - cy + 0.5) - (size / 2 - cornerR);
        const outsideDist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - cornerR;
        alpha = clamp01(0.5 - outsideDist);
      }

      if (alpha <= 0) {
        buf[idx + 3] = 0;
        continue;
      }

      const dx = (x + 0.5 - cx) / half;
      const dy = (y + 0.5 - cy) / half;
      const r = Math.hypot(dx, dy);
      let theta = Math.atan2(dy, dx);
      if (theta < 0) theta += Math.PI * 2;

      // Deep space blue radial background
      const bgMix = clamp01(1 - r * 0.85);
      let R = 2 + 12 * bgMix * bgMix;
      let G = 6 + 38 * bgMix * bgMix;
      let B = 14 + 68 * bgMix * bgMix;

      const addGlow = (intensity, cr, cg, cb) => {
        R += intensity * cr;
        G += intensity * cg;
        B += intensity * cb;
      };

      // Subtle corner HUD glow ring
      const outerSegRing = Math.exp(-Math.pow((r - 0.78) / 0.022, 2));
      const segAngle = (theta * 8) / (Math.PI * 2);
      const segFrac = segAngle - Math.floor(segAngle);
      const segMask = segFrac < 0.72 ? 1 : 0.1;
      addGlow(outerSegRing * segMask * 0.95, 0, 229, 255);

      // Subtle outer halo
      addGlow(Math.exp(-Math.pow((r - 0.78) / 0.09, 2)) * 0.18, 0, 185, 255);

      // Thin tick ring
      const tickRing = Math.exp(-Math.pow((r - 0.69) / 0.011, 2));
      const tickAngle = (theta * 36) / (Math.PI * 2);
      const tickMask = tickAngle - Math.floor(tickAngle) < 0.42 ? 1 : 0;
      addGlow(tickRing * tickMask * 0.6, 56, 189, 248);

      // Solid housing ring
      const housing = Math.exp(-Math.pow((r - 0.61) / 0.024, 2));
      addGlow(housing * 1.15, 0, 229, 255);
      addGlow(Math.exp(-Math.pow((r - 0.61) / 0.075, 2)) * 0.25, 0, 170, 255);

      // 10 Arc Reactor coils between r=0.45 and r=0.61
      if (r > 0.42 && r < 0.62) {
        const radialMask = clamp01((r - 0.43) / 0.025) * clamp01((0.60 - r) / 0.025);
        const coilSector = (theta * 10) / (Math.PI * 2);
        const cf = Math.abs(coilSector - Math.floor(coilSector) - 0.5);
        const coilGlow = Math.exp(-Math.pow(cf / 0.13, 4));
        const coilHalo = Math.exp(-Math.pow(cf / 0.24, 2)) * 0.35;
        addGlow(radialMask * (coilGlow * 0.95 + coilHalo), 130, 232, 255);
      }

      // Inner structural ring
      addGlow(Math.exp(-Math.pow((r - 0.43) / 0.018, 2)) * 1.0, 0, 229, 255);
      addGlow(Math.exp(-Math.pow((r - 0.36) / 0.01, 2)) * 0.55, 186, 230, 253);

      // Core plasma bloom
      const bloom = Math.exp(-(r * r) / 0.11);
      addGlow(bloom * 0.85, 0, 200, 255);

      // Core glowing ring
      addGlow(Math.exp(-Math.pow((r - 0.23) / 0.022, 2)) * 1.35, 210, 248, 255);

      // Brilliant hot white center core
      const core = Math.exp(-(r * r) / 0.025);
      addGlow(core * 1.65, 255, 255, 255);

      // Corner HUD brackets on non-maskable icons
      if (!maskable) {
        const ax = Math.abs(x + 0.5 - cx) / (size / 2);
        const ay = Math.abs(y + 0.5 - cy) / (size / 2);
        const onH = Math.abs(ay - 0.83) < 0.012 && ax > 0.62 && ax < 0.84;
        const onV = Math.abs(ax - 0.83) < 0.012 && ay > 0.62 && ay < 0.84;
        if (onH || onV) {
          addGlow(0.45, 0, 229, 255);
        }
      }

      buf[idx] = Math.min(255, Math.max(0, Math.round(R)));
      buf[idx + 1] = Math.min(255, Math.max(0, Math.round(G)));
      buf[idx + 2] = Math.min(255, Math.max(0, Math.round(B)));
      buf[idx + 3] = Math.round(alpha * 255);
    }
  }
  return encodePNG(size, size, buf);
}

const targets = [
  { file: 'icon-192.png', size: 192, maskable: false },
  { file: 'icon-512.png', size: 512, maskable: false },
  { file: 'icon-maskable.png', size: 512, maskable: true },
  { file: 'apple-touch-icon.png', size: 180, maskable: true },
];

for (const t of targets) {
  const png = renderArcReactor(t.size, { maskable: t.maskable });
  fs.writeFileSync(path.join(outDir, t.file), png);
  console.log(`Generated icons/${t.file} (${t.size}x${t.size}, ${png.length} bytes)`);
}
