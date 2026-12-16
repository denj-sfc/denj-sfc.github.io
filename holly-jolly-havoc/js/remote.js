// Other players: an elf avatar with a name tag, smoothed from their state packets.
// On the host an avatar also stands in for that player as an enemy target, so
// hurt() and push() are forwarded over the network to the real player.
import * as THREE from 'three';
import { mat } from './materials.js';
import { WEAPON_ORDER } from './weapons.js';

export const TEAM_COLORS = [0x2e9e4f, 0x2f6fd0, 0x9a3fc8, 0xe07a1f];
const GUN_COLORS = { pistol: 0xd02a3a, flurry: 0xbfe6ff, bauble: 0xd4a73a, candle: 0xe04040, icicle: 0x80e8ff };

function nameSprite(text, color) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  x.font = 'bold 30px system-ui, sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 6; x.strokeStyle = 'rgba(0,0,0,0.8)';
  x.strokeText(text, 128, 32);
  x.fillStyle = '#' + color.toString(16).padStart(6, '0');
  x.fillText(text, 128, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.renderOrder = 20;
  s.scale.set(1.6, 0.4, 1);
  return s;
}

function elf(color) {
  const g = new THREE.Group();
  const tunic = mat('felt', { color });
  const dark = mat('felt', { color: 0x2a2228 });
  const skin = mat(null, { color: 0xf0c8a8, roughness: 0.7 });
  const red = mat('felt', { color: 0xc8162b });
  const white = mat('fur', { color: 0xffffff });
  const gold = mat('gold', { metalness: 0.8, roughness: 0.3 });
  const body = new THREE.Group(); body.position.y = 0.85; g.add(body);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 0.62, 12), tunic); torso.position.y = 0.12; body.add(torso);
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.08, 12), dark); belt.position.y = -0.05; body.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.04), gold); buckle.position.set(0, -0.05, -0.3); body.add(buckle);
  const head = new THREE.Group(); head.position.y = 0.62; body.add(head);
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 12), skin));
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.16, 6), skin);
    ear.position.set(s * 0.2, 0.02, 0); ear.rotation.z = -s * 1.2; head.add(ear);
  }
  const brim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.05, 8, 16), white); brim.rotation.x = Math.PI / 2; brim.position.y = 0.12; head.add(brim);
  const hat = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.5, 12), red); hat.position.set(0, 0.36, 0.05); hat.rotation.x = 0.35; head.add(hat);
  const pom = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), white); pom.position.set(0, 0.6, 0.15); head.add(pom);
  const arms = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.3, 0.35, 0); body.add(pivot);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.5, 8), tunic); arm.position.y = -0.22; pivot.add(arm);
    const mitt = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), red); mitt.position.y = -0.48; pivot.add(mitt);
    arms.push(pivot);
  }
  const legs = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(s * 0.13, 0.82, 0); g.add(pivot);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.07, 0.72, 8), dark); leg.position.y = -0.38; pivot.add(leg);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.28), mat('felt', { color: 0x5a3018 })); boot.position.set(0, -0.76, -0.06); pivot.add(boot);
    legs.push(pivot);
  }
  // gun held out in front with both mittens
  const gun = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.55), new THREE.MeshStandardMaterial({ color: 0xd02a3a, roughness: 0.35 }));
  gun.position.set(0.08, 0.15, -0.42);
  body.add(gun);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { g, body, head, arms, legs, gun };
}

export class RemotePlayer {
  constructor(game, id, name, slot) {
    this.game = game; this.id = id; this.name = name;
    this.color = TEAM_COLORS[slot % TEAM_COLORS.length];
    this.radius = 0.4; this.height = 1.75;
    this.pos = new THREE.Vector3(0, 0, 9); this.vel = new THREE.Vector3();
    this.net = { x: 0, y: 0, z: 9, yaw: 0, pitch: 0 };
    this.yaw = 0; this.pitch = 0; this.weapon = 'pistol';
    this.s = 0; this.hp = 100; this.maxHp = 100; this.score = 0; this.kills = 0; this.downs = 0; this.revives = 0;
    this.reviving = 0; this.onGround = true; this.walk = 0; this.got = false;
    const m = elf(this.color);
    this.m = m;
    this.root = new THREE.Group();
    this.root.add(m.g);
    this.tag = nameSprite(name, this.color);
    this.tag.position.y = 2.35;
    this.root.add(this.tag);
    game.scene.add(this.root);
  }

  get alive() { return this.s === 0 && this.got; }
  eye() { return new THREE.Vector3(this.pos.x, this.pos.y + 1.55, this.pos.z); }

  // enemy damage dealt on the host, delivered to the real player
  hurt(dmg, from, knock = 0, opts = {}) {
    if (!this.alive || dmg <= 0) return;
    const f = (opts.splat ? 1 : 0) | (opts.shake ? 2 : 0);
    this.game.mp.event(['hurt', this.id, Math.round(dmg * 10) / 10, from ? Math.round(from.x * 10) / 10 : null, from ? Math.round(from.z * 10) / 10 : null, knock, f]);
  }
  push(x, y, z) {
    this.game.mp.event(['push', this.id, Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round(z * 10) / 10]);
  }

  // [x, y, z, yaw, pitch, weapon, state, hp, maxHp, score, kills, downs, revives, revivingId, onGround, vx, vz]
  applyState(p) {
    const n = this.net;
    n.x = p[0]; n.y = p[1]; n.z = p[2]; n.yaw = p[3]; n.pitch = p[4];
    this.weapon = WEAPON_ORDER[p[5]] || 'pistol';
    this.s = p[6]; this.hp = p[7]; this.maxHp = p[8];
    this.score = p[9]; this.kills = p[10]; this.downs = p[11]; this.revives = p[12];
    this.reviving = p[13]; this.onGround = !!p[14];
    this.vel.set(p[15] || 0, 0, p[16] || 0);
    if (!this.got) { this.pos.set(n.x, n.y, n.z); this.yaw = n.yaw; this.got = true; }
  }

  update(dt) {
    const n = this.net, ox = this.pos.x, oz = this.pos.z;
    if (this.pos.distanceTo(new THREE.Vector3(n.x, n.y, n.z)) > 8) this.pos.set(n.x, n.y, n.z);
    else {
      const k = Math.min(1, dt * 14);
      this.pos.x += (n.x - this.pos.x) * k; this.pos.y += (n.y - this.pos.y) * k; this.pos.z += (n.z - this.pos.z) * k;
    }
    let dy = n.yaw - this.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.yaw += dy * Math.min(1, dt * 14);
    this.pitch += (n.pitch - this.pitch) * Math.min(1, dt * 14);
    const speed = Math.hypot(this.pos.x - ox, this.pos.z - oz) / Math.max(dt, 1e-3);
    const m = this.m;
    this.root.visible = this.got && this.s !== 2;
    this.root.position.copy(this.pos);
    m.g.rotation.y = this.yaw;
    if (this.s === 1) {
      // downed: slumped on the ground, waving for help
      m.g.rotation.x = THREE.MathUtils.lerp(m.g.rotation.x, -1.35, Math.min(1, dt * 6));
      m.g.position.y = 0.25;
      m.arms[1].rotation.x = -2.6 + Math.sin(performance.now() * 0.008) * 0.4;
      m.arms[0].rotation.x = 0;
      m.legs[0].rotation.x = m.legs[1].rotation.x = 0;
      this.tag.position.y = 1.0;
    } else {
      m.g.rotation.x = THREE.MathUtils.lerp(m.g.rotation.x, 0, Math.min(1, dt * 8));
      m.g.position.y = 0;
      this.walk += dt * speed * 1.6;
      const amp = Math.min(1, speed / 5) * (this.onGround ? 1 : 0.3);
      const s = Math.sin(this.walk) * amp;
      m.legs[0].rotation.x = s * 0.8; m.legs[1].rotation.x = -s * 0.8;
      m.body.position.y = 0.85 + Math.abs(Math.cos(this.walk)) * 0.05 * amp;
      // arms hold the gun and follow the aim
      const aim = -Math.PI / 2 - this.pitch * 0.8;
      m.arms[0].rotation.x = aim; m.arms[1].rotation.x = aim;
      m.arms[0].rotation.z = -0.35; m.arms[1].rotation.z = 0.35;
      m.head.rotation.x = -this.pitch * 0.5;
      m.gun.rotation.x = this.pitch;
      m.gun.position.y = 0.15 + this.pitch * 0.25;
      this.tag.position.y = 2.35;
    }
    m.gun.material.color.setHex(GUN_COLORS[this.weapon] || 0xd02a3a);
    // name tags stay readable at range
    const d = this.pos.distanceTo(this.game.camera.position);
    this.tag.scale.set(1.6 * Math.max(1, d / 12), 0.4 * Math.max(1, d / 12), 1);
  }

  muzzle() {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    return new THREE.Vector3(this.pos.x - s * 0.7 + c * 0.08, this.pos.y + 1.0 + this.pitch * 0.4, this.pos.z - c * 0.7 - s * 0.08);
  }

  dispose() {
    this.game.scene.remove(this.root);
    this.tag.material.map.dispose(); this.tag.material.dispose();
  }
}
