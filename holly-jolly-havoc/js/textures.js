// Textures. Building surfaces (snow, stone, brick, wood, bark, roof tiles) use
// photo-scanned CC0 materials from Poly Haven (textures/, see textures/CREDITS.md),
// each with colour, normal and roughness maps. Everything festive and stylised
// (felt, candy, wrapping paper, sky, sparkles…) is still painted here at load time,
// and a photo that fails to load falls back to its procedural version.
import * as THREE from 'three';

export const TX = {};

// ------------------------------------------------------------------ noise helpers
export function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mixc = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
const frac = (x) => x - Math.floor(x);

// Value noise that wraps every px cells horizontally and py cells vertically.
function valueNoise(seed, px, py = px) {
  const r = mulberry32(seed);
  const g = new Float32Array(px * py);
  for (let i = 0; i < g.length; i++) g[i] = r();
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const x0 = ((xi % px) + px) % px, x1 = (x0 + 1) % px;
    const y0 = ((yi % py) + py) % py, y1 = (y0 + 1) % py;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = g[y0 * px + x0], b = g[y0 * px + x1], c = g[y1 * px + x0], d = g[y1 * px + x1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}
// Fractal noise in [0,1] over u,v in [0,1), seamless at the edges.
function fbm(seed, px, py = px, oct = 5, pers = 0.5) {
  const L = [];
  let norm = 0;
  for (let o = 0; o < oct; o++) {
    const f = 1 << o, a = Math.pow(pers, o);
    L.push({ n: valueNoise(seed + o * 7919, px * f, py * f), sx: px * f, sy: py * f, a });
    norm += a;
  }
  return (u, v) => {
    let s = 0;
    for (let i = 0; i < L.length; i++) { const l = L[i]; s += l.n(u * l.sx, v * l.sy) * l.a; }
    return s / norm;
  };
}
// Tileable cellular noise; returns {f1, f2, id} (shared object, copy what you need).
function worley(seed, n) {
  const r = mulberry32(seed);
  const pts = new Float32Array(n * n * 2), ids = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) { pts[i * 2] = r(); pts[i * 2 + 1] = r(); ids[i] = r(); }
  const out = { f1: 0, f2: 0, id: 0 };
  return (u, v) => {
    const x = u * n, y = v * n, xi = Math.floor(x), yi = Math.floor(y);
    let f1 = 9, f2 = 9, id = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = xi + dx, cy = yi + dy;
      const wx = ((cx % n) + n) % n, wy = ((cy % n) + n) % n, k = wy * n + wx;
      const px = cx + pts[k * 2], py = cy + pts[k * 2 + 1];
      const d = Math.hypot(x - px, y - py);
      if (d < f1) { f2 = f1; f1 = d; id = ids[k]; } else if (d < f2) f2 = d;
    }
    out.f1 = f1; out.f2 = f2; out.id = id;
    return out;
  };
}

// ------------------------------------------------------------------ canvas helpers
function cnv(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

// Calls fn(u, v, x, y, out) per pixel; fn writes 0..255 into out[0..3].
function paint(w, h, fn, canvas) {
  const c = canvas || cnv(w, h), ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h), d = img.data, out = [0, 0, 0, 255];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    out[3] = 255;
    fn((x + 0.5) / w, (y + 0.5) / h, x, y, out);
    const i = (y * w + x) * 4;
    d[i] = out[0]; d[i + 1] = out[1]; d[i + 2] = out[2]; d[i + 3] = out[3];
  }
  ctx.putImageData(img, 0, 0);
  return c;
}
// Paint colour + height together. fn returns height (0..1) and writes colour into out.
function paintH(size, fn) {
  const H = new Float32Array(size * size);
  const c = paint(size, size, (u, v, x, y, out) => { H[y * size + x] = fn(u, v, x, y, out); });
  return { c, H };
}
function normalFromHeight(H, size, strength = 2) {
  const m = size - 1;
  return paint(size, size, (u, v, x, y, out) => {
    const l = H[y * size + ((x - 1) & m)], r = H[y * size + ((x + 1) & m)];
    const t = H[((y - 1) & m) * size + x], b = H[((y + 1) & m) * size + x];
    let nx = -(r - l) * strength, ny = (b - t) * strength, nz = 1;
    const len = Math.hypot(nx, ny, nz);
    out[0] = (nx / len * 0.5 + 0.5) * 255; out[1] = (ny / len * 0.5 + 0.5) * 255; out[2] = (nz / len * 0.5 + 0.5) * 255;
  });
}
const put = (out, c, k = 1) => { out[0] = c[0] * k; out[1] = c[1] * k; out[2] = c[2] * k; };

// ------------------------------------------------------------------ material textures
function genSnow() {
  const S = 512, a = fbm(11, 4, 4, 5), b = fbm(12, 32, 32, 3), r = mulberry32(5);
  const { c, H } = paintH(S, (u, v, x, y, out) => {
    const h = a(u, v) * 0.7 + b(u, v) * 0.3;
    const col = mixc([200, 214, 238], [252, 253, 255], smooth(0.25, 0.7, h));
    put(out, col);
    if (r() < 0.0035) { out[0] = out[1] = out[2] = 255; }
    return h;
  });
  return { snow: c, snow_n: normalFromHeight(H, S, 3) };
}

function genIce() {
  const S = 512, a = fbm(21, 3, 3, 5), w1 = worley(22, 6), w2 = worley(23, 16);
  const { c, H } = paintH(S, (u, v, x, y, out) => {
    const n = a(u, v);
    let e1 = w1(u, v); const c1 = e1.f2 - e1.f1;
    const e2 = w2(u, v); const c2 = e2.f2 - e2.f1;
    const crack = Math.max(1 - smooth(0.0, 0.05, c1), (1 - smooth(0.0, 0.04, c2)) * 0.45);
    let col = mixc([40, 95, 150], [150, 205, 240], smooth(0.25, 0.8, n));
    col = mixc(col, [235, 248, 255], crack * 0.85);
    put(out, col);
    return n * 0.2 - crack * 0.6;
  });
  return { ice: c, ice_n: normalFromHeight(H, S, 2) };
}

function genBrick() {
  const S = 512, rows = 8, cols = 4, n = fbm(31, 16, 16, 4), r = mulberry32(31);
  const tint = []; for (let i = 0; i < rows * cols * 2; i++) tint.push([r(), r()]);
  const { c, H } = paintH(S, (u, v, x, y, out) => {
    const row = Math.floor(v * rows), off = row % 2 ? 0.5 : 0;
    const cu = u * cols + off, col = Math.floor(cu) % cols;
    const lu = frac(cu), lv = frac(v * rows);
    const dpx = Math.min(Math.min(lu, 1 - lu) * (S / cols), Math.min(lv, 1 - lv) * (S / rows));
    const edge = smooth(0, 14, dpx);
    const mortar = 1 - smooth(2.5, 4.5, dpx + (n(u * 3 % 1, v) - 0.5) * 2);
    const t = tint[row * cols + col], nn = n(u, v);
    let bc = [140 + t[0] * 50, 52 + t[1] * 22, 38 + t[1] * 14];
    bc = bc.map((k) => k * (0.8 + nn * 0.4) * (0.8 + edge * 0.2));
    const mc = [175 + nn * 30, 170 + nn * 30, 165 + nn * 28];
    put(out, mixc(bc, mc, mortar));
    return (1 - mortar) * (0.7 + nn * 0.3);
  });
  return { brick: c, brick_n: normalFromHeight(H, S, 4) };
}

function genStone() {
  const S = 512, rows = 4, cols = 2, n = fbm(41, 8, 8, 5), n2 = fbm(42, 32, 32, 3), r = mulberry32(41);
  const tint = []; for (let i = 0; i < 64; i++) tint.push(r());
  const { c, H } = paintH(S, (u, v, x, y, out) => {
    const row = Math.floor(v * rows), off = (row % 2) * 0.5 + (row % 3) * 0.17;
    const cu = u * cols + off, col = ((Math.floor(cu) % cols) + cols) % cols;
    const lu = frac(cu), lv = frac(v * rows);
    const d = Math.min(Math.min(lu, 1 - lu) * (S / cols), Math.min(lv, 1 - lv) * (S / rows)) + (n2(u, v) - 0.5) * 10;
    const gap = 1 - smooth(2, 6, d);
    const t = tint[row * cols + col], nn = n(u, v);
    let sc = [105 + t * 40, 110 + t * 38, 122 + t * 35].map((k) => k * (0.75 + nn * 0.5));
    // frost dusting on the top edge of each block
    const frost = smooth(0.2, 0.0, lv) * smooth(0.35, 0.65, n2(u * 1, v)) * (1 - gap);
    sc = mixc(sc, [235, 240, 250], frost * 0.8);
    put(out, mixc(sc, [60, 62, 70], gap));
    return (1 - gap) * (0.6 + nn * 0.4) + frost * 0.1;
  });
  return { stone: c, stone_n: normalFromHeight(H, S, 4) };
}

function genCobble() {
  const S = 512, w = worley(51, 9), n = fbm(52, 16, 16, 4);
  const { c, H } = paintH(S, (u, v, x, y, out) => {
    const e = w(u, v), edge = e.f2 - e.f1, id = e.id, nn = n(u, v);
    const gap = 1 - smooth(0.06, 0.14, edge + (nn - 0.5) * 0.08);
    const g = 95 + id * 60;
    const sc = [g * (0.95 + nn * 0.2), g * (0.95 + nn * 0.2), g * (1.05 + nn * 0.2)];
    put(out, mixc(sc, [225, 232, 245], gap));
    return smooth(0.0, 0.35, edge) * (1 - gap * 0.6);
  });
  return { cobble: c, cobble_n: normalFromHeight(H, S, 3) };
}

function grainColor(g, base) {
  const rings = 0.5 + 0.5 * Math.sin(g * 60);
  return base.map((k) => k * (0.72 + rings * 0.18 + g * 0.25));
}
function genPlanks() {
  const S = 512, P = 4, grain = fbm(61, 24, 2, 4), n = fbm(62, 8, 8, 3), r = mulberry32(61);
  const joints = [], tint = [];
  for (let i = 0; i < P; i++) { joints.push(r()); tint.push(r()); }
  const { c, H } = paintH(S, (u, v, x, y, out) => {
    const p = Math.floor(u * P), lu = frac(u * P);
    const g = grain(u, v);
    const base = [150 + tint[p] * 30, 98 + tint[p] * 20, 58 + tint[p] * 10];
    let col = grainColor(g, base);
    const gapX = 1 - smooth(0.0, 0.04, Math.min(lu, 1 - lu));
    const jv = Math.abs(v - joints[p]);
    const gapY = 1 - smooth(0.0, 0.006, Math.min(jv, 1 - jv));
    const gap = Math.max(gapX, gapY);
    // nails near the joints
    const nd = Math.min(Math.hypot((lu - 0.5) * 0.25, jv - 0.02), Math.hypot((lu - 0.5) * 0.25, Math.abs(jv - 0.98)));
    col = col.map((k) => k * (0.9 + n(u, v) * 0.2));
    if (nd < 0.006) col = [70, 70, 75];
    put(out, mixc(col, [35, 22, 14], gap));
    return (1 - gap) * (0.8 + g * 0.2);
  });
  return { planks: c, planks_n: normalFromHeight(H, S, 3) };
}

function genCrate() {
  const S = 512, gv = fbm(71, 24, 2, 4), gh = fbm(72, 2, 24, 4), gd = fbm(73, 12, 12, 4);
  const b = 0.12;
  const { c, H } = paintH(S, (u, v, x, y, out) => {
    let col, h = 0.8;
    const inFrameV = u < b || u > 1 - b, inFrameH = v < b || v > 1 - b;
    const dd = Math.abs(u - v) / Math.SQRT2;
    if (inFrameH) { col = grainColor(gh(u, v), [120, 78, 44]); h = 1; }
    else if (inFrameV) { col = grainColor(gv(u, v), [125, 82, 46]); h = 1; }
    else if (dd < 0.07) { col = grainColor(gd((u + v) * 0.5, (u - v) * 0.5 + 0.5), [135, 90, 50]); h = 0.95; }
    else {
      const lv = frac(v * 4);
      col = grainColor(gh(u, v), [160, 110, 62]);
      const gap = 1 - smooth(0, 0.05, Math.min(lv, 1 - lv));
      col = mixc(col, [40, 26, 16], gap * 0.9);
      h = 0.6 * (1 - gap * 0.5);
    }
    // bevel darkening at the frame edges
    const fe = Math.min(Math.abs(u - b), Math.abs(u - (1 - b)), Math.abs(v - b), Math.abs(v - (1 - b)));
    col = col.map((k) => k * (0.75 + smooth(0, 0.012, fe) * 0.25));
    // corner bolts
    for (const [bx, by] of [[b / 2, b / 2], [1 - b / 2, b / 2], [b / 2, 1 - b / 2], [1 - b / 2, 1 - b / 2]]) {
      if (Math.hypot(u - bx, v - by) < 0.018) { col = [90, 90, 96]; h = 1.1; }
    }
    put(out, col);
    return h;
  });
  return { crate: c, crate_n: normalFromHeight(H, S, 4) };
}

function genBark() {
  const S = 256, a = fbm(81, 12, 2, 5), b = fbm(82, 4, 4, 3);
  const { c, H } = paintH(S, (u, v, x, y, out) => {
    const h = a(u, v), ridge = Math.abs(Math.sin(h * 14 + u * 40));
    const k = 0.55 + ridge * 0.35 + b(u, v) * 0.3;
    put(out, [92 * k, 62 * k, 42 * k]);
    return ridge * 0.7 + h * 0.3;
  });
  return { bark: c, bark_n: normalFromHeight(H, S, 3) };
}

function genPine() {
  const S = 512, c = cnv(S), ctx = c.getContext('2d'), r = mulberry32(91);
  ctx.fillStyle = '#123a24'; ctx.fillRect(0, 0, S, S);
  const greens = ['#1b5232', '#22663c', '#2c7a47', '#185030', '#3a8a52', '#0f3b22'];
  ctx.lineCap = 'round';
  for (let i = 0; i < 9000; i++) {
    const x = r() * S, y = r() * S, a = Math.PI / 2 + (r() - 0.5) * 1.6, len = 8 + r() * 14;
    ctx.strokeStyle = greens[Math.floor(r() * greens.length)];
    ctx.lineWidth = 1.2 + r() * 1.5;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const X = x + ox, Y = y + oy;
      if (X < -30 || X > S + 30 || Y < -30 || Y > S + 30) continue;
      ctx.beginPath(); ctx.moveTo(X, Y); ctx.lineTo(X + Math.cos(a) * len, Y + Math.sin(a) * len); ctx.stroke();
    }
  }
  // dusting of snow
  for (let i = 0; i < 500; i++) {
    const x = r() * S, y = r() * S;
    ctx.fillStyle = `rgba(240,246,255,${0.4 + r() * 0.5})`;
    ctx.beginPath(); ctx.arc(x, y, 1 + r() * 2.5, 0, Math.PI * 2); ctx.fill();
  }
  return { pine: c };
}

function genCandy() {
  const S = 256, n = fbm(101, 8, 8, 3);
  const c = paint(S, S, (u, v, x, y, out) => {
    const t = frac((u + v) * 3);
    const red = smooth(0.0, 0.015, t) * (1 - smooth(0.33, 0.345, t)) + smooth(0.52, 0.535, t) * (1 - smooth(0.6, 0.615, t));
    const col = mixc([250, 248, 244], [205, 18, 34], red);
    put(out, col, 0.95 + n(u, v) * 0.08);
  });
  return { candy: c };
}

// Wrapping papers: each box face gets the full image, so the ribbon cross lands on every face.
function genWrap(name, bg, fg, ribbon, kind, seed) {
  const S = 512, c = cnv(S), ctx = c.getContext('2d'), r = mulberry32(seed);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = fg; ctx.strokeStyle = fg;
  const N = 6, step = S / N;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i + 0.5 + (j % 2) * 0.5) * step, y = (j + 0.5) * step;
    const rot = r() * Math.PI;
    ctx.save(); ctx.translate(x % S, y); if (kind !== 'trees') ctx.rotate(rot);
    if (kind === 'dots') { ctx.beginPath(); ctx.arc(0, 0, step * 0.16, 0, Math.PI * 2); ctx.fill(); }
    else if (kind === 'stars') { starPath(ctx, 5, step * 0.22, step * 0.09); ctx.fill(); }
    else if (kind === 'flakes') { flakePath(ctx, step * 0.22); }
    else if (kind === 'trees') { ctx.beginPath(); ctx.moveTo(0, -step * 0.25); ctx.lineTo(step * 0.18, step * 0.2); ctx.lineTo(-step * 0.18, step * 0.2); ctx.fill(); }
    ctx.restore();
  }
  if (kind === 'stripes') {
    ctx.lineWidth = 14;
    for (let i = -S; i < S * 2; i += 56) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + S, S); ctx.stroke(); }
  }
  // ribbon cross with highlights
  const rw = S * 0.13;
  const grad = (horiz) => {
    const g = horiz ? ctx.createLinearGradient(0, S / 2 - rw / 2, 0, S / 2 + rw / 2) : ctx.createLinearGradient(S / 2 - rw / 2, 0, S / 2 + rw / 2, 0);
    g.addColorStop(0, shade(ribbon, 0.6)); g.addColorStop(0.3, ribbon); g.addColorStop(0.5, shade(ribbon, 1.35)); g.addColorStop(0.7, ribbon); g.addColorStop(1, shade(ribbon, 0.6));
    return g;
  };
  ctx.fillStyle = grad(false); ctx.fillRect(S / 2 - rw / 2, 0, rw, S);
  ctx.fillStyle = grad(true); ctx.fillRect(0, S / 2 - rw / 2, S, rw);
  return { [name]: c };
}
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
function starPath(ctx, pts, ro, ri) {
  ctx.beginPath();
  for (let i = 0; i < pts * 2; i++) {
    const a = (i / (pts * 2)) * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? ri : ro;
    ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath();
}
function flakePath(ctx, R) {
  ctx.lineWidth = Math.max(1.5, R * 0.14); ctx.lineCap = 'round';
  for (let k = 0; k < 6; k++) {
    ctx.save(); ctx.rotate((k * Math.PI) / 3);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -R);
    ctx.moveTo(0, -R * 0.55); ctx.lineTo(R * 0.25, -R * 0.8); ctx.moveTo(0, -R * 0.55); ctx.lineTo(-R * 0.25, -R * 0.8);
    ctx.stroke(); ctx.restore();
  }
}

function genGingerbread() {
  const S = 512, a = fbm(111, 8, 8, 5), b = fbm(112, 48, 48, 2), r = mulberry32(111);
  const { c, H } = paintH(S, (u, v, x, y, out) => {
    const h = a(u, v) * 0.6 + b(u, v) * 0.4;
    let col = mixc([118, 62, 26], [184, 108, 50], smooth(0.25, 0.75, h));
    if (r() < 0.012) col = col.map((k) => k * 0.55);
    put(out, col);
    return h;
  });
  return { ginger: c, ginger_n: normalFromHeight(H, S, 3) };
}

function genRoof() {
  const S = 512, rows = 8, cols = 8, n = fbm(121, 8, 8, 5), n2 = fbm(122, 24, 24, 3);
  const { c, H } = paintH(S, (u, v, x, y, out) => {
    const row = Math.floor(v * rows), off = row % 2 ? 0.5 : 0;
    const cu = u * cols + off, lu = frac(cu) - 0.5, lv = frac(v * rows);
    // scalloped bottom edge: each shingle is rounded at the bottom
    const curve = 1 - Math.sqrt(Math.max(0, 0.25 - lu * lu)) * 0.6;
    const inShingle = lv < curve ? 1 : 0;
    const edge = smooth(0, 0.08, curve - lv);
    const tint = 0.85 + frac(Math.sin((row * 13 + Math.floor(cu)) * 91.7) * 4375) * 0.3;
    let col = [120 * tint, 44 * tint, 38 * tint].map((k) => k * (0.6 + edge * 0.4));
    if (!inShingle) col = [50, 22, 20];
    const snowAmt = smooth(0.56, 0.66, n(u, v) * 0.8 + (1 - lv) * 0.15 + n2(u, v) * 0.15);
    col = mixc(col, [240, 245, 252], snowAmt);
    put(out, col);
    return edge * 0.6 + snowAmt * 0.5;
  });
  return { roof: c, roof_n: normalFromHeight(H, S, 3) };
}

function genWindow() {
  const S = 256, c = cnv(S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S * 0.5, S * 0.6, 10, S * 0.5, S * 0.5, S * 0.7);
  g.addColorStop(0, '#fff1b8'); g.addColorStop(0.5, '#ffc265'); g.addColorStop(1, '#e0702a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  // curtains
  ctx.fillStyle = 'rgba(160,20,30,0.85)';
  ctx.beginPath(); ctx.moveTo(18, 18); ctx.quadraticCurveTo(70, 120, 30, S - 18); ctx.lineTo(18, S - 18); ctx.fill();
  ctx.beginPath(); ctx.moveTo(S - 18, 18); ctx.quadraticCurveTo(S - 70, 120, S - 30, S - 18); ctx.lineTo(S - 18, S - 18); ctx.fill();
  // little tree silhouette inside
  ctx.fillStyle = 'rgba(40,70,30,0.6)';
  ctx.beginPath(); ctx.moveTo(S * 0.62, S * 0.45); ctx.lineTo(S * 0.75, S * 0.86); ctx.lineTo(S * 0.49, S * 0.86); ctx.fill();
  ctx.fillStyle = '#3a2416';
  ctx.fillRect(0, 0, S, 18); ctx.fillRect(0, S - 18, S, 18); ctx.fillRect(0, 0, 18, S); ctx.fillRect(S - 18, 0, 18, S);
  ctx.fillRect(S / 2 - 7, 0, 14, S); ctx.fillRect(0, S / 2 - 7, S, 14);
  ctx.fillStyle = '#f4f8ff'; ctx.fillRect(0, S - 26, S, 12);
  return { window: c };
}

function genKnit() {
  const S = 256, n = fbm(131, 16, 16, 3);
  const c = paint(S, S, (u, v, x, y, out) => {
    const cx = 16, cy = 16;
    const lu = frac(u * cx), lv = frac(v * cy * 1.0), row = Math.floor(v * cy);
    const vshape = Math.abs(lu - 0.5) * 2;
    const stitch = 1 - Math.abs(frac(lv + vshape * 0.5) - 0.5) * 2;
    const band = row % 8;
    let col = [190, 24, 36];
    if (band === 3 || band === 4) col = [245, 245, 240];
    if (band === 0) col = [26, 110, 56];
    // tiny snowflake dots in the white band
    if ((band === 3 || band === 4) && (Math.floor(u * cx) + row) % 4 === 0) col = [26, 110, 56];
    put(out, col, 0.65 + stitch * 0.35 + (n(u, v) - 0.5) * 0.1);
  });
  return { knit: c };
}

function genFur() {
  const S = 256, c = cnv(S), ctx = c.getContext('2d'), r = mulberry32(141);
  ctx.fillStyle = '#b8bcc4'; ctx.fillRect(0, 0, S, S);
  ctx.lineCap = 'round';
  for (let i = 0; i < 5000; i++) {
    const x = r() * S, y = r() * S, len = 6 + r() * 10, a = Math.PI / 2 + (r() - 0.5) * 0.7, l = 150 + r() * 105;
    ctx.strokeStyle = `rgb(${l},${l},${l + 6})`; ctx.lineWidth = 1 + r();
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      ctx.beginPath(); ctx.moveTo(x + ox, y + oy);
      ctx.quadraticCurveTo(x + ox + 3, y + oy + len / 2, x + ox + Math.cos(a) * len, y + oy + Math.sin(a) * len); ctx.stroke();
    }
  }
  return { fur: c };
}

function genMetal() {
  const S = 256, a = fbm(151, 2, 64, 3), b = fbm(152, 8, 8, 3);
  const c = paint(S, S, (u, v, x, y, out) => {
    const k = 0.75 + a(u, v) * 0.3 + b(u, v) * 0.1;
    put(out, [110 * k, 114 * k, 122 * k]);
  });
  return { metal: c };
}

function genGold() {
  const S = 256, a = fbm(161, 6, 6, 4);
  const c = paint(S, S, (u, v, x, y, out) => {
    const k = 0.8 + a(u, v) * 0.4;
    put(out, [240 * k, 186 * k, 70 * k]);
  });
  return { gold: c };
}

function genFelt() {
  const S = 256, a = fbm(171, 32, 32, 3), b = fbm(172, 6, 6, 3);
  const c = paint(S, S, (u, v, x, y, out) => {
    const k = 0.82 + a(u, v) * 0.18 + b(u, v) * 0.08;
    put(out, [255 * k, 255 * k, 255 * k].map((q) => Math.min(255, q)));
  });
  return { felt: c };
}

// ------------------------------------------------------------------ sky + sprites
function genSky() {
  const W = 2048, Hh = 1024, c = cnv(W, Hh), ctx = c.getContext('2d'), r = mulberry32(181);
  const g = ctx.createLinearGradient(0, 0, 0, Hh);
  g.addColorStop(0, '#03050f'); g.addColorStop(0.25, '#071029'); g.addColorStop(0.42, '#162a55');
  g.addColorStop(0.5, '#2d4a80'); g.addColorStop(0.56, '#1a2b4e'); g.addColorStop(1, '#0c1428');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, Hh);
  // stars, denser towards the zenith
  for (let i = 0; i < 2600; i++) {
    const y = Math.pow(r(), 1.6) * Hh * 0.5, x = r() * W;
    const s = r() < 0.03 ? 1.6 + r() * 1.2 : 0.5 + r() * 0.8;
    const tint = r();
    ctx.fillStyle = tint < 0.1 ? `rgba(255,220,190,${0.5 + r() * 0.5})` : tint < 0.2 ? `rgba(190,215,255,${0.5 + r() * 0.5})` : `rgba(255,255,255,${0.3 + r() * 0.7})`;
    ctx.beginPath(); ctx.arc(x, y, s, 0, Math.PI * 2); ctx.fill();
  }
  // aurora curtains (periodic in x so the panorama wraps without a seam)
  ctx.globalCompositeOperation = 'lighter';
  const n = fbm(182, 6, 1, 4), n2 = fbm(183, 24, 1, 3);
  for (let x = 0; x < W; x += 2) {
    const u = x / W;
    const base = Hh * (0.2 + 0.07 * Math.sin(u * Math.PI * 4 + 1) + (n(u, 0.5) - 0.5) * 0.12);
    const strength = smooth(0.35, 0.7, n(u + 0.3, 0.2)) * (0.4 + n2(u, 0.5) * 0.6);
    if (strength < 0.02) continue;
    const len = Hh * (0.1 + n2(u, 0.1) * 0.12);
    const lg = ctx.createLinearGradient(0, base - len * 0.4, 0, base + len);
    lg.addColorStop(0, 'rgba(160,60,200,0)');
    lg.addColorStop(0.25, `rgba(150,70,210,${0.12 * strength})`);
    lg.addColorStop(0.55, `rgba(60,255,150,${0.35 * strength})`);
    lg.addColorStop(1, 'rgba(40,200,120,0)');
    ctx.fillStyle = lg; ctx.fillRect(x, base - len * 0.4, 2, len * 1.4);
  }
  ctx.globalCompositeOperation = 'source-over';
  return { sky: c };
}

function genMoon() {
  const S = 256, a = fbm(191, 4, 4, 5), w = worley(192, 5);
  const c = paint(S, S, (u, v, x, y, out) => {
    const dx = u - 0.5, dy = v - 0.5, d = Math.hypot(dx, dy);
    const disc = 1 - smooth(0.3, 0.31, d);
    const glow = Math.pow(1 - smooth(0.0, 0.5, d), 2.2) * 0.55;
    const e = w(u, v);
    const crater = smooth(0.25, 0.0, e.f1) * 0.25;
    const k = 0.78 + a(u, v) * 0.3 - crater;
    out[0] = lerp(200, 250 * k, disc); out[1] = lerp(220, 245 * k, disc); out[2] = lerp(255, 225 * k, disc);
    out[3] = clamp(disc + glow) * 255;
  });
  return { moon: c };
}

// 2x2 particle atlas: soft dot | smoke puff | sparkle star | snowflake
function genAtlas() {
  const S = 256, Q = 128, c = cnv(S), ctx = c.getContext('2d');
  // soft dot
  let g = ctx.createRadialGradient(64, 64, 0, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.45, 'rgba(255,255,255,0.85)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, Q, Q);
  // smoke puff: several overlapping soft blobs
  const r = mulberry32(201);
  for (let i = 0; i < 14; i++) {
    const x = Q + 64 + (r() - 0.5) * 50, y = 64 + (r() - 0.5) * 50, rad = 18 + r() * 22;
    g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
  }
  // sparkle
  ctx.save(); ctx.translate(64, Q + 64);
  g = ctx.createRadialGradient(0, 0, 0, 0, 0, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(-64, -64, 128, 128);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  for (let k = 0; k < 4; k++) {
    ctx.rotate(Math.PI / 2);
    ctx.beginPath(); ctx.moveTo(-5, 0); ctx.lineTo(0, -60); ctx.lineTo(5, 0); ctx.fill();
  }
  ctx.restore();
  // snowflake
  ctx.save(); ctx.translate(Q + 64, Q + 64);
  ctx.strokeStyle = 'rgba(255,255,255,1)';
  flakePath(ctx, 52);
  ctx.restore();
  return { atlas: c };
}

function genGlow() {
  const S = 128, c = cnv(S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return { glow: c };
}

function genRing() {
  const S = 256;
  const c = paint(S, S, (u, v, x, y, out) => {
    const d = Math.hypot(u - 0.5, v - 0.5) * 2;
    const ring = Math.exp(-Math.pow((d - 0.93) / 0.04, 2));
    const fill = d < 0.95 ? 0.18 + 0.1 * Math.sin(d * 40) : 0;
    out[0] = 255; out[1] = 255; out[2] = 255; out[3] = clamp(ring + fill) * 255;
  });
  return { ring: c };
}

function genSplat() {
  const S = 128, c = cnv(S), ctx = c.getContext('2d'), r = mulberry32(211);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath(); ctx.arc(64, 64, 26, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 16; i++) {
    const a = r() * Math.PI * 2, d = 24 + r() * 30, rr = 3 + r() * 9;
    ctx.beginPath(); ctx.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, rr, 0, Math.PI * 2); ctx.fill();
  }
  return { splat: c };
}

function genScorch() {
  const S = 128, n = fbm(221, 6, 6, 4);
  const c = paint(S, S, (u, v, x, y, out) => {
    const d = Math.hypot(u - 0.5, v - 0.5) * 2 + (n(u, v) - 0.5) * 0.5;
    out[0] = 25; out[1] = 18; out[2] = 16; out[3] = (1 - smooth(0.3, 0.9, d)) * 220;
  });
  return { scorch: c };
}

function genMuzzle() {
  const S = 128, c = cnv(S), ctx = c.getContext('2d'), r = mulberry32(231);
  ctx.translate(64, 64);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 50);
  g.addColorStop(0, 'rgba(255,255,240,1)'); g.addColorStop(0.3, 'rgba(255,220,120,0.9)'); g.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = g;
  for (let k = 0; k < 9; k++) {
    ctx.save(); ctx.rotate((k / 9) * Math.PI * 2 + r() * 0.3);
    ctx.beginPath(); ctx.moveTo(-9, 0); ctx.lineTo(0, -(34 + r() * 28)); ctx.lineTo(9, 0); ctx.fill();
    ctx.restore();
  }
  ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.fill();
  return { muzzle: c };
}

function genFlake() {
  const S = 64, c = cnv(S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return { flake: c };
}

function genBarrier() {
  const S = 256, n = fbm(241, 4, 8, 4);
  const c = paint(S, S, (u, v, x, y, out) => {
    const k = n(u, v);
    const lines = Math.pow(0.5 + 0.5 * Math.sin((u * 6 + k * 2) * Math.PI * 2), 8);
    out[0] = 140 + lines * 115; out[1] = 220 + lines * 35; out[2] = 255;
    out[3] = (0.15 + lines * 0.6 + k * 0.15) * 255;
  });
  return { barrier: c };
}

// photo materials: name -> how many times to repeat it on the existing UVs so it
// shows at its real-world size (world UVs repeat every few metres)
const PHOTOS = {
  snow: 2, cobble: 1.75, brick: 2.4, stone: 1.9, planks: 2.4, bark: 1.4, roof: 0.75, crate: 1,
};

async function loadPhotos(maxAniso, onProgress) {
  const loader = new THREE.TextureLoader();
  const names = Object.keys(PHOTOS);
  let done = 0;
  const one = async (name, suffix) => {
    const t = await loader.loadAsync(`textures/${name}${suffix}.jpg`);
    t.colorSpace = suffix ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(16, maxAniso);
    t.repeat.setScalar(PHOTOS[name]);
    return t;
  };
  await Promise.all(names.map(async (name) => {
    try {
      const [map, nor, rough] = await Promise.all([one(name, ''), one(name, '_n'), one(name, '_r')]);
      TX[name] = map; TX[name + '_n'] = nor; TX[name + '_r'] = rough;
    } catch (e) {
      console.warn(`Texture ${name} failed to load, painting it instead`, e);
    }
    onProgress?.(++done / names.length * 0.4, 'Unpacking photo textures');
  }));
}

// [loading label, generator, photo it can be skipped for]
const JOBS = [
  ['Packing snow', genSnow, 'snow'], ['Freezing the pond', genIce], ['Laying bricks', genBrick, 'brick'], ['Carving stone', genStone, 'stone'],
  ['Setting cobbles', genCobble, 'cobble'], ['Sawing planks', genPlanks, 'planks'], ['Nailing crates', genCrate, 'crate'], ['Growing bark', genBark, 'bark'],
  ['Growing pine needles', genPine], ['Twisting candy canes', genCandy],
  ['Wrapping presents', () => genWrap('wrap_red', '#b3121f', '#f2c34d', '#f2c34d', 'dots', 251)],
  ['Wrapping presents', () => genWrap('wrap_green', '#17663a', '#eef4ff', '#d4202f', 'stripes', 252)],
  ['Wrapping presents', () => genWrap('wrap_blue', '#1d3f8f', '#dfe8ff', '#e9edf5', 'flakes', 253)],
  ['Wrapping presents', () => genWrap('wrap_gold', '#d9a530', '#a3101c', '#a3101c', 'stars', 254)],
  ['Wrapping presents', () => genWrap('wrap_white', '#f2f4f8', '#1d7a44', '#c0182a', 'trees', 255)],
  ['Baking gingerbread', genGingerbread], ['Shingling roofs', genRoof, 'roof'], ['Lighting windows', genWindow],
  ['Knitting sweaters', genKnit], ['Brushing fur', genFur], ['Polishing metal', genMetal], ['Gilding ornaments', genGold],
  ['Cutting felt', genFelt], ['Painting the aurora', genSky], ['Hanging the moon', genMoon], ['Making sparkles', genAtlas],
  ['Making sparkles', genGlow], ['Making sparkles', genRing], ['Making sparkles', genSplat], ['Making sparkles', genScorch],
  ['Making sparkles', genMuzzle], ['Making sparkles', genFlake], ['Piling snowdrifts', genBarrier],
];

const NON_COLOR = (name) => name.endsWith('_n');

export async function generateTextures(maxAniso = 8, onProgress) {
  await loadPhotos(maxAniso, onProgress);
  for (let i = 0; i < JOBS.length; i++) {
    const [label, fn, photo] = JOBS[i];
    if (photo && TX[photo]) continue;
    onProgress?.(0.4 + (i / JOBS.length) * 0.6, label);
    await new Promise((r) => setTimeout(r, 0));
    const res = fn();
    for (const [name, canvas] of Object.entries(res)) {
      const t = new THREE.CanvasTexture(canvas);
      t.colorSpace = NON_COLOR(name) ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = Math.min(8, maxAniso);
      if (name === 'sky') { t.mapping = THREE.EquirectangularReflectionMapping; t.wrapT = THREE.ClampToEdgeWrapping; }
      TX[name] = t;
    }
  }
  onProgress?.(1, 'Ready');
  return TX;
}
