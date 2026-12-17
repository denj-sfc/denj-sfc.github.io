// Online co-op session. The lobby host's browser runs the authoritative game
// (enemies, waves, pickups); everyone moves their own player, detects their own
// hits and reports them to the host. 15 times a second each peer sends one
// message to everyone else:
//   host   -> { p: own state, s: enemy snapshot, w: wave info, m: map state (2×/s), ev: [events] }
//   others -> { p: own state, ev: [events] }
// Events addressed to one player carry that player's id; the rest are for all.
import * as THREE from 'three';
import { Enemy, TYPE_KEYS, enemyFx } from './enemies.js';
import { WEAPON_ORDER, WEAPONS } from './weapons.js';
import { RemotePlayer } from './remote.js';
import { audio } from './audio.js';
import { rayWorld } from './collide.js';

const TICK = 1 / 15;
const r2 = (v) => Math.round(v * 100) / 100;
const REVIVE_TIME = 3;
const REVIVE_RANGE = 2.3;

export class Session {
  constructor(game, conn) {
    this.game = game; this.conn = conn;
    this.remotes = new Map();
    this.puppets = new Map();
    this.events = [];
    this.tickT = 0;
    this.ready = new Set();
    this.readyCount = 0;
    this.reviveT = 0; this.reviveTarget = null;
    this.ended = false;
  }
  get you() { return this.conn.you; }
  get isHost() { return this.conn.isHost; }
  get hostId() { return this.conn.meta?.hostId; }
  get count() { return 1 + this.remotes.size; }
  name(id) { return id === this.you ? 'You' : this.conn.name(id); }

  // ------------------------------------------------------------ roster
  begin() {
    for (const p of this.conn.players) if (p.id !== this.you) this.addRemote(p.id, p.name);
  }
  slotOf(id) { return Math.max(0, this.conn.players.findIndex((p) => p.id === id)); }
  addRemote(id, name) {
    if (this.remotes.has(id)) return this.remotes.get(id);
    const r = new RemotePlayer(this.game, id, name, this.slotOf(id));
    this.remotes.set(id, r);
    return r;
  }
  syncRoster() {
    const ids = new Set(this.conn.players.map((p) => p.id));
    for (const [id, r] of this.remotes) if (!ids.has(id)) { r.dispose(); this.remotes.delete(id); this.ready.delete(id); }
    for (const p of this.conn.players) if (p.id !== this.you && !this.remotes.has(p.id)) {
      this.addRemote(p.id, p.name);
      // a late joiner needs the pickups already lying around
      if (this.isHost) for (const pk of this.game.pickups.list) this.event(this.game.pickups.netSpawn(pk));
    }
  }
  remoteTargets() { const out = []; for (const r of this.remotes.values()) if (r.alive) out.push(r); return out; }

  event(e) { this.events.push(e); }

  // a hit this client landed on a puppet enemy: the host applies it
  hit(e, amount, info) {
    this.event(['hit', e.id, r2(amount), info.head ? 1 : 0, info.weapon || '', r2(info.knock || 0), r2(info.dir?.x || 0), r2(info.dir?.z || 0), info.chill || 0]);
  }

  // ------------------------------------------------------------ outgoing
  myState() {
    const P = this.game.player, g = this.game;
    const s = P.dead ? 2 : P.downed ? 1 : 0;
    return [r2(P.pos.x), r2(P.pos.y), r2(P.pos.z), r2(P.yaw), r2(P.pitch), WEAPON_ORDER.indexOf(g.arsenal.cur), s, Math.ceil(P.hp), P.maxHp,
      g.score, g.stats.kills, g.stats.downs, g.stats.revives, this.reviveTarget ? this.reviveTarget.id : 0, P.onGround ? 1 : 0, r2(P.vel.x), r2(P.vel.z), P.pose];
  }

  update(dt) {
    const g = this.game;
    for (const r of this.remotes.values()) r.update(dt);
    if (g.state === 'playing') {
      this.updateRevive(dt);
      if (this.isHost) this.hostChecks();
    }
    this.tickT -= dt;
    if (this.tickT > 0) return;
    this.tickT += TICK;
    if (this.tickT < 0) this.tickT = TICK;
    const msg = { p: this.myState() };
    if (this.isHost && g.state === 'playing') {
      msg.s = g.enemies.list.filter((e) => !e.dead).map((e) => e.snapshot());
      const W = g.waves;
      msg.w = [W.wave, W.active ? 1 : 0, r2(W.inter), W.remaining, this.readyCount, this.count];
    }
    // doors, power, barricades and where the present is: late joiners catch up from this
    if (this.isHost && this.mapState) { msg.m = this.mapState; this.mapState = null; }
    if (this.events.length) msg.ev = this.events;
    this.events = [];
    this.conn.send('all', msg);
  }

  hostChecks() {
    const g = this.game, W = g.waves;
    // everyone ready during the break: start early
    if (!W.active && W.inter > 0.5) {
      const ids = [this.you, ...this.remotes.keys()];
      this.readyCount = ids.filter((id) => this.ready.has(id)).length;
      if (this.readyCount === ids.length) W.inter = 0.5;
    } else this.readyCount = 0;
    // game over once nobody is left standing
    const P = g.player;
    const anyUp = (!P.dead && !P.downed) || [...this.remotes.values()].some((r) => r.s === 0);
    if (!anyUp) {
      this.event(['over']);
      g.gameOver();
    }
  }

  voteReady() {
    if (this.isHost) this.ready.add(this.you);
    else this.event(['ready']);
    this.game.hud.toast('Ready! Waiting for the others…', 'ammo');
  }
  clearReady() { this.ready.clear(); this.readyCount = 0; }

  // ------------------------------------------------------------ reviving teammates
  updateRevive(dt) {
    const g = this.game, P = g.player, input = g.input;
    let near = null, nd = REVIVE_RANGE;
    if (!P.dead && !P.downed) {
      for (const r of this.remotes.values()) {
        if (r.s !== 1) continue;
        const d = r.pos.distanceTo(P.pos);
        if (d < nd) { nd = d; near = r; }
      }
    }
    this.reviveNear = near;
    if (near && g.locked && input.down.has('KeyE')) {
      if (this.reviveTarget !== near) { this.reviveTarget = near; this.reviveT = 0; }
      // Cocoa Comeback online: revive twice as fast
      this.reviveT += dt * (g.perks.has('cocoa') ? 2 : 1);
      if (this.reviveT >= REVIVE_TIME) {
        this.event(['rev', near.id]);
        g.stats.revives++;
        g.hud.toast(`Revived ${near.name}!`, 'health');
        audio.play('powerup');
        near.s = 0;
        this.reviveTarget = null; this.reviveT = 0;
      }
    } else { this.reviveTarget = null; this.reviveT = 0; }
  }
  // who (if anyone) is reviving the local player right now
  reviver() {
    for (const r of this.remotes.values()) if (r.reviving === this.you && r.s === 0) return r;
    return null;
  }

  // ------------------------------------------------------------ incoming
  onMsg(from, d) {
    const g = this.game;
    let r = this.remotes.get(from);
    if (!r && this.conn.players.some((p) => p.id === from)) r = this.addRemote(from, this.conn.name(from));
    if (!r) return;
    if (d.p) r.applyState(d.p);
    if (g.state !== 'playing' && g.state !== 'over') return;
    const fromHost = from === this.hostId;
    if (d.ev) for (const ev of d.ev) this.handle(from, fromHost, r, ev);
    if (fromHost && !this.isHost && d.s) this.applySnapshot(d.s, d.w);
    if (fromHost && !this.isHost && d.m) g.map.applyNet(d.m);
  }

  applySnapshot(s, w) {
    const g = this.game;
    const seen = new Set();
    for (const e of s) {
      let p = this.puppets.get(e[0]);
      if (!p) {
        const key = TYPE_KEYS[e[1]];
        if (!key) continue;
        p = new Enemy(g, key, new THREE.Vector3(e[2], 0, e[3]), { puppet: true, id: e[0], elite: !!(e[9] & 1) });
        p.yaw = e[4]; p.hp = e[5]; p.maxHp = e[6];
        g.enemies.add(p);
        this.puppets.set(e[0], p);
        if (p.T.boss) { g.waves.bosses.push(p); if (!g.hud.boss || g.hud.boss.dead) g.hud.bossBar(p); }
      }
      p.applyNet(e);
      seen.add(e[0]);
    }
    for (const [id, p] of this.puppets) if (!seen.has(id)) { if (!p.dead) p.vanish(); this.puppets.delete(id); }
    if (w) {
      const W = g.waves;
      W.wave = w[0]; W.active = !!w[1]; W.inter = w[2]; W.netRemaining = w[3];
      this.readyCount = w[4]; this.netCount = w[5];
    }
  }

  handle(from, fromHost, r, ev) {
    const g = this.game, P = g.player, me = this.you;
    const t = ev[0];
    // --- from anyone
    switch (t) {
      case 'shot': {
        const a = new THREE.Vector3(ev[2], ev[3], ev[4]), b = new THREE.Vector3(ev[5], ev[6], ev[7]);
        const muzzle = r.muzzle();
        const W = WEAPONS[ev[1]] || WEAPONS.pistol;
        if (ev[1] === 'icicle') { g.fx.tracer(muzzle, b, 0x80e8ff, 0.09, 0.35); g.fx.tracer(muzzle, b, 0xffffff, 0.03, 0.2); }
        else g.fx.tracer(muzzle, b, W.tracer || 0xffffff, 0.03, 0.05);
        g.fx.flash(muzzle, W.flash || 0xffd0a0, 6, 0.05);
        if (ev[8] !== 0) audio.play(W.sound, { pos: r.pos, vol: 0.7, pitch: 0.95 + Math.random() * 0.1 });
        // leave the same mark on the wall as the shooter sees
        const d = b.clone().sub(a), L = d.length();
        if (L > 0.1 && b.y > 0.05) {
          d.divideScalar(L);
          const h = rayWorld(g.world, a.x, a.y, a.z, d.x, d.y, d.z, L + 0.3);
          if (h && Math.abs(h.t - L) < 0.3 && h.box?.hard && !h.box.door) g.fx.bulletMark(b, { x: h.nx, y: h.ny, z: h.nz }, ev[1] === 'flurry' ? 'snow' : ev[1] === 'icicle' ? 'frost' : 'hole');
        }
        return;
      }
      case 'proj':
        g.projectiles.spawn(ev[1], new THREE.Vector3(ev[2], ev[3], ev[4]), new THREE.Vector3(ev[5], ev[6], ev[7]), { owner: ev[8] ? 'evis' : 'remote', net: true });
        if (!ev[8]) audio.play(ev[1] === 'grenade' ? 'throw' : 'launcher', { pos: r.pos, vol: 0.8 });
        return;
      case 'boom':
        g.explodeFx(new THREE.Vector3(ev[1], ev[2], ev[3]), ev[4], ev[5] ? 'enemy' : 'player', !!ev[6]);
        return;
      case 'rev':
        if (ev[1] === me && P.downed) P.revive(this.name(from));
        return;
      default: break;
    }
    // --- host -> clients
    if (fromHost && !this.isHost) {
      switch (t) {
        case 'efx': { const p = this.puppets.get(ev[1]); if (p) enemyFx(p, ev[2], ev[3]); return; }
        case 'edie': {
          const p = this.puppets.get(ev[1]);
          if (p) {
            if (ev[2]) p.vanish(); else p.die({});
            this.puppets.delete(ev[1]);
            if (p.T.boss && !ev[2]) g.onBossDown(p);
          }
          return;
        }
        case 'kill': if (ev[1] === me) g.rewardKill(ev[2], !!ev[3], !!ev[4], ev[5], new THREE.Vector3(ev[6], ev[7], ev[8])); return;
        case 'hurt': if (ev[1] === me) P.hurt(ev[2], ev[3] === null ? null : { x: ev[3], z: ev[4] }, ev[5], { splat: ev[6] & 1, shake: ev[6] & 2 ? 0.5 : 0 }); return;
        case 'push': if (ev[1] === me) P.push(ev[2], ev[3], ev[4]); return;
        case 'pk+': g.pickups.spawnFromNet(ev); return;
        case 'pk-': g.pickups.removeFromNet(ev[1], ev[2]); return;
        case 'wave': g.waves.announce(ev[1]); return;
        case 'pow': g.activatePower(ev[1], ev[2]); return;
        case 'dopen': {
          const d = g.map.doorById(ev[1]);
          if (ev[2] === me && d) { g.cookies = Math.max(0, g.cookies - d.def.cost); d.pendingT = 0; }
          g.map.openDoor(ev[1], ev[2]);
          return;
        }
        case 'pwr': g.map.setPower(true, ev[1]); return;
        case 'boxat': g.map.moveBox(ev[1]); return;
        case 'clear': g.onWaveCleared(ev[1]); return;
        case 'over': g.gameOver(); return;
        default: return;
      }
    }
    // --- clients -> host
    if (this.isHost) {
      switch (t) {
        case 'hit': {
          const e = g.enemies.list.find((x) => x.id === ev[1]);
          if (!e || e.dead) return;
          e.hurt(ev[2], { raw: true, by: from, head: !!ev[3], weapon: ev[4], knock: ev[5], dir: { x: ev[6], z: ev[7] }, chill: ev[8], point: e.center.clone() });
          return;
        }
        case 'ign': { const e = g.enemies.list.find((x) => x.id === ev[1]); if (e && !e.dead) e.ignite(ev[2], ev[3], from); return; }
        case 'frz': { const e = g.enemies.list.find((x) => x.id === ev[1]); if (e && !e.dead) e.freeze(ev[2]); return; }
        case 'freeze': g.freezeAll(); return;
        case 'pick': g.pickups.grant(ev[1], from); return;
        case 'ready': this.ready.add(from); return;
        case 'door': if (g.map.openDoor(ev[1], from)) this.event(['dopen', ev[1], from]); return;
        case 'eq': g.quest.act(ev[1], ev[2], from); return;
        case 'power': if (!g.map.powered) { g.map.setPower(true, from); this.event(['pwr', from]); } return;
        case 'fix': { const w = g.world.windows[ev[1]]; if (w && w.boards < 5) g.map.setBoards(w, w.boards + 1, true); return; }
        case 'boxmove': if (g.map.box.state !== 'leaving') { const i = g.map.pickBoxSpot(); g.map.moveBox(i); this.event(['boxat', i]); } return;
        default: return;
      }
    }
  }

  // ------------------------------------------------------------ teardown
  dispose() {
    for (const r of this.remotes.values()) r.dispose();
    this.remotes.clear();
    this.puppets.clear();
    this.events = [];
  }
}
