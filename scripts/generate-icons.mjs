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

export function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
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

function distToQuarterArc(px, py, cx, cy, r) {
  // Arc in top-right quadrant: x >= cx, y <= cy
  if (px >= cx && py <= cy) {
    return Math.abs(Math.hypot(px - cx, py - cy) - r);
  }
  if (px < cx && py <= cy) {
    return Math.hypot(px - cx, py - (cy - r));
  }
  return Math.hypot(px - (cx + r), py - cy);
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

      // Deep obsidian-slate squircle background (#0B1120)
      const bgDist = roundedRectSdf(px, py, 64, 64, 58, 58, 28);
      const bgAlpha = Math.max(0, Math.min(1, 0.5 - bgDist * s));
      if (bgAlpha <= 0) continue;
      blendPixel(buf, idx, 11, 17, 32, bgAlpha);

      // Subtle inner border (#1E293B)
      const borderDist = Math.abs(bgDist + 1.2);
      const borderAlpha = Math.max(0, Math.min(1, (1.1 - borderDist) * s)) * 0.8;
      if (borderAlpha > 0) {
        blendPixel(buf, idx, 30, 41, 59, borderAlpha);
      }

      // Curved violet merge branch: (42, 34) -> (64, 34) -> arc(64, 54, r=20) -> (84, 54) -> (84, 92)
      const hSeg = distToSegment(px, py, 42, 34, 64, 34);
      const arcSeg = distToQuarterArc(px, py, 64, 54, 20);
      const vSeg = distToSegment(px, py, 84, 54, 84, 92);
      const branchDist = Math.min(hSeg, arcSeg, vSeg);
      const branchAlpha = Math.max(0, Math.min(1, (6.0 - branchDist) * s));
      if (branchAlpha > 0) {
        blendPixel(buf, idx, 139, 92, 246, branchAlpha); // #8B5CF6
      }

      // Clean diagonal prune cut gap (#0B1120)
      const gapDist = distToSegment(px, py, 68, 74, 98, 48);
      const gapAlpha = Math.max(0, Math.min(1, (6.5 - gapDist) * s));
      if (gapAlpha > 0) {
        blendPixel(buf, idx, 11, 17, 32, gapAlpha);
      }

      // Crisp prune slash highlight (#A78BFA)
      const slashDist = distToSegment(px, py, 70, 72, 96, 49);
      const slashAlpha = Math.max(0, Math.min(1, (3.0 - slashDist) * s));
      if (slashAlpha > 0) {
        blendPixel(buf, idx, 167, 139, 250, slashAlpha);
      }

      // Emerald main trunk (#10B981)
      const trunkDist = distToSegment(px, py, 42, 34, 42, 92);
      const trunkAlpha = Math.max(0, Math.min(1, (6.0 - trunkDist) * s));
      if (trunkAlpha > 0) {
        blendPixel(buf, idx, 16, 185, 129, trunkAlpha);
      }

      // Hollow node rings
      const nodes = [
        { cx: 42, cy: 34, r: 14, inner: 6.5, rgb: [16, 185, 129] },
        { cx: 42, cy: 92, r: 14, inner: 6.5, rgb: [16, 185, 129] },
        { cx: 84, cy: 92, r: 14, inner: 6.5, rgb: [139, 92, 246] },
      ];
      for (const node of nodes) {
        const d = Math.hypot(px - node.cx, py - node.cy);
        const outerA = Math.max(0, Math.min(1, (node.r - d) * s));
        if (outerA > 0) {
          blendPixel(buf, idx, node.rgb[0], node.rgb[1], node.rgb[2], outerA);
        }
        const innerA = Math.max(0, Math.min(1, (node.inner - d) * s));
        if (innerA > 0) {
          blendPixel(buf, idx, 11, 17, 32, innerA);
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
