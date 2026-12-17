// Set dressing: the props, wall detail and little scenes that make Frostmere feel
// lived in. Everything here is placed in the new grid's coordinates, after the main
// build (world.js), and every placement is checked against the doors, windows,
// stations, quest props and everything already standing, so it never blocks play:
// anything that doesn't fit is skipped (see `skipped`).
import * as THREE from 'three';
import { TX, mulberry32 } from './textures.js';
import { mat, glowMat, tiledBox, scaleUV, mesh, makePresent, roundedBox, projectUV } from './materials.js';
import { flameMaterial } from './graphics.js';
import { flattenGroup } from './merge.js';
import {
  ZONES, ZONE_KEYS, DOORS, WINDOWS, X_LINES, Z_LINES, BOUNDS, remap, DOOR_W, WIN_W, isVertical, zoneAt,
  PERK_SPOTS, WALL_BUYS, BOX_SPOTS, POWER_SPOT, FORGE_SPOT, SWEATER_SPOT, BOMBS_SPOT, GROUND,
} from './layout.js';

const OUT_H = 2.8;
const V3 = THREE.Vector3;

// Music boxes (chronicles.js) and quest props (quest.js), in the old map's coordinates
const OLD_PROPS = [[8, 9], [-29, -27], [27, -27], [-19, 1.5], [31, 1.8], [-23.2, 25.3], [-2.5, 2.4], [-26.5, -2.6], [25, 33.5], [16.2, -34.7],
  [-30, -20], [28, -4], [-6, 28.5], [8.5, -7.5], [-8.5, -7.5], [0, 9.5], [-26, 3.6], [-17, 14.6], [2.4, 2.6], [0, -7.5]];
// things hung flat on walls that wall detail mustn't cover: the bakery's giant cookies,
// the chapel's stained glass and the factory's generator sign (old coordinates)
const OLD_WALL_ART = [[13, 30], [35, 26.5], [20, 12.6], [30, 12.6], [18, -35.55], [30, -35.55], [24, -35.55], [35.55, -30], [35.55, -18], [12.45, -30], [12.45, -18], [-32.4, -28.28]];

export function decorate(scene, W, ctx) {
  const { bulbs, pointLight, signTexture, makeSack, buildStall } = ctx;
  const rnd = mulberry32(4242);
  let netTexCache = null;
  const skipped = [];
  const tris = {};
  const noTinyShadows = (g) => g.traverse((o) => {
    if (!o.isMesh || !o.castShadow) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const s = o.getWorldScale(new V3());
    if (o.geometry.boundingSphere.radius * Math.max(s.x, s.y, s.z) < 0.2) o.castShadow = false;
  });
  const tally = (name, g) => { let n = 0; g.traverse((o) => { if (o.isMesh && o.geometry) { const gg = o.geometry; n += (gg.index ? gg.index.count : gg.attributes.position.count) / 3; } }); tris[name] = (tris[name] || 0) + Math.round(n); };
  const updates = [];

  // ---------------------------------------------------------------- the palette: every plain-coloured
  // part shares one of four materials, its UVs pinned to its colour's cell of a small texture,
  // so dozens of colours merge into a handful of draws
  const PAL = (() => {
    const N = 16, S = 4, c = document.createElement('canvas'); c.width = c.height = N * S;
    const ctx = c.getContext('2d'), cells = new Map();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false;
    const uv = (hex) => {
      if (!cells.has(hex)) {
        const i = cells.size, x = i % N, y = (i / N) | 0;
        ctx.fillStyle = '#' + hex.toString(16).padStart(6, '0'); ctx.fillRect(x * S, y * S, S, S);
        cells.set(hex, [(x * S + S / 2) / (N * S), 1 - (y * S + S / 2) / (N * S)]); tex.needsUpdate = true;
      }
      return cells.get(hex);
    };
    return {
      uv,
      matte: new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75 }),
      gloss: new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 }),
      glow: new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }),
      sheet: new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, side: THREE.DoubleSide }),
    };
  })();
  const P = (hex, kind = 'matte') => ({ isPal: true, hex, kind });
  const pinUV = (geo, [u, v]) => {
    const n = geo.attributes.position.count, a = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { a[i * 2] = u; a[i * 2 + 1] = v; }
    geo.setAttribute('uv', new THREE.BufferAttribute(a, 2));
  };

  // ---------------------------------------------------------------- materials (shared
  // with world.js where the options match, so they merge into the same draws)
  const M = {
    snow: mat('snow', { roughness: 0.95 }),
    stone: mat('stone', { roughness: 0.9 }),
    paleStone: mat('stone', { color: 0xe8eef8 }),
    wood: mat('planks', { roughness: 0.85 }),
    darkWood: mat('planks', { roughness: 0.8, color: 0x8a6448 }),
    barrel: mat('planks', { roughness: 0.8, color: 0x9a6a44 }),
    walnut: mat('walnut', { roughness: 0.6 }),
    bark: mat('bark'),
    endGrain: P(0xcfa874),
    iron: mat('gunmetal', { metalness: 0.7, roughness: 0.45 }),
    metal: mat('metal', { metalness: 0.7, roughness: 0.4, color: 0x333333 }),
    gold: mat('gold', { metalness: 1, roughness: 0.3 }),
    candy: mat('candy', { roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 }),
    red: mat('paint', { color: 0xc01020, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 }),
    green: P(0x1d5a34, 'gloss'),
    blue: P(0x2a5aa8, 'gloss'),
    cream: P(0xf2ead8, 'gloss'),
    pine: mat('pine', { roughness: 0.95 }),
    crate: mat('crate', { roughness: 0.85 }),
    coal: P(0x18181c),
    carrot: P(0xff7a1a),
    feltRed: P(0xb01828),
    feltGreen: P(0x1d6a3a),
    feltCream: P(0xf0ece4),
    knitRed: mat('knit', { color: 0xc0182a }),
    knitGreen: mat('knit', { color: 0x1d8a44 }),
    fur: mat('fur', { color: 0x8a5a34 }),
    furPale: mat('fur', { color: 0xe8dcc8 }),
    ginger: mat('ginger', { roughness: 0.9 }),
    icing: P(0xfdfdfd, 'gloss'),
    rock: mat('rock', { color: 0xc8ccd4, flatShading: true }),
    marble: mat('marble', { roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.1 }),
    lamp: glowMat(0xffd28a),
    ember: P(0xff6a20, 'glow'),
    cord: P(0x1c261e),
    white: P(0xf4f4f4, 'gloss'),
    bread: P(0xc07a38),
    black: P(0x15151c),
  };
  const sugar = (c) => mat('frosting', { color: c, roughness: 0.55, clearcoat: 0.4, clearcoatRoughness: 0.5 });
  const plain = (c) => P(c);
  const zoneWall = (k) => mat(ZONES[k].wall, { roughness: 0.9, ...(ZONES[k].wallColor ? { color: ZONES[k].wallColor } : ZONES[k].wall === 'planks' ? { color: 0xd8a878 } : {}) });

  // ---------------------------------------------------------------- building blocks
  const put = (g, geo, m, x, y, z, { rx = 0, ry = 0, rz = 0, cast: c0 = true, s = null } = {}) => {
    let cast = c0;
    if (m.isPal) { pinUV(geo, PAL.uv(m.hex)); if (m.kind === 'glow') cast = false; m = PAL[m.kind]; }
    const o = mesh(geo, m, { cast }); o.position.set(x, y, z); o.rotation.set(rx, ry, rz);
    if (s) o.scale.set(...s);
    g.add(o); return o;
  };
  // box resting on y
  const box = (g, w, h, d, m, x, y, z, o = {}) => put(g, tiledBox(w, h, d, o.tile ?? 1), m, x, y + h / 2, z, o);
  const rbox = (g, w, h, d, m, x, y, z, r = 0.02, o = {}) => put(g, projectUV(roundedBox(w, h, d, r), o.uv ?? 0.6), m, x, y + h / 2, z, o);
  const cyl = (g, rt, rb, h, seg, m, x, y, z, o = {}) => put(g, new THREE.CylinderGeometry(rt, rb, h, seg, 1, !!o.open), m, x, y + h / 2, z, o);
  const ball = (g, r, m, x, y, z, ws = 12, hs = 8, o = {}) => put(g, new THREE.SphereGeometry(r, ws, hs), m, x, y, z, o);
  const lathe = (g, prof, seg, m, x, y, z, o = {}) => put(g, new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), seg), m, x, y, z, o);
  const signMat = (t, s, o) => new THREE.MeshBasicMaterial({ map: signTexture(t, s, o), toneMapped: false });
  const plane = (g, w, h, m, x, y, z, ry = 0) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); p.position.set(x, y, z); p.rotation.y = ry; g.add(p); return p; };

  // ---------------------------------------------------------------- where things may go
  // [x, z, radius, zone]: stations against a wall only matter on their own side of it
  const station = (p, r) => [p.x, p.z, r, zoneAt(p.x + p.f[0] * 0.6, p.z + p.f[1] * 0.6)];
  const KEEP = [
    ...Object.values(PERK_SPOTS).map((p) => station(p, 2.2)),
    ...WALL_BUYS.map((p) => station(p, 2.0)),
    ...BOX_SPOTS.map((p) => station(p, 2.4)),
    ...[POWER_SPOT, FORGE_SPOT, SWEATER_SPOT, BOMBS_SPOT].map((p) => station(p, 2.4)),
    ...DOORS.map((d) => [d.x, d.z, 4.2, null]),
    ...WINDOWS.map((w) => [w.x, w.z, 4.0, null]),
    ...Object.values(GROUND).flat().map(([x, z]) => [x, z, 3.2, null]),
    ...OLD_PROPS.map(([x, z]) => { const p = remap(x, z); return [p.x, p.z, 1.8, null]; }),
  ];
  const WALL_ART = OLD_WALL_ART.map(([x, z]) => { const p = remap(x, z); return [p.x, p.z, 1.6]; });
  const soft = [];  // footprints of placed things without colliders
  const rectCircle = (x0, x1, z0, z1, cx, cz) => Math.hypot(cx - Math.max(x0, Math.min(x1, cx)), cz - Math.max(z0, Math.min(z1, cz)));
  const indoorAt = (x, z) => { const k = zoneAt(x, z); return k ? !!ZONES[k].indoor : false; };
  const overlaps = (a, b, m) => a[0] < b[1] + m && a[1] > b[0] - m && a[2] < b[3] + m && a[3] > b[2] - m;
  // opts: walls (allowed against/into walls), keep (respect KEEP), margin, ice (allowed on ice), art
  function blocked(r, { walls = false, keep = true, margin = 0.3, ice = false, art = false } = {}) {
    const [x0, x1, z0, z1] = r;
    if (!walls) {
      const k = zoneAt((x0 + x1) / 2, (z0 + z1) / 2);
      if (!k) return 'outside';
      const [a, b, c, d] = ZONES[k].rect, ins = 0.45;
      if (x0 < a + ins || x1 > b - ins || z0 < c + ins || z1 > d - ins) return 'zone edge';
    }
    if (keep) {
      const here = zoneAt((x0 + x1) / 2, (z0 + z1) / 2);
      for (const [cx, cz, rr, zk] of KEEP) if ((!zk || zk === here) && rectCircle(x0, x1, z0, z1, cx, cz) < rr) return `keep ${cx.toFixed(1)},${cz.toFixed(1)}`;
    }
    if (art) for (const [cx, cz, rr] of WALL_ART) if (rectCircle(x0, x1, z0, z1, cx, cz) < rr) return 'wall art';
    for (const b of W.boxes) {
      if (b.ceiling || b.minY > 2.6 || (walls && b.hard)) continue;
      if (b.maxY - b.minY > 50 && walls) continue;
      if (overlaps(r, [b.minX, b.maxX, b.minZ, b.maxZ], margin)) return `box ${((b.minX + b.maxX) / 2).toFixed(1)},${((b.minZ + b.maxZ) / 2).toFixed(1)}`;
    }
    for (const c of W.cyls) {
      if (c.minY > 2.6) continue;
      // trees spread well beyond their trunk collider
      const tree = c.maxY - c.minY > 3.5 && c.r >= 0.45 && c.r <= 0.6 && !indoorAt(c.x, c.z);
      const rr = tree ? 1.7 : Math.max(c.r, 0.3);
      if (rectCircle(x0, x1, z0, z1, c.x, c.z) < rr + margin) return `cyl ${c.x.toFixed(1)},${c.z.toFixed(1)} r${c.r}`;
    }
    for (const s of soft) if (overlaps(r, s, margin * 0.5)) return 'soft';
    if (!ice) for (const e of W.ice) {
      const cx = Math.max(x0, Math.min(x1, e.x)), cz = Math.max(z0, Math.min(z1, e.z));
      if (((cx - e.x) / (e.rx + 1.2)) ** 2 + ((cz - e.z) / (e.rz + 1.2)) ** 2 < 1) return 'ice';
    }
    return null;
  }
  const footprint = (x, z, ry, w, d) => {
    const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry));
    const hw = (c * w + s * d) / 2, hd = (s * w + c * d) / 2;
    return [x - hw, x + hw, z - hd, z + hd];
  };
  // Place something built by fn(g) at x, z turned by ry (its front faces +z before turning).
  // [w, d] is its footprint; it collides as a box of height h, or as a cylinder of radius
  // `round`, or not at all (collide: false).
  function place(name, x, z, ry, [w, d], fn, { h = 1, collide = true, round = 0, dynamic = false, ...opts } = {}) {
    const r = footprint(x, z, ry, w, d);
    const why = blocked(r, opts);
    if (why) { skipped.push(`${name} @${x.toFixed(1)},${z.toFixed(1)}: ${why}`); return null; }
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry;
    if (dynamic) g.userData.dynamic = true;
    scene.add(g);
    fn(g);
    noTinyShadows(g);
    tally(name, g);
    if (!collide) soft.push(r);
    else if (round) W.addCyl(x, z, round, h);
    else W.addCollider((r[0] + r[1]) / 2, 0, (r[2] + r[3]) / 2, r[1] - r[0], h, r[3] - r[2]);
    return g;
  }
  // try spots in turn until `n` of them take
  const placeSome = (n, spots, f) => { let k = 0; for (const s of spots) { if (k >= n) break; if (f(...s)) k++; } return k; };
  // face the point (tx, tz) from (x, z): the rotation that turns +z towards it
  const facing = (x, z, tx, tz) => Math.atan2(tx - x, tz - z);

  // ---------------------------------------------------------------- props
  function bench(g) {
    for (const z of [-0.12, 0.0, 0.12]) box(g, 2.2, 0.05, 0.11, M.walnut, 0, 0.42, z);
    for (const y of [0.62, 0.8]) { const b = box(g, 2.2, 0.1, 0.04, M.walnut, 0, y, -0.22); b.rotation.x = -0.12; }
    for (const e of [-1, 1]) box(g, 0.06, 0.45, 0.4, M.iron, e * 0.95, 0, 0);
    box(g, 2.0, 0.04, 0.36, M.snow, 0, 0.49, 0.02, { cast: false });
  }
  function snowman(g, { hat = true, scarf = M.knitRed, s = 1 } = {}) {
    const k = new THREE.Group(); k.scale.setScalar(s); g.add(k);
    ball(k, 0.55, M.snow, 0, 0.48, 0, 14, 8); ball(k, 0.4, M.snow, 0, 1.18, 0, 12, 8); ball(k, 0.28, M.snow, 0, 1.72, 0, 12, 7);
    for (const e of [-1, 1]) ball(k, 0.035, M.coal, e * 0.1, 1.8, 0.245, 5, 3);
    put(k, new THREE.ConeGeometry(0.045, 0.32, 8), M.carrot, 0, 1.72, 0.42, { rx: Math.PI / 2 });
    for (let i = 0; i < 5; i++) { const a = -0.5 + i * 0.25; ball(k, 0.022, M.coal, Math.sin(a) * 0.15, 1.64 - Math.cos(a) * 0.04, 0.25, 4, 3); }
    for (const y of [1.06, 1.2, 1.34]) ball(k, 0.035, M.coal, 0, y, Math.sqrt(0.4 * 0.4 - (y - 1.18) ** 2) - 0.01, 5, 3);
    for (const e of [-1, 1]) {
      const arm = cyl(k, 0.018, 0.028, 0.75, 5, M.bark, e * 0.6, 1.15, 0, { rz: -e * 1.05 });
      arm.position.y = 1.42;
      const twig = cyl(k, 0.01, 0.015, 0.2, 4, M.bark, e * 0.9, 1.5, 0.02, { rz: -e * 0.4 }); twig.position.y = 1.62;
    }
    if (hat) {
      cyl(k, 0.27, 0.27, 0.03, 18, M.coal, 0, 1.94, 0);
      cyl(k, 0.17, 0.18, 0.3, 18, M.coal, 0, 1.96, 0);
      cyl(k, 0.183, 0.183, 0.06, 18, M.feltRed, 0, 1.98, 0);
    }
    if (scarf) {
      put(k, new THREE.TorusGeometry(0.25, 0.06, 6, 18), scarf, 0, 1.47, 0, { rx: Math.PI / 2 });
      const tail = box(k, 0.12, 0.38, 0.05, scarf, 0.12, 1.1, 0.27); tail.rotation.z = 0.15;
    }
  }
  function barrel(g, { snow = true, x = 0, z = 0, lid = null } = {}) {
    lathe(g, [[0, 0], [0.29, 0], [0.33, 0.2], [0.35, 0.45], [0.33, 0.7], [0.29, 0.9], [0, 0.9]], 11, M.barrel, x, 0, z);
    for (const [y, r] of [[0.3, 0.342], [0.6, 0.342]]) cyl(g, r + 0.006, r + 0.006, 0.045, 11, M.iron, x, y, z, { open: true });
    if (lid) cyl(g, 0.28, 0.28, 0.02, 11, lid, x, 0.9, z);
    else if (snow) cyl(g, 0.27, 0.29, 0.06, 11, M.snow, x, 0.89, z, { cast: false });
  }
  const RIB = { wrap_red: 0xf2c34d, wrap_green: 0xd4202f, wrap_blue: 0xe9edf5, wrap_gold: 0xa3101c, wrap_white: 0xc0182a };
  const WRAP = Object.keys(RIB);
  function parcel(g, w, h, d, kind, x = 0, y = 0, z = 0, ry = 0) {
    const name = WRAP[((Math.floor(kind) % 5) + 5) % 5], k = addAt(g, x, y, z, ry);
    box(k, w, h, d, mat(name, { roughness: 0.55 }), 0, 0, 0, { tile: 0 });
    const rib = mat(null, { color: RIB[name], roughness: 0.35, metalness: 0.3 });
    box(k, w + 0.01, h + 0.01, Math.min(w, d) * 0.14, rib, 0, -0.005, 0, { tile: 0 });
    box(k, Math.min(w, d) * 0.14, h + 0.01, d + 0.01, rib, 0, -0.005, 0, { tile: 0 });
    for (const e of [-1, 1]) put(k, new THREE.TorusGeometry(Math.min(w, d) * 0.18, Math.min(w, d) * 0.05, 4, 8), rib, 0, h + Math.min(w, d) * 0.14, 0, { ry: e * 0.6 + Math.PI / 4, s: [1, 1, 0.5] });
    return k;
  }
  function crate(g, s = 1, x = 0, z = 0, y = 0, ry = 0) { const c = box(g, s, s, s, M.crate, x, y, z); c.rotation.y = ry; return c; }
  function lampPost(g) {
    cyl(g, 0.09, 0.13, 3.6, 10, M.candy, 0, 0, 0);
    cyl(g, 0.32, 0.22, 0.12, 8, M.metal, 0, 4.19, 0);
    box(g, 0.34, 0.5, 0.34, M.lamp, 0, 3.7, 0);
  }
  // a low fir of stacked cones (cheap next to the full pine model)
  function fir(g, h, { x = 0, z = 0, y = 0, baubles = 0, star = false, snow = true } = {}) {
    cyl(g, 0.06 * h / 2, 0.08 * h / 2, h * 0.18, 6, M.bark, x, y, z);
    const L = 4;
    for (let i = 0; i < L; i++) {
      const t = i / L, r = h * 0.36 * (1 - t * 0.72), lh = h * 0.34, cy = y + h * (0.14 + t * 0.58) + lh / 2;
      put(g, scaleUV(new THREE.ConeGeometry(r, lh, 10, 1, true), 3, 1), M.pine, x, cy, z, { ry: i * 0.7 });
      if (snow) put(g, new THREE.ConeGeometry(r * 0.33, lh * 0.3, 10, 1, true), M.snow, x, cy + lh * 0.36, z, { cast: false, ry: i * 0.7 });
    }
    for (let i = 0; i < baubles; i++) {
      const t = rnd() * 0.8, a = rnd() * Math.PI * 2, yy = y + h * (0.2 + t * 0.7), r = h * 0.36 * (1 - ((yy - y) / h - 0.14) / 0.58 * 0.72) * 0.75;
      ball(g, 0.045 * h / 2, [M.red, M.gold, M.blue][i % 3], x + Math.cos(a) * r, yy, z + Math.sin(a) * r, 8, 6);
    }
    if (star) put(g, new THREE.OctahedronGeometry(0.1 * h / 2), P(0xffd860, 'glow'), x, y + h * 1.02, z, { cast: false });
  }
  function planter(g) {
    box(g, 1.3, 0.6, 1.3, M.stone, 0, 0, 0, { tile: 1.9 });
    box(g, 1.15, 0.05, 1.15, M.snow, 0, 0.6, 0, { cast: false });
    fir(g, 2.0, { y: 0.6, baubles: 6 });
  }
  function woodpile(g, len) {
    const rows = 4, r = 0.12;
    for (let row = 0; row < rows; row++) {
      const n = Math.floor((len - row * 0.12) / (r * 2.05));
      for (let i = 0; i < n; i++) {
        const x = -((n - 1) * r * 2.05) / 2 + i * r * 2.05, y = r + row * r * 1.75, rr = r * (0.85 + rnd() * 0.25);
        put(g, new THREE.CylinderGeometry(rr, rr, 0.9, 7, 1, true), M.bark, x, y, (rnd() - 0.5) * 0.08, { rx: Math.PI / 2 });
        for (const e of [-1, 1]) put(g, new THREE.CircleGeometry(rr, 7), M.endGrain, x, y, e * 0.45 + (rnd() - 0.5) * 0.04, { ry: e > 0 ? 0 : Math.PI, cast: false });
      }
    }
    for (const e of [-1, 1]) box(g, 0.1, 1.15, 0.1, M.darkWood, e * (len / 2 + 0.06), 0, 0.3);
    box(g, len + 0.5, 0.05, 1.2, M.darkWood, 0, 1.15, 0, { rx: 0.15 });
    box(g, len + 0.4, 0.06, 1.0, M.snow, 0, 1.2, -0.02, { rx: 0.15, cast: false });
  }
  function sled(g) {
    for (const e of [-1, 1]) {
      box(g, 0.04, 0.04, 1.25, M.red, e * 0.24, 0.02, 0);
      put(g, new THREE.TorusGeometry(0.12, 0.02, 5, 10, Math.PI), M.red, e * 0.24, 0.14, 0.62, { ry: Math.PI / 2, rz: -Math.PI / 2 });
      for (const zz of [-0.4, 0.15]) box(g, 0.04, 0.18, 0.04, M.red, e * 0.24, 0.04, zz);
    }
    for (let i = 0; i < 5; i++) box(g, 0.56, 0.025, 0.16, M.wood, 0, 0.22, -0.48 + i * 0.22);
    put(g, new THREE.TorusGeometry(0.12, 0.012, 4, 10, Math.PI), M.cord, 0, 0.3, 0.62, { rx: Math.PI / 2 });
  }
  function wreath(g, s = 1) {
    const k = new THREE.Group(); k.scale.setScalar(s); g.add(k);
    put(k, new THREE.TorusGeometry(0.4, 0.12, 5, 14), M.pine, 0, 0, 0);
    for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2 + 0.9; ball(k, 0.055, i % 2 ? M.gold : M.red, Math.cos(a) * 0.42, Math.sin(a) * 0.42, 0.1, 5, 4); }
    for (const e of [-1, 1]) put(k, new THREE.ConeGeometry(0.09, 0.2, 4), M.feltRed, e * 0.1, -0.4, 0.12, { rz: e * Math.PI / 2 });
    for (const e of [-1, 1]) box(k, 0.06, 0.24, 0.02, M.feltRed, e * 0.06, -0.66, 0.11, { rz: e * 0.25 });
  }
  function rockingHorse(g, body = M.cream) {
    // two curved rockers joined by stretchers, a horse on splayed legs
    for (const e of [-1, 1]) put(g, new THREE.TorusGeometry(1.0, 0.035, 4, 12, 1.15), M.walnut, 0, 1.06, e * 0.17, { rz: -Math.PI / 2 - 0.575, s: [1, 1, 1.6] });
    for (const x of [-0.42, 0.42]) box(g, 0.05, 0.04, 0.38, M.walnut, x, 0.1, 0);
    for (const ex of [-1, 1]) for (const ez of [-1, 1]) { const l = cyl(g, 0.03, 0.04, 0.5, 6, body, ex * 0.28, 0.1, ez * 0.12, { rz: ex * 0.32, rx: -ez * 0.18 }); l.position.y = 0.36; }
    put(g, new THREE.CapsuleGeometry(0.15, 0.48, 3, 10), body, 0, 0.66, 0, { rz: Math.PI / 2 });
    put(g, new THREE.CapsuleGeometry(0.085, 0.26, 3, 8), body, 0.34, 0.86, 0, { rz: -0.6 });
    put(g, new THREE.CapsuleGeometry(0.075, 0.2, 3, 8), body, 0.5, 1.0, 0, { rz: Math.PI / 2 - 0.35 });
    for (const e of [-1, 1]) { put(g, new THREE.ConeGeometry(0.03, 0.09, 4), body, 0.4, 1.13, e * 0.05); ball(g, 0.018, M.coal, 0.55, 1.05, e * 0.065, 4, 3); }
    const mane = box(g, 0.05, 0.34, 0.06, M.walnut, 0.3, 0.76, 0); mane.rotation.z = -0.6;
    put(g, new THREE.ConeGeometry(0.05, 0.36, 5), M.walnut, -0.4, 0.58, 0, { rz: -2.4 });
    box(g, 0.3, 0.05, 0.34, M.feltRed, -0.02, 0.8, 0);
    for (const e of [-1, 1]) box(g, 0.02, 0.2, 0.02, M.gold, -0.02, 0.62, e * 0.16);
  }
  function teddy(g, x, y, z, ry = 0, m = M.fur) {
    const k = new THREE.Group(); k.position.set(x, y, z); k.rotation.y = ry; g.add(k);
    ball(k, 0.13, m, 0, 0.13, 0, 10, 8, { s: [1, 1.1, 0.9] }); ball(k, 0.095, m, 0, 0.32, 0.01, 10, 8);
    for (const e of [-1, 1]) { ball(k, 0.035, m, e * 0.07, 0.4, 0, 6, 4); ball(k, 0.05, m, e * 0.12, 0.17, 0.05, 6, 4); ball(k, 0.055, m, e * 0.08, 0.04, 0.09, 6, 4); ball(k, 0.012, M.coal, e * 0.035, 0.34, 0.09, 4, 3); }
    ball(k, 0.04, M.furPale, 0, 0.3, 0.085, 6, 4); ball(k, 0.014, M.coal, 0, 0.31, 0.12, 4, 3);
    put(k, new THREE.TorusGeometry(0.07, 0.015, 4, 10), M.feltRed, 0, 0.245, 0.02, { rx: Math.PI / 2 });
  }
  function soldier(g, x, y, z, ry = 0) {
    const k = new THREE.Group(); k.position.set(x, y, z); k.rotation.y = ry; g.add(k);
    for (const e of [-1, 1]) cyl(k, 0.025, 0.025, 0.14, 6, M.blue, e * 0.03, 0, 0);
    cyl(k, 0.055, 0.055, 0.13, 8, M.red, 0, 0.14, 0);
    ball(k, 0.04, plain(0xf0c8a0), 0, 0.31, 0, 8, 6);
    cyl(k, 0.04, 0.045, 0.1, 8, M.black, 0, 0.33, 0);
    cyl(k, 0.068, 0.068, 0.02, 10, M.gold, 0, 0.12, 0);
  }
  function workbench(g, len = 2.4) {
    box(g, len, 0.08, 0.9, M.walnut, 0, 0.86, 0, { tile: 1 });
    for (const ex of [-1, 1]) for (const ez of [-1, 1]) box(g, 0.08, 0.86, 0.08, M.darkWood, ex * (len / 2 - 0.08), 0, ez * 0.36);
    box(g, len - 0.2, 0.04, 0.7, M.darkWood, 0, 0.2, 0);
    // vice, mallet and saw
    box(g, 0.2, 0.12, 0.16, M.iron, len / 2 - 0.25, 0.94, 0.42); box(g, 0.04, 0.04, 0.24, M.walnut, len / 2 - 0.25, 1.0, 0.56);
    const handle = cyl(g, 0.015, 0.015, 0.3, 5, M.walnut, -0.4, 0.95, 0.15, { rz: Math.PI / 2 }); handle.position.y = 0.96;
    box(g, 0.08, 0.06, 0.07, M.walnut, -0.23, 0.94, 0.15);
    box(g, 0.4, 0.004, 0.11, M.iron, 0.15, 0.945, -0.22);
    // half-made toys and blocks
    for (let i = 0; i < 5; i++) { const s = 0.07 + rnd() * 0.05; box(g, s, s, s, [M.red, M.blue, M.green, M.cream][i % 4], -len / 2 + 0.3 + rnd() * 0.5, 0.94, -0.25 + rnd() * 0.3); }
    soldier(g, 0.45, 0.94, 0.1, rnd()); soldier(g, 0.6, 0.94, 0.12, rnd());
    // wood shavings under it
    for (let i = 0; i < 6; i++) put(g, new THREE.CircleGeometry(0.06 + rnd() * 0.05, 5), M.endGrain, (rnd() - 0.5) * len, 0.015, (rnd() - 0.5) * 1.2, { rx: -Math.PI / 2, cast: false });
  }
  function armchair(g, cover = M.feltRed) {
    rbox(g, 0.85, 0.42, 0.8, cover, 0, 0.12, 0, 0.08);
    rbox(g, 0.85, 0.65, 0.2, cover, 0, 0.45, -0.32, 0.08);
    for (const e of [-1, 1]) rbox(g, 0.16, 0.3, 0.8, cover, e * 0.36, 0.48, 0, 0.06);
    rbox(g, 0.56, 0.1, 0.56, M.feltCream, 0, 0.53, 0.07, 0.04);
    for (const ex of [-1, 1]) for (const ez of [-1, 1]) cyl(g, 0.03, 0.025, 0.12, 6, M.walnut, ex * 0.35, 0, ez * 0.32);
  }
  function bookshelf(g, len = 2.2, h = 2.2) {
    box(g, len, 0.04, 0.4, M.walnut, 0, h - 0.04, 0);
    for (const e of [-1, 1]) box(g, 0.05, h, 0.4, M.walnut, e * (len / 2 - 0.025), 0, 0);
    box(g, len, h, 0.02, M.darkWood, 0, 0, -0.19);
    const colors = [plain(0x7a1a22), plain(0x1d4a2e), plain(0x23325e), plain(0x9a7a3a), plain(0x4a2a1a)];
    const rows = Math.floor(h / 0.45);
    for (let r = 0; r < rows; r++) {
      const y = 0.08 + r * 0.45;
      box(g, len - 0.1, 0.035, 0.38, M.walnut, 0, y - 0.035, 0);
      let x = -len / 2 + 0.08;
      while (x < len / 2 - 0.12) {
        const w = 0.04 + rnd() * 0.05, bh = 0.24 + rnd() * 0.12;
        if (rnd() < 0.08) { x += 0.15; continue; }
        const b = box(g, w, bh, 0.26 + rnd() * 0.06, colors[(rnd() * 5) | 0], x + w / 2, y, 0.02);
        if (rnd() < 0.1) { b.rotation.z = 0.2; b.position.x += 0.03; }
        x += w + 0.004;
      }
    }
  }
  function stove(g) {
    rbox(g, 0.8, 0.7, 0.6, M.iron, 0, 0.18, 0, 0.04);
    for (const ex of [-1, 1]) for (const ez of [-1, 1]) cyl(g, 0.035, 0.03, 0.18, 6, M.iron, ex * 0.32, 0, ez * 0.22);
    box(g, 0.32, 0.18, 0.02, M.ember, -0.1, 0.36, 0.305, { cast: false });
    cyl(g, 0.08, 0.08, 3.6, 10, M.iron, 0.2, 0.88, -0.12);
    lathe(g, [[0, 0], [0.12, 0], [0.14, 0.08], [0.12, 0.16], [0.05, 0.2], [0.04, 0.24], [0, 0.24]], 10, M.gold, -0.15, 0.88, 0.05);
  }
  function pew(g, len = 3.4) {
    const m = mat('planks', { color: 0x9a6a48, roughness: 0.7 });
    box(g, len, 0.5, 0.55, m, 0, 0, 0, { tile: 1.5 });
    box(g, len, 0.55, 0.12, m, 0, 0.5, -0.22, { tile: 1.5 });
  }
  function cafeTable(g, top = M.marble, chairs = 3) {
    cyl(g, 0.25, 0.3, 0.04, 12, M.iron, 0, 0, 0);
    cyl(g, 0.04, 0.04, 0.72, 8, M.iron, 0, 0.02, 0);
    cyl(g, 0.42, 0.42, 0.04, 20, top, 0, 0.74, 0);
    for (let i = 0; i < chairs; i++) {
      const a = (i / chairs) * Math.PI * 2 + 0.4, cx = Math.cos(a) * 0.72, cz = Math.sin(a) * 0.72;
      const k = new THREE.Group(); k.position.set(cx, 0, cz); k.rotation.y = Math.atan2(-cx, -cz); g.add(k);
      cyl(k, 0.2, 0.2, 0.04, 12, M.walnut, 0, 0.44, 0);
      for (const ex of [-1, 1]) for (const ez of [-1, 1]) cyl(k, 0.015, 0.015, 0.44, 5, M.walnut, ex * 0.13, 0, ez * 0.13);
      put(k, new THREE.TorusGeometry(0.17, 0.015, 4, 10, Math.PI), M.walnut, 0, 0.66, -0.17);
      for (const e of [-1, 1]) cyl(k, 0.014, 0.014, 0.22, 5, M.walnut, e * 0.17, 0.48, -0.17);
    }
    // a cup and saucer
    cyl(g, 0.07, 0.07, 0.01, 10, M.white, 0.12, 0.76, 0.05); cyl(g, 0.04, 0.035, 0.07, 10, M.red, 0.12, 0.77, 0.05);
  }
  function breadRack(g, len = 2.6) {
    for (const e of [-1, 1]) box(g, 0.05, 1.9, 0.5, M.walnut, e * (len / 2), 0, 0);
    for (let r = 0; r < 4; r++) {
      const y = 0.25 + r * 0.45;
      box(g, len, 0.03, 0.5, M.walnut, 0, y, 0);
      for (let x = -len / 2 + 0.25; x < len / 2 - 0.15; x += 0.3 + rnd() * 0.1) {
        if (r % 2) put(g, new THREE.CapsuleGeometry(0.05, 0.36, 2, 6), M.bread, x, y + 0.08, (rnd() - 0.5) * 0.2, { rz: Math.PI / 2, ry: (rnd() - 0.5) * 0.3 });
        else ball(g, 0.12, M.bread, x, y + 0.08, (rnd() - 0.5) * 0.15, 7, 4, { s: [1.2, 0.65, 0.9] });
      }
    }
  }
  // a little gingerbread house: walls, a frosted roof with gumdrops, lit windows
  function gingerHouse(g, w = 4, d = 3.2, h = 2.4, { chimney = true } = {}) {
    box(g, w, h, d, M.ginger, 0, 0, 0, { tile: 1.5 });
    const pitch = 0.65, half = d / 2 + 0.35, sw = half / Math.cos(pitch), rise = Math.tan(pitch) * half;
    for (const s of [-1, 1]) {
      const slab = put(g, new THREE.BoxGeometry(w + 0.6, 0.18, sw), M.ginger, 0, h + rise / 2, s * half / 2, { rx: s * pitch });
      void slab;
      put(g, new THREE.BoxGeometry(w + 0.7, 0.08, sw + 0.05), M.icing, 0, h + rise / 2 + 0.12, s * half / 2, { rx: s * pitch, cast: false });
      // icing drips along the eave
      for (let i = 0; i <= 10; i++) ball(g, 0.07 + (i % 3) * 0.02, M.icing, -w / 2 - 0.2 + i * (w + 0.4) / 10, h - 0.02 - (i % 2) * 0.05, s * (half + 0.02), 6, 4);
    }
    const gable = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, Math.tan(pitch) * d / 2)]);
    for (const s of [-1, 1]) put(g, scaleUV(new THREE.ShapeGeometry(gable), 0.7), M.ginger, s * (w / 2 + 0.005), h, 0, { ry: s * Math.PI / 2 });
    const cols = [0xe02040, 0x30c060, 0x9040d0, 0xf0c020, 0xff7a20];
    for (let i = 0; i < 6; i++) put(g, new THREE.SphereGeometry(0.13, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), sugar(cols[i % 5]), -w / 2 + 0.4 + i * (w - 0.8) / 5, h + rise + 0.12, 0, { s: [1, 1.2, 1] });
    // door with candy-cane posts, two windows
    box(g, 0.8, 1.45, 0.05, M.walnut, 0, 0, d / 2 + 0.01);
    for (const e of [-1, 1]) cyl(g, 0.07, 0.07, 1.7, 10, M.candy, e * 0.55, 0, d / 2 + 0.08);
    for (const e of [-1, 1]) {
      plane(g, 0.7, 0.7, litMat, e * (w / 2 - 0.8), 1.35, d / 2 + 0.02);
      box(g, 0.84, 0.08, 0.12, M.icing, e * (w / 2 - 0.8), 0.95, d / 2 + 0.05);
    }
    // buttons and a cookie on the walls
    for (let i = 0; i < 7; i++) ball(g, 0.06, sugar(cols[i % 5]), -w / 2 + 0.3 + i * (w - 0.6) / 6, 0.15, d / 2 + 0.03, 6, 4);
    if (chimney) box(g, 0.5, rise + 0.9, 0.5, M.ginger, w * 0.28, h, -0.35);
    return { rise };
  }
  function reindeer(g, { nose = false, lie = false, ry = 0, x = 0, z = 0 } = {}) {
    const k = new THREE.Group(); k.position.set(x, 0, z); k.rotation.y = ry; g.add(k);
    const fur = M.fur, pale = M.furPale;
    const legH = lie ? 0.1 : 0.78, by = legH + 0.32;
    put(k, new THREE.CapsuleGeometry(0.27, 0.75, 4, 10), fur, 0, by, 0, { rz: Math.PI / 2 });
    ball(k, 0.2, pale, -0.52, by + 0.06, 0, 8, 6);   // tail-end patch
    if (!lie) for (const ex of [-1, 1]) for (const ez of [-1, 1]) {
      cyl(k, 0.045, 0.06, legH, 6, fur, ex * 0.36, 0.06, ez * 0.13);
      cyl(k, 0.05, 0.05, 0.07, 6, M.coal, ex * 0.36, 0, ez * 0.13);
    } else for (const ez of [-1, 1]) put(k, new THREE.CapsuleGeometry(0.07, 0.5, 3, 6), fur, 0.15, 0.1, ez * 0.22, { rz: Math.PI / 2 });
    const neck = put(k, new THREE.CapsuleGeometry(0.12, 0.42, 3, 8), fur, 0.5, by + 0.3, 0, { rz: -0.6 }); void neck;
    ball(k, 0.15, pale, 0.48, by + 0.18, 0, 8, 6, { s: [1, 1.2, 1.1] }); // chest ruff
    const hx = 0.72, hy = by + 0.6;
    ball(k, 0.15, fur, hx, hy, 0, 10, 8, { s: [1.2, 1, 0.9] });
    put(k, new THREE.CapsuleGeometry(0.08, 0.16, 3, 8), fur, hx + 0.17, hy - 0.05, 0, { rz: Math.PI / 2 + 0.25 });
    ball(k, 0.05, nose ? P(0xff2020, 'glow') : M.coal, hx + 0.3, hy - 0.08, 0, 8, 6);
    for (const e of [-1, 1]) {
      ball(k, 0.025, M.coal, hx + 0.1, hy + 0.05, e * 0.1, 5, 4);
      put(k, new THREE.ConeGeometry(0.04, 0.14, 5), fur, hx - 0.04, hy + 0.1, e * 0.15, { rx: e * 1.2 });
      // antlers: a main beam and two tines
      const a = new THREE.Group(); a.position.set(hx - 0.05, hy + 0.12, e * 0.07); a.rotation.set(e * 0.35, 0, 0.25); k.add(a);
      cyl(a, 0.02, 0.03, 0.42, 5, M.endGrain, 0, 0, 0);
      const t1 = cyl(a, 0.015, 0.02, 0.18, 4, M.endGrain, 0.06, 0.18, 0, { rz: -0.9 }); void t1;
      cyl(a, 0.012, 0.018, 0.16, 4, M.endGrain, 0.02, 0.32, 0, { rz: -0.5 });
    }
    // harness with a bell
    put(k, new THREE.TorusGeometry(0.2, 0.025, 4, 12), M.feltRed, 0.38, by + 0.2, 0, { ry: Math.PI / 2, rz: 0.6 });
    ball(k, 0.04, M.gold, 0.5, by + 0.0, 0, 6, 4);
  }
  function penguin(g, x = 0, z = 0, ry = 0, s = 1) {
    const k = new THREE.Group(); k.position.set(x, 0, z); k.rotation.y = ry; k.scale.setScalar(s); g.add(k);
    ball(k, 0.25, M.black, 0, 0.36, 0, 12, 10, { s: [1, 1.45, 0.95] });
    ball(k, 0.2, M.white, 0, 0.33, 0.07, 12, 8, { s: [1, 1.4, 0.9] });
    ball(k, 0.16, M.black, 0, 0.78, 0, 10, 8);
    for (const e of [-1, 1]) { ball(k, 0.035, M.white, e * 0.06, 0.82, 0.12, 6, 4); ball(k, 0.017, M.coal, e * 0.06, 0.82, 0.15, 4, 3); }
    put(k, new THREE.ConeGeometry(0.035, 0.12, 6), M.carrot, 0, 0.76, 0.18, { rx: Math.PI / 2 });
    for (const e of [-1, 1]) {
      put(k, new THREE.BoxGeometry(0.1, 0.03, 0.14), M.carrot, e * 0.09, 0.015, 0.06);
      const fl = put(k, new THREE.SphereGeometry(0.06, 6, 4), M.black, e * 0.25, 0.42, 0, { s: [0.35, 1.6, 0.9] }); fl.rotation.z = e * 0.25;
    }
    put(k, new THREE.TorusGeometry(0.15, 0.04, 5, 12), M.knitRed, 0, 0.66, 0, { rx: Math.PI / 2 });
  }
  function lollipop(g, r = 0.8, h = 2.6) {
    cyl(g, 0.05, 0.05, h, 8, M.white, 0, 0, 0);
    put(g, new THREE.CylinderGeometry(r, r, 0.16, 28), swirlMat, 0, h + r * 0.9, 0, { rx: Math.PI / 2 });
    put(g, new THREE.TorusGeometry(r * 0.35, 0.035, 4, 12), M.feltRed, 0, h - 0.05, 0, { rx: Math.PI / 2 });
  }
  function crystals(g, n, color) {
    const m = P(color, 'gloss');
    for (let i = 0; i < n; i++) {
      const s = 0.2 + rnd() * 0.3;
      put(g, new THREE.OctahedronGeometry(s, 0), m, (rnd() - 0.5) * 1.2, s * 1.4, (rnd() - 0.5) * 1.2, { s: [0.7, 2, 0.7], rx: (rnd() - 0.5) * 0.6, rz: (rnd() - 0.5) * 0.6 });
    }
  }
  function brazier(g, { y = 0, light = true, x = 0, z = 0 } = {}) {
    lathe(g, [[0.12, 0], [0.3, 0.55], [0.36, 0.75], [0.34, 0.78], [0.0, 0.78]], 12, M.iron, x, y, z);
    for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; const l = box(g, 0.04, 0.6, 0.04, M.iron, x + Math.cos(a) * 0.22, y, z + Math.sin(a) * 0.22); l.rotation.set(Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3); }
    cyl(g, 0.3, 0.3, 0.04, 12, M.ember, x, y + 0.74, z, { cast: false });
    for (let i = 0; i < 6; i++) ball(g, 0.07, M.ember, x + (rnd() - 0.5) * 0.35, y + 0.8, z + (rnd() - 0.5) * 0.35, 5, 4, { cast: false });
    const geo = new THREE.PlaneGeometry(0.5, 0.7); geo.translate(0, 0.35, 0);
    for (let i = 0; i < 3; i++) {
      const f = new THREE.Mesh(geo, flameMaterial(rnd() * 3, 1.4));
      f.position.set(x, y + 0.76, z); f.rotation.y = i * Math.PI / 3; f.renderOrder = 5; f.userData.dynamic = true; g.add(f);
    }
    if (light) { g.updateMatrixWorld(true); const p = new V3(x, y + 1.2, z).applyMatrix4(g.matrixWorld); pointLight(p.x, p.y, p.z, 0xff8a3a, 12, 9, { flicker: 0.3 }); }
  }
  function sign(g, w, h, title, sub, opts, y = 1.6, posts = true) {
    if (posts) for (const e of [-1, 1]) box(g, 0.08, y + h / 2, 0.08, M.darkWood, e * (w / 2 - 0.1), 0, -0.05);
    box(g, w + 0.12, h + 0.12, 0.06, M.darkWood, 0, y - h / 2 - 0.06, -0.03);
    plane(g, w, h, signMat(title, sub, opts), 0, y, 0.005);
    box(g, w + 0.1, 0.06, 0.12, M.snow, 0, y + h / 2 + 0.06, -0.03, { cast: false });
  }

  // ---------------------------------------------------------------- shared textures
  // a sugar swirl for the lollipops
  const swirlMat = (() => {
    const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
    x.fillStyle = '#fff6f8'; x.fillRect(0, 0, S, S);
    const cols = ['#e8203c', '#ff8ab8', '#30b060', '#ffd040'];
    for (let arm = 0; arm < 4; arm++) {
      x.strokeStyle = cols[arm]; x.lineWidth = 15; x.beginPath();
      for (let t = 0; t < 1; t += 0.005) { const a = arm * Math.PI / 2 + t * Math.PI * 5, r = t * S * 0.5; x.lineTo(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r); }
      x.stroke();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshPhysicalMaterial({ map: t, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 });
  })();
  // windows: warm and curtained seen from outside, moonlit night seen from inside
  const litMat = new THREE.MeshBasicMaterial({ map: TX.window, color: 0xc8c8c8 });
  const nightMat = (() => {
    const S = 256, c = document.createElement('canvas'); c.width = S; c.height = S * 1.25; const x = c.getContext('2d');
    const H = c.height, g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#1a2c5c'); g.addColorStop(0.65, '#3d62a8'); g.addColorStop(1, '#7896cc');
    x.fillStyle = g; x.fillRect(0, 0, S, H);
    const r = mulberry32(77);
    for (let i = 0; i < 70; i++) { x.fillStyle = `rgba(255,255,255,${0.3 + r() * 0.7})`; x.fillRect(r() * S, r() * H * 0.7, 1.5, 1.5); }
    // snowy hills and a few far-off firs
    x.fillStyle = '#e4ecf8'; x.beginPath(); x.moveTo(0, H); for (let i = 0; i <= 16; i++) x.lineTo(i * S / 16, H * 0.82 - Math.sin(i * 0.9) * 10 - r() * 6); x.lineTo(S, H); x.fill();
    x.fillStyle = '#1a2a48';
    for (let i = 0; i < 6; i++) { const px = r() * S, py = H * 0.8, s = 14 + r() * 16; x.beginPath(); x.moveTo(px, py - s * 2); x.lineTo(px + s * 0.6, py); x.lineTo(px - s * 0.6, py); x.fill(); }
    // frost in the corners
    const fr = (cx, cy) => { const q = x.createRadialGradient(cx, cy, 0, cx, cy, S * 0.4); q.addColorStop(0, 'rgba(230,240,255,0.75)'); q.addColorStop(1, 'rgba(230,240,255,0)'); x.fillStyle = q; x.fillRect(0, 0, S, H); };
    fr(0, H); fr(S, H); fr(0, 0); fr(S, 0);
    x.fillStyle = '#3a2416';
    x.fillRect(0, 0, S, 14); x.fillRect(0, H - 14, S, 14); x.fillRect(0, 0, 14, H); x.fillRect(S - 14, 0, 14, H);
    x.fillRect(S / 2 - 6, 0, 12, H); x.fillRect(0, H * 0.45, S, 12);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({ map: t, color: 0xf0f0f0 });
  })();

  // ---------------------------------------------------------------- strings: lights and bunting
  const sagPts = (a, b, sag, n) => { const out = []; for (let i = 0; i <= n; i++) { const t = i / n; out.push(new V3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t), a.z + (b.z - a.z) * t)); } return out; };
  const cordGeos = [], garland = [], bows = [];
  const cord = (pts) => cordGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.max(8, pts.length), 0.012, 3, false));
  function lightString(a, b, sag, spacing = 0.45) {
    const len = a.distanceTo(b), n = Math.max(2, Math.round(len / spacing)), pts = sagPts(a, b, sag, n);
    cord(sagPts(a, b, sag, Math.min(40, n)));
    for (let i = 1; i < pts.length - 1; i++) bulbs.push({ x: pts[i].x, y: pts[i].y - 0.07, z: pts[i].z });
  }
  const FLAG_COLS = [0xc8202c, 0x1d7a44, 0xffc840, 0xf4f4f4, 0x2a5aa8];
  const flagPos = FLAG_COLS.map(() => []);
  function bunting(a, b, sag, spacing = 0.55) {
    const len = a.distanceTo(b), n = Math.max(2, Math.round(len / spacing)), pts = sagPts(a, b, sag, n);
    cord(sagPts(a, b, sag, Math.min(40, n)));
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i], q = pts[i + 1], dir = new V3().subVectors(q, p).normalize().multiplyScalar(0.17);
      const tip = new V3(p.x + dir.x * 0.9, p.y - 0.42, p.z + dir.z * 0.9);
      flagPos[i % FLAG_COLS.length].push(p.x - dir.x, p.y - dir.y, p.z - dir.z, p.x + dir.x, p.y + dir.y, p.z + dir.z, tip.x, tip.y, tip.z);
    }
  }

  function bulbsLocal(g, x, y, z) { g.updateMatrixWorld(true); const p = new V3(x, y, z).applyMatrix4(g.matrixWorld); bulbs.push({ x: p.x, y: p.y, z: p.z }); }

  // ---------------------------------------------------------------- zone helpers
  const ZC = (k) => { const [x0, x1, z0, z1] = ZONES[k].rect; return [(x0 + x1) / 2, (z0 + z1) / 2]; };
  const TC = W.treeAt;
  // put something on the snow facing a point
  const benchAt = (x, z, tx, tz) => place('bench', x, z, facing(x, z, tx, tz), [2.2, 0.55], bench, { h: 0.5 });
  const snowmanAt = (x, z, ry = 0, o = {}) => place('snowman', x, z, ry, [1.1, 1.1], (g) => snowman(g, o), { round: 0.55, h: 2 });
  const barrelsAt = (x, z, n = 3, o = {}) => place('barrels', x, z, rnd() * 6, [1.5, 1.5], (g) => {
    const spots = [[0, 0], [0.7, 0.15], [0.25, 0.68], [-0.4, 0.55]];
    for (let i = 0; i < n; i++) barrel(g, { x: spots[i][0] - 0.2, z: spots[i][1] - 0.3, ...o });
  }, { round: 0.8, h: 0.9 });
  const cratesAt = (x, z, ry = 0) => place('crates', x, z, ry, [2.0, 1.3], (g) => {
    crate(g, 1.0, -0.45, 0, 0, 0.05); crate(g, 0.8, 0.5, 0.1, 0, -0.1); crate(g, 0.7, -0.4, 0.05, 1.0, 0.2);
    parcel(g, 0.45, 0.4, 0.45, (rnd() * 5) | 0, 0.5, 0.8, 0.1, rnd());
    box(g, 0.9, 0.05, 0.9, M.snow, -0.4, 1.7, 0.05, { cast: false });
  }, { h: 1.7 });
  const lampAt = (x, z) => place('lamp', x, z, 0, [0.4, 0.4], lampPost, { round: 0.16, h: 4 });
  const firAt = (x, z, h = 3, o = {}) => place('fir', x, z, 0, [h * 0.7, h * 0.7], (g) => fir(g, h, o), { round: 0.35, h });

  // ---------------------------------------------------------------- Town Square
  {
    const [cx, cz] = [TC.x, TC.z];
    // benches round the plaza, facing the tree
    let k = 0;
    for (let i = 0; i < 16 && k < 6; i++) {
      const a = (i / 16) * Math.PI * 2 + 0.2, r = 8.2;
      if (benchAt(cx + Math.cos(a) * r, cz + Math.sin(a) * r, cx, cz)) { k++; i += 1; }
    }
    // planters with little decorated firs in the corners
    const [x0, x1, z0, z1] = ZONES.square.rect;
    for (const [x, z] of [[x0 + 2.2, z0 + 2.2], [x1 - 2.2, z0 + 2.2], [x0 + 2.2, z1 - 2.2], [x1 - 2.2, z1 - 2.2], [x0 + 2.2, cz + 6], [x1 - 2.2, cz - 6], [cx - 6, z1 - 2.2], [cx + 6, z0 + 2.2]]) {
      place('planter', x, z, 0, [1.3, 1.3], planter, { h: 0.6 });
    }
    placeSome(2, [[x0 + 4, z1 - 5], [x1 - 4, z0 + 5], [x0 + 5, z0 + 6], [x1 - 5, z1 - 6]], (x, z) => snowmanAt(x, z, facing(x, z, cx, cz)));
    // the welcome sign
    placeSome(1, [[cx + 4.5, z1 - 2.5, Math.PI], [x0 + 6.5, z0 + 3.5, 0], [x1 - 6, z0 + 3.5, 0]], (x, z, ry) => place('sign', x, z, ry, [2.2, 0.4], (g) => sign(g, 2.0, 0.8, 'FROSTMERE', 'est. 1823 · pop. jolly', { w: 512, h: 200, bg: '#1d3a2a' }), { h: 2.2 }));
    // strings of lights from the top of the tree out to the walls
    const top = new V3(cx, 11.2, cz);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.13;
      // the point where this direction meets the square's walls
      const dx = Math.cos(a), dz = Math.sin(a);
      const tx = dx > 0 ? (x1 - 0.45 - cx) / dx : (x0 + 0.45 - cx) / dx, tz = dz > 0 ? (z1 - 0.45 - cz) / dz : (z0 + 0.45 - cz) / dz;
      const t = Math.min(tx, tz);
      lightString(top, new V3(cx + dx * t, OUT_H + 0.25, cz + dz * t), 0.7, 0.5);
    }
  }

  // ---------------------------------------------------------------- Workshop Yard
  {
    const [x0, x1, z0, z1] = ZONES.yard.rect;
    placeSome(1, [[x1 - 1.0, z1 - 6, Math.PI / 2 * 3], [x1 - 1.0, z1 - 9, Math.PI / 2 * 3]], (x, z, ry) => place('woodpile', x, z, ry, [3.2, 1.2], (g) => woodpile(g, 3.2), { h: 1.2, walls: true }));
    // a sawhorse with a log on it beside a chopping block
    placeSome(1, [[x1 - 5, z1 - 4], [x1 - 6, z1 - 10]], (x, z) => place('sawhorse', x, z, 0.3, [2.0, 1.0], (g) => {
      for (const e of [-1, 1]) for (const f of [-1, 1]) { const l = box(g, 0.06, 0.8, 0.06, M.wood, e * 0.6, 0, f * 0.15); l.rotation.x = f * 0.3; }
      box(g, 1.4, 0.08, 0.1, M.wood, 0, 0.72, 0);
      put(g, new THREE.CylinderGeometry(0.16, 0.16, 1.6, 9), M.bark, 0.1, 0.95, 0, { rz: Math.PI / 2 });
      for (const e of [-1, 1]) put(g, new THREE.CircleGeometry(0.16, 9), M.endGrain, 0.1 + e * 0.801, 0.95, 0, { ry: e * Math.PI / 2, cast: false });
      cyl(g, 0.3, 0.32, 0.5, 10, M.bark, -1.3, 0, 0.5); cyl(g, 0.3, 0.3, 0.01, 10, M.endGrain, -1.3, 0.5, 0.5);
      const ax = box(g, 0.04, 0.6, 0.04, M.walnut, -1.3, 0.5, 0.5); ax.rotation.z = 0.5; box(g, 0.14, 0.1, 0.02, M.iron, -1.43, 1.0, 0.5);
    }, { h: 1.0 }));
    barrelsAt(x0 + 3, z1 - 4, 3);
    placeSome(1, [[x0 + 4, z0 + 10], [x1 - 4, z0 + 10]], (x, z) => barrelsAt(x, z, 2));
    // a hand cart of presents
    placeSome(1, [[x0 + 5, z1 - 10], [x1 - 5, z0 + 14], [x0 + 5, z0 + 16]], (x, z) => place('cart', x, z, 0.6, [2.4, 1.3], (g) => {
      box(g, 1.6, 0.5, 1.0, M.red, 0, 0.45, 0, { tile: 1 });
      for (const e of [-1, 1]) {
        put(g, new THREE.CylinderGeometry(0.38, 0.38, 0.06, 14), M.walnut, 0, 0.38, e * 0.56, { rx: Math.PI / 2 });
        put(g, new THREE.TorusGeometry(0.38, 0.025, 4, 14), M.iron, 0, 0.38, e * 0.59);
        const h = box(g, 0.05, 0.05, 0.9, M.walnut, 1.15, 0.55, e * 0.35); h.rotation.y = e * 0.15;
      }
      for (let i = 0; i < 5; i++) { const s = 0.3 + rnd() * 0.15; parcel(g, s, s, s, i + 3, -0.55 + (i % 3) * 0.5, 0.95 + Math.floor(i / 3) * 0.3, -0.2 + (i % 2) * 0.35, rnd()); }
    }, { h: 1.3 }));
    placeSome(1, [[x1 - 4, z1 - 13], [x0 + 4, z0 + 4]], (x, z) => snowmanAt(x, z, facing(x, z, -1, -32), { scarf: M.knitGreen }));
    placeSome(1, [[x1 - 5, z0 + 3], [x0 + 2, z0 + 15], [x1 - 2, z0 + 15]], (x, z) => place('sled', x, z, 0.4, [0.7, 1.5], sled, { h: 0.3 }));
    // bunting across the yard from the factory's eaves to the chapel's
    for (const z of [z1 - 7, (z0 + z1) / 2, z0 + 9]) bunting(new V3(x0 + 0.5, 5.6, z), new V3(x1 - 0.5, 6.4, z + 1), 1.6);
  }

  // ---------------------------------------------------------------- Frozen Pond
  {
    const P = W.pond, [x0, x1, z0, z1] = ZONES.pond.rect;
    // an ice-fishing shack on the far shore with smoke from its stovepipe
    placeSome(1, [[P.x - P.r - 4.2, P.z - 3], [P.x - P.r - 4.2, P.z + 3.5], [x0 + 6.5, z0 + 6.5], [x0 + 6, z1 - 6]], (x, z) => place('shack', x, z, facing(x, z, P.x, P.z), [2.4, 2.4], (g) => {
      box(g, 2.2, 2.0, 2.0, M.wood, 0, 0, 0, { tile: 2.4 });
      for (const s of [-1, 1]) put(g, new THREE.BoxGeometry(2.6, 0.1, 1.35), M.darkWood, 0, 2.25, s * 0.55, { rx: s * 0.45 });
      for (const s of [-1, 1]) put(g, new THREE.BoxGeometry(2.6, 0.08, 1.2), M.snow, 0, 2.33, s * 0.55, { rx: s * 0.45, cast: false });
      const gable = new THREE.Shape([new THREE.Vector2(-1, 0), new THREE.Vector2(1, 0), new THREE.Vector2(0, 0.5)]);
      for (const s of [-1, 1]) put(g, new THREE.ShapeGeometry(gable), M.wood, s * 1.105, 2.0, 0, { ry: s * Math.PI / 2 });
      box(g, 0.7, 1.6, 0.04, M.red, -0.5, 0, 1.01);
      plane(g, 0.5, 0.45, litMat, 0.5, 1.3, 1.02);
      cyl(g, 0.06, 0.06, 0.9, 8, M.iron, 0.7, 2.1, -0.5);
      box(g, 0.9, 0.05, 0.05, M.walnut, 0.5, 1.75, 1.05);
      g.updateMatrixWorld(true);
      W.emitters.push({ type: 'smoke', pos: new V3(0.7, 3.1, -0.5).applyMatrix4(g.matrixWorld) });
      sled(addAt(g, -0.4, 0, 1.6, 0.2));
    }, { h: 2.4 }));
    // a little jetty out onto the ice
    {
      const a = -Math.PI / 2 + 0.55, r0 = P.r + 1.2, x = P.x + Math.cos(a) * (r0 - 1.6), z = P.z + Math.sin(a) * (r0 - 1.6);
      place('jetty', x, z, facing(x, z, P.x, P.z), [1.4, 3.4], (g) => {
        for (let i = 0; i < 9; i++) box(g, 1.3, 0.05, 0.32, M.wood, 0, 0.06, -1.6 + i * 0.37, { tile: 1.2 });
        for (const e of [-1, 1]) for (const zz of [-1.5, 0, 1.5]) cyl(g, 0.06, 0.06, 0.5, 6, M.darkWood, e * 0.6, 0, zz);
        box(g, 1.1, 0.04, 2.6, M.snow, 0, 0.11, -0.5, { cast: false });
        // a fishing rod and a bucket at the end
        const rod = cyl(g, 0.01, 0.015, 1.8, 4, M.walnut, 0.4, 0.15, 1.2, { rx: 0.9 }); void rod;
        lathe(g, [[0, 0], [0.12, 0], [0.15, 0.25], [0, 0.25]], 10, M.blue, -0.35, 0.1, 1.1);
      }, { collide: false, ice: true, margin: 0.1, keep: true });
    }
    // benches looking out over the ice
    placeSome(2, [[P.x + P.r + 3, P.z + 1.5], [P.x + 5.5, P.z - P.r - 1.5], [P.x + 5.5, P.z + P.r + 1.5], [P.x - 4, P.z - P.r - 2.8], [P.x - 4, P.z + P.r + 2.8], [P.x + P.r + 3, P.z - 4]], (x, z) => benchAt(x, z, P.x, P.z));
    placeSome(1, [[P.x + 3, P.z - P.r - 3], [P.x + P.r + 3, P.z + 1.5]], (x, z) => place('ice sign', x, z, facing(x, z, P.x, P.z) + Math.PI, [1.6, 0.3], (g) => sign(g, 1.3, 0.62, 'THIN ICE', 'no skating after dark', { w: 384, h: 184, bg: '#7a0a14' }, 1.3), { h: 1.6 }));
    placeSome(1, [[x0 + 5, z1 - 5], [x1 - 5, z0 + 5], [x1 - 5, z1 - 5]], (x, z) => snowmanAt(x, z, facing(x, z, P.x, P.z), { hat: false, scarf: M.knitGreen }));
    for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + 0.8; lampAt(P.x + Math.cos(a) * (P.r + 2.4), P.z + Math.sin(a) * (P.r + 2.4)); }
    // reeds frozen into the snow round the bank
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + rnd() * 0.3, r = P.r + 0.9 + rnd() * 0.5;
      const x = P.x + Math.cos(a) * r, z = P.z + Math.sin(a) * r;
      place('reeds', x, z, rnd() * 6, [0.8, 0.8], (g) => {
        for (let j = 0; j < 7; j++) {
          const h = 0.7 + rnd() * 0.6, ox = (rnd() - 0.5) * 0.6, oz = (rnd() - 0.5) * 0.6, lean = (rnd() - 0.5) * 0.25;
          cyl(g, 0.008, 0.014, h, 4, plain(0x8a7a4a), ox, 0, oz, { rz: lean, cast: false });
          if (j % 2) put(g, new THREE.CapsuleGeometry(0.025, 0.12, 2, 5), M.walnut, ox - lean * h * 0.5, h + 0.02, oz, { cast: false });
        }
      }, { collide: false, ice: true, margin: 0.1 });
    }
  }
  function addAt(g, x, y, z, ry = 0) { const k = new THREE.Group(); k.position.set(x, y, z); k.rotation.y = ry; g.add(k); return k; }

  // ---------------------------------------------------------------- Reindeer Depot
  {
    const [x0, x1, z0, z1] = ZONES.depot.rect;
    // a paddock in front of the stables, with three of the team (one with a glowing nose)
    const px0 = x0 + 4.5, px1 = x0 + 13, pz0 = z1 - 10.6, pz1 = z1 - 5.2;
    const pr = [px0, px1, pz0, pz1];
    const why = blocked(pr, { margin: 0.2 });
    if (!why) {
      const g = new THREE.Group(); scene.add(g);
      const rail = (ax, az, bx, bz) => {
        const len = Math.hypot(bx - ax, bz - az), ry = Math.atan2(bz - az, bx - ax), n = Math.max(1, Math.round(len / 2));
        for (let i = 0; i <= n; i++) { const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t; cyl(g, 0.07, 0.08, 1.15, 6, M.darkWood, x, 0, z); cyl(g, 0.09, 0.08, 0.06, 6, M.snow, x, 1.15, z, { cast: false }); W.addCyl(x, z, 0.1, 1.2); }
        for (const y of [0.45, 0.95]) put(g, tiledBox(len, 0.09, 0.05, 2.4), M.wood, (ax + bx) / 2, y, (az + bz) / 2, { ry: -ry });
        put(g, new THREE.BoxGeometry(len, 0.05, 0.08), M.snow, (ax + bx) / 2, 1.0, (az + bz) / 2, { ry: -ry, cast: false });
        W.addCollider((ax + bx) / 2, 0, (az + bz) / 2, Math.abs(bx - ax) + 0.1, 1.1, Math.abs(bz - az) + 0.1);
      };
      // three sides; the stables close the fourth, with a gate gap on the east
      rail(px0, pz0, px1, pz0); rail(px0, pz0, px0, pz1); rail(px1, pz0, px1, pz0 + 2.2);
      reindeer(g, { x: px0 + 2.4, z: pz0 + 2.2, ry: 0.4, nose: true });
      reindeer(g, { x: px0 + 5.6, z: pz0 + 3.6, ry: 2.6 });
      reindeer(g, { x: px0 + 3.2, z: pz0 + 4.4, ry: -0.3, lie: true });
      for (const [dx, dz] of [[2.4, 2.2], [5.6, 3.6], [3.2, 4.4]]) W.addCyl(px0 + dx, pz0 + dz, 0.65, 1.8);
      // a frozen water trough and a feed rack
      box(g, 1.8, 0.5, 0.6, M.wood, px1 - 2.2, 0, pz0 + 0.7, { tile: 1.2 });
      box(g, 1.6, 0.03, 0.45, mat('ice', { roughness: 0.25, metalness: 0.15, polygonOffset: true, polygonOffsetFactor: -2 }), px1 - 2.2, 0.47, pz0 + 0.7, { cast: false });
      put(g, new THREE.SphereGeometry(0.75, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), mat('straw', { roughness: 1 }), px0 + 1.0, 0, pz0 + 1.0, { s: [1, 0.6, 1] });
    } else skipped.push('paddock: ' + why);
    // the departures board for Christmas Eve
    placeSome(1, [[x0 + 6, z0 + 0.55], [x0 + 15, z0 + 0.55], [x1 - 6, z0 + 0.55]], (x, z) => place('departures', x, z, 0, [2.6, 0.2], (g) => {
      box(g, 2.6, 1.4, 0.12, M.darkWood, 0, 1.0, 0);
      plane(g, 2.4, 1.2, signMat('DEPARTURES · 24 DEC', 'Dasher 23:59 · Comet ON TIME · Rudolph DELAYED (fog)', { w: 768, h: 384, bg: '#141c2c', fg: '#ffd860', accent: '#5a8adf' }), 0, 1.7, 0.065);
      box(g, 2.7, 0.08, 0.25, M.snow, 0, 2.4, 0.05, { cast: false });
    }, { walls: true, h: 0.4, collide: false }));
    barrelsAt(x1 - 4, z0 + 4, 3);
    // crates of carrots
    placeSome(2, [[x1 - 5, z1 - 4], [x0 + 15, z0 + 4], [x1 - 9, z0 + 4]], (x, z) => place('carrots', x, z, rnd(), [1.1, 1.1], (g) => {
      crate(g, 0.9);
      for (let i = 0; i < 14; i++) put(g, new THREE.ConeGeometry(0.035, 0.24, 6), M.carrot, (rnd() - 0.5) * 0.65, 0.95, (rnd() - 0.5) * 0.65, { rx: Math.PI / 2 + (rnd() - 0.5), rz: rnd() * 6 });
    }, { h: 1 }));
    placeSome(1, [[x1 - 8, z1 - 5], [x0 + 18, z0 + 8]], (x, z) => snowmanAt(x, z, facing(x, z, (x0 + x1) / 2, (z0 + z1) / 2)));
    placeSome(2, [[x0 + 16, z1 - 3], [x1 - 3, z0 + 9], [x0 + 3, z0 + 3]], (x, z) => place('sled', x, z, rnd() * 3, [0.7, 1.5], sled, { h: 0.3 }));
  }

  // ---------------------------------------------------------------- Market Street
  {
    const [x0, x1, z0, z1] = ZONES.market.rect, cx = (x0 + x1) / 2;
    // two more stalls at the ends of the street
    for (const [x, z, rot, v] of [[x0 + 4, z1 - 4.5, Math.PI / 2, 7], [x1 - 3, z1 - 4.5, -Math.PI / 2, 8], [x0 + 4, z0 + 4, Math.PI / 2, 9], [x1 - 3, z0 + 4, -Math.PI / 2, 10]]) {
      const why = blocked(footprint(x, z, rot, 3.6, 1.8), { margin: 0.3 });
      if (why) skipped.push(`stall @${x},${z}: ${why}`); else buildStall(x, z, rot, v);
    }
    // a carousel at the far end of the street, turning slowly
    placeSome(1, [[cx + 2.6, z1 - 6.7], [cx + 3, z1 - 6.7], [cx + 2.6, z1 - 7.2]], (x, z) => {
      const g = place('carousel', x, z, 0, [6.1, 6.1], (g0) => {
        cyl(g0, 2.95, 3.05, 0.3, 32, M.red, 0, 0, 0);
        put(g0, new THREE.TorusGeometry(3.0, 0.04, 4, 40), M.gold, 0, 0.3, 0, { rx: Math.PI / 2 });
      }, { round: 3.05, h: 4 });
      if (!g) return false;
      const spin = new THREE.Group(); spin.position.set(x, 0, z); spin.userData.dynamic = true; scene.add(spin);
      cyl(spin, 2.8, 2.8, 0.1, 32, M.wood, 0, 0.3, 0);
      cyl(spin, 0.28, 0.28, 3.4, 14, M.candy, 0, 0.4, 0);
      put(spin, scaleUV(new THREE.ConeGeometry(3.2, 1.3, 16, 1), 4, 1), M.candy, 0, 4.4, 0);
      cyl(spin, 3.2, 3.2, 0.32, 16, M.red, 0, 3.6, 0, { open: true });
      put(spin, new THREE.TorusGeometry(3.2, 0.05, 4, 32), M.gold, 0, 3.6, 0, { rx: Math.PI / 2 });
      ball(spin, 0.22, M.gold, 0, 5.12, 0, 10, 8);
      const colors = [M.cream, M.blue, M.cream, M.red, M.cream, M.green];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2, r = 2.05, hx = Math.cos(a) * r, hz = Math.sin(a) * r;
        cyl(spin, 0.035, 0.035, 3.2, 6, M.gold, hx, 0.4, hz);
        const h = addAt(spin, hx, 0.62 + (i % 2) * 0.25, hz, -a); rockingHorseBody(h, colors[i]);
      }
      // the canopy's rim of lights turns with it in the eye, but a ring looks the same at any angle
      for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2; bulbs.push({ x: x + Math.cos(a) * 3.25, y: 3.45, z: z + Math.sin(a) * 3.25 }); }
      pointLight(x, 3.0, z, 0xffd090, 16, 11);
      flattenGroup(spin);
      // only the canopy throws a (turning) shadow: each moving caster is a draw in the shadow pass
      spin.traverse((o) => { if (o.isMesh) o.castShadow = o.material === M.candy; });
      updates.push((dt) => { spin.rotation.y += dt * 0.35; });
      return true;
    });
    // a hot-chestnut cart with its brazier going
    placeSome(1, [[x1 - 6, z0 + 9], [x0 + 6.5, z0 + 9], [x1 - 6, z1 - 12]], (x, z) => place('chestnuts', x, z, facing(x, z, cx, z), [2.2, 1.4], (g) => {
      box(g, 1.5, 0.7, 0.9, M.green, 0, 0.35, 0, { tile: 1 });
      for (const e of [-1, 1]) {
        put(g, new THREE.CylinderGeometry(0.4, 0.4, 0.05, 14), M.walnut, -0.3, 0.4, e * 0.5, { rx: Math.PI / 2 });
        put(g, new THREE.TorusGeometry(0.4, 0.025, 4, 14), M.iron, -0.3, 0.4, e * 0.53);
      }
      brazier(g, { y: 0.3, x: 0.2 });
      sign(addAt(g, -0.45, 0, -0.1, Math.PI / 2), 0.9, 0.35, 'HOT CHESTNUTS', '', { w: 384, h: 150, bg: '#7a0a14' }, 1.6, false);
      box(g, 0.05, 1.8, 0.05, M.darkWood, -0.45, 0, -0.1);
    }, { h: 1.2 }));
    // barrels and crates beside the stalls
    placeSome(3, [[x0 + 2, z0 + 11], [x1 - 2, z0 + 11], [x0 + 2, z1 - 11], [x1 - 2, z1 - 11]], (x, z) => barrelsAt(x, z, 2 + ((rnd() * 2) | 0)));
    placeSome(1, [[x0 + 7, z1 - 2], [x1 - 7, z1 - 2]], (x, z) => cratesAt(x, z, 0));
    // an arch of lights over the way in from the square, lights and bunting overhead
    {
      const az = z0 + 5.5, ax0 = cx - 4.6, ax1 = cx + 4.6;
      if (!blocked([ax0 - 0.3, ax0 + 0.3, az - 0.3, az + 0.3]) && !blocked([ax1 - 0.3, ax1 + 0.3, az - 0.3, az + 0.3])) {
        const g = new THREE.Group(); scene.add(g);
        for (const x of [ax0, ax1]) { cyl(g, 0.12, 0.14, 3.2, 10, M.candy, x, 0, az); ball(g, 0.18, M.gold, x, 3.3, az, 10, 8); W.addCyl(x, az, 0.15, 3.3); }
        const R = (ax1 - ax0) / 2;
        for (let i = 0; i <= 36; i++) { const a = Math.PI * i / 36; bulbs.push({ x: cx - Math.cos(a) * R, y: 3.3 + Math.sin(a) * 1.6, z: az }); }
        cord(Array.from({ length: 19 }, (_, i) => { const a = Math.PI * i / 18; return new V3(cx - Math.cos(a) * R, 3.33 + Math.sin(a) * 1.6, az); }));
      } else skipped.push('market arch');
    }
    for (const z of [z0 + 6, z0 + 11, z0 + 16]) lightString(new V3(x0 + 0.5, 4.0, z), new V3(x1 - 0.5, 4.3, z + 2), 0.9, 0.5);
    for (const z of [z0 + 8.5, z0 + 13.5]) bunting(new V3(x0 + 0.5, 4.3, z + 2), new V3(x1 - 0.5, 4.6, z), 1.0);
  }
  function rockingHorseBody(g, body) {
    // a carousel horse, mid-gallop on its pole
    rbox(g, 0.24, 0.3, 0.75, body, 0, 0.35, 0, 0.1);
    const neck = rbox(g, 0.16, 0.42, 0.18, body, 0, 0.55, 0.34, 0.06); neck.rotation.x = 0.55;
    rbox(g, 0.15, 0.16, 0.34, body, 0, 0.88, 0.5, 0.06);
    for (const e of [-1, 1]) {
      const fl = box(g, 0.06, 0.42, 0.06, body, e * 0.08, 0.0, 0.3); fl.rotation.x = -0.7;
      const bl = box(g, 0.06, 0.42, 0.06, body, e * 0.08, 0.05, -0.3); bl.rotation.x = 0.6;
    }
    box(g, 0.3, 0.05, 0.28, M.feltRed, 0, 0.66, -0.02);
    box(g, 0.05, 0.3, 0.28, M.gold, 0, 0.7, 0.32, { rx: 0.55 });
    const tail = box(g, 0.05, 0.3, 0.05, M.gold, 0, 0.35, -0.42); tail.rotation.x = -0.6;
  }

  // ---------------------------------------------------------------- Candy Cane Grove
  {
    const [x0, x1, z0, z1] = ZONES.grove.rect;
    // a gingerbread cottage, lit and smoking
    placeSome(1, [[-46, -71.5], [-45.5, -71]], (x, z) => place('cottage', x, z, 0.25, [4.8, 4.4], (g) => {
      const { rise } = gingerHouse(g, 4.2, 3.4, 2.5);
      g.updateMatrixWorld(true);
      W.emitters.push({ type: 'smoke', pos: new V3(4.2 * 0.28, 2.5 + rise + 1.1, -0.35).applyMatrix4(g.matrixWorld) });
      g.updateMatrixWorld(true);
      const p = new V3(0, 1.3, 2.6).applyMatrix4(g.matrixWorld);
      pointLight(p.x, p.y, p.z, 0xffb060, 8, 7, { flicker: 0.05 });
    }, { h: 3 }));
    placeSome(5, [[-36, -52.8], [-18.8, -53], [-50, -60], [-29, -64.5], [x0 + 3, z1 - 5], [x1 - 6, z1 - 3.5], [x1 - 3, z0 + 12], [x0 + 3, z0 + 3], [-47, -59]],
      (x, z) => place('lollipop', x, z, rnd() * 6, [1.0, 0.4], (g) => lollipop(g, 0.6 + rnd() * 0.35, 2.2 + rnd() * 0.8), { round: 0.12, h: 3.5 }));
    placeSome(4, [[-49.5, -58.5], [-18.6, -78], [-38.5, -66.5], [x0 + 6, z0 + 8], [x1 - 4, z1 - 8], [-30, -71.5]],
      (x, z, i) => place('crystals', x, z, 0, [1.4, 1.4], (g) => crystals(g, 5, [0xffb8e0, 0xb8e0ff, 0xd8c0ff][(rnd() * 3) | 0]), { round: 0.6, h: 1.2 }));
    placeSome(2, [[-29.5, -67], [x0 + 4, z0 + 12], [x1 - 5, z0 + 6], [-27, -53]], (x, z) => snowmanAt(x, z, facing(x, z, -34, -66), { scarf: M.knitGreen }));
    for (const [x, z, r, c] of [[-50, -73, 0.7, 0xff60b0], [-26, -52, 0.8, 0x30c060], [-19, -61, 0.65, 0xe02040], [-49, -69, 0.6, 0xf0c020]]) {
      place('gumdrop', x, z, 0, [r * 2, r * 2], (g) => put(g, new THREE.SphereGeometry(r, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), sugar(c), 0, 0, 0, { s: [1, 1.15, 1] }), { round: r * 0.9, h: r * 1.1 });
    }
  }

  // ---------------------------------------------------------------- Skating Rink
  {
    const [x0, x1, z0, z1] = ZONES.rink.rect, rk = W.ice[1];
    placeSome(1, [[rk.x, z0 + 3], [rk.x + 6, z0 + 3], [rk.x - 6, z0 + 3]], (x, z) => place('skate hut', x, z, 0, [3.2, 2.2], (g) => {
      box(g, 3.0, 2.4, 2.0, M.wood, 0, 0, -0.1, { tile: 2.4 });
      box(g, 2.2, 0.9, 0.06, M.darkWood, 0, 1.0, 0.93);      // the hatch, propped open
      box(g, 3.0, 0.08, 0.5, M.walnut, 0, 1.0, 1.05);
      put(g, new THREE.BoxGeometry(3.5, 0.14, 2.8), M.red, 0, 2.52, 0.1, { rx: -0.12 });
      put(g, new THREE.BoxGeometry(3.4, 0.08, 2.4), M.snow, 0, 2.63, 0.02, { rx: -0.12, cast: false });
      plane(g, 2.0, 0.6, signMat('SKATES', 'hire · 2 cookies an hour', { w: 512, h: 160, bg: '#1d3a5a' }), 0, 2.1, 0.94);
      for (let i = 0; i < 4; i++) {
        const sx = -1.1 + i * 0.6;
        rbox(g, 0.12, 0.2, 0.3, i % 2 ? M.cream : M.black, sx, 1.1, 1.05, 0.04);
        box(g, 0.02, 0.03, 0.34, M.iron, sx, 1.06, 1.05);
      }
      for (let i = 0; i < 6; i++) bulbsLocal(g, -1.5 + i * 0.6, 2.35 - (i % 2) * 0.06, 1.42);
    }, { h: 2.6 }));
    // hockey goals at either end of the ice
    for (const e of [-1, 1]) {
      const x = rk.x + e * (rk.rx - 2.2);
      place('goal', x, rk.z, e > 0 ? -Math.PI / 2 : Math.PI / 2, [1.9, 1.0], (g) => {
        for (const s of [-1, 1]) { cyl(g, 0.04, 0.04, 1.2, 6, M.red, s * 0.9, 0, 0); cyl(g, 0.03, 0.03, 0.8, 6, M.red, s * 0.9, 0, -0.4, { rx: Math.PI / 2 }).position.y = 0.04; }
        put(g, new THREE.CylinderGeometry(0.04, 0.04, 1.8, 6), M.red, 0, 1.2, 0, { rz: Math.PI / 2 });
        const net = netMat();
        plane(g, 1.8, 1.2, net, 0, 0.6, -0.8);
        for (const s of [-1, 1]) { plane(g, 0.8, 1.2, net, s * 0.9, 0.6, -0.4, Math.PI / 2); }
      }, { ice: true, h: 1.2 });
    }
    // a waddle of penguins watching the skaters
    placeSome(2, [[rk.x, z1 - 2.5], [x0 + 2.5, rk.z - 4.5], [x1 - 3.5, rk.z + 3]], (x, z) => place('penguins', x, z, 0, [1.6, 1.6], (g) => {
      penguin(g, 0, 0, facing(x, z, rk.x, rk.z)); penguin(g, 0.55, 0.35, facing(x, z, rk.x, rk.z) + 0.4, 0.8); penguin(g, -0.3, 0.55, facing(x, z, rk.x, rk.z) - 0.3, 0.55);
    }, { round: 0.7, h: 1 }));
    // tables outside the cocoa stall
    placeSome(2, [[x1 - 3.5, rk.z - 4.5], [x0 + 5.5, z1 - 3.5], [x0 + 3, z1 - 8.5]], (x, z) => place('table', x, z, rnd(), [1.9, 1.9], (g) => cafeTable(g, M.walnut, 2), { round: 0.5, h: 0.8 }));
    placeSome(1, [[x1 - 3, z0 + 10], [x0 + 3, z0 + 10]], (x, z) => snowmanAt(x, z, facing(x, z, rk.x, rk.z)));
  }
  function netMat() {
    if (netTexCache) return netTexCache;
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    x.strokeStyle = '#f4f4f4'; x.lineWidth = 2;
    for (let i = 0; i <= 64; i += 8) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 64); x.stroke(); x.beginPath(); x.moveTo(0, i); x.lineTo(64, i); x.stroke(); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2);
    netTexCache = new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 });
    return netTexCache;
  }

  // ---------------------------------------------------------------- Toy Factory
  {
    const [x0, x1, z0, z1] = ZONES.factory.rect, Z = ZONES.factory;
    // the toy train: a loop of track on a low table, running once the power's on
    placeSome(1, [[-34, -21.5], [-36, -21.5], [-23, -21.5]], (x, z) => {
      const RX = 2.9, RZ = 1.4;
      const g = place('train', x, z, 0, [7.0, 3.8], (g0) => {
        box(g0, 7.0, 0.5, 3.8, M.green, 0, 0, 0, { tile: 1 });
        box(g0, 6.8, 0.04, 3.6, M.snow, 0, 0.5, 0, { cast: false });
        for (const r of [-0.08, 0.08]) put(g0, new THREE.TorusGeometry(1, 0.012, 3, 64), M.iron, 0, 0.56, 0, { rx: Math.PI / 2, s: [RX + r, RZ + r, 1] });
        for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2; const s = box(g0, 0.05, 0.02, 0.26, M.walnut, Math.cos(a) * RX, 0.53, Math.sin(a) * RZ); s.rotation.y = Math.atan2(Math.cos(a) * RZ, Math.sin(a) * RX); }
        // a tiny village inside the loop
        fir(g0, 0.8, { x: -1.6, y: 0.52, z: 0.1 }); fir(g0, 0.6, { x: 1.5, y: 0.52, z: -0.3 }); fir(g0, 0.7, { x: 0.9, y: 0.52, z: 0.4 });
        const h = addAt(g0, -0.2, 0.52, -0.1, 0.3); h.scale.setScalar(0.18); gingerHouse(h, 4, 3.2, 2.4, { chimney: false });
      }, { h: 0.6 });
      if (!g) return false;
      const cars = [];
      const engine = new THREE.Group(); engine.userData.dynamic = true; g.add(engine); cars.push(engine);
      cyl(engine, 0.09, 0.09, 0.32, 10, M.red, 0, 0, 0, { rz: Math.PI / 2 }).position.set(0.06, 0.16, 0);
      box(engine, 0.16, 0.22, 0.18, M.red, -0.13, 0.06, 0);
      box(engine, 0.2, 0.03, 0.22, M.black, -0.13, 0.28, 0);
      cyl(engine, 0.03, 0.04, 0.12, 8, M.black, 0.16, 0.22, 0);
      for (const e of [-1, 1]) for (const xx of [-0.12, 0.08]) put(engine, new THREE.CylinderGeometry(0.05, 0.05, 0.02, 10), M.black, xx, 0.05, e * 0.08, { rx: Math.PI / 2 });
      box(engine, 0.36, 0.03, 0.2, M.gold, 0, 0.05, 0);
      for (let i = 0; i < 3; i++) {
        const c = new THREE.Group(); c.userData.dynamic = true; g.add(c); cars.push(c);
        box(c, 0.3, 0.12, 0.18, [M.blue, M.cream, M.green][i], 0, 0.05, 0);
        for (const e of [-1, 1]) for (const xx of [-0.1, 0.1]) put(c, new THREE.CylinderGeometry(0.04, 0.04, 0.02, 8), M.black, xx, 0.04, e * 0.08, { rx: Math.PI / 2 });
        parcel(c, 0.13, 0.11, 0.13, i + 1, 0, 0.17, 0);
      }
      for (const c of cars) { flattenGroup(c); c.traverse((o) => { o.castShadow = false; }); }
      let a = 0;
      const pos = (t) => [Math.cos(t) * RX, Math.sin(t) * RZ];
      const setCars = () => cars.forEach((c, i) => {
        const t = a - i * 0.14, [px, pz] = pos(t), [qx, qz] = pos(t + 0.01);
        c.position.set(px, 0.56, pz); c.rotation.y = -Math.atan2(qz - pz, qx - px);
      });
      setCars();
      updates.push((dt) => { if (!W.power) return; a += dt * 0.45; setCars(); });
      return true;
    });
    // workbenches with toys half made
    placeSome(3, [[x1 - 5, z0 + 9, Math.PI / 2], [x1 - 5, z1 - 9, Math.PI / 2], [x1 - 9, z0 + 14, 0], [-29, -42, 0], [x1 - 9, z1 - 5, 0]],
      (x, z, ry) => place('workbench', x, z, ry, [2.4, 1.0], (g) => workbench(g), { h: 1.0 }));
    // rocking horses and teddies waiting for paint
    placeSome(2, [[x1 - 3, z1 - 4], [x1 - 3.5, z0 + 4], [-40, -21], [-24, -46]], (x, z) => place('rocking horse', x, z, rnd() * 6, [1.0, 0.6], (g) => rockingHorse(g, rnd() < 0.5 ? M.walnut : M.red), { h: 1.1 }));
    placeSome(2, [[x1 - 2, z1 - 8], [-26, -17.5], [x1 - 2, z0 + 15]], (x, z) => cratesAt(x, z, rnd()));
    placeSome(2, [[-40.5, -24], [x1 - 2.5, z0 + 11], [-21, -47.5]], (x, z) => place('paint barrels', x, z, 0, [1.4, 1.4], (g) => {
      const lids = [M.red, M.green, M.blue];
      for (let i = 0; i < 3; i++) barrel(g, { x: [-0.3, 0.4, 0.05][i], z: [-0.2, -0.1, 0.45][i], lid: lids[i] });
    }, { round: 0.75, h: 0.9 }));
    // racks of wrapping paper
    placeSome(1, [[x1 - 1, z0 + 20.5, -Math.PI / 2], [x1 - 1, z1 - 3.5, -Math.PI / 2]], (x, z, ry) => place('wrap rack', x, z, ry, [2.2, 0.7], (g) => {
      for (const e of [-1, 1]) box(g, 0.08, 1.8, 0.6, M.darkWood, e * 1.05, 0, 0);
      const wraps = ['wrap_red', 'wrap_green', 'wrap_blue', 'wrap_gold', 'wrap_white'];
      for (let r = 0; r < 3; r++) for (let i = 0; i < 3; i++) put(g, new THREE.CylinderGeometry(0.08, 0.08, 2.0, 10), mat(wraps[(r * 3 + i) % 5], { roughness: 0.55 }), 0, 0.4 + r * 0.55, -0.15 + i * 0.17, { rz: Math.PI / 2 });
    }, { h: 1.8 }));
    // giant gears on the walls and a line shaft overhead, all turning once the power's on
    const gear = (x, y, z, ry, R, dir) => {
      const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; scene.add(g);
      const rot = new THREE.Group(); rot.userData.dynamic = true; g.add(rot);
      put(rot, new THREE.CylinderGeometry(R, R, 0.12, 24), M.iron, 0, 0, 0, { rx: Math.PI / 2 });
      put(rot, new THREE.CylinderGeometry(R * 0.25, R * 0.25, 0.2, 12), M.gold, 0, 0, 0.02, { rx: Math.PI / 2 });
      const n = Math.round(R * 14);
      for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; put(rot, new THREE.BoxGeometry(0.14, 0.16, 0.12), M.iron, Math.cos(a) * (R + 0.06), Math.sin(a) * (R + 0.06), 0, { rz: a }); }
      for (let i = 0; i < 4; i++) put(rot, new THREE.BoxGeometry(R * 1.5, 0.1, 0.13), M.metal, 0, 0, 0.01, { rz: i * Math.PI / 4 });
      flattenGroup(rot); rot.traverse((o) => { o.castShadow = false; });
      updates.push((dt) => { if (W.power) rot.rotation.z += dt * dir / R * 0.5; });
    };
    const wallGear = (name, x, z, ry, y, R, dir) => {
      const r = footprint(x, z, ry, R * 2 + 0.4, 0.3);
      // high on the wall: only openings and the generator sign matter
      if (DOORS.concat(WINDOWS).some((o) => rectCircle(...r, o.x, o.z) < 2.4) || WALL_ART.some(([ax, az, rr]) => rectCircle(...r, ax, az) < rr)) { skipped.push(name); return; }
      gear(x, y, z, ry, R, dir);
    };
    wallGear('gear w', x0 + 0.75, -38, Math.PI / 2, 3.9, 1.1, 1); wallGear('gear w2', x0 + 0.8, -36.2, Math.PI / 2, 2.9, 0.65, -1.7);
    wallGear('gear e', x1 - 0.5, -22.5, -Math.PI / 2, 4.0, 1.2, -1); wallGear('gear e2', x1 - 0.55, -24.6, -Math.PI / 2, 4.6, 0.7, 1.7);
    {
      const shaft = new THREE.Group(); shaft.position.set(-30, Z.ceil - 0.75, -31.8); scene.add(shaft);
      const rot = new THREE.Group(); rot.userData.dynamic = true; shaft.add(rot);
      put(rot, new THREE.CylinderGeometry(0.07, 0.07, 22, 8), M.iron, 0, 0, 0, { rz: Math.PI / 2 });
      for (const px of [-8, -1.5, 5]) put(rot, new THREE.CylinderGeometry(0.35, 0.35, 0.18, 14), M.red, px, 0, 0, { rz: Math.PI / 2 });
      for (const px of [-10, -4, 2, 8]) { box(shaft, 0.1, 0.75, 0.1, M.iron, px, 0, 0.0); }
      flattenGroup(rot);
      updates.push((dt) => { if (W.power) rot.rotation.x += dt * 3; });
    }
  }

  // ---------------------------------------------------------------- Frost Chapel
  {
    const [x0, x1, z0, z1] = ZONES.chapel.rect;
    // pews: two more rows at the back
    const cols = [];
    for (const b of W.boxes) if (!b.hard && Math.abs(b.maxX - b.minX - 3.4) < 0.01 && Math.abs(b.maxZ - b.minZ - 0.55) < 0.01 && b.minX > x0 && b.maxX < x1 && b.minZ > z0 && b.maxZ < z1) cols.push(b);
    const pxs = [...new Set(cols.map((b) => +((b.minX + b.maxX) / 2).toFixed(2)))];
    const lastZ = cols.length ? Math.max(...cols.map((b) => (b.minZ + b.maxZ) / 2)) : -25.5;
    for (const px of pxs) for (const k of [1, 2]) {
      const pz = lastZ + k * 3;
      place('pew', px, pz, Math.PI, [3.4, 0.75], (g) => pew(g), { h: 1.05 });
    }
    // a red runner up the aisle to the forge
    const ax = pxs.length === 2 ? (pxs[0] + pxs[1]) / 2 : 30;
    {
      const g = new THREE.Group(); scene.add(g);
      const run = mesh(scaleUV(new THREE.PlaneGeometry(1.7, (z1 - 1) - (z0 + 4.2)), 1, 8), mat('felt', { color: 0x9a1020, polygonOffset: true, polygonOffsetFactor: -4 }), { cast: false });
      run.rotation.x = -Math.PI / 2; run.position.set(ax, 0.02, (z0 + 4.2 + z1 - 1) / 2); g.add(run);
      for (const e of [-1, 1]) box(g, 0.07, 0.012, (z1 - 1) - (z0 + 4.2), M.gold, ax + e * 0.82, 0, run.position.z);
    }
    // a pipe organ in the corner by the door from the yard
    placeSome(1, [[x0 + 2.4, z1 - 1.6, 0], [x0 + 2.4, z0 + 9, -Math.PI / 2]], (x, z, ry) => place('organ', x, z, ry, [3.2, 1.6], (g) => {
      box(g, 3.0, 1.1, 1.2, M.walnut, 0, 0, 0.1);
      box(g, 2.6, 0.05, 0.35, M.cream, 0, 1.0, -0.6);
      box(g, 2.6, 0.04, 0.3, M.black, 0, 1.06, -0.5);
      box(g, 3.2, 2.6, 0.5, M.walnut, 0, 1.1, 0.5);
      for (let i = 0; i < 13; i++) {
        const h = 1.2 + Math.sin(i / 12 * Math.PI) * 1.4, px = -1.45 + i * 0.242;
        cyl(g, 0.08, 0.08, h, 10, M.gold, px, 3.7, 0.3);
        put(g, new THREE.ConeGeometry(0.08, 0.2, 10), M.gold, px, 3.6, 0.3, { rx: Math.PI });
      }
      box(g, 1.1, 0.06, 0.5, M.walnut, 0, 0.45, -1.0);
    }, { h: 1.5 }));
    // banners hung on the long walls and candelabra by the aisle
    const banner = (x, z, ry, col) => place('banner', x, z, ry, [1.3, 0.2], (g) => {
      cyl(g, 0.03, 0.03, 1.5, 6, M.gold, 0, 5.4, 0.05, { rz: Math.PI / 2 }).position.y = 5.4;
      put(g, new THREE.PlaneGeometry(1.1, 2.6), P(col, 'sheet'), 0, 4.05, 0.06, { cast: false });
      put(g, new THREE.OctahedronGeometry(0.22), M.gold, 0, 4.3, 0.1, { s: [1, 1.3, 0.3] });
      for (let i = 0; i < 5; i++) put(g, new THREE.ConeGeometry(0.11, 0.25, 4), M.gold, -0.44 + i * 0.22, 2.65, 0.06, { rx: Math.PI });
    }, { walls: true, collide: false, art: true, keep: false });
    const okBanner = (x, z, ry, c) => { if (DOORS.concat(WINDOWS).some((o) => Math.hypot(o.x - x, o.z - z) < 2.2)) { skipped.push('banner'); return; } banner(x, z, ry, c); };
    okBanner(x1 - 0.65, z0 + 8, -Math.PI / 2, 0x1d3a7a); okBanner(x1 - 0.65, z1 - 5, -Math.PI / 2, 0x7a1020);
    okBanner(x0 + 0.45, z0 + 11, Math.PI / 2, 0x7a1020); okBanner(x0 + 0.45, z1 - 6, Math.PI / 2, 0x1d3a7a);
    for (const [x, z] of [[ax - 1.6, z0 + 7], [ax + 1.6, z0 + 7]]) place('candelabra', x, z, 0, [0.5, 0.5], (g) => {
      lathe(g, [[0, 0], [0.22, 0], [0.18, 0.06], [0.05, 0.14], [0.04, 1.5], [0.06, 1.55], [0, 1.55]], 12, M.iron, 0, 0, 0);
      put(g, new THREE.TorusGeometry(0.22, 0.015, 4, 16), M.iron, 0, 1.55, 0, { rx: Math.PI / 2 });
      for (let i = 0; i < 5; i++) {
        const a = i / 5 * Math.PI * 2, cx = Math.cos(a) * 0.22, cz = Math.sin(a) * 0.22;
        cyl(g, 0.025, 0.025, 0.22, 6, M.cream, cx, 1.56, cz);
        ball(g, 0.018, glowMat(0xffc060), cx, 1.81, cz, 5, 4);
      }
    }, { round: 0.25, h: 1.8 });
    // a decorated fir by the door from the depot
    placeSome(1, [[x1 - 2.6, z1 - 2.6], [x0 + 2.6, z0 + 2.6]], (x, z) => firAt(x, z, 3.2, { baubles: 18, star: true, snow: false }));
  }

  // ---------------------------------------------------------------- Woodcutter's Lodge
  {
    const [x0, x1, z0, z1] = ZONES.cabin.rect;
    const fire = remap(-17, 12.9);
    // armchairs drawn up to the fire, a woodpile beside it
    for (const e of [-1, 1]) place('armchair', fire.x + e * 2.9, fire.z + 4.4, facing(fire.x + e * 2.9, fire.z + 4.4, fire.x, fire.z), [1.0, 1.0], (g) => armchair(g, e < 0 ? M.feltRed : M.feltGreen), { h: 0.9 });
    placeSome(1, [[fire.x + 4.3, z0 + 1.0, 0], [fire.x - 4.3, z0 + 1.0, 0]], (x, z, ry) => place('woodpile', x, z, ry, [2.2, 1.1], (g) => {
      const k = addAt(g, 0, 0, 0); k.scale.set(1, 0.85, 1); woodpile(k, 2.0);
    }, { walls: true, h: 1.1 }));
    // bookshelves on the east wall
    placeSome(2, [[x1 - 0.65, z0 + 5, -Math.PI / 2], [x1 - 0.65, z0 + 8, -Math.PI / 2], [x1 - 0.65, z1 - 9, -Math.PI / 2]], (x, z, ry) => place('bookshelf', x, z, ry, [2.2, 0.45], (g) => bookshelf(g, 2.2, 2.4), { walls: true, h: 2.4 }));
    // a kitchen corner: stove, a dresser of crockery, a table laid for supper
    placeSome(1, [[x1 - 1.0, z1 - 1.0], [x1 - 1.0, z1 - 1.6]], (x, z) => place('stove', x, z, Math.PI, [0.9, 0.7], (g) => stove(g), { walls: true, h: 1 }));
    placeSome(1, [[x1 - 3.6, z1 - 0.75, Math.PI], [x1 - 3.8, z1 - 0.8, Math.PI]], (x, z, ry) => place('dresser', x, z, ry, [2.4, 0.6], (g) => {
      box(g, 2.4, 0.9, 0.6, M.walnut, 0, 0, 0, { tile: 1 });
      box(g, 2.5, 0.05, 0.65, M.marble, 0, 0.9, 0);
      box(g, 2.4, 1.1, 0.25, M.walnut, 0, 1.4, -0.18);
      for (const y of [1.65, 2.05]) box(g, 2.3, 0.03, 0.25, M.walnut, 0, y, -0.15);
      for (let i = 0; i < 8; i++) { const px = -1.0 + i * 0.28; cyl(g, 0.1, 0.1, 0.02, 12, [M.cream, M.blue][i % 2], px, 1.68, -0.15, { rx: 1.3 }).position.y = 1.78; }
      for (let i = 0; i < 6; i++) lathe(g, [[0, 0], [0.06, 0], [0.07, 0.1], [0.05, 0.16], [0, 0.16]], 8, [M.red, M.green, M.gold][i % 3], -0.9 + i * 0.36, 2.08, -0.15);
      for (let i = 0; i < 3; i++) lathe(g, [[0, 0], [0.14, 0], [0.16, 0.12], [0.15, 0.18], [0, 0.18]], 10, M.iron, -0.7 + i * 0.6, 0.95, 0.05);
    }, { walls: true, h: 1 }));
    placeSome(1, [[x1 - 5, z1 - 6], [x1 - 6, z1 - 9]], (x, z) => place('supper table', x, z, 0, [2.6, 2.4], (g) => {
      box(g, 2.2, 0.06, 1.0, M.walnut, 0, 0.76, 0);
      for (const ex of [-1, 1]) for (const ez of [-1, 1]) box(g, 0.08, 0.76, 0.08, M.walnut, ex * 1.0, 0, ez * 0.42);
      box(g, 2.25, 0.01, 0.5, M.feltRed, 0, 0.825, 0);
      for (const e of [-1, 1]) for (let i = 0; i < 2; i++) {
        const sx = -0.5 + i * 1.0, sz = e * 0.85;
        box(g, 0.42, 0.04, 0.42, M.walnut, sx, 0.44, sz);
        for (const ex of [-1, 1]) for (const ez of [-1, 1]) box(g, 0.035, 0.44, 0.035, M.walnut, sx + ex * 0.18, 0, sz + ez * 0.18);
        box(g, 0.42, 0.5, 0.04, M.walnut, sx, 0.46, sz + e * 0.2);
        cyl(g, 0.11, 0.11, 0.01, 12, M.cream, sx, 0.79, e * 0.3);
      }
      lathe(g, [[0, 0], [0.12, 0], [0.13, 0.08], [0.1, 0.12], [0, 0.12]], 10, M.gold, 0, 0.79, 0);
      cyl(g, 0.03, 0.03, 0.2, 6, M.cream, 0, 0.9, 0); ball(g, 0.02, glowMat(0xffc060), 0, 1.13, 0, 5, 4);
    }, { h: 0.9 }));
    // a rocking horse and a little tree in the bunk room, a chest at the foot of the bunks
    placeSome(1, [[x0 + 9, z1 - 4], [x0 + 6, z1 - 8]], (x, z) => place('rocking horse', x, z, 0.6, [1.0, 0.6], (g) => rockingHorse(g, M.red), { h: 1.1 }));
    placeSome(1, [[x0 + 1.5, z1 - 9.5], [x0 + 12, z1 - 1.6], [x1 - 1.6, z0 + 12.5]], (x, z) => firAt(x, z, 2.4, { baubles: 14, star: true, snow: false }));
    placeSome(1, [[x0 + 4.5, z1 - 3.2], [x0 + 1.8, z1 - 3.5]], (x, z) => place('chest', x, z, 0, [1.1, 0.6], (g) => {
      rbox(g, 1.0, 0.5, 0.55, M.walnut, 0, 0, 0, 0.03);
      put(g, new THREE.CylinderGeometry(0.275, 0.275, 1.0, 12, 1, false, 0, Math.PI), M.walnut, 0, 0.5, 0, { rz: Math.PI / 2, ry: Math.PI / 2 });
      for (const e of [-1, 1]) box(g, 0.05, 0.8, 0.57, M.iron, e * 0.35, 0, 0);
    }, { h: 0.8 }));
    // skis and snowshoes against the wall by the door from the pond
    placeSome(1, [[x0 + 0.7, z1 - 11, Math.PI / 2], [x0 + 0.7, z1 - 10, Math.PI / 2]], (x, z, ry) => place('skis', x, z, ry, [1.0, 0.4], (g) => {
      for (let i = 0; i < 4; i++) { const s = box(g, 0.08, 1.9, 0.02, [M.red, M.red, M.blue, M.blue][i], -0.35 + i * 0.12 + (i > 1 ? 0.1 : 0), 0, 0.12); s.rotation.x = -0.08; }
      for (const e of [-1, 1]) { const s = put(g, new THREE.TorusGeometry(0.22, 0.02, 4, 12), M.walnut, 0.25 + e * 0.12, 1.3, 0.08, { s: [0.6, 1, 1] }); void s; }
    }, { walls: true, h: 1.9 }));
    // a rag rug in the kitchen
    const rug = mesh(new THREE.CircleGeometry(1.4, 24), mat('knit', { color: 0x2a5aa0, polygonOffset: true, polygonOffsetFactor: -4 }), { cast: false });
    rug.rotation.x = -Math.PI / 2; rug.scale.set(1.3, 1, 1); rug.position.set(x1 - 5, 0.02, z1 - 6); scene.add(rug);
  }

  // ---------------------------------------------------------------- Gingerbread Bakery
  {
    const [x0, x1, z0, z1] = ZONES.bakery.rect;
    placeSome(4, [[x0 + 4, z0 + 5], [x0 + 4, z1 - 9], [x1 - 5.5, z0 + 7], [x1 - 6, z0 + 12], [x0 + 8, z1 - 5], [x0 + 4.5, z0 + 9.5]],
      (x, z) => place('cafe table', x, z, rnd() * 6, [2.0, 2.0], (g) => cafeTable(g, M.marble, 3), { round: 0.55, h: 0.8 }));
    placeSome(2, [[x0 + 4, z0 + 0.75, 0], [x0 + 7.5, z0 + 0.75, 0], [x1 - 4.5, z0 + 0.75, 0], [x1 - 1, z0 + 9, -Math.PI / 2]],
      (x, z, ry) => place('bread rack', x, z, ry, [2.7, 0.55], (g) => breadRack(g, 2.6), { walls: true, h: 1.9 }));
    // a prize gingerbread house on a cake stand
    placeSome(1, [[x1 - 6, z1 - 10], [x1 - 7, z0 + 16], [x0 + 9, z0 + 12]], (x, z) => place('ginger display', x, z, rnd(), [1.6, 1.6], (g) => {
      cyl(g, 0.6, 0.7, 0.8, 16, M.walnut, 0, 0, 0);
      cyl(g, 0.75, 0.75, 0.05, 20, M.marble, 0, 0.8, 0);
      const h = addAt(g, 0, 0.85, 0); h.scale.setScalar(0.22); gingerHouse(h, 4, 3.2, 2.4);
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; fir(g, 0.35, { x: Math.cos(a) * 0.62, z: Math.sin(a) * 0.62, y: 0.85, snow: true }); }
    }, { round: 0.75, h: 1.3 }));
    placeSome(2, [[x1 - 2, z1 - 11], [x1 - 2.2, z0 + 4], [x0 + 2, z1 - 3]], (x, z) => barrelsAt(x, z, 3, { snow: false, lid: M.cream }));
  }

  // ---------------------------------------------------------------- Post Office
  {
    const [x0, x1, z0, z1] = ZONES.post.rect;
    placeSome(3, [[x0 + 6, -66, 0], [x1 - 6, -66, 0], [(x0 + x1) / 2 - 1, -66, Math.PI / 2], [x0 + 6, z0 + 3.5, 0]], (x, z, ry) => place('parcel trolley', x, z, ry, [1.6, 1.0], (g) => {
      box(g, 1.4, 0.06, 0.8, M.iron, 0, 0.25, 0);
      for (const ex of [-1, 1]) for (const ez of [-1, 1]) put(g, new THREE.CylinderGeometry(0.1, 0.1, 0.05, 10), M.black, ex * 0.55, 0.1, ez * 0.35, { rx: Math.PI / 2 });
      const handle = box(g, 0.05, 0.8, 0.8, M.iron, -0.7, 0.3, 0); void handle;
      for (let i = 0; i < 6; i++) { const s = 0.3 + rnd() * 0.2; parcel(g, s, s * 0.8, s, i + 7, -0.4 + (i % 3) * 0.4, 0.31 + Math.floor(i / 3) * 0.34, (rnd() - 0.5) * 0.3, rnd() * 0.3); }
    }, { h: 1 }));
  }

  // ---------------------------------------------------------------- walls: piers, windows, wreaths, banks of snow
  // Walk every stretch of wall as world.js builds them, and dress each face by the zone it looks into.
  const segments = [];
  for (const vert of [true, false]) {
    const spans = vert ? Z_LINES : X_LINES;
    for (const line of vert ? X_LINES : Z_LINES) for (let s = 0; s < spans.length - 1; s++) {
      const a = spans[s], b = spans[s + 1], mid = (a + b) / 2;
      const side = (o) => (vert ? zoneAt(line + o, mid) : zoneAt(mid, line + o));
      const zA = side(-1), zB = side(1);
      const indoor = [zA, zB].filter((k) => k && ZONES[k].indoor);
      const T = !zA || !zB ? 1.2 : 0.8;
      const H = indoor.length ? Math.max(...indoor.map((k) => ZONES[k].ceil)) : OUT_H;
      const ops = [
        ...DOORS.filter((d) => isVertical(d.x, d.z) === vert && (vert ? d.x : d.z) === line).map((d) => ({ t: vert ? d.z : d.x, w: DOOR_W })),
        ...WINDOWS.filter((w) => isVertical(w.x, w.z) === vert && (vert ? w.x : w.z) === line).map((w) => ({ t: vert ? w.z : w.x, w: WIN_W })),
      ].filter((o) => o.t > a && o.t < b);
      segments.push({ vert, line, a, b, zA, zB, T, H, ops });
    }
  }
  // a point on a wall face: along the wall, out from the face, and the turn that faces away from it
  const onFace = (S, sgn, along, out) => {
    const f = S.line + sgn * (S.T / 2 + out);
    return S.vert ? { x: f, z: along, ry: sgn > 0 ? Math.PI / 2 : -Math.PI / 2 } : { x: along, z: f, ry: sgn > 0 ? 0 : Math.PI };
  };
  const nearOpening = (S, t, pad) => S.ops.some((o) => Math.abs(o.t - t) < o.w / 2 + pad);
  // wall things: test their footprint (allowing the wall itself), add a thin collider if they stick out
  const onWall = (name, S, sgn, t, out, [w, d], fn, { collide = false, h = 1, art = true, keep = true } = {}) => {
    const p = onFace(S, sgn, t, out);
    const g = place(name, p.x, p.z, p.ry, [w, d], fn, { walls: true, collide, h, margin: 0.12, art, keep });
    // flat on the wall: their shadows would barely show (the world merge keeps this free, see merge.js)
    if (g && !collide) g.traverse((o) => { o.castShadow = false; });
    return g;
  };
  for (const S of segments) {
    const len = S.b - S.a;
    for (const sgn of [-1, 1]) {
      const k = sgn < 0 ? S.zA : S.zB, other = sgn < 0 ? S.zB : S.zA;
      if (!k) continue;                       // the outside of the village
      const Z = ZONES[k], building = !Z.indoor && other && ZONES[other].indoor;
      const n = Math.max(1, Math.round(len / (Z.indoor ? 5.5 : 6.5)));
      const step = len / n;
      const posts = [];
      for (let i = 1; i < n; i++) posts.push(S.a + step * i);
      const gaps = []; for (let i = 0; i < n; i++) gaps.push(S.a + step * (i + 0.5));
      if (!Z.indoor) {
        // outdoor face: stone piers with snow on top (on a building, piers of its own wall)
        const pierM = building ? zoneWall(other) : M.stone, ph = building ? ZONES[other].ceil : OUT_H;
        for (const t of posts) {
          if (nearOpening(S, t, 0.9)) continue;
          onWall('pier', S, sgn, t, 0.14, [0.7, 0.28], (g) => {
            box(g, 0.7, ph + (building ? 0 : 0.2), 0.28, pierM, 0, 0, 0, { tile: 2.4 });
            if (!building) { box(g, 0.86, 0.14, 0.42, M.stone, 0, OUT_H + 0.2, 0.02, { tile: 1.9 }); box(g, 0.8, 0.12, 0.38, M.snow, 0, OUT_H + 0.34, 0.02, { cast: false }); }
            else box(g, 0.76, 0.18, 0.34, M.stone, 0, 0, 0.02, { tile: 1.9 });
          }, { collide: true, h: ph, art: false });
        }
        gaps.forEach((t, i) => {
          if (building && ZONES[other].wall !== 'stone') {
            // lit, shuttered windows up on the building's wall
            if (nearOpening(S, t, 1.4)) return;
            const wy = Math.min(ZONES[other].ceil - 1.3, 3.7);
            onWall('lit window', S, sgn, t, 0.03, [1.9, 0.06], (g) => {
              plane(g, 1.1, 1.35, litMat, 0, wy, 0.0);
              box(g, 1.26, 0.08, 0.08, M.darkWood, 0, wy + 0.675, 0.02); box(g, 1.26, 0.08, 0.08, M.darkWood, 0, wy - 0.755, 0.02);
              for (const e of [-1, 1]) { box(g, 0.08, 1.35, 0.08, M.darkWood, e * 0.59, wy - 0.675, 0.02); box(g, 0.5, 1.4, 0.04, M.green, e * 0.86, wy - 0.7, 0.03); }
              box(g, 1.4, 0.07, 0.22, M.stone, 0, wy - 0.8, 0.08);
              box(g, 1.3, 0.06, 0.18, M.snow, 0, wy - 0.73, 0.08, { cast: false });
              for (let j = 0; j < 6; j++) bulbsLocal(g, -0.6 + j * 0.24, wy + 0.78 - Math.abs(Math.sin(j)) * 0.05, 0.08);
            }, { art: true, keep: false });
          } else if (!building && i % 2 === 0) {
            if (nearOpening(S, t, 1.2)) return;
            onWall('wreath', S, sgn, t, 0.08, [0.9, 0.2], (g) => { const k2 = new THREE.Group(); k2.position.y = 1.75; g.add(k2); wreath(k2, 0.95); });
          }
        });
        // banks of snow drifted against the foot of the wall
        for (let i = 0; i < n; i++) {
          if (rnd() < 0.35) continue;
          const t = S.a + step * (i + 0.2 + rnd() * 0.6), l = 2 + rnd() * 2.5;
          if (S.ops.some((o) => Math.abs(o.t - t) < o.w / 2 + l / 2 + 0.6)) continue;
          onWall('snowbank', S, sgn, t, 0.05, [l, 1.2], (g) => {
            const m = put(g, new THREE.SphereGeometry(1, 14, 5, 0, Math.PI * 2, 0, Math.PI / 2), M.snow, 0, -0.02, 0.05, { cast: false, s: [l / 2, 0.38 + rnd() * 0.2, 0.75] }); void m;
          }, { art: false });
        }
      } else {
        // indoor face: timber posts (pale stone in the chapel) and moonlit windows high up
        const stoneRoom = Z.wall === 'stone';
        for (const t of posts) {
          if (nearOpening(S, t, 0.8)) continue;
          onWall('post', S, sgn, t, 0.08, [0.32, 0.16], (g) => {
            if (stoneRoom) box(g, 0.6, Z.ceil, 0.25, M.paleStone, 0, 0, 0.05, { tile: 1.9 });
            else { box(g, 0.32, Z.ceil, 0.16, M.darkWood, 0, 0, 0, { tile: 1.5 }); box(g, 0.24, 0.5, 0.5, M.darkWood, 0, Z.ceil - 0.8, 0.15, { tile: 1.5 }); }
          }, { art: true });
        }
        const exterior = !other || !ZONES[other].indoor;
        if (exterior && !stoneRoom) gaps.forEach((t) => {
          if (nearOpening(S, t, 1.4)) return;
          const wy = Math.min(Z.ceil - 1.3, 3.7);
          onWall('night window', S, sgn, t, 0.03, [1.7, 0.06], (g) => {
            plane(g, 1.3, 1.6, nightMat, 0, wy, 0);
            box(g, 1.5, 0.1, 0.1, M.darkWood, 0, wy + 0.8, 0.03);
            for (const e of [-1, 1]) box(g, 0.1, 1.6, 0.1, M.darkWood, e * 0.7, wy - 0.8, 0.03);
            box(g, 1.6, 0.08, 0.22, M.walnut, 0, wy - 0.9, 0.08);
            // a candle on the sill
            cyl(g, 0.035, 0.035, 0.16, 8, M.cream, 0.45, wy - 0.82, 0.1);
            ball(g, 0.022, glowMat(0xffc060), 0.45, wy - 0.63, 0.1, 6, 4);
          }, { art: true, keep: false });
        });
      }
    }
  }
  // ---------------------------------------------------------------- lights strung across the ceilings indoors
  for (const k of ZONE_KEYS) {
    const Z = ZONES[k];
    if (!Z.indoor || k === 'chapel') continue;
    const [x0, x1, z0, z1] = Z.rect, y = Z.ceil - 0.45, n = Math.max(3, Math.round((z1 - z0) / 6));
    for (let i = 0; i < n; i++) {
      const za = z0 + 1 + (i / n) * (z1 - z0 - 2), zb = z0 + 1 + ((i + 1) / n) * (z1 - z0 - 2);
      lightString(new V3(x0 + 0.6, y, i % 2 ? zb : za), new V3(x1 - 0.6, y, i % 2 ? za : zb), 0.8, 0.6);
    }
  }
  // garlands with red bows looped along the chapel's long walls
  {
    const [x0, x1, z0, z1] = ZONES.chapel.rect, y = ZONES.chapel.ceil - 1.2;
    for (const x of [x0 + 0.5, x1 - 0.65]) {
      const n = 8;
      for (let i = 0; i < n; i++) {
        const za = z0 + 1 + (i / n) * (z1 - z0 - 2), zb = z0 + 1 + ((i + 1) / n) * (z1 - z0 - 2);
        const pts = sagPts(new V3(x, y, za), new V3(x, y, zb), 0.7, 10);
        garland.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.09, 5, false));
        bows.push(new V3(x, y, zb));
      }
    }
  }

  // ---------------------------------------------------------------- loose stones by the outdoor walls
  for (const k of ZONE_KEYS) {
    if (ZONES[k].indoor) continue;
    const [x0, x1, z0, z1] = ZONES[k].rect;
    for (let i = 0; i < 5; i++) {
      const side = (rnd() * 4) | 0, t = rnd();
      const x = side === 0 ? x0 + 1.2 : side === 1 ? x1 - 1.2 : x0 + 2 + t * (x1 - x0 - 4);
      const z = side === 2 ? z0 + 1.2 : side === 3 ? z1 - 1.2 : z0 + 2 + t * (z1 - z0 - 4);
      place('stones', x, z, rnd() * 6, [1.2, 1.2], (g) => {
        for (let j = 0; j < 3; j++) { const s = 0.15 + rnd() * 0.25; put(g, new THREE.DodecahedronGeometry(s, 0), M.rock, (rnd() - 0.5) * 0.8, s * 0.4, (rnd() - 0.5) * 0.8, { rx: rnd() * 3, ry: rnd() * 3 }); }
      }, { collide: false, margin: 0.2 });
    }
  }

  // ---------------------------------------------------------------- finish the strings
  if (cordGeos.length) {
    const geo = mergeTubes(cordGeos);
    pinUV(geo, PAL.uv(M.cord.hex));
    scene.add(mesh(geo, PAL.matte, { cast: false }));
  }
  if (garland.length) {
    scene.add(mesh(mergeTubes(garland), M.pine));
    const g = new THREE.Group(); scene.add(g);
    for (const p of bows) { for (const e of [-1, 1]) put(g, new THREE.ConeGeometry(0.1, 0.22, 4), M.feltRed, p.x, p.y, p.z + e * 0.11, { rx: e * Math.PI / 2, cast: false }); ball(g, 0.06, M.gold, p.x, p.y - 0.12, p.z, 6, 4, { cast: false }); }
  }
  FLAG_COLS.forEach((c, i) => {
    if (!flagPos[i].length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(flagPos[i], 3));
    geo.computeVertexNormals();
    pinUV(geo, PAL.uv(c));
    const m = mesh(geo, PAL.sheet, { cast: false });
    scene.add(m);
  });

  return { skipped, tris, update: (dt, time) => { for (const u of updates) u(dt, time); } };
}

function mergeTubes(geos) {
  let n = 0;
  const parts = geos.map((g) => { const ng = g.index ? g.toNonIndexed() : g; n += ng.attributes.position.count; return ng; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  const uv = new Float32Array(n * 2);
  for (const g of parts) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2); o += g.attributes.position.count; g.dispose(); }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}
