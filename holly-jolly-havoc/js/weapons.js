// Player arsenal: definitions, first-person viewmodels and firing logic.
import * as THREE from 'three';
import { TX } from './textures.js';
import { mat, glowMat, projectUV, roundedBox } from './materials.js';
import { rayWorld, raySphere } from './collide.js';
import { audio } from './audio.js';
import { SHAPE } from './effects.js';

export const WEAPONS = {
  pistol: { id: 'pistol', name: 'Peppermint Pistol', slot: 1, dmg: 26, rpm: 360, auto: false, mag: 12, reserve: Infinity, reload: 1.1, spread: 0.008, adsSpread: 0.001, moveSpread: 0.02, bloom: 0.012, bloomMax: 0.03, recoil: 0.018, kick: 0.07, headMul: 2.2, falloff: [30, 60, 0.6], sound: 'pistol', tracer: 0xffe0e0, adsFov: 0.82, flash: 0xffd0a0, price: 0, desc: 'Reliable peppermint sidearm. Never runs dry.' },
  flurry: { id: 'flurry', name: 'Flurry SMG', slot: 2, dmg: 17, rpm: 880, auto: true, mag: 40, reserve: 200, maxReserve: 320, reload: 1.6, spread: 0.022, adsSpread: 0.008, moveSpread: 0.025, bloom: 0.004, bloomMax: 0.03, recoil: 0.009, kick: 0.026, headMul: 1.8, falloff: [18, 40, 0.5], chill: 1.0, sound: 'smg', tracer: 0xdff4ff, adsFov: 0.8, flash: 0xc8f0ff, price: 600, desc: 'Hoses down packed snowballs. Hits chill enemies, slowing them.' },
  bauble: { id: 'bauble', name: 'Bauble Blaster', slot: 3, dmg: 18, pellets: 10, rpm: 92, auto: true, mag: 6, reserve: 30, maxReserve: 54, reload: 0.48, shellReload: true, spread: 0.075, adsSpread: 0.04, moveSpread: 0.02, bloom: 0, recoil: 0.07, kick: 0.16, headMul: 1.5, falloff: [9, 28, 0.25], knock: 3.6, sound: 'shotgun', tracer: 0xffd070, adsFov: 0.88, flash: 0xffc060, price: 1100, desc: 'Ten glittering pellets per blast. Knocks foes back.' },
  candle: { id: 'candle', name: 'Roman Candle', slot: 4, dmg: 220, splash: 4.8, projectile: 'rocket', speed: 46, rpm: 75, auto: false, mag: 4, reserve: 12, maxReserve: 24, reload: 2.1, spread: 0, adsSpread: 0, moveSpread: 0, bloom: 0, recoil: 0.06, kick: 0.26, headMul: 1, sound: 'launcher', adsFov: 0.85, flash: 0xffa040, price: 1900, desc: 'Festive fireworks with a big confetti boom. Rocket-jump with care.' },
  icicle: { id: 'icicle', name: 'Icicle Lance', slot: 5, dmg: 270, pierce: true, rpm: 60, auto: false, mag: 5, reserve: 15, maxReserve: 30, reload: 2.3, spread: 0.0, adsSpread: 0, moveSpread: 0.035, bloom: 0, recoil: 0.12, kick: 0.30, headMul: 2.5, sound: 'rail', tracer: 0x80e8ff, adsFov: 0.32, scope: true, flash: 0x90f0ff, price: 2600, desc: 'Piercing beam of pure frost. Scope in with right-click.' },
};
WEAPONS.rifle = { id: 'rifle', name: 'Nutcracker Rifle', slot: 6, dmg: 34, rpm: 600, auto: true, mag: 30, reserve: 150, maxReserve: 240, reload: 2.0, spread: 0.016, adsSpread: 0.003, moveSpread: 0.03, bloom: 0.006, bloomMax: 0.03, recoil: 0.014, kick: 0.05, headMul: 2.0, falloff: [30, 60, 0.65], sound: 'rifle', tracer: 0xffe8c0, adsFov: 0.72, flash: 0xffd090, price: 1400, desc: 'Full-auto nutcracker carbine. Hits hard at range.' };
WEAPONS.aurora = { id: 'aurora', name: 'Aurora Ray', slot: 7, dmg: 300, splash: 2.4, projectile: 'ray', speed: 70, rpm: 170, auto: false, mag: 20, reserve: 100, maxReserve: 160, reload: 2.4, spread: 0.004, adsSpread: 0, moveSpread: 0.01, bloom: 0, recoil: 0.03, kick: 0.08, headMul: 1, sound: 'ray', adsFov: 0.8, flash: 0x60ff90, price: 0, desc: 'Captured northern lights. Only the Mystery Present has one.' };
export const WEAPON_ORDER = ['pistol', 'flurry', 'bauble', 'candle', 'icicle', 'rifle', 'aurora'];
// what the Mystery Present hands out, and how often
export const BOX_WEIGHTS = { flurry: 10, rifle: 10, bauble: 9, icicle: 7, candle: 6, aurora: 3 };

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
  if (size && (tex !== 'candy' || geo.type === 'BoxGeometry' || geo.type === 'RoundedBoxGeometry')) geo = projectUV(geo, size * (material.map?.repeat.x || 1));
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
};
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
// a little reflex sight: hood, tinted glass and a reticle centred at (x, y, z)
function reflexSight(g, x, y, z, color, kind = 'dot', size = 1) {
  const dark = F.gun();
  const W = 0.068 * size, H = 0.056 * size, T = 0.006, D = 0.045;
  Mk(g, RB(W + 0.012, 0.02, D + 0.03), dark, x, y - H / 2 - 0.012, z);
  for (const s of [-1, 1]) Mk(g, RB(T, H + T, D), dark, x + s * (W / 2 + T / 2), y, z);
  Mk(g, RB(W + 2 * T, T, D), dark, x, y + H / 2 + T / 2, z);
  // front edge of the hood gets a festive trim
  Mk(g, RB(W + 2 * T + 0.004, 0.006, 0.006), F.brass(), x, y + H / 2 + T, z - D / 2);
  const glass = glassMat(0x9fd8ff, 0.14, { metalness: 0.4 });
  Mk(g, new THREE.PlaneGeometry(W, H), glass, x, y, z - D / 2 + 0.004);
  const s = kind === 'chevron' ? 0.05 : 0.032;
  return Mk(g, new THREE.PlaneGeometry(s * size, s * size), reticleMat(kind, color), x, y, z);
}

function vmPistol() {
  const g = new THREE.Group();
  const candy = F.candy();
  const red = F.poly(0xa8101e);
  const gold = F.brass();
  Mk(g, RB(0.055, 0.065, 0.3), candy, 0, 0.055, -0.12);
  Mk(g, new THREE.CylinderGeometry(0.017, 0.017, 0.05, 10), gold, 0, 0.055, -0.29, Math.PI / 2);
  Mk(g, RB(0.05, 0.15, 0.075), red, 0, -0.035, 0.0, 0.25);
  Mk(g, new THREE.CylinderGeometry(0.042, 0.042, 0.012, 20), candy, 0.031, 0.04, -0.05, 0, 0, Math.PI / 2);
  Mk(g, new THREE.TorusGeometry(0.03, 0.006, 6, 12, Math.PI), gold, 0, 0.0, -0.06, 0, Math.PI / 2, Math.PI);
  // three-dot iron sights: front post in the rear notch
  const blk = F.gun();
  Mk(g, RB(0.007, 0.025, 0.012), blk, 0, 0.1, -0.258);
  glowDot(g, 0xff4060, 0, 0.104, -0.2515, 0.0034);
  Mk(g, RB(0.042, 0.012, 0.016), blk, 0, 0.094, -0.004);
  for (const s of [-1, 1]) {
    Mk(g, RB(0.012, 0.022, 0.016), blk, s * 0.0135, 0.104, -0.004);
    glowDot(g, 0x50ff90, s * 0.0135, 0.105, 0.0045, 0.003);
  }
  mittens(g, [0, -0.04, 0.035], [-0.035, -0.06, 0.0]);
  return { g, muzzle: new THREE.Vector3(0, 0.055, -0.33), sightY: 0.105, hip: [0.27, -0.23, -0.5], ads: -0.33 };
}
function vmFlurry() {
  const g = new THREE.Group();
  const ice = F.paint(0xcfe6f5);
  const dark = F.gun(0xc0cce0);
  const grip = F.poly(0x3a4250);
  const snow = mat('snow', { roughness: 0.8 });
  Mk(g, RB(0.075, 0.09, 0.4), ice, 0, 0.05, -0.12);
  Mk(g, new THREE.CylinderGeometry(0.022, 0.026, 0.2, 10), dark, 0, 0.05, -0.41, Math.PI / 2);
  Mk(g, new THREE.TorusGeometry(0.028, 0.008, 6, 12), dark, 0, 0.05, -0.5);
  const drum = Mk(g, new THREE.CylinderGeometry(0.085, 0.085, 0.07, 24, 1, true), glassMat(0xaaddff, 0.35, { side: THREE.DoubleSide }), 0, -0.04, -0.1, 0, 0, Math.PI / 2);
  void drum;
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; Mk(g, new THREE.SphereGeometry(0.026, 8, 6), snow, 0, -0.04 + Math.sin(a) * 0.05, -0.1 + Math.cos(a) * 0.05); }
  Mk(g, RB(0.05, 0.13, 0.06), grip, 0, -0.03, 0.03, 0.2);
  Mk(g, RB(0.04, 0.05, 0.16), grip, 0, 0.0, 0.15, -0.12);
  const reticle = reflexSight(g, 0, 0.148, -0.08, 0xff3a4a, 'dot');
  mittens(g, [0, -0.04, 0.06], [-0.01, -0.0, -0.3]);
  return { g, muzzle: new THREE.Vector3(0, 0.05, -0.52), sightY: 0.148, hip: [0.26, -0.24, -0.47], ads: -0.34, reticle };
}
function vmBauble() {
  const g = new THREE.Group();
  const gold = F.brass();
  const wood = F.wood();
  for (const s of [-1, 1]) {
    Mk(g, new THREE.CylinderGeometry(0.024, 0.024, 0.55, 16), gold, s * 0.026, 0.06, -0.3, Math.PI / 2);
    Mk(g, new THREE.TorusGeometry(0.026, 0.007, 8, 16), F.paint(0xc0182a), s * 0.026, 0.06, -0.575);
  }
  Mk(g, RB(0.09, 0.08, 0.16), F.steel(0xb4b6c0), 0, 0.045, -0.0);
  const pump = Mk(g, RB(0.08, 0.05, 0.16), wood, 0, 0.01, -0.28);
  Mk(g, RB(0.06, 0.09, 0.3), wood, 0, -0.05, 0.2, 0.15);
  // vent rib with a glowing front bead, and a ghost ring on the receiver
  const blk = F.gun();
  Mk(g, RB(0.018, 0.008, 0.5), gold, 0, 0.088, -0.33);
  Mk(g, RB(0.006, 0.012, 0.006), gold, 0, 0.095, -0.565);
  glowDot(g, 0xffe070, 0, 0.102, -0.565, 0.0065);
  Mk(g, new THREE.TorusGeometry(0.019, 0.0045, 8, 20), blk, 0, 0.102, -0.02);
  Mk(g, RB(0.01, 0.018, 0.012), blk, 0, 0.08, -0.02);
  mittens(g, [0, -0.04, 0.06], [-0.0, -0.025, -0.28]);
  return { g, muzzle: new THREE.Vector3(0, 0.06, -0.6), sightY: 0.102, hip: [0.26, -0.25, -0.45], ads: -0.38, pump };
}
function vmCandle() {
  const g = new THREE.Group();
  // laminated paper tube, like a real firework
  const tube = mat('wrap_red', { roughness: 0.55, clearcoat: 0.5, clearcoatRoughness: 0.25 });
  const gold = F.brass();
  const grip = F.poly(), mount = F.gun();
  Mk(g, new THREE.CylinderGeometry(0.07, 0.07, 0.7, 24), tube, 0, 0.07, -0.2, Math.PI / 2);
  for (const z of [-0.52, -0.2, 0.12]) Mk(g, new THREE.TorusGeometry(0.072, 0.012, 6, 18), gold, 0, 0.07, z);
  const tip = Mk(g, new THREE.ConeGeometry(0.05, 0.12, 12), gold, 0, 0.07, -0.58, -Math.PI / 2);
  Mk(g, RB(0.045, 0.13, 0.06), grip, 0, -0.04, -0.05, 0.2);
  Mk(g, RB(0.04, 0.1, 0.05), grip, 0, -0.02, -0.33, 0.1);
  // side-mounted sight so the tube sits off to the right instead of filling the view
  Mk(g, RB(0.06, 0.014, 0.04), mount, -0.075, 0.085, -0.12);
  const reticle = reflexSight(g, -0.115, 0.118, -0.12, 0x50ff90, 'chevron', 1.1);
  mittens(g, [0, -0.06, -0.03], [0.0, -0.04, -0.33]);
  return { g, muzzle: new THREE.Vector3(0, 0.07, -0.6), sightY: 0.118, sightX: -0.115, hip: [0.28, -0.26, -0.43], ads: -0.36, tip, reticle };
}
function vmIcicle() {
  const g = new THREE.Group();
  // clear ice: cracks and frost from the pond texture show in its surface, not its colour
  const ice = glassMat(0xcff4ff, 0.8, { normalMap: TX.ice_n, roughnessMap: TX.ice_r, roughness: 0.12, depthWrite: true });
  const core = glowMat(0x60e0ff).clone();
  const dark = F.gun(0xa8bcd8);
  const crystal = Mk(g, new THREE.CylinderGeometry(0.018, 0.05, 0.75, 6), ice, 0, 0.06, -0.38, -Math.PI / 2);
  void crystal;
  Mk(g, new THREE.CylinderGeometry(0.012, 0.012, 0.7, 6), core, 0, 0.06, -0.36, Math.PI / 2);
  Mk(g, RB(0.08, 0.1, 0.25), dark, 0, 0.04, 0.0);
  Mk(g, RB(0.05, 0.13, 0.06), F.poly(0x2a3442), 0, -0.04, 0.06, 0.2);
  Mk(g, RB(0.05, 0.08, 0.2), knit(), 0, 0.03, 0.22);
  Mk(g, new THREE.CylinderGeometry(0.025, 0.025, 0.22, 12), dark, 0, 0.13, -0.04, Math.PI / 2);
  Mk(g, new THREE.CylinderGeometry(0.03, 0.025, 0.03, 12), dark, 0, 0.13, -0.16, Math.PI / 2);
  Mk(g, new THREE.CircleGeometry(0.022, 16), new THREE.MeshBasicMaterial({ color: 0x3aa8d8, toneMapped: false }), 0, 0.13, 0.071);
  Mk(g, new THREE.CircleGeometry(0.027, 16), new THREE.MeshStandardMaterial({ color: 0x80e8ff, metalness: 0.9, roughness: 0.05, emissive: 0x1a5070 }), 0, 0.13, -0.176, 0, Math.PI, 0);
  for (let i = 0; i < 3; i++) Mk(g, new THREE.ConeGeometry(0.015, 0.08, 5), ice, Math.cos(i * 2.1) * 0.04, 0.06 + Math.sin(i * 2.1) * 0.04, -0.2, -Math.PI / 2 + 0.3, 0, 0);
  mittens(g, [0, -0.04, 0.09], [-0.0, 0.0, -0.22]);
  return { g, muzzle: new THREE.Vector3(0, 0.06, -0.76), sightY: 0.13, hip: [0.26, -0.24, -0.46], ads: -0.25, core };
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
  const g = new THREE.Group();
  const red = F.paint(0xb3121f);
  const gold = F.brass();
  const wood = F.wood();
  const blk = F.gun();
  // receiver ends just behind the rear sight, so aiming doesn't put a red slab under your eye
  Mk(g, RB(0.07, 0.085, 0.34), red, 0, 0.05, -0.14);
  Mk(g, new THREE.CylinderGeometry(0.016, 0.018, 0.36, 10), blk, 0, 0.065, -0.48, Math.PI / 2);
  Mk(g, RB(0.062, 0.06, 0.26), wood, 0, 0.032, -0.38);
  for (const z of [-0.29, -0.47]) Mk(g, new THREE.TorusGeometry(0.037, 0.007, 6, 14), gold, 0, 0.042, z);
  Mk(g, RB(0.045, 0.15, 0.06), F.poly(), 0, -0.065, -0.13, -0.22);
  Mk(g, RB(0.045, 0.12, 0.055), wood, 0, -0.05, 0.03, 0.25);
  // stock drops away from the sight line so it sits below the view when aiming, not under your eye
  Mk(g, RB(0.05, 0.07, 0.24), wood, 0, -0.022, 0.15, 0.2);
  // nutcracker hat badge on the left of the receiver: seen from the hip, out of the sight line
  const hatM = F.paint(0x161616);
  Mk(g, new THREE.CylinderGeometry(0.019, 0.024, 0.03, 12), hatM, -0.05, 0.055, -0.06, 0, 0, Math.PI / 2);
  Mk(g, new THREE.CylinderGeometry(0.0245, 0.0245, 0.007, 12), gold, -0.039, 0.055, -0.06, 0, 0, Math.PI / 2);
  Mk(g, new THREE.CylinderGeometry(0.02, 0.02, 0.003, 12), F.paint(0xc0182a), -0.0655, 0.055, -0.06, 0, 0, Math.PI / 2);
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
  mittens(g, [0, -0.045, 0.06], [0, -0.01, -0.36]);
  return { g, muzzle: new THREE.Vector3(0, 0.065, -0.67), sightY: 0.138, hip: [0.26, -0.24, -0.47], ads: -0.36 };
}
function vmAurora() {
  const g = new THREE.Group();
  const silver = F.steel(0xe0e4ec);
  const dark = F.gun(0xb0b8d0);
  const gold = F.brass();
  const glow = new THREE.MeshBasicMaterial({ color: 0x60ff9a, toneMapped: false });
  Mk(g, new THREE.CylinderGeometry(0.05, 0.06, 0.3, 14), silver, 0, 0.05, -0.1, Math.PI / 2);
  Mk(g, new THREE.CylinderGeometry(0.034, 0.034, 0.24, 20), glassMat(0x9affd0, 0.35), 0, 0.05, -0.32, Math.PI / 2);
  Mk(g, new THREE.CylinderGeometry(0.012, 0.012, 0.26, 8), glow, 0, 0.05, -0.32, Math.PI / 2);
  for (let i = 0; i < 4; i++) Mk(g, new THREE.TorusGeometry(0.04, 0.008, 6, 16), dark, 0, 0.05, -0.22 - i * 0.065);
  Mk(g, new THREE.CylinderGeometry(0.03, 0.078, 0.06, 18), silver, 0, 0.05, -0.47, Math.PI / 2);
  Mk(g, new THREE.SphereGeometry(0.024, 10, 8), glow, 0, 0.05, -0.5);
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; Mk(g, RB(0.012, 0.05, 0.12), gold, Math.cos(a) * 0.06, 0.05 + Math.sin(a) * 0.06, -0.05, 0, 0, a); }
  Mk(g, RB(0.045, 0.13, 0.06), F.poly(0x30343c), 0, -0.05, -0.02, 0.25);
  const reticle = reflexSight(g, 0, 0.13, -0.12, 0x60ff9a, 'dot', 0.9);
  mittens(g, [0, -0.05, 0.03], [0, -0.025, -0.3]);
  return { g, muzzle: new THREE.Vector3(0, 0.05, -0.52), sightY: 0.13, hip: [0.26, -0.24, -0.45], ads: -0.34, reticle, glowCore: glow };
}
const BUILDERS = { pistol: vmPistol, flurry: vmFlurry, bauble: vmBauble, candle: vmCandle, icicle: vmIcicle, rifle: vmRifle, aurora: vmAurora };

// The same gun models for other players' avatars, without the first-person mittens.
export function worldGun(id) {
  const vm = (BUILDERS[id] || vmPistol)();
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
      const vm = BUILDERS[id]();
      vm.s = id === 'pistol' ? 0.85 : 0.72;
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
    this.ads += ((wantAds ? 1 : 0) - this.ads) * Math.min(1, dt * 12);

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
          const dmg = w.dmg * dmgMul * falloff * pierceMul * (h.head ? w.headMul : 1);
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
            if (end.y > 0.05 && n.box?.hard && !n.box.door) g.fx.bulletMark(end, n, this.cur === 'flurry' ? 'snow' : this.cur === 'icicle' ? 'frost' : 'hole');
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
    audio.play(w.sound, { pitch: 0.95 + Math.random() * 0.1 });
    // Part of each kick climbs your actual aim (pull down to control it); the rest is a
    // camera punch that settles back on its own.
    const rc = w.recoil * RECOIL_SCALE * (1 - this.ads * 0.4) * (P.crouching ? 0.8 : 1);
    P.pitch = Math.min(1.55, P.pitch + rc * RECOIL_CLIMB);
    P.yaw += (Math.random() - 0.5) * rc * 0.25;
    this.recoil += rc * (1 - RECOIL_CLIMB);
    this.recoilYaw += (Math.random() - 0.5) * rc * 0.6;
    this.kick = Math.min(1.8, this.kick + w.kick * 4);
    // each shot also twists the gun a little, a different way every time
    this.kickRoll = (this.kickRoll || 0) * 0.5 + (Math.random() - 0.5) * w.kick * 2.4;
    this.kickYaw = (this.kickYaw || 0) * 0.5 + (Math.random() - 0.5) * w.kick * 1.2;
    this.flashT = 0.05;
    const vm = this.models[this.cur];
    vm.flash.visible = true;
    vm.flash.material.rotation = Math.random() * Math.PI;
    vm.flash.scale.setScalar((this.cur === 'bauble' ? 0.32 : this.cur === 'pistol' ? 0.16 : 0.22) * (0.8 + Math.random() * 0.4));
    this.vmLight.color.setHex(w.flash);
    this.vmLight.intensity = 3;
    g.fx.flash(muzzle, w.flash, this.cur === 'bauble' || this.cur === 'candle' ? 18 : 8, 0.06);
    g.shake(this.cur === 'bauble' ? 0.12 : this.cur === 'icicle' ? 0.15 : 0.03);
    if (this.cur === 'bauble') {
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
      const k = Math.sin(Math.min(1, t) * Math.PI);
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
    if (vm.core) vm.core.color.setHSL(0.53, 1, 0.55 + Math.sin(performance.now() * 0.006) * 0.15);
    if (vm.glowCore) vm.glowCore.color.setHSL(0.4, 1, 0.55 + Math.sin(performance.now() * 0.01) * 0.2);
    // muzzle flash
    this.flashT -= dt;
    if (this.flashT <= 0) { for (const id of WEAPON_ORDER) this.models[id].flash.visible = false; this.vmLight.intensity = 0; }
  }
}
