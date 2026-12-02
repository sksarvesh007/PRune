import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZES = [16, 32, 48, 128];

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function roundedRectSdf(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - hw + r;
  const qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function blendPixel(buf, idx, r, g, b, a) {
  const alpha = Math.max(0, Math.min(1, a));
  if (alpha <= 0) return;
  const inv = 1 - alpha;
  const existingA = buf[idx + 3] / 255;
  const outA = alpha + existingA * inv;
  if (outA <= 0) return;
  buf[idx] = Math.round((r * alpha + buf[idx] * existingA * inv) / outA);
  buf[idx + 1] = Math.round((g * alpha + buf[idx + 1] * existingA * inv) / outA);
  buf[idx + 2] = Math.round((b * alpha + buf[idx + 2] * existingA * inv) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function renderIcon(size) {
  const buf = Buffer.alloc(size * size * 4, 0);
  const s = size / 128;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x + 0.5) / s;
      const py = (y + 0.5) / s;
      const idx = (y * size + x) * 4;

      // Dark slate rounded square background
      const bgDist = roundedRectSdf(px, py, 64, 64, 58, 58, 26);
      const bgAlpha = Math.max(0, Math.min(1, 0.5 - bgDist * s));
      if (bgAlpha > 0) {
        blendPixel(buf, idx, 15, 23, 42, bgAlpha);
      }

      // Subtle inner border
      const borderDist = Math.abs(bgDist + 1.5);
      const borderAlpha = Math.max(0, Math.min(1, (1.2 - borderDist) * s)) * 0.35;
      if (borderAlpha > 0 && bgAlpha > 0) {
        blendPixel(buf, idx, 148, 163, 184, borderAlpha);
      }

      // Left trunk line (vertical)
      const trunkDist = distToSegment(px, py, 38, 32, 38, 96);
      const strokeHalf = 5.5;
      const trunkAlpha = Math.max(0, Math.min(1, (strokeHalf - trunkDist) * s));
      if (trunkAlpha > 0) {
        blendPixel(buf, idx, 167, 139, 250, trunkAlpha); // GitHub merged purple #a78bfa
      }

      // Curved/angled merge branch from right node (88, 42) into trunk (38, 86)
      const branchDist = distToSegment(px, py, 86, 42, 38, 76);
      const branchAlpha = Math.max(0, Math.min(1, (strokeHalf - branchDist) * s));
      if (branchAlpha > 0) {
        blendPixel(buf, idx, 52, 211, 153, branchAlpha); // Emerald prune accent #34d399
      }

      // Clean prune cut slash across branch (emerald-white highlight)
      const cutDist = distToSegment(px, py, 62, 30, 96, 66);
      const cutAlpha = Math.max(0, Math.min(1, (3.2 - cutDist) * s)) * 0.9;
      if (cutAlpha > 0) {
        blendPixel(buf, idx, 248, 250, 252, cutAlpha);
      }

      // Nodes: top-left, bottom-left, top-right
      const nodes = [
        { cx: 38, cy: 32, r: 10.5, rgb: [167, 139, 250] },
        { cx: 38, cy: 94, r: 10.5, rgb: [167, 139, 250] },
        { cx: 86, cy: 40, r: 10.5, rgb: [52, 211, 153] },
      ];
      for (const node of nodes) {
        const d = Math.hypot(px - node.cx, py - node.cy);
        const outerA = Math.max(0, Math.min(1, (node.r - d) * s));
        if (outerA > 0) {
          blendPixel(buf, idx, node.rgb[0], node.rgb[1], node.rgb[2], outerA);
        }
        const innerA = Math.max(0, Math.min(1, (node.r * 0.45 - d) * s));
        if (innerA > 0) {
          blendPixel(buf, idx, 15, 23, 42, innerA);
        }
      }
    }
  }

  return encodePng(size, size, buf);
}

export function generateIcons(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  for (const size of SIZES) {
    const png = renderIcon(size);
    fs.writeFileSync(path.join(outDir, `icon-${size}.png`), png);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const outDir = path.resolve(process.cwd(), 'public/icons');
  generateIcons(outDir);
  console.log(`Generated PNG icons in ${outDir}`);
}
