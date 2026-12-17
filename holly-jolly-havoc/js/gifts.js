// Santa's Gifts: after every boss wave the player picks one of three
// permanent perks for the rest of the run. Each gift can only be taken once.
import { audio } from './audio.js';

const $ = (id) => document.getElementById(id);

export const GIFTS = {
  pact: { name: "Krampus's Pact", icon: '😈', desc: '+30% damage with everything, but 20 less max health.' },
  giant: { name: 'Giant Slayer', icon: '🗡️', desc: '+40% damage against elites and bosses.' },
  frost: { name: 'Jack Frost', icon: '🥶', desc: 'Chilled or frozen foes take +35% damage from every source.' },
  boom: { name: 'Exploding Ornaments', icon: '💥', desc: 'One kill in five bursts in a festive explosion that hurts nearby foes.' },
  jingle: { name: 'Jingle Shells', icon: '🔔', desc: 'Headshot kills put 2 rounds straight back in your magazine.' },
  keeper: { name: 'Merry Momentum', icon: '🎵', desc: 'Combos last 5 seconds instead of 3, and build higher for more score and cookies.' },
  scrooge: { name: "Scrooge's Savings", icon: '💰', desc: 'Each wave starts with 10% interest on your unspent cookies (up to 2,000).' },
  lucky: { name: 'Lucky Star', icon: '⭐', desc: 'Power-ups drop twice as often, up to 6 a wave.' },
  miracle: { name: 'Christmas Miracle', icon: '✨', desc: 'Once per wave, a hit that would finish you leaves you on 1 health instead.' },
  tinsel: { name: 'Tinsel Armour', icon: '🎗️', desc: '+50 max armour, armour soaks 80% of hits, and each wave starts with 25 armour.' },
  cocoa: { name: 'Bottomless Mug', icon: '☕', desc: 'Health comes back twice as fast and starts sooner after a hit.' },
  sleigh: { name: 'Sleigh Bells', icon: '🛷', desc: 'Dash recharges twice as fast, and every kill knocks another 0.5s off.' },
  stocking: { name: 'Full Stocking', icon: '🧦', desc: 'Clearing a wave refills your bauble bombs, and they hit 40% harder.' },
};

export const giftWave = (n) => n % 5 === 0;

export class Gifts {
  constructor(game) {
    this.game = game;
    this.owned = new Set();
    this.offer = [];
    this.open = false;
    this.pendingT = 0;
    addEventListener('keydown', (e) => {
      if (!this.open || e.repeat) return;
      const i = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
      if (i >= 0 && this.offer[i]) this.pick(this.offer[i]);
    });
  }
  has(id) { return this.owned.has(id); }
  close() { this.offer = []; this.open = false; this.pendingT = 0; $('gift').classList.add('hidden'); }
  reset() { this.owned.clear(); this.close(); }
  get available() { return Object.keys(GIFTS).filter((k) => !this.owned.has(k)); }

  // called on wave clear; the choice pops up shortly after the "wave cleared" banner
  queue() { if (this.available.length) this.pendingT = 1.6; }

  update(dt) {
    if (this.pendingT > 0) {
      this.pendingT -= dt;
      if (this.pendingT <= 0) this.show();
    }
  }

  show() {
    const g = this.game;
    if (g.state !== 'playing') return;
    const pool = this.available;
    for (let i = pool.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [pool[i], pool[j]] = [pool[j], pool[i]]; }
    this.offer = pool.slice(0, 3);
    const box = $('gift-cards');
    box.innerHTML = '';
    this.offer.forEach((id, i) => {
      const G = GIFTS[id];
      const b = document.createElement('button');
      b.className = 'gift-card';
      b.style.animationDelay = i * 0.08 + 's';
      b.innerHTML = `<div class="gc-icon">${G.icon}</div><div class="gc-name">${G.name}</div><div class="gc-desc">${G.desc}</div><kbd>${i + 1}</kbd>`;
      b.addEventListener('click', () => this.pick(id));
      box.appendChild(b);
    });
    $('gift-wave').textContent = g.waves.wave;
    this.open = true;
    $('gift').classList.remove('hidden');
    g.input.unlock();
    audio.play('powerup');
  }

  pick(id) {
    const g = this.game;
    if (!this.open) return;
    this.open = false;
    this.owned.add(id);
    $('gift').classList.add('hidden');
    this.apply(id);
    audio.play('buy');
    g.hud.toast(`${GIFTS[id].icon} ${GIFTS[id].name}`, 'power', '#ffd060');
    g.input.lock();
  }

  apply(id) {
    const g = this.game, P = g.player;
    if (id === 'pact') g.recalcMaxHp();
    if (id === 'tinsel') { P.maxArmor = 150; P.armor = Math.min(P.maxArmor, P.armor + 25); }
    if (id === 'stocking') g.arsenal.grenades = g.arsenal.maxGrenades;
  }

  // list for the pause screen / game over
  summary() { return [...this.owned].map((k) => `${GIFTS[k].icon} ${GIFTS[k].name}`).join(' · '); }
}
