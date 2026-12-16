// Game: owns the scene, the systems and the rules of a run.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { buildEnvironment, GradeShader, addSnowGlitter, buildAurora, GameAOPass } from './graphics.js';
import { buildWorld, ARENA } from './world.js';
import { mergeWorld } from './merge.js';
import { Nav } from './nav.js';
import { Effects, Snowfall } from './effects.js';
import { Player } from './player.js';
import { Arsenal, WEAPONS } from './weapons.js';
import { Projectiles } from './projectiles.js';
import { Pickups, POWERS } from './pickups.js';
import { Waves, DIFFICULTY } from './waves.js';
import { Hud } from './hud.js';
import { Shop } from './shop.js';
import { Gifts, giftWave } from './gifts.js';
import { TYPES } from './enemies.js';
import { audio } from './audio.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

class Enemies {
  constructor(game) { this.game = game; this.list = []; }
  add(e) { this.list.push(e); }
  update(dt) {
    const L = this.list, g = this.game;
    for (const e of L) if (!e.dead) e.update(dt);
    if (g.isClient) { for (let i = L.length - 1; i >= 0; i--) if (L[i].dead) L.splice(i, 1); return; }
    const players = g.targets();
    // soft separation between enemies and from the player
    for (let i = 0; i < L.length; i++) {
      const a = L[i];
      if (a.dead) continue;
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j];
        if (b.dead) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, m = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= m * m || d2 < 1e-6) continue;
        const d = Math.sqrt(d2), push = (m - d) * 0.5, nx = dx / d, nz = dz / d;
        const wa = a.T.boss ? 0.1 : 1, wb = b.T.boss ? 0.1 : 1, s = wa + wb;
        a.pos.x -= nx * push * (wa / s) * 2; a.pos.z -= nz * push * (wa / s) * 2;
        b.pos.x += nx * push * (wb / s) * 2; b.pos.z += nz * push * (wb / s) * 2;
      }
      for (const P of players) {
        const dx = a.pos.x - P.pos.x, dz = a.pos.z - P.pos.z, m = a.radius + P.radius + 0.45;
        const d2 = dx * dx + dz * dz;
        if (d2 < m * m && d2 > 1e-6 && P.pos.y < a.pos.y + a.T.height * a.scale * 0.8) {
          const d = Math.sqrt(d2);
          a.pos.x += (dx / d) * (m - d); a.pos.z += (dz / d) * (m - d);
        }
      }
    }
    for (let i = L.length - 1; i >= 0; i--) if (L[i].dead) L.splice(i, 1);
  }
  clear() { for (const e of this.list) if (!e.dead) e.dispose(); this.list = []; }
}

export class Game {
  constructor(renderer, settings) {
    this.renderer = renderer;
    this.settings = settings;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.05, 900);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    // separate scene for the first-person weapon so it never clips into walls
    this.vmScene = new THREE.Scene();
    this.vmCamera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.01, 10);
    this.vmScene.add(this.vmCamera);
    this.vmScene.add(new THREE.HemisphereLight(0xc8dcff, 0x40304a, 2.2));
    const vmSun = new THREE.DirectionalLight(0xfff0e0, 1.6);
    vmSun.position.set(-1, 2, 1);
    this.vmScene.add(vmSun);
    const vmRim = new THREE.DirectionalLight(0xffa060, 0.8);
    vmRim.position.set(1, 0.5, -1);
    this.vmScene.add(vmRim);

    this.world = buildWorld(this.scene, settings.quality);
    this.mergeStats = mergeWorld(this.scene, (o) => o === this.camera);
    // image-based lighting, glittering snow and a living aurora
    const envMap = buildEnvironment(renderer);
    this.scene.environment = envMap; this.scene.environmentIntensity = 0.6;
    this.vmScene.environment = envMap; this.vmScene.environmentIntensity = 0.75;
    addSnowGlitter(this.world.groundMat, this.world.moonDir);
    this.aurora = buildAurora();
    this.scene.add(this.aurora);
    this.nav = new Nav(this.world);
    this.fx = new Effects(this);
    this.snow = new Snowfall(this.scene, settings.quality >= 1 ? 5000 : 2500);
    this.input = null;
    this.player = new Player(this);
    this.up = { dmg: 0, hp: 0, reload: 0, speed: 0, mag: 0, vamp: 0, magnet: 0, belt: 0 };
    this.arsenal = new Arsenal(this);
    this.projectiles = new Projectiles(this);
    this.pickups = new Pickups(this);
    this.enemies = new Enemies(this);
    this.waves = new Waves(this);
    this.hud = new Hud(this);
    this.shop = new Shop(this);
    this.gifts = new Gifts(this);
    this.state = 'menu';
    this.time = 0;
    this.shakeT = 0; this.shakeV = { x: 0, y: 0, z: 0 };
    this.powers = { sugar: 0, naughty: 0, cookies: 0 };
    this.difficulty = 'naughty';
    this.shopOpen = false;
    this.setupComposer();
    this.applyQuality();
  }

  setupComposer() {
    const r = this.renderer;
    // multisampled targets: post-processing skips the canvas's own anti-aliasing
    const pr = r.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(innerWidth * pr, innerHeight * pr, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(r, rt);
    const rp = new RenderPass(this.scene, this.camera);
    const vp = new RenderPass(this.vmScene, this.vmCamera);
    vp.clear = false; vp.clearDepth = true;
    this.vmPass = vp;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.45, 0.45, 0.9);
    this.composer.addPass(rp);
    this.composer.addPass(vp);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
  }

  // Ultra: ambient occlusion on the world (not the gun), created the first time it's needed
  setAO(on) {
    if (on && !this.aoPass) {
      this.aoPass = new GameAOPass(this.scene, this.camera, innerWidth, innerHeight);
      this.aoPass.blendIntensity = 0.85;
      this.aoPass.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.4, thickness: 1.2, scale: 1.1, samples: 12 });
      this.aoPass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
      this.composer.insertPass(this.aoPass, 1);
    }
    if (this.aoPass) this.aoPass.enabled = on;
  }

  applyQuality() {
    const q = this.settings.quality, dpr = window.devicePixelRatio || 1;
    const pr = q >= 2 ? Math.min(dpr, 2) : q === 1 ? Math.min(dpr, 1.25) : Math.min(dpr, 1) * 0.8;
    this.renderer.setPixelRatio(pr);
    const moon = this.world.moonLight;
    moon.castShadow = q >= 1;
    const sm = q >= 3 ? 4096 : q >= 2 ? 2048 : 1024;
    if (moon.shadow.mapSize.x !== sm) { moon.shadow.mapSize.set(sm, sm); moon.shadow.map?.dispose(); moon.shadow.map = null; }
    this.setAO(q >= 3);
    document.body.classList.toggle('css-vignette', q < 2);
    this.resize();
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.vmCamera.aspect = w / h; this.vmCamera.updateProjectionMatrix();
    this.fx.setScale((h * this.renderer.getPixelRatio()) / (2 * Math.tan((this.camera.fov * Math.PI) / 360)));
    this.snow.mat.uniforms.scale.value = this.fx.soft.mat.uniforms.scale.value;
  }

  // ------------------------------------------------------------ modifiers
  damageMul() { return (1 + this.up.dmg * 0.15) * (this.powers.naughty > 0 ? 2 : 1) * (this.cheat('onehit') ? 100 : 1); }
  fireRateMul() { return (this.powers.sugar > 0 ? 1.5 : 1) * (this.cheat('rapid') ? 2.5 : 1); }
  reloadMul() { return Math.pow(0.88, this.up.reload) * (this.powers.sugar > 0 ? 0.6 : 1) * (this.cheat('rapid') ? 0.05 : 1); }
  moveMul() { return (1 + this.up.speed * 0.07) * (this.powers.sugar > 0 ? 1.3 : 1) * (this.cheat('speed') ? 1.6 : 1); }
  // secret cheat menu (solo only)
  cheat(k) { return !this.mp && !!this.cheats?.on[k]; }
  fovScale() { return this.camera.fov / this.settings.fov; }
  comboMul() { return 1 + Math.min(this.combo, this.gifts.has('keeper') ? 30 : 20) * 0.1; }
  comboTime() { return this.gifts.has('keeper') ? 5 : 3; }
  // cookies per kill grow a little every wave so late-game prices stay reachable
  waveCookieMul() { return 1 + 0.03 * Math.max(0, this.waves.wave - 1); }
  // extra damage from Santa's Gifts, applied to every hit the player deals
  perkDamageMul(e) {
    const G = this.gifts;
    let m = 1;
    if (G.has('pact')) m *= 1.3;
    if (G.has('giant') && (e.elite || e.T.boss)) m *= 1.4;
    if (G.has('frost') && (e.slowT > 0 || e.frozenT > 0)) m *= 1.35;
    return m;
  }
  get modal() { return this.shopOpen || this.gifts.open || !!this.cheats?.open; }

  // ------------------------------------------------------------ online helpers
  get isHost() { return !!this.mp && this.mp.isHost; }
  get isClient() { return !!this.mp && !this.mp.isHost; }
  playerCount() { return this.mp ? this.mp.count : 1; }
  // players enemies can hurt: the local player plus (on the host) teammates
  targets() {
    const out = this.player.alive && this.state === 'playing' ? [this.player] : [];
    if (this.mp) out.push(...this.mp.remoteTargets());
    return out;
  }
  // nearest living player, sticking with the current one unless another is clearly closer
  pickTarget(pos, cur) {
    let best = null, bd = Infinity;
    for (const T of this.targets()) {
      const d = Math.hypot(T.pos.x - pos.x, T.pos.z - pos.z) - (T === cur ? 3 : 0);
      if (d < bd) { bd = d; best = T; }
    }
    return best;
  }
  get locked() { return this.input.locked && this.state === 'playing' && !this.modal && !this.chatting; }

  recalcMaxHp() {
    const P = this.player;
    P.maxHp = 100 + this.up.hp * 25 - (this.gifts.has('pact') ? 20 : 0);
    P.hp = Math.min(P.hp, P.maxHp);
  }

  applyUpgrade(id) {
    this.up[id]++;
    if (id === 'hp') { this.recalcMaxHp(); this.player.heal(25); }
    if (id === 'belt') { this.arsenal.maxGrenades = 4 + this.up.belt * 2; this.arsenal.grenades += 2; }
  }

  // ------------------------------------------------------------ run lifecycle
  // mp: an online Session, or null for solo
  start(difficulty, mp = null) {
    this.difficulty = difficulty;
    this.clear();
    if (this.mp && this.mp !== mp) this.mp.dispose();
    this.mp = mp;
    this.player.reset();
    if (mp) {
      // spread the team out around the tree
      const slot = mp.slotOf(mp.you);
      const a = 0.5 + slot * 0.9;
      this.player.pos.set(Math.sin(a) * 9.5, 0, Math.cos(a) * 9.5);
      this.player.yaw = a;
    }
    this.up = { dmg: 0, hp: 0, reload: 0, speed: 0, mag: 0, vamp: 0, magnet: 0, belt: 0 };
    this.arsenal.reset();
    this.waves.reset();
    this.gifts.reset();
    this.hud.reset();
    this.score = 0; this.cookies = 0; this.combo = 0; this.comboT = 0; this.bestCombo = 0;
    this.powers = { sugar: 0, naughty: 0, cookies: 0 };
    this.stats = { kills: 0, shots: 0, hits: 0, headshots: 0, damageTaken: 0, elites: 0, bosses: 0, flawless: 0, downs: 0, revives: 0, start: performance.now() };
    this.waveDmgStart = 0; this.miracleUsed = false;
    this.cheated = false;
    this.startBest = this.loadBest();
    this.state = 'playing';
    this.shopOpen = false;
    this.hud.show(true);
    this.hud.banner('Get ready!', `Difficulty: ${DIFFICULTY[difficulty].name}${mp ? ` · ${mp.count} player${mp.count > 1 ? 's' : ''}` : ''}`, 3);
    if (mp) mp.begin();
    if (!this.isClient) this.waves.startIntermission(mp ? 10 : 6);
    audio.music('calm');
  }

  clear() {
    this.enemies.clear();
    this.projectiles.clear();
    this.pickups.clear();
    this.fx.clear();
  }

  // ------------------------------------------------------------ events
  shake(amount, at = null) {
    if (at) { const d = at.distanceTo(this.player.pos); amount *= Math.max(0, 1 - d / 30); }
    this.shakeT = Math.min(1, this.shakeT + amount);
  }

  explodeFx(pos, radius, owner) {
    this.fx.explosion(pos, radius, { confetti: true, color: owner === 'enemy' ? 0xff6040 : 0xffa040 });
    audio.play('explode', { pos, vol: 1.2 });
    this.shake(0.8, pos);
  }

  explode(pos, radius, dmg, owner, opts = {}) {
    this.explodeFx(pos, radius, owner);
    if (this.mp) this.mp.event(['boom', Math.round(pos.x * 100) / 100, Math.round(pos.y * 100) / 100, Math.round(pos.z * 100) / 100, radius, owner === 'enemy' ? 1 : 0]);
    let hit = false, kill = false;
    for (const e of [...this.enemies.list]) {
      if (e.dead || e.id === opts.selfId) continue;
      const c = e.center;
      const d = Math.max(0, c.distanceTo(pos) - e.radius);
      if (d > radius) continue;
      const f = 1 - 0.65 * (d / radius);
      const amount = (owner === 'enemy' ? opts.enemyDmg || 0 : dmg) * f;
      if (amount <= 0) continue;
      const dir = c.clone().sub(pos).setY(0).normalize();
      const point = c.clone();
      e.hurt(amount, { point, dir, knock: 10 * f, weapon: owner === 'player' ? (opts.weapon || 'explosion') : 'mimic' });
      if (owner === 'player') { hit = true; if (e.dead || e.hp <= 0) kill = true; this.fx.number(point, amount, 'normal'); }
    }
    if (hit) this.hud.hitmarker(kill, false);
    if (owner === 'player') {
      // rocket jumps: only ever the local player's own blast
      const P = this.player;
      const pc = P.pos.clone(); pc.y += 0.9;
      const d = pc.distanceTo(pos);
      if (d < radius + 0.5 && !opts.noSelf && P.alive) {
        const f = Math.max(0, 1 - d / (radius + 0.5));
        const dir = pc.sub(pos).normalize();
        P.push(dir.x * 14 * f, dir.y * 14 * f + 7 * f, dir.z * 14 * f);
        P.hurt(Math.min(18, dmg * 0.1 * f), null, 0);
      }
    } else {
      for (const T of this.targets()) {
        const pc = T.pos.clone(); pc.y += 0.9;
        const d = pc.distanceTo(pos);
        if (d >= radius + 0.5) continue;
        const f = Math.max(0, 1 - d / (radius + 0.5));
        T.hurt(dmg * f, pos, 6 * f);
        T.push(0, 3 * f, 0);
      }
    }
  }

  // runs where the enemy is real (solo or host)
  onEnemyKilled(e, info = {}) {
    if (this.state !== 'playing') return;
    if (this.isHost) this.mp.event(['edie', e.id, info.noReward ? 1 : 0]);
    if (info.noReward) return;
    const at = e.pos.clone(); at.y += e.T.height * e.scale * 0.8;
    if (e.T.boss) this.onBossDown(e);
    else if (this.mp && info.by && info.by !== this.mp.you) {
      // a teammate's kill: their cookies, credited on their screen
      this.mp.event(['kill', info.by, e.key, e.elite ? 1 : 0, info.head ? 1 : 0, info.weapon || '', Math.round(at.x * 10) / 10, Math.round(at.y * 10) / 10, Math.round(at.z * 10) / 10]);
      this.hud.killfeed(`<b>${this.mp.name(info.by)}</b> · ${e.elite ? '★ ' : ''}${e.T.name}`);
    } else this.rewardKill(e.key, e.elite, info.head, info.weapon, at);
    this.dropLoot(e, at);
  }

  // bosses are a team effort: everyone gets the reward
  onBossDown(e) {
    const at = e.pos.clone(); at.y += e.T.height * e.scale * 0.8;
    const cookies = this.rewardKill(e.key, e.elite, false, null, at);
    this.hud.banner(`${e.T.name} defeated!`, `+${cookies} cookies`, 3);
    this.shake(0.8);
  }

  // personal reward for a kill: cookies, combo, score and kill perks
  rewardKill(key, elite, head, weapon, at) {
    const T = TYPES[key];
    const D = DIFFICULTY[this.difficulty];
    this.stats.kills++;
    if (elite) this.stats.elites++;
    if (T.boss) this.stats.bosses++;
    this.combo++; this.comboT = this.comboTime();
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    const mul = this.comboMul();
    const cookies = Math.round(T.cookies * mul * D.cookies * this.waveCookieMul() * (elite ? 3 : 1) * (this.powers.cookies > 0 ? 2 : 1) * (1 + this.up.magnet * 0.1));
    this.cookies += cookies;
    this.score += Math.round(T.score * mul * (head ? 1.5 : 1) * (elite ? 2 : 1));
    this.fx.number(at, `+${cookies} 🍪`, 'cookie');
    if (this.up.vamp && this.player.alive) this.player.heal(3 * this.up.vamp);
    if (this.gifts.has('sleigh')) this.player.dashCd = Math.max(0, this.player.dashCd - 0.5);
    if (this.gifts.has('boom') && !T.boss && weapon !== 'boom' && Math.random() < 0.2) {
      const c = at.clone(); c.y = Math.min(c.y, 1.2);
      setTimeout(() => { if (this.state === 'playing') this.explode(c, 3.6, 70 * this.damageMul(), 'player', { noSelf: true, weapon: 'boom' }); }, 120);
    }
    const wName = weapon ? (WEAPONS[weapon]?.name || ({ melee: 'Candy Cane', explosion: 'Boom', boom: 'Ornament burst' }[weapon] || 'Mimic blast')) : '';
    this.hud.killfeed(`${elite ? '<span class="el">★ Elite</span> ' : ''}${T.name}${head ? ' <span class="hd">✦ headshot</span>' : ''}${wName ? ` <small>· ${wName}</small>` : ''} <b style="color:#ffd98a">+${cookies}</b>`);
    return cookies;
  }

  dropLoot(e, at) {
    const r = Math.random() * (this.gifts.has('lucky') ? 0.5 : 1);
    if (e.elite || (e.T.boss)) {
      this.pickups.spawn('power', at);
      if (e.T.boss) { this.pickups.spawn('health', at); this.pickups.spawn('ammo', at); this.pickups.spawn('armor', at); }
    } else if (r < 0.025) this.pickups.spawn('power', at);
    else if (r < 0.105) this.pickups.spawn('health', at);
    else if (r < 0.2) this.pickups.spawn('ammo', at);
    else if (r < 0.225) this.pickups.spawn('grenade', at);
    else if (r < 0.245) this.pickups.spawn('armor', at);
  }

  onWaveStart(n) {
    const P = this.player, G = this.gifts;
    if (this.mp) {
      this.mp.clearReady();
      // bled out last wave? back in for this one
      if (P.dead) { const a = Math.random() * Math.PI * 2; P.respawn(Math.sin(a) * 9.5, Math.cos(a) * 9.5); }
    }
    this.waveDmgStart = this.stats.damageTaken;
    this.miracleUsed = false;
    if (G.has('scrooge')) {
      const interest = Math.min(600, Math.floor(this.cookies * 0.12));
      if (interest > 0) { this.cookies += interest; this.hud.toast(`💰 +${interest} cookies interest`, 'ammo'); }
    }
    if (G.has('tinsel')) P.armor = Math.max(P.armor, 25);
    void n;
  }

  onWaveCleared(n) {
    if (this.isHost) this.mp.event(['clear', n]);
    const flawless = this.stats.damageTaken - (this.waveDmgStart ?? 0) < 0.5;
    const bonus = Math.round((50 + n * 20) * (flawless ? 2 : 1));
    this.cookies += bonus;
    this.score += n * 250 * (flawless ? 2 : 1);
    if (flawless) this.stats.flawless++;
    if (this.player.alive) this.player.heal(15);
    const A = this.arsenal;
    A.grenades = this.gifts.has('stocking') ? A.maxGrenades : Math.min(A.maxGrenades, A.grenades + 1);
    const gift = giftWave(n) && this.gifts.available.length > 0;
    if (gift) this.gifts.queue();
    this.hud.banner(flawless ? `Flawless wave ${n}!` : `Wave ${n} cleared!`, `+${bonus} cookie bonus${flawless ? ' (doubled: no damage taken)' : ''}${gift ? ' · Santa has a gift for you…' : ' · Press B for the Workshop'}`, 3.5);
    audio.play('waveClear');
    audio.music('calm');
    // online the break is a little longer (everyone shops at once) and never pauses
    if (!this.isClient) this.waves.startIntermission((n % 5 === 4 ? 25 : 20) + (this.mp ? 5 : 0));
    this.saveBest(false);
  }

  activatePower(kind) {
    const P = POWERS[kind];
    audio.play('powerup');
    const c = '#' + P.color.toString(16).padStart(6, '0');
    this.hud.toast(`${P.icon} ${P.name}! ${P.desc}`, 'power', c);
    this.hud.pickupFlash(c);
    if (kind === 'freeze') {
      if (this.isClient) this.mp.event(['freeze']);
      else this.freezeAll();
      for (const e of this.enemies.list) this.fx.burst(e.center, { count: 8, color: 0xa0e0ff, speed: 3, size: 0.2, glow: true, shape: 3 });
    } else this.powers[kind] = P.time;
  }
  freezeAll() { for (const e of this.enemies.list) e.frozenT = e.T.boss ? 2.5 : 6; }

  gameOver(reason = '') {
    if (this.state !== 'playing') return;
    this.state = 'over';
    this.shopOpen = false;
    $('shop').classList.add('hidden');
    this.gifts.close();
    audio.play('gameOver');
    audio.music(null);
    this.input.unlock();
    this.player.dead = true;
    const best = this.saveBest(true);
    if (this.isHost) this.mp.conn.sys({ sys: 'end' });
    const S = this.stats, acc = S.shots ? Math.round((S.hits / S.shots) * 100) : 0;
    const mins = Math.floor((performance.now() - S.start) / 60000), secs = Math.floor(((performance.now() - S.start) / 1000) % 60);
    $('go-title').textContent = this.mp ? 'Your team was overrun' : "You've been put on the naughty list";
    $('go-sub').textContent = reason || `${this.mp ? 'Your team' : 'You'} survived until wave ${this.waves.wave} on ${DIFFICULTY[this.difficulty].name}.`;
    const team = this.mp ? this.scoreboard() : [];
    $('go-team').innerHTML = team.length ? `<table class="sb"><tr><th>Player</th><th>Score</th><th>Kills</th><th>Downs</th><th>Revives</th></tr>${team.map((r) => `<tr class="${r.me ? 'me' : ''}"><td>${esc(r.name)}</td><td>${r.score.toLocaleString()}</td><td>${r.kills}</td><td>${r.downs}</td><td>${r.revives}</td></tr>`).join('')}</table>` : '';
    $('btn-again').textContent = this.mp ? 'Back to Lobby' : 'Play Again';
    $('btn-menu').textContent = this.mp ? 'Leave Lobby' : 'Main Menu';
    const cards = [['Score', this.score.toLocaleString()], ['Wave', this.waves.wave], ['Kills', S.kills], ['Headshots', S.headshots], ['Accuracy', acc + '%'], ['Best combo', this.bestCombo], ['Elites', S.elites], ['Bosses', S.bosses], ['Flawless waves', S.flawless], ['Time', `${mins}:${String(secs).padStart(2, '0')}`]];
    $('go-stats').innerHTML = cards.map(([k, v]) => `<div class="stat-c"><b>${v}</b><span>${k}</span></div>`).join('');
    $('go-best').classList.toggle('hidden', !best);
    const gifts = this.gifts.summary();
    $('go-gifts').textContent = (gifts ? `Gifts: ${gifts}` : '') + (this.cheated ? `${gifts ? ' · ' : ''}🎅 Cheats used: score not saved` : '');
    setTimeout(() => { $('gameover').classList.remove('hidden'); this.hud.show(false); }, 1600);
  }

  loadBest() {
    try { return JSON.parse(localStorage.getItem('hjh-best-' + this.difficulty) || 'null'); } catch { return null; }
  }
  // Saves progress whenever it beats the stored record; on the final call reports
  // whether this run beat the record that existed when the run started.
  saveBest(final) {
    if (this.mp || this.cheated) return false; // online and cheated runs don't count towards solo records
    const prev = this.loadBest();
    if (this.score > 0 && (!prev || this.score > prev.score)) {
      try { localStorage.setItem('hjh-best-' + this.difficulty, JSON.stringify({ score: this.score, wave: this.waves.wave })); } catch { /* ignore */ }
    }
    return final && this.score > 0 && this.score > (this.startBest?.score ?? 0);
  }

  // everyone in the run, best score first
  scoreboard() {
    const rows = [{ name: this.mp ? this.mp.conn.name(this.mp.you) : 'You', me: true, score: this.score, kills: this.stats.kills, downs: this.stats.downs, revives: this.stats.revives, s: this.player.dead ? 2 : this.player.downed ? 1 : 0, ping: this.mp?.conn.ping ?? 0 }];
    if (this.mp) for (const r of this.mp.remotes.values()) rows.push({ name: r.name, score: r.score, kills: r.kills, downs: r.downs, revives: r.revives, s: r.s });
    return rows.sort((a, b) => b.score - a.score);
  }

  spectateTarget() {
    let best = null;
    for (const r of this.mp.remotes.values()) if (r.got && r.s !== 2 && (!best || (best.s === 1 && r.s === 0))) best = r;
    return best;
  }

  // N / "start wave now": solo starts at once, online it's a vote
  skipBreak() {
    if (this.waves.active) return;
    if (this.mp) this.mp.voteReady();
    else this.waves.inter = 0.01;
  }

  // ------------------------------------------------------------ shop
  openShop() {
    if (this.state !== 'playing' || this.waves.active || this.modal || this.gifts.pendingT > 0) return;
    this.shopOpen = true;
    this.shop.render();
    $('shop').classList.remove('hidden');
    this.input.unlock();
    audio.play('ui');
  }
  closeShop(startNow = false) {
    if (!this.shopOpen) return;
    this.shopOpen = false;
    $('shop').classList.add('hidden');
    if (startNow) this.skipBreak();
    this.input.lock();
    audio.play('ui');
  }

  // ------------------------------------------------------------ frame
  update(dt) {
    this.time += dt;
    const input = this.input;
    if (this.state === 'menu') {
      // slow orbit of the square as a menu backdrop
      const a = this.time * 0.05;
      this.camera.position.set(Math.cos(a) * 26, 9 + Math.sin(this.time * 0.2) * 1.5, Math.sin(a) * 26);
      this.camera.lookAt(0, 5, 0);
      this.arsenal.root.visible = false;
    } else {
      this.arsenal.root.visible = this.state === 'playing' && !this.player.dead;
      // online games can't pause: the world keeps going behind the menu
      const running = this.state === 'playing' && (!this.paused || !!this.mp);
      if (running) {
        if (this.locked) {
          if (input.pressed('KeyB')) this.openShop();
          if (input.pressed('KeyN') && !this.waves.active && this.gifts.pendingT <= 0) this.skipBreak();
        }
        if (this.cheats) this.cheats.update(dt);
        this.player.update(dt);
        // aim with this frame's view, not last frame's
        this.player.applyCamera(this.camera, this.shakeV);
        this.camera.updateMatrixWorld();
        this.arsenal.update(dt);
        if (!this.isClient) {
          const pts = this.targets().map((t) => t.pos);
          this.nav.update(dt, pts.length ? pts : [this.player.pos]);
        }
        if (!this.shopOpen || this.mp) {
          this.enemies.update(dt);
          this.projectiles.update(dt);
          this.pickups.update(dt);
        }
        if (!this.isClient) this.waves.update(dt);
        this.gifts.update(dt);
        if (this.player.invT > 0) this.player.invT -= dt;
        for (const k in this.powers) this.powers[k] = Math.max(0, this.powers[k] - dt);
        if (this.comboT > 0) { this.comboT -= dt; if (this.comboT <= 0) this.combo = 0; }
        let intensity = Math.min(1, this.enemies.list.length / 14);
        audio.setIntensity(intensity);
      } else if (this.state === 'over') {
        this.enemies.update(dt * 0.3);
      }
      if (this.mp) this.mp.update(dt);
      // camera
      this.shakeT = Math.max(0, this.shakeT - dt * 1.8);
      const s = this.shakeT * this.shakeT * 0.06;
      this.shakeV.x = (Math.random() - 0.5) * s; this.shakeV.y = (Math.random() - 0.5) * s; this.shakeV.z = (Math.random() - 0.5) * s * 0.5;
      if (this.state === 'over') {
        // slump to the ground
        this.player.camY = Math.max(this.player.pos.y + 0.3, this.player.camY - dt * 1.5);
        this.player.pitch = Math.min(0.6, this.player.pitch + dt * 0.4);
      }
      this.player.applyCamera(this.camera, this.shakeV);
      // bled out online: watch a teammate from over their shoulder
      const spec = this.mp && this.player.dead && this.state === 'playing' ? this.spectateTarget() : null;
      this.spectating = spec;
      if (spec) {
        const sy = Math.sin(spec.yaw), cy = Math.cos(spec.yaw);
        this.camera.position.set(spec.pos.x + sy * 3.2, spec.pos.y + 2.4, spec.pos.z + cy * 3.2);
        this.camera.lookAt(spec.pos.x - sy * 4, spec.pos.y + 1.3, spec.pos.z - cy * 4);
      }
      // FOV: ADS zoom
      const w = this.arsenal.def;
      const targetFov = this.settings.fov * THREE.MathUtils.lerp(1, w.adsFov, this.arsenal.ads) * (this.player.sprinting ? 1.06 : 1) * (this.player.dashT > 0 ? 1.1 : 1) * (this.player.slideT > 0 ? 1.09 : 1);
      if (Math.abs(this.camera.fov - targetFov) > 0.01) {
        this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 14));
        this.camera.updateProjectionMatrix();
        this.fx.setScale((innerHeight * this.renderer.getPixelRatio()) / (2 * Math.tan((this.camera.fov * Math.PI) / 360)));
      }
      audio.setListener(this.player.pos.x, this.player.pos.y, this.player.pos.z, this.player.yaw);
      this.hud.update(dt);
    }
    this.world.update(dt, this.time);
    this.aurora.material.uniforms.time.value = this.time;
    if (this.grade) {
      const u = this.grade.uniforms, P = this.player;
      u.time.value = this.time;
      u.res.value.set(innerWidth, innerHeight);
      const low = this.state === 'playing' && !P.dead ? Math.max(0, 1 - P.hp / (P.maxHp * 0.35)) : 0;
      u.hurt.value += (low * 0.6 - u.hurt.value) * Math.min(1, dt * 4);
    }
    // chimney smoke
    for (const em of this.world.emitters) if (Math.random() < dt * 4) this.fx.smoke(em.pos);
    this.snow.update(dt, this.camera.position);
    this.fx.update(dt, this.camera, innerWidth, innerHeight);
    input.endFrame();
  }

  render() {
    if (this.settings.quality >= 2) {
      this.bloom.enabled = true;
      this.composer.render();
    } else {
      const r = this.renderer;
      r.autoClear = true;
      r.render(this.scene, this.camera);
      if (this.state !== 'menu') {
        r.autoClear = false;
        r.clearDepth();
        r.render(this.vmScene, this.vmCamera);
        r.autoClear = true;
      }
    }
  }
}

export { ARENA };
