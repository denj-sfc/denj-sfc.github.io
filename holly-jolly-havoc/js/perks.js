// Perk machines: festive drinks bought from vending machines around the village.
// Up to four at once; all of them are lost when you go down.
import { audio } from './audio.js';

export const PERK_LIMIT = 4;
export const SOLO_COMEBACKS = 3;

export const PERKS = {
  cocoa: { name: 'Cocoa Comeback', icon: '☕', color: 0x9a5a2a, cost: 500, mpCost: 1500, power: false, desc: 'Get yourself back up when downed', mpDesc: 'Revive teammates twice as fast' },
  eggnog: { name: 'Hearty Eggnog', icon: '🥛', color: 0xf0dca0, cost: 2500, power: true, desc: '+100 max health' },
  pep: { name: 'Peppermint Pep', icon: '🍬', color: 0x2fc06a, cost: 3000, power: true, desc: 'Reload twice as fast' },
  fizz: { name: 'Sugarplum Fizz', icon: '🍇', color: 0x9a40e0, cost: 2000, power: true, desc: '33% faster fire rate, +20% damage' },
  rootbeer: { name: 'Reindeer Root Beer', icon: '🦌', color: 0xc06a2a, cost: 2000, power: true, desc: '+15% move speed, dash recharges 40% faster' },
  stocking: { name: 'Third Stocking', icon: '🧦', color: 0xd02a3a, cost: 4000, power: true, desc: 'Carry a third weapon' },
  kick: { name: 'Krampus Kick', icon: '🔥', color: 0xff5a20, cost: 2500, power: true, desc: 'Immune to your own blasts; slides into enemies explode' },
  mulled: { name: 'Mulled Cider', icon: '🍎', color: 0xc8401a, cost: 2000, power: true, desc: 'Health starts coming back sooner, twice as fast' },
  steady: { name: 'Snow Globe Steady', icon: '🔮', color: 0x58b8f0, cost: 2500, power: true, desc: '35% less recoil and spread, faster aiming' },
  tally: { name: 'Tinsel Tally', icon: '🎀', color: 0xe0b030, cost: 2500, power: true, desc: '+25% cookies from every hit and kill' },
  topper: { name: 'Star Topper', icon: '⭐', color: 0xf0e050, cost: 3000, power: true, desc: 'Headshots deal 50% more damage' },
};
export const PERK_KEYS = Object.keys(PERKS);

export class Perks {
  constructor(game) { this.game = game; this.owned = new Set(); this.comebacks = 0; }
  reset() { this.owned.clear(); this.comebacks = 0; this.blessed = false; this.game.recalcMaxHp(); }
  has(k) { return this.owned.has(k); }
  get full() { return this.owned.size >= PERK_LIMIT; }
  cost(k) { const P = PERKS[k]; return this.game.mp && P.mpCost ? P.mpCost : P.cost; }
  desc(k) { const P = PERKS[k]; return this.game.mp && P.mpDesc ? P.mpDesc : P.desc; }
  // solo: Cocoa Comeback can only be bought a few times a game
  soldOut(k) { return k === 'cocoa' && !this.game.mp && this.comebacks >= SOLO_COMEBACKS; }

  give(k) {
    const g = this.game;
    if (this.owned.has(k)) return;
    this.owned.add(k);
    if (k === 'cocoa' && !g.mp) this.comebacks++;
    if (k === 'eggnog') { g.recalcMaxHp(); g.player.heal(100); }
    g.hud.toast(`${PERKS[k].icon} ${PERKS[k].name}`, 'power', '#' + PERKS[k].color.toString(16).padStart(6, '0'));
    audio.play('drink');
  }
  // going down costs every perk
  loseAll() {
    const g = this.game;
    if (!this.owned.size || this.blessed) return;   // Santa's Blessing (the quest reward) keeps them
    const hadStocking = this.owned.has('stocking');
    this.owned.clear();
    g.recalcMaxHp();
    if (hadStocking) g.arsenal.trimToLimit();
  }
}
