// Game: owns the scene, the systems and the rules of a run.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { buildEnvironment, GradeOutputPass, addSnowGlitter, buildAurora, GameAOPass } from './graphics.js';
import { buildWorld } from './world.js';
import { POOL_SIZES } from './lightpool.js';
import { AutoRes } from './autores.js';
import { mergeWorld, buildShadowProxy } from './merge.js';
import { Surfaces } from './surfaces.js';
import { Nav } from './nav.js';
import { Effects, Snowfall } from './effects.js';
import { ZONES, BOUNDS } from './layout.js';
import { Player } from './player.js';
import { Arsenal, WEAPONS } from './weapons.js';
import { Projectiles } from './projectiles.js';
import { Pickups, POWERS } from './pickups.js';
import { Waves, DIFFICULTY } from './waves.js';
import { Hud } from './hud.js';
import { MapState } from './zones.js';
import { Perks } from './perks.js';
import { Quest } from './quest.js';
import { Chronicles } from './chronicles.js';
import { Gifts, giftWave } from './gifts.js';
import { TYPES, XRAY } from './enemies.js';
import { audio } from './audio.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

class Enemies {
  constructor(game) { this.game = game; this.list = []; }
  add(e) { this.list.push(e); }
  update(dt) {
    const L = this.list, g = this.game;
    for (const e of L) if (!e.dead) e.update(dt);
    this.highlight();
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
  // the last few enemies of a wave are marked, so nobody has to hunt the map for them
  highlight() {
    const g = this.game, W = g.waves, left = W.remaining;
    const on = g.state === 'playing' && left > 0 && left <= HIGHLIGHT_LAST;
    XRAY.t.value = performance.now() / 1000;
    let n = 0;
    for (const e of this.list) if (!e.dead) { e.setHighlight(on); n++; }
    if (on && n && this.hlWave !== W.wave) {
      this.hlWave = W.wave;
      g.hud.toast(`${left === 1 ? 'Last enemy' : `Last ${left} enemies`} marked`, '', '#ffc840');
    }
  }
}
const HIGHLIGHT_LAST = 3;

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
    // stations (perk machines, wall-buys…) are part of the static scenery, so build them before merging
    this.map = new MapState(this);
    this.quest = new Quest(this);
    this.chronicles = new Chronicles(this);
    this.mergeStats = mergeWorld(this.scene, (o) => o === this.camera);
    this.shadowProxy = buildShadowProxy(this.world.shadowGroup, this.mergeStats.merged);
    // the drawn scenery's triangles, so bullet marks land on what you can see
    this.surfaces = new Surfaces(this.scene, (o) => o === this.camera || o === this.world.shadowGroup);
    // the shadow map is drawn once a frame by render(), not by every pass that draws the scene
    renderer.shadowMap.autoUpdate = false;
    // image-based lighting, glittering snow and a living aurora
    const envMap = buildEnvironment(renderer);
    this.scene.environment = envMap; this.scene.environmentIntensity = 0.6;
    this.vmScene.environment = envMap; this.vmScene.environmentIntensity = 0.75;
    addSnowGlitter(this.world.groundMat, this.world.moonDir);
    this.aurora = buildAurora();
    this.scene.add(this.aurora);
    // the flow-field grid covers the village plus a margin outside the walls, where the horde spawns
    const NB = { minX: BOUNDS.minX - 10, maxX: BOUNDS.maxX + 10, minZ: BOUNDS.minZ - 10, maxZ: BOUNDS.maxZ + 10 };
    this.nav = new Nav(this.world, NB);
    this.navBig = new Nav(this.world, NB, 1, { carve: false });
    this.fx = new Effects(this);
    this.snow = new Snowfall(this.scene, settings.quality >= 1 ? 5000 : 2500);
    this.snow.setRoofs(Object.values(ZONES).filter((z) => z.indoor).map((z) => z.rect));
    this.input = null;
    this.player = new Player(this);
    this.perks = new Perks(this);
    this.arsenal = new Arsenal(this);
    this.projectiles = new Projectiles(this);
    this.pickups = new Pickups(this);
    this.enemies = new Enemies(this);
    this.waves = new Waves(this);
    this.hud = new Hud(this);
    this.gifts = new Gifts(this);
    this.state = 'menu';
    this.time = 0;
    this.shakeT = 0; this.shakeV = { x: 0, y: 0, z: 0 };
    this.powers = { sugar: 0, naughty: 0, cookies: 0 };
    this.difficulty = 'naughty';
    this.autoRes = new AutoRes(this);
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
    // on high-DPI screens the glow is worked out from half as many pixels each way:
    // it's a wide blur, so it looks the same and costs a quarter as much
    const bloomSize = this.bloom.setSize.bind(this.bloom);
    this.bloom.setSize = (w, h) => { const k = this.renderer.getPixelRatio() > 1.3 ? 0.5 : 1; bloomSize(Math.round(w * k), Math.round(h * k)); };
    this.composer.addPass(rp);
    this.composer.addPass(vp);
    this.composer.addPass(this.bloom);
    // tone mapping, sRGB and the colour grade in one pass
    this.grade = new GradeOutputPass();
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
    this.renderer.setPixelRatio(pr * (this.autoRes?.scale ?? 1));
    // past ~1.25 pixels per point the extra pixels already smooth the edges: 2x MSAA is plenty
    const samples = this.renderer.getPixelRatio() > 1.25 ? 2 : 4;
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) if (rt.samples !== samples) { rt.samples = samples; rt.dispose(); }
    const moon = this.world.moonLight;
    moon.castShadow = q >= 1;
    const sm = q >= 3 ? 4096 : q >= 2 ? 2048 : 1024;
    if (moon.shadow.mapSize.x !== sm) { moon.shadow.mapSize.set(sm, sm); moon.shadow.map?.dispose(); moon.shadow.map = null; }
    this.setAO(q >= 3);
    this.world.lightPool.setSizes(POOL_SIZES[Math.max(0, Math.min(3, q))]);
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
  damageMul() { return (this.perks.has('fizz') ? 1.2 : 1) * (this.cheat('onehit') ? 100 : 1); }
  fireRateMul() { return (this.perks.has('fizz') ? 1.33 : 1) * (this.powers.sugar > 0 ? 1.5 : 1) * (this.cheat('rapid') ? 2.5 : 1); }
  reloadMul() { return (this.perks.has('pep') ? 0.5 : 1) * (this.powers.sugar > 0 ? 0.6 : 1) * (this.cheat('rapid') ? 0.05 : 1); }
  moveMul() { return (this.perks.has('rootbeer') ? 1.15 : 1) * (this.powers.sugar > 0 ? 1.3 : 1) * (this.cheat('speed') ? 1.6 : 1); }
  // secret cheat menu (solo only)
  cheat(k) { return !this.mp && !!this.cheats?.on[k]; }
  fovScale() { return this.camera.fov / this.settings.fov; }
  comboMul() { return 1 + Math.min(this.combo, this.gifts.has('keeper') ? 30 : 20) * 0.1; }
  comboTime() { return this.gifts.has('keeper') ? 5 : 3; }
  // extra damage from Santa's Gifts, applied to every hit the player deals
  perkDamageMul(e) {
    const G = this.gifts;
    let m = 1;
    if (G.has('pact')) m *= 1.3;
    if (G.has('giant') && (e.elite || e.T.boss)) m *= 1.4;
    if (G.has('frost') && (e.slowT > 0 || e.frozenT > 0)) m *= 1.35;
    return m;
  }
  get modal() { return this.gifts.open || !!this.cheats?.open; }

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
    P.maxHp = 100 + (this.perks?.has('eggnog') ? 100 : 0) - (this.gifts?.has('pact') ? 20 : 0);
    P.hp = Math.min(P.hp, P.maxHp);
  }

  // ------------------------------------------------------------ run lifecycle
  // mp: an online Session, or null for solo
  start(difficulty, mp = null) {
    this.difficulty = difficulty;
    this.clear();
    if (this.mp && this.mp !== mp) this.mp.dispose();
    this.mp = mp;
    this.player.reset();
    {
      // spread the team out around the tree in the Town Square
      const slot = mp ? mp.slotOf(mp.you) : 0;
      const a = 0.5 + slot * 1.55;
      this.player.pos.set(Math.sin(a) * 7, 0, Math.cos(a) * 7);
      this.player.yaw = a;
    }
    this.arsenal.reset();
    this.map.reset();
    this.waves.reset();
    this.gifts.reset();
    this.perks.reset();
    this.hud.reset();
    this.chronicles.reset();
    this.waveDrops = 0;
    this.score = 0; this.cookies = 500; this.combo = 0; this.comboT = 0; this.bestCombo = 0;
    this.powers = { sugar: 0, naughty: 0, cookies: 0 };
    this.stats = { kills: 0, shots: 0, hits: 0, headshots: 0, damageTaken: 0, elites: 0, bosses: 0, flawless: 0, downs: 0, revives: 0, start: performance.now() };
    this.waveDmgStart = 0; this.miracleUsed = false;
    this.cheated = false;
    this.startBest = this.loadBest();
    this.state = 'playing';
    this.hud.show(true);
    this.hud.banner('Get ready!', `Difficulty: ${DIFFICULTY[difficulty].name}${mp ? ` · ${mp.count} player${mp.count > 1 ? 's' : ''}` : ''}`, 3);
    if (mp) mp.begin();
    if (!this.isClient) this.waves.startIntermission(mp ? 12 : 8);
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

  explodeFx(pos, radius, owner, aurora = false) {
    if (aurora) {
      this.fx.explosion(pos, radius, { confetti: false, color: 0x60ff90 });
      this.fx.sparkle(pos, 0x80ffb0, 14, 5, 0.35);
      audio.play('explode', { pos, vol: 0.8, pitch: 1.5 });
      this.shake(0.3, pos);
      return;
    }
    this.fx.explosion(pos, radius, { confetti: true, color: owner === 'enemy' ? 0xff6040 : 0xffa040 });
    audio.play('explode', { pos, vol: 1.2 });
    this.shake(0.8, pos);
  }

  explode(pos, radius, dmg, owner, opts = {}) {
    this.explodeFx(pos, radius, owner, opts.aurora);
    if (owner === 'player' && this.state === 'playing') this.quest.blast(pos, radius);
    if (this.mp) this.mp.event(['boom', Math.round(pos.x * 100) / 100, Math.round(pos.y * 100) / 100, Math.round(pos.z * 100) / 100, radius, owner === 'enemy' ? 1 : 0, opts.aurora ? 1 : 0]);
    const freeze = opts.aurora && this.arsenal.stats('aurora').freezeBlast;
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
      e.hurt(amount, { point, dir, knock: (opts.aurora ? 3 : 10) * f, weapon: owner === 'player' ? (opts.weapon || 'explosion') : 'mimic' });
      if (owner === 'player') {
        hit = true;
        if (e.dead || e.hp <= 0) kill = true;
        else { this.hitPoints(e); if (freeze) e.freeze(e.T.boss ? 0.4 : 1.4); }
        this.fx.number(point, amount, 'normal');
      }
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
        const kick = this.perks.has('kick') ? 1.25 : 1;
        P.push(dir.x * 14 * f * kick, (dir.y * 14 * f + 7 * f) * kick, dir.z * 14 * f * kick);
        // Krampus Kick: your own blasts can't hurt you
        if (!this.perks.has('kick')) P.hurt(Math.min(18, dmg * 0.1 * f), null, 0);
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
    this.quest.onKill(e);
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

  // 10 cookies for every hit that doesn't kill (double with the Cookie Jar)
  hitPoints(e) {
    if (this.state !== 'playing' || !e || e.dead) return;
    const n = Math.round(10 * (this.powers.cookies > 0 ? 2 : 1) * (this.perks.has('tally') ? 1.25 : 1));
    this.cookies += n;
    this.score += n;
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
    // kill pay: the enemy's value, more for headshots and candy-cane kills; combos add a little
    const base = T.cookies + (head ? 40 : 0) + (weapon === 'melee' ? 70 : 0);
    const comboBonus = 1 + Math.min(this.combo, this.gifts.has('keeper') ? 30 : 20) * 0.02;
    const cookies = Math.round(base * comboBonus * D.cookies * (elite ? 2 : 1) * (this.powers.cookies > 0 ? 2 : 1) * (this.perks.has('tally') ? 1.25 : 1));
    this.cookies += cookies;
    this.score += Math.round(T.score * mul * (head ? 1.5 : 1) * (elite ? 2 : 1));
    this.fx.number(at, `+${cookies} 🍪`, 'cookie');
    if (this.gifts.has('sleigh')) this.player.dashCd = Math.max(0, this.player.dashCd - 0.5);
    if (this.gifts.has('boom') && !T.boss && weapon !== 'boom' && Math.random() < 0.2) {
      const c = at.clone(); c.y = Math.min(c.y, 1.2);
      setTimeout(() => { if (this.state === 'playing') this.explode(c, 3.6, 70 * this.damageMul(), 'player', { noSelf: true, weapon: 'boom' }); }, 120);
    }
    const wName = weapon ? (WEAPONS[weapon]?.name || ({ melee: 'Candy Cane', explosion: 'Boom', boom: 'Ornament burst' }[weapon] || 'Mimic blast')) : '';
    this.hud.killfeed(`${elite ? '<span class="el">★ Elite</span> ' : ''}${T.name}${head ? ' <span class="hd">✦ headshot</span>' : ''}${wName ? ` <small>· ${wName}</small>` : ''} <b style="color:#ffd98a">+${cookies}</b>`);
    return cookies;
  }

  // only power-ups drop, and only a few a wave (bosses always leave a Stocking Stuffer)
  dropLoot(e, at) {
    if (e.T.boss) { this.pickups.spawn('power', at, 'stuffer'); this.pickups.spawn('power', at); return; }
    const lucky = this.gifts.has('lucky');
    if (this.waveDrops >= (lucky ? 6 : 4)) return;
    if (e.elite || Math.random() < (lucky ? 0.05 : 0.025)) { this.waveDrops++; this.pickups.spawn('power', at); }
  }

  onWaveStart(n) {
    const P = this.player, G = this.gifts;
    if (this.mp) {
      this.mp.clearReady();
      // bled out last wave? back in for this one, with just a pistol, next to a teammate
      if (P.dead) {
        const buddy = [...this.mp.remotes.values()].find((r) => r.s === 0);
        const a = Math.random() * Math.PI * 2;
        const at = buddy ? buddy.pos : { x: 0, z: 0 };
        this.arsenal.reset();
        P.respawn(at.x + Math.sin(a) * (buddy ? 1.5 : 7), at.z + Math.cos(a) * (buddy ? 1.5 : 7));
      }
    }
    this.waveDmgStart = this.stats.damageTaken;
    this.miracleUsed = false;
    this.waveDrops = 0;
    this.map.onWaveStart();
    // a couple of fresh bauble bombs every wave
    const A = this.arsenal;
    if (n > 1) A.grenades = Math.min(A.maxGrenades, A.grenades + 2);
    if (G.has('scrooge')) {
      const interest = Math.min(2000, Math.floor(this.cookies * 0.1));
      if (interest > 0) { this.cookies += interest; this.hud.toast(`💰 +${interest} cookies interest`, 'ammo'); }
    }
    if (G.has('tinsel')) P.armor = Math.max(P.armor, 25);
  }

  onWaveCleared(n) {
    if (this.isHost) this.mp.event(['clear', n]);
    const flawless = this.stats.damageTaken - (this.waveDmgStart ?? 0) < 0.5;
    // no damage taken all wave: a cookie bonus
    const bonus = flawless ? 50 * n : 0;
    this.cookies += bonus;
    this.score += n * 250 * (flawless ? 2 : 1);
    if (flawless) this.stats.flawless++;
    const A = this.arsenal;
    if (this.gifts.has('stocking')) A.grenades = A.maxGrenades;
    const gift = giftWave(n) && this.gifts.available.length > 0;
    if (gift) this.gifts.queue();
    const tip = gift ? 'Santa has a gift for you…' : n === 1 ? 'Spend cookies on doors, perks and weapons around the village' : '';
    this.hud.banner(flawless ? `Flawless wave ${n}!` : `Wave ${n} cleared!`, [flawless ? `+${bonus} cookies for taking no damage` : '', tip].filter(Boolean).join(' · '), 3.5);
    audio.play('waveClear');
    audio.music('calm');
    // a short breather (longer before a boss); online it never pauses
    if (!this.isClient) this.waves.startIntermission((n % 5 === 4 ? 15 : 10) + (this.mp ? 3 : 0));
    this.saveBest(false);
  }

  // a power-up was grabbed: everyone on the team gets it
  teamPower(kind, by = null) {
    this.activatePower(kind, by);
    if (this.isHost) this.mp.event(['pow', kind, by || this.mp.you]);
  }
  activatePower(kind, by = null) {
    const P = POWERS[kind];
    if (!P || this.state !== 'playing') return;
    audio.play(kind === 'cracker' ? 'nuke' : 'powerup');
    const c = '#' + P.color.toString(16).padStart(6, '0');
    const who = by && this.mp && by !== this.mp.you ? ` (${this.mp.name(by)})` : '';
    this.hud.powerBanner(`${P.icon} ${P.name}`, P.desc + who, c);
    this.hud.pickupFlash(c);
    const real = !this.isClient;
    if (kind === 'freeze') {
      if (real) this.freezeAll();
      for (const e of this.enemies.list) this.fx.burst(e.center, { count: 8, color: 0xa0e0ff, speed: 3, size: 0.2, glow: true, shape: 3 });
    } else if (kind === 'stuffer') {
      const A = this.arsenal;
      for (const id of A.owned) A.refill(id, 1, true);
      A.grenades = A.maxGrenades;
    } else if (kind === 'cracker') {
      // every enemy on the map (bosses excepted) goes pop; the kills don't pay, the cracker does
      this.shake(0.9);
      for (const e of [...this.enemies.list]) {
        if (e.dead || e.T.boss) continue;
        this.fx.explosion(e.center.clone(), 1.5, { confetti: true, color: 0xffd060 });
        if (real) e.die({ noReward: true });
      }
      this.cookies += 400; this.score += 400;
    } else if (kind === 'elves') {
      if (real) this.map.repairAll();
      this.cookies += 200; this.score += 200;
    } else this.powers[kind] = P.time;
  }
  freezeAll() { for (const e of this.enemies.list) e.frozenT = e.T.boss ? 2.5 : 6; }

  gameOver(reason = '') {
    if (this.state !== 'playing') return;
    this.state = 'over';
    this.gifts.close();
    this.hud.setPrompt(null);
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

  // ------------------------------------------------------------ frame
  update(dt) {
    this.time += dt;
    const input = this.input;
    if (this.state === 'menu') {
      // slow orbit of the square as a menu backdrop. The radius passes over the
      // corner buildings, whose roofs peak near 13 (chimneys ~15 further out), so
      // stay above them.
      const a = this.time * 0.05;
      this.camera.position.set(Math.cos(a) * 26, 17 + Math.sin(this.time * 0.2) * 1.2, Math.sin(a) * 26);
      this.camera.lookAt(0, 5, 0);
      this.arsenal.root.visible = false;
    } else {
      this.arsenal.root.visible = this.state === 'playing' && !this.player.dead;
      // online games can't pause: the world keeps going behind the menu
      const running = this.state === 'playing' && (!this.paused || !!this.mp);
      if (running) {
        if (this.locked) {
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
          if (this.waves.bosses.some((b) => !b.dead)) this.navBig.update(dt, pts.length ? pts : [this.player.pos]);
        }
        this.map.update(dt);
        this.chronicles.update(dt);
        this.enemies.update(dt);
        this.projectiles.update(dt);
        this.pickups.update(dt);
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
    this.world.followShadow?.(this.camera.position);
    this.world.update(dt, this.time);
    this.world.lightPool.update(dt, this.camera);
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
    const r0 = this.renderer, moon = this.world.moonLight, proxy = this.world.shadowGroup;
    // count every pass of the frame (the FPS counter shows the total)
    r0.info.autoReset = false; r0.info.reset();
    if (moon.castShadow) {
      // Draw the shadow map once, with the scenery casting through its merged proxy,
      // which only this pass sees. three draws shadows at the start of a render, so
      // render the scene from a camera that sees nothing, into a 1x1 target.
      if (!this.shadowCam) {
        this.shadowCam = new THREE.OrthographicCamera(-0.01, 0.01, 0.01, -0.01, 0.1, 0.2);
        this.shadowCam.position.set(0, -5000, 0); this.shadowCam.lookAt(0, -6000, 0);
        this.shadowCam.layers.enableAll();
        this.shadowRT = new THREE.WebGLRenderTarget(1, 1);
      }
      if (proxy) proxy.visible = true;
      r0.shadowMap.needsUpdate = true;
      const prev = r0.getRenderTarget();
      r0.setRenderTarget(this.shadowRT);
      r0.render(this.scene, this.shadowCam);
      r0.setRenderTarget(prev);
      if (proxy) proxy.visible = false;
    } else this.scene.updateMatrixWorld();
    // matrices are current: the passes below needn't walk the scene again
    this.scene.matrixWorldAutoUpdate = false;
    try { this.renderPasses(); } finally { this.scene.matrixWorldAutoUpdate = true; }
  }

  renderPasses() {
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

