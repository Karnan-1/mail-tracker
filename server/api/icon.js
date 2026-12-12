// Draws the app icon as a PNG on request: /api/icon?s=192, ?s=512, ?s=180, ?badge=1
const zlib = require('zlib');

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// signed-distance helpers in unit coordinates (0..1)
const sdRoundRect = (x, y, x0, y0, x1, y1, r) => {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hx = (x1 - x0) / 2 - r, hy = (y1 - y0) / 2 - r;
  const qx = Math.abs(x - cx) - hx, qy = Math.abs(y - cy) - hy;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
const sdSegment = (x, y, ax, ay, bx, by) => {
  const px = x - ax, py = y - ay, dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - dx * t, py - dy * t);
};

function draw(size, badge) {
  const buf = Buffer.alloc(size * size * 4);
  const SS = 4; // supersampling per axis
  const stroke = badge ? 0.055 : 0.035;
  const E = { x0: 0.24, y0: 0.32, x1: 0.76, y1: 0.68 };
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (px + (sx + 0.5) / SS) / size, y = (py + (sy + 0.5) / SS) / size;
          let cr = 0, cg = 0, cb = 0, ca = 0;
          if (!badge) { cr = 25; cg = 25; cb = 25; ca = 255; } // full-bleed dark tile (works as maskable)
          const env = Math.abs(sdRoundRect(x, y, E.x0, E.y0, E.x1, E.y1, 0.04)) < stroke;
          const flap = Math.min(sdSegment(x, y, E.x0 + 0.02, E.y0 + 0.02, 0.5, 0.52), sdSegment(x, y, 0.5, 0.52, E.x1 - 0.02, E.y0 + 0.02)) < stroke;
          if (env || flap) { cr = 255; cg = 255; cb = 255; ca = 255; }
          if (!badge) {
            const d = Math.hypot(x - 0.74, y - 0.31);
            if (d < 0.12 + 0.035) { cr = 25; cg = 25; cb = 25; ca = 255; }
            if (d < 0.12) { cr = 52; cg = 199; cb = 89; ca = 255; }
          }
          r += cr * ca; g += cg * ca; b += cb * ca; a += ca;
        }
      }
      const i = (py * size + px) * 4, n = SS * SS;
      buf[i] = a ? Math.round(r / a) : 0; buf[i + 1] = a ? Math.round(g / a) : 0; buf[i + 2] = a ? Math.round(b / a) : 0; buf[i + 3] = Math.round(a / n);
    }
  }
  return png(size, size, buf);
}

const cache = new Map();
module.exports = (req, res) => {
  const badge = req.query.badge === '1';
  const s = badge ? 96 : [180, 192, 512].includes(parseInt(req.query.s, 10)) ? parseInt(req.query.s, 10) : 192;
  const k = (badge ? 'b' : '') + s;
  if (!cache.has(k)) cache.set(k, draw(s, badge));
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
  res.status(200).end(cache.get(k));
};
module.exports.draw = draw;
