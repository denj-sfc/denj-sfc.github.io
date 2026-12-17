// Physical projectiles: enemy snowballs + ice boulders, player firework rockets + bauble grenades.
import * as THREE from 'three';
import { mat, glowMat } from './materials.js';
import { pointSolid, raySphere } from './collide.js';
import { audio } from './audio.js';
import { SHAPE } from './effects.js';

const KINDS = {
  snowball: { r: 0.2, grav: 18, life: 4 },
  boulder: { r: 0.7, grav: 18, life: 5 },
  rocket: { r: 0.15, grav: 1.5, life: 4 },
  ray: { r: 0.14, grav: 0, life: 2.5 },
  grenade: { r: 0.18, grav: 20, life: 6, fuse: 1.8 },
};

function makeMesh(kind) {
  if (kind === 'snowball') return new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), mat('snow', { color: 0xdff0ff }));
  if (kind === 'boulder') return new THREE.Mesh(new THREE.DodecahedronGeometry(0.7, 0), mat('ice', { roughness: 0.2, flatShading: true }));
  if (kind === 'ray') {
    const g = new THREE.Group();
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), glowMat(0xd0ffe0));
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), new THREE.MeshBasicMaterial({ color: 0x40ff90, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    shell.scale.z = 2.2;
    g.add(core, shell);
    return g;
  }
  if (kind === 'rocket') {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.5, 10), mat('candy'));
    body.rotation.x = Math.PI / 2;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.18, 10), mat('gold', { metalness: 0.8, roughness: 0.3 }));
    tip.rotation.x = Math.PI / 2; tip.position.z = 0.33;
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), glowMat(0xffc040));
    glow.position.z = -0.28;
    g.add(body, tip, glow);
    return g;
  }
  const g = new THREE.Group();
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 10), mat(null, { color: 0xd01828, roughness: 0.15, metalness: 0.6 }));
  const capM = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 8), mat('gold', { metalness: 0.8, roughness: 0.3 }));
  capM.position.y = 0.19;
  const blink = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 4), glowMat(0xffffff));
  blink.position.y = 0.25;
  g.add(ball, capM, blink);
  g.userData.blink = blink;
  return g;
}

const tv = new THREE.Vector3(), hv = new THREE.Vector3();
const r2 = (v) => Math.round(v * 100) / 100;

// owners: 'enemy' (real, host/solo), 'player' (ours), and visual-only copies of
// someone else's: 'evis' (an enemy's, on a client) and 'remote' (a teammate's).

export class Projectiles {
  constructor(game) { this.game = game; this.list = []; }

  spawn(kind, pos, vel, opts = {}) {
    const K = KINDS[kind];
    const m = makeMesh(kind);
    m.position.copy(pos);
    m.castShadow = true;
    m.traverse((o) => { o.castShadow = true; });
    this.game.scene.add(m);
    const p = { kind, K, m, pos: pos.clone(), vel: vel.clone(), life: K.life, fuse: opts.fuse ?? K.fuse ?? 0, owner: opts.owner || 'enemy', dmg: opts.dmg || 10, splash: opts.splash || 0, weapon: opts.weapon, spin: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8), trail: 0, bounces: 0 };
    this.list.push(p);
    const g = this.game;
    if (g.mp && !opts.net && (p.owner === 'player' || (p.owner === 'enemy' && g.isHost))) {
      g.mp.event(['proj', kind, r2(pos.x), r2(pos.y), r2(pos.z), r2(vel.x), r2(vel.y), r2(vel.z), p.owner === 'enemy' ? 1 : 0]);
    }
    return p;
  }

  update(dt) {
    const g = this.game;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.life -= dt;
      let done = p.life <= 0;
      if (p.kind === 'grenade') {
        p.fuse -= dt;
        p.m.userData.blink.visible = Math.sin(p.fuse * (p.fuse < 0.6 ? 60 : 20)) > 0;
        if (p.fuse <= 0) { if (p.owner === 'player') this.detonate(p, p.pos); done = true; }
      }
      const speed = p.vel.length();
      const steps = Math.max(1, Math.ceil((speed * dt) / 0.25));
      const sdt = dt / steps;
      for (let s = 0; s < steps && !done; s++) {
        p.vel.y -= p.K.grav * sdt;
        const prev = tv.copy(p.pos);
        p.pos.addScaledVector(p.vel, sdt);
        // hit actors
        if (p.owner === 'enemy') {
          for (const P of g.targets()) {
            const dy = Math.max(P.pos.y, Math.min(P.pos.y + P.height, p.pos.y));
            const dx = p.pos.x - P.pos.x, dz = p.pos.z - P.pos.z, ddy = p.pos.y - dy;
            if (dx * dx + dz * dz + ddy * ddy < (P.radius + p.K.r) ** 2) { this.impact(p, p.pos, null, P); done = true; break; }
          }
          if (done) break;
        } else if (p.owner === 'player') {
          const dir = hv.copy(p.pos).sub(prev);
          const len = dir.length();
          if (len > 0) {
            dir.divideScalar(len);
            for (const e of g.enemies.list) {
              if (e.dead) continue;
              for (const h of e.hits) {
                const c = e.hitSphereWorld(h, new THREE.Vector3());
                const t = raySphere(prev.x, prev.y, prev.z, dir.x, dir.y, dir.z, c.x, c.y, c.z, h.r + p.K.r);
                if (t >= 0 && t <= len) {
                  const at = prev.clone().addScaledVector(dir, t);
                  this.impact(p, at, e); done = true; break;
                }
              }
              if (done) break;
            }
            if (done) break;
          }
        }
        // hit world
        const solid = pointSolid(g.world, p.pos.x, p.pos.y, p.pos.z, p.K.r * 0.6);
        if (solid || p.pos.y < p.K.r) {
          if (p.kind === 'grenade') { this.bounce(p, prev, solid); continue; }
          if (p.pos.y < p.K.r) p.pos.y = p.K.r;
          else p.pos.copy(prev);
          this.impact(p, p.pos, null); done = true; break;
        }
      }
      if (!done) {
        p.m.position.copy(p.pos);
        if (p.kind === 'ray') {
          p.m.lookAt(tv.copy(p.pos).add(p.vel));
          p.trail -= dt;
          if (p.trail <= 0) {
            p.trail = 0.01;
            g.fx.glow.spawn({ x: p.pos.x, y: p.pos.y, z: p.pos.z, vx: (Math.random() - 0.5) * 0.8, vy: (Math.random() - 0.5) * 0.8, vz: (Math.random() - 0.5) * 0.8, life: 0.35, size: 0.32, size1: 0.02, color: Math.random() < 0.5 ? 0x60ff9a : 0xc0fff0, shape: 0 });
          }
        } else if (p.kind === 'rocket') {
          p.m.lookAt(tv.copy(p.pos).add(p.vel));
          p.trail -= dt;
          if (p.trail <= 0) {
            p.trail = 0.012;
            const back = tv.copy(p.vel).normalize().multiplyScalar(-0.3).add(p.pos);
            const cols = [0xff4040, 0x40ff80, 0xffd040, 0x60a0ff];
            g.fx.glow.spawn({ x: back.x, y: back.y, z: back.z, vx: (Math.random() - 0.5) * 2, vy: (Math.random() - 0.5) * 2, vz: (Math.random() - 0.5) * 2, life: 0.5, size: 0.35, size1: 0.05, color: cols[(Math.random() * 4) | 0], shape: SHAPE.SPARK, gravity: 3 });
            g.fx.soft.spawn({ x: back.x, y: back.y, z: back.z, vx: 0, vy: 0.4, vz: 0, life: 1.0, size: 0.25, size1: 0.9, color: 0xb0b8c8, shape: SHAPE.SMOKE, alpha: 0.4, floor: false });
          }
        } else {
          p.m.rotation.x += p.spin.x * dt; p.m.rotation.y += p.spin.y * dt; p.m.rotation.z += p.spin.z * dt;
          if (p.kind === 'boulder' && Math.random() < dt * 30) g.fx.burst(p.pos, { count: 1, color: 0xcfefff, speed: 1, size: 0.2, life: 0.5 });
        }
      }
      if (done) { g.scene.remove(p.m); p.m.traverse((o) => o.geometry?.dispose()); this.list.splice(i, 1); }
    }
  }

  bounce(p, prev, solid) {
    if (p.pos.y < p.K.r) { p.pos.y = p.K.r; p.vel.y = Math.abs(p.vel.y) * 0.45; p.vel.x *= 0.7; p.vel.z *= 0.7; }
    else if (solid && solid.minX !== undefined) {
      // figure out which face we came through
      const was = (axis, lo, hi) => prev[axis] <= lo || prev[axis] >= hi;
      if (was('y', solid.minY, solid.maxY)) { p.vel.y = Math.abs(p.vel.y) * 0.45 * (prev.y > solid.maxY - 0.01 ? 1 : -1); p.vel.x *= 0.7; p.vel.z *= 0.7; }
      else if (was('x', solid.minX, solid.maxX)) p.vel.x *= -0.5;
      else p.vel.z *= -0.5;
      p.pos.copy(prev);
    } else if (solid) {
      const nx = prev.x - solid.x, nz = prev.z - solid.z, L = Math.hypot(nx, nz) || 1;
      const d = (p.vel.x * nx + p.vel.z * nz) / L;
      p.vel.x -= 1.5 * d * nx / L; p.vel.z -= 1.5 * d * nz / L;
      p.pos.copy(prev);
    }
    if (p.vel.length() > 2 && p.bounces++ < 8) audio.play('bounce', { pos: p.pos, vol: 0.5 });
  }

  // hit: the player (local or remote target) struck directly, if any
  impact(p, at, enemy, hit = null) {
    const g = this.game;
    const real = p.owner === 'enemy';
    if (p.kind === 'snowball') {
      g.fx.burst(at, { count: 14, color: 0xf2f6ff, speed: 4, size: 0.16, life: 0.6 });
      g.fx.puff(at, 0xffffff, 3, 0.6, 0.5);
      if (at.y < 0.4) g.fx.decal(at.x, at.z, 'splat', 1.0);
      audio.play('snowSplat', { pos: at });
      if (real) {
        if (hit) hit.hurt(p.dmg, at, 3, { splat: true });
        else for (const T of g.targets()) if (T.pos.distanceTo(at) < 1.8) T.hurt(p.dmg * 0.4, at, 2);
      }
    } else if (p.kind === 'boulder') {
      g.fx.burst(at, { count: 30, color: 0xcfefff, speed: 8, size: 0.25, life: 1 });
      g.fx.puff(at, 0xffffff, 10, 2, 1);
      g.fx.ring(at, 3.5, 0xa0e0ff, 0.4);
      audio.play('explode', { pos: at, vol: 0.6, pitch: 1.4 });
      g.shake(0.4, at);
      if (real) for (const T of g.targets()) {
        const d = T.pos.distanceTo(at);
        if (T === hit || d < 3.2) T.hurt(p.dmg * (T === hit ? 1 : 1 - d / 4), at, 8);
      }
    } else if (p.owner === 'player') this.detonate(p, at);
  }

  detonate(p, at) {
    this.game.explode(at.clone(), p.splash || 4.5, p.dmg, 'player', { grenade: p.kind === 'grenade', weapon: p.weapon, aurora: p.kind === 'ray' });
  }

  clear() { for (const p of this.list) this.game.scene.remove(p.m); this.list = []; }
}
