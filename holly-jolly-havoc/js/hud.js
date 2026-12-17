// Heads-up display: DOM-driven overlay plus a canvas minimap.
import { WEAPONS, WEAPON_ORDER } from './weapons.js';
import { POWERS } from './pickups.js';
import { BOUNDS } from './layout.js';
import { PERKS } from './perks.js';
import { TEAM_COLORS } from './remote.js';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hex = (c) => '#' + c.toString(16).padStart(6, '0');

const $ = (id) => document.getElementById(id);
const ENEMY_COLORS = { frostling: '#ffffff', ginger: '#d08040', lobber: '#80c8ff', mimic: '#ff4060', nutcracker: '#ff2030', reindeer: '#c08850', yeti: '#a0f0ff', krampus: '#ff2020', wraith: '#80e0ff' };
const PICKUP_COLORS = { health: '#ff5a6a', ammo: '#ffd060', armor: '#60ff90', grenade: '#60ff90', power: '#ff60ff' };

export class Hud {
  constructor(game) {
    this.game = game;
    this.el = {};
    for (const id of ['hud', 'h-score', 'h-cookies', 'combo', 'h-combo', 'h-combo-fill', 'h-wave', 'h-left', 'boss', 'boss-name', 'boss-fill', 'h-hp', 'h-hp-fill', 'h-armor', 'h-armor-fill', 'h-gren', 'ab-dash-cd', 'slots', 'h-wname', 'h-mag', 'h-res', 'h-reload', 'banner', 'banner-title', 'banner-sub', 'toasts', 'intermission', 'i-wave', 'i-time', 'killfeed', 'crosshair', 'hitmarker', 'frost', 'hurt', 'pickup-flash', 'splats', 'scope', 'dir-layer', 'powers', 'fps', 'minimap', 'prompt', 'prompt-text', 'prompt-sub', 'perks', 'zone-tag', 'zone-banner', 'zone-name', 'zone-sub', 'power-banner', 'pb-title', 'pb-sub', 'quest-tag', 'letter']) this.el[id] = $(id);
    this.mm = this.el.minimap.getContext('2d');
    this.hitT = 0; this.hurtK = 0; this.bannerT = 0; this.boss = null;
    this.dirs = [];
    // carried weapons: two slots, three with Third Stocking
    this.slotEls = [0, 1, 2].map((i) => {
      const d = document.createElement('div');
      d.className = 'slot';
      d.innerHTML = `${i + 1}<span class="sn"></span>`;
      this.el.slots.appendChild(d);
      return d;
    });
    this.promptKey = ''; this.zoneT = 0; this.powerT = 0;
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
    this.el['zone-banner'].classList.remove('show');
    this.el['power-banner'].classList.remove('show');
    this.el['zone-tag'].textContent = '';
    this.zoneT = 0; this.powerT = 0; this.letterT = 0;
    this.el.letter.classList.remove('show');
    this.questTag(null);
    this.setPrompt(null);
    this.hurtK = 0;
  }

  // ---- map interaction prompt ("Press E · Open the door" / "🍪 1000")
  setPrompt(p) {
    const key = p ? p.text + '|' + (p.sub || '') + '|' + !!p.poor : '';
    if (key === this.promptKey) return;
    this.promptKey = key;
    this.el.prompt.classList.toggle('hidden', !p);
    if (!p) return;
    this.el['prompt-text'].innerHTML = p.text;
    this.el['prompt-sub'].innerHTML = p.sub || '';
    this.el.prompt.classList.toggle('poor', !!p.poor);
  }
  denyPrompt() {
    const el = this.el.prompt;
    el.classList.remove('deny'); void el.offsetWidth; el.classList.add('deny');
  }
  zoneBanner(name, sub = '') {
    this.el['zone-name'].textContent = name;
    this.el['zone-sub'].textContent = sub;
    this.el['zone-banner'].classList.add('show');
    this.zoneT = 3;
  }
  zoneTag(name) { this.el['zone-tag'].textContent = name; }
  // the quest: a persistent line under the wave counter, and the letter that starts it
  questTag(text) {
    if (this.questText === text) return;
    this.questText = text;
    this.el['quest-tag'].textContent = text || '';
    this.el['quest-tag'].classList.toggle('hidden', !text);
  }
  letter(html) {
    this.el.letter.innerHTML = html + '<p class="hint">(walk away to put it down)</p>';
    this.el.letter.classList.add('show');
    this.letterT = 14;
    this.letterAt = this.game.player.pos.clone();
  }
  powerBanner(title, desc, color = '#fff') {
    this.el['pb-title'].textContent = title;
    this.el['pb-title'].style.color = color;
    this.el['pb-sub'].textContent = desc;
    this.el['power-banner'].classList.add('show');
    this.powerT = 2.6;
  }

  update(dt) {
    const g = this.game, P = g.player, A = g.arsenal, w = A.def, a = A.ammo[A.cur];
    this.set('score', g.score, (v) => { this.el['h-score'].textContent = v.toLocaleString(); });
    this.set('cookies', g.cookies, (v) => { this.el['h-cookies'].textContent = v.toLocaleString(); });
    this.set('wave', g.waves.wave, (v) => { this.el['h-wave'].textContent = Math.max(1, v); });
    const left = g.waves.active ? `${g.waves.remaining} ${g.waves.remaining === 1 ? "enemy" : "enemies"} left` : '';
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
    // style writes only when the value changes: each one makes the browser restyle the page
    this.set('dash', (Math.max(0, P.dashCd / P.dashMax) * 100).toFixed(1), (v) => { this.el['ab-dash-cd'].style.width = v + '%'; });
    this.set('wname', w.name + w.level, () => { this.el['h-wname'].innerHTML = w.name + (w.level > 1 ? ` <span class="lv">Lv ${w.level}</span>` : ''); });
    this.set('mag', a.mag, (v) => { this.el['h-mag'].textContent = v; this.el['h-mag'].parentElement.classList.toggle('empty', v === 0); });
    this.set('res', a.reserve, (v) => { this.el['h-res'].textContent = '/ ' + (v === Infinity ? '∞' : v); });
    const needReload = a.mag <= Math.ceil(A.magSize(A.cur) * 0.25) && a.reserve > 0 && !A.reloading;
    this.set('reloadHint', needReload, (v) => this.el['h-reload'].classList.toggle('hidden', !v));
    const carried = A.carried;
    const slotKey = carried.map((id) => id + A.level[id]).join() + '|' + A.cur + '|' + A.limit;
    this.set('slots', slotKey, () => {
      this.slotEls.forEach((s, i) => {
        const id = carried[i];
        s.style.display = i < Math.max(A.limit, carried.length) ? '' : 'none';
        s.className = 'slot ' + (id ? 'owned' : 'locked') + (id && id === A.cur ? ' cur' : '') + (id && A.level[id] > 1 ? ' lv' + A.level[id] : '');
        s.title = id ? WEAPONS[id].name : 'Empty';
        s.lastChild.textContent = id ? WEAPONS[id].name.split(' ').pop() : '';
      });
    });
    // perks
    const pkKey = [...g.perks.owned].join();
    this.set('perks', pkKey, () => {
      this.el.perks.innerHTML = [...g.perks.owned].map((k) => {
        const P2 = PERKS[k];
        return `<div class="perk" title="${esc(P2.name)}" style="color:${hex(P2.color)};border-color:${hex(P2.color)}">${P2.icon}</div>`;
      }).join('');
    });
    if (this.letterT > 0 && ((this.letterT -= dt) <= 0 || P.pos.distanceTo(this.letterAt) > 4 || g.state !== 'playing')) { this.letterT = 0; this.el.letter.classList.remove('show'); }
    if (this.zoneT > 0 && (this.zoneT -= dt) <= 0) this.el['zone-banner'].classList.remove('show');
    if (this.powerT > 0 && (this.powerT -= dt) <= 0) this.el['power-banner'].classList.remove('show');
    // combo
    const showCombo = g.combo >= 2;
    this.set('comboShow', showCombo, (v) => this.el.combo.classList.toggle('hidden', !v));
    this.set('combo', g.combo, (v) => { this.el['h-combo'].textContent = `x${g.comboMul().toFixed(1)} combo (${v})`; this.el.combo.classList.remove('pop'); void this.el.combo.offsetWidth; this.el.combo.classList.add('pop'); });
    if (showCombo) this.el['h-combo-fill'].style.width = Math.max(0, g.comboT / g.comboTime()) * 100 + '%';
    // crosshair spread: the exact cone fire() uses
    const spread = A.spreadNow();
    const gap = 5 + spread * (window.innerHeight / (2 * Math.tan((g.camera.fov * Math.PI) / 360)));
    this.set('gap', gap.toFixed(1), (v) => {
      const ch = this.el.crosshair.children, q = +v;
      ch[0].style.top = -(q + 9) + 'px'; ch[1].style.top = q + 'px'; ch[2].style.left = -(q + 9) + 'px'; ch[3].style.left = q + 'px';
    });
    const scoped = w.scope && A.ads > 0.85;
    // the weapons have proper sights now, so the crosshair gets out of the way when aiming
    this.set('chOp', scoped ? '0' : Math.max(0, 1 - A.ads * 1.8).toFixed(2), (v) => { this.el.crosshair.style.opacity = v; });
    this.set('scope', scoped, (v) => this.el.scope.classList.toggle('hidden', !v));
    this.set('scopeKind', w.id, (v) => this.el.scope.classList.toggle('gold', v === 'dmr'));
    this.set('cheated', !!g.cheated && !g.mp, (v) => document.getElementById('cheat-tag').classList.toggle('hidden', !v));
    // hitmarker
    if (this.hitT > 0) { this.hitT -= dt; this.el.hitmarker.style.opacity = Math.min(1, this.hitT * 6); }
    // hurt + frost
    this.hurtK = Math.max(0, this.hurtK - dt * 2.5);
    this.set('hurtOp', this.hurtK.toFixed(3), (v) => { this.el.hurt.style.opacity = v; });
    const frost = Math.max(0, 1 - P.hp / (P.maxHp * 0.4));
    this.set('frostOp', (frost * (0.75 + Math.sin(performance.now() * 0.006) * 0.15 * frost)).toFixed(3), (v) => { this.el.frost.style.opacity = v; });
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
      if (this.fpsT <= 0) { const rs = g.autoRes?.scale ?? 1; this.el.fps.textContent = `${Math.round(this.fpsN / this.fpsAcc)} fps · ${g.renderer.info.render.calls} draws${rs < 1 ? ` · ${Math.round(rs * 100)}% res` : ''}`; this.fpsAcc = 0; this.fpsN = 0; this.fpsT = 0.5; }
    }
    this.set('fpsShow', !!g.settings.showFps, (v) => this.el.fps.classList.toggle('hidden', !v));
    this.updateOnline(dt);
    this.drawMinimap();
  }

  // teammates, reviving, being downed, spectating, scoreboard
  updateOnline(dt) {
    const g = this.game, mp = g.mp, P = g.player;
    this.set('online', !!mp, (v) => { $('team').classList.toggle('hidden', !v); if (!v) { for (const id of ['revive', 'downed', 'spectate', 'scoreboard']) $(id).classList.add('hidden'); this.el.hud.classList.remove('downed-tint'); $('i-skip').textContent = 'Start now'; } });
    if (!mp) return;
    this.teamT = (this.teamT || 0) - dt;
    if (this.teamT <= 0) {
      this.teamT = 0.15;
      $('team').innerHTML = [...mp.remotes.values()].map((r) => `<div class="tm ${r.s === 1 ? 'down' : r.s === 2 ? 'dead' : ''}" style="--c:${hex(r.color)}"><i></i><span class="tn">${esc(r.name)}${r.s === 1 ? ' ⚠' : r.s === 2 ? ' ✝' : ''}</span><span class="th"><b style="width:${r.s ? 0 : Math.max(0, Math.min(100, (r.hp / r.maxHp) * 100))}%"></b></span></div>`).join('');
    }
    // revive prompt
    const near = mp.reviveNear;
    this.set('rvShow', !!near, (v) => $('revive').classList.toggle('hidden', !v));
    if (near) {
      this.set('rvText', near.name + (mp.reviveT > 0), () => { $('revive-text').innerHTML = mp.reviveT > 0 ? `Reviving <b>${esc(near.name)}</b>…` : `Hold <kbd>E</kbd> to revive <b>${esc(near.name)}</b>`; });
      $('revive-fill').style.width = Math.min(100, (mp.reviveT / 3) * 100) + '%';
    }
    // downed
    this.set('downShow', P.downed, (v) => { $('downed').classList.toggle('hidden', !v); this.el.hud.classList.toggle('downed-tint', v); });
    if (P.downed) {
      const rv = mp.reviver();
      this.set('downText', rv ? 'r' + rv.name : Math.ceil(P.bleedT), () => { $('downed-text').innerHTML = rv ? `<b style="font-size:17px;color:#60ff90">${esc(rv.name)}</b> is reviving you!` : `Bleeding out in ${Math.ceil(P.bleedT)}s. Hold on for a teammate.`; });
    }
    // spectating after bleeding out
    const specText = P.dead && g.state === 'playing' ? (g.spectating ? `Spectating <b>${esc(g.spectating.name)}</b> · you'll respawn when the next wave starts` : "You bled out · you'll respawn when the next wave starts") : '';
    this.set('spec', specText, (v) => { $('spectate').classList.toggle('hidden', !v); $('spectate').innerHTML = v; });
    // scoreboard (hold Tab)
    const sb = g.input.down.has('Tab') && g.state === 'playing';
    this.set('sbShow', sb, (v) => $('scoreboard').classList.toggle('hidden', !v));
    if (sb) {
      this.sbT = (this.sbT || 0) - dt;
      if (this.sbT <= 0) {
        this.sbT = 0.25;
        const rows = g.scoreboard();
        const st = (s) => (s === 1 ? ' <span style="color:#ffb040">(down)</span>' : s === 2 ? ' <span style="opacity:.6">(out)</span>' : '');
        $('scoreboard').innerHTML = `<h3>${esc(mp.conn.meta?.title || 'Lobby')} · wave ${g.waves.wave}</h3><table class="sb"><tr><th>Player</th><th>Score</th><th>Kills</th><th>Downs</th><th>Revives</th></tr>${rows.map((r) => `<tr class="${r.me ? 'me' : ''}"><td>${esc(r.name)}${st(r.s)}</td><td>${r.score.toLocaleString()}</td><td>${r.kills}</td><td>${r.downs}</td><td>${r.revives}</td></tr>`).join('')}</table><p class="muted" style="text-align:center;margin:8px 0 0">Ping ${mp.conn.ping} ms · code ${esc(mp.conn.meta?.code || '')}</p>`;
      }
    }
    // break: start early by vote
    const skip = g.waves.active ? '' : `Vote to start (${mp.readyCount}/${mp.isHost ? mp.count : mp.netCount || mp.count} ready)`;
    this.set('skip', skip, (v) => { if (v) $('i-skip').textContent = v; });
  }

  // The minimap's unchanging layer: areas (dark until opened), landmarks and every wall
  // and building, at a fixed scale. Redrawn only when an area opens or a box comes or
  // goes, instead of hundreds of rectangles every frame.
  minimapBase() {
    const g = this.game, W = g.world;
    let off = 0;
    for (const b of W.boxes) if (b.off) off++;
    const key = [...g.map.active].join() + '|' + W.boxes.length + '|' + off;
    if (this.mmBase?.key === key) return this.mmBase;
    const K = 4, M = 4, x0 = BOUNDS.minX - M, z0 = BOUNDS.minZ - M, w = BOUNDS.maxX - BOUNDS.minX + 2 * M, h = BOUNDS.maxZ - BOUNDS.minZ + 2 * M;
    const cv = this.mmBase?.cv || document.createElement('canvas');
    cv.width = Math.ceil(w * K); cv.height = Math.ceil(h * K);
    const c = cv.getContext('2d');
    c.setTransform(1, 0, 0, 1, -x0 * K, -z0 * K);
    g.map.drawMinimap(c, K, true);
    c.fillStyle = 'rgba(80,200,120,0.6)';
    const tc = W.treeAt || { x: 0, z: 0 };
    c.beginPath(); c.arc(tc.x * K, tc.z * K, 3.4 * K, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(140,210,255,0.35)';
    for (const ic of W.ice || []) { c.beginPath(); c.ellipse(ic.x * K, ic.z * K, ic.rx * K, ic.rz * K, 0, 0, Math.PI * 2); c.fill(); }
    c.fillStyle = 'rgba(255,255,255,0.13)';
    for (const b of W.boxes) {
      if (b.playerOnly || b.noBullet || b.off || b.win || b.ceiling || b.door || b.maxY > 20) continue;
      if (b.maxX < BOUNDS.minX - 2 || b.minX > BOUNDS.maxX + 2 || b.maxZ < BOUNDS.minZ - 2 || b.minZ > BOUNDS.maxZ + 2) continue;
      c.fillRect(b.minX * K, b.minZ * K, (b.maxX - b.minX) * K, (b.maxZ - b.minZ) * K);
    }
    return (this.mmBase = { key, cv, x0, z0, w, h });
  }

  drawMinimap() {
    const g = this.game, P = g.player, c = this.mm, S = 180, R = S / 2, range = 48, k = R / range;
    c.clearRect(0, 0, S, S);
    c.save();
    c.beginPath(); c.arc(R, R, R - 2, 0, Math.PI * 2); c.clip();
    c.translate(R, R);
    c.rotate(P.yaw);
    c.translate(-P.pos.x * k, -P.pos.z * k);
    // areas, landmarks and buildings: drawn once into a picture of the whole village
    const base = this.minimapBase();
    c.drawImage(base.cv, base.x0 * k, base.z0 * k, base.w * k, base.h * k);
    // doors, windows, machines on top
    g.map.drawMinimap(c, k, false);
    // pickups
    for (const p of g.pickups.list) { c.fillStyle = PICKUP_COLORS[p.kind]; c.fillRect(p.pos.x * k - 2.5, p.pos.z * k - 2.5, 5, 5); }
    // teammates
    if (g.mp) for (const r of g.mp.remotes.values()) {
      if (!r.got || r.s === 2) continue;
      c.fillStyle = hex(r.color); c.strokeStyle = '#fff'; c.lineWidth = 1.5;
      c.beginPath(); c.arc(r.pos.x * k, r.pos.z * k, 5, 0, Math.PI * 2); c.fill(); c.stroke();
    }
    // enemies
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.008);
    for (const e of g.enemies.list) {
      c.fillStyle = e.elite ? '#ffd040' : ENEMY_COLORS[e.key] || '#fff';
      const r = e.T.boss ? 6 : 3;
      let x = e.pos.x * k, z = e.pos.z * k;
      // the last few of a wave are marked: a pulsing ring, pinned to the rim when off the map
      if (e.hl) {
        const dx = x - P.pos.x * k, dz = z - P.pos.z * k, L = Math.hypot(dx, dz), lim = R - 7;
        if (L > lim) { x = P.pos.x * k + (dx / L) * lim; z = P.pos.z * k + (dz / L) * lim; }
        c.strokeStyle = `rgba(255, 196, 64, ${0.55 + pulse * 0.45})`; c.lineWidth = 2;
        c.beginPath(); c.arc(x, z, r + 3 + pulse * 2, 0, Math.PI * 2); c.stroke();
      }
      c.beginPath(); c.arc(x, z, r, 0, Math.PI * 2); c.fill();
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
