// Enemy roster: models built from primitives + procedural textures, and their AI.
import * as THREE from 'three';
import { TX } from './textures.js';
import { mat, glowMat, makePresent } from './materials.js';
import { resolveCircle, rayWorld, pointSolid, distToSegment2 } from './collide.js';
import { audio } from './audio.js';
import { SHAPE } from './effects.js';
import { zoneAt, BOUNDS } from './layout.js';
import { mergeChildren, pivotShadows } from './merge.js';

// ------------------------------------------------------------------ geometry cache
const GC = new Map();
const geo = (key, make) => { if (!GC.has(key)) GC.set(key, make()); return GC.get(key); };
const sph = (r, w = 14, h = 10) => geo(`s${r}_${w}_${h}`, () => new THREE.SphereGeometry(r, w, h));
const cyl = (a, b, h, s = 10) => geo(`c${a}_${b}_${h}_${s}`, () => new THREE.CylinderGeometry(a, b, h, s));
const box = (w, h, d) => geo(`b${w}_${h}_${d}`, () => new THREE.BoxGeometry(w, h, d));
const cone = (r, h, s = 8) => geo(`k${r}_${h}_${s}`, () => new THREE.ConeGeometry(r, h, s));
const cap = (r, l) => geo(`p${r}_${l}`, () => new THREE.CapsuleGeometry(r, l, 4, 10));
const tor = (r, t, arc = Math.PI * 2, s = 16) => geo(`t${r}_${t}_${arc}_${s}`, () => new THREE.TorusGeometry(r, t, 8, s, arc));

const M = (o, g, m, x = 0, y = 0, z = 0) => { const k = new THREE.Mesh(g, m); k.position.set(x, y, z); k.castShadow = true; o.add(k); return k; };
const pivot = (o, x, y, z) => { const p = new THREE.Group(); p.position.set(x, y, z); o.add(p); return p; };

// ------------------------------------------------------------------ models (all face +z)
function modelSnowman(kind) {
  const g = new THREE.Group(), parts = {};
  const icy = kind === 'lobber';
  const snow = mat('snow', { roughness: 0.85, color: icy ? 0xbfe0ff : 0xffffff });
  const coal = mat(null, { color: 0x141414, roughness: 0.6 });
  const eye = glowMat(icy ? 0x40c8ff : 0xff2828);
  const body = pivot(g, 0, 0, 0); parts.body = body;
  M(body, sph(0.56), snow, 0, 0.52, 0).scale.y = 0.92;
  const mid = pivot(body, 0, 1.22, 0); parts.mid = mid;
  M(mid, sph(0.42), snow);
  const head = pivot(mid, 0, 0.66, 0); parts.head = head;
  M(head, sph(0.32), snow);
  for (const s of [-1, 1]) {
    M(head, sph(0.055, 8, 6), eye, s * 0.11, 0.07, 0.27);
    const brow = M(head, box(0.15, 0.035, 0.04), coal, s * 0.11, 0.16, 0.28);
    brow.rotation.z = s * 0.5;
  }
  for (let i = 0; i < 5; i++) { const a = (i / 4 - 0.5) * 1.6; M(head, sph(0.028, 6, 4), coal, Math.sin(a) * 0.13, -0.13 + Math.abs(Math.sin(a)) * 0.04, 0.28); }
  const nose = M(head, cone(0.055, 0.32, 8), mat(null, { color: 0xff7a1a, roughness: 0.6 }), 0, 0.0, 0.42);
  nose.rotation.x = Math.PI / 2;
  for (let i = 0; i < 3; i++) M(mid, sph(0.045, 8, 6), coal, 0, 0.18 - i * 0.16, 0.41 - Math.abs(i - 1) * 0.02);
  // hat
  const hat = pivot(head, 0, 0.26, 0); hat.rotation.z = 0.18;
  if (icy) {
    M(hat, cyl(0.2, 0.26, 0.3, 12), mat('metal', { metalness: 0.6, roughness: 0.4 }), 0, 0.12, 0);
  } else {
    M(hat, cyl(0.33, 0.33, 0.04, 16), coal);
    M(hat, cyl(0.21, 0.23, 0.36, 16), coal, 0, 0.19, 0);
    M(hat, cyl(0.235, 0.235, 0.07, 16), mat(null, { color: 0xc0182a }), 0, 0.06, 0);
    M(hat, sph(0.05, 8, 6), mat(null, { color: 0x1d8a44 }), 0.2, 0.08, 0.08);
  }
  // scarf
  const scarf = M(mid, tor(0.3, 0.08, Math.PI * 2, 18), mat('knit', { color: icy ? 0x88aaff : 0xffffff }), 0, 0.4, 0);
  scarf.rotation.x = Math.PI / 2;
  M(mid, box(0.14, 0.45, 0.06), mat('knit', { color: icy ? 0x88aaff : 0xffffff }), 0.16, 0.18, 0.34).rotation.z = 0.2;
  // stick arms
  const bark = mat('bark', { color: 0x9a7a5a });
  parts.arms = [];
  for (const s of [-1, 1]) {
    const sh = pivot(mid, s * 0.36, 0.12, 0);
    const arm = M(sh, cyl(0.025, 0.04, 0.85, 5), bark, s * 0.38, 0, 0);
    arm.rotation.z = s * -1.25;
    const f1 = M(sh, cyl(0.015, 0.02, 0.22, 4), bark, s * 0.78, 0.12, 0);
    f1.rotation.z = s * -0.4;
    const f2 = M(sh, cyl(0.015, 0.02, 0.2, 4), bark, s * 0.8, 0.04, 0.06);
    f2.rotation.z = s * -1.9;
    parts.arms.push(sh);
  }
  if (icy) parts.ball = M(parts.arms[1], sph(0.16, 10, 8), snow, 0.82, 0.1, 0);
  return { g, parts };
}

function modelGinger() {
  const g = new THREE.Group(), parts = {};
  const gb = mat('ginger', { roughness: 0.9 });
  const icing = mat(null, { color: 0xffffff, roughness: 0.4 });
  const body = pivot(g, 0, 0, 0); parts.body = body;
  const torso = M(body, cap(0.27, 0.38), gb, 0, 0.98, 0); torso.scale.z = 0.55;
  const head = pivot(body, 0, 1.55, 0); parts.head = head;
  M(head, sph(0.27), gb).scale.z = 0.6;
  for (const s of [-1, 1]) {
    M(head, sph(0.05, 8, 6), icing, s * 0.09, 0.05, 0.15);
    M(head, sph(0.026, 6, 4), glowMat(0xff3040), s * 0.09, 0.05, 0.19);
    const br = M(head, box(0.12, 0.025, 0.02), icing, s * 0.09, 0.14, 0.15); br.rotation.z = s * 0.5;
  }
  const smile = M(head, tor(0.1, 0.016, Math.PI, 12), icing, 0, -0.06, 0.155);
  smile.rotation.z = 0; // frown
  ['#e0182c', '#1d9b4a', '#ffc020'].forEach((c, i) => M(body, sph(0.055, 8, 6), mat(null, { color: c, roughness: 0.3 }), 0, 1.15 - i * 0.17, 0.155));
  parts.arms = []; parts.legs = [];
  for (const s of [-1, 1]) {
    const sh = pivot(body, s * 0.3, 1.18, 0);
    const a = M(sh, cap(0.1, 0.34), gb, s * 0.12, -0.2, 0); a.rotation.z = s * 0.5;
    M(sh, tor(0.08, 0.018, Math.PI * 2, 10), icing, s * 0.24, -0.4, 0).rotation.set(Math.PI / 2, 0, s * 0.5);
    parts.arms.push(sh);
    const hip = pivot(body, s * 0.15, 0.68, 0);
    M(hip, cap(0.12, 0.36), gb, 0, -0.3, 0);
    M(hip, tor(0.1, 0.018, Math.PI * 2, 10), icing, 0, -0.5, 0).rotation.x = Math.PI / 2;
    parts.legs.push(hip);
  }
  // candy cane club
  const club = pivot(parts.arms[1], 0.3, -0.5, 0.1);
  M(club, cyl(0.04, 0.04, 0.7, 8), mat('candy', { roughness: 0.4 }), 0, 0.3, 0);
  return { g, parts };
}

function modelMimic(variant = 0) {
  const g = new THREE.Group(), parts = {};
  const body = pivot(g, 0, 0.35, 0); parts.body = body;
  const p = makePresent(0.85, 0.6, 0.85, variant);
  body.add(p);
  p.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  // move the bow to the lid
  const lid = pivot(body, 0, 0.6, -0.42); parts.lid = lid;
  const lidBox = M(lid, box(0.9, 0.16, 0.9), p.children[0].material, 0, 0.08, 0.42);
  void lidBox;
  for (let i = 1; i < p.children.length; i++) { const c = p.children[i]; c.position.y = 0.2; c.position.z = 0.42; }
  while (p.children.length > 1) lid.add(p.children[1]);
  const inner = M(body, box(0.78, 0.04, 0.78), mat(null, { color: 0x400008, roughness: 1 }), 0, 0.59, 0);
  void inner;
  const tooth = mat(null, { color: 0xffffff, roughness: 0.3 });
  for (let i = 0; i < 6; i++) {
    const t = M(body, cone(0.05, 0.16, 6), tooth, -0.34 + i * 0.136, 0.66, 0.38);
    t.rotation.x = 0;
    const t2 = M(lid, cone(0.05, 0.16, 6), tooth, -0.34 + i * 0.136, -0.06, 0.8);
    t2.rotation.x = Math.PI;
  }
  for (const s of [-1, 1]) M(body, sph(0.06, 8, 6), glowMat(0xffe040), s * 0.16, 0.62, 0.1);
  parts.legs = [];
  const legM = mat('candy');
  for (const [x, z] of [[-0.3, 0.3], [0.3, 0.3], [-0.3, -0.3], [0.3, -0.3]]) {
    const hip = pivot(body, x, 0.05, z);
    M(hip, cyl(0.04, 0.03, 0.42, 6), legM, 0, -0.2, 0);
    parts.legs.push(hip);
  }
  return { g, parts };
}

function modelNutcracker() {
  const g = new THREE.Group(), parts = {};
  const red = mat('felt', { color: 0xb3121f, roughness: 0.6 });
  const white = mat('felt', { color: 0xf4f4f4 });
  const black = mat(null, { color: 0x111111, roughness: 0.3 });
  const gold = mat('gold', { metalness: 0.8, roughness: 0.3 });
  const skin = mat(null, { color: 0xf0c8a0, roughness: 0.5 });
  const body = pivot(g, 0, 0, 0); parts.body = body;
  parts.legs = [];
  for (const s of [-1, 1]) {
    const hip = pivot(body, s * 0.17, 1.0, 0);
    M(hip, cyl(0.12, 0.11, 0.55, 10), white, 0, -0.28, 0);
    M(hip, cyl(0.13, 0.14, 0.45, 10), black, 0, -0.72, 0.02);
    parts.legs.push(hip);
  }
  M(body, cyl(0.36, 0.33, 0.85, 14), red, 0, 1.4, 0);
  M(body, cyl(0.37, 0.37, 0.1, 14), black, 0, 1.08, 0);
  M(body, box(0.14, 0.1, 0.05), gold, 0, 1.08, 0.36);
  for (let i = 0; i < 4; i++) M(body, sph(0.04, 6, 4), gold, 0, 1.25 + i * 0.13, 0.35);
  for (const s of [-1, 1]) M(body, box(0.24, 0.06, 0.24), gold, s * 0.42, 1.82, 0);
  const head = pivot(body, 0, 2.05, 0); parts.head = head;
  M(head, cyl(0.26, 0.24, 0.42, 14), skin);
  M(head, cyl(0.28, 0.27, 0.62, 14), black, 0, 0.5, 0);
  M(head, cyl(0.29, 0.29, 0.07, 14), gold, 0, 0.22, 0);
  M(head, sph(0.08, 8, 6), gold, 0, 0.62, 0.26);
  M(head, cone(0.06, 0.3, 6), mat(null, { color: 0xe02030 }), 0, 0.92, 0);
  for (const s of [-1, 1]) {
    M(head, sph(0.05, 8, 6), glowMat(0xff3030), s * 0.1, 0.06, 0.22);
    const br = M(head, box(0.13, 0.04, 0.04), black, s * 0.1, 0.13, 0.24); br.rotation.z = s * 0.4;
  }
  M(head, box(0.3, 0.08, 0.1), white, 0, -0.06, 0.24); // moustache
  M(head, box(0.34, 0.16, 0.18), white, 0, -0.17, 0.16); // beard / jaw
  M(head, sph(0.05, 8, 6), mat(null, { color: 0xe08070 }), 0, 0.0, 0.26);
  parts.arms = [];
  for (const s of [-1, 1]) {
    const sh = pivot(body, s * 0.43, 1.72, 0);
    M(sh, cyl(0.09, 0.08, 0.6, 8), red, 0, -0.3, 0);
    M(sh, sph(0.09, 8, 6), white, 0, -0.62, 0);
    parts.arms.push(sh);
  }
  // musket held across the chest, pointing forward
  const gun = pivot(body, 0.15, 1.45, 0.35); parts.gun = gun;
  M(gun, box(0.08, 0.1, 0.5), mat('walnut'), 0, 0, -0.1);
  const barrel = M(gun, cyl(0.03, 0.03, 0.9, 8), mat('metal', { metalness: 0.8, roughness: 0.3 }), 0, 0.04, 0.55);
  barrel.rotation.x = Math.PI / 2;
  parts.muzzle = pivot(gun, 0, 0.04, 1.0);
  parts.arms[0].rotation.x = -1.1; parts.arms[1].rotation.x = -1.2;
  return { g, parts };
}

function modelReindeer() {
  const g = new THREE.Group(), parts = {};
  const fur = mat('fur', { color: 0xc08050, roughness: 1 });
  const light = mat('fur', { color: 0xe8dcc8, roughness: 1 });
  const dark = mat(null, { color: 0x2a1a10 });
  const antler = mat('bark', { color: 0xd8c8a8 });
  const body = pivot(g, 0, 0, 0); parts.body = body;
  const torso = M(body, cap(0.42, 0.9), fur, 0, 1.25, 0); torso.rotation.x = Math.PI / 2;
  M(body, sph(0.36), light, 0, 1.12, 0.15).scale.set(0.9, 0.7, 1.2);
  const neck = pivot(body, 0, 1.45, 0.65); parts.neck = neck;
  const nk = M(neck, cap(0.2, 0.45), fur, 0, 0.25, 0.1); nk.rotation.x = 0.6;
  const head = pivot(neck, 0, 0.58, 0.35); parts.head = head;
  M(head, sph(0.24), fur).scale.set(0.9, 0.85, 1.3);
  M(head, sph(0.15), light, 0, -0.08, 0.27).scale.set(1, 0.8, 1.1);
  M(head, sph(0.065, 8, 6), dark, 0, -0.04, 0.42);
  for (const s of [-1, 1]) {
    M(head, sph(0.05, 8, 6), glowMat(0x66ff44), s * 0.13, 0.08, 0.2);
    const ear = M(head, cone(0.07, 0.2, 6), fur, s * 0.2, 0.17, -0.05); ear.rotation.z = -s * 1.1;
    // branching antlers
    const a = pivot(head, s * 0.1, 0.2, -0.05);
    const m1 = M(a, cyl(0.03, 0.045, 0.6, 6), antler, s * 0.12, 0.25, 0); m1.rotation.z = -s * 0.5;
    const m2 = M(a, cyl(0.025, 0.03, 0.4, 6), antler, s * 0.32, 0.55, 0.06); m2.rotation.z = -s * 0.2;
    const t1 = M(a, cyl(0.02, 0.025, 0.25, 5), antler, s * 0.18, 0.45, 0.12); t1.rotation.set(0.6, 0, s * 0.3);
    const t2 = M(a, cyl(0.02, 0.025, 0.25, 5), antler, s * 0.42, 0.72, 0.0); t2.rotation.z = -s * 0.9;
  }
  parts.legs = [];
  for (const [x, z] of [[-0.25, 0.5], [0.25, 0.5], [-0.25, -0.5], [0.25, -0.5]]) {
    const hip = pivot(body, x, 1.05, z);
    M(hip, cyl(0.08, 0.06, 0.9, 7), fur, 0, -0.45, 0);
    M(hip, cyl(0.07, 0.08, 0.12, 7), dark, 0, -0.95, 0);
    parts.legs.push(hip);
  }
  M(body, sph(0.12, 8, 6), light, 0, 1.4, -0.8);
  // harness with sleigh bells
  const harness = M(body, tor(0.44, 0.04, Math.PI * 2, 18), mat(null, { color: 0x7a1010 }), 0, 1.25, 0.3);
  void harness;
  for (let i = 0; i < 5; i++) { const a = (i / 4 - 0.5) * 2.2; M(body, sph(0.06, 8, 6), mat('gold', { metalness: 0.9, roughness: 0.2 }), Math.sin(a) * 0.46, 1.25 - Math.cos(a) * 0.46, 0.32); }
  return { g, parts };
}

function modelYeti() {
  const g = new THREE.Group(), parts = {};
  const fur = mat('fur', { color: 0xe8f4ff, roughness: 1 });
  const face = mat(null, { color: 0x4a6d8c, roughness: 0.8 });
  const horn = mat(null, { color: 0xddd0b0, roughness: 0.6 });
  const body = pivot(g, 0, 0, 0); parts.body = body;
  M(body, sph(0.95, 18, 14), fur, 0, 1.55, 0).scale.set(1.05, 1.15, 0.85);
  M(body, sph(0.6, 14, 10), face, 0, 1.4, 0.45).scale.set(1, 1.1, 0.5);
  const head = pivot(body, 0, 2.75, 0.15); parts.head = head;
  M(head, sph(0.55, 16, 12), fur);
  M(head, sph(0.38, 14, 10), face, 0, -0.05, 0.28).scale.set(1, 0.9, 0.6);
  for (const s of [-1, 1]) {
    M(head, sph(0.08, 8, 6), glowMat(0x66e0ff), s * 0.15, 0.08, 0.5);
    const h = M(head, cone(0.12, 0.55, 8), horn, s * 0.4, 0.42, 0); h.rotation.z = -s * 0.55;
    for (let i = 0; i < 2; i++) { const t = M(head, cone(0.04, 0.14, 5), horn, s * (0.06 + i * 0.08), -0.22, 0.5); t.rotation.x = Math.PI; }
  }
  parts.arms = []; parts.legs = [];
  for (const s of [-1, 1]) {
    const sh = pivot(body, s * 1.0, 2.1, 0.1);
    M(sh, cap(0.3, 1.0), fur, s * 0.1, -0.6, 0);
    M(sh, sph(0.34, 10, 8), face, s * 0.12, -1.35, 0.05);
    for (let i = 0; i < 3; i++) { const c = M(sh, cone(0.05, 0.22, 5), horn, s * 0.12 + (i - 1) * 0.12, -1.6, 0.18); c.rotation.x = Math.PI * 0.85; }
    parts.arms.push(sh);
    const hip = pivot(body, s * 0.45, 0.85, 0);
    M(hip, cap(0.33, 0.45), fur, 0, -0.4, 0);
    M(hip, sph(0.32, 10, 8), face, 0, -0.78, 0.12).scale.set(1, 0.5, 1.3);
    parts.legs.push(hip);
  }
  // ice boulder shown when winding up a throw
  const boulder = M(body, geo('boulder', () => new THREE.DodecahedronGeometry(0.7, 0)), mat('ice', { roughness: 0.2, flatShading: true }), 0, 3.9, 0.3);
  boulder.visible = false; parts.boulder = boulder;
  return { g, parts };
}

function modelKrampus() {
  const g = new THREE.Group(), parts = {};
  const fur = mat('fur', { color: 0x7a5a48, roughness: 1 });
  const skin = mat(null, { color: 0xa02a20, roughness: 0.6, emissive: 0x300000 });
  const horn = mat(null, { color: 0x4a3a2a, roughness: 0.45 });
  const metal = mat('metal', { metalness: 0.9, roughness: 0.35, color: 0x888888 });
  const body = pivot(g, 0, 0, 0); parts.body = body;
  M(body, sph(0.75, 16, 12), fur, 0, 1.8, 0).scale.set(1, 1.3, 0.8);
  const head = pivot(body, 0, 2.85, 0.15); parts.head = head;
  M(head, sph(0.36, 14, 10), fur);
  M(head, sph(0.27, 12, 8), skin, 0, -0.06, 0.2).scale.set(0.9, 1.1, 0.8);
  for (const s of [-1, 1]) {
    M(head, sph(0.06, 8, 6), glowMat(0xffd020), s * 0.11, 0.04, 0.4);
    const h1 = M(head, tor(0.35, 0.07, Math.PI * 1.1, 12), horn, s * 0.38, 0.38, -0.1);
    h1.rotation.set(0, s * Math.PI / 2, s > 0 ? 0.4 : Math.PI - 0.4);
    const ear = M(head, cone(0.08, 0.3, 6), fur, s * 0.33, 0.05, 0); ear.rotation.z = -s * 1.4;
  }
  const tongue = M(head, box(0.1, 0.5, 0.03), mat(null, { color: 0xd02040, roughness: 0.4 }), 0, -0.45, 0.4);
  tongue.rotation.x = -0.25; parts.tongue = tongue;
  parts.arms = []; parts.legs = [];
  for (const s of [-1, 1]) {
    const sh = pivot(body, s * 0.75, 2.35, 0);
    M(sh, cap(0.17, 0.85), fur, 0, -0.55, 0);
    for (let i = 0; i < 3; i++) { const c = M(sh, cone(0.035, 0.22, 5), horn, (i - 1) * 0.07, -1.15, 0.05); c.rotation.x = Math.PI; }
    parts.arms.push(sh);
    const hip = pivot(body, s * 0.3, 1.1, 0);
    const th = M(hip, cap(0.2, 0.4), fur, 0, -0.25, 0.1); th.rotation.x = -0.5;
    const sh2 = M(hip, cap(0.13, 0.4), fur, 0, -0.7, 0.05); sh2.rotation.x = 0.5;
    M(hip, cyl(0.13, 0.15, 0.15, 8), horn, 0, -1.02, 0.12);
    parts.legs.push(hip);
  }
  // chains draped across the body
  for (let i = 0; i < 9; i++) {
    const t = i / 8, link = M(body, tor(0.07, 0.02, Math.PI * 2, 8), metal, -0.6 + t * 1.2, 2.3 - t * 0.9, 0.55 - Math.abs(t - 0.5) * 0.2);
    link.rotation.set(i % 2 ? Math.PI / 2 : 0, 0.6, 0.8);
  }
  // birch switch
  const sw = pivot(parts.arms[1], 0, -1.1, 0.1);
  for (let i = 0; i < 6; i++) { const r = M(sw, cyl(0.012, 0.018, 1.0, 4), mat('bark', { color: 0xddd2c0 }), (Math.random() - 0.5) * 0.08, 0.3, (Math.random() - 0.5) * 0.08); r.rotation.set((Math.random() - 0.5) * 0.4, 0, (Math.random() - 0.5) * 0.4); }
  return { g, parts };
}

// the quest's final boss: Krampus's frame, frozen through
function modelWraith() {
  const m = modelKrampus();
  const ice = new THREE.Color(0xcfeaff);
  // one frosted copy per material, so parts that shared one still merge
  const done = new Map();
  m.g.traverse((o) => {
    if (!o.isMesh) return;
    if (done.has(o.material)) { o.material = done.get(o.material); return; }
    const c = o.material.clone();
    done.set(o.material, c);
    if (c.isMeshBasicMaterial) c.color.setHex(0x8af0ff);
    else {
      c.color.lerp(ice, 0.7);
      if (c.emissive) { c.emissive.setHex(0x2a6a9a); c.emissiveIntensity = 0.45; }
      c.roughness = Math.min(c.roughness ?? 0.5, 0.35);
    }
    o.material = c;
  });
  return m;
}

// ------------------------------------------------------------------ roster
export const TYPES = {
  frostling: { name: 'Frostling', hp: 60, speed: 3.4, radius: 0.55, dmg: 12, reach: 1.25, atkTime: 0.45, atkCd: 1.0, cookies: 60, score: 100, unlock: 1, cost: 1, weight: 10, model: () => modelSnowman('melee'), height: 2.4, gib: 0xf2f6ff, voice: 'growl', hits: [[0.52, 0.55], [1.22, 0.42], [1.88, 0.32, 1]] },
  ginger: { name: 'Gingerbread Raider', hp: 38, speed: 6.4, radius: 0.42, dmg: 8, reach: 1.1, atkTime: 0.3, atkCd: 0.7, cookies: 70, score: 120, unlock: 2, cost: 1, weight: 8, model: modelGinger, height: 1.9, gib: 0xa8642c, voice: 'squeak', hits: [[0.45, 0.34], [1.0, 0.38], [1.55, 0.28, 1]] },
  lobber: { name: 'Snowball Lobber', hp: 90, speed: 2.6, radius: 0.6, dmg: 12, reach: 1.25, atkTime: 0.5, atkCd: 1.2, cookies: 80, score: 180, unlock: 3, cost: 2, weight: 5, model: () => modelSnowman('lobber'), scale: 1.15, height: 2.7, gib: 0xcfe6ff, voice: 'growl', ranged: true, hits: [[0.52, 0.55], [1.22, 0.42], [1.88, 0.32, 1]] },
  mimic: { name: 'Present Mimic', hp: 30, speed: 7.4, radius: 0.5, dmg: 34, reach: 1.6, cookies: 70, score: 150, unlock: 4, cost: 1.5, weight: 5, model: modelMimic, height: 1.2, gib: 0xff4050, voice: 'tick', hits: [[0.65, 0.55, 0]] },
  nutcracker: { name: 'Nutcracker Soldier', hp: 200, speed: 2.3, radius: 0.5, dmg: 18, reach: 1.3, atkTime: 0.5, atkCd: 1.2, cookies: 110, score: 300, unlock: 6, cost: 3, weight: 4, model: modelNutcracker, height: 3.2, gib: 0xc0182a, voice: 'growl', hits: [[0.55, 0.32], [1.4, 0.42], [2.12, 0.3, 1]] },
  reindeer: { name: 'Feral Reindeer', hp: 170, speed: 4.6, radius: 0.7, dmg: 26, reach: 1.5, atkTime: 0.35, atkCd: 1.0, cookies: 100, score: 280, unlock: 7, cost: 3, weight: 3, model: modelReindeer, height: 2.6, gib: 0x8a5a36, voice: 'snort', hits: [[1.25, 0.55], [1.25, 0.5, 0, 0.55], [1.25, 0.5, 0, -0.55], [2.05, 0.3, 1, 0.9]] },
  yeti: { name: 'The Abominable', hp: 2400, speed: 3.1, radius: 1.25, dmg: 30, reach: 2.6, atkTime: 0.6, atkCd: 1.4, cookies: 1000, score: 5000, boss: true, model: modelYeti, height: 4.2, gib: 0xe8f4ff, voice: 'roar', hits: [[0.6, 0.7], [1.6, 1.0], [2.75, 0.55, 1]] },
  wraith: { name: 'The Frost Wraith', hp: 4000, speed: 4.6, radius: 1.0, dmg: 26, reach: 2.6, atkTime: 0.45, atkCd: 1.0, cookies: 3000, score: 20000, boss: true, quest: true, model: modelWraith, scale: 1.3, height: 3.8, gib: 0xbfe8ff, voice: 'laugh', hits: [[0.8, 0.5], [1.8, 0.85], [2.85, 0.4, 1]] },
  krampus: { name: 'Krampus', hp: 3000, speed: 5.0, radius: 0.85, dmg: 22, reach: 2.2, atkTime: 0.45, atkCd: 1.0, cookies: 1500, score: 8000, boss: true, model: modelKrampus, height: 3.8, gib: 0x3a2a22, voice: 'laugh', hits: [[0.8, 0.5], [1.8, 0.85], [2.85, 0.4, 1]] },
};

// Each enemy type is built once, merged per animated pivot, then cloned per spawn.
const TEMPLATES = new Map();
function instantiate(typeKey) {
  const variant = typeKey === 'mimic' ? (Math.random() * 5) | 0 : 0;
  const key = typeKey + variant;
  let t = TEMPLATES.get(key);
  if (!t) {
    const { g, parts } = TYPES[typeKey].model(variant);
    const keep = new Set();
    const collect = (v) => { if (v?.isObject3D) { if (v.isMesh) keep.add(v); } else if (Array.isArray(v)) v.forEach(collect); };
    Object.values(parts).forEach(collect);
    mergeChildren(g, keep);
    pivotShadows(g, keep);
    const order = [];
    g.traverse((o) => order.push(o));
    t = { g, parts, order };
    TEMPLATES.set(key, t);
  }
  const clone = t.g.clone(true);
  const corder = [];
  clone.traverse((o) => corder.push(o));
  const map = new Map(t.order.map((o, i) => [o, corder[i]]));
  const mapV = (v) => (v?.isObject3D ? map.get(v) : Array.isArray(v) ? v.map(mapV) : v);
  const parts = {};
  for (const k in t.parts) parts[k] = mapV(t.parts[k]);
  return { g: clone, parts };
}

const tmpV = new THREE.Vector3(), tmpN = { x: 0, z: 0 }, tmpD = { x: 0, z: 0 };
let uid = 0;

// network encoding of states and status flags
export const TYPE_KEYS = Object.keys(TYPES);
export const STATES = ['move', 'attack', 'windup', 'fuse', 'aim', 'charge', 'stunned', 'slam', 'throw', 'vanish', 'lash', 'tear'];
const F_ELITE = 1, F_FROZEN = 2, F_SLOW = 4, F_STUN = 8, F_BURN = 16, F_ENRAGED = 32;
const r2 = (v) => Math.round(v * 100) / 100;

// ---- marking the last few enemies of a wave
// An x-ray shell drawn only where the world hides the enemy (depth test reversed), brightest at
// its silhouette. It draws after the world but before the enemies themselves (render order), so
// an enemy never shows through its own body, only through walls.
export const XRAY = {
  t: { value: 0 },
  mat: null, mark: null,
};
function xrayMat() {
  if (!XRAY.mat) XRAY.mat = new THREE.ShaderMaterial({
    uniforms: { t: XRAY.t, color: { value: new THREE.Color(0xffb030) } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float t; uniform vec3 color; varying vec3 vN; varying vec3 vV;
      void main() { float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); float rim = 0.12 + 0.88 * f * f;
        gl_FragColor = vec4(color * rim * (0.75 + 0.25 * sin(t * 5.0)), 1.0); }`,
    blending: THREE.AdditiveBlending, depthFunc: THREE.GreaterDepth, depthWrite: false, transparent: false, fog: false, toneMapped: false,
  });
  return XRAY.mat;
}
// a gold chevron over the head, the same size on screen at any distance and seen through walls
function markMat() {
  if (!XRAY.mark) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d');
    x.translate(32, 32);
    x.beginPath(); x.moveTo(-20, -16); x.lineTo(20, -16); x.lineTo(0, 16); x.closePath();
    x.lineJoin = 'round'; x.lineWidth = 7; x.strokeStyle = 'rgba(40, 20, 0, 0.85)'; x.stroke();
    x.fillStyle = '#ffc840'; x.fill();
    x.lineWidth = 2.5; x.strokeStyle = '#fff4c0'; x.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    XRAY.mark = new THREE.SpriteMaterial({ map: t, sizeAttenuation: false, depthTest: false, depthWrite: false, transparent: true, toneMapped: false, fog: false });
  }
  return XRAY.mark;
}

export class Enemy {
  // puppet: a client-side copy driven by the host's snapshots (no AI, no authority)
  constructor(game, typeKey, pos, { elite = false, hpMul = 1, dmgMul = 1, puppet = false, id = 0 } = {}) {
    this.game = game; this.key = typeKey; this.T = TYPES[typeKey]; this.id = id || ++uid;
    this.puppet = puppet;
    const T = this.T;
    this.elite = elite;
    this.scale = (T.scale || 1) * (elite ? 1.12 : 1);
    this.maxHp = this.hp = T.hp * hpMul * (elite ? 2.2 : 1);
    this.dmgMul = dmgMul * (elite ? 1.25 : 1);
    this.speed = T.speed * (elite ? 1.1 : 1) * (0.92 + Math.random() * 0.16);
    this.radius = T.radius * this.scale;
    this.pos = pos.clone(); this.pos.y = 0;
    this.vel = new THREE.Vector3();
    this.knock = new THREE.Vector3();
    this.yaw = Math.atan2(-pos.x, -pos.z);
    this.state = 'move'; this.stateT = 0; this.cd = 1 + Math.random(); this.cd2 = 2 + Math.random() * 2; this.cd3 = 6;
    this.walk = Math.random() * 10; this.flashT = 0; this.slowT = 0; this.frozenT = 0; this.stunT = 0; this.burnT = 0; this.burnDps = 0; this.burnBy = 0;
    this.losT = 0; this.hasLos = false; this.stuckT = 0; this.lastPos = this.pos.clone(); this.ghostT = 0;
    this.zig = Math.random() * 10; this.dead = false; this.age = 0;
    this.voiceT = 2 + Math.random() * 6;
    this.tgt = null; this.tgtT = 0;
    this.winT = 0; this.atWin = null; this.tearT = 1;
    if (puppet) { this.net = { x: this.pos.x, z: this.pos.z, yaw: this.yaw, aim: null }; this.cd = 0; }

    this.root = new THREE.Group();
    this.root.position.copy(this.pos);
    const { g, parts } = instantiate(typeKey);
    this.model = g; this.parts = parts;
    g.scale.setScalar(this.scale);
    g.rotation.y = this.yaw;
    this.root.add(g);
    // per-enemy material copies so hit flashes don't affect everyone
    this.mats = [];
    const seen = new Map();
    g.traverse((o) => {
      if (!o.isMesh || o.userData.shadowOnly) return;
      if (!seen.has(o.material)) {
        const c = o.material.clone();
        seen.set(o.material, c);
        this.mats.push({ m: c, base: c.emissive ? c.emissive.clone() : null, bi: c.emissiveIntensity ?? 1 });
      }
      o.material = seen.get(o.material);
    });
    if (elite) {
      const star = new THREE.Mesh(geo('estar', () => new THREE.OctahedronGeometry(0.2, 0)), glowMat(0xffd040));
      star.position.y = T.height * this.scale + 0.3;
      this.root.add(star);
      this.eliteStar = star;
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.glow, color: 0xffc030, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8 }));
      halo.scale.setScalar(1.1);
      star.add(halo);
    }
    // health bar (shown once damaged)
    if (!T.boss) {
      const bar = new THREE.Group();
      const bg = new THREE.Mesh(geo('barbg', () => new THREE.PlaneGeometry(1.06, 0.13)), new THREE.MeshBasicMaterial({ color: 0x101010, depthTest: false, transparent: true, opacity: 0.7 }));
      const fgG = geo('barfg', () => { const q = new THREE.PlaneGeometry(1, 0.08); q.translate(0.5, 0, 0.001); return q; });
      const fg = new THREE.Mesh(fgG, new THREE.MeshBasicMaterial({ color: 0x40e060, depthTest: false, transparent: true }));
      fg.position.x = -0.5;
      bg.renderOrder = 10; fg.renderOrder = 11;
      bar.add(bg, fg);
      bar.position.y = T.height * this.scale + (elite ? 0.7 : 0.25);
      bar.visible = false;
      this.root.add(bar);
      this.bar = bar; this.barFg = fg;
    }
    if (typeKey === 'nutcracker') {
      const laser = new THREE.Mesh(game.fx.tracerGeo, new THREE.MeshBasicMaterial({ color: 0xff2020, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      laser.visible = false; laser.frustumCulled = false;
      game.scene.add(laser);
      this.laser = laser;
      this.aimPt = new THREE.Vector3();
    }
    game.scene.add(this.root);
    // hit spheres in model space: [y, r, head?, zOffset]
    this.hits = T.hits.map(([y, r, head = 0, z = 0]) => ({ y: y * this.scale, r: r * this.scale, head: !!head, z: z * this.scale }));
  }

  // Where the model stands: on its position, lifted over a window sill while climbing in.
  place() {
    this.root.position.copy(this.pos);
    if (!this.T.boss && this.game.map) this.root.position.y += this.game.map.sillLift(this.pos);
  }
  get center() { return tmpV.set(this.pos.x, this.pos.y + this.T.height * this.scale * 0.45, this.pos.z); }

  hitSphereWorld(h, out) {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    return out.set(this.pos.x + s * h.z, this.pos.y + h.y, this.pos.z + c * h.z);
  }

  // Effects that every player should see go through here: they run locally and,
  // on the host, are forwarded to the other players' puppets of this enemy.
  emit(name, d = null) {
    EFX[name]?.(this, d);
    if (this.game.isHost) this.game.mp.event(['efx', this.id, name, d]);
  }

  ignite(dps, time, by = 0) {
    if (this.puppet) { this.game.mp.event(['ign', this.id, r2(dps), time]); this.burnT = Math.max(this.burnT, time); return; }
    this.burnDps = Math.max(this.burnT > 0 ? this.burnDps : 0, dps);
    this.burnT = Math.max(this.burnT, time);
    this.burnBy = by;
  }
  freeze(t) {
    if (this.puppet) this.game.mp.event(['frz', this.id, t]);
    this.frozenT = Math.max(this.frozenT, t);
  }

  hurt(amount, info = {}) {
    if (this.dead) return 0;
    // the Frost Wraith behind its ice shield: nothing gets through
    if (this.key === 'wraith' && this.game.quest?.shieldUp) {
      if (Math.random() < 0.3) this.game.fx.sparkle((info.point || this.center).clone(), 0x9adfff, 3, 2, 0.2);
      return 0;
    }
    // raw = already scaled by the attacking player's own bonuses (a remote player's hit)
    if (!info.raw) {
      if (info.weapon && info.weapon !== 'mimic') amount *= this.game.perkDamageMul(this);
      if (this.stunT > 0) amount *= 1.5;
      // Naughty List power-up: anything that isn't a boss goes down in one hit
      if (this.game.powers.naughty > 0 && !this.T.boss && info.weapon && info.weapon !== 'mimic') amount = Math.max(amount, this.hp + 1);
    }
    this.hp -= amount;
    this.flashT = 0.1;
    if (info.knock && !this.T.boss && !this.puppet) {
      const k = info.knock / (this.key === 'reindeer' ? 2.5 : this.key === 'nutcracker' ? 2 : 1);
      this.knock.x += info.dir.x * k; this.knock.z += info.dir.z * k;
    }
    if (info.chill) this.slowT = Math.max(this.slowT, info.chill);
    this.updateBar();
    if (this.puppet) { this.game.mp.hit(this, amount, info); return amount; }
    if (this.hp <= 0) { this.die(info); }
    return amount;
  }

  updateBar() {
    if (!this.bar) return;
    this.bar.visible = this.hp < this.maxHp;
    const f = Math.max(0, this.hp / this.maxHp);
    this.barFg.scale.x = Math.max(0.001, f);
    this.barFg.material.color.setHSL(f * 0.33, 0.85, 0.5);
  }

  die(info = {}) {
    if (this.dead) return;
    this.dead = true;
    const g = this.game;
    const origin = info.point ? info.point.clone().addScaledVector(info.dir || tmpV.set(0, 0, 0), -0.8) : null;
    g.fx.shatter(this.model, this.T.boss ? 9 : 6, origin);
    const c = this.center.clone();
    g.fx.burst(c, { count: this.T.boss ? 60 : 22, color: this.T.gib, speed: 6, size: 0.2, life: 0.9 });
    g.fx.puff(c, 0xffffff, this.T.boss ? 20 : 6, this.T.boss ? 3 : 1.2);
    if (this.elite) g.fx.sparkle(c, 0xffd040, 20, 6, 0.5);
    audio.play(this.key === 'ginger' ? 'crunch' : 'kill', { pos: this.pos, pitch: this.T.boss ? 0.5 : 0.9 + Math.random() * 0.2 });
    if (!this.puppet) {
      if (this.key === 'mimic') this.explode(true);
      g.onEnemyKilled(this, info);
    }
    this.dispose();
  }

  // the last few enemies of a wave glow through walls and wear a marker
  setHighlight(on) {
    if (on === !!this.hl) return;
    if (on) {
      const list = [];
      this.model.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && !o.userData.shadowOnly && !o.userData.overlay && o.geometry.attributes.normal) list.push(o); });
      this.hl = list.map((o) => {
        const x = new THREE.Mesh(o.geometry, xrayMat());
        x.userData.overlay = true; x.renderOrder = 1; x.frustumCulled = o.frustumCulled;
        o.renderOrder = 2;
        o.add(x);
        return x;
      });
      const m = new THREE.Sprite(markMat());
      m.scale.set(0.034, 0.034, 1);
      m.renderOrder = 12;
      this.root.add(m);
      this.hlMark = m;
    } else {
      for (const x of this.hl) x.parent?.remove(x);
      this.hl = null;
      this.root.remove(this.hlMark); this.hlMark = null;
    }
  }

  // remove without a death animation (e.g. a mimic that blew itself up)
  vanish() { this.dead = true; this.dispose(); }

  dispose() {
    this.game.scene.remove(this.root);
    if (this.laser) { this.game.scene.remove(this.laser); this.laser.material.dispose(); }
    if (this.bar) { this.bar.children.forEach((m) => m.material.dispose()); }
    if (this.ring) { this.ring.life = 0; this.ring = null; }
  }

  explode(fromDeath = false) {
    const g = this.game;
    const p = this.center.clone();
    g.explode(p, 3.6, this.T.dmg * this.dmgMul, 'enemy', { enemyDmg: 90, selfId: this.id, fromDeath });
    if (!fromDeath) { this.dead = true; this.dispose(); g.onEnemyKilled(this, { silent: true, noReward: true }); }
  }

  // ------------------------------------------------------------ network (host side)
  snapshot() {
    const f = (this.elite ? F_ELITE : 0) | (this.frozenT > 0 ? F_FROZEN : 0) | (this.slowT > 0 ? F_SLOW : 0) | (this.stunT > 0 ? F_STUN : 0) | (this.burnT > 0 ? F_BURN : 0) | (this.enraged ? F_ENRAGED : 0);
    const s = [this.id, TYPE_KEYS.indexOf(this.key), r2(this.pos.x), r2(this.pos.z), r2(this.yaw), Math.ceil(this.hp), Math.ceil(this.maxHp), STATES.indexOf(this.state), r2(Math.max(0, this.stateT)), f];
    if (this.state === 'aim' && this.aimPt) s.push([r2(this.aimPt.x), r2(this.aimPt.y), r2(this.aimPt.z)]);
    return s;
  }

  // ------------------------------------------------------------ network (client side)
  applyNet(s) {
    const n = this.net;
    n.x = s[2]; n.z = s[3]; n.yaw = s[4];
    // keep our own predicted damage unless the host reports less health
    this.hp = Math.min(this.hp, s[5]);
    if (s[5] > this.hp + 1 || this.maxHp !== s[6]) this.hp = s[5];
    this.maxHp = s[6];
    const st = STATES[s[7]] || 'move';
    if (st !== this.state) { this.state = st; this.stateT = s[8]; }
    else if (Math.abs(this.stateT - s[8]) > 0.2) this.stateT = s[8];
    const f = s[9];
    this.frozenT = f & F_FROZEN ? 0.25 : 0;
    this.slowT = f & F_SLOW ? 0.25 : 0;
    this.stunT = f & F_STUN ? 0.25 : 0;
    this.burnT = f & F_BURN ? 0.25 : 0;
    this.enraged = !!(f & F_ENRAGED);
    n.aim = s[10] || null;
    this.updateBar();
  }

  updatePuppet(dt) {
    this.age += dt;
    this.visuals(dt);
    const n = this.net, ox = this.pos.x, oz = this.pos.z;
    if (Math.hypot(n.x - ox, n.z - oz) > 6) { this.pos.x = n.x; this.pos.z = n.z; }
    else {
      const k = Math.min(1, dt * 12);
      this.pos.x += (n.x - ox) * k; this.pos.z += (n.z - oz) * k;
    }
    let dy = n.yaw - this.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.yaw += dy * Math.min(1, dt * 12);
    const v = Math.hypot(this.pos.x - ox, this.pos.z - oz) / Math.max(dt, 1e-3);
    this.vel.set((this.pos.x - ox) / Math.max(dt, 1e-3), 0, (this.pos.z - oz) / Math.max(dt, 1e-3));
    this.stateT -= dt;
    if (this.laser) {
      if (this.state === 'aim' && n.aim) { this.aimPt.lerp(tmpV.set(n.aim[0], n.aim[1], n.aim[2]), Math.min(1, dt * 10)); this.drawLaser(); }
      else this.laser.visible = false;
    }
    this.model.rotation.y = this.yaw;
    this.place();
    this.animate(dt, this.frozenT > 0 ? 0 : v);
  }

  // ------------------------------------------------------------ per-frame
  // tints, bars, idle effects and voices: shared by real enemies and puppets
  visuals(dt) {
    const g = this.game, T = this.T;
    this.flashT -= dt;
    const tint = this.flashT > 0 ? 0xffffff : this.frozenT > 0 ? 0x2a7fff : this.slowT > 0 ? 0x1a4f9f : this.elite ? 0x6a4a00 : null;
    const ti = this.flashT > 0 ? 0.9 : this.frozenT > 0 ? 0.8 : 0.5;
    for (const e of this.mats) {
      if (!e.base) continue;
      if (tint !== null) { e.m.emissive.setHex(tint); e.m.emissiveIntensity = ti; }
      else { e.m.emissive.copy(e.base); e.m.emissiveIntensity = e.bi; }
    }
    if (this.hlMark) this.hlMark.position.y = T.height * this.scale + (this.elite ? 1.05 : 0.6) + Math.sin(this.age * 5) * 0.06;
    if (this.eliteStar) { this.eliteStar.rotation.y += dt * 3; this.eliteStar.position.y = T.height * this.scale + 0.3 + Math.sin(this.age * 4) * 0.1; }
    if (this.bar) this.bar.quaternion.copy(g.camera.quaternion);
    // cheat: big head mode
    const big = g.cheat('bighead');
    if (big !== !!this.bigHead && this.parts.head) { this.bigHead = big; this.parts.head.scale.setScalar(big ? 2.1 : 1); }
    if (this.burnT > 0 && Math.random() < dt * 14) g.fx.burst(this.center, { count: 1, color: Math.random() < 0.5 ? 0xff8020 : 0xffd040, speed: 1.5, size: 0.25, life: 0.45, glow: true, gravity: -3 });
    if (this.frozenT > 0) return;
    if (this.key === 'reindeer') {
      if (this.state === 'stunned' && Math.random() < dt * 6) g.fx.sparkle(this.center.clone().setY(this.pos.y + 2.3 * this.scale), 0xffe060, 1, 1.5, 0.3);
      if (this.state === 'windup' && Math.random() < dt * 10) g.fx.puff(this.center, 0xffffff, 1, 0.5, 0.5);
      if (this.state === 'charge' && Math.random() < dt * 20) g.fx.burst(this.pos.clone().setY(0.2), { count: 2, color: 0xf2f6ff, speed: 2, size: 0.18, life: 0.5 });
    }
    this.voiceT -= dt;
    if (this.voiceT <= 0) {
      this.voiceT = 4 + Math.random() * 6;
      if (this.pos.distanceTo(g.player.pos) < 25) audio.play(T.voice, { pos: this.pos, vol: T.boss ? 1 : 0.4, pitch: 0.85 + Math.random() * 0.3 });
    }
  }

  update(dt) {
    if (this.puppet) return this.updatePuppet(dt);
    const g = this.game, T = this.T;
    this.age += dt;
    this.visuals(dt);

    if (this.burnT > 0) {
      this.burnT -= dt;
      this.hurt(this.burnDps * dt, { weapon: 'bauble', burn: true, by: this.burnBy, raw: !!this.burnBy });
      if (this.dead) return;
    }
    if (this.frozenT > 0) { this.frozenT -= dt; this.place(); return; }
    if (this.stunT > 0) this.stunT -= dt;
    this.slowT -= dt;
    const slow = this.slowT > 0 ? 0.6 : 1;

    // chase the nearest player who is still on their feet
    this.tgtT -= dt;
    if (this.tgtT <= 0 || !this.tgt || !this.tgt.alive) {
      this.tgtT = 0.6 + Math.random() * 0.5;
      this.tgt = g.pickTarget(this.pos, this.tgt);
    }
    const P = this.tgt;
    if (!P) {
      // nobody left standing: mill about
      this.vel.multiplyScalar(Math.max(0, 1 - dt * 4));
      this.place();
      this.animate(dt, 0);
      return;
    }
    const dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    this.toP = { x: dx / (dist || 1), z: dz / (dist || 1), d: dist };
    this.losT -= dt;
    if (this.losT <= 0) {
      this.losT = 0.2 + Math.random() * 0.15;
      this.hasLos = dist < 40 && this.nav.los(this.pos.x, this.pos.z, P.pos.x, P.pos.z);
    }

    this.cd -= dt; this.cd2 -= dt; this.cd3 -= dt;
    this.stateT -= dt;
    const want = { x: 0, z: 0, speed: 0, face: null };
    if (!this.barricade(dt, want, dist)) AI[this.key === 'lobber' ? 'lobber' : AI[this.key] ? this.key : 'melee'].call(this, dt, want, dist, P);

    // steering
    const sp = want.speed * slow;
    const accel = this.state === 'charge' ? 30 : 10;
    this.vel.x += (want.x * sp - this.vel.x) * Math.min(1, accel * dt);
    this.vel.z += (want.z * sp - this.vel.z) * Math.min(1, accel * dt);
    this.pos.x += (this.vel.x + this.knock.x) * dt;
    this.pos.z += (this.vel.z + this.knock.z) * dt;
    this.knock.multiplyScalar(Math.max(0, 1 - 6 * dt));
    // collisions (stuck for a while: slip through props, never through walls)
    tmpN.x = 0; tmpN.z = 0;
    // everyone ducks to climb through a window (the openings are 2.3 m tall), so collide as if short
    const hit = resolveCircle(g.world, this.pos, this.radius, Math.min(1.8, T.height * this.scale), 'enemy', 0.3, tmpN, this.ghostT > 0);
    if (this.ghostT > 0) this.ghostT -= dt;
    else if (hit && this.state === 'charge' && tmpN.x * this.chargeDir.x + tmpN.z * this.chargeDir.z < -0.5) this.onChargeBlocked();
    this.pos.x = Math.max(BOUNDS.minX - 8, Math.min(BOUNDS.maxX + 8, this.pos.x));
    this.pos.z = Math.max(BOUNDS.minZ - 8, Math.min(BOUNDS.maxZ + 8, this.pos.z));
    // stuck detection
    this.stuckT += dt;
    if (this.stuckT > 2) {
      const moved = this.pos.distanceTo(this.lastPos);
      if (moved < 0.6 && want.speed > 0.5 && this.state === 'move' && !this.atWin) this.ghostT = 1.2;
      this.lastPos.copy(this.pos); this.stuckT = 0;
    }
    // facing
    let fy = this.yaw;
    if (want.face) fy = Math.atan2(want.face.x, want.face.z);
    else if (Math.hypot(this.vel.x, this.vel.z) > 0.3) fy = Math.atan2(this.vel.x, this.vel.z);
    let dy = fy - this.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.yaw += dy * Math.min(1, (this.state === 'charge' ? 4 : 10) * dt);
    this.model.rotation.y = this.yaw;
    this.place();
    this.animate(dt, Math.hypot(this.vel.x, this.vel.z));
  }

  // bosses can't squeeze through windows, so they path on their own grid
  get nav() { return this.T.boss ? this.game.navBig : this.game.nav; }

  // At a boarded window: wait your turn, then rip the boards off one by one.
  // Returns true while it's busy with the window.
  barricade(dt, want, dist) {
    const g = this.game;
    this.winT -= dt;
    if (this.winT <= 0) { this.winT = 0.15; this.atWin = this.T.boss || !g.map ? null : g.map.windowAt(this); }
    const w = this.atWin;
    if (!w || w.boards <= 0 || this.meleeCheck(dist) || (this.state !== 'move' && this.state !== 'tear')) {
      if (this.state === 'tear') this.state = 'move';
      return false;
    }
    if (!w.tearer || w.tearer.dead || w.tearer.atWin !== w) { w.tearer = this; this.tearT = 0.8; }
    // stand just outside the frame, facing in
    const fx = w.c.x - w.n[0] * (this.radius + 0.75), fz = w.c.z - w.n[1] * (this.radius + 0.75);
    const dx = fx - this.pos.x, dz = fz - this.pos.z, d = Math.hypot(dx, dz);
    want.face = { x: w.n[0], z: w.n[1] };
    if (w.tearer === this) {
      if (d > 0.15) { want.x = dx / d; want.z = dz / d; want.speed = Math.min(this.speed, d * 4); }
      this.state = 'tear';
      this.tearT -= dt * (this.slowT > 0 ? 0.6 : 1);
      if (this.tearT <= 0) {
        this.tearT = this.key === 'ginger' || this.key === 'mimic' ? 0.65 : this.key === 'nutcracker' || this.key === 'reindeer' ? 0.85 : 1.05;
        this.stateT = 0.35;
        g.map.tearBoard(w);
      }
    } else {
      // queue up behind whoever is tearing
      if (this.state === 'tear') this.state = 'move';
      if (d > 2.2) { want.x = dx / d; want.z = dz / d; want.speed = this.speed * 0.6; }
    }
    return true;
  }

  // move towards the target using direct steering when visible, the flow field otherwise
  seek(want, speed, dist) {
    const g = this.game;
    if (this.hasLos || dist < 2.5) { want.x = this.toP.x; want.z = this.toP.z; }
    else if (this.nav.dirAt(this.pos.x, this.pos.z, tmpD)) { want.x = tmpD.x; want.z = tmpD.z; }
    else { want.x = this.toP.x; want.z = this.toP.z; }
    want.speed = speed;
  }

  meleeCheck(dist, P = this.tgt) {
    return !!P && dist < this.T.reach * this.scale + this.radius + P.radius && P.pos.y < this.pos.y + 1.9 * this.scale;
  }

  drawLaser() {
    const m = this.muzzleWorld();
    const L = this.laser;
    L.visible = true;
    L.position.copy(m); L.lookAt(this.aimPt);
    const len = m.distanceTo(this.aimPt) + 6;
    const k = 1 - Math.max(0, this.stateT) / 1.2;
    const w = 0.02 + k * 0.05;
    L.scale.set(w, w, len);
    L.material.opacity = 0.35 + k * 0.6;
    return m;
  }

  animate(dt, v) {
    const p = this.parts, k = this.key;
    this.walk += dt * (2 + v * 1.6);
    const w = this.walk, amp = Math.min(1, v / Math.max(1, this.speed * 0.6));
    const atk = this.state === 'attack' || this.state === 'windup' || (this.state === 'tear' && Math.sin(this.age * 9) > 0);
    if (k === 'frostling' || k === 'lobber') {
      p.body.position.y = Math.abs(Math.sin(w * 1.5)) * 0.18 * amp;
      p.body.rotation.z = Math.sin(w * 1.5) * 0.12 * amp;
      p.body.rotation.x = atk ? -0.35 : 0.05 * amp;
      p.arms[0].rotation.z = Math.sin(w * 1.5) * 0.3;
      p.arms[1].rotation.z = -Math.sin(w * 1.5) * 0.3 + (atk ? 1.2 : 0);
      if (k === 'lobber' && p.ball) p.ball.visible = this.state === 'windup' || this.cd > 0.6 ? this.state === 'windup' : true;
    } else if (k === 'ginger') {
      const s = Math.sin(w * 2.2) * amp;
      p.legs[0].rotation.x = s * 0.9; p.legs[1].rotation.x = -s * 0.9;
      p.arms[0].rotation.x = -s * 0.8; p.arms[1].rotation.x = atk ? -2.2 : s * 0.8;
      p.body.position.y = Math.abs(Math.cos(w * 2.2)) * 0.08 * amp;
      p.body.rotation.x = 0.15 * amp;
    } else if (k === 'mimic') {
      const s = Math.sin(w * 3);
      p.legs.forEach((l, i) => { l.rotation.x = (i % 2 ? s : -s) * 0.7 * amp; });
      p.body.position.y = 0.35 + Math.abs(s) * 0.08 * amp;
      p.lid.rotation.x = -(0.25 + Math.abs(Math.sin(w * 4)) * 0.5) - (this.state === 'fuse' ? 0.6 : 0);
      if (this.state === 'fuse') this.model.scale.setScalar(this.scale * (1 + Math.sin(this.age * 50) * 0.08));
    } else if (k === 'nutcracker') {
      const s = Math.sin(w * 1.6) * amp;
      p.legs[0].rotation.x = s * 0.6; p.legs[1].rotation.x = -s * 0.6;
      p.body.position.y = Math.abs(s) * 0.05;
    } else if (k === 'reindeer') {
      const f = this.state === 'charge' ? 3.5 : 2.4;
      const s = Math.sin(w * f) * amp;
      p.legs[0].rotation.x = s * 0.7; p.legs[3].rotation.x = s * 0.7;
      p.legs[1].rotation.x = -s * 0.7; p.legs[2].rotation.x = -s * 0.7;
      p.body.position.y = Math.abs(Math.cos(w * f)) * 0.1 * amp;
      p.neck.rotation.x = this.state === 'windup' ? 0.7 + Math.sin(this.age * 20) * 0.1 : this.state === 'charge' ? 0.8 : 0;
      if (this.state === 'windup') p.legs[0].rotation.x = Math.sin(this.age * 18) * 0.8;
      p.body.rotation.z = this.stunT > 0 ? Math.sin(this.age * 8) * 0.15 : 0;
    } else if (k === 'yeti') {
      const s = Math.sin(w * 1.2) * amp;
      p.legs[0].rotation.x = s * 0.5; p.legs[1].rotation.x = -s * 0.5;
      p.body.rotation.z = s * 0.06;
      p.body.position.y = Math.abs(s) * 0.12;
      p.boulder.visible = this.state === 'throw';
      if (this.state === 'slam') {
        const t = 1 - Math.max(0, this.stateT) / 1.1;
        p.arms[0].rotation.x = p.arms[1].rotation.x = -2.8 * Math.min(1, t * 1.5);
        p.body.position.y = Math.sin(Math.min(1, t) * Math.PI) * 0.8;
      } else if (this.state === 'throw') {
        p.arms[0].rotation.x = p.arms[1].rotation.x = -2.9;
      } else {
        p.arms[0].rotation.x = -s * 0.6; p.arms[1].rotation.x = s * 0.6;
        p.arms[0].rotation.z = p.arms[1].rotation.z = 0;
      }
      if (this.state === 'attack') { p.arms[1].rotation.x = -1.8; }
    } else if (k === 'krampus' || k === 'wraith') {
      const s = Math.sin(w * 1.8) * amp;
      p.legs[0].rotation.x = s * 0.6; p.legs[1].rotation.x = -s * 0.6;
      p.body.position.y = Math.abs(s) * 0.1;
      p.tongue.rotation.z = Math.sin(this.age * 6) * 0.3;
      p.arms[0].rotation.x = -s * 0.5;
      p.arms[1].rotation.x = this.state === 'lash' ? -2.6 + (this.stateT < 0.2 ? 2.6 : 0) : this.state === 'attack' ? -1.8 : s * 0.5;
      this.model.visible = this.state !== 'vanish';
    }
  }

  onChargeBlocked() {
    // a charging reindeer smashes straight through a barricade
    const w = this.game.map?.windowAt(this);
    if (w) this.game.map.tearBoard(w, true);
    this.state = 'stunned'; this.stateT = 1.8; this.stunT = 1.8;
    this.vel.set(0, 0, 0);
    this.emit('blocked');
  }
}

// ------------------------------------------------------------------ shared effects (this runs on every player's screen)
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const EFX = {
  swing(e) { audio.play('melee', { pos: e.pos, vol: 0.6 }); },
  throw(e, d) { audio.play('throw', { pos: e.pos, pitch: d || 1 }); },
  fuse(e) { audio.play('fuse', { pos: e.pos }); },
  aim(e) { audio.play('aim', { pos: e.pos, vol: 0.8 }); },
  musket(e, d) {
    const g = e.game, m = v3(d), end = v3(d.slice(3));
    if (e.laser) e.laser.visible = false;
    g.fx.tracer(m, end, 0xff6040, 0.06, 0.12);
    g.fx.burst(m, { count: 6, color: 0xffc060, speed: 3, size: 0.2, glow: true, shape: SHAPE.SPARK, life: 0.3 });
    g.fx.puff(m, 0xbbbbbb, 3, 0.5);
    audio.play('musket', { pos: e.pos });
  },
  snort(e) { audio.play('snort', { pos: e.pos }); },
  stomp(e) { audio.play('stomp', { pos: e.pos }); },
  blocked(e) {
    audio.play('stomp', { pos: e.pos });
    e.game.fx.burst(e.center, { count: 14, color: 0xf2f6ff, speed: 5, size: 0.2 });
    e.game.shake(0.25, e.pos);
  },
  enrage(e) {
    const g = e.game;
    if (e.key === 'yeti') {
      audio.play('roar', { pos: e.pos, vol: 1.5, pitch: 0.8 });
      g.hud.banner('THE ABOMINABLE IS ENRAGED!', 'Reinforcements incoming', 2.5);
      g.shake(0.6);
    } else if (e.key === 'wraith') {
      audio.play('laugh', { pos: e.pos, vol: 1.6, pitch: 0.8 });
      g.hud.banner('THE WRAITH GROWS COLDER', 'It strikes faster now', 2.5, true);
    } else {
      audio.play('laugh', { pos: e.pos, vol: 1.6 });
      g.hud.banner('KRAMPUS IS FURIOUS!', 'He moves faster now', 2.5);
    }
  },
  slamWarn(e) {
    if (e.ring) e.ring.life = 0;
    e.ring = e.game.fx.ring(e.pos, 7.5, 0xff3040, 1.1, { grow: false, telegraph: true, opacity: 0.9 });
    audio.play('slamWarn', { pos: e.pos });
  },
  slam(e) {
    const g = e.game;
    g.fx.ring(e.pos, 7.5, 0xa0e0ff, 0.5);
    g.fx.burst(e.pos.clone().setY(0.3), { count: 50, color: 0xf2f6ff, speed: 12, size: 0.3, life: 1 });
    g.fx.puff(e.pos.clone().setY(0.5), 0xffffff, 16, 3, 1.2);
    g.shake(0.9, e.pos);
    audio.play('stomp', { pos: e.pos, vol: 2 });
    audio.play('explode', { pos: e.pos, vol: 0.6 });
    if (e.ring) { e.ring.life = 0; e.ring = null; }
  },
  vanish(e) {
    e.game.fx.puff(e.center, 0x302030, 18, 2.4, 1.2);
    audio.play('teleport', { pos: e.pos });
  },
  appear(e, d) {
    if (d) { e.pos.set(d[0], 0, d[1]); if (e.net) { e.net.x = d[0]; e.net.z = d[1]; } e.state = 'move'; e.model.visible = true; }
    e.game.fx.puff(e.center, 0x302030, 18, 2.4, 1.2);
    e.game.fx.sparkle(e.center, 0xff3020, 12, 4, 0.4);
    audio.play('teleport', { pos: e.pos });
  },
  lashWarn(e, d) {
    const a = e.pos.clone().setY(0.1), b = a.clone().add(new THREE.Vector3(d[0], 0, d[1]).multiplyScalar(13));
    e.game.fx.tracer(a, b, 0xff2030, 0.3, 0.75);
  },
  lash(e, d) {
    const g = e.game;
    const a = e.pos.clone().setY(1.2), b = a.clone().add(new THREE.Vector3(d[0], 0, d[1]).multiplyScalar(13));
    g.fx.tracer(a, b, 0xc0c0d0, 0.12, 0.25);
    for (let i = 0; i < 10; i++) g.fx.sparkle(a.clone().lerp(b, i / 10), 0xffffff, 1, 2, 0.3);
    audio.play('chain', { pos: e.pos });
  },
  laugh(e) { audio.play('laugh', { pos: e.pos, vol: 1.3 }); },
};
export function enemyFx(e, name, d) { EFX[name]?.(e, d); }

// ------------------------------------------------------------------ behaviours (this = Enemy, P = its target)
const AI = {
  melee(dt, want, dist, P) {
    const T = this.T;
    if (this.state === 'attack') {
      want.face = this.toP;
      if (this.stateT <= 0) {
        if (this.meleeCheck(dist + 0.3)) P.hurt(T.dmg * this.dmgMul, this.pos, 4);
        this.emit('swing');
        this.state = 'move'; this.cd = T.atkCd;
      }
      return;
    }
    if (this.meleeCheck(dist) && this.cd <= 0) { this.state = 'attack'; this.stateT = T.atkTime; return; }
    this.seek(want, this.speed, dist);
    if (this.key === 'ginger' && dist > 5 && this.hasLos) {
      // zig-zag sprint
      this.zig += dt * 3;
      const s = Math.sin(this.zig) * 0.7;
      const px = -want.z, pz = want.x;
      want.x += px * s; want.z += pz * s;
      const L = Math.hypot(want.x, want.z); want.x /= L; want.z /= L;
    }
    if (this.meleeCheck(dist)) want.speed = 0;
  },

  lobber(dt, want, dist, P) {
    const g = this.game;
    if (this.state === 'windup') {
      want.face = this.toP;
      if (this.stateT <= 0) {
        this.state = 'move'; this.cd = 2.4 + Math.random();
        const hand = new THREE.Vector3(Math.sin(this.yaw + 0.5) * 0.8, 2.2 * this.scale, Math.cos(this.yaw + 0.5) * 0.8).add(this.pos);
        const lead = P.vel.clone().multiplyScalar(0.5);
        const target = P.pos.clone().add(lead); target.y += 0.9;
        const flight = Math.max(0.7, Math.min(1.6, dist / 15));
        const v = target.sub(hand).divideScalar(flight); v.y += 0.5 * 18 * flight;
        g.projectiles.spawn('snowball', hand, v, { owner: 'enemy', dmg: this.T.dmg * this.dmgMul });
        this.emit('throw');
      }
      return;
    }
    if (this.meleeCheck(dist) && this.cd <= 0) { AI.melee.call(this, dt, want, dist, P); return; }
    if (this.state === 'attack') { AI.melee.call(this, dt, want, dist, P); return; }
    if (dist > 22 || !this.hasLos) this.seek(want, this.speed, dist);
    else if (dist < 10) { want.x = -this.toP.x; want.z = -this.toP.z; want.speed = this.speed * 0.8; want.face = this.toP; }
    else {
      const s = Math.sin(this.age * 0.6 + this.id) > 0 ? 1 : -1;
      want.x = -this.toP.z * s; want.z = this.toP.x * s; want.speed = this.speed * 0.5; want.face = this.toP;
    }
    if (this.cd <= 0 && dist < 32 && this.hasLos) { this.state = 'windup'; this.stateT = 0.55; }
  },

  mimic(dt, want, dist) {
    if (this.state === 'fuse') {
      want.speed = 0;
      if (this.stateT <= 0) this.explode(false);
      return;
    }
    this.seek(want, this.speed, dist);
    if (dist < 2.1) { this.state = 'fuse'; this.stateT = 0.45; this.emit('fuse'); }
  },

  nutcracker(dt, want, dist, P) {
    const g = this.game;
    if (this.state === 'aim') {
      want.face = this.toP;
      const eye = P.eye();
      eye.y -= 0.35;
      this.aimPt.lerp(eye, Math.min(1, dt * 3.2));
      const m = this.drawLaser();
      if (this.stateT <= 0) {
        this.laser.visible = false;
        this.state = 'move'; this.cd = 2.2 + Math.random();
        const dir = this.aimPt.clone().sub(m).normalize();
        const end = m.clone().addScaledVector(dir, 60);
        const wh = rayWorld(g.world, m.x, m.y, m.z, dir.x, dir.y, dir.z, 60);
        if (wh) end.copy(m).addScaledVector(dir, wh.t);
        // anyone standing in the line of fire gets hit, not just the target
        for (const T of g.targets()) {
          const pe = T.eye();
          const d2 = distToSegment2(pe.x, pe.y - 0.5, pe.z, m.x, m.y, m.z, end.x, end.y, end.z);
          const d2b = distToSegment2(pe.x, pe.y, pe.z, m.x, m.y, m.z, end.x, end.y, end.z);
          if (Math.min(d2, d2b) < 0.6 * 0.6) T.hurt(this.T.dmg * this.dmgMul, this.pos, 2);
        }
        this.emit('musket', [r2(m.x), r2(m.y), r2(m.z), r2(end.x), r2(end.y), r2(end.z)]);
      }
      return;
    }
    if (this.state === 'attack' || (this.meleeCheck(dist) && this.cd <= 0)) { AI.melee.call(this, dt, want, dist, P); return; }
    this.seek(want, this.speed, dist);
    if (this.cd <= 0 && dist < 34 && dist > 4) {
      const m = this.muzzleWorld(), e = P.eye();
      const d = e.clone().sub(m); const L = d.length(); d.divideScalar(L);
      if (!rayWorld(g.world, m.x, m.y, m.z, d.x, d.y, d.z, L)) {
        this.state = 'aim'; this.stateT = 1.2;
        this.aimPt.copy(e).add(new THREE.Vector3((Math.random() - 0.5) * 3, -1, (Math.random() - 0.5) * 3));
        this.emit('aim');
      } else this.cd = 0.5;
    }
  },

  reindeer(dt, want, dist, P) {
    const g = this.game;
    if (this.state === 'stunned') {
      want.speed = 0;
      if (this.stateT <= 0) { this.state = 'move'; this.cd2 = 2; }
      return;
    }
    if (this.state === 'windup') {
      want.speed = 0; want.face = this.toP;
      if (this.stateT <= 0) {
        this.state = 'charge'; this.stateT = 1.5;
        this.chargeDir = { x: this.toP.x, z: this.toP.z };
        this.trampled = new Set();
      }
      return;
    }
    if (this.state === 'charge') {
      want.x = this.chargeDir.x; want.z = this.chargeDir.z; want.speed = 17; want.face = this.chargeDir;
      for (const T of g.targets()) {
        if (this.trampled.has(T)) continue;
        const d = Math.hypot(T.pos.x - this.pos.x, T.pos.z - this.pos.z);
        if (d < this.radius + T.radius + 0.7 && T.pos.y < 2.0) {
          this.trampled.add(T);
          T.hurt(this.T.dmg * this.dmgMul, this.pos, 0, { shake: 0.5 });
          T.push(this.chargeDir.x * 14, 5, this.chargeDir.z * 14);
          this.emit('stomp');
        }
      }
      if (this.stateT <= 0) { this.state = 'move'; this.cd2 = 2.5 + Math.random() * 2; }
      return;
    }
    if (this.state === 'attack' || (this.meleeCheck(dist) && this.cd <= 0)) { AI.melee.call(this, dt, want, dist, P); return; }
    this.seek(want, this.speed, dist);
    if (this.cd2 <= 0 && this.hasLos && dist < 22 && dist > 5) {
      this.state = 'windup'; this.stateT = 0.9;
      this.emit('snort');
    }
  },

  yeti(dt, want, dist, P) {
    const g = this.game;
    const enraged = this.hp < this.maxHp * 0.5;
    if (enraged && !this.enraged) {
      this.enraged = true;
      this.emit('enrage');
      g.waves.summon('frostling', 4 + (g.playerCount() - 1) * 2);
    }
    const sp = this.speed * (enraged ? 1.35 : 1);
    if (this.state === 'slam') {
      want.speed = 0; want.face = this.toP;
      if (this.stateT <= 0) {
        this.state = 'move'; this.cd = 2.2;
        const R = 7.5;
        this.emit('slam');
        for (const T of g.targets()) {
          const d = Math.hypot(T.pos.x - this.pos.x, T.pos.z - this.pos.z);
          if (d < R && T.onGround) {
            const nx = (T.pos.x - this.pos.x) / (d || 1), nz = (T.pos.z - this.pos.z) / (d || 1);
            T.hurt(30 * this.dmgMul, this.pos, 0);
            T.push(nx * 10, 7, nz * 10);
          }
        }
      }
      return;
    }
    if (this.state === 'throw') {
      want.speed = 0; want.face = this.toP;
      if (this.stateT <= 0) {
        this.state = 'move'; this.cd2 = enraged ? 2.6 : 3.8;
        const hand = this.pos.clone(); hand.y += 4.2;
        const target = P.pos.clone().addScaledVector(P.vel, 0.6);
        const flight = Math.max(0.9, Math.min(1.8, dist / 14));
        const v = target.sub(hand).divideScalar(flight); v.y += 0.5 * 18 * flight;
        g.projectiles.spawn('boulder', hand, v, { owner: 'enemy', dmg: 26 * this.dmgMul });
        this.emit('throw', 0.5);
      }
      return;
    }
    if (this.state === 'attack') { AI.melee.call(this, dt, want, dist, P); return; }
    this.seek(want, sp, dist);
    if (dist < 6 && this.cd <= 0) {
      this.state = 'slam'; this.stateT = 1.1;
      this.emit('slamWarn');
    } else if (dist > 9 && this.cd2 <= 0 && this.hasLos) {
      this.state = 'throw'; this.stateT = 0.8;
    }
  },

  // the Frost Wraith: Krampus's chains and teleports, the Abominable's ground slam,
  // and (while its crystals stand) an ice shield and a stream of minions
  wraith(dt, want, dist, P) {
    const g = this.game;
    this.slamCd = (this.slamCd ?? 4) - dt;
    if (g.quest?.shieldUp) {
      want.speed = 0; want.face = this.toP;
      if (this.state !== 'move' && this.state !== 'attack') this.state = 'move';
      if (this.state === 'attack') { AI.melee.call(this, dt, want, dist, P); return; }
      if (this.cd2 <= 0) {
        this.cd2 = 7;
        this.emit('laugh');
        g.waves.summon(Math.random() < 0.5 ? 'frostling' : 'ginger', 1 + g.playerCount(), this.pos);
      }
      if (this.meleeCheck(dist) && this.cd <= 0) { this.state = 'attack'; this.stateT = this.T.atkTime; }
      return;
    }
    if (this.state === 'slam') { AI.yeti.call(this, dt, want, dist, P); return; }
    if (this.state === 'move' && dist < 6 && this.slamCd <= 0) {
      this.slamCd = this.enraged ? 5 : 7.5;
      this.state = 'slam'; this.stateT = 1.1;
      this.emit('slamWarn');
      return;
    }
    AI.krampus.call(this, dt, want, dist, P);
  },

  krampus(dt, want, dist, P) {
    const g = this.game;
    const enraged = this.hp < this.maxHp * 0.5;
    if (enraged && !this.enraged) {
      this.enraged = true;
      this.emit('enrage');
    }
    if (this.state === 'vanish') {
      want.speed = 0;
      if (this.stateT <= 0) {
        // reappear somewhere near (but not on top of) the target
        for (let i = 0; i < 20; i++) {
          const a = Math.random() * Math.PI * 2, r = 9 + Math.random() * 6;
          const x = P.pos.x + Math.cos(a) * r, z = P.pos.z + Math.sin(a) * r;
          if (x < BOUNDS.minX + 3 || x > BOUNDS.maxX - 3 || z < BOUNDS.minZ + 3 || z > BOUNDS.maxZ - 3) continue;
          if (!g.map.isActive(zoneAt(x, z)) || pointSolid(g.world, x, 0.5, z, 1.2)) continue;
          if (g.navBig.distAt(x, z) === Infinity) continue;
          this.pos.set(x, 0, z); break;
        }
        this.state = 'move'; this.cd3 = enraged ? 4.5 : 7;
        this.emit('appear', [r2(this.pos.x), r2(this.pos.z)]);
      }
      return;
    }
    if (this.state === 'lash') {
      want.speed = 0; want.face = this.lashDir;
      if (this.stateT <= 0) {
        this.state = 'move'; this.cd = enraged ? 1.6 : 2.4;
        const a = this.pos.clone().setY(1.2), b = a.clone().add(new THREE.Vector3(this.lashDir.x, 0, this.lashDir.z).multiplyScalar(13));
        this.emit('lash', [r2(this.lashDir.x), r2(this.lashDir.z)]);
        for (const T of g.targets()) {
          const pe = T.pos;
          if (distToSegment2(pe.x, 1.2, pe.z, a.x, 1.2, a.z, b.x, 1.2, b.z) < 1.3 * 1.3 && pe.y < 2.5) T.hurt(22 * this.dmgMul, this.pos, 6);
        }
      }
      return;
    }
    if (this.state === 'attack') { AI.melee.call(this, dt, want, dist, P); return; }
    this.seek(want, this.speed * (enraged ? 1.25 : 1), dist);
    if (this.cd3 <= 0 || dist > 28) {
      this.state = 'vanish'; this.stateT = 0.7;
      this.emit('vanish');
      return;
    }
    if (this.cd2 <= 0) {
      this.cd2 = enraged ? 8 : 11;
      this.emit('laugh');
      g.waves.summon('ginger', (enraged ? 4 : 3) + (g.playerCount() - 1), this.pos);
    }
    if (dist < 12 && dist > 3 && this.cd <= 0 && this.hasLos) {
      this.state = 'lash'; this.stateT = 0.75;
      this.lashDir = { x: this.toP.x, z: this.toP.z };
      this.emit('lashWarn', [r2(this.lashDir.x), r2(this.lashDir.z)]);
      return;
    }
    if (this.meleeCheck(dist) && this.cd <= 0) { this.state = 'attack'; this.stateT = this.T.atkTime; }
  },
};

Enemy.prototype.muzzleWorld = function () {
  this.model.updateMatrixWorld(true);
  return this.parts.muzzle.getWorldPosition(new THREE.Vector3());
};
