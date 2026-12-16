// Santa's Workshop: spend cookies between waves.
import { WEAPONS, WEAPON_ORDER, WEAPON_LEVELS, MAX_WLEVEL } from './weapons.js';
import { audio } from './audio.js';

const $ = (id) => document.getElementById(id);
const ICON = { pistol: '🍬', flurry: '❄️', bauble: '🔴', candle: '🎆', icicle: '🧊' };
const AMMO_PRICE = { flurry: 120, bauble: 150, candle: 260, icicle: 260 };

export const UPGRADES = [
  { id: 'dmg', name: 'Sharpened Candy', icon: '🍭', desc: '+15% damage with every weapon', costs: [400, 650, 950, 1300, 1800] },
  { id: 'hp', name: 'Fruitcake Fortitude', icon: '🎂', desc: '+25 max health (and heals 25)', costs: [350, 600, 900, 1300] },
  { id: 'reload', name: 'Nimble Elves', icon: '🧝', desc: '12% faster reloads', costs: [300, 500, 750, 1050] },
  { id: 'speed', name: 'Reindeer Legs', icon: '🦌', desc: '+7% movement speed', costs: [300, 550, 850] },
  { id: 'mag', name: 'Deep Stockings', icon: '🧦', desc: '+25% magazine and ammo capacity', costs: [450, 800, 1200] },
  { id: 'vamp', name: 'Candy Vampire', icon: '🧛', desc: 'Heal 3 health per kill', costs: [600, 1100] },
  { id: 'magnet', name: 'Cookie Magnet', icon: '🧲', desc: 'Wider pickup range, +10% cookies', costs: [250, 500] },
  { id: 'belt', name: 'Bauble Belt', icon: '🎒', desc: 'Carry 2 more bauble bombs', costs: [500] },
];

export class Shop {
  constructor(game) {
    this.game = game;
    this.tab = 'weapons';
    this.grid = $('shop-grid');
    document.querySelectorAll('.shop-tabs .tab').forEach((t) => t.addEventListener('click', () => {
      this.tab = t.dataset.tab;
      document.querySelectorAll('.shop-tabs .tab').forEach((x) => x.classList.toggle('active', x === t));
      audio.play('ui');
      this.render();
    }));
  }

  items() {
    const g = this.game, A = g.arsenal, P = g.player, up = g.up;
    const list = [];
    if (this.tab === 'weapons') {
      for (const id of WEAPON_ORDER) {
        const w = WEAPONS[id];
        if (!A.owned.has(id)) {
          list.push({ key: 'w_' + id, icon: ICON[id], name: w.name, desc: w.desc, price: w.price, buy: () => A.give(id) });
          continue;
        }
        // weapon level
        const L = WEAPON_LEVELS[id], lvl = A.level[id];
        if (lvl < MAX_WLEVEL) {
          const step = L.steps[lvl - 1];
          list.push({ key: 'l_' + id, icon: ICON[id], name: `${w.name} Lv ${lvl + 1}`, desc: `+${Math.round((L.grow - 1) * 100)}% damage, ${step.text.charAt(0).toLowerCase() + step.text.slice(1)}`, price: L.costs[lvl - 1], pips: [lvl, MAX_WLEVEL], sig: step.sig, buy: () => A.levelUp(id) });
        } else list.push({ key: 'l_' + id, icon: ICON[id], name: `${w.name} Lv ${lvl}`, desc: L.steps[MAX_WLEVEL - 2].text, done: true, doneText: 'Maxed', pips: [lvl, MAX_WLEVEL] });
        if (id !== 'pistol') {
          const a = A.ammo[id], full = a.reserve >= A.maxReserve(id);
          list.push({ key: 'a_' + id, icon: '📦', name: `${w.name} ammo`, desc: `Refill reserve (${a.reserve}/${A.maxReserve(id)})`, price: AMMO_PRICE[id], done: full, doneText: 'Full', buy: () => A.refill(id, 1) });
        }
      }
    } else if (this.tab === 'supplies') {
      list.push({ key: 'cocoa', icon: '☕', name: 'Hot Cocoa', desc: `Restore all health (${Math.ceil(P.hp)}/${P.maxHp})`, price: 150, done: P.hp >= P.maxHp, doneText: 'Full', buy: () => { P.hp = P.maxHp; } });
      list.push({ key: 'sweater', icon: '🧶', name: 'Ugly Sweater', desc: `+50 armour, absorbs 60% of damage (${Math.ceil(P.armor)}/${P.maxArmor})`, price: 250, done: P.armor >= P.maxArmor, doneText: 'Full', buy: () => { P.armor = Math.min(P.maxArmor, P.armor + 50); } });
      list.push({ key: 'bombs', icon: '🔴', name: 'Bauble Bombs ×2', desc: `Explosive ornaments (${A.grenades}/${A.maxGrenades})`, price: 200, done: A.grenades >= A.maxGrenades, doneText: 'Full', buy: () => { A.grenades = Math.min(A.maxGrenades, A.grenades + 2); } });
      const owned = [...A.owned].filter((id) => id !== 'pistol');
      const need = owned.some((id) => A.ammo[id].reserve < A.maxReserve(id));
      list.push({ key: 'resupply', icon: '🎁', name: 'Full Resupply', desc: 'Refill ammo for every weapon you own', price: 80 + owned.length * 70, done: !need, doneText: owned.length ? 'Full' : 'No weapons', buy: () => A.refillAll(1) });
    } else {
      for (const u of UPGRADES) {
        const lvl = up[u.id], max = u.costs.length;
        list.push({ key: 'u_' + u.id, icon: u.icon, name: u.name, desc: u.desc, price: u.costs[lvl] ?? 0, done: lvl >= max, doneText: 'Maxed', pips: [lvl, max], buy: () => g.applyUpgrade(u.id) });
      }
    }
    return list;
  }

  render(flashKey = null) {
    const g = this.game;
    $('shop-cookies').textContent = g.cookies.toLocaleString();
    document.querySelector('.shop-foot .muted').textContent = g.mp ? "Online, the countdown keeps running while you shop." : 'The countdown is paused while the workshop is open.';
    $('shop-go').firstChild.textContent = g.mp ? 'Vote to start ' : 'Start wave now ';
    const nxt = g.waves.preview();
    $('shop-next').textContent = `Next: wave ${g.waves.wave + 1}${nxt ? ' · ' + nxt : ''}`;
    this.grid.innerHTML = '';
    for (const it of this.items()) {
      const b = document.createElement('button');
      const poor = !it.done && g.cookies < it.price;
      b.className = 'item' + (it.done ? ' done' : '') + (poor ? ' poor' : '') + (it.sig ? ' sig' : '') + (flashKey === it.key ? ' bought' : '');
      const pips = it.pips ? `<div class="pips">${Array.from({ length: it.pips[1] }, (_, i) => `<i class="${i < it.pips[0] ? 'on' : ''}"></i>`).join('')}</div>` : '';
      b.innerHTML = `<div class="it-top"><span class="it-name">${it.name}</span><span class="it-icon">${it.icon}</span></div><div class="it-desc">${it.desc}</div>${pips}<div class="it-price">${it.done ? it.doneText : '🍪 ' + it.price.toLocaleString()}</div>`;
      b.addEventListener('click', () => {
        if (it.done) return;
        if (g.cookies < it.price) { audio.play('deny'); b.animate([{ transform: 'translateX(-5px)' }, { transform: 'translateX(5px)' }, { transform: 'none' }], { duration: 160 }); return; }
        g.cookies -= it.price;
        it.buy();
        audio.play('buy');
        this.render(it.key);
      });
      this.grid.appendChild(b);
    }
  }
}
