// Textures. Building surfaces (snow, stone, brick, wood, bark, roof tiles), boulders
// and gun stocks use photo-scanned CC0 materials from Poly Haven (textures/, see
// textures/CREDITS.md), each with colour, normal and roughness maps. Everything else
// (metals, fabrics, candy, ice, wrapping paper, sky, sparkles…) is painted here at
// load time, most of it with its own normal and roughness maps too, and a photo that
// fails to load falls back to a procedural version.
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
    // wrap with one modulo per axis (this runs millions of times while loading)
    let x0 = xi % px; if (x0 < 0) x0 += px;
    let y0 = yi % py; if (y0 < 0) y0 += py;
    const x1 = x0 + 1 === px ? 0 : x0 + 1, r0 = y0 * px, r1 = (y0 + 1 === py ? 0 : y0 + 1) * px;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = g[r0 + x0], b = g[r0 + x1], c = g[r1 + x0], d = g[r1 + x1];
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
    // compare squared distances; one square root each at the end
    let f1 = 81, f2 = 81, id = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = xi + dx, cy = yi + dy;
      const wx = ((cx % n) + n) % n, wy = ((cy % n) + n) % n, k = wy * n + wx;
      const ox = x - cx - pts[k * 2], oy = y - cy - pts[k * 2 + 1];
      const d = ox * ox + oy * oy;
      if (d < f1) { f2 = f1; f1 = d; id = ids[k]; } else if (d < f2) f2 = d;
    }
    out.f1 = Math.sqrt(f1); out.f2 = Math.sqrt(f2); out.id = id;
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
    const nx = -(r - l) * strength, ny = (b - t) * strength, nz = 1;
    const len = Math.sqrt(nx * nx + ny * ny + 1);
    out[0] = (nx / len * 0.5 + 0.5) * 255; out[1] = (ny / len * 0.5 + 0.5) * 255; out[2] = (nz / len * 0.5 + 0.5) * 255;
  });
}
const put = (out, c, k = 1) => { out[0] = c[0] * k; out[1] = c[1] * k; out[2] = c[2] * k; };

// Paint colour, height and roughness in one pass. fn writes colour into out[0..2] and
// roughness into out[4], and returns height (0..1). Roughness maps are relative: mat()
// multiplies them by the material's roughness, so they average about 0.87.
function paintPBR(S, fn, normalStrength = 2) {
  const H = new Float32Array(S * S), R = new Float32Array(S * S);
  const c = paint(S, S, (u, v, x, y, out) => {
    out[4] = 0.87;
    H[y * S + x] = fn(u, v, x, y, out);
    R[y * S + x] = out[4];
  });
  return { c, n: normalFromHeight(H, S, normalStrength), r: greyMap(R, S) };
}
function greyMap(A, S) {
  return paint(S, S, (u, v, x, y, out) => { out[0] = out[1] = out[2] = clamp(A[y * S + x]) * 255; });
}
// height = brightness of an already painted canvas (for brush-stroke textures)
function heightOf(canvas) {
  const S = canvas.width, d = canvas.getContext('2d').getImageData(0, 0, S, S).data, H = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) H[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) / 255;
  return H;
}
// Tileable mask of fine scratches (0..1 per pixel): thin curved strokes, stamped on the
// CPU (drawing them on a canvas and reading it back stalls on software-rendered canvases).
function scratchMask(S, seed, count, { len = [0.01, 0.08], width = [0.4, 1.1], alpha = [0.25, 0.9], dir = null, spread = 0.3 } = {}) {
  const m = new Float32Array(S * S), r = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    const x = r() * S, y = r() * S, L = (len[0] + r() * (len[1] - len[0])) * S;
    const a = dir === null ? r() * Math.PI * 2 : dir + (r() - 0.5) * spread;
    const ex = x + Math.cos(a) * L, ey = y + Math.sin(a) * L, bend = (r() - 0.5) * 0.3 * L;
    const mx = (x + ex) / 2 - Math.sin(a) * bend, my = (y + ey) / 2 + Math.cos(a) * bend;
    const al = alpha[0] + r() * (alpha[1] - alpha[0]), rad = (width[0] + r() * (width[1] - width[0])) / 2, R = Math.ceil(rad + 1);
    const steps = Math.ceil(L * 1.5) + 1;
    for (let k = 0; k <= steps; k++) {
      // point on the quadratic curve, then a soft round brush around it
      const t = k / steps, it = 1 - t;
      const px = it * it * x + 2 * it * t * mx + t * t * ex, py = it * it * y + 2 * it * t * my + t * t * ey;
      const fx = Math.floor(px), fy = Math.floor(py);
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const X = fx + dx, Y = fy + dy, ox = X + 0.5 - px, oy = Y + 0.5 - py;
        const cov = rad + 0.5 - Math.sqrt(ox * ox + oy * oy);
        if (cov <= 0) continue;
        const v = al * Math.min(1, cov), idx = (((Y % S) + S) % S) * S + (((X % S) + S) % S);
        if (v > m[idx]) m[idx] = v;
      }
    }
  }
  return m;
}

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

// Pond ice: dark clear depths with trapped bubbles, white pressure cracks that
// shatter into a web only here and there, and frost and skate scuffs that dull it.
function genIce() {
  const S = 512, a = fbm(21, 3, 3, 5), w1 = worley(22, 6), w2 = worley(23, 16), fr = fbm(24, 5, 5, 5), fine = fbm(25, 64, 64, 2), r = mulberry32(26);
  const web = fbm(28, 3, 3, 4);
  const scuff = scratchMask(S, 27, 220, { len: [0.03, 0.18], width: [0.6, 2.2], alpha: [0.08, 0.35] });
  const long = scratchMask(S, 29, 26, { len: [0.2, 0.45], width: [0.5, 1.3], alpha: [0.45, 0.9] });
  const { c, n, r: rough } = paintPBR(S, (u, v, x, y, out) => {
    const k = a(u, v);
    const e1 = w1(u, v); const c1 = e1.f2 - e1.f1;
    const e2 = w2(u, v); const c2 = e2.f2 - e2.f1;
    const wm = web(u, v), shatter = smooth(0.5, 0.62, wm);
    const crack = Math.max((1 - smooth(0.0, 0.035, c1)) * shatter, (1 - smooth(0.0, 0.025, c2)) * 0.4 * smooth(0.58, 0.7, wm), long[y * S + x]);
    const halo = (1 - smooth(0.0, 0.12, c1)) * 0.25 * shatter;
    const frost = smooth(0.55, 0.8, fr(u, v)) * 0.7, s = scuff[y * S + x], fn = fine(u, v);
    let col = mixc([22, 60, 105], [120, 180, 225], smooth(0.2, 0.85, k));
    col = mixc(col, [180, 220, 245], halo);
    if (r() < 0.0018) col = mixc(col, [230, 245, 255], 0.7); // trapped bubbles
    col = mixc(col, [215, 232, 248], Math.max(frost, s * 0.6));
    col = mixc(col, [240, 250, 255], crack * 0.9);
    put(out, col);
    out[4] = 0.35 + frost * 0.9 + s * 0.8 + crack * 0.7 + fn * 0.1;
    return k * 0.15 - crack * 0.6 + frost * 0.08 + fn * 0.04;
  }, 2);
  return { ice: c, ice_n: n, ice_r: rough };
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

// One fir sprig: a twig with side shoots, each densely set with short needles that
// sweep forward, darker at the base and fresher at the tips. Strokes are batched per
// colour so thousands of needles stay cheap. ang points from base to tip.
function drawSprig(ctx, x, y, len, ang, r, { scale = 1, shade = 1, snow = 0, wrap = 0 } = {}) {
  // to tile, repeat the sprig across an edge only where it actually crosses one
  const S = wrap, ext = len * 1.25, ox = [0], oy = [0];
  if (S) { if (x + ext > S) ox.push(-S); if (x - ext < 0) ox.push(S); if (y + ext > S) oy.push(-S); if (y - ext < 0) oy.push(S); }
  const shades = [[16, 46, 30], [24, 62, 38], [34, 80, 48], [48, 102, 60], [70, 128, 78]];
  const paths = shades.map(() => []);
  const branch = (bx, by, blen, bang, depth) => {
    const ex = bx + Math.cos(bang) * blen, ey = by + Math.sin(bang) * blen;
    const step = 2.2 * scale, nl = 7 * scale;
    for (let d = step; d < blen; d += step) {
      const t = d / blen, px = bx + Math.cos(bang) * d, py = by + Math.sin(bang) * d;
      const k = Math.min(4, Math.floor((t * 0.7 + r() * 0.5) * 5 * shade));
      for (const side of [-1, 1]) {
        const na = bang + side * (0.75 + r() * 0.35), L = nl * (0.75 + r() * 0.5) * (1 - t * 0.35);
        paths[k].push(px, py, px + Math.cos(na) * L, py + Math.sin(na) * L);
      }
    }
    paths[0].push(bx, by, ex, ey);
    if (depth > 0) {
      const n = 7;
      for (let i = 1; i <= n; i++) {
        const t = i / (n + 1), side = i % 2 ? 1 : -1;
        branch(bx + Math.cos(bang) * blen * t, by + Math.sin(bang) * blen * t, blen * (0.5 - t * 0.3) * (0.8 + r() * 0.4), bang + side * (0.55 + r() * 0.25), depth - 1);
      }
    }
  };
  branch(x, y, len, ang, 1);
  ctx.lineCap = 'round';
  paths.forEach((p, k) => {
    ctx.strokeStyle = `rgb(${shades[k].join(',')})`; ctx.lineWidth = (k === 0 ? 1.8 : 1.3) * scale;
    ctx.beginPath();
    for (const dx of ox) for (const dy of oy) for (let i = 0; i < p.length; i += 4) { ctx.moveTo(p[i] + dx, p[i + 1] + dy); ctx.lineTo(p[i + 2] + dx, p[i + 3] + dy); }
    ctx.stroke();
  });
  // snow settles in soft clumps on top of the shoots
  for (let i = 0; i < snow; i++) {
    const t = 0.2 + r() * 0.7, sx = x + Math.cos(ang) * len * t + (r() - 0.5) * len * 0.25, sy = y + Math.sin(ang) * len * t + (r() - 0.5) * len * 0.2;
    const rad = (3 + r() * 6) * scale;
    for (const dx of ox) for (const dy of oy) {
      const g = ctx.createRadialGradient(sx + dx, sy + dy, 0, sx + dx, sy + dy, rad);
      g.addColorStop(0, 'rgba(244,248,255,0.95)'); g.addColorStop(0.6, 'rgba(225,235,250,0.8)'); g.addColorStop(1, 'rgba(210,225,245,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx + dx, sy + dy, rad, 0, Math.PI * 2); ctx.fill();
    }
  }
}

// The dense inside of a tier: layers of sprigs hanging down over deep shadow.
function genPine() {
  const S = 512, c = cnv(S), ctx = c.getContext('2d', { willReadFrequently: true }), r = mulberry32(91);
  ctx.fillStyle = '#0a2014'; ctx.fillRect(0, 0, S, S);
  for (let layer = 0; layer < 3; layer++) {
    for (let i = 0; i < 26; i++) {
      drawSprig(ctx, r() * S, r() * S, 80 + r() * 60, Math.PI / 2 + (r() - 0.5) * 0.6, r, { scale: 0.9, shade: 0.55 + layer * 0.25, snow: layer === 2 ? 2 : 0, wrap: S });
    }
  }
  const H = heightOf(c);
  return { pine: c, pine_n: normalFromHeight(H, S, 4), pine_r: greyMap(H.map((h) => 0.85 + h * 0.2), S) };
}

// A single bough for the alpha-tested branch cards: base at the bottom, tip at the top.
// A solid ragged body of shadowed foliage sits under the needles, so the bough still
// reads as a full branch in the smaller mip levels instead of thinning to strands.
function genPineCard() {
  const W = 256, Hh = 512, c = cnv(W, Hh), ctx = c.getContext('2d'), r = mulberry32(95);
  ctx.fillStyle = 'rgb(18,46,30)';
  ctx.beginPath();
  const N = 48;
  for (let i = 0; i <= N; i++) { const t = i / N, wd = W * 0.36 * Math.sin(Math.PI * Math.pow(t, 0.75)) * (0.8 + r() * 0.35); ctx.lineTo(W / 2 + wd, Hh * (0.97 - t * 0.9)); }
  for (let i = N; i >= 0; i--) { const t = i / N, wd = W * 0.36 * Math.sin(Math.PI * Math.pow(t, 0.75)) * (0.8 + r() * 0.35); ctx.lineTo(W / 2 - wd, Hh * (0.97 - t * 0.9)); }
  ctx.fill();
  drawSprig(ctx, W * 0.5, Hh * 0.97, Hh * 0.9, -Math.PI / 2, r, { scale: 1.9, shade: 0.75 });
  drawSprig(ctx, W * 0.47, Hh * 0.85, Hh * 0.75, -Math.PI / 2 - 0.08, r, { scale: 1.6, shade: 1.05, snow: 8 });
  return { pine_card: c };
}

// Hard candy: soft-edged stripes pulled into slight ridges, a glassy surface and a
// dusting of sugar that dulls it here and there.
function genCandy() {
  const S = 512, n = fbm(101, 8, 8, 3), fine = fbm(102, 48, 48, 2), dust = fbm(103, 6, 6, 4), r = mulberry32(104);
  const { c, n: nor, r: rough } = paintPBR(S, (u, v, x, y, out) => {
    const nn = n(u, v), fn = fine(u, v), t = frac((u + v) * 3 + (nn - 0.5) * 0.02);
    const red = smooth(0.0, 0.03, t) * (1 - smooth(0.31, 0.35, t)) + smooth(0.5, 0.53, t) * (1 - smooth(0.59, 0.62, t));
    const pull = Math.sin(t * Math.PI * 2 * 6) * 0.5 + 0.5;
    let col = mixc([248, 244, 236], [196, 14, 30], red);
    col = col.map((k) => k * (0.94 + nn * 0.08 + pull * 0.03));
    const sugar = smooth(0.6, 0.85, dust(u, v)) * 0.6 + (r() < 0.004 ? 0.5 : 0);
    col = mixc(col, [255, 252, 248], sugar * 0.25);
    put(out, col);
    out[4] = 0.55 + sugar * 0.9 + fn * 0.15;
    return pull * 0.12 + red * 0.08 + fn * 0.05;
  }, 2);
  return { candy: c, candy_n: nor, candy_r: rough };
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

// Baked gingerbread: an even golden-brown crust with soft rises, darker where it
// browned, fine air pores, dry crackle across the top and flecks of spice.
function genGingerbread() {
  const S = 512, low = fbm(111, 4, 4, 4), mid = fbm(112, 16, 16, 3), pores = worley(113, 90), cr = worley(114, 9), crMask = fbm(115, 3, 3, 3), r = mulberry32(116);
  const { c, n, r: rough } = paintPBR(S, (u, v, x, y, out) => {
    const l = low(u, v), m = mid(u, v), p = pores(u, v).f1, e = cr(u, v), crack = (1 - smooth(0.0, 0.02, e.f2 - e.f1)) * smooth(0.5, 0.65, crMask(u, v));
    const pit = 1 - smooth(0.12, 0.3, p);
    let col = mixc([150, 80, 36], [178, 104, 50], smooth(0.3, 0.7, l));
    col = col.map((k) => k * (0.94 + m * 0.1 - pit * 0.25));
    col = mixc(col, [196, 134, 76], crack * 0.7);
    if (r() < 0.006) col = col.map((k) => k * 0.5);
    put(out, col);
    out[4] = 0.92 + pit * 0.08 + crack * 0.1 - smooth(0.6, 0.8, l) * 0.12;
    return m * 0.5 + l * 0.2 - pit * 0.25 - crack * 0.3;
  }, 3);
  return { ginger: c, ginger_n: n, ginger_r: rough };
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

// Knitted wool: rows of V-shaped stitches, each leg a twisted ply of yarn, in the
// festive red / white / green bands of a Christmas jumper.
function genKnit() {
  const S = 512, C = 16, R = 16, fuzz = fbm(131, 96, 96, 2), n = fbm(132, 8, 8, 3);
  const TH = 0.42, cs = Math.cos(TH), sn = Math.sin(TH);
  const { c, n: nor, r: rough } = paintPBR(S, (u, v, x, y, out) => {
    const cx = u * C, cy = v * R, colI = Math.floor(cx), lu = cx - colI, row = Math.floor(cy), lv = cy - row;
    let best = 0, bestRow = row, twist = 0;
    for (let k = -1; k <= 1; k++) {
      const dy = lv - 0.5 - k;
      for (let s = -1; s <= 1; s += 2) {
        const dx = lu - (0.5 + s * 0.2);
        const along = -dx * s * sn + dy * cs, across = dx * cs + dy * s * sn;
        const d = (across / 0.21) ** 2 + (along / 0.6) ** 2;
        if (d >= 1) continue;
        const h = Math.sqrt(1 - d);
        if (h > best) { best = h; bestRow = row + k; twist = 0.5 + 0.5 * Math.sin((along * 9 + across * 5) * Math.PI * 2); }
      }
    }
    const band = ((bestRow % 8) + 8) % 8;
    let col = [190, 24, 36];
    if (band === 3 || band === 4) col = [245, 245, 240];
    if (band === 0) col = [26, 110, 56];
    // tiny snowflake dots in the white band
    if ((band === 3 || band === 4) && (colI + bestRow) % 4 === 0) col = [26, 110, 56];
    const f = fuzz(u, v);
    put(out, col, (0.35 + best * 0.55 + twist * best * 0.12) * (0.92 + f * 0.12 + (n(u, v) - 0.5) * 0.08));
    out[4] = 0.92 + (1 - best) * 0.08 + (f - 0.5) * 0.1;
    return best * (0.85 + twist * 0.15) + f * 0.08;
  }, 4);
  return { knit: c, knit_n: nor, knit_r: rough };
}

function genFur() {
  const S = 256, c = cnv(S), ctx = c.getContext('2d', { willReadFrequently: true }), r = mulberry32(141);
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
  // brighter tufts sit on top; hair is fully matte apart from a faint sheen on the tips
  const H = heightOf(c);
  return { fur: c, fur_n: normalFromHeight(H, S, 4), fur_r: greyMap(H.map((h) => 1.05 - h * 0.2), S) };
}

// Brushed steel: fine streaks in one direction, faint blotches from handling and a
// scatter of bright scratches that catch the light.
function genMetal() {
  const S = 512, brush = fbm(151, 2, 256, 2), blot = fbm(152, 4, 4, 4), fine = fbm(153, 8, 512, 1);
  const scr = scratchMask(S, 154, 170, { len: [0.01, 0.07], width: [0.4, 1.0], alpha: [0.2, 0.7] });
  const { c, n, r } = paintPBR(S, (u, v, x, y, out) => {
    const br = brush(u, v), f = fine(u, v), b = blot(u, v), s = scr[y * S + x];
    let col = [148, 152, 160].map((k) => k * (0.86 + br * 0.12 + f * 0.05 + (b - 0.5) * 0.14));
    col = mixc(col, [205, 208, 215], s * 0.6);
    put(out, col);
    out[4] = 0.87 + (br - 0.5) * 0.14 + (b - 0.5) * 0.25 - s * 0.25;
    return br * 0.1 + f * 0.08 - s * 0.4;
  }, 2);
  return { metal: c, metal_n: n, metal_r: r };
}

// Polished brass and gold leaf: slightly hammered, tarnished where fingers go,
// with hairline polishing scratches.
function genGold() {
  const S = 512, a = fbm(161, 6, 6, 4), smudge = fbm(162, 8, 8, 4), fine = fbm(163, 48, 48, 3);
  const scr = scratchMask(S, 164, 140, { len: [0.02, 0.1], width: [0.3, 0.8], alpha: [0.2, 0.6] });
  const { c, n, r } = paintPBR(S, (u, v, x, y, out) => {
    const t = smooth(0.55, 0.8, smudge(u, v)) * 0.6, s = scr[y * S + x], f = fine(u, v), aa = a(u, v);
    let col = [240, 186, 70].map((k) => k * (0.88 + aa * 0.18));
    col = mixc(col, [160, 110, 50], t * 0.4);
    col = mixc(col, [255, 226, 150], s * 0.3);
    put(out, col);
    out[4] = 0.72 + t * 0.45 + (f - 0.5) * 0.12 + s * 0.3;
    return aa * 0.15 + f * 0.15 - s * 0.4;
  }, 2);
  return { gold: c, gold_n: n, gold_r: r };
}

function genFelt() {
  const S = 512, a = fbm(171, 64, 64, 3), b = fbm(172, 6, 6, 3);
  const fibers = scratchMask(S, 174, 2600, { len: [0.006, 0.025], width: [0.4, 0.9], alpha: [0.15, 0.5] });
  const { c, n, r } = paintPBR(S, (u, v, x, y, out) => {
    const f = fibers[y * S + x], aa = a(u, v), k = Math.min(1, 0.84 + aa * 0.12 + b(u, v) * 0.06 + f * 0.06);
    out[0] = out[1] = out[2] = 255 * k;
    out[4] = 0.97 + (aa - 0.5) * 0.1;
    return aa * 0.5 + f * 0.5;
  }, 2.5);
  return { felt: c, felt_n: n, felt_r: r };
}

// ------------------------------------------------------------------ weapon finishes
// Parkerized gun steel: dark, faintly mottled and sand-blasted, polished bright
// where it has been handled and nicked by fine scratches.
function genGunmetal() {
  const S = 512, mott = fbm(281, 6, 6, 5), grain = fbm(282, 128, 128, 2), wear = fbm(283, 16, 16, 4);
  const scr = scratchMask(S, 284, 150, { len: [0.008, 0.06], width: [0.4, 0.9], alpha: [0.15, 0.6] });
  const { c, n, r } = paintPBR(S, (u, v, x, y, out) => {
    const m = mott(u, v), g = grain(u, v), s = scr[y * S + x], w = smooth(0.6, 0.85, wear(u, v)) * 0.5;
    let col = mixc([66, 69, 75], [80, 83, 90], m).map((k) => k * (0.94 + g * 0.12));
    col = mixc(col, [112, 115, 122], w * 0.4);
    col = mixc(col, [150, 152, 158], s * 0.6);
    put(out, col);
    out[4] = 0.9 + (m - 0.5) * 0.12 + (g - 0.5) * 0.1 - w * 0.3 - s * 0.2;
    return g * 0.15 + m * 0.06 - s * 0.3;
  }, 2);
  return { gunmetal: c, gunmetal_n: n, gunmetal_r: r };
}

// Stippled grip polymer, pale so a material colour can tint it (black, red…).
function genPolymer() {
  const S = 256, w = worley(291, 40), m = fbm(292, 4, 4, 4), g = fbm(293, 128, 128, 2);
  const scr = scratchMask(S, 294, 90, { len: [0.01, 0.05], width: [0.5, 1.2], alpha: [0.1, 0.4] });
  const { c, n, r } = paintPBR(S, (u, v, x, y, out) => {
    const e = w(u, v), bump = (1 - smooth(0.05, 0.5, e.f1)) * (0.7 + e.id * 0.3), s = scr[y * S + x], mm = m(u, v);
    put(out, [205, 205, 208], 0.9 + bump * 0.08 + (mm - 0.5) * 0.08 + s * 0.12);
    out[4] = 0.95 - bump * 0.12 + (mm - 0.5) * 0.1 - s * 0.2;
    return bump * 0.7 + g(u, v) * 0.1 - s * 0.2;
  }, 2.5);
  return { polymer: c, polymer_n: n, polymer_r: r };
}

// Baked enamel over steel, pale so a material colour sets the paint: a little
// orange peel, and scuffs and small dents that dull it.
function genPaint() {
  const S = 256, peel = fbm(301, 64, 64, 2), chipN = fbm(302, 24, 24, 4), m = fbm(303, 4, 4, 4);
  const scuff = scratchMask(S, 304, 180, { len: [0.01, 0.07], width: [0.4, 1.2], alpha: [0.15, 0.6] });
  const { c, n, r } = paintPBR(S, (u, v, x, y, out) => {
    const cn = chipN(u, v), ch = smooth(0.79, 0.8, cn), rim = smooth(0.765, 0.79, cn) - ch, s = scuff[y * S + x], p = peel(u, v);
    const mm = m(u, v);
    // chips only dent the surface and dull it: dark flecks read as dirt at a distance
    let col = [232, 232, 232].map((k) => k * (0.95 + (mm - 0.5) * 0.06));
    col = mixc(col, [250, 250, 250], s * 0.2);
    put(out, col);
    out[4] = 0.7 + p * 0.15 + (mm - 0.5) * 0.1 + s * 0.45 + ch * 0.25;
    return p * 0.12 - ch * 0.25 + rim * 0.05 - s * 0.1;
  }, 2);
  return { paint: c, paint_n: n, paint_r: r };
}

// Polished white marble for counter tops: cloudy grey drifts and meandering veins.
function genMarble() {
  const S = 512, w1 = fbm(321, 3, 3, 6), w2 = fbm(322, 5, 5, 5), cloud = fbm(323, 4, 4, 5);
  const { c, n, r } = paintPBR(S, (u, v, x, y, out) => {
    const a = w1(u, v), b = w2(u, v);
    const v1 = 1 - smooth(0.0, 0.012, Math.abs(a - 0.5 + (b - 0.5) * 0.3));
    const v2 = (1 - smooth(0.0, 0.006, Math.abs(b - 0.47))) * 0.6;
    let col = mixc([240, 238, 234], [214, 214, 216], smooth(0.4, 0.75, cloud(u, v)));
    col = mixc(col, [138, 140, 148], Math.max(v1 * 0.75, v2));
    put(out, col);
    out[4] = 0.75 + v1 * 0.15;
    return -v1 * 0.05;
  }, 1);
  return { marble: c, marble_n: n, marble_r: r };
}

// The end of a round hay bale: straw rolled up in a spiral.
function genStrawEnd() {
  const S = 512, streak = fbm(331, 24, 160, 3), n = fbm(332, 6, 6, 3);
  const { c, n: nor, r } = paintPBR(S, (u, v, x, y, out) => {
    const dx = u - 0.5, dy = v - 0.5, rr = Math.sqrt(dx * dx + dy * dy) * 2, th = Math.atan2(dy, dx) / (Math.PI * 2) + 0.5;
    const s = streak(th, rr), turn = frac(rr * 9 + th);
    const gap = 1 - smooth(0.0, 0.08, Math.min(turn, 1 - turn));
    const k = 0.35 + s * 0.55 + (n(u, v) - 0.5) * 0.2 - gap * 0.3;
    put(out, mixc([96, 72, 30], [240, 214, 140], clamp(k)));
    out[4] = 1;
    return s * 0.6 - gap * 0.4;
  }, 3);
  return { straw_end: c, straw_end_n: nor, straw_end_r: r };
}

// Glowing ember bed: charcoal and ash, split by cracks of live coals (emissive map).
function genEmbers() {
  const S = 256, w = worley(341, 10), w2 = worley(342, 22), n = fbm(343, 6, 6, 4);
  const glow = cnv(S), gctx = glow.getContext('2d'), gimg = gctx.createImageData(S, S);
  const c = paint(S, S, (u, v, x, y, out) => {
    const e = w(u, v), c1 = 1 - smooth(0.0, 0.12, e.f2 - e.f1), e2 = w2(u, v), c2 = 1 - smooth(0.0, 0.1, e2.f2 - e2.f1);
    const hot = Math.max(c1, c2 * 0.6) * (0.5 + n(u, v) * 0.8), ash = smooth(0.6, 0.8, n(u, v));
    put(out, mixc([22, 18, 16], [120, 116, 110], ash * (1 - hot)));
    const i = (y * S + x) * 4, g = clamp(hot);
    gimg.data[i] = 255 * g; gimg.data[i + 1] = 120 * g * g; gimg.data[i + 2] = 30 * g * g * g; gimg.data[i + 3] = 255;
  });
  gctx.putImageData(gimg, 0, 0);
  return { embers: c, embers_e: glow };
}

// Hessian sacking: a loose plain weave of slubby jute threads with dark gaps between.
function genBurlap() {
  const S = 256, T = 22, lumpV = fbm(372, T, 3, 2), lumpH = fbm(373, 3, T, 2), m = fbm(374, 4, 4, 3);
  const fibV = fbm(376, 128, 12, 2), fibH = fbm(377, 12, 128, 2), tr = mulberry32(375);
  const shV = Float32Array.from({ length: T }, () => 0.9 + tr() * 0.16), shH = Float32Array.from({ length: T }, () => 0.9 + tr() * 0.16);
  const { c, n, r } = paintPBR(S, (u, v, x, y, out) => {
    const fx = u * T, fy = v * T, ix = Math.floor(fx), iy = Math.floor(fy), lx = fx - ix, ly = fy - iy;
    const wv = 0.3 + lumpV(u, v) * 0.2, wh = 0.3 + lumpH(u, v) * 0.2;
    const av = Math.abs(lx - 0.5), ah = Math.abs(ly - 0.5);
    const sgn = (ix + iy) % 2 ? 1 : -1;
    // each thread arches over one crossing and dips under the next
    const hv = av < wv ? Math.sqrt(1 - (av / wv) ** 2) * (0.5 + 0.35 * sgn * Math.sin(Math.PI * ly)) : 0;
    const hh = ah < wh ? Math.sqrt(1 - (ah / wh) ** 2) * (0.5 - 0.35 * sgn * Math.sin(Math.PI * lx)) : 0;
    const top = hv >= hh, h = Math.max(hv, hh);
    const fib = top ? fibV(u, v) : fibH(u, v), sh = top ? shV[ix % T] : shH[iy % T];
    const base = mixc([196, 166, 120], [222, 196, 150], m(u, v));
    const k = h > 0 ? sh * (0.78 + 0.22 * h) * (0.88 + fib * 0.24) : 0.52;
    put(out, base, k);
    out[4] = 0.96;
    return h * 0.8 + fib * 0.2 * (h > 0);
  }, 3);
  return { burlap: c, burlap_n: n, burlap_r: r };
}

// Buttercream smoothed with a palette knife: soft swept ridges, a faint sugary grain.
function genFrosting() {
  const S = 512, a = fbm(381, 3, 3, 4), b = fbm(382, 4, 4, 3), g = fbm(383, 96, 96, 2), sp = worley(384, 60);
  const { c, n, r } = paintPBR(S, (u, v, x, y, out) => {
    const w = a(u, v), t = u * 3 + (w - 0.5) * 2.2 + (b(u, v) - 0.5) * 0.6;
    const ridge = Math.pow(0.5 + 0.5 * Math.sin(t * Math.PI * 2), 3);
    const e = sp(u, v), spark = e.f1 < 0.06 ? 1 - e.f1 / 0.06 : 0;
    const k = 0.93 + ridge * 0.05 + (g(u, v) - 0.5) * 0.04 + spark * 0.04;
    put(out, [250, 247, 242], k);
    out[4] = 0.42 - ridge * 0.12 - spark * 0.15;
    return ridge * 0.6 + g(u, v) * 0.15;
  }, 1.6);
  return { frosting: c, frosting_n: n, frosting_r: r };
}

// The cut face of a layer cake (u from the centre out to the rim, v bottom to top):
// three crumbly sponge layers with filling between and a thin coat of icing outside.
function genSponge() {
  const S = 256, crumb = worley(391, 26), fine = fbm(392, 48, 48, 3), wav = fbm(393, 6, 2, 3);
  const make = (sponge, fill, jam) => paint(S, S, (u, v, x, y, out) => {
    const vv = 1 - v + (wav(u, v) - 0.5) * 0.03;
    const e = crumb(u, v), pore = 1 - smooth(0.12, 0.3, e.f1), f = fine(u, v);
    let col = sponge.map((k) => k * (0.9 + f * 0.18 - pore * 0.28));
    for (const c0 of [0.3, 0.63]) {
      const d = Math.abs(vv - c0);
      if (d < 0.035) col = jam && d < 0.012 ? jam.map((k) => k * (0.9 + f * 0.15)) : fill.map((k) => k * (0.95 + f * 0.08));
    }
    if (vv > 0.95 || u > 0.965) col = [246, 242, 236];
    if (vv < 0.015) col = [200, 150, 90];
    put(out, col);
  });
  return { sponge: make([236, 200, 128], [250, 246, 236], [190, 30, 50]), sponge_choc: make([98, 56, 34], [64, 30, 20], null) };
}

// stand-ins if the checkered marble or straw photos fail to load
function genChecker() {
  const S = 256, n = fbm(351, 16, 16, 3);
  const c = paint(S, S, (u, v, x, y, out) => {
    const odd = (Math.floor(u * 4) + Math.floor(v * 4)) % 2, lu = frac(u * 4), lv = frac(v * 4);
    const grout = 1 - smooth(0.0, 0.02, Math.min(lu, 1 - lu, lv, 1 - lv));
    put(out, mixc(odd ? [238, 228, 216] : [158, 30, 44], [110, 100, 94], grout), 0.94 + n(u, v) * 0.1);
  });
  return { checker: c };
}
function genStraw() {
  const S = 256, a = fbm(361, 64, 4, 3);
  const c = paint(S, S, (u, v, x, y, out) => put(out, mixc([110, 84, 36], [236, 206, 130], a(u, v))));
  return { straw: c };
}

// stand-in for the walnut photo if it fails to load: oiled dark wood, grain along u
function genWalnut() {
  const S = 512, grain = fbm(311, 2, 24, 4), n = fbm(312, 8, 8, 3);
  const { c, n: nor, r } = paintPBR(S, (u, v, x, y, out) => {
    const g = grain(u, v);
    put(out, grainColor(g, [120, 62, 34]).map((k) => k * (0.9 + n(u, v) * 0.2)));
    out[4] = 0.6 + g * 0.2;
    return g;
  }, 2);
  return { walnut: c, walnut_n: nor, walnut_r: r };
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
  // gun furniture (weapons project their own UVs) and loose boulders
  walnut: 1, rock: 1.5,
  // bakery floor (a checkered marble scan, recoloured) and hay bales (graded thatch)
  checker: 1, straw: 1,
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
  ['Growing pine boughs', genPineCard], ['Veining marble', genMarble], ['Baling hay', genStrawEnd], ['Stoking the fire', genEmbers], ['Weaving sacking', genBurlap], ['Whipping buttercream', genFrosting], ['Baking sponges', genSponge],
  ['Tiling the bakery', genChecker, 'checker'], ['Baling hay', genStraw, 'straw'],
  ['Bluing gun steel', genGunmetal], ['Stippling grips', genPolymer], ['Enamelling', genPaint], ['Oiling walnut', genWalnut, 'walnut'],
  ['Splitting boulders', () => { const s = genStone(); return { rock: s.stone, rock_n: s.stone_n }; }, 'rock'],
];

// normal and roughness maps hold data, not colours
const NON_COLOR = (name) => name.endsWith('_n') || name.endsWith('_r');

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
      if (name === 'pine_card') t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      TX[name] = t;
    }
  }
  onProgress?.(1, 'Ready');
  return TX;
}
