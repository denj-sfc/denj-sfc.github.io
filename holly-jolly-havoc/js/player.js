// First-person player controller.
import * as THREE from 'three';
import { BOUNDS } from './layout.js';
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
    this.downed = false; this.bleedT = 0; this.selfRevT = 0; this.kickCd = 0;
    // crouch / slide
    this.crouching = false; this.slideT = 0; this.slideAge = 0; this.slideCd = 0; this.slideBuf = 0;
    this.slideChain = 0; this.slideChainT = 0; this.momentumT = 0; this.slideRoll = 0;
    this.eyeNow = this.eyeH; this.slideHit = new Set(); this.sprayT = 0;
  }
  get alive() { return !this.dead && !this.downed; }
  get sliding() { return this.slideT > 0; }
  // 0 standing, 1 crouched, 2 sliding (sent to teammates for the avatar's pose)
  get pose() { return this.slideT > 0 ? 2 : this.crouching ? 1 : 0; }
  get height() { return this.downed ? 0.8 : this.slideT > 0 ? 0.95 : this.crouching ? 1.25 : 1.75; }
  set height(v) { /* fixed */ }
  eye() { return new THREE.Vector3(this.pos.x, this.pos.y + (this.downed ? 0.6 : this.eyeNow), this.pos.z); }

  // ---- sliding: sprint + C. Press C again to slide-cancel (stand up at full speed),
  // or jump out of it to carry the speed into the air.
  startSlide() {
    const g = this.game, hs = Math.hypot(this.vel.x, this.vel.z);
    const dx = this.vel.x / hs, dz = this.vel.z / hs;
    // chaining slides back to back gives less and less of a boost
    const boost = [4.4, 2.8, 1.4, 0.5][Math.min(3, this.slideChain)];
    const ns = Math.min(g.cheat('speed') ? 22 : 15.5, Math.max(hs, 9) + boost);
    this.vel.x = dx * ns; this.vel.z = dz * ns;
    this.slideT = 1.05; this.slideAge = 0; this.slideBuf = 0;
    this.slideChain++; this.slideChainT = 1.8;
    this.slideHit.clear();
    audio.play('slide');
    g.fx.puff(this.pos.clone().setY(this.pos.y + 0.2), 0xffffff, 8, 1.2, 0.6);
  }
  endSlide(cancel) {
    if (this.slideT <= 0) return;
    this.slideT = 0;
    this.slideCd = cancel ? 0.06 : 0.22;
    if (cancel) {
      // slide-cancel: pop straight back up, keep the speed and go right back to sprinting
      this.momentumT = 0.75;
      audio.play('slideCancel');
      this.game.fx.puff(this.pos.clone().setY(this.pos.y + 0.3), 0xffffff, 5, 0.8, 0.4);
    }
  }
  push(x, y, z) { this.vel.x += x; this.vel.y += y; this.vel.z += z; if (y > 0) this.onGround = false; }

  // ---- online co-op: go down instead of dying, teammates can revive
  // solo: only with Cocoa Comeback, which gets you back up by yourself
  goDown(selfRevive = false) {
    const g = this.game;
    this.downed = true; this.hp = 0; this.armor = 0; this.bleedT = 30;
    this.selfRevT = selfRevive ? 6 : 0;
    this.vel.x *= 0.2; this.vel.z *= 0.2;
    this.slideT = 0; this.crouching = false;
    g.stats.downs++;
    // going down costs every perk you've bought, and you fight back with a pistol
    g.perks.loseAll();
    g.arsenal.lastStand(true);
    if (selfRevive) g.hud.banner("You're down!", 'Cocoa Comeback is kicking in. Hold on!', 3);
    else g.hud.banner("You're down!", 'Crawl to safety. A teammate can revive you (hold E).', 3);
    audio.play('gameOver', { vol: 0.6 });
  }
  revive(by = '') {
    const g = this.game;
    this.downed = false; this.selfRevT = 0; this.hp = this.maxHp; this.invT = 2.5; this.regenDelay = 0;
    g.arsenal.lastStand(false);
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
    const canAct = g.locked && !this.downed;
    const shift = canAct && (input.down.has('ShiftLeft') || input.down.has('ShiftRight'));
    const crouchHeld = canAct && input.down.has('KeyC');
    const crouchTap = canAct && input.pressed('KeyC');
    this.momentumT -= dt; this.slideCd -= dt; this.slideBuf -= dt;
    if ((this.slideChainT -= dt) <= 0) this.slideChain = 0;
    // after a slide-cancel you're sprinting again without having to re-press shift
    this.sprinting = this.slideT <= 0 && (shift || (this.momentumT > 0 && canAct)) && f > 0 && ar.ads < 0.3 && !ar.reloading;
    // slide: tap crouch while running fast; in the air it waits for the landing
    const hs0 = Math.hypot(this.vel.x, this.vel.z);
    if (this.slideT > 0) {
      if (crouchTap && this.slideAge > 0.12) this.endSlide(true);
    } else if ((crouchTap || this.slideBuf > 0) && hs0 > 5.6 && this.slideCd <= 0 && (this.sprinting || hs0 > 7.5 || this.momentumT > 0)) {
      if (this.onGround) this.startSlide();
      else if (crouchTap) this.slideBuf = 0.35;
    }
    if (this.slideT > 0) this.sprinting = false;
    this.crouching = crouchHeld && this.slideT <= 0 && !this.sprinting && !this.downed;
    let speed = 6.6 * g.moveMul();
    if (this.downed) {
      speed *= 0.25;
      // bleeding out, unless someone is reviving us
      if (this.selfRevT > 0) {
        this.selfRevT -= dt;
        if (this.selfRevT <= 0) this.revive('Cocoa Comeback');
      } else if (!g.mp?.reviver()) { this.bleedT -= dt; if (this.bleedT <= 0) { this.bleedOut(); return; } }
    }
    if (this.sprinting) speed *= 1.45;
    if (this.crouching) speed *= 0.5;
    speed *= 1 - ar.ads * 0.45;
    this.onIce = this.pos.y < 0.1 && (W.ice || []).some((ic) => ((this.pos.x - ic.x) / ic.rx) ** 2 + ((this.pos.z - ic.z) / ic.rz) ** 2 < 1);

    // dash
    this.dashCd -= dt;
    if (g.locked && !this.downed && input.pressed('KeyQ') && this.dashCd <= 0) {
      this.endSlide(false);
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
    else if (this.slideT > 0) this.updateSlide(dt, wx, wz, wl);
    else {
      let accel = this.onGround ? (this.onIce ? 1.6 : 13) : 2.4;
      // fresh out of a slide-cancel: bleed the extra speed off slowly
      if (this.momentumT > 0 && this.onGround && Math.hypot(this.vel.x, this.vel.z) > speed) accel = Math.min(accel, 2.2);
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
      const moon = g.cheat('moon');
      if (this.slideT > 0) {
        // slide-jump: keep (and slightly add to) the slide's speed
        this.endSlide(false);
        this.slideCd = 0.1; this.momentumT = 0.6;
        this.vel.x *= 1.05; this.vel.z *= 1.05;
      }
      this.vel.y = moon ? 11 : 7.4; this.onGround = false; this.coyote = 0; this.jumpBuf = 0;
      audio.play('jump', { vol: 0.6 });
    }
    this.vel.y -= (g.cheat('moon') ? 7 : 21) * dt;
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
      // indoors: bump your head on the ceiling
      const top = g.map.ceilingAt(this.pos.x, this.pos.z) - this.height - 0.05;
      if (this.pos.y > top) { this.pos.y = top; if (this.vel.y > 0) this.vel.y = 0; }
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
    this.pos.x = Math.max(BOUNDS.minX + 1, Math.min(BOUNDS.maxX - 1, this.pos.x));
    this.pos.z = Math.max(BOUNDS.minZ + 1, Math.min(BOUNDS.maxZ - 1, this.pos.z));

    // head bob + footsteps
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && hs > 0.5 && this.slideT <= 0) {
      const prev = this.stepPhase;
      this.bob += dt * hs * 1.25;
      this.stepPhase = Math.floor(this.bob / Math.PI);
      if (this.stepPhase !== prev) audio.play('step', { vol: this.sprinting ? 0.7 : this.crouching ? 0.25 : 0.45, pitch: this.onIce ? 1.8 : 0.9 + Math.random() * 0.2 });
    }
    // camera height eases after step-ups and landings
    this.landK = Math.max(0, this.landK - dt * 4);
    // eye height: standing, crouched or sliding (popping up after a cancel is snappy)
    const eyeT = this.downed ? 0.55 : this.slideT > 0 ? 0.86 : this.crouching ? 1.08 : this.eyeH;
    this.eyeNow = THREE.MathUtils.lerp(this.eyeNow, eyeT, Math.min(1, dt * (this.momentumT > 0 ? 22 : 13)));
    this.slideRoll = THREE.MathUtils.lerp(this.slideRoll, this.slideT > 0 ? 0.075 : 0, Math.min(1, dt * 10));
    const targetY = this.pos.y + this.eyeNow - this.landK * 0.15;
    this.camY = Math.abs(this.camY - targetY) > 1 ? targetY : THREE.MathUtils.lerp(this.camY, targetY, Math.min(1, dt * 18));
    // health comes back in full once you've been out of harm's way for a moment
    this.regenDelay -= dt;
    if (this.regenDelay <= 0 && this.hp < this.maxHp && !this.downed) this.hp = Math.min(this.maxHp, this.hp + dt * (g.gifts.has('cocoa') ? 40 : 20) * (g.perks.has('mulled') ? 2 : 1));
  }

  // slide physics: friction, a little steering, and bowling over anything in the way
  updateSlide(dt, wx, wz, wl) {
    const g = this.game;
    this.slideT -= dt; this.slideAge += dt;
    let hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround) hs = Math.max(0, hs - (this.onIce ? 1.2 : 8.5) * dt);
    let a = Math.atan2(this.vel.x, this.vel.z);
    if (wl > 0) {
      let d = Math.atan2(wx, wz) - a;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      if (Math.abs(d) < 2.2) a += Math.max(-1.9 * dt, Math.min(1.9 * dt, d));
    }
    this.vel.x = Math.sin(a) * hs; this.vel.z = Math.cos(a) * hs;
    // snow spray
    if ((this.sprayT -= dt) <= 0 && this.onGround) {
      this.sprayT = 0.035;
      g.fx.burst(this.pos.clone().setY(this.pos.y + 0.1), { count: 2, color: 0xffffff, speed: 2.5, size: 0.14, life: 0.45, dir: { x: -this.vel.x * 0.15, y: 0.9, z: -this.vel.z * 0.15 }, spread: 0.9, gravity: 6 });
    }
    // Krampus Kick: sliding into the horde sets off a blast
    this.kickCd -= dt;
    if (g.state === 'playing' && hs > 6 && this.kickCd <= 0 && g.perks.has('kick')) {
      for (const e of g.enemies.list) {
        if (e.dead) continue;
        const dx = e.pos.x - this.pos.x, dz = e.pos.z - this.pos.z;
        if (dx * dx + dz * dz > (e.radius + 1.1) ** 2) continue;
        this.kickCd = 1.2;
        g.explode(this.pos.clone().setY(this.pos.y + 0.4), 3.2, 90 * g.damageMul(), 'player', { noSelf: true, weapon: 'boom' });
        break;
      }
    }
    // slide tackle
    if (g.state === 'playing' && hs > 6) {
      for (const e of g.enemies.list) {
        if (e.dead || this.slideHit.has(e)) continue;
        const dx = e.pos.x - this.pos.x, dz = e.pos.z - this.pos.z;
        if (dx * dx + dz * dz > (e.radius + 0.85) ** 2) continue;
        this.slideHit.add(e);
        const dir = new THREE.Vector3(this.vel.x, 0.25, this.vel.z).normalize();
        const pt = e.center.clone();
        const dmg = 35 * g.damageMul();
        e.hurt(dmg, { point: pt, dir, knock: e.T.boss ? 2 : 8, weapon: 'melee' });
        g.fx.number(pt, dmg, 'normal');
        g.fx.burst(pt, { count: 10, color: e.T.gib, speed: 5, size: 0.14 });
        g.hud.hitmarker(false, false);
        audio.play('meleeHit');
        g.shake(0.12);
        this.vel.x *= 0.85; this.vel.z *= 0.85;
      }
    }
    if (hs < 4.2 || this.slideT <= 0) this.endSlide(false);
  }

  applyCamera(cam, shake) {
    const bobAmt = this.onGround && this.slideT <= 0 ? Math.min(1, Math.hypot(this.vel.x, this.vel.z) / 7) * (1 - this.game.arsenal.ads * 0.8) : 0;
    const by = Math.abs(Math.sin(this.bob)) * 0.06 * bobAmt;
    const bx = Math.cos(this.bob) * 0.03 * bobAmt;
    const ar = this.game.arsenal;
    cam.position.set(this.pos.x, this.camY + by, this.pos.z);
    cam.rotation.order = 'YXZ';
    cam.rotation.y = this.yaw + ar.recoilYaw + shake.x;
    cam.rotation.x = this.pitch + ar.recoil + shake.y;
    cam.rotation.z = shake.z + bx * 0.3 - (this.dashT > 0 ? 0.03 : 0) + this.slideRoll;
    cam.translateX(bx);
  }

  hurt(dmg, from, knock = 0, opts = {}) {
    const g = this.game;
    if (this.dead || this.downed || g.state !== 'playing' || dmg <= 0) return;
    if (g.settings.god || g.cheat('god') || this.invT > 0) return;
    let d = dmg;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, d * (g.gifts.has('tinsel') ? 0.8 : 0.6));
      this.armor -= absorbed; d -= absorbed;
      audio.play('armorHit', { vol: 0.6 });
    }
    this.hp -= d;
    this.regenDelay = (g.gifts.has('cocoa') ? 2.5 : 4.5) * (g.perks.has('mulled') ? 0.5 : 1);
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
      if (g.perks.has('cocoa')) { this.goDown(true); return; }
      this.hp = 0; this.dead = true; g.gameOver();
    }
  }
  get dashMax() {
    const g = this.game;
    if (g.cheat('dash')) return 0.15;
    return (g.gifts.has('sleigh') ? 1.1 : 2.2) * (g.perks.has('rootbeer') ? 0.6 : 1);
  }
  heal(n) { this.hp = Math.min(this.maxHp, this.hp + n); }
}
