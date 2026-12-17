// Drops: cocoa (health), candy ammo, sweater armour, bauble grenades and power-up ornaments.
import * as THREE from 'three';
import { TX } from './textures.js';
import { mat, glowMat, makePresent } from './materials.js';
import { audio } from './audio.js';

// Power-ups help the whole team. weight = how often each drops.
export const POWERS = {
  stuffer: { name: 'Stocking Stuffer', desc: 'Full ammo for everyone', color: 0x40ff90, time: 0, icon: '🧦', weight: 9 },
  naughty: { name: 'Naughty List', desc: 'Everything dies in one hit', color: 0xff3030, time: 20, icon: '📜', weight: 7 },
  cookies: { name: 'Cookie Jar', desc: 'Double cookies', color: 0xffc040, time: 20, icon: '🍪', weight: 7 },
  cracker: { name: 'Christmas Cracker', desc: 'Pop! Every enemy gone, +400 cookies', color: 0xff9030, time: 0, icon: '🧨', weight: 4 },
  elves: { name: 'Elf Repair Crew', desc: 'Every barricade rebuilt, +200 cookies', color: 0x60d0ff, time: 0, icon: '🔨', weight: 5 },
  freeze: { name: 'Deep Freeze', desc: 'Every foe frozen solid', color: 0x40c0ff, time: 0, icon: '❄️', weight: 4 },
  sugar: { name: 'Sugar Rush', desc: 'Faster moves, faster shots', color: 0xff60c0, time: 12, icon: '🍬', weight: 5 },
};
function pickPower() {
  const list = Object.entries(POWERS);
  let r = Math.random() * list.reduce((s, [, p]) => s + p.weight, 0);
  for (const [k, p] of list) { r -= p.weight; if (r <= 0) return k; }
  return 'stuffer';
}

function model(kind, power) {
  const g = new THREE.Group();
  if (kind === 'health') {
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.16, 0.34, 16), mat(null, { color: 0xc0182a, roughness: 0.3 }));
    const cocoa = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.02, 16), mat(null, { color: 0x5a2e14 }));
    cocoa.position.y = 0.15;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.025, 6, 12), mat(null, { color: 0xc0182a }));
    handle.position.x = 0.19; handle.rotation.y = 0;
    for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), mat(null, { color: 0xffffff })); m.position.set((i - 1) * 0.07, 0.18, (i % 2) * 0.05); m.rotation.y = i; g.add(m); }
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.182, 0.17, 0.05, 16), mat(null, { color: 0xffffff }));
    g.add(mug, cocoa, handle, band);
  } else if (kind === 'ammo') {
    const p = makePresent(0.4, 0.3, 0.4, 3);
    p.position.y = -0.15;
    g.add(p);
    for (const s of [-1, 1]) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 8), mat('candy'));
      c.position.set(s * 0.12, 0.2, 0); c.rotation.z = s * 0.3;
      g.add(c);
    }
  } else if (kind === 'armor') {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.42, 0.14), mat('knit'));
    for (const x of [-1, 1]) { const a = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.3, 0.13), mat('knit')); a.position.set(x * 0.3, 0.02, 0); a.rotation.z = x * 0.5; g.add(a); }
    g.add(s);
  } else if (kind === 'grenade') {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), mat(null, { color: 0x20a050, roughness: 0.15, metalness: 0.6 }));
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 8), mat('gold', { metalness: 0.8 }));
    c.position.y = 0.21;
    g.add(b, c);
  } else {
    const P = POWERS[power];
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 1), new THREE.MeshStandardMaterial({ color: P.color, emissive: P.color, emissiveIntensity: 0.9, roughness: 0.15, metalness: 0.4 }));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.03, 6, 24), glowMat(P.color));
    ring.rotation.x = Math.PI / 2;
    g.add(orb, ring);
    g.userData.ring = ring;
  }
  const glowColor = kind === 'health' ? 0xff6070 : kind === 'ammo' ? 0xffd060 : kind === 'armor' ? 0x60ff90 : kind === 'grenade' ? 0x60ff90 : POWERS[power].color;
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.glow, color: glowColor, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.6 }));
  glow.scale.setScalar(kind === 'power' ? 1.8 : 1.1);
  g.add(glow);
  g.userData.glow = glow;
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

let pid = 0;
const KINDS = ['health', 'ammo', 'armor', 'grenade', 'power'];
const r2 = (v) => Math.round(v * 100) / 100;

// Online, the host owns every pickup: it spawns them, and a client walking into
// one asks the host for it so two players can never both collect it.
export class Pickups {
  constructor(game) { this.game = game; this.list = []; }
  spawn(kind, pos, power = null, net = null) {
    if (kind === 'power' && !power) power = pickPower();
    const m = model(kind, power);
    m.position.copy(pos); m.position.y = 0.6;
    this.game.scene.add(m);
    const vel = net ? new THREE.Vector3(net.vx, 4, net.vz) : new THREE.Vector3((Math.random() - 0.5) * 3, 4, (Math.random() - 0.5) * 3);
    const p = { id: net ? net.id : ++pid, kind, power, m, pos: m.position, vel, life: kind === 'power' ? 28 : 25, t: Math.random() * 6, bounce: true };
    this.list.push(p);
    if (this.game.isHost) this.game.mp.event(this.netSpawn(p));
    return p;
  }
  netSpawn(p) { return ['pk+', p.id, KINDS.indexOf(p.kind), p.power, r2(p.pos.x), r2(p.pos.z), r2(p.vel.x), r2(p.vel.z), Math.round(p.life)]; }
  spawnFromNet(ev) {
    if (this.list.some((p) => p.id === ev[1])) return;
    const p = this.spawn(KINDS[ev[2]], new THREE.Vector3(ev[4], 0.6, ev[5]), ev[3], { id: ev[1], vx: ev[6], vz: ev[7] });
    p.life = ev[8] || 25;
  }
  // host: a client asked for a pickup
  grant(id, by) {
    const i = this.list.findIndex((p) => p.id === id);
    if (i < 0) return;
    const p = this.list[i];
    this.remove(i);
    this.game.mp.event(['pk-', id, by]);
    if (p.kind === 'power') this.game.teamPower(p.power, by);
  }
  // client: the host says who got it
  removeFromNet(id, by) {
    const i = this.list.findIndex((p) => p.id === id);
    if (i < 0) return;
    const p = this.list[i];
    if (by === this.game.mp.you) this.collect(p);
    this.remove(i);
  }
  update(dt) {
    const g = this.game, P = g.player;
    const magnet = 3.2;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.life -= dt; p.t += dt;
      if (p.bounce) {
        p.vel.y -= 16 * dt;
        p.pos.addScaledVector(p.vel, dt);
        if (p.pos.y < 0.6) { p.pos.y = 0.6; p.vel.set(0, 0, 0); p.bounce = false; }
      } else p.pos.y = 0.6 + Math.sin(p.t * 3) * 0.12;
      p.m.rotation.y += dt * 2;
      if (p.m.userData.ring) p.m.userData.ring.rotation.z += dt * 4;
      p.m.visible = !p.asked && (p.life > 5 || Math.sin(p.t * 20) > 0);
      const dx = P.pos.x - p.pos.x, dz = P.pos.z - p.pos.z, dy = P.pos.y + 0.8 - p.pos.y;
      const d = Math.hypot(dx, dz, dy);
      if (d < magnet && !p.bounce && this.wants(p)) {
        const k = Math.min(1, dt * (8 / Math.max(0.5, d)));
        p.pos.x += dx * k; p.pos.z += dz * k;
      }
      if (d < 1.2 && !p.asked && this.wants(p) && !P.dead && !P.downed) {
        if (g.isClient) { p.asked = true; g.mp.event(['pick', p.id]); continue; }
        if (g.isHost) g.mp.event(['pk-', p.id, g.mp.you]);
        this.collect(p); this.remove(i); continue;
      }
      if (p.life <= 0) this.remove(i);
    }
  }
  wants(p) {
    const P = this.game.player, A = this.game.arsenal;
    if (p.kind === 'health') return P.hp < P.maxHp;
    if (p.kind === 'armor') return P.armor < P.maxArmor;
    if (p.kind === 'grenade') return A.grenades < A.maxGrenades;
    if (p.kind === 'ammo') return [...A.owned].some((id) => A.ammo[id].reserve !== Infinity && A.ammo[id].reserve < A.maxReserve(id));
    return true;
  }
  remove(i) {
    const p = this.list[i];
    this.game.scene.remove(p.m);
    p.m.traverse((o) => { o.geometry?.dispose(); if (o.isSprite) o.material.dispose(); });
    this.list.splice(i, 1);
  }
  collect(p) {
    const g = this.game, P = g.player, A = g.arsenal;
    if (p.kind === 'health') {
      const big = g.gifts.has('cocoa'), amt = big ? 60 : 30;
      P.heal(amt); if (big) P.armor = Math.min(P.maxArmor, P.armor + 15);
      audio.play('health'); g.hud.toast(`+${amt} Health`, 'health'); g.hud.pickupFlash('#ff5a6a');
    }
    else if (p.kind === 'ammo') { A.refillAll(0.35); audio.play('pickup'); g.hud.toast('Ammo', 'ammo'); g.hud.pickupFlash('#ffd060'); }
    else if (p.kind === 'armor') { P.armor = Math.min(P.maxArmor, P.armor + 25); audio.play('pickup'); g.hud.toast('+25 Armour', 'armor'); g.hud.pickupFlash('#60ff90'); }
    else if (p.kind === 'grenade') { A.grenades = Math.min(A.maxGrenades, A.grenades + 1); audio.play('pickup'); g.hud.toast('+1 Bauble Bomb', 'armor'); }
    // power-ups: the host shares them with everyone (a client waits for that)
    else if (!g.isClient) g.teamPower(p.power, g.mp?.you);
    g.fx.sparkle(p.pos, 0xffffff, 10, 3, 0.3);
  }
  clear() { for (let i = this.list.length - 1; i >= 0; i--) this.remove(i); }
}
