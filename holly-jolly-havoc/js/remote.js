// Other players: an elf avatar with a name tag, smoothed from their state packets.
// On the host an avatar also stands in for that player as an enemy target, so
// hurt() and push() are forwarded over the network to the real player.
import * as THREE from 'three';
import { mat } from './materials.js';
import { WEAPON_ORDER, worldGun } from './weapons.js';

export const TEAM_COLORS = [0x2e9e4f, 0x2f6fd0, 0x9a3fc8, 0xe07a1f];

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

const GUN_SCALE = 1.45;
const SHOULDER = [new THREE.Vector3(0.29, 0.36, -0.02), new THREE.Vector3(-0.29, 0.36, -0.02)];

function elf(color) {
  const g = new THREE.Group();
  const tunic = mat('felt', { color });
  const dark = mat('felt', { color: 0x2a2228 });
  const skin = mat(null, { color: 0xf3c9a6, roughness: 0.75 });
  const red = mat('felt', { color: 0xc8162b });
  const white = mat('fur', { color: 0xffffff });
  const gold = mat('gold', { metalness: 0.8, roughness: 0.3 });
  const ink = mat(null, { color: 0x1a1010, roughness: 0.3 });
  const M = (parent, geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); parent.add(o); return o; };

  // body (front is -z)
  const body = new THREE.Group(); body.position.y = 0.85; g.add(body);
  M(body, new THREE.CylinderGeometry(0.22, 0.31, 0.6, 14), tunic, 0, 0.12, 0);
  M(body, new THREE.TorusGeometry(0.3, 0.045, 8, 18), white, 0, -0.17, 0).rotation.x = Math.PI / 2;
  M(body, new THREE.CylinderGeometry(0.285, 0.285, 0.07, 14), dark, 0, -0.04, 0);
  M(body, new THREE.BoxGeometry(0.11, 0.09, 0.04), gold, 0, -0.04, -0.285);
  for (const y of [0.12, 0.24]) M(body, new THREE.SphereGeometry(0.025, 8, 6), gold, 0, y, -0.26 + (y - 0.12) * 0.22);
  // jagged elf collar
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const c = M(body, new THREE.ConeGeometry(0.06, 0.13, 4), red, Math.sin(a) * 0.2, 0.4, Math.cos(a) * 0.2);
    c.rotation.set(Math.PI + Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5);
  }

  // head
  const head = new THREE.Group(); head.position.y = 0.66; body.add(head);
  M(head, new THREE.SphereGeometry(0.2, 18, 14), skin);
  for (const sx of [-1, 1]) {
    const ear = M(head, new THREE.ConeGeometry(0.045, 0.18, 6), skin, sx * 0.2, 0.03, 0.01);
    ear.rotation.z = -sx * 1.25;
    const eye = M(head, new THREE.SphereGeometry(0.03, 10, 8), ink, sx * 0.07, 0.035, -0.178);
    eye.scale.set(1, 1.3, 0.6);
    M(head, new THREE.SphereGeometry(0.009, 6, 4), mat(null, { color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.6 }), sx * 0.07 + 0.01, 0.05, -0.195);
    const cheek = M(head, new THREE.SphereGeometry(0.035, 10, 8), mat(null, { color: 0xf08a8a, roughness: 0.9 }), sx * 0.115, -0.04, -0.15);
    cheek.scale.set(1, 0.7, 0.45);
  }
  M(head, new THREE.SphereGeometry(0.034, 10, 8), mat(null, { color: 0xf0a088, roughness: 0.6 }), 0, -0.01, -0.205);
  const smile = M(head, new THREE.TorusGeometry(0.045, 0.01, 6, 12, Math.PI), ink, 0, -0.065, -0.183);
  smile.rotation.set(-0.35, 0, Math.PI);
  // hat
  M(head, new THREE.TorusGeometry(0.195, 0.055, 8, 18), white, 0, 0.11, 0).rotation.x = Math.PI / 2;
  const hat = M(head, new THREE.ConeGeometry(0.2, 0.52, 14), red, 0, 0.35, 0.07); hat.rotation.x = 0.45;
  const pom = M(head, new THREE.SphereGeometry(0.07, 10, 8), white, 0, 0.56, 0.2);

  // arms: a pivot at each shoulder, aimed at a hand position every frame
  const arms = [];
  for (const sh of SHOULDER) {
    const pivot = new THREE.Group(); pivot.position.copy(sh); body.add(pivot);
    M(pivot, new THREE.SphereGeometry(0.075, 10, 8), tunic);
    const arm = M(pivot, new THREE.CylinderGeometry(0.07, 0.06, 1, 8), tunic, 0, -0.25, 0);
    const cuff = M(pivot, new THREE.CylinderGeometry(0.068, 0.068, 0.05, 8), white, 0, -0.45, 0);
    const mitt = M(pivot, new THREE.SphereGeometry(0.07, 10, 8), red, 0, -0.5, 0);
    arms.push({ pivot, arm, cuff, mitt, len: 0.5 });
  }

  // legs
  const legs = [];
  for (const sx of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(sx * 0.13, 0.82, 0); g.add(pivot);
    M(pivot, new THREE.CylinderGeometry(0.085, 0.07, 0.72, 8), mat('felt', { color: 0xd8d0c8 }), 0, -0.38, 0);
    for (let i = 0; i < 3; i++) M(pivot, new THREE.CylinderGeometry(0.087 - i * 0.006, 0.085 - i * 0.006, 0.09, 8), red, 0, -0.14 - i * 0.2, 0);
    const boot = M(pivot, new THREE.BoxGeometry(0.15, 0.13, 0.3), mat('felt', { color: 0x5a3018 }), 0, -0.76, -0.06);
    const toe = M(pivot, new THREE.ConeGeometry(0.05, 0.1, 8), mat('felt', { color: 0x5a3018 }), 0, -0.7, -0.23);
    toe.rotation.x = -Math.PI / 2 - 0.9;
    M(pivot, new THREE.SphereGeometry(0.025, 6, 4), mat('gold', { metalness: 0.8, roughness: 0.3 }), 0, -0.655, -0.255);
    void boot;
    legs.push(pivot);
  }

  // the gun hangs off an aim pivot at chest height so it follows the player's pitch
  const aim = new THREE.Group(); aim.position.set(0, 0.42, 0); body.add(aim);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { g, body, head, arms, legs, aim, pom };
}

const _v = new THREE.Vector3(), _down = new THREE.Vector3(0, -1, 0);

export class RemotePlayer {
  constructor(game, id, name, slot) {
    this.game = game; this.id = id; this.name = name;
    this.color = TEAM_COLORS[slot % TEAM_COLORS.length];
    this.radius = 0.4; this.pose = 0;
    this.pos = new THREE.Vector3(0, 0, 9); this.vel = new THREE.Vector3();
    this.net = { x: 0, y: 0, z: 9, yaw: 0, pitch: 0 };
    this.yaw = 0; this.pitch = 0; this.weapon = 'pistol';
    this.s = 0; this.hp = 100; this.maxHp = 100; this.score = 0; this.kills = 0; this.downs = 0; this.revives = 0;
    this.reviving = 0; this.onGround = true; this.walk = 0; this.got = false;
    const m = elf(this.color);
    this.m = m;
    this.guns = {};
    this.gun = null;
    this.setGun('pistol');
    this.root = new THREE.Group();
    this.root.add(m.g);
    this.tag = nameSprite(name, this.color);
    this.tag.position.y = 2.35;
    this.root.add(this.tag);
    game.scene.add(this.root);
  }

  get alive() { return this.s === 0 && this.got; }
  get height() { return this.pose === 2 ? 0.95 : this.pose === 1 ? 1.25 : 1.75; }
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

  // [x, y, z, yaw, pitch, weapon, state, hp, maxHp, score, kills, downs, revives, revivingId, onGround, vx, vz, pose]
  applyState(p) {
    const n = this.net;
    n.x = p[0]; n.y = p[1]; n.z = p[2]; n.yaw = p[3]; n.pitch = p[4];
    this.weapon = WEAPON_ORDER[p[5]] || 'pistol';
    this.s = p[6]; this.hp = p[7]; this.maxHp = p[8];
    this.score = p[9]; this.kills = p[10]; this.downs = p[11]; this.revives = p[12];
    this.reviving = p[13]; this.onGround = !!p[14];
    this.vel.set(p[15] || 0, 0, p[16] || 0);
    this.pose = p[17] || 0;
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
    if (this.weapon !== this.gunId) this.setGun(this.weapon);
    const now = performance.now() * 0.001;
    let lean = 0;
    if (this.s === 0 && this.pose === 2) {
      // sliding: leaning back, feet first, kicking up snow
      m.g.position.y = THREE.MathUtils.lerp(m.g.position.y, -0.6, Math.min(1, dt * 14));
      m.legs[0].rotation.x = 1.5; m.legs[1].rotation.x = 1.3;
      m.body.position.y = 0.85;
      m.body.rotation.x = 0.5;
      this.tag.position.y = 1.7;
      if (Math.random() < dt * 25) this.game.fx.burst(this.pos.clone().setY(this.pos.y + 0.1), { count: 2, color: 0xffffff, speed: 2.5, size: 0.14, life: 0.4, dir: { x: -this.vel.x * 0.15, y: 0.9, z: -this.vel.z * 0.15 }, spread: 0.9, gravity: 6 });
    } else if (this.s === 0 && this.pose === 1) {
      // crouched: knees bent, lower and steadier
      m.g.position.y = THREE.MathUtils.lerp(m.g.position.y, -0.3, Math.min(1, dt * 12));
      this.walk += dt * speed * 2.2;
      const sw = Math.sin(this.walk) * Math.min(1, speed / 3) * 0.3;
      m.legs[0].rotation.x = 0.85 + sw; m.legs[1].rotation.x = -0.85 + sw;
      m.body.position.y = 0.85;
      m.body.rotation.x = -0.15;
      this.tag.position.y = 2.1;
    } else if (this.s === 1) {
      // downed: sitting in the snow, legs out, still holding the pistol up
      m.g.position.y = THREE.MathUtils.lerp(m.g.position.y, -0.62, Math.min(1, dt * 6));
      m.legs[0].rotation.x = 1.45 + Math.sin(now * 2) * 0.05; m.legs[1].rotation.x = 1.4;
      m.body.position.y = 0.85;
      m.body.rotation.x = 0.25 + Math.sin(now * 1.5) * 0.05;
      this.tag.position.y = 1.6;
    } else {
      m.g.position.y = THREE.MathUtils.lerp(m.g.position.y, 0, Math.min(1, dt * 8));
      this.walk += dt * speed * 1.6;
      const amp = Math.min(1, speed / 5) * (this.onGround ? 1 : 0.3);
      const s = Math.sin(this.walk) * amp;
      m.legs[0].rotation.x = s * 0.8; m.legs[1].rotation.x = -s * 0.8;
      if (!this.onGround) { m.legs[0].rotation.x = -0.5; m.legs[1].rotation.x = 0.3; }
      m.body.position.y = 0.85 + Math.abs(Math.cos(this.walk)) * 0.05 * amp;
      lean = -0.12 * amp;
      m.body.rotation.x = lean;
      this.tag.position.y = 2.4;
    }
    // aim: the gun pitches with the view, the head follows a bit
    m.aim.rotation.x = this.pitch - m.body.rotation.x;
    m.head.rotation.x = this.pitch * 0.45 - m.body.rotation.x * 0.5;
    m.pom.position.y = 0.56 + Math.sin(now * 3 + this.walk) * 0.01;
    this.poseArms();
    // name tags stay readable at range
    const d = this.pos.distanceTo(this.game.camera.position);
    this.tag.scale.set(1.6 * Math.max(1, d / 12), 0.4 * Math.max(1, d / 12), 1);
  }

  setGun(id) {
    if (!this.guns[id]) {
      const gun = worldGun(id);
      gun.g.scale.setScalar(GUN_SCALE);
      gun.g.position.set(0.17, -0.06, -0.34);
      this.m.aim.add(gun.g);
      this.guns[id] = gun;
    }
    for (const k in this.guns) this.guns[k].g.visible = k === id;
    this.gun = this.guns[id];
    this.gunId = id;
  }

  // point each arm from its shoulder to its grip on the gun
  poseArms() {
    const m = this.m, gun = this.gun;
    this.root.updateMatrixWorld(true);
    const grips = [gun.right, gun.left || gun.right.clone().add(new THREE.Vector3(-0.02, 0.0, -0.1))];
    for (let i = 0; i < 2; i++) {
      const a = m.arms[i];
      _v.copy(grips[i]);
      gun.g.localToWorld(_v);
      m.body.worldToLocal(_v);
      _v.sub(a.pivot.position);
      const len = Math.max(0.2, _v.length());
      a.pivot.quaternion.setFromUnitVectors(_down, _v.normalize());
      a.arm.scale.y = len - 0.06; a.arm.position.y = -(len - 0.06) / 2;
      a.cuff.position.y = -len + 0.07;
      a.mitt.position.y = -len;
    }
  }

  muzzle() {
    if (!this.gun) return this.eye();
    return this.gun.g.localToWorld(this.gun.muzzle.clone());
  }

  dispose() {
    this.game.scene.remove(this.root);
    this.tag.material.map.dispose(); this.tag.material.dispose();
  }
}
