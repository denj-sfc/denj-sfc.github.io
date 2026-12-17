import * as THREE from 'three';
import { TX } from './textures.js';

const cache = new Map();

// options that need MeshPhysicalMaterial (lacquer, fabric sheen…)
const PHYSICAL = ['clearcoat', 'sheen', 'transmission', 'iridescence'];

// Shared textured material. name = texture name; its normal and roughness maps are
// picked up automatically. opts.normalScale may be a single number.
export function mat(name, opts = {}) {
  const key = name + JSON.stringify(opts);
  if (cache.has(key)) return cache.get(key);
  const p = { roughness: 0.85, metalness: 0, ...opts };
  const ns = typeof p.normalScale === 'number' ? p.normalScale : 1;
  delete p.normalScale;
  if (name && TX[name]) p.map = TX[name];
  if (name && TX[name + '_n']) { p.normalMap = TX[name + '_n']; p.normalScale = new THREE.Vector2(ns, ns); }
  // roughness maps average ~0.87, so the material's roughness, nudged up, sets the overall level
  if (name && TX[name + '_r']) { p.roughnessMap = TX[name + '_r']; p.roughness = Math.min(1, p.roughness * 1.15); }
  const m = PHYSICAL.some((k) => k in p) ? new THREE.MeshPhysicalMaterial(p) : new THREE.MeshStandardMaterial(p);
  m.userData.tex = name;
  cache.set(key, m);
  return m;
}
export function colorMat(color, opts = {}) {
  return mat(null, { color, ...opts });
}
export function glowMat(color, extra = {}) {
  const key = 'glow' + color + JSON.stringify(extra);
  if (cache.has(key)) return cache.get(key);
  const m = new THREE.MeshBasicMaterial({ color, toneMapped: false, ...extra });
  cache.set(key, m);
  return m;
}
export const isSharedMat = (m) => { for (const v of cache.values()) if (v === m) return true; return false; };

// Box whose UVs are scaled so the texture repeats every `tile` metres on every face.
export function tiledBox(w, h, d, tile = 2) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (!tile) return g;
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k;
    uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
  }
  return g;
}
export function scaleUV(g, su, sv = su) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return g;
}
// Box with rounded edges of radius r: catches a highlight along every edge the way
// machined and moulded parts do, where a sharp box reads as flat cardboard.
const rbCache = new Map();
export function roundedBox(w, h, d, r = Math.min(w, h, d) * 0.15, seg = 2) {
  const key = [w, h, d, r, seg].join();
  if (rbCache.has(key)) return rbCache.get(key).clone();
  const half = [w / 2, h / 2, d / 2];
  r = Math.min(r, ...half.map((v) => v * 0.999));
  const inner = half.map((v) => v - r), N = seg * 2 + 1;
  const g = new THREE.BoxGeometry(1, 1, 1, N, N, N);
  const pos = g.attributes.position, nor = g.attributes.normal, p = [0, 0, 0];
  for (let i = 0; i < pos.count; i++) {
    for (let a = 0; a < 3; a++) {
      // grid index along this axis: the outer `seg` steps each side sweep the rounded band
      const k = Math.round((pos.getComponent(i, a) + 0.5) * N), s = k <= seg ? -1 : 1;
      const t = s < 0 ? k / seg : (N - k) / seg; // 0 at the face, 1 at the start of the flat
      p[a] = s * (inner[a] + r * (1 - t));
    }
    let dx = p[0] - Math.max(-inner[0], Math.min(inner[0], p[0]));
    let dy = p[1] - Math.max(-inner[1], Math.min(inner[1], p[1]));
    let dz = p[2] - Math.max(-inner[2], Math.min(inner[2], p[2]));
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    dx /= len; dy /= len; dz /= len;
    pos.setXYZ(i, p[0] - (p[0] - Math.max(-inner[0], Math.min(inner[0], p[0]))) + dx * r,
      p[1] - (p[1] - Math.max(-inner[1], Math.min(inner[1], p[1]))) + dy * r,
      p[2] - (p[2] - Math.max(-inner[2], Math.min(inner[2], p[2]))) + dz * r);
    nor.setXYZ(i, dx, dy, dz);
  }
  g.type = 'RoundedBoxGeometry';
  rbCache.set(key, g);
  return g.clone();
}

// Box-projects UVs in metres, so a texture keeps its real size on every face of a small
// part instead of being stretched once over each face. One texture tile covers `size`
// metres (after the texture's own repeat), and its u axis (the grain of wood) runs
// along the part's longest side. Works per triangle, so the geometry is un-indexed.
export function projectUV(geo, size) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.computeBoundingBox();
  const bb = g.boundingBox, ext = [bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z];
  const long = ext.indexOf(Math.max(...ext));
  const pos = g.attributes.position, uv = new Float32Array(pos.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let t = 0; t < pos.count; t += 3) {
    a.fromBufferAttribute(pos, t); b.fromBufferAttribute(pos, t + 1); c.fromBufferAttribute(pos, t + 2);
    n.subVectors(c, b).cross(a.sub(b));
    const an = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
    const facing = an.indexOf(Math.max(...an));
    const rest = [0, 1, 2].filter((k) => k !== facing);
    const uAx = rest.includes(long) ? long : rest[0], vAx = rest.find((k) => k !== uAx);
    for (let k = 0; k < 3; k++) {
      const i = t + k;
      uv[i * 2] = pos.getComponent(i, uAx) / size;
      uv[i * 2 + 1] = pos.getComponent(i, vAx) / size;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

export function mesh(geo, material, { cast = true, recv = true } = {}) {
  const m = new THREE.Mesh(geo, material);
  m.castShadow = cast; m.receiveShadow = recv;
  return m;
}

const WRAPS = ['wrap_red', 'wrap_green', 'wrap_blue', 'wrap_gold', 'wrap_white'];
const RIBBON = { wrap_red: 0xf2c34d, wrap_green: 0xd4202f, wrap_blue: 0xe9edf5, wrap_gold: 0xa3101c, wrap_white: 0xc0182a };
export function makePresent(w = 1, h = w, d = w, kind = Math.floor(Math.random() * WRAPS.length)) {
  // kind may be any number (callers pass seeds like a negative z): wrap it into range
  const n = WRAPS.length, name = WRAPS[((Math.floor(kind) % n) + n) % n];
  const g = new THREE.Group();
  const box = mesh(roundedBox(w, h, d, Math.min(w, h, d) * 0.03), mat(name, { roughness: 0.55 }));
  box.position.y = h / 2;
  g.add(box);
  const rib = mat(null, { color: RIBBON[name], roughness: 0.35, metalness: 0.3 });
  const s = Math.min(w, d) * 0.22;
  for (const a of [0.6, -0.6]) {
    const loop = mesh(new THREE.TorusGeometry(s, s * 0.32, 8, 20), rib);
    loop.position.set(0, h + s * 0.6, 0);
    loop.rotation.set(0.3, a + Math.PI / 4, 0);
    loop.scale.set(1, 1, 0.5);
    g.add(loop);
  }
  return g;
}
