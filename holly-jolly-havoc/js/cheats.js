// Santa's Secret Workshop: a hidden cheat menu for solo runs.
// Open it by typing "hohoho" (any time, even mid-game) or the Konami code
// (↑ ↑ ↓ ↓ ← → ← → B A). Cheated runs don't save a best score, and cheats
// are switched off in online games.
import { WEAPON_ORDER, MAX_WLEVEL } from './weapons.js';
import { PERK_KEYS } from './perks.js';
import { DOORS } from './layout.js';
import { audio } from './audio.js';

const $ = (id) => document.getElementById(id);

const TOGGLES = [
  ['god', '🛡️', 'God Mode', 'Nothing can hurt you'],
  ['ammo', '♾️', 'Infinite Ammo', 'Mags and bombs never run dry'],
  ['onehit', '💀', 'One-Hit Kills', 'Everything drops in one hit'],
  ['rapid', '⚡', 'Rapid Fire', '2.5× fire rate, instant reloads'],
  ['speed', '👟', 'Turbo Elf', 'Run 60% faster'],
  ['moon', '🌙', 'Moon Jump', 'Low gravity, huge jumps'],
  ['dash', '🛷', 'Endless Dash', 'Dash with no cooldown'],
  ['freeze', '🧊', 'Freeze Enemies', 'Everything stands still'],
  ['bighead', '🎃', 'Big Heads', 'Huge heads, easy headshots'],
];

const ACTIONS = [
  ['cookies', '🍪', '+10,000 Cookies'],
  ['weapons', '🌌', 'Aurora Ray + Rifle'],
  ['levels', '⭐', 'Max Weapon Levels'],
  ['perks', '🥤', 'Every Perk'],
  ['doors', '🚪', 'Open Every Door + Power'],
  ['quest', '🔔', 'Next Quest Step'],
  ['chron', '📖', 'Find Every Chronicle'],
  ['heal', '❤️', 'Refill Health, Armour & Ammo'],
  ['gift', '🎀', "Open a Santa's Gift"],
  ['sugar', '🍬', 'Sugar Rush'],
  ['naughty', '📜', 'Naughty List (insta-kill)'],
  ['killall', '💥', 'Kill All Enemies'],
  ['next', '⏭️', 'Skip to Next Wave'],
  ['yeti', '🦍', 'Summon The Abominable'],
  ['krampus', '👹', 'Summon Krampus'],
];

const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'KeyB', 'KeyA'];
const WORD = ['KeyH', 'KeyO', 'KeyH', 'KeyO', 'KeyH', 'KeyO'];

export class Cheats {
  constructor(game, input) {
    this.game = game; this.input = input;
    this.on = {};
    this.open = false;
    this.keys = [];
    this.build();
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && t.id !== 'ch-wave') return;
      if (this.open) {
        if (e.code === 'Escape') { e.preventDefault(); this.close(); }
        return;
      }
      this.keys.push(e.code);
      if (this.keys.length > 10) this.keys.shift();
      const ends = (seq) => seq.every((k, i) => this.keys[this.keys.length - seq.length + i] === k);
      if (ends(KONAMI) || ends(WORD)) { this.keys = []; this.show(); }
    });
  }

  get any() { return Object.values(this.on).some(Boolean); }
  get inRun() { const g = this.game; return g.state === 'playing' && !g.mp; }

  build() {
    $('ch-toggles').innerHTML = TOGGLES.map(([k, icon, name, desc]) =>
      `<button class="ch-tog" data-k="${k}"><span class="ci">${icon}</span><span class="cn">${name}<small>${desc}</small></span><i class="sw"></i></button>`).join('');
    $('ch-actions').innerHTML = ACTIONS.map(([k, icon, name]) =>
      `<button class="ch-act" data-a="${k}"><span class="ci">${icon}</span>${name}</button>`).join('');
    $('ch-toggles').addEventListener('click', (e) => {
      const b = e.target.closest('.ch-tog');
      if (!b || this.game.mp) return;
      const k = b.dataset.k;
      this.on[k] = !this.on[k];
      audio.play(this.on[k] ? 'buy' : 'ui');
      this.render();
    });
    $('ch-actions').addEventListener('click', (e) => {
      const b = e.target.closest('.ch-act');
      if (!b || b.disabled) return;
      this.act(b.dataset.a);
    });
    $('ch-wave-go').addEventListener('click', () => this.jumpTo(+$('ch-wave').value));
    $('ch-wave').addEventListener('keydown', (e) => { if (e.code === 'Enter') this.jumpTo(+$('ch-wave').value); });
    $('ch-off').addEventListener('click', () => { this.on = {}; audio.play('ui'); this.render(); });
    $('ch-close').addEventListener('click', () => this.close());
  }

  render() {
    const online = !!this.game.mp, run = this.inRun;
    document.querySelectorAll('.ch-tog').forEach((b) => { b.classList.toggle('on', !!this.on[b.dataset.k]); b.disabled = online; });
    document.querySelectorAll('.ch-act').forEach((b) => { b.disabled = !run; });
    $('ch-wave').disabled = $('ch-wave-go').disabled = !run;
    $('ch-note').textContent = online
      ? 'Cheats are switched off in online games. Ho ho no!'
      : run ? 'Cheated runs don\'t save a best score.'
        : 'Toggles carry into your next solo run. Start a run to use the buttons.';
  }

  show() {
    const g = this.game;
    if (this.open) return;
    // don't fight a gift choice for the screen
    if (g.gifts.open) return;
    this.open = true;
    this.fromPause = !$('pause').classList.contains('hidden');
    $('pause').classList.add('hidden');
    // solo runs freeze while the menu is up
    if (g.state === 'playing' && !g.mp) g.paused = true;
    this.render();
    $('cheats').classList.remove('hidden');
    this.input.unlock();
    audio.play('powerup');
  }

  close(relock = true) {
    if (!this.open) return;
    this.open = false;
    $('cheats').classList.add('hidden');
    audio.play('ui');
    const g = this.game;
    if (g.state === 'playing' && relock) {
      if (this.fromPause && !g.mp) { $('pause').classList.remove('hidden'); g.paused = true; }
      else this.input.lock();
    }
  }

  // called every frame of a run
  update() {
    const g = this.game;
    if (g.mp) return;
    if (this.any) g.cheated = true;
    if (this.on.freeze) for (const e of g.enemies.list) if (!e.dead) e.frozenT = Math.max(e.frozenT, 0.25);
  }

  act(a) {
    const g = this.game, P = g.player, A = g.arsenal;
    if (!this.inRun) return;
    g.cheated = true;
    let msg = '';
    switch (a) {
      case 'cookies': g.cookies += 10000; msg = '+10,000 cookies'; break;
      case 'weapons': {
        // you can only carry two (three with Third Stocking), so hand over the two best
        const keep = [...A.owned].filter((id) => id !== 'rifle' && id !== 'aurora' && id !== 'pistol').slice(0, Math.max(0, A.limit - 2));
        for (const id of A.owned) if (!keep.includes(id)) A.drop(id);
        A.owned = new Set(['rifle', 'aurora', ...keep]); A.tempPistol = false;
        for (const id of ['rifle', 'aurora']) A.ammo[id] = { mag: A.magSize(id), reserve: A.maxReserve(id) };
        A.pending = null; A.equip('aurora');
        msg = 'Aurora Ray and Nutcracker Rifle'; break;
      }
      case 'perks': for (const k of PERK_KEYS) g.perks.give(k); msg = 'Every perk'; break;
      case 'doors':
        for (const d of DOORS) g.map.openDoor(d.id, null, true);
        g.map.setPower(true, null);
        msg = 'Every area open, power on'; break;
      case 'levels': for (const id of WEAPON_ORDER) while (A.level[id] < MAX_WLEVEL) A.levelUp(id); msg = 'All weapons at level 5'; break;
      case 'heal':
        P.hp = P.maxHp; P.armor = P.maxArmor;
        for (const id of A.owned) { A.ammo[id].mag = A.magSize(id); A.refill(id, 1); }
        A.grenades = A.maxGrenades;
        msg = 'Topped up'; break;
      case 'gift': if (!g.gifts.available.length) { msg = 'You already have every gift'; break; } this.close(false); g.gifts.show(); return;
      case 'sugar': case 'naughty': this.close(); g.activatePower(a); return;
      case 'quest': msg = this.questStep(); break;
      case 'chron': g.chronicles.findAll(); msg = 'Every Chronicle read'; break;
      case 'killall': msg = `${this.killAll()} enemies flattened`; break;
      case 'next': {
        const W = g.waves;
        if (W.active) { W.queue = []; W.bossQueue = []; this.killAll(); msg = 'Wave skipped'; } else { W.inter = 0.01; msg = 'Here they come'; }
        break;
      }
      case 'yeti': case 'krampus': this.summon(a); msg = 'A boss approaches…'; break;
    }
    audio.play('buy');
    if (msg) g.hud.toast(`🎅 ${msg}`, 'power', '#ffd060');
  }

  // jump the "Silent Night" quest forward one step
  questStep() {
    const g = this.game, q = g.quest, s = q.s, me = q.me();
    if (!g.map.powered) g.map.setPower(true, null);
    switch (s.st) {
      case 0: q.act('letter', 0, me); return 'Quest started';
      case 1:
        if (!(s.f & 8)) q.act('shoot', 0, me);
        if (!(s.f & 16)) q.act('ice', 0, me);
        q.act('bell', 0, me); q.act('bell', 1, me); q.act('oven', 0, me);
        while (q.s.st === 1 && q.carried() > 0) q.act('hang', 0, me);
        return 'Bells found and hung';
      case 2: q.commit({ ...s, souls: [s.need, s.need, s.need], st: 3 }); return 'Lanterns filled';
      case 3: if (s.forge < 0) q.act('forge', 0, me); q.commit({ ...q.s, forge: 0 }); q.act('take', 0, me); return 'You have the Frozen Star';
      case 4: if (!q.s.car) q.act('grab', 0, me); q.act('place', 0, me); return 'Star placed: here it comes';
      case 5: { const b = q.boss(); if (q.s.sh) { q.commit({ ...q.s, sh: 0, cr: 0 }); return 'Shield broken'; } if (b) { b.hurt(b.maxHp * 0.34, { point: b.center.clone(), weapon: 'cheat', raw: true }); return 'Ouch'; } return 'Wait for the Wraith…'; }
      default: return 'Quest already complete';
    }
  }

  killAll() {
    let n = 0;
    for (const e of [...this.game.enemies.list]) {
      if (e.dead) continue;
      e.hurt(1e9, { point: e.center.clone(), weapon: 'cheat', raw: true });
      n++;
    }
    return n;
  }

  summon(key) {
    const g = this.game, W = g.waves;
    if (!W.p) W.p = W.params(Math.max(1, W.wave));
    const at = g.map.groundSpawn();
    g.fx.puff(at.clone().setY(0.8), 0xffffff, 24, 2.5, 1.4);
    const e = W.spawn(key, at, { hpMul: W.diff.hp / W.p.hpMul });
    W.bosses.push(e);
    g.hud.bossBar(e);
    audio.play(e.T.voice, { vol: 1.6 });
  }

  jumpTo(n) {
    const g = this.game, W = g.waves;
    if (!this.inRun || !(n >= 1)) return;
    n = Math.min(99, Math.floor(n));
    g.cheated = true;
    W.queue = []; W.bossQueue = [];
    this.killAll();
    // the kills above may have ended the current wave: start the chosen one after a short break
    W.wave = n - 1;
    W.active = false;
    W.startIntermission(2);
    g.hud.toast(`🎅 Warping to wave ${n}`, 'power', '#ffd060');
    audio.play('buy');
    this.close();
  }
}
