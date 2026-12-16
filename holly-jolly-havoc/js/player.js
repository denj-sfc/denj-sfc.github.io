// First-person player controller.
import * as THREE from 'three';
import { resolveCircle, groundHeight } from './collide.js';
import { audio } from './audio.js';

export class Player {
  constructor(game) {
    this.game = game;
    this.radius = 0.4; this.height = 1.75; this.eyeH = 1.62;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.reset();
  }
  reset() {
    this.pos.set(0, 0, 9); this.vel.set(0, 0, 0);
    this.yaw = 0; this.pitch = 0;
    this.maxHp = 100; this.hp = 100; this.armor = 0; this.maxArmor = 100;
    this.onGround = true; this.coyote = 0; this.jumpBuf = 0;
    this.dashCd = 0; this.dashT = 0; this.sprinting = false; this.invT = 0;
    this.bob = 0; this.stepPhase = 0; this.camY = this.eyeH; this.landK = 0;
    this.dead = false; this.lastHurt = 0; this.onIce = false;
    this.regenDelay = 0;
    this.downed = false; this.bleedT = 0;
  }
  get alive() { return !this.dead && !this.downed; }
  get height() { return this.downed ? 0.8 : 1.75; }
  set height(v) { /* fixed */ }
  eye() { return new THREE.Vector3(this.pos.x, this.pos.y + (this.downed ? 0.6 : this.eyeH), this.pos.z); }
  push(x, y, z) { this.vel.x += x; this.vel.y += y; this.vel.z += z; if (y > 0) this.onGround = false; }

  // ---- online co-op: go down instead of dying, teammates can revive
  goDown() {
    const g = this.game;
    this.downed = true; this.hp = 0; this.armor = 0; this.bleedT = 30;
    this.vel.x *= 0.2; this.vel.z *= 0.2;
    g.stats.downs++;
    g.arsenal.equip('pistol');
    g.hud.banner("You're down!", 'Crawl to safety. A teammate can revive you (hold E).', 3);
    audio.play('gameOver', { vol: 0.6 });
  }
  revive(by = '') {
    const g = this.game;
    this.downed = false; this.hp = Math.ceil(this.maxHp * 0.5); this.invT = 2; this.regenDelay = 0;
    g.hud.toast(by ? `${by} revived you!` : 'Revived!', 'health');
    g.hud.pickupFlash('#60ff90');
    audio.play('powerup');
  }
  bleedOut() {
    this.downed = false; this.dead = true; this.hp = 0;
    this.game.hud.banner('You bled out', "You'll be back when the next wave starts", 3);
  }
  respawn(x, z) {
    this.dead = false; this.downed = false;
    this.hp = this.maxHp; this.invT = 3;
    this.pos.set(x, 0, z); this.vel.set(0, 0, 0);
    this.camY = this.eyeH; this.onGround = true;
    this.game.hud.toast('Back in the fight!', 'health');
  }

  update(dt) {
    const g = this.game, input = g.input, W = g.world;
    if (this.dead) return;
    // look
    if (g.locked) {
      const sens = g.settings.sens * 0.0022 * g.fovScale();
      this.yaw -= input.mdx * sens;
      this.pitch -= input.mdy * sens * (g.settings.invertY ? -1 : 1);
      this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch));
    }
    // movement intent
    let f = 0, s = 0;
    if (g.locked) {
      if (input.down.has('KeyW') || input.down.has('ArrowUp')) f += 1;
      if (input.down.has('KeyS') || input.down.has('ArrowDown')) f -= 1;
      if (input.down.has('KeyD') || input.down.has('ArrowRight')) s += 1;
      if (input.down.has('KeyA') || input.down.has('ArrowLeft')) s -= 1;
    }
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    let wx = -sy * f + cy * s, wz = -cy * f - sy * s;
    const wl = Math.hypot(wx, wz);
    if (wl > 0) { wx /= wl; wz /= wl; }
    const ar = g.arsenal;
    this.sprinting = g.locked && !this.downed && (input.down.has('ShiftLeft') || input.down.has('ShiftRight')) && f > 0 && ar.ads < 0.3 && !ar.reloading;
    let speed = 6.6 * g.moveMul();
    if (this.downed) {
      speed *= 0.25;
      // bleeding out, unless someone is reviving us
      if (!g.mp?.reviver()) { this.bleedT -= dt; if (this.bleedT <= 0) { this.bleedOut(); return; } }
    }
    if (this.sprinting) speed *= 1.45;
    speed *= 1 - ar.ads * 0.45;
    this.onIce = W.pond && this.pos.y < 0.1 && Math.hypot(this.pos.x - W.pond.x, this.pos.z - W.pond.z) < W.pond.r;

    // dash
    this.dashCd -= dt;
    if (g.locked && !this.downed && input.pressed('KeyQ') && this.dashCd <= 0) {
      let dx = wx, dz = wz;
      if (!wl) { dx = -sy; dz = -cy; }
      this.vel.x = dx * 21; this.vel.z = dz * 21;
      if (this.vel.y < 0) this.vel.y = 0;
      this.dashT = 0.17; this.dashCd = this.dashMax;
      audio.play('dash');
      g.fx.puff(this.pos.clone().setY(this.pos.y + 0.3), 0xffffff, 6, 0.8, 0.5);
      g.hud.dashUsed();
    }
    if (this.dashT > 0) this.dashT -= dt;
    else {
      const accel = this.onGround ? (this.onIce ? 1.6 : 13) : 2.4;
      const tx = wx * speed, tz = wz * speed;
      if (this.onGround || wl > 0) {
        const k = Math.min(1, accel * dt);
        // in the air, only steer; don't brake hard (keeps rocket jumps fun)
        if (!this.onGround) {
          const cur = Math.hypot(this.vel.x, this.vel.z);
          this.vel.x += (tx - this.vel.x) * k; this.vel.z += (tz - this.vel.z) * k;
          const nw = Math.hypot(this.vel.x, this.vel.z);
          if (nw < cur && cur > speed) { this.vel.x *= cur / nw; this.vel.z *= cur / nw; }
        } else { this.vel.x += (tx - this.vel.x) * k; this.vel.z += (tz - this.vel.z) * k; }
      }
    }
    // jump (buffered + coyote time)
    this.jumpBuf -= dt; this.coyote -= dt;
    if (g.locked && !this.downed && input.pressed('Space')) this.jumpBuf = 0.15;
    if (this.jumpBuf > 0 && (this.onGround || this.coyote > 0)) {
      this.vel.y = 7.4; this.onGround = false; this.coyote = 0; this.jumpBuf = 0;
      audio.play('jump', { vol: 0.6 });
    }
    this.vel.y -= 21 * dt;
    // integrate with sub-steps so fast motion (dashes, rocket jumps) can't tunnel
    const wasGround = this.onGround;
    const fallV = this.vel.y;
    const steps = Math.max(1, Math.ceil((Math.hypot(this.vel.x, this.vel.y, this.vel.z) * dt) / 0.3));
    const sdt = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.pos.x += this.vel.x * sdt; this.pos.y += this.vel.y * sdt; this.pos.z += this.vel.z * sdt;
      const n = { x: 0, z: 0 };
      if (resolveCircle(W, this.pos, this.radius, this.height, 'player', 0.45, n)) {
        const d = this.vel.x * n.x + this.vel.z * n.z;
        if (d < 0) { this.vel.x -= d * n.x; this.vel.z -= d * n.z; }
      }
      const gh = groundHeight(W, this.pos.x, this.pos.z, this.pos.y, this.radius);
      if (this.pos.y <= gh + 1e-3 && this.vel.y <= 0) {
        this.pos.y = gh; this.vel.y = 0; this.onGround = true;
      } else if (wasGround && this.vel.y <= 0 && this.pos.y - gh < 0.4) {
        this.pos.y = gh; this.vel.y = 0; this.onGround = true; // stick to ground when stepping down
      } else this.onGround = false;
    }
    if (wasGround && !this.onGround) this.coyote = 0.1;
    if (!wasGround && this.onGround && fallV < -6) {
      this.landK = Math.min(1, -fallV / 16);
      audio.play('land', { vol: 0.5 + this.landK });
      if (fallV < -11) g.shake(0.15 * this.landK);
    }
    const lim = 35;
    this.pos.x = Math.max(-lim, Math.min(lim, this.pos.x));
    this.pos.z = Math.max(-lim, Math.min(lim, this.pos.z));

    // head bob + footsteps
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && hs > 0.5) {
      const prev = this.stepPhase;
      this.bob += dt * hs * 1.25;
      this.stepPhase = Math.floor(this.bob / Math.PI);
      if (this.stepPhase !== prev) audio.play('step', { vol: this.sprinting ? 0.7 : 0.45, pitch: this.onIce ? 1.8 : 0.9 + Math.random() * 0.2 });
    }
    // camera height eases after step-ups and landings
    this.landK = Math.max(0, this.landK - dt * 4);
    const targetY = this.pos.y + (this.downed ? 0.55 : this.eyeH) - this.landK * 0.15;
    this.camY = Math.abs(this.camY - targetY) > 1 ? targetY : THREE.MathUtils.lerp(this.camY, targetY, Math.min(1, dt * 18));
    // slow regen when not hurt for a while (only up to half health)
    this.regenDelay -= dt;
    const regenCap = this.maxHp * 0.5;
    if (this.regenDelay <= 0 && this.hp < regenCap && !this.downed) this.hp = Math.min(regenCap, this.hp + dt * 4);
  }

  applyCamera(cam, shake) {
    const bobAmt = this.onGround ? Math.min(1, Math.hypot(this.vel.x, this.vel.z) / 7) * (1 - this.game.arsenal.ads * 0.8) : 0;
    const by = Math.abs(Math.sin(this.bob)) * 0.06 * bobAmt;
    const bx = Math.cos(this.bob) * 0.03 * bobAmt;
    const ar = this.game.arsenal;
    cam.position.set(this.pos.x, this.camY + by, this.pos.z);
    cam.rotation.order = 'YXZ';
    cam.rotation.y = this.yaw + ar.recoilYaw + shake.x;
    cam.rotation.x = this.pitch + ar.recoil + shake.y;
    cam.rotation.z = shake.z + bx * 0.3 - (this.dashT > 0 ? 0.03 : 0);
    cam.translateX(bx);
  }

  hurt(dmg, from, knock = 0, opts = {}) {
    const g = this.game;
    if (this.dead || this.downed || g.state !== 'playing' || dmg <= 0) return;
    if (g.settings.god || this.invT > 0) return;
    let d = dmg;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, d * (g.gifts.has('tinsel') ? 0.8 : 0.6));
      this.armor -= absorbed; d -= absorbed;
      audio.play('armorHit', { vol: 0.6 });
    }
    this.hp -= d;
    this.regenDelay = 6;
    g.stats.damageTaken += d;
    if (from) {
      const dx = this.pos.x - from.x, dz = this.pos.z - from.z, L = Math.hypot(dx, dz) || 1;
      if (knock) { this.vel.x += (dx / L) * knock; this.vel.z += (dz / L) * knock; }
      g.hud.damageFrom(from);
    }
    g.hud.hurtFlash(Math.min(1, d / 30));
    g.shake(Math.min(0.4, d / 60) + (opts.shake || 0));
    if (opts.splat) g.hud.snowSplat();
    audio.play('hurt', { vol: 0.8 });
    if (this.hp <= 0 && g.gifts.has('miracle') && !g.miracleUsed) {
      g.miracleUsed = true;
      this.hp = 1; this.invT = 1.5;
      g.hud.toast('✨ Christmas Miracle!', 'power', '#ffe080');
      g.hud.pickupFlash('#ffe080');
      audio.play('powerup');
    }
    if (this.hp <= 0) {
      if (g.mp) { this.goDown(); return; }
      this.hp = 0; this.dead = true; g.gameOver();
    }
  }
  get dashMax() { return this.game.gifts.has('sleigh') ? 1.1 : 2.2; }
  heal(n) { this.hp = Math.min(this.maxHp, this.hp + n); }
}
