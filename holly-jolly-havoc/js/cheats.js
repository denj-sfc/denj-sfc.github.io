// Santa's Secret Workshop: a hidden cheat menu for solo runs.
// Open it by typing "hohoho" (any time, even mid-game) or the Konami code
// (↑ ↑ ↓ ↓ ← → ← → B A). Cheated runs don't save a best score, and cheats
// are switched off in online games.
import { WEAPON_ORDER, MAX_WLEVEL } from './weapons.js';
import { UPGRADES } from './shop.js';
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
  ['weapons', '🎁', 'All Weapons'],
  ['levels', '⭐', 'Max Weapon Levels'],
  ['upgrades', '🔧', 'Max Workshop Upgrades'],
  ['heal', '❤️', 'Refill Health, Armour & Ammo'],
  ['gift', '🎀', "Open a Santa's Gift"],
  ['sugar', '🍬', 'Sugar Rush'],
  ['naughty', '📜', 'Naughty List (2× dmg)'],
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
    // don't fight the workshop or a gift choice for the screen
    if (g.shopOpen) { g.shopOpen = false; $('shop').classList.add('hidden'); }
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
        const cur = A.cur;
        for (const id of WEAPON_ORDER) if (!A.owned.has(id)) { A.owned.add(id); A.ammo[id] = { mag: A.magSize(id), reserve: A.maxReserve(id) }; }
        A.equip(cur === 'pistol' ? 'icicle' : cur);
        msg = 'Every weapon unlocked'; break;
      }
      case 'levels': for (const id of WEAPON_ORDER) while (A.level[id] < MAX_WLEVEL) A.levelUp(id); msg = 'All weapons at level 5'; break;
      case 'upgrades': for (const u of UPGRADES) while (g.up[u.id] < u.costs.length) g.applyUpgrade(u.id); msg = 'Workshop maxed out'; break;
      case 'heal':
        P.hp = P.maxHp; P.armor = P.maxArmor;
        for (const id of A.owned) { A.ammo[id].mag = A.magSize(id); A.refill(id, 1); }
        A.grenades = A.maxGrenades;
        msg = 'Topped up'; break;
      case 'gift': if (!g.gifts.available.length) { msg = 'You already have every gift'; break; } this.close(false); g.gifts.show(); return;
      case 'sugar': case 'naughty': this.close(); g.activatePower(a); return;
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
    const e = W.spawn(key, W.pickSpawn(), { hpMul: W.diff.hp / W.p.hpMul });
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
