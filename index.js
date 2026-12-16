// denj-sfc · shop window
// Layers, back to front: night sky → page → falling snow (settles on real DOM boxes)
// → backdrop blur masked by the fog → the fog itself (wiped by the pointer, regrows,
// gets written in by someone on the other side of the glass) → cursor.

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = matchMedia('(pointer: fine)').matches;
const DPR = Math.min(window.devicePixelRatio || 1, 1.5);

let VW = innerWidth, VH = innerHeight;
let now = performance.now();

const stats = {
  start: performance.now(), wiped: 0, density: 1, breaths: 0, messages: 0,
  settled: 0, knocked: 0, shakes: 0, dist: 0,
};

const modes = { meltUntil: 0, blizzardUntil: 0 };
const melting = () => now < modes.meltUntil;
const blizzard = () => now < modes.blizzardUntil;

// ───────────────────────────────────────────────────────────── title → letters

const title = $('#title');
const letters = [...title.textContent].map((ch) => {
  const el = document.createElement('span');
  el.className = 'ch' + (ch === '·' ? ' dot' : '');
  el.textContent = ch;
  el.setAttribute('aria-hidden', 'true');
  if (ch !== '·') { el.dataset.snow = '9'; el.dataset.snowOff = '0.06'; }
  return { el, x: 0, y: 0, vx: 0, vy: 0, prox: 0, shown: -1 };
});
title.textContent = '';
letters.forEach((l) => title.append(l.el));
letters[6].el.classList.add('broken'); // every neon sign has one

// ───────────────────────────────────────────────────────────── sky dressing

{
  const stars = $('#stars');
  const frag = document.createDocumentFragment();
  for (let i = 0; i < 110; i++) {
    const b = document.createElement('b');
    const s = Math.random() < 0.15 ? 3 : Math.random() < 0.5 ? 2 : 1;
    b.style.cssText = `left:${rand(0, 100)}%;top:${rand(0, 75) ** 1.15 / 1.4}%;width:${s}px;height:${s}px;--t:${rand(2, 6).toFixed(2)}s;--d:${rand(-6, 0).toFixed(2)}s;opacity:${rand(0.4, 1).toFixed(2)}`;
    frag.append(b);
  }
  stars.append(frag);

  const bulletin = [
    'BULLETIN FROM THE SERVER ROOM AT THE NORTH POLE',
    'every snowflake on this page is simulated one at a time and none of them are identical (some of them are identical)',
    'please do not lick the window',
    'two (2) webapps currently on display',
    'the moon is a radial-gradient and it is watching',
    'an elf has been promoted to senior elf',
    'the fog regrows at roughly the speed of regret',
    'snow settles on real DOM elements · getBoundingClientRect is doing its best',
    'this shop has never been staffed',
    'if the window writes back, do not reply',
    'shake the globes · they like it',
    'type secret words anywhere · the receipt knows',
    'all prices £0.00 forever',
  ];
  const s = bulletin.map((t) => `★ ${t.toUpperCase()} `).join('');
  $('#ticker').textContent = s + s;
}

// ───────────────────────────────────────────────────────────── pointer

// wipe brush radius in css px: picked on the sticker, nudged with [ and ], remembered
const BR_MIN = 10, BR_MAX = 190;
let BR = clamp(+(localStorage.getItem('denj.br') || 62) || 62, BR_MIN, BR_MAX);
const ptr = {
  x: VW / 2, y: VH * 0.4, lx: null, ly: null, inside: false,
  down: false, downAt: 0, downX: 0, downY: 0, movedFar: false, downOnUnit: false,
  breathing: false, breathR: 0, overUnit: null,
};

function movePointer(x, y, doWipe) {
  if (ptr.lx != null) {
    const d = Math.hypot(x - ptr.lx, y - ptr.ly);
    stats.dist += d;
    if (ptr.down && Math.hypot(x - ptr.downX, y - ptr.downY) > 10) ptr.movedFar = true;
    if (doWipe && !ptr.breathing) wipeSeg(ptr.lx, ptr.ly, x, y, BR);
  }
  ptr.x = ptr.lx = x;
  ptr.y = ptr.ly = y;
  ptr.inside = true;
}

addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch') return; // touches are handled by touchmove so the page can still scroll
  movePointer(e.clientX, e.clientY, true);
}, { passive: true });

addEventListener('touchstart', (e) => {
  const t = e.touches[0];
  ptr.lx = null;
  movePointer(t.clientX, t.clientY, true);
  wipeSeg(t.clientX, t.clientY, t.clientX, t.clientY, BR);
}, { passive: true });
addEventListener('touchmove', (e) => {
  const t = e.touches[0];
  movePointer(t.clientX, t.clientY, true);
}, { passive: true });
addEventListener('touchend', () => { ptr.inside = false; }, { passive: true });

addEventListener('pointerdown', (e) => {
  ptr.down = true;
  ptr.downAt = performance.now();
  ptr.downX = e.clientX; ptr.downY = e.clientY;
  ptr.movedFar = false;
  ptr.downOnUnit = !!e.target.closest('a, button, .receipt, .dock');
  ptr.breathR = 30;
});
const release = () => { ptr.down = false; ptr.breathing = false; };
addEventListener('pointerup', release);
addEventListener('pointercancel', release);
addEventListener('contextmenu', (e) => { if (ptr.breathing) e.preventDefault(); });
document.addEventListener('pointerout', (e) => { if (!e.relatedTarget) ptr.inside = false; });
document.addEventListener('pointerover', (e) => {
  ptr.overUnit = e.target.closest('.unit');
  ptr.overUI = e.target.closest('.dock');
});

// ───────────────────────────────────────────────────────────── fog

const fog = $('#fog');
const fctx = fog.getContext('2d');
// The page builds its own blur layers and stickers instead of expecting index.html to
// have them: GitHub Pages lets browsers cache each file for 10 minutes, and a stale
// index.html paired with a fresh index.js must not take the whole page down.
const oldFrost = $('#frost');
if (oldFrost) oldFrost.hidden = true;
const frosts = [0, 1].map(() => {
  const d = document.createElement('div');
  d.className = 'frost';
  d.setAttribute('aria-hidden', 'true');
  fog.before(d);
  return d;
});
let frontFrost = 0;
const FS = 0.5;             // fog canvas resolution relative to css px
const MS = 0.1;             // mask canvas resolution
const mask = document.createElement('canvas');
const mctx = mask.getContext('2d', { willReadFrequently: true });
const useFrost = finePointer && (CSS.supports('backdrop-filter', 'blur(2px)') || CSS.supports('-webkit-backdrop-filter', 'blur(2px)'));
if (!useFrost) frosts.forEach((f) => { f.style.display = 'none'; });
else frosts[0].classList.add('front');

const fogPattern = (() => {
  const S = 384;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  const img = x.createImageData(S, S);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = Math.random();
    img.data[i] = 196 + n * 34;
    img.data[i + 1] = 212 + n * 30;
    img.data[i + 2] = 232 + n * 22;
    img.data[i + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  // beads of condensation
  for (let k = 0; k < 520; k++) {
    const px = Math.random() * S, py = Math.random() * S, r = rand(0.5, 2.4);
    x.fillStyle = `rgba(120,140,175,${rand(0.15, 0.35)})`;
    x.beginPath(); x.arc(px + r * 0.3, py + r * 0.4, r, 0, 7); x.fill();
    x.fillStyle = `rgba(255,255,255,${rand(0.5, 0.95)})`;
    x.beginPath(); x.arc(px, py, r, 0, 7); x.fill();
  }
  return fctx.createPattern(c, 'repeat');
})();

const makeBrush = (inner, outer) => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(0.62, inner);
  g.addColorStop(1, outer);
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return c;
};
const wipeBrush = makeBrush('rgba(0,0,0,1)', 'rgba(0,0,0,0)');
const breathBrush = makeBrush('rgba(228,236,248,1)', 'rgba(228,236,248,0)');

function resizeFog() {
  const nw = Math.ceil(VW * FS), nh = Math.ceil(VH * FS);
  fog.style.width = VW + 'px'; fog.style.height = VH + 'px';
  for (const f of frosts) { f.style.width = VW + 'px'; f.style.height = VH + 'px'; }
  mask.width = Math.ceil(VW * MS); mask.height = Math.ceil(VH * MS);
  if (fog.width === nw && fog.height === nh) return;
  let old = null;
  if (fog.width > 0 && fog.height > 0 && fog.dataset.ready) {
    old = document.createElement('canvas');
    old.width = fog.width; old.height = fog.height;
    old.getContext('2d').drawImage(fog, 0, 0);
  }
  fog.width = nw; fog.height = nh;
  fctx.globalAlpha = 1;
  if (old) {
    fctx.globalCompositeOperation = 'copy';
    fctx.drawImage(old, 0, 0, nw, nh);
  } else {
    fctx.globalCompositeOperation = 'source-over';
    fctx.fillStyle = fogPattern;
    fctx.fillRect(0, 0, nw, nh);
  }
  fctx.globalCompositeOperation = 'source-over';
  fog.dataset.ready = '1';
}

function stamp(img, x, y, r, a) {
  fctx.globalAlpha = a;
  fctx.drawImage(img, (x - r) * FS, (y - r) * FS, 2 * r * FS, 2 * r * FS);
}

function wipeSeg(x0, y0, x1, y1, r) {
  fctx.globalCompositeOperation = 'destination-out';
  const d = Math.hypot(x1 - x0, y1 - y0);
  const n = Math.max(1, Math.ceil(d / (r * 0.22)));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    stamp(wipeBrush, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r, 0.95);
  }
  stats.wiped += Math.max(d, 4) * r * 2;
  // pushing water around makes it run
  if (d > 4 && Math.random() < d / 260) spawnDrip(x1 + rand(-r * 0.6, r * 0.6), y1 + r * 0.5, rand(0.8, 1.3));
}

function regrow(a) {
  if (a <= 0) return;
  fctx.globalCompositeOperation = 'source-over';
  fctx.globalAlpha = Math.min(1, a);
  fctx.fillStyle = fogPattern;
  fctx.fillRect(0, 0, fog.width, fog.height);
}

// drips: little runs of water that eat a line down through the fog
const drips = [];
function spawnDrip(x, y, s = 1) {
  if (drips.length > 90) return;
  drips.push({ x, y, r: rand(2.2, 4.2) * s, vy: 0, stuck: rand(0, 40), life: rand(160, 520) });
}
function updateDrips(k) {
  fctx.globalCompositeOperation = 'destination-out';
  for (let i = drips.length - 1; i >= 0; i--) {
    const d = drips[i];
    if (d.stuck > 0) d.stuck -= k;
    else {
      d.vy = Math.min(d.vy + 0.05 * k, 2.4);
      d.y += d.vy * k;
      d.x += rand(-0.35, 0.35);
      if (Math.random() < 0.012 * k) { d.stuck = rand(10, 70); d.vy = 0; }
    }
    stamp(wipeBrush, d.x, d.y, d.r, 0.9);
    d.life -= k;
    d.r *= 0.9988;
    if (d.life <= 0 || d.y > VH + 10 || d.r < 1) drips.splice(i, 1);
  }
}

// the other side of the glass
const writings = [];
let fontReady = false;
function write(text, o = {}) {
  if (!fontReady) return;
  const size = o.size || rand(48, 74);
  fctx.font = `700 ${size}px Caveat, cursive`;
  const w = fctx.measureText(text).width;
  const x = clamp(o.x ?? rand(70, VW - w - 70), 16, Math.max(16, VW - w - 46));
  const y = clamp(o.y ?? rand(VH * 0.16, VH * 0.86), size, VH - 20);
  writings.push({
    text, x, y, size, w,
    mirror: o.mirror ?? Math.random() < 0.55,
    p: 0,
    speed: o.speed || rand(4.5, 6.5), // css px of text per frame
  });
  stats.messages++;
}
function updateWritings(k) {
  for (let i = writings.length - 1; i >= 0; i--) {
    const w = writings[i];
    const prev = w.p;
    w.p = Math.min(w.w + 4, w.p + w.speed * k);
    fctx.save();
    fctx.globalCompositeOperation = 'destination-out';
    fctx.globalAlpha = 1;
    fctx.scale(FS, FS);
    if (w.mirror) { fctx.translate(w.x + w.w, w.y); fctx.scale(-1, 1); }
    else fctx.translate(w.x, w.y);
    fctx.beginPath();
    fctx.rect(prev - 1, -w.size * 1.1, w.p - prev + 2, w.size * 1.7);
    fctx.clip();
    fctx.font = `700 ${w.size}px Caveat, cursive`;
    fctx.lineWidth = w.size * 0.07;
    fctx.lineJoin = 'round';
    fctx.fillText(w.text, 0, 0);
    fctx.strokeText(w.text, 0, 0);
    fctx.restore();
    const penX = w.mirror ? w.x + w.w - w.p : w.x + w.p;
    if (Math.random() < 0.06 * k) spawnDrip(penX, w.y + rand(-w.size * 0.1, w.size * 0.15), 0.6);
    if (w.p >= w.w + 4) writings.splice(i, 1);
  }
}

const MESSAGES = [
  'hello?', 'who is out there', 'hold to breathe on me', "it's warmer in here",
  'the snow is real (it is in the DOM)', 'two games inside', '♡', 'click a globe',
  'do not lick the glass', 'shake them', 'we can see you too', "help i'm a div",
  'merry whatever', 'the moon blinks', 'wipe harder', 'nice cursor', 'shop closes never',
  'is it christmas out there', 'read the receipt',
  'psst · type melt', 'try typing blizzard', 'type denj', 'say hello (type it)', 'type snow',
];
let lastMsg = '';
function scheduleMessage() {
  setTimeout(() => {
    if (!document.hidden && !melting() && writings.length < 2 && !reduced) {
      let m;
      do m = pick(MESSAGES); while (m === lastMsg);
      lastMsg = m;
      write(m);
    }
    scheduleMessage();
  }, rand(8000, 14000));
}

// mask the backdrop blur with a tiny copy of the fog, and measure how foggy we are
let maskBusy = false;
const maskImgs = [null, null];
const raf = () => new Promise((r) => requestAnimationFrame(r));
function updateMask() {
  if (!mask.width || !mask.height) return;
  mctx.globalCompositeOperation = 'copy';
  mctx.drawImage(fog, 0, 0, mask.width, mask.height);
  const d = mctx.getImageData(0, 0, mask.width, mask.height).data;
  let sum = 0, n = 0;
  for (let i = 3; i < d.length; i += 16) { sum += d[i]; n++; }
  stats.density = n ? sum / n / 255 : 1;
  if (!useFrost || maskBusy) return;
  maskBusy = true;
  // Changing mask-image on a visible layer paints a frame or two with no mask while the
  // new image loads, so the blur drops out and everything behind the fog pops sharp:
  // that was the strobe. Instead the new mask goes on the back layer (drawn at ~0
  // opacity, so it really does load and raster), and only a few frames later do the
  // two layers swap opacity, which never touches the mask at all.
  const url = mask.toDataURL('image/png');
  const img = new Image();
  img.src = url;
  img.decode()
    .then(async () => {
      const back = 1 - frontFrost;
      const el = frosts[back];
      el.style.webkitMaskImage = el.style.maskImage = `url("${url}")`;
      maskImgs[back] = img; // keep the decoded image alive
      await raf(); await raf(); await raf();
      el.classList.add('front');
      frosts[frontFrost].classList.remove('front');
      frontFrost = back;
    })
    .catch(() => {})
    .finally(() => { maskBusy = false; });
}
setInterval(updateMask, 110);

// ───────────────────────────────────────────────────────────── snow

const snow = $('#snow');
const sctx = snow.getContext('2d');
const COL = 3;
const flakes = [];
const chunks = [];
let maxFlakes = 0;

function resizeSnow() {
  snow.width = Math.ceil(VW * DPR); snow.height = Math.ceil(VH * DPR);
  snow.style.width = VW + 'px'; snow.style.height = VH + 'px';
  sctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  maxFlakes = clamp(Math.round((VW * VH) / 6500), 70, 340);
}

function resetFlake(f, anywhere) {
  const z = Math.random();
  f.z = z;
  f.r = 0.5 + z * z * 2.9;
  f.vy = 0.3 + z * 1.15;
  f.x = rand(-30, VW + 30);
  f.y = anywhere ? rand(-20, VH) : rand(-60, -6);
  f.ph = rand(0, 6.283);
  f.fr = rand(0.6, 1.8);
  f.sw = rand(0.15, 0.7) * (0.4 + z);
  return f;
}

const targets = $$('[data-snow]').map((el) => ({
  el, max: +el.dataset.snow || 12, off: +(el.dataset.snowOff || 0),
  h: null, r: null, top: 0, px: 0, py: 0,
}));

function measureTargets() {
  for (const t of targets) {
    const r = t.el.getBoundingClientRect();
    if (r.width < 6 || r.bottom < -50 || r.top > VH + 50) {
      if (r.width < 6) t.h = null;
      t.r = null;
      continue;
    }
    const n = Math.max(3, Math.round(r.width / COL));
    if (!t.h || t.h.length !== n) {
      t.h = new Float32Array(n);
      for (let i = 0; i < n; i++) t.h[i] = t.max * rand(0.3, 0.6); // it has been snowing for a while
      t.r = null;
    }
    const pageX = r.left + scrollX, pageY = r.top + scrollY;
    if (t.r) {
      const mv = Math.abs(pageX - t.px) + Math.abs(pageY - t.py);
      if (mv > 2.4) knockOff(t, r, mv);
    }
    t.px = pageX; t.py = pageY;
    t.r = r;
    t.top = r.top + r.height * t.off;
  }
}

function knockOff(t, r, mv) {
  const n = t.h.length, f = Math.min(1, mv / 9);
  for (let i = 0; i < n; i++) {
    if (t.h[i] < 0.6) continue;
    const amt = t.h[i] * f;
    if (Math.random() < 0.45 && chunks.length < 500) {
      chunks.push({
        x: r.left + ((i + 0.5) / n) * r.width, y: t.top - t.h[i] * 0.6,
        vx: rand(-1.2, 1.2), vy: rand(-1.8, 0), r: rand(0.9, 2.3), life: 140,
      });
    }
    t.h[i] -= amt;
    stats.knocked += amt / 2;
  }
}

function deposit(t, i, r) {
  const h = t.h, n = h.length, a = r * 0.6;
  h[i] += a;
  if (i > 0) h[i - 1] += a * 0.5;
  if (i < n - 1) h[i + 1] += a * 0.5;
  if (i > 1) h[i - 2] += a * 0.2;
  if (i < n - 2) h[i + 2] += a * 0.2;
  stats.settled++;
}

function settle(t, k) {
  const h = t.h, n = h.length, ramp = Math.max(2, Math.min(7, n / 4));
  const melt = (melting() ? 0.09 : 0.0012) * k;
  for (let i = 0; i < n - 1; i++) {
    const d = h[i] - h[i + 1];
    if (d > 1.1) { const m = (d - 1.1) * 0.3; h[i] -= m; h[i + 1] += m; }
    else if (d < -1.1) { const m = (-d - 1.1) * 0.3; h[i + 1] -= m; h[i] += m; }
  }
  for (let i = 0; i < n; i++) {
    const cap = t.max * Math.min(1, (i + 0.5) / ramp, (n - i - 0.5) / ramp);
    h[i] = clamp(h[i] - melt, 0, cap);
  }
}

function drawPile(t) {
  const h = t.h, n = h.length, r = t.r, top = t.top;
  let any = false;
  for (let i = 0; i < n; i++) if (h[i] > 0.3) { any = true; break; }
  if (!any) return;
  sctx.beginPath();
  sctx.moveTo(r.left, top + 1);
  for (let i = 0; i < n; i++) sctx.lineTo(r.left + ((i + 0.5) / n) * r.width, top - h[i]);
  sctx.lineTo(r.right, top + 1);
  sctx.closePath();
  sctx.fillStyle = '#b9cdec';
  sctx.fill();
  sctx.save();
  sctx.translate(0, -1.2);
  sctx.fillStyle = '#f7faff';
  sctx.fill();
  sctx.restore();
}

function updateSnow(k, t) {
  sctx.clearRect(0, 0, VW, VH);
  const cap = blizzard() ? maxFlakes * 3 : maxFlakes;
  while (flakes.length < cap) flakes.push(resetFlake({}, flakes.length < maxFlakes && t < 2000));
  if (flakes.length > cap) flakes.length = cap;

  const wind = (blizzard() ? 3.2 : 0.35) * Math.sin(t / 5000) + (blizzard() ? 2 : 0);
  const speed = blizzard() ? 2.3 : 1;

  measureTargets();
  for (const tg of targets) if (tg.r) settle(tg, k);

  for (const f of flakes) {
    const oy = f.y;
    f.y += f.vy * k * speed;
    f.x += (Math.sin(f.ph + (t / 1000) * f.fr) * f.sw + wind * (0.4 + f.z)) * k;
    let gone = f.y > VH + 8 || f.x < -50 || f.x > VW + 50;
    if (!gone && f.z > 0.42) {
      for (const tg of targets) {
        const r = tg.r;
        if (!r || f.x < r.left || f.x >= r.right) continue;
        const n = tg.h.length;
        const i = Math.min(n - 1, Math.floor(((f.x - r.left) / r.width) * n));
        const top = tg.top - tg.h[i];
        if (oy <= top && f.y >= top) { deposit(tg, i, f.r); gone = true; break; }
      }
    }
    if (gone) { resetFlake(f, false); continue; }
    sctx.globalAlpha = 0.3 + f.z * 0.65;
    sctx.fillStyle = '#fff';
    if (f.r < 1.2) sctx.fillRect(f.x, f.y, f.r * 1.6, f.r * 1.6);
    else { sctx.beginPath(); sctx.arc(f.x, f.y, f.r, 0, 6.283); sctx.fill(); }
  }
  sctx.globalAlpha = 1;

  for (const tg of targets) if (tg.r) drawPile(tg);

  sctx.fillStyle = '#f2f6ff';
  for (let i = chunks.length - 1; i >= 0; i--) {
    const c = chunks[i];
    c.vy += 0.12 * k; c.vx *= 0.99;
    c.x += c.vx * k; c.y += c.vy * k;
    c.life -= k;
    if (c.life <= 0 || c.y > VH + 10) { chunks.splice(i, 1); continue; }
    sctx.beginPath(); sctx.arc(c.x, c.y, c.r, 0, 6.283); sctx.fill();
  }
}

// ───────────────────────────────────────────────────────────── globes

const units = $$('.unit').map((el) => {
  const canvas = $('.globe-snow', el);
  const orbit = $('.orbit', el);
  const [rx, ry, period] = (orbit?.dataset.orbit || '60,16,9000').split(',').map(Number);
  return {
    el, canvas, orbit, rx, ry, period,
    globe: $('.globe', el),
    ctx: canvas.getContext('2d'),
    things: orbit ? [...orbit.children].map((c) => ({ el: c, w: 0, h: 0 })) : [],
    parts: [], size: 0, available: true, dragged: false,
    href: el.getAttribute('href'), color: el.dataset.color, name: el.dataset.name,
  };
});

function sizeGlobes() {
  for (const u of units) {
    const s = u.globe.offsetWidth;
    u.size = s;
    u.canvas.width = Math.ceil(s * DPR); u.canvas.height = Math.ceil(s * DPR);
    u.ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    for (const th of u.things) { th.w = th.el.offsetWidth; th.h = th.el.offsetHeight; }
    if (!u.parts.length) {
      for (let i = 0; i < 110; i++) u.parts.push({ x: rand(-0.38, 0.38), y: rand(0.15, 0.4), vx: 0, vy: 0, r: rand(0.6, 1.9) });
      kick(u, 0.012);
    }
  }
}

function kick(u, s) {
  for (const p of u.parts) { p.vx += rand(-1, 1) * s; p.vy += rand(-1.4, 0.5) * s; }
}

function updateGlobe(u, k, t) {
  const R = 0.455, s = u.size, ctx = u.ctx;
  // orbiting residents
  if (u.things.length) {
    const a0 = (t / u.period) * Math.PI * 2;
    const n = u.things.length;
    u.things.forEach((th, j) => {
      const a = a0 + (j / n) * Math.PI * 2;
      const depth = (Math.sin(a) + 1) / 2;
      const x = Math.cos(a) * (u.rx / 100) * (s / 2);
      const y = Math.sin(a) * (u.ry / 100) * (s / 2);
      const sc = 0.7 + depth * 0.45;
      th.el.style.transform = `translate(${x - th.w / 2}px, ${y - th.h}px) scale(${sc})`;
      th.el.style.zIndex = String(Math.round(depth * 100));
      th.el.style.opacity = String(0.55 + depth * 0.45);
    });
  }
  // snow inside the glass
  ctx.clearRect(0, 0, s, s);
  ctx.fillStyle = '#fff';
  for (const p of u.parts) {
    p.vy += 0.000035 * k;
    p.vx *= Math.pow(0.986, k); p.vy *= Math.pow(0.986, k);
    p.x += p.vx * k; p.y += p.vy * k;
    const d = Math.hypot(p.x, p.y);
    if (d > R) {
      const nx = p.x / d, ny = p.y / d;
      p.x = nx * R; p.y = ny * R;
      const dot = p.vx * nx + p.vy * ny;
      if (dot > 0) { p.vx -= dot * nx * 1.4; p.vy -= dot * ny * 1.4; }
      p.vx *= 0.85; p.vy *= 0.85;
    }
    const floor = 0.3 + Math.abs(p.x) * 0.25;
    if (p.y > floor) { p.y = floor; p.vy *= -0.1; p.vx *= 0.7; }
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(s / 2 + p.x * s, s / 2 + p.y * s, p.r * (s / 260), 0, 6.283);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// grab a globe and shake it; a click without much movement climbs inside
let drag = null;
for (const u of units) {
  u.globe.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    drag = { u, x0: e.clientX, y0: e.clientY, lx: e.clientX, ly: e.clientY, moved: 0 };
    u.globe.setPointerCapture?.(e.pointerId);
    u.globe.classList.add('held');
  });
  u.globe.addEventListener('pointermove', (e) => {
    if (!drag || drag.u !== u) return;
    const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
    const v = Math.hypot(e.clientX - drag.lx, e.clientY - drag.ly);
    drag.lx = e.clientX; drag.ly = e.clientY;
    kick(u, Math.min(0.03, v * 0.0011));
    u.globe.style.transform = `translate(${clamp(dx * 0.4, -40, 40)}px, ${clamp(dy * 0.4, -30, 30)}px) rotate(${clamp(dx * 0.09, -14, 14)}deg)`;
  });
  const end = () => {
    if (!drag || drag.u !== u) return;
    u.globe.classList.remove('held');
    u.globe.style.transform = '';
    if (drag.moved > 8) { u.dragged = true; stats.shakes++; setTimeout(() => { u.dragged = false; }, 50); }
    drag = null;
  };
  u.globe.addEventListener('pointerup', end);
  u.globe.addEventListener('pointercancel', end);
  u.el.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; // let new-tab clicks through
    e.preventDefault();
    if (u.dragged) { u.dragged = false; return; }
    enter(u);
  });
}

// now and then a globe gets restless on its own
setInterval(() => { if (!document.hidden && !reduced) kick(pick(units), 0.008); }, 7000);

const portal = $('#portal');
async function enter(u) {
  const r = u.globe.getBoundingClientRect();
  if (!u.available && await probe(u)) markAvailable(u); // maybe it was just a blip
  if (!u.available) {
    kick(u, 0.03);
    u.globe.animate(
      [{ transform: 'none' }, { transform: 'translateX(-10px) rotate(-5deg)' }, { transform: 'translateX(10px) rotate(5deg)' }, { transform: 'none' }],
      { duration: 380 },
    );
    write(pick(['not yet', 'still being knitted', 'the elves are welding the gates', 'come back later']),
      { x: r.left - 10, y: r.top + r.height * 0.35, mirror: false, size: 48, speed: 7 });
    return;
  }
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const far = Math.hypot(Math.max(cx, VW - cx), Math.max(cy, VH - cy));
  portal.style.background = `radial-gradient(circle at ${cx}px ${cy}px, color-mix(in srgb, ${u.color} 55%, #fff) 0%, ${u.color} 45%, #05060f 130%)`;
  portal.querySelector('span').textContent = u.name;
  portal.style.visibility = 'visible';
  kick(u, 0.06);
  const anim = portal.animate(
    [{ clipPath: `circle(${r.width / 2}px at ${cx}px ${cy}px)` }, { clipPath: `circle(${far}px at ${cx}px ${cy}px)` }],
    { duration: reduced ? 1 : 800, easing: 'cubic-bezier(.7,0,.2,1)', fill: 'forwards' },
  );
  requestAnimationFrame(() => portal.classList.add('go'));
  anim.onfinish = () => setTimeout(() => { location.href = u.href; }, reduced ? 0 : 260);
}
addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  portal.getAnimations().forEach((a) => a.cancel());
  portal.classList.remove('go');
  portal.style.visibility = 'hidden';
});

// is everything actually in stock? only a real 404 counts as "not built yet";
// deploy blips, 5xx, rate limits, offline or file:// all assume it's there.
function probe(u) {
  return fetch(new URL('index.html', new URL(u.href, location.href)), { method: 'HEAD', cache: 'no-store' })
    .then((res) => res.status !== 404)
    .catch(() => true);
}
function markAvailable(u) {
  u.available = true;
  const st = $('.status', u.el);
  st.textContent = '● in stock';
  st.classList.remove('wip');
  $('.plaque span', u.el).textContent = u.tagline;
}
for (const u of units) {
  u.tagline = $('.plaque span', u.el).textContent;
  probe(u).then((ok) => {
    if (ok) return;
    u.available = false;
    const st = $('.status', u.el);
    st.textContent = '● still being knitted';
    st.classList.add('wip');
    $('.plaque span', u.el).textContent = 'under construction';
  });
}

// ───────────────────────────────────────────────────────────── moon

const moon = $('#moon');
const eyes = $$('.eye', moon).map((el) => ({ el, pupil: el.firstElementChild }));
function updateMoon() {
  const mr = moon.getBoundingClientRect();
  const mx = mr.left + mr.width / 2, my = mr.top + mr.height / 2;
  for (const e of eyes) {
    const r = e.el.getBoundingClientRect();
    const dx = ptr.x - (r.left + r.width / 2), dy = ptr.y - (r.top + r.height / 2);
    const a = Math.atan2(dy, dx), m = Math.min(1, Math.hypot(dx, dy) / 250) * 75;
    e.pupil.style.setProperty('--px', `${Math.cos(a) * m}%`);
    e.pupil.style.setProperty('--py', `${Math.sin(a) * m}%`);
  }
  moon.classList.toggle('surprised', melting() || blizzard() || Math.hypot(ptr.x - mx, ptr.y - my) < mr.width * 0.9);
}

// ───────────────────────────────────────────────────────────── title physics

function updateLetters(k) {
  for (const L of letters) {
    const r = L.el.getBoundingClientRect();
    const cx = r.left + r.width / 2 - L.x, cy = r.top + r.height / 2 - L.y;
    const dx = cx - ptr.x, dy = cy - ptr.y, d = Math.hypot(dx, dy) || 1;
    const R = Math.max(130, r.height * 1.15);
    const prox = ptr.inside ? clamp(1 - d / R, 0, 1) : 0;
    const f = prox * prox * 4.5 * k;
    L.vx += (dx / d) * f - L.x * 0.06 * k;
    L.vy += (dy / d) * f - L.y * 0.06 * k;
    const damp = Math.pow(0.84, k);
    L.vx *= damp; L.vy *= damp;
    L.x += L.vx * k; L.y += L.vy * k;
    L.prox += (prox - L.prox) * 0.15;
    if (Math.abs(L.x) + Math.abs(L.y) > 0.05 || L.shown !== 0) {
      L.el.style.transform = `translate(${L.x.toFixed(2)}px, ${L.y.toFixed(2)}px) rotate(${(L.x * 0.18).toFixed(2)}deg)`;
    }
    const q = Math.round(L.prox * 40) / 40;
    if (q !== L.shown) {
      L.shown = q;
      L.el.style.fontVariationSettings = `"opsz" 144, "wght" ${Math.round(600 - 470 * q)}, "SOFT" ${Math.round(100 * q)}, "WONK" ${q > 0.2 ? 1 : 0}`;
    }
  }
}

// ───────────────────────────────────────────────────────────── cursor

const cursor = $('#cursor');
const cursorLabel = cursor.querySelector('span');
let cx = ptr.x, cy = ptr.y;
function updateCursor(k) {
  const e = 1 - Math.pow(1 - 0.35, k);
  cx += (ptr.x - cx) * e; cy += (ptr.y - cy) * e;
  cursor.style.transform = `translate(${cx}px, ${cy}px)`;
  cursor.style.opacity = ptr.inside ? '1' : '0';
  let label = '', size = BR * 2;
  if (ptr.overUI) size = 18;
  else if (ptr.breathing) { label = 'hhhaaaaa'; size = ptr.breathR * 2; }
  else if (ptr.overUnit) { label = drag ? 'SHAKE SHAKE' : 'DRAG TO SHAKE · CLICK TO ENTER'; size = 96; }
  cursor.classList.toggle('label', !!label);
  cursor.classList.toggle('breath', ptr.breathing);
  if (cursorLabel.textContent !== label && label) cursorLabel.textContent = label;
  cursor.style.setProperty('--s', `${size}px`);
}

// ───────────────────────────────────────────────────────────── HUD bits

const mercury = $('#mercury'), gaugeVal = $('#gaugeVal'), clock = $('#clock');
const pad = (n) => String(n).padStart(2, '0');
setInterval(() => {
  const d = new Date();
  clock.textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const pct = Math.round(stats.density * 100);
  mercury.style.height = pct + '%';
  gaugeVal.textContent = pct + '%';
}, 250);

// the favicon is a slowly turning snowflake
{
  const link = $('#favicon');
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  let a = 0;
  setInterval(() => {
    if (document.hidden) return;
    a += 0.35;
    x.clearRect(0, 0, 64, 64);
    x.save(); x.translate(32, 32); x.rotate(a);
    x.strokeStyle = '#bfe6ff'; x.lineWidth = 5; x.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      x.rotate(Math.PI / 3);
      x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -26);
      x.moveTo(0, -15); x.lineTo(-8, -22); x.moveTo(0, -15); x.lineTo(8, -22);
      x.stroke();
    }
    x.restore();
    link.href = c.toDataURL('image/png');
  }, 450);
}

const baseTitle = document.title;
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenAt = performance.now();
    document.title = '❄ the window is fogging up…';
  } else {
    document.title = baseTitle;
    const away = (performance.now() - hiddenAt) / 1000;
    if (away > 3) {
      regrow(Math.min(1, away * 0.04));
      setTimeout(() => write(pick(['welcome back', 'you left', 'we waited', 'oh hi again'])), 600);
    }
  }
});

// ───────────────────────────────────────────────────────────── wipe size

// stickers someone left on the inside of the glass
const dock = document.createElement('div');
dock.className = 'dock';
dock.innerHTML = `
  <div class="sticker tools" role="group" aria-label="Wipe size">
    <button class="sticker-head" type="button">WIPE WITH</button>
    <div class="tool-row">
      <button class="tool" data-r="16" title="fingertip"><i style="--d:8px"></i><span>finger</span></button>
      <button class="tool" data-r="36" title="two fingers"><i style="--d:13px"></i><span>two</span></button>
      <button class="tool" data-r="62" title="palm"><i style="--d:19px"></i><span>palm</span></button>
      <button class="tool" data-r="100" title="sleeve"><i style="--d:26px"></i><span>sleeve</span></button>
      <button class="tool" data-r="160" title="whole forearm"><i style="--d:34px"></i><span>arm</span></button>
    </div>
    <span class="sticker-foot">or press <kbd>[</kbd> <kbd>]</kbd> · <b id="brSize">62</b>px</span>
  </div>
  <div class="sticker ear" aria-label="Secret words">
    <button class="sticker-head" type="button">THE GLASS IS LISTENING <i class="ear-dot"></i></button>
    <div class="ear-line"><span id="earTyped"></span><span id="earGhost"></span><span class="ear-caret"></span></div>
    <div class="chips" id="chips"></div>
    <span class="sticker-foot">type a word anywhere · or tap one</span>
  </div>`;
$('#cursor').before(dock);

const tools = $$('.tool');
const brSize = $('#brSize');
function setBR(r) {
  BR = clamp(Math.round(r), BR_MIN, BR_MAX);
  localStorage.setItem('denj.br', BR);
  brSize.textContent = BR;
  // light up whichever preset is closest
  let best = null, bd = Infinity;
  for (const t of tools) { const d = Math.abs(Math.log(+t.dataset.r / BR)); if (d < bd) { bd = d; best = t; } }
  tools.forEach((t) => t.classList.toggle('on', t === best));
}
tools.forEach((t) => t.addEventListener('click', () => setBR(+t.dataset.r)));
// fold the stickers down to their headings if, opened, they'd sit on top of the shop
// display (measured as if the page were scrolled to the top)
function fitDock() {
  dock.classList.remove('tight');
  const busy = $$('.title, .sub, .globe, .base, .tag').map((el) => el.getBoundingClientRect())
    .map((r) => ({ l: r.left, r: r.right, t: r.top + scrollY, b: r.bottom + scrollY }));
  const hit = $$('.sticker', dock).some((st) => {
    const s = st.getBoundingClientRect();
    return busy.some((o) => s.left < o.r + 12 && s.right > o.l - 12 && s.top < o.b + 12 && s.bottom > o.t - 12);
  });
  dock.classList.toggle('tight', hit);
}
document.fonts.ready.then(fitDock);
// folded stickers open on tap; tapping anywhere else folds them again
$$('.sticker-head').forEach((h) => h.addEventListener('click', () => h.parentElement.classList.toggle('open')));
addEventListener('pointerdown', (e) => {
  $$('.sticker.open').forEach((st) => { if (!st.contains(e.target)) st.classList.remove('open'); });
});
setBR(BR);

// ───────────────────────────────────────────────────────────── secret words

// each secret answers to a few spellings, so near-misses still count
const SECRETS = [
  { id: 'melt', hint: 'm e l _', words: ['melt', 'warm', 'heat', 'thaw', 'fire'] },
  { id: 'blizzard', hint: 'b l i z z _ _ _', words: ['blizzard', 'blizard', 'snow', 'storm'] },
  { id: 'hello', hint: 'h e l l _', words: ['hello', 'hey', 'hiya', 'helo'] },
  { id: 'help', hint: 'h e _ p', words: ['help', 'sos'] },
  { id: 'denj', hint: 'd e n _', words: ['denj', 'sfc', 'shake'] },
];
const found = new Set(JSON.parse(localStorage.getItem('denj.found') || '[]'));

function fire(id) {
  found.add(id);
  localStorage.setItem('denj.found', JSON.stringify([...found]));
  renderChips();
  if (id === 'melt') {
    modes.meltUntil = performance.now() + 12000;
    for (let i = 0; i < 70; i++) setTimeout(() => spawnDrip(rand(0, VW), rand(-10, VH * 0.4), rand(1, 2.2)), i * 60);
    write("ahh it's warm", { mirror: false, size: 70 });
  } else if (id === 'blizzard') {
    modes.blizzardUntil = performance.now() + 15000;
    units.forEach((u) => kick(u, 0.05));
    write('close the door!', { mirror: true, size: 70 });
  } else if (id === 'help') {
    write('no.', { mirror: true, size: 90 });
  } else if (id === 'hello') {
    write('hello yourself', { mirror: true });
  } else if (id === 'denj') {
    for (const L of letters) { L.vx += rand(-60, 60); L.vy += rand(-60, 30); }
    units.forEach((u) => kick(u, 0.04));
  }
}

const chipsEl = $('#chips');
function renderChips() {
  chipsEl.innerHTML = '';
  for (const s of SECRETS) {
    const b = document.createElement('button');
    b.className = 'chip' + (found.has(s.id) ? ' found' : '');
    b.dataset.id = s.id;
    b.textContent = found.has(s.id) ? s.id : s.hint;
    b.title = found.has(s.id) ? `type "${s.id}" again` : 'tap to say it';
    b.addEventListener('click', () => sayIt(s));
    chipsEl.append(b);
  }
}
renderChips();

// what you've typed is echoed on the listening sticker, with the rest of the word
// pencilled in faintly as soon as it looks like you're heading for one
const earTyped = $('#earTyped'), earGhost = $('#earGhost'), earLine = $('.ear-line');
let typed = '', typedAt = 0;
function showTyped() {
  const tail = typed.slice(-14);
  earTyped.textContent = tail;
  let ghost = '', near = null;
  for (let n = Math.min(tail.length, 8); n >= 2 && !near; n--) {
    const end = tail.slice(-n);
    for (const s of SECRETS) {
      const w = s.words.find((w) => w.length > n && w.startsWith(end));
      if (w) { ghost = w.slice(n); near = s.id; break; }
    }
  }
  earGhost.textContent = ghost;
  $$('.chip', chipsEl).forEach((c) => c.classList.toggle('near', c.dataset.id === near));
}

function feed(ch) {
  if (!/[a-z]/.test(ch)) { typed = ''; showTyped(); return; } // a space or symbol starts a new word
  typed = (typed + ch).slice(-24);
  typedAt = performance.now();
  for (const s of SECRETS) {
    if (s.words.some((w) => typed.endsWith(w))) {
      typed = '';
      earTyped.textContent = s.id;
      earGhost.textContent = ' ✓';
      earLine.classList.remove('hit'); void earLine.offsetWidth; earLine.classList.add('hit');
      $$('.chip', chipsEl).forEach((c) => c.classList.remove('near'));
      fire(s.id);
      return;
    }
  }
  showTyped();
}

// tapping a chip "types" the word for you, a letter at a time
let saying = false;
function sayIt(s) {
  if (saying) return;
  saying = true;
  typed = '';
  [...s.id].forEach((ch, i) => setTimeout(() => {
    feed(ch);
    if (i === s.id.length - 1) saying = false;
  }, 90 * i));
}

addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '[' || e.key === ']') { setBR(BR * (e.key === ']' ? 1.18 : 1 / 1.18)); return; }
  if (e.key === 'Backspace') { typed = typed.slice(0, -1); showTyped(); return; }
  if (e.key.length !== 1) return;
  feed(e.key.toLowerCase());
});
// the sticker forgets half-typed words after a while
setInterval(() => { if (typed && performance.now() - typedAt > 6000) { typed = ''; showTyped(); } }, 1000);

// ───────────────────────────────────────────────────────────── receipt

const receipt = $('#receipt');
const RW = 32;
const center = (s) => ' '.repeat(Math.max(0, Math.floor((RW - s.length) / 2))) + s;
const row = (a, b) => { b = String(b); return `${a} ${'.'.repeat(Math.max(1, RW - a.length - b.length - 2))} ${b}`; };
const rule = '-'.repeat(RW);
const big = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'k' : String(Math.round(n));
const barcode = (() => {
  let x = 0, bars = '';
  while (x < 290) {
    const w = pick([1, 1, 2, 3, 4]);
    if (Math.random() < 0.55) bars += `<rect x="${x}" y="0" width="${w}" height="46"/>`;
    x += w + pick([1, 2, 2, 3]);
  }
  return `<svg class="bar" viewBox="0 0 296 46" preserveAspectRatio="none" fill="#23211c">${bars}</svg>`;
})();

function renderReceipt() {
  const secs = Math.floor((performance.now() - stats.start) / 1000);
  const d = new Date();
  const havoc = units.find((u) => u.el.dataset.app === 'havoc');
  const lines = [
    `<b class="big">${center('★ DENJ-SFC ★')}</b>`,
    center('SHOP WINDOW Nº 001'),
    center('OPEN ALWAYS · NEVER STAFFED'),
    rule,
    row('DATE', `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`),
    row('TIME LOITERED', `${pad(Math.floor(secs / 60))}:${pad(secs % 60)}`),
    rule,
    row('GLASS WIPED', big(stats.wiped) + ' px²'),
    row('WINDOW CLEAR NOW', Math.round((1 - stats.density) * 100) + '%'),
    row('BREATHS ON GLASS', stats.breaths),
    row('MESSAGES IN FOG', stats.messages),
    row('FLAKES SETTLED', big(stats.settled)),
    row('SNOW KNOCKED OFF', big(stats.knocked)),
    row('GLOBES SHAKEN', stats.shakes),
    row('POINTER TRAVEL', (stats.dist / 3780).toFixed(2) + ' m'),
    rule,
    'ITEMS ON DISPLAY',
    row('SLOPFEST', '1'),
    row('HOLLY JOLLY HAVOC', havoc?.available === false ? 'SOON' : '1'),
    rule,
    row('SUBTOTAL', '£0.00'),
    row('VAT (VERY ALARMING TAX)', '£0.00'),
    `<b>${row('TOTAL', '£0.00')}</b>`,
    '',
    center('everything here is free.'),
    center('the snow is also free.'),
    '',
    'secret words (just type them):',
    ...SECRETS.map((s) => '   ' + (found.has(s.id) ? `${s.id.toUpperCase()}  ✓` : s.hint)),
    barcode.trim(),
    center('THANK YOU · COME BACK SOON'),
    center('PLEASE DO NOT LICK THE WINDOW'),
  ];
  receipt.innerHTML = lines.join('\n');
}
renderReceipt();
let receiptVisible = false;
new IntersectionObserver(([e]) => {
  receiptVisible = e.isIntersecting;
  if (receiptVisible && !receipt.classList.contains('printed')) {
    renderReceipt();
    setTimeout(() => receipt.classList.add('printed'), 250);
  }
}, { threshold: 0.05 }).observe(receipt.parentElement);
setInterval(() => { if (receiptVisible) renderReceipt(); }, 1000);

// ───────────────────────────────────────────────────────────── loop

function resize() {
  VW = innerWidth; VH = innerHeight;
  resizeFog();
  resizeSnow();
  sizeGlobes();
  fitDock();
}
addEventListener('resize', resize);
resize();

let last = performance.now();
function frame(t) {
  now = t;
  const k = Math.min(3, (t - last) / 16.667);
  last = t;

  if (!reduced) {
    updateLetters(k);
    for (const u of units) updateGlobe(u, k, t);
    updateSnow(k, t);
  }
  updateMoon();

  // fog
  if (melting()) {
    fctx.globalCompositeOperation = 'destination-out';
    fctx.globalAlpha = 0.025 * k;
    fctx.fillRect(0, 0, fog.width, fog.height);
    if (Math.random() < 0.3 * k) spawnDrip(rand(0, VW), rand(-10, VH * 0.5), rand(1, 2));
  } else if (!reduced) {
    regrow(0.0011 * k);
  }
  if (ptr.down && !ptr.downOnUnit && !ptr.movedFar && t - ptr.downAt > 280) {
    if (!ptr.breathing) stats.breaths++;
    ptr.breathing = true;
    ptr.breathR = Math.min(110, ptr.breathR + 0.9 * k);
    fctx.globalCompositeOperation = 'source-over';
    stamp(breathBrush, ptr.x + rand(-3, 3), ptr.y + rand(-3, 3), ptr.breathR, 0.09 * k);
  }
  updateWritings(k);
  updateDrips(k);
  fctx.globalAlpha = 1;
  fctx.globalCompositeOperation = 'source-over';

  updateCursor(k);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// the first message, once the handwriting font has arrived
Promise.race([
  document.fonts.load('700 40px Caveat'),
  new Promise((r) => setTimeout(r, 2500)),
]).then(() => {
  fontReady = true;
  setTimeout(() => {
    fctx.font = '700 84px Caveat, cursive';
    const w = fctx.measureText('wipe me').width;
    write('wipe me', { x: VW / 2 - w / 2, y: VH * 0.3, mirror: false, size: 84, speed: 5 });
    setTimeout(() => write('hold to breathe on me', { y: VH * 0.78, mirror: true, size: 52 }), 5500);
    scheduleMessage();
  }, 700);
});
