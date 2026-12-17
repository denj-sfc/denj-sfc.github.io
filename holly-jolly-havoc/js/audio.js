// All sound is synthesized with the Web Audio API: no audio files.
// Music arrangements are original, built on public-domain carols
// ("Shchedryk"/Carol of the Bells ostinato, 1916, and "Deck the Halls", traditional).

let ctx = null, master, sfxBus, musicBus, comp, reverb, reverbSend, noiseBuf;
const listener = { x: 0, y: 0, z: 0, yaw: 0 };
const vol = { master: 0.8, music: 0.5, sfx: 0.9 };

function init() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return false; }
  comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.2;
  master = ctx.createGain(); master.gain.value = vol.master;
  master.connect(comp).connect(ctx.destination);
  sfxBus = ctx.createGain(); sfxBus.gain.value = vol.sfx; sfxBus.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = vol.music * 0.55; musicBus.connect(master);
  // simple generated reverb
  reverb = ctx.createConvolver();
  const len = ctx.sampleRate * 2.2, ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  }
  reverb.buffer = ir;
  reverbSend = ctx.createGain(); reverbSend.gain.value = 0.35;
  reverbSend.connect(reverb).connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const nd = noiseBuf.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  return true;
}

export const audio = {
  unlock: init,
  get ready() { return !!ctx; },
  setVolumes(m, mu, s) {
    vol.master = m; vol.music = mu; vol.sfx = s;
    if (!ctx) return;
    master.gain.setTargetAtTime(m, ctx.currentTime, 0.05);
    musicBus.gain.setTargetAtTime(mu * 0.55, ctx.currentTime, 0.05);
    sfxBus.gain.setTargetAtTime(s, ctx.currentTime, 0.05);
  },
  setListener(x, y, z, yaw) { listener.x = x; listener.y = y; listener.z = z; listener.yaw = yaw; },
  play(name, opts = {}) {
    if (!ctx || ctx.state !== 'running') return;
    const fn = SFX[name];
    if (!fn) return;
    let out = sfxBus, g = opts.vol ?? 1;
    if (opts.pos) {
      const dx = opts.pos.x - listener.x, dz = opts.pos.z - listener.z, dy = opts.pos.y - listener.y;
      const d = Math.hypot(dx, dy, dz);
      g *= 1 / (1 + d * 0.09);
      if (g < 0.02) return;
      const ang = Math.atan2(dx, -dz) + listener.yaw; // relative angle
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.max(-0.85, Math.min(0.85, Math.sin(ang) * Math.min(1, d / 4)));
      pan.connect(sfxBus);
      out = pan;
    }
    const gain = ctx.createGain(); gain.gain.value = g; gain.connect(out);
    fn(ctx.currentTime, gain, opts.pitch ?? 1);
  },
  music(track, force = false) { if (force) music.track = null; music.set(track); },
  setIntensity(v) { music.intensity = v; },
};

// ------------------------------------------------------------------ synthesis primitives
function osc(t, out, type, f0, f1, dur, v, attack = 0.002) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t);
  if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(15, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(v, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + dur + 0.05);
  return o;
}
function nz(t, out, dur, v, type = 'lowpass', f0 = 1000, f1 = null, q = 0.7, attack = 0.002) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(f0, t); f.Q.value = q;
  if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(v, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(out);
  s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
}
// Bell: inharmonic sine partials with exponential decay.
function bell(t, out, f, dur, v, wet = 0.5) {
  const parts = [[1, 1], [2.76, 0.45], [5.4, 0.25], [8.93, 0.12], [0.5, 0.2]];
  const g = ctx.createGain(); g.gain.value = 1; g.connect(out);
  if (wet && reverbSend) { const s = ctx.createGain(); s.gain.value = wet; g.connect(s).connect(reverbSend); }
  for (const [r, a] of parts) osc(t, g, 'sine', f * r, null, dur / Math.sqrt(r), v * a, 0.002);
}
function sleighBells(t, out, v) {
  for (let i = 0; i < 3; i++) nz(t + i * 0.012, out, 0.07, v * (1 - i * 0.25), 'highpass', 6500 + Math.random() * 2000, null, 1);
  osc(t, out, 'sine', 5200 + Math.random() * 600, null, 0.05, v * 0.15);
}

const SFX = {
  pistol(t, o, p) { nz(t, o, 0.12, 0.5, 'bandpass', 2200 * p, 600, 0.8); osc(t, o, 'square', 600 * p, 150, 0.08, 0.12); osc(t, o, 'sine', 140, 60, 0.12, 0.4); },
  smg(t, o, p) { nz(t, o, 0.09, 0.35, 'lowpass', 1800 * p, 500, 1); osc(t, o, 'sine', 220 * p, 90, 0.07, 0.35); },
  shotgun(t, o) { nz(t, o, 0.45, 0.9, 'lowpass', 2400, 300, 0.7); osc(t, o, 'sine', 110, 40, 0.3, 0.7); nz(t + 0.02, o, 0.2, 0.25, 'highpass', 3000, null, 0.5); },
  launcher(t, o) { nz(t, o, 0.5, 0.45, 'bandpass', 500, 2600, 2); osc(t, o, 'sawtooth', 120, 420, 0.3, 0.12); osc(t, o, 'sine', 90, 50, 0.2, 0.5); },
  rail(t, o) {
    osc(t, o, 'sine', 2400, 180, 0.5, 0.35); nz(t, o, 0.35, 0.35, 'highpass', 4000, 1500, 0.5);
    for (const f of [1568, 2093, 2637]) osc(t + 0.02, o, 'triangle', f, null, 0.7, 0.06);
  },
  rifle(t, o, p) { nz(t, o, 0.14, 0.55, 'bandpass', 1600 * p, 500, 0.9); osc(t, o, 'square', 420 * p, 120, 0.07, 0.1); osc(t, o, 'sine', 120, 50, 0.14, 0.45); },
  ray(t, o, p) { osc(t, o, 'sawtooth', 1400 * p, 300, 0.18, 0.1); osc(t, o, 'sine', 2200 * p, 600, 0.22, 0.14); nz(t, o, 0.12, 0.22, 'bandpass', 4000, 1500, 2); },
  click(t, o) { osc(t, o, 'square', 1800, null, 0.03, 0.08); },
  reload(t, o) { nz(t, o, 0.05, 0.3, 'bandpass', 3000, null, 3); osc(t + 0.12, o, 'square', 900, 500, 0.05, 0.08); nz(t + 0.25, o, 0.05, 0.35, 'bandpass', 2200, null, 3); },
  shell(t, o) { nz(t, o, 0.05, 0.3, 'bandpass', 2500, null, 4); osc(t + 0.03, o, 'triangle', 700, 400, 0.05, 0.08); },
  swap(t, o) { nz(t, o, 0.08, 0.2, 'bandpass', 1500, 3000, 2); },
  hit(t, o, p) { nz(t, o, 0.08, 0.45, 'bandpass', 1400 * p, 500, 1.5); osc(t, o, 'triangle', 1100 * p, 800, 0.05, 0.08); },
  headshot(t, o) { bell(t, o, 1568, 0.5, 0.18, 0.2); nz(t, o, 0.06, 0.4, 'highpass', 3000); },
  kill(t, o, p) { nz(t, o, 0.25, 0.6, 'lowpass', 2500 * p, 300, 0.8); osc(t, o, 'sine', 300 * p, 80, 0.2, 0.4); bell(t + 0.03, o, 1318 * p, 0.35, 0.08, 0.3); },
  crunch(t, o, p) { nz(t, o, 0.18, 0.55, 'lowpass', 3200 * p, 700, 1); nz(t + 0.03, o, 0.12, 0.3, 'bandpass', 900 * p, null, 2); },
  hurt(t, o) { osc(t, o, 'sawtooth', 170, 70, 0.25, 0.25); nz(t, o, 0.2, 0.4, 'lowpass', 900, 200, 1); },
  armorHit(t, o) { osc(t, o, 'triangle', 600, 300, 0.15, 0.2); nz(t, o, 0.15, 0.3, 'bandpass', 2500, null, 3); },
  explode(t, o) {
    nz(t, o, 1.2, 1.0, 'lowpass', 1800, 120, 0.7, 0.004); osc(t, o, 'sine', 90, 30, 0.8, 0.9);
    nz(t, o, 0.25, 0.4, 'highpass', 2500, null, 0.5);
    for (let i = 0; i < 6; i++) bell(t + 0.05 + Math.random() * 0.3, o, 1200 + Math.random() * 1800, 0.4, 0.04, 0.5);
  },
  snowSplat(t, o, p) { nz(t, o, 0.2, 0.5, 'lowpass', 1600 * p, 300, 1); },
  step(t, o, p) { nz(t, o, 0.09, 0.22, 'bandpass', 1800 * p + Math.random() * 600, 700, 1.4); },
  jump(t, o) { nz(t, o, 0.12, 0.25, 'bandpass', 1400, 900, 1); },
  land(t, o) { nz(t, o, 0.16, 0.45, 'lowpass', 1500, 300, 1); osc(t, o, 'sine', 120, 60, 0.1, 0.25); },
  dash(t, o) { nz(t, o, 0.3, 0.45, 'bandpass', 600, 3500, 1.2); sleighBells(t, o, 0.25); },
  slide(t, o) { nz(t, o, 0.75, 0.42, 'lowpass', 2600, 500, 0.8, 0.02); nz(t, o, 0.6, 0.18, 'highpass', 5000, 2500, 0.6, 0.01); osc(t, o, 'sine', 110, 70, 0.2, 0.25); },
  slideCancel(t, o) { nz(t, o, 0.14, 0.3, 'bandpass', 900, 2400, 1.4); sleighBells(t + 0.02, o, 0.12); },
  // map: doors, barricades, machines
  door(t, o) { nz(t, o, 0.6, 0.55, 'lowpass', 900, 200, 0.8); osc(t, o, 'sine', 90, 50, 0.5, 0.4); sleighBells(t + 0.1, o, 0.3); [784, 988, 1319].forEach((f, i) => bell(t + 0.15 + i * 0.06, o, f, 0.5, 0.08, 0.4)); },
  boardBreak(t, o, p) { nz(t, o, 0.14, 0.6, 'bandpass', 1300 * p, 500, 1.4); osc(t, o, 'triangle', 260 * p, 110, 0.1, 0.25); nz(t + 0.04, o, 0.1, 0.35, 'highpass', 2600, null, 1); },
  hammer(t, o, p) { osc(t, o, 'triangle', 820 * p, 400, 0.06, 0.3); nz(t, o, 0.06, 0.4, 'bandpass', 2400 * p, null, 3); osc(t + 0.12, o, 'triangle', 860 * p, 420, 0.05, 0.22); },
  drink(t, o) { for (let i = 0; i < 4; i++) osc(t + i * 0.13, o, 'sine', 320 + i * 30, 180, 0.1, 0.18); [659, 880, 1319].forEach((f, i) => bell(t + 0.6 + i * 0.07, o, f, 0.5, 0.08, 0.4)); },
  powerOn(t, o) { osc(t, o, 'sawtooth', 40, 220, 1.6, 0.25, 0.2); nz(t, o, 1.4, 0.3, 'bandpass', 200, 2200, 1.5, 0.4); bell(t + 1.4, o, 1047, 1.2, 0.15, 0.6); bell(t + 1.5, o, 1568, 1.2, 0.12, 0.6); },
  boxOpen(t, o) { for (let i = 0; i < 14; i++) bell(t + i * 0.22, o, [1047, 1175, 1319, 1568, 1760, 1319, 1175][i % 7], 0.25, 0.06, 0.15); sleighBells(t, o, 0.4); },
  boxDone(t, o) { [784, 1047, 1319, 1568].forEach((f, i) => bell(t + i * 0.05, o, f, 0.7, 0.12, 0.5)); },
  forge(t, o) { for (let i = 0; i < 3; i++) { osc(t + i * 0.35, o, 'triangle', 1400, 900, 0.08, 0.35); nz(t + i * 0.35, o, 0.1, 0.5, 'bandpass', 3500, null, 3); } nz(t + 1.1, o, 0.8, 0.35, 'lowpass', 1200, 200, 1); [523, 784, 1047, 1568].forEach((f, i) => bell(t + 1.2 + i * 0.08, o, f, 0.9, 0.12, 0.6)); },
  nuke(t, o) { osc(t, o, 'sine', 70, 30, 1.6, 0.9); nz(t, o, 1.6, 0.9, 'lowpass', 1600, 80, 0.6); [1047, 1319, 1568, 2093].forEach((f, i) => bell(t + 0.3 + i * 0.1, o, f, 1, 0.12, 0.6)); },
  melee(t, o) { nz(t, o, 0.18, 0.4, 'bandpass', 800, 2500, 1.5); },
  meleeHit(t, o) { osc(t, o, 'sine', 160, 60, 0.15, 0.6); nz(t, o, 0.15, 0.5, 'lowpass', 2000, 300); bell(t, o, 880, 0.3, 0.05, 0.1); },
  throw(t, o) { nz(t, o, 0.2, 0.3, 'bandpass', 700, 2000, 1.5); },
  bounce(t, o) { osc(t, o, 'triangle', 1400 + Math.random() * 400, 900, 0.08, 0.12); },
  pickup(t, o) { [784, 988, 1175].forEach((f, i) => bell(t + i * 0.05, o, f, 0.4, 0.09, 0.3)); },
  health(t, o) { [523, 659, 784, 1047].forEach((f, i) => osc(t + i * 0.05, o, 'triangle', f, null, 0.25, 0.15)); },
  powerup(t, o) { [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => bell(t + i * 0.06, o, f, 0.6, 0.08, 0.5)); sleighBells(t, o, 0.4); },
  coin(t, o) { osc(t, o, 'square', 1319, null, 0.07, 0.06); osc(t + 0.06, o, 'square', 1760, null, 0.15, 0.06); },
  buy(t, o) { [1047, 1319, 1568].forEach((f, i) => bell(t + i * 0.04, o, f, 0.5, 0.1, 0.4)); },
  deny(t, o) { osc(t, o, 'square', 220, 180, 0.15, 0.1); osc(t + 0.12, o, 'square', 180, 150, 0.2, 0.1); },
  ui(t, o) { osc(t, o, 'triangle', 880, null, 0.06, 0.1); },
  waveStart(t, o) {
    for (const f of [196, 247, 294]) osc(t, o, 'sawtooth', f, null, 1.2, 0.05, 0.08);
    bell(t, o, 392, 2.5, 0.25, 0.7); bell(t + 0.3, o, 294, 2.5, 0.2, 0.7);
  },
  waveClear(t, o) {
    [659, 659, 659, 0, 659, 659, 659, 0, 659, 784, 523, 587, 659].forEach((f, i) => { if (f) bell(t + i * 0.11, o, f * 2, 0.5, 0.1, 0.4); });
    for (let i = 0; i < 10; i++) sleighBells(t + i * 0.12, o, 0.3);
  },
  boss(t, o) { bell(t, o, 98, 4, 0.5, 0.8); osc(t, o, 'sawtooth', 55, 45, 2.5, 0.2, 0.3); nz(t, o, 2.5, 0.3, 'lowpass', 400, 80, 1, 0.5); },
  gameOver(t, o) { [392, 349, 311, 262, 196].forEach((f, i) => bell(t + i * 0.35, o, f, 1.6, 0.2, 0.7)); },
  // enemies
  growl(t, o, p) { const g = osc(t, o, 'sawtooth', 95 * p, 70 * p, 0.6, 0.12, 0.08); void g; nz(t, o, 0.5, 0.12, 'bandpass', 500 * p, null, 3, 0.1); },
  squeak(t, o, p) { osc(t, o, 'sine', 1500 * p, 2400 * p, 0.08, 0.12); osc(t + 0.09, o, 'sine', 1900 * p, 1300 * p, 0.08, 0.1); },
  tick(t, o) { bell(t, o, 2093, 0.15, 0.12, 0); },
  aim(t, o) { osc(t, o, 'sine', 400, 1600, 1.0, 0.07, 0.1); },
  musket(t, o) { nz(t, o, 0.5, 0.8, 'lowpass', 2600, 200, 0.7); osc(t, o, 'sine', 120, 40, 0.3, 0.6); },
  snort(t, o) { nz(t, o, 0.35, 0.5, 'bandpass', 700, 300, 2); nz(t + 0.4, o, 0.3, 0.45, 'bandpass', 800, 300, 2); },
  stomp(t, o) { osc(t, o, 'sine', 70, 35, 0.3, 0.8); nz(t, o, 0.25, 0.5, 'lowpass', 600, 100); },
  roar(t, o, p) {
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(400, t); f.frequency.linearRampToValueAtTime(900, t + 0.6); f.frequency.linearRampToValueAtTime(300, t + 1.4); f.Q.value = 2; f.connect(o);
    for (const d of [0, 3, -4]) osc(t, f, 'sawtooth', 75 * p + d, 55 * p + d, 1.5, 0.5, 0.1);
    nz(t, o, 1.4, 0.3, 'bandpass', 600, 250, 1, 0.1);
  },
  laugh(t, o) {
    // a deep, menacing "ho ho ho"
    for (let i = 0; i < 3; i++) {
      const tt = t + i * 0.32;
      const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 450; f1.Q.value = 5; f1.connect(o);
      const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 800; f2.Q.value = 6; f2.connect(o);
      const s = osc(tt, f1, 'sawtooth', 95 - i * 6, 80 - i * 6, 0.26, 0.9, 0.02);
      const s2 = osc(tt, f2, 'sawtooth', 95 - i * 6, 80 - i * 6, 0.26, 0.5, 0.02);
      void s; void s2;
      nz(tt, o, 0.08, 0.2, 'bandpass', 1500, null, 1);
    }
  },
  teleport(t, o) { nz(t, o, 0.6, 0.5, 'bandpass', 3000, 200, 2); osc(t, o, 'sine', 1200, 100, 0.5, 0.15); },
  chain(t, o) { for (let i = 0; i < 6; i++) bell(t + i * 0.03, o, 2500 + Math.random() * 1500, 0.12, 0.05, 0); nz(t, o, 0.3, 0.4, 'highpass', 2000, null, 1); },
  slamWarn(t, o) { osc(t, o, 'sawtooth', 60, 120, 0.9, 0.15, 0.3); },
  // the quest
  silverBell(t, o, p) { bell(t, o, 880 * p, 2.6, 0.24, 0.9); bell(t + 0.004, o, 1320 * p, 1.6, 0.08, 0.7); sleighBells(t, o, 0.12); },
  bellPeal(t, o) {
    // the opening of "Silent Night" (Gruber, 1818) on church bells
    const n = [[392, 0], [440, 0.6], [392, 0.8], [330, 1.2], [392, 2.4], [440, 3.0], [392, 3.2], [330, 3.6], [587, 4.8], [587, 5.6], [494, 6.0], [523, 7.2], [523, 8.0], [392, 8.4]];
    for (const [f, d] of n) { bell(t + d * 0.62, o, f * 2, 2.4, 0.2, 0.9); bell(t + d * 0.62, o, f, 1.8, 0.07, 0.9); }
  },
  quest(t, o) { osc(t, o, 'sine', 65, 65, 2.2, 0.25, 0.4); [523, 659, 784, 988, 1319].forEach((f, i) => bell(t + 0.1 + i * 0.16, o, f, 1.6, 0.09, 0.9)); },
  soul(t, o) { osc(t, o, 'sine', 500, 1500, 0.5, 0.08, 0.05); bell(t + 0.45, o, 1760, 0.6, 0.05, 0.7); nz(t, o, 0.5, 0.08, 'bandpass', 3000, 6000, 3, 0.1); },
  crystal(t, o, p) { nz(t, o, 0.35, 0.5, 'highpass', 3500 * p, null, 1); for (let i = 0; i < 7; i++) bell(t + i * 0.025, o, (2500 + Math.random() * 2500) * p, 0.4, 0.06, 0.4); osc(t, o, 'triangle', 900 * p, 300, 0.2, 0.15); },
  shield(t, o) { osc(t, o, 'sawtooth', 70, 140, 1.2, 0.16, 0.2); bell(t + 0.2, o, 1976, 1.5, 0.1, 0.8); nz(t, o, 1, 0.25, 'bandpass', 4000, 800, 3, 0.3); },
  letter(t, o) { for (let i = 0; i < 3; i++) nz(t + i * 0.08, o, 0.12, 0.25, 'bandpass', 2600 + i * 400, 1500, 1.2); },
  fuse(t, o) { for (let i = 0; i < 4; i++) bell(t + i * 0.1, o, 2637, 0.1, 0.1, 0); },
};

// ------------------------------------------------------------------ music sequencer
const N = (name) => {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  return 440 * Math.pow(2, (base + (+m[3] + 1) * 12 - 69) / 12);
};

function pluck(t, out, f, dur, v, type = 'triangle') {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = f;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.05);
}
function bass(t, out, f, dur, v) {
  const o = ctx.createOscillator(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
  o.type = 'sawtooth'; o.frequency.value = f;
  fl.type = 'lowpass'; fl.frequency.setValueAtTime(900, t); fl.frequency.exponentialRampToValueAtTime(180, t + dur); fl.Q.value = 4;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.01); g.gain.setValueAtTime(v, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(fl).connect(g).connect(out); o.start(t); o.stop(t + dur + 0.05);
}
function pad(t, out, freqs, dur, v) {
  const g = ctx.createGain(), fl = ctx.createBiquadFilter();
  fl.type = 'lowpass'; fl.frequency.value = 1100;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + dur * 0.3); g.gain.linearRampToValueAtTime(0.0001, t + dur);
  fl.connect(g); g.connect(out);
  const s = ctx.createGain(); s.gain.value = 0.6; g.connect(s).connect(reverbSend);
  for (const f of freqs) for (const det of [-6, 6]) {
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
    o.connect(fl); o.start(t); o.stop(t + dur + 0.05);
  }
}
function kick(t, out, v) { osc(t, out, 'sine', 140, 40, 0.25, v); }
function snare(t, out, v) { nz(t, out, 0.18, v, 'bandpass', 1800, null, 0.8); osc(t, out, 'triangle', 220, 150, 0.08, v * 0.4); }

// Combat: Shchedryk ostinato in G minor, 3/4, steps are eighth notes (6 per bar).
const CHORDS_COMBAT = [['G2', ['G3', 'Bb3', 'D4']], ['F2', ['F3', 'Bb3', 'D4']], ['Eb2', ['Eb3', 'G3', 'Bb3']], ['D2', ['D3', 'F#3', 'A3']]];
function combatStep(step, t, spb, boss) {
  const bar = Math.floor(step / 6), s = step % 6, section = Math.floor(bar / 8) % 4;
  const I = music.intensity;
  const ost = [['Bb4', 2], null, ['A4', 1], ['Bb4', 1], ['G4', 2], null];
  const e = ost[s];
  const oct = section === 2 ? 2 : 1;
  if (e) {
    const f = N(e[0]) * oct;
    pluck(t, musicBus, f, spb * e[1] * 1.6, 0.09, 'triangle');
    bell(t, musicBus, f * 2, spb * 3, 0.02, 0.3);
    if (section >= 1) { // parallel line a third below
      const third = { Bb4: 'G4', A4: 'F4', G4: 'Eb4' }[e[0]];
      if (section === 3 || bar % 2 === 1) pluck(t, musicBus, N(third) * oct, spb * e[1] * 1.4, 0.05, 'square');
    }
  }
  const ch = CHORDS_COMBAT[Math.floor(bar / 2) % 4];
  if (s === 0) {
    bass(t, musicBus, N(ch[0]), spb * 3, 0.16);
    if (bar % 2 === 0) pad(t, musicBus, ch[1].map(N), spb * 12, 0.025 + I * 0.02);
    kick(t, musicBus, 0.5);
  }
  if (s === 3) bass(t, musicBus, N(ch[0]) * 1.5, spb * 2, 0.11);
  if (I > 0.3 || boss) {
    if (s === 4 && bar % 2 === 1) snare(t, musicBus, 0.25);
    if (boss && (s === 2 || s === 4)) kick(t, musicBus, 0.35);
    sleighBells(t, musicBus, s % 2 === 0 ? 0.08 : 0.04);
  }
  if (I > 0.65 && s === 5) snare(t, musicBus, 0.12);
}

// Calm: music-box "Deck the Halls" in C major, 4/4, steps are eighth notes (8 per bar).
const DECK = [
  ['G4', 3], ['F4', 1], ['E4', 2], ['D4', 2], ['C4', 2], ['D4', 2], ['E4', 2], ['C4', 2],
  ['D4', 1], ['E4', 1], ['F4', 1], ['D4', 1], ['E4', 3], ['D4', 1], ['C4', 2], ['B3', 2], ['C4', 4],
  ['G4', 3], ['F4', 1], ['E4', 2], ['D4', 2], ['C4', 2], ['D4', 2], ['E4', 2], ['C4', 2],
  ['D4', 1], ['E4', 1], ['F4', 1], ['D4', 1], ['E4', 3], ['D4', 1], ['C4', 2], ['B3', 2], ['C4', 4],
  ['D4', 3], ['E4', 1], ['F4', 2], ['D4', 2], ['E4', 3], ['F4', 1], ['G4', 2], ['D4', 2],
  ['E4', 1], ['F#4', 1], ['G4', 2], ['A4', 1], ['B4', 1], ['C5', 2], ['B4', 2], ['A4', 2], ['G4', 4],
  ['G4', 3], ['F4', 1], ['E4', 2], ['D4', 2], ['C4', 2], ['D4', 2], ['E4', 2], ['C4', 2],
  ['A4', 1], ['A4', 1], ['A4', 1], ['A4', 1], ['G4', 3], ['F4', 1], ['E4', 2], ['D4', 2], ['C4', 4],
];
const DECK_TIMELINE = (() => { const m = new Map(); let s = 0; for (const [n, d] of DECK) { m.set(s, [n, d]); s += d; } return { m, len: s }; })();
const DECK_BASS = ['C3', 'G2', 'C3', 'G2', 'C3', 'G2', 'C3', 'C3', 'G2', 'C3', 'D3', 'G2', 'C3', 'C3', 'F2', 'C3'];
function calmStep(step, t, spb) {
  const s = step % DECK_TIMELINE.len;
  const e = DECK_TIMELINE.m.get(s);
  if (e) {
    bell(t, musicBus, N(e[0]) * 2, spb * e[1] * 2.5, 0.06, 0.6);
    pluck(t, musicBus, N(e[0]), spb * e[1] * 1.5, 0.05, 'sine');
  }
  const bar = Math.floor(s / 8);
  if (s % 8 === 0) {
    const b = N(DECK_BASS[bar % DECK_BASS.length]);
    pluck(t, musicBus, b, spb * 4, 0.12, 'sine');
    pad(t, musicBus, [b * 2, b * 2.52, b * 3], spb * 8, 0.012);
  }
  if (s % 8 === 4) pluck(t, musicBus, N(DECK_BASS[bar % DECK_BASS.length]) * 1.5, spb * 3, 0.06, 'sine');
  if (s % 2 === 1) sleighBells(t, musicBus, 0.025);
}

const music = {
  track: null, step: 0, next: 0, timer: null, intensity: 0,
  set(track) {
    if (track === this.track) return;
    this.track = track;
    this.step = 0;
    if (!ctx) return;
    if (musicBus) { // quick duck to avoid overlapping tails
      musicBus.gain.cancelScheduledValues(ctx.currentTime);
      musicBus.gain.setValueAtTime(0, ctx.currentTime);
      musicBus.gain.linearRampToValueAtTime(vol.music * 0.55, ctx.currentTime + 0.6);
    }
    this.next = ctx.currentTime + 0.1;
    if (!this.timer) this.timer = setInterval(() => this.tick(), 25);
  },
  tick() {
    if (!ctx || !this.track || ctx.state !== 'running') return;
    const boss = this.track === 'boss';
    const bpm = this.track === 'calm' ? 112 : boss ? 186 : 168;
    const spb = 60 / bpm / 2; // seconds per eighth
    while (this.next < ctx.currentTime + 0.12) {
      if (this.track === 'calm') calmStep(this.step, this.next, spb);
      else combatStep(this.step, this.next, spb, boss);
      this.next += spb;
      this.step++;
    }
  },
};
