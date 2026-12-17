// Wave director: builds each wave from a budget and sends enemies in through the
// barricaded windows of whichever zones are open.
import * as THREE from 'three';
import { Enemy, TYPES } from './enemies.js';
import { audio } from './audio.js';
import { pointSolid } from './collide.js';
import { zoneAt } from './layout.js';

export const DIFFICULTY = {
  nice: { name: 'Nice', hp: 0.75, dmg: 0.55, budget: 0.8, cookies: 1.2 },
  naughty: { name: 'Naughty', hp: 1, dmg: 1, budget: 1, cookies: 1 },
  krampus: { name: 'Krampus', hp: 1.3, dmg: 1.45, budget: 1.25, cookies: 0.9 },
};

const INTRO = {
  2: ['Gingerbread Raiders', 'Fast, fragile, and zig-zagging'],
  3: ['Snowball Lobbers', 'They keep their distance. Close in!'],
  4: ['Present Mimics', 'They explode. Shoot them from afar'],
  6: ['Nutcracker Soldiers', 'Dodge out of the red laser before they fire'],
  7: ['Feral Reindeer', 'Sidestep the charge so they hit a wall'],
};

export class Waves {
  constructor(game) { this.game = game; this.reset(); }
  reset() {
    this.wave = 0; this.queue = []; this.spawnT = 0; this.active = false;
    this.inter = 0; this.bosses = []; this.bossQueue = []; this.netRemaining = 0;
  }
  get diff() { return DIFFICULTY[this.game.difficulty]; }
  // co-op: more enemies (not tougher ones) for every extra player
  params(n) {
    const D = this.diff, pc = this.game.playerCount();
    return {
      crowd: 1 + 0.7 * (pc - 1),
      // gentle curve: weapon levels and upgrades are meant to keep pace until ~wave 25
      hpMul: D.hp * (1 + 0.085 * (n - 1) + 0.0028 * n * n),
      dmgMul: D.dmg * (1 + 0.035 * (n - 1)),
      maxAlive: Math.min(30 + 8 * (pc - 1), Math.round((7 + n * 1.4) * (1 + 0.45 * (pc - 1)))),
      interval: Math.max(0.35, 1.5 - n * 0.06),
      elite: n >= 6 ? Math.min(0.2, 0.03 * (n - 5)) : 0,
    };
  }
  startIntermission(t) { this.active = false; this.inter = t; }

  startWave() {
    const g = this.game, n = this.wave + 1;
    const D = this.diff;
    this.p = this.params(n);
    const isBoss = n % 5 === 0;
    let budget = D.budget * (6 + n * 3 + n * n * 0.09) * (isBoss ? 0.45 : 1) * this.p.crowd;
    const pool = Object.entries(TYPES).filter(([, t]) => !t.boss && t.unlock <= n);
    const q = [];
    if (INTRO[n]) {
      const key = Object.keys(TYPES).find((k) => TYPES[k].unlock === n);
      for (let i = 0; i < 3; i++) { q.push(key); budget -= TYPES[key].cost; }
    }
    while (budget > 0) {
      const tot = pool.reduce((s, [, t]) => s + t.weight, 0);
      let r = Math.random() * tot, pick = pool[0][0];
      for (const [k, t] of pool) { r -= t.weight; if (r <= 0) { pick = k; break; } }
      q.push(pick); budget -= TYPES[pick].cost;
    }
    // shuffle, but keep a few basic enemies up front
    for (let i = q.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [q[i], q[j]] = [q[j], q[i]]; }
    this.queue = q;
    this.total = q.length;
    this.spawnT = 1.0;
    this.bossQueue = isBoss ? this.bossKinds(n) : [];
    this.bossT = 3;
    this.announce(n);
    if (g.isHost) { g.mp.event(['wave', n]); g.mp.conn.sys({ sys: 'wave', n }); }
  }

  bossKinds(n) {
    const cycle = n / 5;
    return n >= 20 && n % 10 === 0 ? ['yeti', 'krampus'] : [cycle % 2 === 1 ? 'yeti' : 'krampus'];
  }

  // banner, music and per-player wave hooks: runs for every player
  announce(n) {
    const g = this.game;
    this.wave = n; this.active = true; this.inter = 0;
    this.bosses = [];
    g.onWaveStart(n);
    if (n % 5 === 0) {
      const kinds = this.bossKinds(n);
      const B = TYPES[kinds[0]];
      g.hud.banner(`Wave ${n}`, kinds.length > 1 ? 'Both of them. Good luck.' : `Boss: ${B.name}`, 3, true);
      audio.play('boss');
      audio.music('boss');
    } else {
      const intro = INTRO[n];
      g.hud.banner(`Wave ${n}`, intro ? `New threat: ${intro[0]}. ${intro[1]}` : n === 1 ? 'They come through the windows. Hold E to board them back up!' : 'Here they come…', intro ? 3.5 : 2.2);
      audio.play('waveStart');
      audio.music('combat');
    }
  }

  // one-line heads-up for the intermission screen and the workshop
  preview(n = this.wave + 1) {
    if (n % 5 === 0) {
      const cycle = n / 5;
      const kinds = n >= 20 && n % 10 === 0 ? ['yeti', 'krampus'] : [cycle % 2 === 1 ? 'yeti' : 'krampus'];
      return `Boss wave: ${kinds.map((k) => TYPES[k].name).join(' and ')}`;
    }
    if (INTRO[n]) return `New threat: ${INTRO[n][0]}`;
    if (n === 6) return 'Golden elites start appearing';
    return '';
  }

  get alive() { return this.game.enemies.list.length; }
  get remaining() { return this.game.isClient ? this.netRemaining : this.queue.length + this.alive + (this.bossQueue?.length || 0); }

  // a window to come in through (outside it, in the snow)
  pickSpawn() { return this.game.map.pickSpawn(); }

  spawn(key, at, opts = {}) {
    const g = this.game;
    let pos;
    if (at.spawn) {
      // behind a window: spread along the wall a little, never into it
      const w = at, a = (Math.random() - 0.5) * 1.4, b = Math.random() * 1.2;
      pos = new THREE.Vector3(w.spawn.x + w.t[0] * a - w.n[0] * b, 0, w.spawn.z + w.t[1] * a - w.n[1] * b);
    } else pos = at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.5, 0, (Math.random() - 0.5) * 1.5));
    const e = new Enemy(g, key, pos, { hpMul: this.p.hpMul * (opts.hpMul || 1), dmgMul: this.p.dmgMul, elite: opts.elite });
    g.enemies.add(e);
    g.fx.puff(pos.clone().setY(1), 0xeaf2ff, 5, 1.5, 0.8);
    return e;
  }

  // used by bosses: bring in extra minions, optionally next to a position
  summon(key, count, near = null) {
    const g = this.game;
    for (let i = 0; i < count; i++) {
      let at;
      if (near) {
        const a = Math.random() * Math.PI * 2;
        at = near.clone().add(new THREE.Vector3(Math.cos(a) * 2.5, 0, Math.sin(a) * 2.5));
        if (pointSolid(g.world, at.x, 0.5, at.z, 0.6) || !g.map.isActive(zoneAt(at.x, at.z))) at = near.clone();
        g.fx.puff(at.clone().setY(1), 0x302030, 6, 1.4, 0.8);
      } else at = this.pickSpawn();
      this.spawn(key, at);
    }
  }

  update(dt) {
    const g = this.game;
    // the quest's final boss fight: the horde waits until it's over
    const hold = g.quest?.holding;
    if (!this.active) {
      if (this.inter > 0) {
        if (!hold && (g.mp || (!g.modal && g.gifts.pendingT <= 0))) this.inter -= dt;
        if (this.inter <= 0) this.startWave();
      }
      return;
    }
    // bosses arrive after a short delay
    if (this.bossQueue.length) {
      this.bossT -= dt;
      if (this.bossT <= 0) {
        const key = this.bossQueue.shift();
        const cycle = Math.floor(this.wave / 5);
        const at = g.map.groundSpawn();
        g.fx.puff(at.clone().setY(0.8), 0xffffff, 24, 2.5, 1.4);
        g.fx.burst(at.clone().setY(0.4), { count: 40, color: 0xf2f6ff, speed: 8, size: 0.3, life: 1 });
        // the first boss shows up before most players can reach the Star Forge, so it's softer
        const e = this.spawn(key, at, { hpMul: (cycle <= 1 ? 0.7 : 1 + 0.35 * (cycle - 1)) / this.p.hpMul * this.diff.hp * (1 + 0.04 * this.wave) * (1 + 0.6 * (g.playerCount() - 1)) });
        this.bosses.push(e);
        g.hud.bossBar(e);
        audio.play(e.T.voice, { vol: 1.6 });
        this.bossT = 6;
      }
    }
    this.spawnT -= dt;
    if (!hold && this.queue.length && this.spawnT <= 0 && this.alive < this.p.maxAlive) {
      const gate = this.pickSpawn();
      const group = Math.min(this.queue.length, 1 + ((Math.random() * (this.wave > 4 ? 3 : 2)) | 0));
      for (let i = 0; i < group; i++) {
        const key = this.queue.shift();
        this.spawn(key, gate, { elite: Math.random() < this.p.elite });
      }
      this.spawnT = this.p.interval * group * (0.7 + Math.random() * 0.6);
    }
    if (!this.queue.length && !this.bossQueue.length && this.alive === 0) {
      this.active = false;
      g.onWaveCleared(this.wave);
    }
  }
}
