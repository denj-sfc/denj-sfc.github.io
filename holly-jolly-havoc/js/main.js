import * as THREE from 'three';
import { generateTextures } from './textures.js';
import { Game } from './game.js';
import { Enemy, TYPE_KEYS } from './enemies.js';
import { Input } from './input.js';
import { audio } from './audio.js';
import { setupMultiplayer } from './lobby.js';
import { Cheats } from './cheats.js';
import { loadChronicleRecord, CHRONICLE_COUNT } from './chronicles.js';
import { VERSION_LABEL, DATE } from './version.js';

const $ = (id) => document.getElementById(id);

// version label on the loading screen, menu and pause screen
for (const el of document.querySelectorAll('[data-ver]')) { el.textContent = VERSION_LABEL; el.title = `Updated ${DATE}`; }

// ------------------------------------------------------------------ settings
const DEFAULTS = { sens: 1, fov: 80, vol: 0.8, music: 0.5, sfx: 0.9, quality: 2, autoRes: true, invertY: false, showFps: false, difficulty: 'naughty' };
let settings = { ...DEFAULTS };
try { Object.assign(settings, JSON.parse(localStorage.getItem('hjh-settings') || '{}')); } catch { /* ignore */ }
// first visit: High everywhere auto resolution can keep it smooth; Medium on phones
// and tablets, and on machines with only a couple of cores
if (localStorage.getItem('hjh-settings') === null && (matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency || 8) <= 2)) settings.quality = 1;
const saveSettings = () => { try { localStorage.setItem('hjh-settings', JSON.stringify(settings)); } catch { /* ignore */ } };

// ------------------------------------------------------------------ renderer
const canvas = $('game');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (e) {
  $('load-text').textContent = 'WebGL is not available in this browser, so the game cannot run.';
  throw e;
}
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

await generateTextures(renderer.capabilities.getMaxAnisotropy(), (p, label) => {
  $('load-fill').style.width = Math.round(p * 92) + '%';
  $('load-text').textContent = label + '…';
});
$('load-text').textContent = 'Building the village…';
await new Promise((r) => setTimeout(r, 0));

const game = new Game(renderer, settings);
const input = new Input(canvas);
game.input = input;
game.cheats = new Cheats(game, input);
window.HJH = { game, THREE };

// warm up shaders so the first frame of play doesn't hitch: every enemy type and
// every gun too, not only what's on screen now (compiled in parallel where the
// browser can)
game.update(0.016);
$('load-text').textContent = 'Preparing shaders…';
{
  const far = new THREE.Vector3(0, 0, 5000);
  const dummies = TYPE_KEYS.map((k) => new Enemy(game, k, far, { puppet: true }));
  const shown = Object.values(game.arsenal.models).map((m) => m.g).filter((g) => !g.visible);
  for (const g of shown) g.visible = true;
  // High and Ultra draw into the post-processing target, and shaders built for
  // a target differ from ones for the screen (no tone mapping), so compile for that
  if (settings.quality >= 2) renderer.setRenderTarget(game.composer.renderTarget1);
  try {
    await renderer.compileAsync(game.scene, game.camera);
    await renderer.compileAsync(game.vmScene, game.vmCamera);
  } catch { /* older browsers: compiled on first use instead */ }
  renderer.setRenderTarget(null);
  // and the shadow map's depth shaders, by drawing one frame now
  game.render();
  for (const g of shown) g.visible = false;
  for (const e of dummies) e.dispose();
}
$('load-fill').style.width = '100%';

// ------------------------------------------------------------------ screens
const screens = ['menu', 'howto', 'settings', 'pause', 'gift', 'gameover', 'mp', 'lobby'];
let returnTo = 'menu';
function show(id) { for (const s of screens) $(s).classList.toggle('hidden', s !== id); }
// sub-screens (settings, how to play) replace the screen they were opened from and
// hand control back to it when closed
function showOverlay(id, from) { returnTo = from; $(from).classList.add('hidden'); $(id).classList.remove('hidden'); }
function closeOverlay(id) {
  $(id).classList.add('hidden');
  if (returnTo === 'pause' && !(game.state === 'playing' && game.paused && !input.locked)) return;
  $(returnTo).classList.remove('hidden');
}

function refreshBest() {
  const parts = [];
  for (const [k, name] of [['nice', 'Nice'], ['naughty', 'Naughty'], ['krampus', 'Krampus']]) {
    try {
      const b = JSON.parse(localStorage.getItem('hjh-best-' + k) || 'null');
      if (b) parts.push(`${name}: <b>${b.score.toLocaleString()}</b> (wave ${b.wave})`);
    } catch { /* ignore */ }
  }
  $('best').innerHTML = parts.length ? '★ Best · ' + parts.join(' · ') : '';
  try {
    const q = JSON.parse(localStorage.getItem('hjh-quest') || 'null');
    if (q?.done) $('best').innerHTML += `<div class="quest">🔔 Silent Night complete${q.done > 1 ? ` ×${q.done}` : ''}${q.best ? ` · best ${Math.floor(q.best / 60)}:${String(q.best % 60).padStart(2, '0')}` : ''}${q.warm ? ` · 🧤 true ending${q.warm > 1 ? ` ×${q.warm}` : ''}` : ''}</div>`;
  } catch { /* ignore */ }
  const c = loadChronicleRecord();
  if (c.seen?.length) $('best').innerHTML += `<div class="quest">📖 Chronicles found: ${Math.min(c.seen.length, CHRONICLE_COUNT)}/${CHRONICLE_COUNT}${c.done ? ' · complete' : ''}</div>`;
}

let difficulty = settings.difficulty || 'naughty';
document.querySelectorAll('.diff').forEach((b) => {
  b.classList.toggle('selected', b.dataset.diff === difficulty);
  b.addEventListener('click', () => {
    difficulty = b.dataset.diff;
    settings.difficulty = difficulty; saveSettings();
    document.querySelectorAll('.diff').forEach((x) => x.classList.toggle('selected', x === b));
    audio.unlock(); audio.play('ui');
  });
});

function unlockAudio() {
  const fresh = !audio.ready;
  audio.unlock();
  audio.setVolumes(settings.vol, settings.music, settings.sfx);
  if (fresh) audio.music('calm', true);
}
addEventListener('pointerdown', unlockAudio, { once: true });
addEventListener('keydown', unlockAudio, { once: true });

function play() {
  unlockAudio();
  show(null);
  game.paused = false;
  game.start(difficulty);
  input.lock();
}
$('btn-play').addEventListener('click', play);
$('btn-howto').addEventListener('click', () => { audio.play('ui'); showOverlay('howto', 'menu'); });
$('btn-settings').addEventListener('click', () => { audio.play('ui'); syncSettingsUI(); showOverlay('settings', 'menu'); });
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => {
  audio.play('ui');
  closeOverlay(b.dataset.close);
}));
addEventListener('keydown', (e) => {
  if (e.code !== 'Escape' || e.repeat) return;
  for (const id of ['settings', 'howto']) if (!$(id).classList.contains('hidden')) { closeOverlay(id); return; }
});

// pause / resume
$('btn-resume').addEventListener('click', () => { input.lock(); });
$('btn-pause-settings').addEventListener('click', () => { syncSettingsUI(); showOverlay('settings', 'pause'); });
$('btn-pause-howto').addEventListener('click', () => showOverlay('howto', 'pause'));
$('btn-quit').addEventListener('click', () => (game.mp ? MP.leave() : toMenu()));
canvas.addEventListener('click', () => { if (game.state === 'playing' && !game.modal && !input.locked) input.lock(); });

document.addEventListener('pointerlockchange', () => {
  if (input.locked) {
    game.paused = false;
    $('pause').classList.add('hidden');
    $('settings').classList.add('hidden');
    $('howto').classList.add('hidden');
  } else if (game.state === 'playing' && !game.modal) {
    game.paused = true;
    $('pause-title').textContent = game.mp ? 'Menu' : 'Paused';
    $('pause-online').classList.toggle('hidden', !game.mp);
    $('btn-quit').textContent = game.mp ? 'Leave Game' : 'Quit to Menu';
    const gifts = game.gifts.summary();
    $('pause-gifts').textContent = gifts ? `Gifts: ${gifts}` : '';
    $('pause-quest').innerHTML = game.quest.log() + game.chronicles.log();
    $('pause').classList.remove('hidden');
  }
});
document.addEventListener('pointerlockerror', () => {
  if (game.state === 'playing' && !game.modal) {
    game.paused = true;
    $('pause-title').textContent = 'Ready?';
    $('pause').classList.remove('hidden');
  }
});

// game over
$('btn-again').addEventListener('click', () => (game.mp ? MP.backToLobby() : play()));
$('btn-menu').addEventListener('click', () => (game.mp ? MP.leave() : toMenu()));
function toMenu() {
  game.cheats.close(false);
  input.unlock();
  game.state = 'menu';
  game.paused = false;
  game.gifts.reset();
  game.clear();
  if (game.mp) { game.mp.dispose(); game.mp = null; }
  game.hud.show(false);
  show('menu');
  refreshBest();
  audio.music('calm');
}

// ------------------------------------------------------------------ multiplayer
const MP = setupMultiplayer({ game, input, show, unlockAudio, toMenu });
$('btn-mp').addEventListener('click', () => { unlockAudio(); audio.play('ui'); MP.open(); });

// ------------------------------------------------------------------ settings UI
const S = {
  sens: ['s-sens', 'v-sens', (v) => (+v).toFixed(2)],
  fov: ['s-fov', 'v-fov', (v) => v + '°'],
  vol: ['s-vol', 'v-vol', (v) => Math.round(v * 100) + '%'],
  music: ['s-music', 'v-music', (v) => Math.round(v * 100) + '%'],
  sfx: ['s-sfx', 'v-sfx', (v) => Math.round(v * 100) + '%'],
};
function syncSettingsUI() {
  for (const [k, [inp, lab, fmt]] of Object.entries(S)) { $(inp).value = settings[k]; $(lab).textContent = fmt(settings[k]); }
  $('s-quality').value = settings.quality;
  $('s-invert').checked = settings.invertY;
  $('s-fps').checked = settings.showFps;
  $('s-autores').checked = settings.autoRes !== false;
}
for (const [k, [inp, lab, fmt]] of Object.entries(S)) {
  $(inp).addEventListener('input', () => {
    settings[k] = +$(inp).value;
    $(lab).textContent = fmt(settings[k]);
    if (k === 'fov') { game.camera.fov = settings.fov; game.camera.updateProjectionMatrix(); game.resize(); }
    audio.setVolumes(settings.vol, settings.music, settings.sfx);
    saveSettings();
  });
}
$('s-quality').addEventListener('change', () => { settings.quality = +$('s-quality').value; game.applyQuality(); saveSettings(); });
$('s-invert').addEventListener('change', () => { settings.invertY = $('s-invert').checked; saveSettings(); });
$('s-fps').addEventListener('change', () => { settings.showFps = $('s-fps').checked; saveSettings(); });
$('s-autores').addEventListener('change', () => { settings.autoRes = $('s-autores').checked; game.applyQuality(); saveSettings(); });

addEventListener('resize', () => game.resize());

// ------------------------------------------------------------------ loop
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const raw = clock.getDelta(), dt = Math.min(raw, 0.05);
  game.update(dt);
  game.render();
  if (!document.hidden) game.autoRes.frame(raw);
});
// Browsers stop animation frames in hidden tabs. Online, the host's tab runs the
// game for everyone, so keep simulating (without drawing) from a worker timer,
// which background tabs don't throttle the way they do page timers.
const ticker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 50);'], { type: 'text/javascript' })));
ticker.onmessage = () => {
  if (!document.hidden || !game.mp) return;
  game.update(Math.min(clock.getDelta(), 0.1));
};

$('loading').classList.add('hidden');
show('menu');
refreshBest();
