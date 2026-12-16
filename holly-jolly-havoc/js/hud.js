// Heads-up display: DOM-driven overlay plus a canvas minimap.
import { WEAPONS, WEAPON_ORDER } from './weapons.js';
import { POWERS } from './pickups.js';
import { ARENA } from './world.js';

const $ = (id) => document.getElementById(id);
const ENEMY_COLORS = { frostling: '#ffffff', ginger: '#d08040', lobber: '#80c8ff', mimic: '#ff4060', nutcracker: '#ff2030', reindeer: '#c08850', yeti: '#a0f0ff', krampus: '#ff2020' };
const PICKUP_COLORS = { health: '#ff5a6a', ammo: '#ffd060', armor: '#60ff90', grenade: '#60ff90', power: '#ff60ff' };

export class Hud {
  constructor(game) {
    this.game = game;
    this.el = {};
    for (const id of ['hud', 'h-score', 'h-cookies', 'combo', 'h-combo', 'h-combo-fill', 'h-wave', 'h-left', 'boss', 'boss-name', 'boss-fill', 'h-hp', 'h-hp-fill', 'h-armor', 'h-armor-fill', 'h-gren', 'ab-dash-cd', 'slots', 'h-wname', 'h-mag', 'h-res', 'h-reload', 'banner', 'banner-title', 'banner-sub', 'toasts', 'intermission', 'i-wave', 'i-time', 'killfeed', 'crosshair', 'hitmarker', 'frost', 'hurt', 'pickup-flash', 'splats', 'scope', 'dir-layer', 'powers', 'fps', 'minimap']) this.el[id] = $(id);
    this.mm = this.el.minimap.getContext('2d');
    this.hitT = 0; this.hurtK = 0; this.bannerT = 0; this.boss = null;
    this.dirs = [];
    this.slotEls = WEAPON_ORDER.map((id, i) => {
      const d = document.createElement('div');
      d.className = 'slot'; d.textContent = i + 1;
      d.title = WEAPONS[id].name;
      this.el.slots.appendChild(d);
      return d;
    });
    this.last = {};
    this.fpsAcc = 0; this.fpsN = 0; this.fpsT = 0;
  }

  show(v) { this.el.hud.classList.toggle('hidden', !v); }
  set(key, val, fn) { if (this.last[key] !== val) { this.last[key] = val; fn(val); } }

  reset() {
    this.last = {};
    this.boss = null;
    this.el.boss.classList.add('hidden');
    this.el.killfeed.innerHTML = '';
    this.el.toasts.innerHTML = '';
    this.el.splats.innerHTML = '';
    this.el['dir-layer'].innerHTML = '';
    this.dirs = [];
    this.el.banner.classList.remove('show');
    this.hurtK = 0;
  }

  update(dt) {
    const g = this.game, P = g.player, A = g.arsenal, w = A.def, a = A.ammo[A.cur];
    this.set('score', g.score, (v) => { this.el['h-score'].textContent = v.toLocaleString(); });
    this.set('cookies', g.cookies, (v) => { this.el['h-cookies'].textContent = v.toLocaleString(); });
    this.set('wave', g.waves.wave, (v) => { this.el['h-wave'].textContent = Math.max(1, v); });
    const left = g.waves.active ? `${g.waves.remaining} enemies left` : '';
    this.set('left', left, (v) => { this.el['h-left'].textContent = v; });
    const hp = Math.ceil(P.hp);
    this.set('hp', hp + '/' + P.maxHp, () => {
      this.el['h-hp'].textContent = hp;
      this.el['h-hp-fill'].style.width = (P.hp / P.maxHp) * 100 + '%';
      this.el['h-hp-fill'].parentElement.classList.toggle('low', P.hp < P.maxHp * 0.3);
    });
    const ar = Math.ceil(P.armor);
    this.set('armor', ar, () => { this.el['h-armor'].textContent = ar; this.el['h-armor-fill'].style.width = (P.armor / P.maxArmor) * 100 + '%'; });
    this.set('gren', A.grenades, (v) => { this.el['h-gren'].textContent = v; });
    this.el['ab-dash-cd'].style.width = Math.max(0, P.dashCd / P.dashMax) * 100 + '%';
    this.set('wname', w.name + w.level, () => { this.el['h-wname'].innerHTML = w.name + (w.level > 1 ? ` <span class="lv">Lv ${w.level}</span>` : ''); });
    this.set('mag', a.mag, (v) => { this.el['h-mag'].textContent = v; this.el['h-mag'].parentElement.classList.toggle('empty', v === 0); });
    this.set('res', a.reserve, (v) => { this.el['h-res'].textContent = '/ ' + (v === Infinity ? '∞' : v); });
    const needReload = a.mag <= Math.ceil(A.magSize(A.cur) * 0.25) && a.reserve > 0 && !A.reloading;
    this.set('reloadHint', needReload, (v) => this.el['h-reload'].classList.toggle('hidden', !v));
    const slotKey = WEAPON_ORDER.map((id) => (A.owned.has(id) ? 1 : 0) + (id === A.cur ? 2 : 0)).join('');
    this.set('slots', slotKey, () => {
      WEAPON_ORDER.forEach((id, i) => {
        const s = this.slotEls[i];
        s.className = 'slot ' + (A.owned.has(id) ? 'owned' : 'locked') + (id === A.cur ? ' cur' : '');
      });
    });
    // combo
    const showCombo = g.combo >= 2;
    this.set('comboShow', showCombo, (v) => this.el.combo.classList.toggle('hidden', !v));
    this.set('combo', g.combo, (v) => { this.el['h-combo'].textContent = `x${g.comboMul().toFixed(1)} combo (${v})`; this.el.combo.classList.remove('pop'); void this.el.combo.offsetWidth; this.el.combo.classList.add('pop'); });
    if (showCombo) this.el['h-combo-fill'].style.width = Math.max(0, g.comboT / g.comboTime()) * 100 + '%';
    // crosshair spread
    const spread = Math.max(w.spread, 0.004) * (1 - A.ads * 0.7) + A.bloom + Math.min(1, Math.hypot(P.vel.x, P.vel.z) / 7) * w.moveSpread + (P.onGround ? 0 : 0.03);
    const gap = 5 + spread * (window.innerHeight / (2 * Math.tan((g.camera.fov * Math.PI) / 360)));
    const ch = this.el.crosshair.children;
    ch[0].style.top = -(gap + 9) + 'px'; ch[1].style.top = gap + 'px'; ch[2].style.left = -(gap + 9) + 'px'; ch[3].style.left = gap + 'px';
    const scoped = w.scope && A.ads > 0.85;
    this.el.crosshair.style.opacity = A.ads > 0.6 && w.id !== 'bauble' ? (scoped ? 0 : 0.35) : 1;
    this.set('scope', scoped, (v) => this.el.scope.classList.toggle('hidden', !v));
    // hitmarker
    if (this.hitT > 0) { this.hitT -= dt; this.el.hitmarker.style.opacity = Math.min(1, this.hitT * 6); }
    // hurt + frost
    this.hurtK = Math.max(0, this.hurtK - dt * 2.5);
    this.el.hurt.style.opacity = this.hurtK;
    const frost = Math.max(0, 1 - P.hp / (P.maxHp * 0.4));
    this.el.frost.style.opacity = (frost * (0.75 + Math.sin(performance.now() * 0.006) * 0.15 * frost)).toFixed(3);
    // banner
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.el.banner.classList.remove('show'); }
    // damage direction arcs
    for (let i = this.dirs.length - 1; i >= 0; i--) {
      const d = this.dirs[i];
      d.t -= dt;
      const ang = Math.atan2(d.x - P.pos.x, d.z - P.pos.z);
      const rel = -(ang - (P.yaw + Math.PI)) ;
      d.el.style.transform = `rotate(${rel}rad)`;
      d.el.style.opacity = Math.min(1, d.t);
      if (d.t <= 0) { d.el.remove(); this.dirs.splice(i, 1); }
    }
    // boss
    if (this.boss) {
      const b = this.boss;
      this.el['boss-fill'].style.width = Math.max(0, b.hp / b.maxHp) * 100 + '%';
      if (b.dead) {
        const next = g.waves.bosses.find((e) => !e.dead);
        if (next) this.bossBar(next); else { this.boss = null; this.el.boss.classList.add('hidden'); }
      }
    }
    // intermission
    const inter = !g.waves.active && g.waves.inter > 0 && g.gifts.pendingT <= 0 && !g.gifts.open;
    this.set('inter', inter, (v) => this.el.intermission.classList.toggle('hidden', !v));
    if (inter) {
      this.set('iwave', g.waves.wave + 1, (v) => {
        this.el['i-wave'].textContent = v;
        const note = g.waves.preview(v);
        $('i-note').textContent = note;
        $('i-note').classList.toggle('boss', v % 5 === 0);
      });
      this.set('itime', Math.ceil(g.waves.inter), (v) => { this.el['i-time'].textContent = v; });
    }
    // power-ups
    const pk = Object.entries(g.powers).filter(([, t]) => t > 0).map(([k, t]) => k + Math.ceil(t * 4)).join();
    this.set('powers', pk, () => {
      this.el.powers.innerHTML = Object.entries(g.powers).filter(([, t]) => t > 0).map(([k, t]) => {
        const P2 = POWERS[k], c = '#' + P2.color.toString(16).padStart(6, '0');
        return `<div class="pw" style="color:${c}">${P2.icon} ${P2.name}<small style="width:${(t / P2.time) * 100}%"></small></div>`;
      }).join('');
    });
    // fps
    if (g.settings.showFps) {
      this.fpsAcc += dt; this.fpsN++; this.fpsT -= dt;
      if (this.fpsT <= 0) { this.el.fps.textContent = `${Math.round(this.fpsN / this.fpsAcc)} fps · ${g.renderer.info.render.calls} draws`; this.fpsAcc = 0; this.fpsN = 0; this.fpsT = 0.5; }
    }
    this.set('fpsShow', !!g.settings.showFps, (v) => this.el.fps.classList.toggle('hidden', !v));
    this.drawMinimap();
  }

  drawMinimap() {
    const g = this.game, P = g.player, c = this.mm, S = 180, R = S / 2, range = 42, k = R / range;
    c.clearRect(0, 0, S, S);
    c.save();
    c.beginPath(); c.arc(R, R, R - 2, 0, Math.PI * 2); c.clip();
    c.translate(R, R);
    c.rotate(P.yaw);
    c.translate(-P.pos.x * k, -P.pos.z * k);
    // arena walls + gates
    c.strokeStyle = 'rgba(200,215,240,0.7)'; c.lineWidth = 3;
    c.strokeRect(-ARENA * k, -ARENA * k, ARENA * 2 * k, ARENA * 2 * k);
    c.fillStyle = 'rgba(120,220,255,0.9)';
    for (const gt of g.world.gates) c.fillRect(gt.pos.x * k - 4, gt.pos.z * k - 4, 8, 8);
    // landmarks
    c.fillStyle = 'rgba(80,200,120,0.6)';
    c.beginPath(); c.arc(0, 0, 3.4 * k, 0, Math.PI * 2); c.fill();
    if (g.world.pond) { c.fillStyle = 'rgba(140,210,255,0.35)'; c.beginPath(); c.arc(g.world.pond.x * k, g.world.pond.z * k, g.world.pond.r * k, 0, Math.PI * 2); c.fill(); }
    c.fillStyle = 'rgba(255,255,255,0.13)';
    for (const b of g.world.boxes) {
      if (b.playerOnly || b.noBullet || b.maxY > 20) continue;
      if (Math.abs(b.minX) > ARENA + 2 && Math.abs(b.maxX) > ARENA + 2) continue;
      c.fillRect(b.minX * k, b.minZ * k, (b.maxX - b.minX) * k, (b.maxZ - b.minZ) * k);
    }
    // pickups
    for (const p of g.pickups.list) { c.fillStyle = PICKUP_COLORS[p.kind]; c.fillRect(p.pos.x * k - 2.5, p.pos.z * k - 2.5, 5, 5); }
    // enemies
    for (const e of g.enemies.list) {
      c.fillStyle = e.elite ? '#ffd040' : ENEMY_COLORS[e.key] || '#fff';
      const r = e.T.boss ? 6 : 3;
      c.beginPath(); c.arc(e.pos.x * k, e.pos.z * k, r, 0, Math.PI * 2); c.fill();
    }
    c.restore();
    // player arrow (always pointing up)
    c.fillStyle = '#ffd84a'; c.strokeStyle = '#000'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(R, R - 8); c.lineTo(R + 6, R + 6); c.lineTo(R, R + 3); c.lineTo(R - 6, R + 6); c.closePath(); c.fill(); c.stroke();
  }

  hitmarker(kill, head) {
    this.hitT = kill ? 0.35 : 0.2;
    this.el.hitmarker.className = (kill ? 'kill ' : '') + (head ? 'head' : '');
  }
  hurtFlash(k) { this.hurtK = Math.min(1, this.hurtK + 0.3 + k); }
  damageFrom(pos) {
    if (this.dirs.length > 6) return;
    const el = document.createElement('div');
    el.className = 'dirhit';
    this.el['dir-layer'].appendChild(el);
    this.dirs.push({ el, x: pos.x, z: pos.z, t: 1.2 });
  }
  pickupFlash(color) {
    const f = this.el['pickup-flash'];
    f.style.transition = 'none'; f.style.background = `radial-gradient(ellipse at center, transparent 50%, ${color} 140%)`; f.style.opacity = 0.8;
    requestAnimationFrame(() => { f.style.transition = 'opacity 0.5s'; f.style.opacity = 0; });
  }
  snowSplat() {
    const s = document.createElement('div');
    s.className = 'splat';
    s.style.left = 10 + Math.random() * 70 + '%'; s.style.top = 10 + Math.random() * 60 + '%';
    s.style.transform = `translate(-50%,-50%) rotate(${Math.random() * 360}deg) scale(${0.8 + Math.random() * 0.6})`;
    this.el.splats.appendChild(s);
    setTimeout(() => { s.style.opacity = 0; s.style.transform += ' translateY(60px)'; }, 900);
    setTimeout(() => s.remove(), 2600);
  }
  banner(title, sub = '', dur = 2.5, boss = false) {
    this.el['banner-title'].textContent = title;
    this.el['banner-sub'].textContent = sub;
    this.el.banner.classList.toggle('boss', boss);
    this.el.banner.classList.add('show');
    this.bannerT = dur;
  }
  toast(text, kind = '', color = null) {
    const t = document.createElement('div');
    t.className = 'toast ' + kind;
    t.textContent = text;
    if (color) t.style.color = color;
    this.el.toasts.appendChild(t);
    while (this.el.toasts.children.length > 4) this.el.toasts.firstChild.remove();
    setTimeout(() => { t.style.opacity = 0; }, 1600);
    setTimeout(() => t.remove(), 2200);
  }
  killfeed(html) {
    const k = document.createElement('div');
    k.className = 'kf'; k.innerHTML = html;
    this.el.killfeed.prepend(k);
    while (this.el.killfeed.children.length > 5) this.el.killfeed.lastChild.remove();
    setTimeout(() => { k.style.opacity = 0; }, 3500);
    setTimeout(() => k.remove(), 4100);
  }
  bossBar(e) {
    this.boss = e;
    this.el['boss-name'].textContent = e.T.name;
    this.el.boss.classList.remove('hidden');
  }
  dashUsed() {}
}
