// Player arsenal: definitions, first-person viewmodels and firing logic.
import * as THREE from 'three';
import { TX } from './textures.js';
import { mat, glowMat, projectUV, roundedBox } from './materials.js';
import { rayWorld, raySphere } from './collide.js';
import { audio } from './audio.js';
import { SHAPE } from './effects.js';
import { mergeChildren } from './merge.js';

export const WEAPONS = {
  pistol: { id: 'pistol', name: 'Peppermint Pistol', slot: 1, dmg: 26, rpm: 360, auto: false, mag: 12, reserve: Infinity, reload: 1.1, spread: 0.008, adsSpread: 0.001, moveSpread: 0.02, bloom: 0.012, bloomMax: 0.03, recoil: 0.018, kick: 0.07, headMul: 2.2, falloff: [30, 60, 0.6], sound: 'pistol', tracer: 0xffe0e0, adsFov: 0.82, flash: 0xffd0a0, price: 0, desc: 'Reliable peppermint sidearm. Never runs dry.' },
  flurry: { id: 'flurry', name: 'Flurry SMG', slot: 2, dmg: 17, rpm: 880, auto: true, mag: 40, reserve: 200, maxReserve: 320, reload: 1.6, spread: 0.022, adsSpread: 0.008, moveSpread: 0.025, bloom: 0.004, bloomMax: 0.03, recoil: 0.009, kick: 0.026, headMul: 1.8, falloff: [18, 40, 0.5], chill: 1.0, sound: 'smg', tracer: 0xdff4ff, adsFov: 0.8, flash: 0xc8f0ff, price: 600, desc: 'Hoses down packed snowballs. Hits chill enemies, slowing them.' },
  bauble: { id: 'bauble', name: 'Bauble Blaster', slot: 3, dmg: 18, pellets: 10, rpm: 92, auto: true, mag: 6, reserve: 30, maxReserve: 54, reload: 0.48, shellReload: true, spread: 0.075, adsSpread: 0.04, moveSpread: 0.02, bloom: 0, recoil: 0.07, kick: 0.16, headMul: 1.5, falloff: [9, 28, 0.25], knock: 3.6, sound: 'shotgun', tracer: 0xffd070, adsFov: 0.88, flash: 0xffc060, price: 1100, desc: 'Ten glittering pellets per blast. Knocks foes back.' },
  candle: { id: 'candle', name: 'Roman Candle', slot: 4, dmg: 220, splash: 4.8, projectile: 'rocket', speed: 46, rpm: 75, auto: false, mag: 4, reserve: 12, maxReserve: 24, reload: 2.1, spread: 0, adsSpread: 0, moveSpread: 0, bloom: 0, recoil: 0.06, kick: 0.26, headMul: 1, sound: 'launcher', adsFov: 0.85, flash: 0xffa040, price: 1900, desc: 'Festive fireworks with a big confetti boom. Rocket-jump with care.' },
  icicle: { id: 'icicle', name: 'Icicle Lance', slot: 5, dmg: 270, pierce: true, rpm: 60, auto: false, mag: 5, reserve: 15, maxReserve: 30, reload: 2.3, spread: 0.0, adsSpread: 0, moveSpread: 0.035, bloom: 0, recoil: 0.12, kick: 0.30, headMul: 2.5, sound: 'rail', tracer: 0x80e8ff, adsFov: 0.32, scope: true, flash: 0x90f0ff, price: 2600, desc: 'Piercing beam of pure frost. Scope in with right-click.' },
};
WEAPONS.rifle = { id: 'rifle', name: 'Nutcracker Rifle', slot: 6, dmg: 34, rpm: 600, auto: true, mag: 30, reserve: 150, maxReserve: 240, reload: 2.0, spread: 0.016, adsSpread: 0.003, moveSpread: 0.03, bloom: 0.006, bloomMax: 0.03, recoil: 0.014, kick: 0.05, headMul: 2.0, falloff: [30, 60, 0.65], sound: 'rifle', tracer: 0xffe8c0, adsFov: 0.72, flash: 0xffd090, price: 1400, desc: 'Full-auto nutcracker carbine. Hits hard at range.' };
WEAPONS.aurora = { id: 'aurora', name: 'Aurora Ray', slot: 7, dmg: 300, splash: 2.4, projectile: 'ray', speed: 70, rpm: 170, auto: false, mag: 20, reserve: 100, maxReserve: 160, reload: 2.4, spread: 0.004, adsSpread: 0, moveSpread: 0.01, bloom: 0, recoil: 0.03, kick: 0.08, headMul: 1, sound: 'ray', adsFov: 0.8, flash: 0x60ff90, price: 0, desc: 'Captured northern lights. Only the Mystery Present has one.' };
// Optional feel fields: pitch (sound), flashSize (muzzle sprite), flashLight (flash light size), shake.
WEAPONS.revolver = { id: 'revolver', name: 'Jingle Revolver', slot: 8, dmg: 80, rpm: 160, auto: false, mag: 6, reserve: 42, maxReserve: 72, reload: 2.0, spread: 0.006, adsSpread: 0.0008, moveSpread: 0.02, bloom: 0.02, bloomMax: 0.04, recoil: 0.05, kick: 0.17, headMul: 2.5, falloff: [35, 70, 0.6], sound: 'pistol', pitch: 0.7, tracer: 0xfff0c0, adsFov: 0.8, flash: 0xffd890, flashSize: 0.26, shake: 0.06, price: 900, desc: 'Six heavy rounds and a jingle-bell kick. Huge headshots.' };
WEAPONS.coach = { id: 'coach', name: 'Cracker Coach-Gun', slot: 9, dmg: 24, pellets: 12, rpm: 280, auto: false, mag: 2, reserve: 28, maxReserve: 48, reload: 1.9, spread: 0.085, adsSpread: 0.05, moveSpread: 0.02, bloom: 0, recoil: 0.1, kick: 0.22, headMul: 1.5, falloff: [8, 24, 0.25], knock: 4.5, sound: 'shotgun', pitch: 0.85, tracer: 0xffd070, adsFov: 0.9, flash: 0xffb050, flashSize: 0.38, flashLight: 18, shake: 0.14, price: 1250, desc: 'Two barrels, twelve pellets each. Point blank, then reload.' };
WEAPONS.dmr = { id: 'dmr', name: 'Tinsel Marksman', slot: 10, dmg: 90, rpm: 330, auto: false, mag: 15, reserve: 75, maxReserve: 120, reload: 2.2, spread: 0.012, adsSpread: 0.0005, moveSpread: 0.035, bloom: 0.01, bloomMax: 0.03, recoil: 0.03, kick: 0.1, headMul: 2.4, falloff: [50, 90, 0.75], sound: 'rifle', pitch: 0.78, tracer: 0xe8f0ff, adsFov: 0.42, scope: true, flash: 0xffe0a0, shake: 0.06, price: 1750, desc: 'Scoped semi-auto rifle wrapped in tinsel. Hits hard at long range.' };
WEAPONS.lmg = { id: 'lmg', name: 'Yule Log LMG', slot: 11, dmg: 30, rpm: 720, auto: true, mag: 80, reserve: 240, maxReserve: 400, reload: 3.8, spread: 0.024, adsSpread: 0.008, moveSpread: 0.04, bloom: 0.003, bloomMax: 0.035, recoil: 0.011, kick: 0.035, headMul: 1.8, falloff: [30, 60, 0.6], sound: 'rifle', pitch: 0.88, tracer: 0xffb060, adsFov: 0.78, flash: 0xffc070, flashSize: 0.26, price: 2250, desc: 'Belt-fed from a gift box. Eighty rounds before you reload.' };
// new guns go on the end, so network messages that send a gun's index stay compatible
export const WEAPON_ORDER = ['pistol', 'flurry', 'bauble', 'candle', 'icicle', 'rifle', 'aurora', 'revolver', 'coach', 'dmr', 'lmg'];
// what the Mystery Present hands out, and how often
export const BOX_WEIGHTS = { flurry: 10, rifle: 10, bauble: 9, coach: 8, icicle: 7, dmr: 7, candle: 6, revolver: 6, lmg: 6, aurora: 3 };

// Star Forge upgrades per weapon. Each level multiplies damage (LEVEL_DMG) and
// changes a few stats; level 5 unlocks the weapon's signature trick.
export const MAX_WLEVEL = 5;
export const LEVEL_DMG = [1, 1.6, 2.0, 2.5, 3.1];
export const FORGE_COSTS = [5000, 3000, 3500, 4000];
// forged weapons glow: one colour per level
const CAMO = [0, 0x40c8ff, 0x40ff80, 0xffc030, 0xff40c0];
export const WEAPON_LEVELS = {
  pistol: { grow: 1.2, costs: [250, 450, 750, 1100], steps: [
    { text: '+4 magazine', mod: { mag: 4 } },
    { text: '+25% fire rate', mod: { rpm: 1.25 } },
    { text: 'Headshots ×3', mod: { headMul: 3 } },
    { text: 'Candy Cane Rounds: shots pierce', mod: { pierce: true }, sig: true },
  ] },
  flurry: { grow: 1.2, costs: [400, 700, 1050, 1500], steps: [
    { text: '+15 magazine', mod: { mag: 15 } },
    { text: '30% tighter spread', mod: { spread: 0.7, adsSpread: 0.7, bloom: 0.7, bloomMax: 0.7 } },
    { text: '+15% fire rate', mod: { rpm: 1.15 } },
    { text: 'Frostbite: chilled foes take +30% damage', mod: { frostbite: 1.3 }, sig: true },
  ] },
  bauble: { grow: 1.2, costs: [550, 900, 1300, 1850], steps: [
    { text: '+2 pellets', mod: { pellets: 2 } },
    { text: '+2 shells', mod: { mag: 2 } },
    { text: '25% tighter spread, longer range', mod: { spread: 0.75, adsSpread: 0.75, falloff: [11, 32, 0.3] } },
    { text: 'Dragon Bells: +4 pellets, shots ignite the target', mod: { pellets: 4, burn: true }, sig: true },
  ] },
  candle: { grow: 1.2, costs: [700, 1150, 1650, 2300], steps: [
    { text: '+20% blast radius', mod: { splash: 1.2 } },
    { text: '+2 rockets per load', mod: { mag: 2 } },
    { text: '30% faster reload', mod: { reload: 0.7 } },
    { text: 'Twin Fuse: fires two rockets per shot', mod: { twin: true }, sig: true },
  ] },
  icicle: { grow: 1.2, costs: [800, 1300, 1900, 2600], steps: [
    { text: '+2 charges', mod: { mag: 2 } },
    { text: '+20% fire rate', mod: { rpm: 1.2 } },
    { text: '30% faster reload', mod: { reload: 0.7 } },
    { text: 'Glacial Lance: freezes everything it pierces', mod: { freezeHit: true }, sig: true },
  ] },
  rifle: { steps: [
    { text: '+10 magazine', mod: { mag: 10 } },
    { text: '30% less recoil and spread', mod: { recoil: 0.7, spread: 0.7, adsSpread: 0.7, bloom: 0.7, bloomMax: 0.7 } },
    { text: '+20% fire rate', mod: { rpm: 1.2 } },
    { text: 'Splinter Rounds: shots pierce', mod: { pierce: true }, sig: true },
  ] },
  aurora: { steps: [
    { text: '+50% blast radius', mod: { splash: 1.5 } },
    { text: '+10 cells', mod: { mag: 10 } },
    { text: '+30% fire rate', mod: { rpm: 1.3 } },
    { text: 'Polar Storm: blasts freeze whatever survives', mod: { freezeBlast: true }, sig: true },
  ] },
  revolver: { steps: [
    { text: '+2 rounds in the cylinder', mod: { mag: 2 } },
    { text: '+25% fire rate', mod: { rpm: 1.25 } },
    { text: '35% faster reload', mod: { reload: 0.65 } },
    { text: 'Sleigh Bells: shots pierce, headshots ×4', mod: { pierce: true, headMul: 4 }, sig: true },
  ] },
  coach: { steps: [
    { text: '+3 pellets', mod: { pellets: 3 } },
    { text: '30% faster reload', mod: { reload: 0.7 } },
    { text: '25% tighter spread, longer range', mod: { spread: 0.75, adsSpread: 0.75, falloff: [10, 30, 0.3] } },
    { text: 'Snap Frost: blasts freeze what they hit', mod: { freezeHit: true }, sig: true },
  ] },
  dmr: { steps: [
    { text: '+5 magazine', mod: { mag: 5 } },
    { text: '30% less recoil and spread', mod: { recoil: 0.7, spread: 0.7, adsSpread: 0.7, bloom: 0.7, bloomMax: 0.7 } },
    { text: '+20% fire rate', mod: { rpm: 1.2 } },
    { text: 'Tinsel Tracers: shots pierce and set foes alight', mod: { pierce: true, burn: true }, sig: true },
  ] },
  lmg: { steps: [
    { text: '+40 belt', mod: { mag: 40 } },
    { text: '30% faster reload', mod: { reload: 0.7 } },
    { text: '30% less recoil and spread', mod: { recoil: 0.7, spread: 0.7, adsSpread: 0.7, bloom: 0.7, bloomMax: 0.7 } },
    { text: 'Yule Blaze: shots set foes alight', mod: { burn: true }, sig: true },
  ] },
};
const ADDITIVE = new Set(['mag', 'pellets']);
// share of each shot's recoil that stays in the player's aim instead of springing back
const RECOIL_CLIMB = 0.45;
// overall strength of the camera kick per shot, on top of each weapon's own recoil
const RECOIL_SCALE = 1.6;
function levelStats(id, lvl) {
  const L = WEAPON_LEVELS[id], w = { ...WEAPONS[id] };
  w.level = lvl;
  w.dmg = WEAPONS[id].dmg * LEVEL_DMG[lvl - 1];
  for (let i = 0; i < lvl - 1; i++) {
    for (const [k, v] of Object.entries(L.steps[i].mod)) {
      if (typeof v === 'boolean' || Array.isArray(v) || (k === 'headMul') || k === 'frostbite') w[k] = v;
      else if (ADDITIVE.has(k)) w[k] = (w[k] || 0) + v;
      else w[k] = w[k] * v;
    }
  }
  return w;
}

const r2 = (v) => Math.round(v * 100) / 100;

// ------------------------------------------------------------------ finishes
// What the guns are made of. Parts are tiny, so their UVs are box-projected at real
// scale (projectUV); TILE is how many metres of the model one texture tile covers.
const TILE = { gunmetal: 0.22, metal: 0.25, gold: 0.2, polymer: 0.12, paint: 0.3, walnut: 0.9, candy: 0.16, snow: 0.5 };
const F = {
  // parkerized steel: barrels, sights, small parts
  gun: (color = 0xffffff) => mat('gunmetal', { color, metalness: 0.55, roughness: 0.48 }),
  // brushed bright steel
  steel: (color = 0xd4d8de) => mat('metal', { color, metalness: 0.8, roughness: 0.38 }),
  // stippled grips and furniture
  poly: (color = 0x2a2b2e) => mat('polymer', { color, roughness: 0.8 }),
  // baked enamel with a lacquer coat
  paint: (color) => mat('paint', { color, metalness: 0.1, roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.18 }),
  // oiled and varnished walnut
  wood: () => mat('walnut', { roughness: 0.55, clearcoat: 0.4, clearcoatRoughness: 0.3, normalScale: 0.8 }),
  brass: () => mat('gold', { metalness: 1, roughness: 0.3 }),
  candy: () => mat('candy', { roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 }),
};
// clear and tinted glass / ice
const glassMat = (color, opacity, extra = {}) => new THREE.MeshPhysicalMaterial({ color, transparent: true, opacity, roughness: 0.04, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.03, depthWrite: false, ...extra });

// ------------------------------------------------------------------ viewmodels (forward is -z)
// every block on a gun gets softly rounded edges so it catches a highlight like machined steel
const RB = (w, h, d) => roundedBox(w, h, d, Math.min(0.007, Math.min(w, h, d) * 0.22));
const Mk = (parent, geo, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
  const tex = material.userData.tex, size = TILE[tex];
  // candy keeps the spiral stripes its round parts get from their own UVs
  if (size && (tex !== 'candy' || geo.type === 'BoxGeometry' || geo.type === 'RoundedBoxGeometry' || geo.type === 'ExtrudeGeometry')) geo = projectUV(geo, size * (material.map?.repeat.x || 1));
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
};
// ---- shaped parts
// Real guns are mostly flat parts cut to a side profile (slides, frames, receivers, stocks)
// and round parts turned on a lathe (barrels, muzzles, knobs). Profiles are drawn in the
// gun's side plane as [z, y, cornerRadius?] points; forward is -z.
function rshape(pts, S = new THREE.Shape()) {
  const n = pts.length, P = pts.map((p) => new THREE.Vector2(p[0], p[1]));
  for (let i = 0; i < n; i++) {
    const p = P[i], r = pts[i][2] || 0;
    if (!r) { if (i) S.lineTo(p.x, p.y); else S.moveTo(p.x, p.y); continue; }
    const da = P[(i + n - 1) % n].clone().sub(p), db = P[(i + 1) % n].clone().sub(p);
    const a = p.clone().addScaledVector(da.normalize(), Math.min(r, da.length() / 2));
    const b = p.clone().addScaledVector(db.normalize(), Math.min(r, db.length() / 2));
    if (i) S.lineTo(a.x, a.y); else S.moveTo(a.x, a.y);
    S.quadraticCurveTo(p.x, p.y, b.x, b.y);
  }
  S.closePath();
  return S;
}
// a side profile cut from plate w thick, centred on x = 0 (or x0), its edges bevelled by b;
// holes are more profiles (a trigger guard's opening, a stock's thumbhole)
function side(pts, w, b = 0.003, holes = [], x0 = 0) {
  b = Math.min(b, w * 0.45);
  const s = rshape(pts);
  for (const h of holes) s.holes.push(rshape(h, new THREE.Path()));
  const geo = new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-4, w - 2 * b), bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 5 });
  geo.translate(0, 0, -(w - 2 * b) / 2);
  geo.rotateY(-Math.PI / 2);
  if (x0) geo.translate(x0, 0, 0);
  return geo;
}
// a part turned around the bore line (y = y0, along z): pts are [z, radius], rear to front or back
function turned(pts, y0 = 0, seg = 20) {
  const P = [...pts].sort((a, b) => a[0] - b[0]);
  const geo = new THREE.LatheGeometry(P.map((p) => new THREE.Vector2(Math.max(p[1], 1e-4), p[0])), seg);
  geo.rotateX(Math.PI / 2);
  geo.translate(0, y0, 0);
  return geo;
}
// a dark bore at the muzzle, so the barrel reads as hollow
const bore = (g, r, x, y, z) => Mk(g, new THREE.CircleGeometry(r, 16), new THREE.MeshBasicMaterial({ color: 0x050505 }), x, y, z - 0.0005, 0, Math.PI, 0);
// a row of grooves cut across a part (slide serrations, grip checkering): thin dark ribs
function grooves(g, material, n, x, y, z0, dz, w, h, d = 0.0018) {
  const geo = RB(w, h, d);
  for (let i = 0; i < n; i++) Mk(g, geo, material, x, y, z0 + i * dz);
}
// a screw or pin head on a side face (s = side, +1 right, -1 left)
function pin(g, material, x, y, z, r = 0.0032) {
  return Mk(g, new THREE.CylinderGeometry(r, r, 0.002, 10), material, x, y, z, 0, 0, Math.PI / 2);
}
// a picatinny rail along z, its top at y
function rail(g, material, y, z0, z1, w = 0.022) {
  const L = Math.abs(z1 - z0), zc = (z0 + z1) / 2;
  Mk(g, RB(w * 0.8, 0.006, L), material, 0, y - 0.006, zc);
  const tooth = RB(w, 0.004, 0.0052);
  for (let z = Math.min(z0, z1) + 0.004; z < Math.max(z0, z1) - 0.002; z += 0.01) Mk(g, tooth, material, 0, y - 0.002, z);
}

// the same, cut from a front-view profile [x, y, r?] and extruded d long along the bore
function front(pts, d, b = 0.002, holes = []) {
  b = Math.min(b, d * 0.45);
  const s = rshape(pts);
  for (const h of holes) s.holes.push(rshape(h, new THREE.Path()));
  const geo = new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-4, d - 2 * b), bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 5 });
  geo.translate(0, 0, -(d - 2 * b) / 2);
  return geo;
}
const rrect = (w, h, r, cx = 0, cy = 0) => [[cx - w / 2, cy - h / 2, r], [cx + w / 2, cy - h / 2, r], [cx + w / 2, cy + h / 2, r], [cx - w / 2, cy + h / 2, r]];
// a round bar from a to b (wire stocks, bolt handles, bipod legs)
const _up = new THREE.Vector3(0, 1, 0);
function rod(g, material, r, a, b, seg = 8) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
  const m = Mk(g, new THREE.CylinderGeometry(r, r, d.length(), seg), material, (A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  m.quaternion.setFromUnitVectors(_up, d.normalize());
  return m;
}
// a pistol grip hanging from (z0, y0): h tall, d deep, raked back by k (z per y), with finger grooves
function gripPts(z0, y0, h, d, k = 0.25, fingers = true) {
  const P = (t, off = 0) => [z0 + h * k * t + off, y0 - h * t];
  const pts = [[z0, y0]];
  if (fingers) pts.push([...P(0.32, 0.004), 0.012], [...P(0.55, -0.002), 0.012], [...P(0.78, 0.004), 0.012]);
  pts.push([...P(1), 0.008], [z0 + h * k + d + 0.004, y0 - h - 0.002, 0.008], [z0 + d + h * k * 0.4 + 0.006, y0 - h * 0.4, 0.04], [z0 + d, y0, 0.006]);
  return pts;
}
// a trigger guard bow from zf (front) back to zr, hanging under y0, and the trigger inside it
function trigGuard(g, material, zf, zr, y0, dy = 0.03, w = 0.011) {
  const t = 0.0055;
  const outer = [[zf, y0 + 0.006], [zf - 0.002, y0 - dy * 0.6, 0.012], [zf + 0.014, y0 - dy, 0.008], [zr, y0 - dy, 0.003], [zr, y0 + 0.006]];
  const hole = [[zf + t, y0], [zf + t - 0.001, y0 - dy * 0.58, 0.009], [zf + 0.016, y0 - dy + t, 0.006], [zr - 0.004, y0 - dy + t, 0.003], [zr - 0.004, y0]];
  Mk(g, side(outer, w, 0.002, [hole]), material);
}
function trigger(g, material, z, y0, h = 0.022) {
  Mk(g, side([[z + 0.003, y0 + 0.002], [z - 0.003, y0 - h * 0.55, 0.006], [z + 0.002, y0 - h, 0.003], [z + 0.006, y0 - h + 0.001, 0.002], [z + 0.002, y0 - h * 0.55, 0.004], [z + 0.008, y0 + 0.002]], 0.006, 0.0015), material);
}

let knitMat = null;
const knit = () => {
  if (!knitMat) {
    const rep = (t) => { if (!t) return null; const c = t.clone(); c.repeat.set(2, 1.5); c.needsUpdate = true; return c; };
    knitMat = new THREE.MeshPhysicalMaterial({
      map: rep(TX.knit), normalMap: rep(TX.knit_n), roughnessMap: rep(TX.knit_r), roughness: 1,
      // wool fibres scatter a soft rim of light
      sheen: 1, sheenRoughness: 0.55, sheenColor: 0x8a7070,
    });
  }
  return knitMat;
};
function mittens(g, right, left) {
  const k = knit(), cuff = mat('felt', { color: 0xffffff, sheen: 1, sheenRoughness: 0.6, sheenColor: 0x9098a0 });
  // remembered so the third-person model can hide them and put its own hands here
  g.userData.hands = { right, left };
  const mitts = g.userData.mitts = [];
  const r = Mk(g, new THREE.SphereGeometry(0.04, 16, 12), k, ...right);
  r.scale.set(1.0, 1.25, 1.15);
  mitts.push(r, Mk(g, new THREE.CylinderGeometry(0.036, 0.038, 0.05, 16), cuff, right[0], right[1] - 0.05, right[2] + 0.035, 0.6));
  if (left) {
    const l = Mk(g, new THREE.SphereGeometry(0.04, 16, 12), k, ...left); l.scale.set(1.15, 1.0, 1.25);
    mitts.push(l, Mk(g, new THREE.CylinderGeometry(0.036, 0.038, 0.05, 16), cuff, left[0] - 0.02, left[1] - 0.04, left[2] + 0.04, 0.5, 0, 0.5));
  }
}

// ---- sights
// glowing reticles drawn on canvas: a holo ring + dot, or a rocket chevron
const reticleCache = {};
function reticleMat(kind, color) {
  const key = kind + color;
  if (reticleCache[key]) return reticleCache[key];
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.strokeStyle = x.fillStyle = '#fff';
  x.shadowColor = '#fff'; x.shadowBlur = 6;
  x.translate(64, 64);
  if (kind === 'chevron') {
    x.lineWidth = 6; x.lineJoin = 'round';
    x.beginPath(); x.moveTo(-22, 16); x.lineTo(0, -4); x.lineTo(22, 16); x.stroke();
    x.beginPath(); x.arc(0, -16, 4.5, 0, Math.PI * 2); x.fill();
    for (const y of [30, 42]) { x.fillRect(-12, y, 24, 4); }
  } else {
    x.lineWidth = 4;
    x.beginPath(); x.arc(0, 0, 46, 0, Math.PI * 2); x.stroke();
    for (let i = 0; i < 4; i++) { x.rotate(Math.PI / 2); x.fillRect(-2, -58, 4, 12); }
    x.beginPath(); x.arc(0, 0, 5.5, 0, Math.PI * 2); x.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return (reticleCache[key] = new THREE.MeshBasicMaterial({ map: t, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide }));
}
const glowDot = (g, color, x, y, z, r = 0.0042) => Mk(g, new THREE.SphereGeometry(r, 8, 6), new THREE.MeshBasicMaterial({ color, toneMapped: false }), x, y, z);
// a little reflex sight: a rounded hood on a clamp base, tinted glass and a reticle centred at (x, y, z)
function reflexSight(g, x, y, z, color, kind = 'dot', size = 1) {
  const dark = F.gun();
  const W = 0.068 * size, H = 0.056 * size, T = 0.007, D = 0.05;
  const yt = y - H / 2 - T, yb = yt - 0.016;
  // hood: a window frame, thicker on top where the battery sits
  Mk(g, front(rrect(W + 2 * T, H + 2 * T + 0.006, 0.012, 0, 0.003), D, 0.0025, [rrect(W, H, 0.008)]), dark, x, y, z);
  // clamp base, chamfered at both ends, with its cross-bolt knob on the left
  Mk(g, side([[z + D / 2 + 0.012, yb], [z + D / 2 + 0.004, yt + 0.002, 0.004], [z - D / 2, yt + 0.002, 0.004], [z - D / 2 - 0.008, yb]], W + 2 * T + 0.006, 0.003, [], x), dark);
  Mk(g, new THREE.CylinderGeometry(0.0075, 0.0075, 0.008, 14), F.steel(), x - (W / 2 + T + 0.007), yb + 0.007, z + 0.008, 0, 0, Math.PI / 2);
  // brightness buttons at the back
  for (const s of [-1, 1]) Mk(g, RB(0.012, 0.006, 0.008), F.poly(), x + s * 0.014, yt + 0.004, z + D / 2 + 0.002);
  // front edge of the hood gets a festive trim
  Mk(g, front(rrect(W + 2 * T + 0.003, H + 2 * T + 0.009, 0.013, 0, 0.003), 0.004, 0.001, [rrect(W + 0.002, H + 0.002, 0.009)]), F.brass(), x, y, z - D / 2 - 0.001);
  const glass = glassMat(0x9fd8ff, 0.14, { metalness: 0.4 });
  Mk(g, new THREE.PlaneGeometry(W, H), glass, x, y, z - D / 2 + 0.004);
  const s = kind === 'chevron' ? 0.05 : 0.032;
  return Mk(g, new THREE.PlaneGeometry(s * size, s * size), reticleMat(kind, color), x, y, z);
}

function vmPistol() {
  // a full-size service pistol: peppermint slide on a red polymer frame
  const g = new THREE.Group();
  const candy = F.candy(), red = F.poly(0xa8101e), gold = F.brass(), blk = F.gun(), steel = F.steel(), cut = F.paint(0xb02838);
  // slide: flat top, chamfered nose, cut down at the rear for the hammer
  Mk(g, side([[0.032, 0.036], [0.032, 0.072, 0.004], [0.024, 0.078, 0.003], [-0.2, 0.078, 0.005], [-0.218, 0.068, 0.004], [-0.218, 0.036]], 0.032, 0.004), candy);
  // rear and front cocking serrations on both flanks
  for (const sx of [-1, 1]) {
    grooves(g, cut, 7, sx * 0.0161, 0.056, -0.002, 0.0055, 0.0012, 0.028, 0.0011);
  }
  // ejection port on the right, with the gold barrel hood showing through it
  Mk(g, RB(0.002, 0.018, 0.05), blk, 0.0158, 0.062, -0.05);
  Mk(g, RB(0.004, 0.012, 0.044), gold, 0.0152, 0.064, -0.05);
  // barrel crown and bore at the nose
  Mk(g, turned([[-0.219, 0.0095], [-0.224, 0.0095], [-0.224, 0.006]], 0.057), gold);
  bore(g, 0.0058, 0, 0.057, -0.224);
  // frame: dust cover with an accessory rail, trigger guard, angled grip and beavertail
  Mk(g, side([
    [0.05, 0.037, 0.004], [-0.214, 0.037], [-0.214, 0.014, 0.004], [-0.098, 0.014, 0.004], [-0.103, -0.012, 0.012],
    [-0.08, -0.028, 0.01], [-0.032, -0.028, 0.004], [-0.004, -0.108, 0.006], [0.05, -0.108, 0.006],
    [0.036, -0.006, 0.012], [0.064, 0.022, 0.008],
  ], 0.03, 0.0035, [[[-0.088, 0.011, 0.003], [-0.091, -0.008, 0.009], [-0.076, -0.019, 0.006], [-0.038, -0.019, 0.004], [-0.031, 0.011, 0.002]]]), red);
  for (const z of [-0.2, -0.185, -0.17, -0.155]) Mk(g, RB(0.032, 0.004, 0.006), blk, 0, 0.013, z);
  // stippled grip panels with a peppermint medallion, and finger grooves on the front strap
  for (const sx of [-1, 1]) {
    Mk(g, side([[-0.024, 0.004, 0.004], [0.002, -0.096, 0.006], [0.038, -0.096, 0.006], [0.026, 0.004, 0.006]], 0.002, 0.0008, [], sx * 0.0155), F.poly(0x8a0d18));
    Mk(g, new THREE.CylinderGeometry(0.0125, 0.0125, 0.003, 24), candy, sx * 0.0168, -0.04, 0.014, 0, 0, Math.PI / 2);
    Mk(g, new THREE.TorusGeometry(0.0128, 0.0016, 6, 24), gold, sx * 0.0172, -0.04, 0.014, 0, Math.PI / 2, 0);
  }
  // magazine floor plate
  Mk(g, side([[-0.006, -0.104, 0.002], [-0.008, -0.115, 0.003], [0.054, -0.115, 0.003], [0.052, -0.104, 0.002]], 0.032, 0.003), gold);
  // trigger: a curved blade in the guard
  Mk(g, side([[-0.054, 0.012], [-0.06, -0.002, 0.006], [-0.055, -0.013, 0.003], [-0.05, -0.012, 0.002], [-0.053, -0.003, 0.004], [-0.047, 0.012]], 0.006, 0.0015), steel);
  // hammer, slide stop, takedown lever and pins
  Mk(g, side([[0.028, 0.05], [0.04, 0.072, 0.004], [0.05, 0.07, 0.003], [0.046, 0.05]], 0.01, 0.002), blk);
  Mk(g, side([[-0.04, 0.034, 0.002], [-0.096, 0.034, 0.003], [-0.096, 0.027, 0.003], [-0.03, 0.025, 0.003]], 0.003, 0.0008, [], -0.0165), blk);
  pin(g, blk, -0.0165, 0.03, -0.098, 0.0035);
  pin(g, blk, -0.0157, 0.022, -0.115, 0.0028);
  pin(g, steel, -0.0157, 0.02, 0.02, 0.0024); pin(g, steel, 0.0157, 0.02, 0.02, 0.0024);
  // three-dot sights in dovetails: a front post and a notched rear blade
  Mk(g, side([[-0.21, 0.078], [-0.207, 0.091, 0.002], [-0.199, 0.091, 0.002], [-0.196, 0.078]], 0.0055, 0.001), blk);
  glowDot(g, 0xff4060, 0, 0.0865, -0.2075, 0.0026);
  for (const sx of [-1, 1]) {
    Mk(g, side([[0.024, 0.078], [0.022, 0.092, 0.002], [0.008, 0.092, 0.001], [0.004, 0.078]], 0.0095, 0.0012, [], sx * 0.0078), blk);
    glowDot(g, 0x50ff90, sx * 0.0078, 0.0865, 0.0035, 0.0024);
  }
  mittens(g, [0, -0.048, 0.026], [-0.032, -0.066, -0.004]);
  return { g, muzzle: new THREE.Vector3(0, 0.057, -0.226), sightY: 0.0865, hip: [0.25, -0.2, -0.47], ads: -0.3 };
}
function vmFlurry() {
  // a drum-fed submachine gun: enamelled receiver, perforated barrel jacket, wire stock
  const g = new THREE.Group();
  const ice = F.paint(0xcfe6f5), dark = F.gun(0xc0cce0), blk = F.gun(), grip = F.poly(0x3a4250), steel = F.steel();
  const snow = mat('snow', { roughness: 0.8 });
  Mk(g, side([[0.1, 0.02, 0.006], [0.1, 0.078, 0.01], [0.085, 0.087, 0.004], [-0.19, 0.087, 0.004], [-0.205, 0.075, 0.004], [-0.205, 0.02, 0.004]], 0.05, 0.005), ice);
  rail(g, dark, 0.095, 0.08, -0.18, 0.024);
  // ejection port right, cocking slot and knob left
  Mk(g, RB(0.002, 0.016, 0.05), blk, 0.0252, 0.06, -0.07);
  Mk(g, RB(0.002, 0.006, 0.1), blk, -0.0252, 0.07, -0.04);
  rod(g, steel, 0.0045, [-0.025, 0.07, -0.01], [-0.042, 0.07, -0.01]);
  Mk(g, new THREE.SphereGeometry(0.0075, 12, 8), steel, -0.044, 0.07, -0.01);
  for (const z of [0.07, -0.18]) { pin(g, blk, -0.0255, 0.03, z); pin(g, blk, 0.0255, 0.03, z); }
  // perforated cooling jacket, barrel and a slotted compensator
  Mk(g, turned([[-0.205, 0.026], [-0.21, 0.024], [-0.4, 0.024], [-0.405, 0.019]], 0.05, 24), dark);
  const hole = new THREE.CircleGeometry(0.0055, 12), holeM = new THREE.MeshBasicMaterial({ color: 0x080a10 });
  for (let z = -0.23; z > -0.39; z -= 0.026) {
    for (const sx of [-1, 1]) Mk(g, hole, holeM, sx * 0.0243, 0.05, z, 0, sx * Math.PI / 2, 0);
    Mk(g, hole, holeM, 0, 0.0743, z + 0.013, -Math.PI / 2, 0, 0);
  }
  Mk(g, turned([[-0.405, 0.012], [-0.43, 0.012]], 0.05), blk);
  Mk(g, turned([[-0.43, 0.0165], [-0.468, 0.0165], [-0.472, 0.013]], 0.05), steel);
  for (const z of [-0.44, -0.452]) Mk(g, RB(0.016, 0.003, 0.005), holeM, 0, 0.066, z);
  bore(g, 0.008, 0, 0.05, -0.472);
  // the drum: a glass canister of packed snowballs between two steel faces, on a feed neck
  Mk(g, side([[-0.03, 0.022], [-0.13, 0.022], [-0.125, 0.0, 0.003], [-0.035, 0.0, 0.003]], 0.044, 0.004), blk);
  const dc = [0, -0.05, -0.085];
  Mk(g, new THREE.CylinderGeometry(0.076, 0.076, 0.05, 32, 1, true), glassMat(0xaaddff, 0.3, { side: THREE.DoubleSide }), ...dc, 0, 0, Math.PI / 2);
  for (const sx of [-1, 1]) {
    Mk(g, new THREE.TorusGeometry(0.075, 0.007, 8, 32), dark, sx * 0.026, dc[1], dc[2], 0, Math.PI / 2, 0);
    Mk(g, new THREE.CylinderGeometry(0.02, 0.02, 0.006, 20), dark, sx * 0.027, dc[1], dc[2], 0, 0, Math.PI / 2);
  }
  // winding key on the left face
  Mk(g, side([[-0.07, -0.04, 0.004], [-0.1, -0.04, 0.004], [-0.1, -0.06, 0.004], [-0.07, -0.06, 0.004]], 0.005, 0.0015, [], -0.033), F.brass());
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; Mk(g, new THREE.SphereGeometry(0.019, 10, 8), snow, (i % 2 ? -1 : 1) * 0.009, dc[1] + Math.sin(a) * 0.05, dc[2] + Math.cos(a) * 0.05); }
  // pistol grip, guard and trigger behind the drum; a vertical foregrip under the jacket
  trigGuard(g, blk, 0.0, 0.05, 0.02, 0.032);
  trigger(g, steel, 0.024, 0.018);
  Mk(g, side(gripPts(0.046, 0.022, 0.12, 0.04, 0.22), 0.034, 0.005), grip);
  Mk(g, side([[-0.27, 0.028], [-0.34, 0.028], [-0.336, 0.018, 0.003], [-0.274, 0.018, 0.003]], 0.03, 0.003), blk);
  Mk(g, side([[-0.285, 0.02], [-0.292, -0.065, 0.01], [-0.332, -0.067, 0.01], [-0.326, 0.02]], 0.032, 0.006), grip);
  for (let i = 0; i < 4; i++) Mk(g, RB(0.034, 0.003, 0.004), blk, 0, -0.005 - i * 0.014, -0.287 - i * 0.0012);
  // folding wire stock with a rubber butt
  for (const sx of [-1, 1]) {
    rod(g, steel, 0.004, [sx * 0.017, 0.07, 0.1], [sx * 0.017, 0.03, 0.28]);
    rod(g, steel, 0.004, [sx * 0.017, 0.028, 0.1], [sx * 0.017, -0.06, 0.28]);
  }
  Mk(g, side([[0.272, 0.042, 0.008], [0.29, 0.042, 0.006], [0.296, -0.075, 0.006], [0.278, -0.075, 0.008]], 0.042, 0.006), grip);
  const reticle = reflexSight(g, 0, 0.145, -0.06, 0xff3a4a, 'dot');
  mittens(g, [0, -0.045, 0.085], [0, -0.03, -0.31]);
  return { g, muzzle: new THREE.Vector3(0, 0.05, -0.475), sightY: 0.145, hip: [0.26, -0.24, -0.47], ads: -0.34, reticle };
}
function vmBauble() {
  // a pump-action shotgun: red enamel receiver, vent-ribbed barrel, walnut pump and stock,
  // and a glass bauble capping the magazine tube
  const g = new THREE.Group();
  const gold = F.brass(), wood = F.wood(), blk = F.gun(), steel = F.steel(), red = F.paint(0x8e0f1c);
  Mk(g, side([[0.06, 0.0, 0.004], [0.06, 0.066, 0.014], [0.04, 0.08, 0.006], [-0.16, 0.08, 0.004], [-0.166, 0.074, 0.002], [-0.166, 0.0, 0.003]], 0.046, 0.004), red);
  Mk(g, side([[-0.135, 0.02, 0.01], [-0.135, 0.062, 0.01], [0.022, 0.062, 0.01], [0.022, 0.02, 0.01]], 0.0016, 0.0005, [[[-0.131, 0.024, 0.007], [-0.131, 0.058, 0.007], [0.018, 0.058, 0.007], [0.018, 0.024, 0.007]]], -0.0232), gold);
  Mk(g, RB(0.002, 0.024, 0.065), blk, 0.0232, 0.05, -0.075);
  Mk(g, RB(0.03, 0.003, 0.12), blk, 0, 0.0005, -0.06);
  for (const z of [0.035, -0.145]) { pin(g, gold, -0.0235, 0.012, z); pin(g, gold, 0.0235, 0.012, z); }
  // barrel with a ventilated rib and a glowing bead
  Mk(g, turned([[-0.62, 0.0135], [-0.617, 0.0165], [-0.2, 0.0165], [-0.17, 0.019], [-0.166, 0.019]], 0.062, 24), blk);
  bore(g, 0.012, 0, 0.062, -0.62);
  Mk(g, RB(0.012, 0.003, 0.44), gold, 0, 0.0845, -0.395);
  for (let z = -0.19; z > -0.61; z -= 0.04) Mk(g, RB(0.004, 0.006, 0.006), gold, 0, 0.08, z);
  Mk(g, RB(0.004, 0.006, 0.004), gold, 0, 0.088, -0.61);
  glowDot(g, 0xffe070, 0, 0.091, -0.61, 0.0042);
  // ghost-ring rear sight with protective ears
  Mk(g, new THREE.TorusGeometry(0.011, 0.003, 8, 24), blk, 0, 0.091, 0.02);
  Mk(g, RB(0.036, 0.008, 0.018), blk, 0, 0.083, 0.02);
  for (const sx of [-1, 1]) Mk(g, RB(0.005, 0.022, 0.016), blk, sx * 0.016, 0.092, 0.02);
  // magazine tube, barrel clamp and the bauble cap
  Mk(g, turned([[-0.505, 0.0125], [-0.166, 0.0125]], 0.03), blk);
  Mk(g, side([[-0.488, 0.08, 0.004], [-0.5, 0.08, 0.004], [-0.5, 0.016, 0.006], [-0.488, 0.016, 0.006]], 0.03, 0.003), steel);
  Mk(g, turned([[-0.516, 0.008], [-0.505, 0.009]], 0.03), gold);
  Mk(g, new THREE.SphereGeometry(0.02, 24, 16), F.paint(0xc0182a), 0, 0.03, -0.534);
  Mk(g, new THREE.TorusGeometry(0.006, 0.0018, 6, 12), gold, 0, 0.03, -0.5135, 0, Math.PI / 2, 0);
  // the pump: a grooved walnut forend on two action bars
  const pts = [[-0.085, 0.02], [-0.078, 0.026]];
  for (let i = 0; i < 9; i++) { const z = -0.066 + i * 0.015; pts.push([z, 0.026], [z + 0.004, 0.0235], [z + 0.009, 0.0235], [z + 0.013, 0.026]); }
  pts.push([0.078, 0.026], [0.085, 0.021]);
  const pump = Mk(g, turned(pts, 0, 24), wood, 0, 0.03, -0.28);
  for (const sx of [-1, 1]) Mk(pump, RB(0.003, 0.007, 0.08), steel, sx * 0.016, 0.004, 0.11);
  // brass guard, trigger and a pistol-grip stock with a rubber pad
  trigGuard(g, gold, -0.002, 0.058, 0.0, 0.03, 0.013);
  trigger(g, steel, 0.024, -0.002);
  // the comb drops away from the rib, so aiming looks along the barrel and not into the butt
  Mk(g, side([[0.055, 0.075, 0.004], [0.1, 0.064, 0.02], [0.36, 0.018, 0.01], [0.372, 0.015, 0.003], [0.375, -0.118, 0.006], [0.36, -0.122, 0.008],
    [0.22, -0.064, 0.06], [0.158, -0.046, 0.02], [0.146, -0.1, 0.008], [0.11, -0.104, 0.008], [0.07, -0.012, 0.02], [0.055, 0.0, 0.004]], 0.042, 0.006), wood);
  Mk(g, side([[0.371, 0.018, 0.006], [0.391, 0.018, 0.006], [0.395, -0.121, 0.006], [0.375, -0.123, 0.006]], 0.044, 0.006), F.poly(0x1a1a1a));
  Mk(g, side([[0.367, 0.018], [0.373, 0.018], [0.377, -0.122], [0.371, -0.122]], 0.0445, 0.002), F.paint(0xf2f2f2));
  mittens(g, [0, -0.055, 0.122], [0, -0.005, -0.28]);
  return { g, muzzle: new THREE.Vector3(0, 0.062, -0.62), sightY: 0.091, hip: [0.26, -0.25, -0.45], ads: -0.38, pump };
}
function vmCandle() {
  // a recoilless launcher: paper-wrapped firework tube with a steel venturi, two grips and a shoulder pad
  const g = new THREE.Group();
  const tube = mat('wrap_red', { roughness: 0.55, clearcoat: 0.5, clearcoatRoughness: 0.25 });
  const gold = F.brass(), grip = F.poly(), blk = F.gun(), steel = F.steel();
  const Y = 0.07;
  Mk(g, turned([[-0.548, 0.068], [0.12, 0.068]], Y, 32), tube);
  Mk(g, turned([[-0.585, 0.071], [-0.582, 0.075], [-0.55, 0.075], [-0.546, 0.071]], Y, 32), gold);
  Mk(g, turned([[0.115, 0.071], [0.14, 0.064], [0.2, 0.08], [0.212, 0.08], [0.214, 0.075]], Y, 32), blk);
  bore(g, 0.06, 0, Y, -0.57);
  Mk(g, new THREE.CircleGeometry(0.06, 24), new THREE.MeshBasicMaterial({ color: 0x050505 }), 0, Y, 0.16);
  for (const z of [-0.45, -0.17, 0.08]) Mk(g, new THREE.TorusGeometry(0.069, 0.006, 8, 32), gold, 0, Y, z);
  const tip = Mk(g, new THREE.ConeGeometry(0.05, 0.12, 20), gold, 0, Y, -0.6, -Math.PI / 2);
  // grip rail under the tube, pistol grip and guard, a front grip and a shoulder pad
  Mk(g, side([[0.04, 0.006], [-0.36, 0.006], [-0.36, -0.01, 0.004], [0.04, -0.01, 0.004]], 0.034, 0.004), blk);
  trigGuard(g, blk, -0.07, -0.012, -0.008, 0.03);
  trigger(g, steel, -0.044, -0.01);
  Mk(g, side(gripPts(-0.014, -0.006, 0.11, 0.04, 0.2), 0.034, 0.005), grip);
  Mk(g, side(gripPts(-0.35, -0.006, 0.1, 0.036, 0.1, false), 0.032, 0.005), grip);
  Mk(g, side([[0.04, 0.006], [0.16, 0.006], [0.15, -0.028, 0.015], [0.06, -0.03, 0.015]], 0.05, 0.008), F.poly(0x1c1c20));
  for (const z of [-0.2, 0.02]) for (const sx of [-1, 1]) pin(g, gold, sx * 0.0175, -0.002, z, 0.003);
  // side-mounted sight so the tube sits off to the right instead of filling the view
  Mk(g, side([[-0.06, 0.07], [-0.18, 0.07], [-0.17, 0.095, 0.006], [-0.07, 0.095, 0.006]], 0.016, 0.003, [], -0.072), blk);
  Mk(g, RB(0.05, 0.01, 0.1), blk, -0.098, 0.088, -0.12);
  const reticle = reflexSight(g, -0.115, 0.122, -0.12, 0x50ff90, 'chevron', 1.1);
  mittens(g, [0, -0.06, 0.012], [0, -0.05, -0.33]);
  return { g, muzzle: new THREE.Vector3(0, Y, -0.6), sightY: 0.122, sightX: -0.115, hip: [0.28, -0.26, -0.43], ads: -0.4, tip, reticle };
}
function vmIcicle() {
  // a bolt-action precision rifle: steel action in a thumbhole chassis, a long scope,
  // and a barrel grown from clear ice with a frozen core
  const g = new THREE.Group();
  const ice = glassMat(0xcff4ff, 0.8, { normalMap: TX.ice_n, roughnessMap: TX.ice_r, roughness: 0.12, depthWrite: true });
  const core = glowMat(0x60e0ff).clone();
  const dark = F.gun(0xa8bcd8), blk = F.gun(), steel = F.steel(), stock = F.poly(0x2a3442), gold = F.brass();
  // round action, bolt shroud and bolt handle with an ice knob
  Mk(g, turned([[-0.14, 0.016], [-0.135, 0.02], [0.07, 0.02], [0.076, 0.016], [0.1, 0.014], [0.106, 0.008]], 0.06, 24), dark);
  Mk(g, RB(0.002, 0.014, 0.06), blk, 0.0195, 0.066, -0.03);
  rod(g, steel, 0.0045, [0.015, 0.064, 0.05], [0.045, 0.036, 0.058]);
  Mk(g, new THREE.SphereGeometry(0.011, 16, 12), ice, 0.048, 0.033, 0.059);
  // thumbhole chassis with a knitted cheek pad and rubber butt
  Mk(g, side([[-0.32, 0.044, 0.006], [0.085, 0.044, 0.004], [0.12, 0.068, 0.02], [0.38, 0.072, 0.008], [0.39, 0.066, 0.004], [0.392, -0.085, 0.008], [0.37, -0.09, 0.006],
    [0.25, -0.046, 0.03], [0.165, -0.04, 0.02], [0.148, -0.105, 0.01], [0.108, -0.107, 0.01], [0.078, -0.012, 0.015], [-0.32, 0.004, 0.006]], 0.05, 0.006,
  [[[0.178, 0.044, 0.012], [0.3, 0.044, 0.015], [0.29, -0.022, 0.015], [0.18, -0.024, 0.012]]]), stock);
  Mk(g, side([[0.15, 0.068], [0.33, 0.07], [0.33, 0.088, 0.008], [0.15, 0.086, 0.008]], 0.044, 0.006), knit());
  Mk(g, side([[0.388, 0.07, 0.006], [0.405, 0.07, 0.006], [0.407, -0.086, 0.006], [0.39, -0.088, 0.006]], 0.052, 0.006), F.poly(0x161a20));
  trigGuard(g, steel, 0.016, 0.078, 0.004, 0.028, 0.012);
  trigger(g, steel, 0.042, 0.004);
  Mk(g, side([[-0.062, 0.006], [0.002, 0.006], [-0.002, -0.045, 0.003], [-0.066, -0.045, 0.003]], 0.034, 0.003), blk);
  Mk(g, side([[-0.068, -0.043, 0.002], [0.004, -0.043, 0.002], [0.002, -0.052, 0.003], [-0.07, -0.052, 0.003]], 0.036, 0.002), gold);
  // folded bipod under the fore-end
  Mk(g, RB(0.034, 0.012, 0.02), blk, 0, 0.0, -0.3);
  for (const sx of [-1, 1]) rod(g, blk, 0.0045, [sx * 0.012, -0.004, -0.3], [sx * 0.012, -0.004, -0.14]);
  // ice barrel: a six-sided crystal round a glowing core, through a steel barrel nut, ending in a brake
  Mk(g, turned([[-0.18, 0.02], [-0.14, 0.022]], 0.06, 20), steel);
  Mk(g, new THREE.CylinderGeometry(0.014, 0.022, 0.52, 6), ice, 0, 0.06, -0.42, -Math.PI / 2);
  Mk(g, new THREE.CylinderGeometry(0.0075, 0.0075, 0.56, 8), core, 0, 0.06, -0.42, Math.PI / 2);
  Mk(g, turned([[-0.74, 0.013], [-0.738, 0.019], [-0.685, 0.019], [-0.68, 0.016]], 0.06, 20), dark);
  for (const z of [-0.7, -0.722]) for (const sx of [-1, 1]) Mk(g, RB(0.003, 0.012, 0.008), new THREE.MeshBasicMaterial({ color: 0x050608 }), sx * 0.0185, 0.06, z);
  bore(g, 0.009, 0, 0.06, -0.74);
  // scope: objective bell, tube, turrets and eyepiece on two rings
  const SY = 0.13;
  Mk(g, turned([[-0.24, 0.026], [-0.236, 0.031], [-0.19, 0.031], [-0.165, 0.0165], [0.04, 0.0165], [0.065, 0.021], [0.115, 0.022], [0.12, 0.018]], SY, 28), blk);
  Mk(g, new THREE.CylinderGeometry(0.012, 0.012, 0.016, 20), gold, 0, SY + 0.024, -0.05);
  Mk(g, new THREE.CylinderGeometry(0.011, 0.011, 0.016, 20), gold, 0.024, SY, -0.05, 0, 0, Math.PI / 2);
  Mk(g, new THREE.CylinderGeometry(0.009, 0.009, 0.012, 16), blk, -0.022, SY, -0.05, 0, 0, Math.PI / 2);
  Mk(g, RB(0.022, 0.012, 0.03), blk, 0, SY + 0.012, -0.05);
  for (const z of [-0.12, 0.015]) {
    Mk(g, front(rrect(0.046, 0.046, 0.023), 0.016, 0.002, [rrect(0.033, 0.033, 0.0165)]), dark, 0, SY, z);
    Mk(g, front([[-0.015, 0.078], [0.015, 0.078], [0.011, SY - 0.017], [-0.011, SY - 0.017]], 0.016, 0.002), dark, 0, 0, z);
    for (const sx of [-1, 1]) Mk(g, new THREE.CylinderGeometry(0.0035, 0.0035, 0.008, 10), F.steel(), sx * 0.024, SY - 0.012, z, 0, 0, Math.PI / 2);
  }
  Mk(g, new THREE.CircleGeometry(0.018, 20), new THREE.MeshBasicMaterial({ color: 0x3aa8d8, toneMapped: false }), 0, SY, 0.121);
  Mk(g, new THREE.CircleGeometry(0.027, 20), new THREE.MeshStandardMaterial({ color: 0x80e8ff, metalness: 0.9, roughness: 0.05, emissive: 0x1a5070 }), 0, SY, -0.238, 0, Math.PI, 0);
  mittens(g, [0, -0.05, 0.128], [0, -0.012, -0.22]);
  return { g, muzzle: new THREE.Vector3(0, 0.06, -0.745), sightY: SY, hip: [0.26, -0.24, -0.46], ads: -0.25, core };
}
function vmCane() {
  const g = new THREE.Group();
  const candy = F.candy();
  Mk(g, new THREE.CylinderGeometry(0.03, 0.03, 0.7, 16), candy, 0, 0.35, 0);
  Mk(g, new THREE.TorusGeometry(0.1, 0.03, 10, 16, Math.PI), candy, -0.1, 0.7, 0);
  mittens(g, [0, 0.02, 0.0]);
  return g;
}
function vmRifle() {
  // a nutcracker-red assault rifle: stamped receiver, wooden furniture, curved magazine
  const g = new THREE.Group();
  const red = F.paint(0xb3121f), gold = F.brass(), wood = F.wood(), blk = F.gun(), steel = F.steel();
  // receiver ends just behind the rear sight, so aiming doesn't put a red slab under your eye
  Mk(g, side([[0.045, 0.018, 0.004], [0.045, 0.08, 0.008], [0.03, 0.092, 0.005], [-0.18, 0.092, 0.006], [-0.2, 0.08, 0.004], [-0.21, 0.074, 0.002], [-0.21, 0.022, 0.004], [-0.17, 0.016, 0.004]], 0.05, 0.005), red);
  Mk(g, RB(0.052, 0.0014, 0.2), blk, 0, 0.071, -0.075);
  for (const z of [0.03, 0.012, -0.15, -0.19]) { pin(g, gold, -0.0255, 0.03, z, 0.0026); pin(g, gold, 0.0255, 0.03, z, 0.0026); }
  // ejection port, charging handle and the long safety lever on the right
  Mk(g, RB(0.002, 0.018, 0.06), blk, 0.0252, 0.062, -0.07);
  Mk(g, RB(0.016, 0.009, 0.012), steel, 0.032, 0.064, -0.125);
  Mk(g, side([[-0.015, 0.062], [-0.11, 0.054, 0.003], [-0.11, 0.047, 0.003], [-0.015, 0.054]], 0.003, 0.001, [], 0.0265), steel);
  // barrel, gas block and tube, slanted muzzle brake, front sight base
  Mk(g, turned([[-0.62, 0.011], [-0.21, 0.013]], 0.05, 20), blk);
  Mk(g, turned([[-0.672, 0.012], [-0.668, 0.0145], [-0.62, 0.0145]], 0.05, 20), blk);
  bore(g, 0.0075, 0, 0.05, -0.672);
  Mk(g, side([[-0.42, 0.04, 0.003], [-0.455, 0.04, 0.003], [-0.448, 0.092, 0.006], [-0.42, 0.092, 0.004]], 0.026, 0.004), blk);
  Mk(g, turned([[-0.43, 0.0105], [-0.36, 0.0105]], 0.08, 16), blk);
  Mk(g, side([[-0.585, 0.055], [-0.615, 0.055], [-0.612, 0.084, 0.003], [-0.588, 0.084, 0.003]], 0.016, 0.003), blk);
  // wooden handguards held by gold bands
  Mk(g, side([[-0.215, 0.07], [-0.36, 0.07], [-0.36, 0.09, 0.01], [-0.215, 0.094, 0.008]], 0.034, 0.008), wood);
  Mk(g, side([[-0.215, 0.072], [-0.39, 0.072], [-0.39, 0.034, 0.008], [-0.37, 0.022, 0.01], [-0.24, 0.022, 0.01], [-0.215, 0.03, 0.004]], 0.056, 0.008), wood);
  for (const z of [-0.21, -0.395]) Mk(g, RB(0.06, 0.058, 0.008), gold, 0, 0.049, z);
  // curved magazine with a gold floor plate
  const mag = [[-0.1, 0.02], [-0.158, 0.02], [-0.168, -0.05, 0.08], [-0.2, -0.148, 0.006], [-0.153, -0.168, 0.006], [-0.116, -0.068, 0.08]];
  Mk(g, side(mag, 0.028, 0.003), blk);
  Mk(g, side([[-0.206, -0.146, 0.003], [-0.15, -0.17, 0.003], [-0.152, -0.178, 0.003], [-0.208, -0.155, 0.003]], 0.032, 0.002), gold);
  // guard, trigger, pistol grip
  trigGuard(g, steel, -0.09, -0.018, 0.018, 0.028, 0.01);
  trigger(g, steel, -0.06, 0.016);
  Mk(g, side(gripPts(-0.018, 0.02, 0.115, 0.038, 0.24), 0.032, 0.005), F.poly());
  // stock drops away from the sight line so it sits below the view when aiming, not under your eye
  Mk(g, side([[0.04, 0.086, 0.004], [0.1, 0.07, 0.01], [0.33, 0.006, 0.008], [0.34, 0.004], [0.345, -0.11], [0.33, -0.114, 0.006], [0.15, -0.036, 0.06], [0.06, 0.012, 0.01], [0.04, 0.016, 0.004]], 0.044, 0.006), wood);
  Mk(g, side([[0.338, 0.008, 0.004], [0.352, 0.007, 0.004], [0.357, -0.112, 0.004], [0.343, -0.116, 0.004]], 0.046, 0.004), blk);
  // nutcracker hat badge on the left of the receiver: seen from the hip, out of the sight line
  const hatM = F.paint(0x161616);
  Mk(g, new THREE.CylinderGeometry(0.019, 0.024, 0.03, 12), hatM, -0.04, 0.055, -0.06, 0, 0, Math.PI / 2);
  Mk(g, new THREE.CylinderGeometry(0.0245, 0.0245, 0.007, 12), gold, -0.029, 0.055, -0.06, 0, 0, Math.PI / 2);
  Mk(g, new THREE.CylinderGeometry(0.02, 0.02, 0.003, 12), F.paint(0xc0182a), -0.0555, 0.055, -0.06, 0, 0, Math.PI / 2);
  // Iron sights, both centred on the sight line (y = 0.138). Both stand on risers so the line runs
  // well clear of the receiver; with it just above the receiver, aiming showed a wall of red.
  // rear aperture ring with protective ears, on a riser on the receiver
  Mk(g, RB(0.036, 0.026, 0.03), blk, 0, 0.1055, -0.02);
  Mk(g, RB(0.05, 0.012, 0.022), blk, 0, 0.1245, -0.02);
  for (const s of [-1, 1]) Mk(g, RB(0.006, 0.036, 0.02), blk, s * 0.022, 0.136, -0.02);
  Mk(g, new THREE.TorusGeometry(0.014, 0.004, 8, 24), blk, 0, 0.138, -0.02);
  // front post with a glowing bead inside a hood, on a tower rising from the barrel
  Mk(g, RB(0.014, 0.026, 0.02), blk, 0, 0.095, -0.6);
  Mk(g, RB(0.038, 0.012, 0.02), blk, 0, 0.114, -0.6);
  Mk(g, RB(0.005, 0.02, 0.006), blk, 0, 0.128, -0.6);
  glowDot(g, 0xffd040, 0, 0.138, -0.6, 0.0032);
  Mk(g, new THREE.TorusGeometry(0.016, 0.0025, 6, 16, Math.PI), blk, 0, 0.132, -0.6);
  for (const s of [-1, 1]) Mk(g, RB(0.005, 0.012, 0.006), blk, s * 0.016, 0.126, -0.6);
  mittens(g, [0, -0.05, 0.014], [0, 0.0, -0.31]);
  return { g, muzzle: new THREE.Vector3(0, 0.05, -0.672), sightY: 0.138, hip: [0.26, -0.24, -0.47], ads: -0.36 };
}
function vmAurora() {
  // an energy rifle: a sculpted silver receiver, a glass chamber of captured aurora wound with
  // coils, and an emitter bell at the muzzle
  const g = new THREE.Group();
  const silver = F.steel(0xe0e4ec), dark = F.gun(0xb0b8d0), blk = F.gun(), gold = F.brass(), grip = F.poly(0x30343c);
  const glow = new THREE.MeshBasicMaterial({ color: 0x60ff9a, toneMapped: false });
  Mk(g, side([[0.1, 0.02, 0.01], [0.1, 0.078, 0.02], [0.07, 0.094, 0.01], [-0.15, 0.09, 0.02], [-0.205, 0.074, 0.01], [-0.205, 0.026, 0.01], [-0.15, 0.012, 0.01]], 0.058, 0.008), silver);
  for (const sx of [-1, 1]) {
    Mk(g, side([[0.07, 0.03, 0.012], [0.07, 0.072, 0.012], [-0.15, 0.07, 0.012], [-0.17, 0.03, 0.012]], 0.002, 0.0008, [], sx * 0.0292), dark);
    Mk(g, RB(0.002, 0.004, 0.2), glow, sx * 0.0302, 0.051, -0.045);
  }
  rail(g, blk, 0.099, 0.07, -0.15, 0.024);
  // the chamber: glass round a glowing core, wound with coils and caged by gold struts
  Mk(g, new THREE.CylinderGeometry(0.034, 0.034, 0.24, 24), glassMat(0x9affd0, 0.35), 0, 0.05, -0.325, Math.PI / 2);
  Mk(g, new THREE.CylinderGeometry(0.012, 0.012, 0.26, 10), glow, 0, 0.05, -0.325, Math.PI / 2);
  for (let i = 0; i < 4; i++) Mk(g, new THREE.TorusGeometry(0.038, 0.006, 8, 24), dark, 0, 0.05, -0.24 - i * 0.055);
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + Math.PI / 2; Mk(g, RB(0.008, 0.008, 0.25), gold, Math.cos(a) * 0.044, 0.05 + Math.sin(a) * 0.044, -0.325); }
  // emitter bell, its glowing heart and a lower handguard
  Mk(g, turned([[-0.505, 0.062], [-0.5, 0.066], [-0.47, 0.05], [-0.445, 0.042]], 0.05, 32), silver);
  Mk(g, new THREE.CircleGeometry(0.06, 32), dark, 0, 0.05, -0.495, 0, Math.PI, 0);
  Mk(g, new THREE.SphereGeometry(0.022, 16, 12), glow, 0, 0.05, -0.497);
  Mk(g, side([[-0.205, 0.016], [-0.41, 0.016], [-0.405, -0.004, 0.008], [-0.21, -0.004, 0.008]], 0.046, 0.006), grip);
  for (let i = 0; i < 6; i++) Mk(g, RB(0.048, 0.003, 0.006), blk, 0, 0.0, -0.24 - i * 0.026);
  // guard, trigger, grip and a skeleton stock
  trigGuard(g, dark, 0.0, 0.058, 0.014, 0.03);
  trigger(g, F.steel(), 0.026, 0.012);
  Mk(g, side(gripPts(0.056, 0.016, 0.115, 0.04, 0.24), 0.034, 0.005), grip);
  // the stock drops below the sight line so aiming looks over it, not into its butt
  Mk(g, side([[0.1, 0.07, 0.006], [0.3, 0.035, 0.01], [0.31, -0.08, 0.01], [0.285, -0.084, 0.01], [0.17, -0.02, 0.03], [0.1, 0.02, 0.006]], 0.03, 0.006,
  [[[0.14, 0.052, 0.01], [0.27, 0.022, 0.012], [0.27, -0.05, 0.012], [0.18, 0.004, 0.015], [0.14, 0.02, 0.008]]]), grip);
  const reticle = reflexSight(g, 0, 0.14, -0.06, 0x60ff9a, 'dot', 0.9);
  mittens(g, [0, -0.05, 0.096], [0, -0.03, -0.3]);
  return { g, muzzle: new THREE.Vector3(0, 0.05, -0.51), sightY: 0.14, hip: [0.26, -0.24, -0.45], ads: -0.34, reticle, glowCore: glow };
}
function vmRevolver() {
  // a big-bore double-action revolver: polished stainless frame, fluted cylinder on a swing-out
  // crane, full-lug barrel under a vent rib, walnut grips and a gold jingle bell on the lanyard ring
  const g = new THREE.Group();
  const stain = F.steel(0xe2e6ec), blk = F.gun(), dark = F.gun(0x7a828e), gold = F.brass(), wood = F.wood();
  const holeM = new THREE.MeshBasicMaterial({ color: 0x050505 });
  const BY = 0.058, CY = 0.04;
  // frame: top strap over an open cylinder window, recoil shield and the grip frame
  Mk(g, side([[0.05, 0.034, 0.012], [0.042, 0.07, 0.01], [0.028, 0.079, 0.006], [-0.1, 0.079, 0.004], [-0.1, 0.03, 0.004], [-0.088, 0.008, 0.006],
    [-0.064, 0.004, 0.004], [-0.004, 0.004, 0.004], [0.02, -0.006, 0.006], [0.044, -0.008, 0.008], [0.056, 0.012, 0.01]], 0.03, 0.004,
  [[[-0.005, 0.017, 0.004], [-0.078, 0.017, 0.004], [-0.078, 0.067, 0.004], [-0.005, 0.067, 0.004]]]), stain);
  // the cylinder swings out on its crane for a reload, and turns a chamber every shot
  const crane = new THREE.Group(); crane.position.set(-0.004, 0.016, 0); g.add(crane);
  const spin = new THREE.Group(); spin.position.set(0.004, CY - 0.016, 0); crane.add(spin);
  Mk(spin, turned([[-0.075, 0.021], [-0.072, 0.0245], [-0.011, 0.0245], [-0.008, 0.021]], 0, 24), stain);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6, b = a - Math.PI / 6;
    Mk(spin, RB(0.0075, 0.004, 0.042), dark, Math.cos(a) * 0.0228, Math.sin(a) * 0.0228, -0.044, 0, 0, a + Math.PI / 2);
    Mk(spin, new THREE.CircleGeometry(0.0056, 12), holeM, Math.cos(b) * 0.0135, Math.sin(b) * 0.0135, -0.0752, 0, Math.PI, 0);
    Mk(spin, new THREE.CircleGeometry(0.0052, 12), gold, Math.cos(b) * 0.0135, Math.sin(b) * 0.0135, -0.0078);
  }
  Mk(crane, side([[-0.074, 0.0], [-0.098, 0.0], [-0.098, 0.012, 0.003], [-0.074, 0.012, 0.003]], 0.012, 0.002), stain);
  // barrel, full-length underlug and a ventilated rib
  Mk(g, turned([[-0.258, 0.0085], [-0.255, 0.0098], [-0.1, 0.0098]], BY, 20), stain);
  bore(g, 0.0058, 0, BY, -0.258);
  Mk(g, side([[-0.098, BY], [-0.255, BY], [-0.255, 0.04, 0.006], [-0.242, 0.031, 0.006], [-0.1, 0.031]], 0.02, 0.004), stain);
  Mk(g, RB(0.012, 0.012, 0.157), stain, 0, 0.073, -0.177);
  for (let z = -0.11; z > -0.25; z -= 0.022) Mk(g, RB(0.0125, 0.004, 0.011), holeM, 0, 0.0705, z);
  Mk(g, RB(0.0122, 0.0012, 0.14), dark, 0, 0.0792, -0.176);
  // sights: a red-ramp front blade, a notched rear on the top strap
  Mk(g, side([[-0.249, 0.079], [-0.245, 0.092, 0.002], [-0.232, 0.092, 0.002], [-0.226, 0.079]], 0.0045, 0.001), blk);
  glowDot(g, 0xff4060, 0, 0.0875, -0.239, 0.0026);
  for (const sx of [-1, 1]) {
    Mk(g, side([[0.03, 0.079], [0.028, 0.093, 0.002], [0.014, 0.093, 0.001], [0.012, 0.079]], 0.008, 0.0012, [], sx * 0.0078), blk);
    glowDot(g, 0x50ff90, sx * 0.0078, 0.0875, 0.0115, 0.0022);
  }
  // hammer with a chequered spur, cylinder latch, side-plate screws and gold inlay lines
  // (the spur stays under the sight line, so it doesn't fill the view when aiming)
  Mk(g, side([[0.04, 0.05], [0.05, 0.068, 0.003], [0.066, 0.074, 0.004], [0.073, 0.068, 0.003], [0.058, 0.058, 0.004], [0.054, 0.042]], 0.0085, 0.0015), blk);
  grooves(g, dark, 4, 0, 0.0715, 0.059, 0.0035, 0.009, 0.0016, 0.0012);
  Mk(g, side([[0.018, 0.046, 0.002], [0.002, 0.046, 0.002], [0.002, 0.038, 0.002], [0.018, 0.038, 0.002]], 0.004, 0.001, [], -0.0165), blk);
  for (const [y, z] of [[0.03, 0.03], [0.01, 0.002], [0.064, 0.012]]) pin(g, blk, 0.0157, y, z, 0.0024);
  for (const sx of [-1, 1]) {
    Mk(g, RB(0.0012, 0.0025, 0.07), gold, sx * 0.0152, 0.0115, -0.042);
    Mk(g, RB(0.0012, 0.0025, 0.12), gold, sx * 0.0152, 0.0725, -0.04);
  }
  // guard, a smooth gold trigger and the walnut grip with medallions
  trigGuard(g, stain, -0.07, -0.006, 0.006, 0.03, 0.011);
  trigger(g, gold, -0.042, 0.006, 0.024);
  Mk(g, side(gripPts(0.006, 0.004, 0.1, 0.042, 0.42), 0.036, 0.006), wood);
  for (const sx of [-1, 1]) {
    Mk(g, new THREE.CylinderGeometry(0.0095, 0.0095, 0.003, 20), gold, sx * 0.0185, -0.035, 0.044, 0, 0, Math.PI / 2);
    Mk(g, new THREE.SphereGeometry(0.004, 10, 8), F.paint(0xc0182a), sx * 0.0198, -0.035, 0.044);
  }
  // butt cap, lanyard ring and the bell
  Mk(g, side([[0.046, -0.094, 0.002], [0.044, -0.102, 0.003], [0.094, -0.102, 0.003], [0.092, -0.094, 0.002]], 0.036, 0.003), gold);
  Mk(g, new THREE.TorusGeometry(0.0055, 0.0014, 6, 14), gold, 0, -0.108, 0.07, 0, Math.PI / 2, 0);
  Mk(g, new THREE.SphereGeometry(0.0085, 14, 10), gold, 0, -0.121, 0.07);
  Mk(g, RB(0.0175, 0.0016, 0.003), holeM, 0, -0.124, 0.07);
  mittens(g, [0, -0.046, 0.034], [-0.032, -0.064, 0.008]);
  return { g, muzzle: new THREE.Vector3(0, BY, -0.262), sightY: 0.0875, hip: [0.25, -0.2, -0.47], ads: -0.3, spin, crane };
}
function vmCoach() {
  // a side-by-side coach gun: an engraved boxlock with twin hammers, short blued barrels that
  // break open on the hinge, a splinter forend and a straight English stock
  const g = new THREE.Group();
  const steel = F.steel(0xc4c8ce), blk = F.gun(0x50545e), gold = F.brass(), wood = F.wood();
  const BY = 0.05, HZ = -0.11, HY = 0.026;
  // action: the standing breech, and the bar the barrels lie on running forward to the knuckle
  Mk(g, side([[0.05, 0.004, 0.006], [0.05, 0.054, 0.01], [0.036, 0.061, 0.006], [-0.002, 0.061, 0.004], [-0.004, 0.036, 0.003],
    [-0.1, 0.036, 0.004], [-0.118, 0.02, 0.009], [-0.11, 0.002, 0.004]], 0.052, 0.005), steel);
  for (const sx of [-1, 1]) {
    Mk(g, side([[0.042, 0.008, 0.008], [0.042, 0.05, 0.008], [-0.004, 0.05, 0.004], [-0.004, 0.032, 0.004], [-0.09, 0.032, 0.008], [-0.09, 0.008, 0.008]], 0.0014, 0.0005,
    [[[0.038, 0.012, 0.006], [0.038, 0.046, 0.006], [0.0, 0.046, 0.003], [0.0, 0.028, 0.003], [-0.086, 0.028, 0.006], [-0.086, 0.012, 0.006]]], sx * 0.0262), gold);
    pin(g, blk, sx * 0.0265, HY, HZ, 0.005);
    // hammers in slots either side of the top tang
    Mk(g, side([[0.03, 0.04], [0.036, 0.061, 0.004], [0.05, 0.071, 0.004], [0.058, 0.067, 0.003], [0.046, 0.055, 0.004], [0.044, 0.036]], 0.008, 0.0015, [], sx * 0.018), blk);
  }
  // top lever, thumb piece swept to the right
  Mk(g, side([[0.002, 0.061], [0.034, 0.063, 0.003], [0.046, 0.0605, 0.003], [0.004, 0.058]], 0.008, 0.0015, [], 0.006), blk);
  // the barrels break open around the hinge pin
  const brk = new THREE.Group(); brk.position.set(0, HY, HZ); g.add(brk);
  const by = BY - HY;
  for (const sx of [-1, 1]) {
    Mk(brk, turned([[-0.372, 0.0125], [-0.369, 0.0133], [-0.35, 0.0133], [-0.345, 0.0128], [0.1, 0.0136], [0.106, 0.0132]], by, 20), blk, sx * 0.0138, 0, 0);
    bore(brk, 0.0105, sx * 0.0138, by, -0.372);
    Mk(brk, new THREE.CircleGeometry(0.0098, 16), gold, sx * 0.0138, by, 0.1062);
  }
  Mk(brk, RB(0.009, 0.008, 0.47), blk, 0, by + 0.012, -0.133);
  Mk(brk, RB(0.008, 0.008, 0.36), blk, 0, by - 0.012, -0.17);
  glowDot(brk, 0xfff0a0, 0, by + 0.0195, -0.362, 0.0034);
  // splinter forend, chequered, with a gold tip
  Mk(brk, side([[-0.005, 0.014], [-0.15, 0.014], [-0.158, 0.004, 0.006], [-0.15, -0.009, 0.008], [-0.012, -0.011, 0.008], [0.004, 0.0, 0.004]], 0.046, 0.006), wood);
  for (const sx of [-1, 1]) grooves(brk, F.poly(0x2a1a10), 9, sx * 0.0232, 0.0015, -0.125, 0.012, 0.0012, 0.016, 0.0016);
  Mk(brk, side([[-0.148, 0.014], [-0.16, 0.014], [-0.164, 0.004, 0.004], [-0.156, -0.008, 0.004], [-0.146, -0.008]], 0.047, 0.003), gold);
  // twin triggers in a long guard
  trigGuard(g, blk, -0.072, 0.0, 0.004, 0.03, 0.011);
  trigger(g, gold, -0.048, 0.004);
  trigger(g, gold, -0.028, 0.004);
  // straight-gripped stock, a gold oval escutcheon and a red recoil pad
  // the comb falls well away from the rib, so aiming looks along the barrels and not into the stock
  Mk(g, side([[0.048, 0.054, 0.004], [0.09, 0.03, 0.02], [0.36, -0.006, 0.008], [0.366, -0.004], [0.372, -0.122], [0.36, -0.126, 0.006], [0.2, -0.062, 0.04],
    [0.13, -0.026, 0.03], [0.07, -0.01, 0.01], [0.048, 0.004, 0.004]], 0.044, 0.006), wood);
  for (const sx of [-1, 1]) {
    const o = Mk(g, new THREE.CylinderGeometry(0.012, 0.012, 0.002, 20), gold, sx * 0.0225, -0.03, 0.24, 0, 0, Math.PI / 2);
    o.scale.set(1, 1, 1.6);
  }
  Mk(g, side([[0.364, -0.002, 0.006], [0.38, -0.002, 0.006], [0.386, -0.123, 0.006], [0.37, -0.127, 0.006]], 0.046, 0.006), F.poly(0x6a1018));
  mittens(g, [0, -0.016, 0.104], [0, 0.0, -0.2]);
  return { g, muzzle: new THREE.Vector3(0, BY, -0.484), sightY: 0.0695, hip: [0.26, -0.25, -0.45], ads: -0.36, brk };
}
function vmDmr() {
  // a semi-auto marksman rifle: snow-white furniture, a slotted free-float handguard wound with
  // silver tinsel, a straight magazine, a folded bipod and a long gold-trimmed scope
  const g = new THREE.Group();
  const white = F.poly(0xe4e2da), blk = F.gun(), dark = F.gun(0x6a707a), steel = F.steel(), gold = F.brass();
  const holeM = new THREE.MeshBasicMaterial({ color: 0x050608 });
  const BY = 0.05;
  // upper and lower receiver, charging handle and ejection port
  Mk(g, side([[0.06, 0.05], [0.06, 0.086, 0.006], [0.05, 0.092, 0.004], [-0.17, 0.092, 0.004], [-0.17, 0.05]], 0.044, 0.004), blk);
  Mk(g, side([[0.056, 0.052], [0.056, 0.018, 0.006], [0.03, 0.006, 0.006], [-0.14, 0.006, 0.006], [-0.16, 0.022, 0.006], [-0.16, 0.052]], 0.042, 0.004), white);
  rail(g, dark, 0.098, 0.058, -0.165, 0.024);
  Mk(g, RB(0.002, 0.02, 0.055), holeM, 0.0222, 0.07, -0.06);
  Mk(g, RB(0.006, 0.006, 0.016), dark, 0.025, 0.084, -0.02);
  Mk(g, RB(0.05, 0.009, 0.014), blk, 0, 0.086, 0.068);
  for (const z of [0.03, -0.13]) { pin(g, dark, -0.0215, 0.03, z, 0.0026); pin(g, dark, 0.0215, 0.03, z, 0.0026); }
  // magazine well and a straight magazine with a white floor plate
  Mk(g, side([[-0.07, 0.008], [-0.118, 0.008], [-0.121, -0.09, 0.004], [-0.069, -0.09, 0.004]], 0.03, 0.003), blk);
  for (let i = 0; i < 4; i++) Mk(g, RB(0.031, 0.002, 0.04), dark, 0, -0.02 - i * 0.016, -0.095);
  Mk(g, side([[-0.066, -0.088, 0.003], [-0.124, -0.088, 0.003], [-0.126, -0.1, 0.003], [-0.064, -0.1, 0.003]], 0.034, 0.002), white);
  // guard, trigger and a white pistol grip
  trigGuard(g, blk, -0.056, 0.004, 0.008, 0.028, 0.012);
  trigger(g, steel, -0.028, 0.008);
  Mk(g, side(gripPts(0.006, 0.012, 0.112, 0.038, 0.28), 0.032, 0.005), white);
  // slotted handguard showing the barrel through it
  const slots = [];
  for (let i = 0; i < 6; i++) { const z = -0.2 - i * 0.044; slots.push([[z, 0.034, 0.006], [z - 0.03, 0.034, 0.006], [z - 0.03, 0.064, 0.006], [z, 0.064, 0.006]]); }
  Mk(g, side([[-0.17, 0.088, 0.004], [-0.47, 0.088, 0.006], [-0.47, 0.014, 0.008], [-0.17, 0.014, 0.004]], 0.046, 0.006, slots), white);
  rail(g, dark, 0.094, -0.18, -0.3, 0.02);
  // silver tinsel wound round the handguard, with a gold strand chasing it
  const helix = (ph, n = 200) => {
    const p = [];
    for (let i = 0; i <= n; i++) { const t = i / n, a = t * Math.PI * 2 * 4 + ph; p.push(new THREE.Vector3(Math.cos(a) * 0.027, 0.051 + Math.sin(a) * 0.041, -0.19 - t * 0.27)); }
    return new THREE.CatmullRomCurve3(p);
  };
  Mk(g, new THREE.TubeGeometry(helix(0), 220, 0.0042, 6), mat('metal', { color: 0xe4ecff, metalness: 1, roughness: 0.14 }));
  Mk(g, new THREE.TubeGeometry(helix(Math.PI), 220, 0.0024, 5), mat('gold', { metalness: 1, roughness: 0.2 }));
  // barrel and a slotted muzzle brake
  Mk(g, turned([[-0.62, 0.0105], [-0.17, 0.0118]], BY, 18), blk);
  Mk(g, turned([[-0.676, 0.0115], [-0.673, 0.0145], [-0.624, 0.0145], [-0.62, 0.012]], BY, 20), dark);
  for (const z of [-0.638, -0.656]) for (const sx of [-1, 1]) Mk(g, RB(0.003, 0.012, 0.008), holeM, sx * 0.0142, BY, z);
  bore(g, 0.0068, 0, BY, -0.676);
  // folded bipod
  Mk(g, RB(0.034, 0.012, 0.02), blk, 0, 0.008, -0.45);
  for (const sx of [-1, 1]) rod(g, blk, 0.0045, [sx * 0.012, 0.004, -0.45], [sx * 0.012, 0.004, -0.29]);
  // stock with a raised cheek piece, a gold star and a rubber butt
  Mk(g, side([[0.056, 0.086, 0.004], [0.11, 0.082, 0.006], [0.13, 0.094, 0.008], [0.27, 0.094, 0.008], [0.29, 0.082, 0.006], [0.33, 0.078, 0.006], [0.334, -0.09, 0.006],
    [0.31, -0.094, 0.01], [0.25, -0.042, 0.02], [0.17, -0.03, 0.02], [0.11, 0.0, 0.02], [0.07, 0.012, 0.01], [0.056, 0.02]], 0.042, 0.006), white);
  Mk(g, side([[0.332, 0.08, 0.004], [0.348, 0.08, 0.004], [0.352, -0.092, 0.004], [0.336, -0.096, 0.004]], 0.044, 0.004), F.poly(0x161a20));
  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.006 : 0.014; star[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
  for (const sx of [-1, 1]) Mk(g, new THREE.ExtrudeGeometry(star, { depth: 0.0015, bevelEnabled: false }), gold, sx * 0.0215, 0.03, 0.2, 0, sx * Math.PI / 2, 0);
  // scope: objective bell, tube, turrets and eyepiece on two rings
  const SY = 0.135;
  Mk(g, turned([[-0.25, 0.026], [-0.246, 0.031], [-0.2, 0.031], [-0.175, 0.0165], [0.03, 0.0165], [0.055, 0.021], [0.105, 0.022], [0.11, 0.018]], SY, 28), blk);
  for (const z of [-0.236, 0.1]) Mk(g, turned([[z - 0.004, 0.0315], [z + 0.004, 0.0315]], SY, 28), gold);
  Mk(g, new THREE.CylinderGeometry(0.012, 0.012, 0.016, 20), gold, 0, SY + 0.024, -0.06);
  Mk(g, new THREE.CylinderGeometry(0.011, 0.011, 0.016, 20), gold, 0.024, SY, -0.06, 0, 0, Math.PI / 2);
  Mk(g, RB(0.022, 0.012, 0.03), blk, 0, SY + 0.012, -0.06);
  for (const z of [-0.13, 0.005]) {
    Mk(g, front(rrect(0.046, 0.046, 0.023), 0.016, 0.002, [rrect(0.033, 0.033, 0.0165)]), dark, 0, SY, z);
    Mk(g, front([[-0.015, 0.098], [0.015, 0.098], [0.011, SY - 0.017], [-0.011, SY - 0.017]], 0.016, 0.002), dark, 0, 0, z);
    for (const sx of [-1, 1]) Mk(g, new THREE.CylinderGeometry(0.0035, 0.0035, 0.008, 10), steel, sx * 0.024, SY - 0.012, z, 0, 0, Math.PI / 2);
  }
  Mk(g, new THREE.CircleGeometry(0.018, 20), new THREE.MeshBasicMaterial({ color: 0x8a6a2a, toneMapped: false }), 0, SY, 0.111);
  Mk(g, new THREE.CircleGeometry(0.027, 20), new THREE.MeshStandardMaterial({ color: 0xffd890, metalness: 0.9, roughness: 0.05, emissive: 0x4a3010 }), 0, SY, -0.248, 0, Math.PI, 0);
  mittens(g, [0, -0.048, 0.034], [0, 0.0, -0.31]);
  return { g, muzzle: new THREE.Vector3(0, BY, -0.68), sightY: SY, hip: [0.26, -0.24, -0.46], ads: -0.27 };
}
function vmLmg() {
  // a belt-fed light machine gun: a square receiver under a hinged feed cover, a perforated
  // barrel shroud, walnut "yule log" furniture with a sprig of holly, and the belt fed from
  // an ammo can wrapped as a present
  const g = new THREE.Group();
  const blk = F.gun(), dark = F.gun(0x6a707a), steel = F.steel(), gold = F.brass(), wood = F.wood(), grip = F.poly(0x2a2b2e);
  const holeM = new THREE.MeshBasicMaterial({ color: 0x060708 });
  const BY = 0.05, SY = 0.152;
  // receiver and feed cover with its latch
  Mk(g, side([[0.07, 0.004, 0.006], [0.07, 0.1, 0.006], [-0.2, 0.1, 0.006], [-0.21, 0.084, 0.004], [-0.21, 0.012, 0.004], [-0.19, 0.004, 0.004]], 0.058, 0.005), blk);
  Mk(g, side([[0.05, 0.098], [0.046, 0.116, 0.006], [-0.16, 0.116, 0.004], [-0.172, 0.104, 0.004], [-0.172, 0.098]], 0.062, 0.004), dark);
  Mk(g, RB(0.03, 0.01, 0.012), steel, 0, 0.12, 0.044);
  for (const z of [-0.06, -0.12]) Mk(g, RB(0.064, 0.003, 0.006), blk, 0, 0.11, z);
  for (const z of [0.05, -0.02, -0.18]) { pin(g, steel, -0.0295, 0.02, z); pin(g, steel, 0.0295, 0.02, z); }
  // charging handle and ejection port on the right
  Mk(g, RB(0.022, 0.012, 0.016), steel, 0.04, 0.062, -0.15);
  Mk(g, RB(0.002, 0.016, 0.07), holeM, 0.0292, 0.03, -0.06);
  // rear aperture sight on the feed cover; a tall front post on the barrel
  Mk(g, RB(0.036, 0.022, 0.026), blk, 0, 0.127, 0.02);
  for (const sx of [-1, 1]) Mk(g, RB(0.006, 0.036, 0.02), blk, sx * 0.022, SY - 0.002, 0.02);
  Mk(g, RB(0.05, 0.01, 0.022), blk, 0, 0.138, 0.02);
  Mk(g, new THREE.TorusGeometry(0.013, 0.004, 8, 24), blk, 0, SY, 0.02);
  Mk(g, side([[-0.585, 0.06], [-0.615, 0.06], [-0.61, SY - 0.012, 0.004], [-0.59, SY - 0.012, 0.004]], 0.014, 0.003), blk);
  Mk(g, RB(0.005, 0.018, 0.006), blk, 0, SY - 0.006, -0.6);
  glowDot(g, 0xff8030, 0, SY, -0.6, 0.0032);
  Mk(g, new THREE.TorusGeometry(0.016, 0.0025, 6, 16, Math.PI), blk, 0, SY - 0.006, -0.6);
  // barrel, perforated shroud, gas tube and a pronged flash hider
  Mk(g, turned([[-0.72, 0.0125], [-0.21, 0.014]], BY, 20), blk);
  Mk(g, turned([[-0.21, 0.026], [-0.215, 0.0245], [-0.5, 0.0245], [-0.505, 0.02]], BY, 24), dark);
  const hole = new THREE.CircleGeometry(0.006, 12);
  for (let z = -0.235; z > -0.49; z -= 0.028) {
    for (const sx of [-1, 1]) Mk(g, hole, holeM, sx * 0.0245, BY + 0.004, z, 0, sx * Math.PI / 2, 0);
    Mk(g, hole, holeM, 0, BY + 0.0245, z + 0.014, -Math.PI / 2, 0, 0);
  }
  Mk(g, turned([[-0.6, 0.008], [-0.2, 0.008]], 0.022, 12), blk);
  Mk(g, side([[-0.53, 0.068], [-0.57, 0.068], [-0.57, 0.012, 0.004], [-0.53, 0.012, 0.004]], 0.03, 0.004), blk);
  Mk(g, turned([[-0.79, 0.0145], [-0.72, 0.0155]], BY, 20), steel);
  for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + Math.PI / 4; Mk(g, RB(0.004, 0.006, 0.05), holeM, Math.cos(a) * 0.0145, BY + Math.sin(a) * 0.0145, -0.76, 0, 0, a + Math.PI / 2); }
  bore(g, 0.009, 0, BY, -0.79);
  // a carry handle folded down on the left
  Mk(g, side([[-0.24, 0.058], [-0.25, 0.078, 0.006], [-0.37, 0.078, 0.006], [-0.38, 0.058]], 0.008, 0.002, [[[-0.258, 0.06], [-0.362, 0.06], [-0.362, 0.07, 0.003], [-0.258, 0.07, 0.003]]], -0.034), blk);
  Mk(g, turned([[-0.36, 0.006], [-0.26, 0.006]], 0, 10), wood, -0.034, 0.074, 0);
  // walnut handguard with a sprig of holly
  Mk(g, side([[-0.21, 0.034], [-0.37, 0.034], [-0.38, 0.02, 0.008], [-0.365, -0.006, 0.01], [-0.22, -0.006, 0.01], [-0.21, 0.004]], 0.058, 0.008), wood);
  for (const z of [-0.214, -0.372]) Mk(g, RB(0.062, 0.042, 0.006), gold, 0, 0.014, z);
  const leaf = new THREE.SphereGeometry(0.011, 12, 8), leafM = F.paint(0x1f6a2a), berry = F.paint(0xc8102a);
  for (const sx of [-1, 1]) {
    for (const [dz, rz] of [[-0.013, 0.5], [0.013, -0.5]]) { const l = Mk(g, leaf, leafM, sx * 0.0295, 0.016, -0.29 + dz, 0, 0, rz); l.scale.set(0.18, 0.55, 1.15); }
    for (const [dy, dz] of [[0.004, -0.003], [0.0, 0.004], [0.009, 0.003]]) Mk(g, new THREE.SphereGeometry(0.0045, 10, 8), berry, sx * 0.031, 0.016 + dy, -0.29 + dz);
  }
  // folded bipod under the handguard
  Mk(g, RB(0.034, 0.012, 0.02), blk, 0, -0.006, -0.4);
  for (const sx of [-1, 1]) rod(g, blk, 0.0045, [sx * 0.013, -0.012, -0.4], [sx * 0.013, -0.012, -0.24]);
  // the ammo can, wrapped green with a red ribbon and a gold bow
  const W = 0.08, H = 0.094, D = 0.11, cx = -0.01, cy = -0.05, cz = -0.08;
  Mk(g, RB(W, H, D), F.paint(0x1d6a34), cx, cy, cz);
  Mk(g, RB(W + 0.002, H + 0.002, 0.016), F.paint(0xc0142a), cx, cy, cz);
  Mk(g, RB(0.016, H + 0.002, D + 0.002), F.paint(0xc0142a), cx, cy, cz);
  for (const s of [-1, 1]) {
    const loop = Mk(g, new THREE.TorusGeometry(0.013, 0.0045, 8, 18), gold, cx - W / 2 - 0.004, cy + 0.006, cz + s * 0.013, 0, Math.PI / 2, s * 0.6);
    loop.scale.set(1, 0.7, 1);
    Mk(g, RB(0.003, 0.03, 0.008), gold, cx - W / 2 - 0.002, cy - 0.016, cz + s * 0.006, s * 0.3, 0, 0);
  }
  Mk(g, new THREE.SphereGeometry(0.007, 10, 8), gold, cx - W / 2 - 0.005, cy + 0.006, cz);
  // the belt: brass rounds in steel links, rising out of the can into the feed tray
  const belt = new THREE.Group(); g.add(belt);
  const caseG = new THREE.CylinderGeometry(0.0055, 0.0058, 0.032, 10), tipG = new THREE.ConeGeometry(0.0042, 0.016, 10), linkG = RB(0.014, 0.004, 0.022);
  for (let i = 0; i < 9; i++) {
    const a = THREE.MathUtils.degToRad(250 - i * 18), x = -0.026 + Math.cos(a) * 0.05, y = 0.05 + Math.sin(a) * 0.05;
    Mk(belt, caseG, gold, x, y, -0.06, Math.PI / 2);
    Mk(belt, tipG, F.brass(), x, y, -0.084, -Math.PI / 2);
    Mk(belt, linkG, blk, x, y, -0.056, 0, 0, a);
  }
  // guard, trigger, grip and the walnut stock
  trigGuard(g, blk, 0.0, 0.05, 0.004, 0.03, 0.012);
  trigger(g, steel, 0.026, 0.004);
  Mk(g, side(gripPts(0.048, 0.006, 0.115, 0.04, 0.24), 0.034, 0.005), grip);
  Mk(g, side([[0.07, 0.09, 0.004], [0.12, 0.08, 0.01], [0.36, 0.03, 0.008], [0.37, 0.028], [0.375, -0.1], [0.36, -0.106, 0.006], [0.17, -0.04, 0.05], [0.09, 0.0, 0.01], [0.07, 0.006]], 0.048, 0.006), wood);
  Mk(g, side([[0.368, 0.03, 0.004], [0.384, 0.03, 0.004], [0.389, -0.104, 0.004], [0.373, -0.108, 0.004]], 0.05, 0.004), F.poly(0x161616));
  mittens(g, [0, -0.05, 0.07], [0, 0.0, -0.3]);
  return { g, muzzle: new THREE.Vector3(0, BY, -0.795), sightY: SY, hip: [0.26, -0.26, -0.46], ads: -0.36, belt };
}
// a gun is dozens of small parts: bake the ones that never move apart into one mesh per
// finish, leaving out what animates or hides on its own (pump, rocket tip, reticle, mittens)
function buildGun(id) {
  const vm = (BUILDERS[id] || vmPistol)();
  mergeChildren(vm.g, new Set([vm.pump, vm.tip, vm.reticle, vm.belt, ...(vm.g.userData.mitts || [])].filter(Boolean)));
  return vm;
}
const BUILDERS = { pistol: vmPistol, flurry: vmFlurry, bauble: vmBauble, candle: vmCandle, icicle: vmIcicle, rifle: vmRifle, aurora: vmAurora, revolver: vmRevolver, coach: vmCoach, dmr: vmDmr, lmg: vmLmg };

// The same gun models for other players' avatars, without the first-person mittens.
export function worldGun(id) {
  const vm = buildGun(id);
  for (const m of vm.g.userData.mitts || []) m.visible = false;
  vm.g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const h = vm.g.userData.hands || {};
  return { g: vm.g, muzzle: vm.muzzle, right: new THREE.Vector3(...h.right), left: h.left ? new THREE.Vector3(...h.left) : null };
}

// ------------------------------------------------------------------ arsenal
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _o = new THREE.Vector3(), _d = new THREE.Vector3(), _c = new THREE.Vector3();

export class Arsenal {
  constructor(game) {
    this.game = game;
    this.root = new THREE.Group(); // swayed + bobbed container in viewmodel camera space
    game.vmCamera.add(this.root);
    this.models = {};
    for (const id of WEAPON_ORDER) {
      const vm = buildGun(id);
      vm.s = id === 'pistol' || id === 'revolver' ? 0.85 : 0.72;
      vm.g.scale.setScalar(vm.s);
      vm.g.visible = false;
      vm.g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
      this.root.add(vm.g);
      const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.muzzle, color: WEAPONS[id].flash, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      flash.position.copy(vm.muzzle);
      flash.scale.setScalar(0.18);
      flash.visible = false;
      vm.g.add(flash);
      vm.flash = flash;
      this.models[id] = vm;
    }
    this.cane = vmCane();
    this.cane.visible = false;
    this.root.add(this.cane);
    this.vmLight = new THREE.PointLight(0xffc080, 0, 3, 2);
    this.vmLight.position.set(0.1, 0, -0.6);
    game.vmCamera.add(this.vmLight);
    this.reset();
  }

  reset() {
    this.owned = new Set(['pistol']);
    this.ammo = {};
    for (const id of WEAPON_ORDER) this.ammo[id] = { mag: WEAPONS[id].mag, reserve: WEAPONS[id].reserve };
    this.level = {}; this.statCache = {};
    for (const id of WEAPON_ORDER) this.level[id] = 1;
    this.cur = 'pistol'; this.pending = null;
    this.fireCd = 0; this.reloadT = 0; this.reloading = false; this.switchT = 0; this.meleeT = 0; this.meleeCd = 0; this.grenT = 0;
    this.ads = 0; this.bloom = 0; this.bloomHold = 0; this.recoil = 0; this.recoilYaw = 0; this.kick = 0; this.flashT = 0; this.buffer = 0;
    this.grenades = 2; this.maxGrenades = 4;
    this.tempPistol = false; this.drinkT = 0;
    for (const id of WEAPON_ORDER) this.applyCamo(id);
    this.sway = new THREE.Vector2(); this.swayV = new THREE.Vector2();
    this.shellPhase = 0;
    for (const id of WEAPON_ORDER) this.models[id].g.visible = id === this.cur;
    this.root.position.set(0, -0.4, 0);
  }

  // effective stats for a weapon at its current level
  stats(id) {
    const lvl = this.level[id];
    let s = this.statCache[id];
    if (!s || s.level !== lvl) s = this.statCache[id] = levelStats(id, lvl);
    return s;
  }
  get def() { return this.stats(this.cur); }
  // Current cone half-angle in radians. fire() and the HUD crosshair both read this,
  // so the crosshair always shows the spread you'll actually get.
  spreadNow() {
    const w = this.def, P = this.game.player;
    if (w.projectile) return 0; // rockets and rays fly straight to the aim point
    const moveF = Math.min(1, Math.hypot(P.vel.x, P.vel.z) / 7);
    let s = THREE.MathUtils.lerp(w.spread, w.adsSpread, this.ads)
      + moveF * w.moveSpread * (1 - this.ads * 0.6)
      + this.bloom * (1 - this.ads * 0.5) // aiming halves the spray penalty
      + (P.onGround ? 0 : 0.03);
    if (w.scope && this.ads < 0.9) s += 0.03;
    if (P.crouching) s *= 0.75;
    if (this.game.perks?.has('steady')) s *= 0.65;
    return s;
  }
  levelUp(id) {
    if (this.level[id] >= MAX_WLEVEL) return;
    this.level[id]++;
    // top up the magazine to its new size so the upgrade is felt straight away
    if (this.owned.has(id)) this.ammo[id].mag = Math.max(this.ammo[id].mag, this.magSize(id));
    this.applyCamo(id);
  }
  magSize(id) { return Math.round(this.stats(id).mag); }
  // forged weapons carry half as much ammo again
  maxReserve(id) { const w = WEAPONS[id]; return w.reserve === Infinity ? Infinity : Math.round(w.maxReserve * (this.level[id] > 1 ? 1.5 : 1)); }
  // how many weapons you can carry (Third Stocking adds one)
  get limit() { return 2 + (this.game.perks?.has('stocking') ? 1 : 0); }
  get carried() { return [...this.owned]; }

  // pick up a weapon: when your hands are full it replaces the one you're holding
  give(id) {
    if (this.owned.has(id) && !(id === 'pistol' && this.tempPistol)) { this.refill(id, 1, true); this.equip(id); return; }
    if (id === 'pistol' && this.tempPistol) this.tempPistol = false;
    else if (this.owned.size >= this.limit) {
      const out = this.pending && this.owned.has(this.pending) ? this.pending : this.cur;
      this.owned = new Set([...this.owned].map((w) => (w === out ? id : w)));
      this.drop(out);
    } else this.owned.add(id);
    this.ammo[id] = { mag: this.magSize(id), reserve: WEAPONS[id].reserve };
    this.equip(id);
  }
  // a weapon left behind forgets its forge level
  drop(id) { this.level[id] = 1; this.applyCamo(id); }
  // lost the Third Stocking: the last weapon in the list goes
  trimToLimit() {
    while (this.owned.size > this.limit + (this.tempPistol ? 1 : 0)) {
      const list = [...this.owned].filter((w) => !(w === 'pistol' && this.tempPistol));
      const out = list[list.length - 1];
      this.owned.delete(out); this.drop(out);
      if (this.cur === out || this.pending === out) { this.pending = null; this.equip([...this.owned][0]); }
    }
  }
  // downed: everyone gets a pistol, even if they swapped theirs away
  lastStand(on) {
    if (on) {
      if (!this.owned.has('pistol')) { this.owned.add('pistol'); this.tempPistol = true; this.ammo.pistol = { mag: this.magSize('pistol'), reserve: Infinity }; }
      this.reloading = false;
      this.equip('pistol');
    } else if (this.tempPistol) {
      this.tempPistol = false;
      this.owned.delete('pistol');
      const first = [...this.owned][0];
      if (first) { this.pending = null; this.equip(first); }
    }
  }
  refill(id, frac = 1, mag = false) {
    const a = this.ammo[id], mx = this.maxReserve(id);
    if (mag) a.mag = Math.max(a.mag, this.magSize(id));
    if (mx === Infinity) return;
    a.reserve = Math.min(mx, a.reserve + Math.ceil(mx * frac));
  }
  // Star Forge: a level up, full ammo and a quick look at it
  forge(id) {
    this.levelUp(id);
    this.refill(id, 1, true);
    this.ammo[id].mag = this.magSize(id);
    this.pending = id; this.switchT = 0.45; this.reloading = false;
  }
  levelText(id) {
    const lvl = this.level[id];
    if (lvl >= MAX_WLEVEL) return 'Fully forged';
    const step = WEAPON_LEVELS[id].steps[lvl - 1];
    return `+${Math.round((LEVEL_DMG[lvl] / LEVEL_DMG[lvl - 1] - 1) * 100)}% damage, ${step.text.charAt(0).toLowerCase() + step.text.slice(1)}`;
  }
  drinkAnim() { this.drinkT = 1.0; this.reloading = false; }
  applyCamo(id) {
    const vm = this.models[id], lvl = this.level?.[id] ?? 1;
    if (!vm) return;
    if (!vm.orig) { vm.orig = new Map(); vm.g.traverse((o) => { if (o.isMesh && o.material.emissive) vm.orig.set(o, o.material); }); }
    for (const [o, m] of vm.orig) {
      if (lvl <= 1) { o.material = m; continue; }
      if (!o.userData.camo) { o.userData.camo = m.clone(); }
      const c = o.userData.camo;
      c.emissive.setHex(CAMO[lvl]); c.emissiveIntensity = 0.32;
      o.material = c;
    }
  }
  refillAll(frac) { for (const id of this.owned) this.refill(id, frac); }

  equip(id) {
    if (!id || !this.owned.has(id) || id === this.pending || (id === this.cur && !this.pending)) return;
    if (this.game.player.downed && id !== 'pistol') return;
    this.pending = id;
    this.switchT = 0.32;
    this.reloading = false;
    this.shellPhase = 0;
    audio.play('swap');
  }
  cycle(dir) {
    const list = [...this.owned];
    const i = list.indexOf(this.pending || this.cur);
    this.equip(list[(i + dir + list.length) % list.length]);
  }

  startReload() {
    const id = this.cur, a = this.ammo[id], w = this.stats(id);
    if (this.reloading || this.switchT > 0 || a.mag >= this.magSize(id) || a.reserve <= 0) return;
    this.reloading = true;
    this.reloadT = w.reload * this.game.reloadMul();
    this.reloadMax = this.reloadT;
    audio.play(w.shellReload ? 'shell' : 'reload');
  }

  update(dt) {
    const g = this.game, input = g.input, P = g.player;
    const w = this.def, vm = this.models[this.cur];
    this.fireCd -= dt; this.meleeCd -= dt; this.buffer -= dt;
    // bloom holds while the trigger is held and only recovers once you ease off,
    // so a long spray widens and short bursts or paced shots stay accurate
    if (this.bloomHold > 0) this.bloomHold -= dt;
    else this.bloom = Math.max(0, this.bloom - dt * 0.25);
    this.recoil *= Math.max(0, 1 - dt * 7); this.recoilYaw *= Math.max(0, 1 - dt * 7);
    this.kick *= Math.max(0, 1 - dt * 11);
    this.kickRoll = (this.kickRoll || 0) * Math.max(0, 1 - dt * 9); this.kickYaw = (this.kickYaw || 0) * Math.max(0, 1 - dt * 9);

    // weapon switching
    if (this.switchT > 0) {
      this.switchT -= dt;
      if (this.pending && this.switchT < 0.16) {
        this.models[this.cur].g.visible = false;
        this.cur = this.pending; this.pending = null;
        this.models[this.cur].g.visible = true;
      }
    }
    // inputs
    if (!g.locked) return this.animate(dt);
    const carried = [...this.owned];
    for (let i = 0; i < 3; i++) if (input.pressed('Digit' + (i + 1)) && carried[i]) this.equip(carried[i]);
    if (input.wheel) { this.cycle(input.wheel > 0 ? 1 : -1); }
    if (input.pressed('KeyR')) this.startReload();
    if ((input.pressed('KeyV') || input.pressed('KeyF')) && this.meleeCd <= 0) this.melee();
    if (input.pressed('KeyG') && this.grenades > 0 && this.grenT <= 0) this.throwGrenade();
    if (this.grenT > 0) this.grenT -= dt;

    const wantAds = input.mouse.right && !P.sprinting && this.switchT <= 0 && this.meleeT <= 0 && this.drinkT <= 0;
    this.ads += ((wantAds ? 1 : 0) - this.ads) * Math.min(1, dt * (g.perks?.has('steady') ? 18 : 12));

    // reload progress
    if (this.reloading) {
      this.reloadT -= dt;
      if (w.shellReload) {
        if (this.reloadT <= 0) {
          const a = this.ammo[this.cur];
          a.mag++; if (a.reserve !== Infinity) a.reserve--;
          this.shellPhase = 1;
          if (a.mag >= this.magSize(this.cur) || a.reserve <= 0) { this.reloading = false; audio.play('reload'); }
          else { this.reloadT = w.reload * g.reloadMul(); audio.play('shell'); }
        }
      } else if (this.reloadT <= 0) {
        const a = this.ammo[this.cur], need = this.magSize(this.cur) - a.mag;
        const take = a.reserve === Infinity ? need : Math.min(need, a.reserve);
        a.mag += take; if (a.reserve !== Infinity) a.reserve -= take;
        this.reloading = false;
      }
    }
    // firing
    const trig = input.mouse.left;
    const clicked = input.mouse.leftPressed;
    if (clicked) this.buffer = 0.18;
    const wants = w.auto ? trig : (this.buffer > 0);
    if (this.drinkT > 0) this.drinkT -= dt;
    if (wants && this.fireCd <= 0 && this.switchT <= 0 && this.meleeT <= 0 && this.drinkT <= 0) {
      const a = this.ammo[this.cur];
      if (w.shellReload && this.reloading && a.mag > 0) this.reloading = false;
      if (!this.reloading) {
        if (a.mag > 0) { this.fire(); this.buffer = 0; }
        else if (a.reserve > 0) this.startReload();
        else if (clicked) { audio.play('click'); this.fireCd = 0.25; }
      }
    }
    this.animate(dt);
  }

  // ------------------------------------------------------------ shooting
  fire() {
    const g = this.game, w = this.def, P = g.player, cam = g.camera;
    const a = this.ammo[this.cur];
    if (!g.cheat('ammo')) a.mag--;
    this.fireCd = 60 / (w.rpm * g.fireRateMul());
    cam.getWorldDirection(_f);
    _r.set(1, 0, 0).applyQuaternion(cam.quaternion);
    _u.set(0, 1, 0).applyQuaternion(cam.quaternion);
    const origin = cam.position.clone();
    const spread = this.spreadNow();
    this.bloom = Math.min(w.bloomMax ?? 0.06, this.bloom + w.bloom);
    // recovery waits a little longer than the gap between shots, so held fire never recovers
    this.bloomHold = Math.max(0.15, this.fireCd * 1.2);
    // world-space muzzle point for tracers (approximate gun position in front of camera)
    const muzzle = this.muzzleWorld();
    const dmgMul = g.damageMul();
    if (w.projectile) {
      const aim = this.aimPoint(origin, _f);
      const dir = aim.sub(muzzle).normalize();
      const n = w.twin ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const d = dir.clone();
        if (n > 1) d.addScaledVector(_r, (i ? 1 : -1) * 0.035).normalize();
        g.projectiles.spawn(w.projectile, muzzle.clone().addScaledVector(d, 0.2).addScaledVector(_r, n > 1 ? (i ? 0.12 : -0.12) : 0), d.multiplyScalar(w.speed), { owner: 'player', dmg: w.dmg * dmgMul, splash: w.splash, weapon: this.cur });
      }
      g.stats.shots++;
    } else {
      const pellets = w.pellets || 1;
      const headMul = w.headMul * (g.perks?.has('topper') ? 1.5 : 1);
      const acc = new Map();
      let anyHit = false;
      for (let i = 0; i < pellets; i++) {
        const r = spread * Math.sqrt(Math.random()), th = Math.random() * Math.PI * 2;
        _d.copy(_f).addScaledVector(_r, Math.cos(th) * r).addScaledVector(_u, Math.sin(th) * r).normalize();
        const res = this.trace(origin, _d, w.pierce);
        g.quest?.shot(origin, _d, res.t);
        const end = origin.clone().addScaledVector(_d, res.t);
        let falloff = 1;
        if (w.falloff) { const [n, f, m] = w.falloff; falloff = res.t <= n ? 1 : res.t >= f ? m : 1 - (1 - m) * (res.t - n) / (f - n); }
        let pierceMul = 1;
        for (const h of res.hits) {
          const e = h.e;
          const dmg = w.dmg * dmgMul * falloff * pierceMul * (h.head ? headMul : 1);
          pierceMul *= 0.85;
          const rec = acc.get(e) || { dmg: 0, head: false, point: h.point, n: 0 };
          rec.dmg += dmg; rec.head = rec.head || h.head; rec.n++;
          acc.set(e, rec);
          anyHit = true;
        }
        if (!res.hits.length || w.pierce) {
          if (res.world) {
            const n = res.world;
            g.fx.impact(end, n, end.y < 0.05 ? 'snow' : 'stone');
            // a mark where it struck: a bullet hole, a splat of snow, or a burst of frost
            if (!n.box?.door) g.fx.markShot(origin, _d, res.t, this.cur === 'flurry' ? 'snow' : this.cur === 'icicle' ? 'frost' : 'hole');
            if (end.y < 0.05 && this.cur === 'flurry' && Math.random() < 0.3) g.fx.decal(end.x, end.z, 'splat', 0.5);
          }
        }
        if (this.cur === 'icicle') this.iceBeam(muzzle, end);
        else if (pellets === 1 || i % 3 === 0) g.fx.tracer(muzzle, end, w.tracer, this.cur === 'flurry' ? 0.05 : 0.03, this.cur === 'flurry' ? 0.06 : 0.05);
        // let teammates see the shot (shotguns: a few pellets, one sound)
        if (g.mp && (pellets === 1 || i % 4 === 0)) g.mp.event(['shot', this.cur, r2(muzzle.x), r2(muzzle.y), r2(muzzle.z), r2(end.x), r2(end.y), r2(end.z), i === 0 ? 1 : 0]);
      }
      g.stats.shots++;
      if (anyHit) g.stats.hits++;
      let killed = false, head = false;
      for (const [e, rec] of acc) {
        const wasDead = e.dead || e.hp <= 0;
        if (w.frostbite && e.slowT > 0) rec.dmg *= w.frostbite;
        rec.dmg = e.hurt(rec.dmg, { head: rec.head, point: rec.point, dir: _f.clone(), knock: w.knock ? w.knock * rec.n : 0.6, chill: w.chill, weapon: this.cur });
        if (!e.dead) {
          if (w.burn) e.ignite(w.dmg * dmgMul * 1.2, 3);
          if (w.freezeHit) e.freeze(e.T.boss ? 0.35 : 1.6);
        }
        if (rec.head) { head = true; g.stats.headshots++; }
        // points for every hit that doesn't kill (kills pay out separately)
        if (!wasDead && !e.dead && e.hp > 0) g.hitPoints(e);
        if (!wasDead && (e.dead || e.hp <= 0)) {
          killed = true;
          if (rec.head && g.gifts.has('jingle')) { const am = this.ammo[this.cur]; am.mag = Math.min(this.magSize(this.cur), am.mag + 2); }
        }
        g.fx.number(rec.point, rec.dmg, rec.head ? 'head' : 'normal');
        g.fx.burst(rec.point, { count: Math.min(10, 3 + rec.n), color: e.T.gib, speed: 3.5, size: 0.12, life: 0.5, dir: { x: -_f.x, y: 0.4, z: -_f.z }, spread: 0.8 });
        if (this.cur === 'flurry') g.fx.puff(rec.point, 0xeaf6ff, 1, 0.4, 0.4);
      }
      if (acc.size) {
        g.hud.hitmarker(killed, head);
        audio.play(head ? 'headshot' : 'hit', { pitch: 0.9 + Math.random() * 0.2, vol: 0.7 });
      }
    }
    // feedback
    audio.play(w.sound, { pitch: (w.pitch || 1) * (0.95 + Math.random() * 0.1) });
    // Part of each kick climbs your actual aim (pull down to control it); the rest is a
    // camera punch that settles back on its own.
    const steady = g.perks?.has('steady') ? 0.65 : 1;
    const rc = w.recoil * RECOIL_SCALE * (1 - this.ads * 0.4) * (P.crouching ? 0.8 : 1) * steady;
    P.pitch = Math.min(1.55, P.pitch + rc * RECOIL_CLIMB);
    P.yaw += (Math.random() - 0.5) * rc * 0.25;
    this.recoil += rc * (1 - RECOIL_CLIMB);
    this.recoilYaw += (Math.random() - 0.5) * rc * 0.6;
    this.kick = Math.min(1.8, this.kick + w.kick * 4 * steady);
    // each shot also twists the gun a little, a different way every time
    this.kickRoll = (this.kickRoll || 0) * 0.5 + (Math.random() - 0.5) * w.kick * 2.4;
    this.kickYaw = (this.kickYaw || 0) * 0.5 + (Math.random() - 0.5) * w.kick * 1.2;
    this.flashT = 0.05;
    const vm = this.models[this.cur];
    vm.flash.visible = true;
    vm.flash.material.rotation = Math.random() * Math.PI;
    vm.flash.scale.setScalar((w.flashSize ?? (this.cur === 'bauble' ? 0.32 : this.cur === 'pistol' ? 0.16 : 0.22)) * (0.8 + Math.random() * 0.4));
    this.vmLight.color.setHex(w.flash);
    this.vmLight.intensity = 3;
    g.fx.flash(muzzle, w.flash, w.flashLight ?? (this.cur === 'bauble' || this.cur === 'candle' ? 18 : 8), 0.06);
    g.shake(w.shake ?? (this.cur === 'bauble' ? 0.12 : this.cur === 'icicle' ? 0.15 : 0.03));
    if (vm.spin) vm.spinTo = (vm.spinTo || 0) + Math.PI / 3;   // the revolver's cylinder turns a chamber
    if (w.pellets) {
      g.fx.burst(muzzle, { count: 10, color: 0xffd060, speed: 6, size: 0.12, life: 0.35, glow: true, shape: SHAPE.SPARK, dir: { x: _f.x * 2, y: _f.y * 2, z: _f.z * 2 }, spread: 0.5, gravity: 2 });
      P.vel.addScaledVector(_f, P.onGround ? -0.8 : -3.5);
    }
    if (this.ammo[this.cur].mag === 0 && this.ammo[this.cur].reserve > 0) setTimeout(() => { if (this.cur === w.id && this.ammo[w.id].mag === 0) this.startReload(); }, 220);
  }

  iceBeam(from, to) {
    const g = this.game;
    g.fx.tracer(from, to, 0x80e8ff, 0.09, 0.35);
    g.fx.tracer(from, to, 0xffffff, 0.03, 0.2);
    const L = from.distanceTo(to), n = Math.min(60, Math.floor(L * 1.5));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      _c.copy(from).lerp(to, t);
      g.fx.glow.spawn({ x: _c.x, y: _c.y, z: _c.z, vx: (Math.random() - 0.5) * 0.6, vy: (Math.random() - 0.5) * 0.6, vz: (Math.random() - 0.5) * 0.6, life: 0.6 + Math.random() * 0.4, size: 0.18, size1: 0.02, color: 0x90e8ff, shape: i % 3 ? 0 : 3 });
    }
  }

  // Ray against world + enemies; returns {t, world normal|null, hits:[{e, t, head, point}]}
  trace(origin, dir, pierce = false, maxT = 200) {
    const g = this.game;
    const wh = rayWorld(g.world, origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, maxT);
    const wt = wh ? wh.t : maxT;
    const hits = [];
    for (const e of g.enemies.list) {
      if (e.dead) continue;
      // quick reject using a bounding sphere around the enemy
      const c = e.center;
      const bt = raySphere(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, c.x, c.y, c.z, e.T.height * e.scale * 0.75 + 0.6);
      if (bt < 0 || bt > wt + 3) continue;
      let best = Infinity, head = false;
      const big = e.bigHead;
      for (const h of e.hits) {
        e.hitSphereWorld(h, _o);
        let r = h.r;
        if (big && h.head) { _o.y += h.r * 0.9; r *= 2; }
        const t = raySphere(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, _o.x, _o.y, _o.z, r);
        if (t >= 0 && t < best) { best = t; head = h.head; }
      }
      if (best < wt) hits.push({ e, t: best, head, point: origin.clone().addScaledVector(dir, best) });
    }
    hits.sort((a, b) => a.t - b.t);
    if (!pierce && hits.length) return { t: hits[0].t, world: null, hits: [hits[0]] };
    return { t: wt, world: wh ? { x: wh.nx, y: wh.ny, z: wh.nz, box: wh.box } : null, hits };
  }

  aimPoint(origin, dir) {
    const r = this.trace(origin, dir, false);
    return origin.clone().addScaledVector(dir, Math.max(2, r.t));
  }

  muzzleWorld() {
    const vm = this.models[this.cur];
    const ads = this.ads;
    // approximate where the barrel tip would sit in the world
    const local = new THREE.Vector3(THREE.MathUtils.lerp(vm.hip[0], 0, ads), THREE.MathUtils.lerp(vm.hip[1] + vm.muzzle.y, -0.02, ads), -0.75);
    return this.game.camera.localToWorld(local);
  }

  // ------------------------------------------------------------ melee + grenades
  melee() {
    const g = this.game, P = g.player;
    this.meleeT = 0.38; this.meleeCd = 0.55;
    this.reloading = false;
    audio.play('melee');
    g.camera.getWorldDirection(_f);
    const flat = new THREE.Vector3(_f.x, 0, _f.z).normalize();
    let hitAny = false;
    for (const e of g.enemies.list) {
      if (e.dead) continue;
      const dx = e.pos.x - P.pos.x, dz = e.pos.z - P.pos.z, d = Math.hypot(dx, dz);
      if (d > 2.4 + e.radius) continue;
      if ((dx * flat.x + dz * flat.z) / (d || 1) < 0.35 && d > e.radius + 0.5) continue;
      const pt = e.center.clone();
      e.hurt(60 * g.damageMul(), { point: pt, dir: flat.clone(), knock: 9, weapon: 'melee' });
      if (!e.dead && e.hp > 0) g.hitPoints(e);
      g.fx.number(pt, 60 * g.damageMul(), 'normal');
      g.fx.burst(pt, { count: 12, color: e.T.gib, speed: 5, size: 0.15 });
      g.fx.sparkle(pt, 0xff4050, 5, 3, 0.3);
      hitAny = true;
    }
    if (hitAny) { audio.play('meleeHit'); g.shake(0.15); g.hud.hitmarker(false, false); }
  }

  throwGrenade() {
    const g = this.game, P = g.player, cam = g.camera;
    if (!g.cheat('ammo')) this.grenades--;
    this.grenT = 0.6;
    cam.getWorldDirection(_f);
    const start = cam.localToWorld(new THREE.Vector3(-0.2, -0.1, -0.5));
    const v = _f.clone().multiplyScalar(18); v.y += 4; v.add(P.vel.clone().multiplyScalar(0.5));
    g.projectiles.spawn('grenade', start, v, { owner: 'player', dmg: 170 * g.damageMul() * (g.gifts.has('stocking') ? 1.4 : 1), splash: 5.2, weapon: 'boom' });
    audio.play('throw');
  }

  // ------------------------------------------------------------ viewmodel animation
  animate(dt) {
    const g = this.game, P = g.player, input = g.input;
    const vm = this.models[this.cur], w = this.def;
    const ads = this.ads;
    // sway lags behind mouse look
    this.swayV.x += (-input.mdx * 0.00025 - this.sway.x) * Math.min(1, dt * 10);
    this.swayV.y += (input.mdy * 0.00025 - this.sway.y) * Math.min(1, dt * 10);
    this.sway.x += this.swayV.x; this.sway.y += this.swayV.y;
    this.swayV.multiplyScalar(0.5);
    this.sway.clampScalar(-0.06, 0.06);
    this.sway.multiplyScalar(Math.max(0, 1 - dt * 6));
    const sp = Math.hypot(P.vel.x, P.vel.z);
    const bobAmt = P.onGround ? Math.min(1, sp / 7) * (1 - ads * 0.85) : 0;
    const bx = Math.sin(P.bob) * 0.012 * bobAmt, by = -Math.abs(Math.cos(P.bob)) * 0.014 * bobAmt;
    let x = THREE.MathUtils.lerp(vm.hip[0], -(vm.sightX || 0) * vm.s, ads);
    let y = THREE.MathUtils.lerp(vm.hip[1], -vm.sightY * vm.s, ads);
    let z = THREE.MathUtils.lerp(vm.hip[2], vm.ads, ads);
    let rx = 0, ry = 0, rz = 0;
    // sprint pose
    const spr = P.sprinting && this.meleeT <= 0 ? 1 : 0;
    this.sprintK = THREE.MathUtils.lerp(this.sprintK || 0, spr, Math.min(1, dt * 8));
    x += this.sprintK * 0.02; y -= this.sprintK * 0.05; rx -= this.sprintK * 0.3; ry += this.sprintK * 0.7;
    // sliding: the gun tips over to the side
    this.slideK = THREE.MathUtils.lerp(this.slideK || 0, P.slideT > 0 ? 1 - ads * 0.7 : 0, Math.min(1, dt * 10));
    x -= this.slideK * 0.04; y -= this.slideK * 0.02; rz += this.slideK * 0.4;
    // reload dip
    if (this.reloading && !w.shellReload) {
      const t = 1 - this.reloadT / this.reloadMax;
      // guns with a reload of their own to show (cylinder, break action) dip less
      const k = Math.sin(Math.min(1, t) * Math.PI) * (vm.spin || vm.brk ? 0.45 : 1);
      y -= k * 0.12; rx -= k * 0.5; rz += k * 0.6;
    }
    if (w.shellReload) {
      if (this.reloading) { rz += 0.35; y -= 0.03; }
      this.shellPhase = Math.max(0, this.shellPhase - dt * 6);
      if (vm.pump) vm.pump.position.z = -0.28 + Math.sin(this.shellPhase * Math.PI) * 0.06 + (this.fireCd > 0 ? Math.sin(Math.max(0, this.fireCd) / (60 / w.rpm) * Math.PI) * 0.08 : 0);
    }
    // switching: lower then raise
    if (this.switchT > 0) { const k = Math.sin(Math.min(1, this.switchT / 0.32) * Math.PI); y -= k * 0.25; rx -= k * 0.6; }
    // drinking a perk: the gun drops out of view for a moment
    if (this.drinkT > 0) { const k = Math.sin(Math.min(1, this.drinkT / 1.0) * Math.PI); y -= k * 0.45; rx -= k * 0.9; }
    // melee: the gun dips while the candy cane swings across
    if (this.meleeT > 0) {
      this.meleeT -= dt;
      const t = 1 - this.meleeT / 0.38;
      y -= 0.2 * Math.sin(t * Math.PI);
      this.cane.visible = true;
      this.cane.position.set(0.35 - t * 0.7, -0.25 + Math.sin(t * Math.PI) * 0.1, -0.45);
      this.cane.rotation.set(-0.3, 0, 1.2 - t * 2.6);
    } else this.cane.visible = false;
    // kick from firing
    // the gun punches back into the shoulder and the muzzle flips up
    const kk = this.kick * (1 - ads * 0.35);
    z += kk * 0.085; y += kk * 0.012; rx += kk * 0.24; rz += this.kickRoll * (1 - ads * 0.5); ry += this.kickYaw;
    this.root.position.set(x + bx + this.sway.x, y + by + this.sway.y, z);
    this.root.rotation.set(rx + this.sway.y * 2, ry + this.sway.x * 2, rz + this.sway.x * 1.5);
    vm.g.visible = !(w.scope && ads > 0.85);
    if (vm.reticle) vm.reticle.material.opacity = 0.25 + ads * 0.75;
    if (vm.tip) vm.tip.visible = this.ammo.candle.mag > 0 && !(this.reloading && this.cur === 'candle');
    // revolver: the cylinder clicks round after each shot; on a reload it swings out to the left
    if (vm.spin) {
      vm.spinAt = (vm.spinAt || 0) + ((vm.spinTo || 0) - (vm.spinAt || 0)) * Math.min(1, dt * 22);
      const out = this.reloading ? Math.sin(Math.min(1, (1 - this.reloadT / this.reloadMax) * 1.15) * Math.PI) : 0;
      vm.spin.rotation.z = vm.spinAt + out * 6;
      vm.crane.rotation.z = out * 0.9;
    }
    // coach gun: the barrels break open on their hinge to reload
    if (vm.brk) {
      const t = this.reloading ? 1 - this.reloadT / this.reloadMax : 0;
      vm.brk.rotation.x = -Math.min(1, Math.sin(Math.min(1, t * 1.1) * Math.PI) * 1.6) * 0.55;
    }
    // LMG: the belt jiggles as it feeds
    if (vm.belt) vm.belt.position.y = this.fireCd > 0 && this.ammo.lmg.mag > 0 ? Math.sin(performance.now() * 0.09) * 0.002 : 0;
    if (vm.core) vm.core.color.setHSL(0.53, 1, 0.55 + Math.sin(performance.now() * 0.006) * 0.15);
    if (vm.glowCore) vm.glowCore.color.setHSL(0.4, 1, 0.55 + Math.sin(performance.now() * 0.01) * 0.2);
    // muzzle flash
    this.flashT -= dt;
    if (this.flashT <= 0) { for (const id of WEAPON_ORDER) this.models[id].flash.visible = false; this.vmLight.intensity = 0; }
  }
}
