import * as THREE from 'three';
import { loadTextures } from './textures.js';
import { $, makeSky, setupLights, Snowfall, makeTree, makePresent, makeCandyCane, makeSnowman, makeHouse, disposeScene, sfx, hideMessage } from './common.js';
import { TowerDefense } from './td.js';
import { SnowballSiege } from './fps.js';
import { NutcrackerChess } from './chess.js';

const canvas = $('game');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
} catch (e) {
  $('loading-text').textContent = 'WebGL is not available in this browser, so Slopfest cannot run.';
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const tex = await loadTextures(renderer, (p) => {
  $('loading-text').textContent = `Wrapping presents… ${Math.round(p * 100)}%`;
});

const ctx = { renderer, tex, exitToMenu };

// ---------------------------------------------------------------- menu diorama
class MenuScene {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x2a4372, 20, 70);
    this.camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 1000);
    makeSky(this.scene);
    setupLights(this.scene, { size: 25 });
    const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 48),
      new THREE.MeshStandardMaterial({ map: tex('snow', 12, 12), roughness: 0.9 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const tree = makeTree(tex, 9);
    this.scene.add(tree);
    this.treeLight = new THREE.PointLight(0xffcc66, 30, 20);
    this.treeLight.position.set(0, 9, 0);
    this.scene.add(this.treeLight);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.3, r = 3.4 + Math.random() * 1.2;
      const s = 0.6 + Math.random() * 0.7;
      const p = makePresent(tex, s, s * (0.7 + Math.random() * 0.6), s, i);
      p.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      p.rotation.y = Math.random() * Math.PI;
      this.scene.add(p);
    }
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2, r = 16 + Math.random() * 14;
      const t = makeTree(tex, 5 + Math.random() * 5, { ornaments: false });
      t.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      this.scene.add(t);
    }
    const house = makeHouse(tex);
    house.position.set(-10, 0, -9);
    house.rotation.y = 0.6;
    this.scene.add(house);
    for (const [x, z, rot] of [[6, 4, 0.4], [-5, 6, 2.5]]) {
      const c = makeCandyCane(tex, 2.6);
      c.position.set(x, 0, z);
      c.rotation.y = rot;
      this.scene.add(c);
    }
    const sm = makeSnowman(tex, 1.4, false);
    sm.position.set(7, 0, -3);
    sm.rotation.y = -0.9;
    this.scene.add(sm);
    this.snow = new Snowfall(this.scene, tex, { count: 2500, width: 60, depth: 60, height: 25 });
    this.t = 0;
  }
  update(dt) {
    this.t += dt;
    const a = this.t * 0.08;
    this.camera.position.set(Math.cos(a) * 17, 6.5 + Math.sin(this.t * 0.3) * 0.6, Math.sin(a) * 17);
    this.camera.lookAt(0, 4, 0);
    this.treeLight.intensity = 26 + Math.sin(this.t * 3) * 6;
    this.snow.update(dt);
  }
  render() { renderer.render(this.scene, this.camera); }
  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
}

const menuScene = new MenuScene();
let mode = null;

function startMode(name) {
  sfx.unlock();
  $('menu').classList.add('hidden');
  if (name === 'td') mode = new TowerDefense(ctx);
  else if (name === 'fps') mode = new SnowballSiege(ctx);
  else if (name === 'chess') mode = new NutcrackerChess(ctx);
  mode.resize(innerWidth, innerHeight);
}

function exitToMenu() {
  if (mode) {
    mode.dispose();
    disposeScene(mode.scene);
    mode = null;
  }
  hideMessage();
  for (const id of ['hud-td', 'hud-fps', 'hud-chess', 'fps-pause', 'chess-setup']) $(id).classList.add('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  $('menu').classList.remove('hidden');
}

document.querySelectorAll('.card').forEach((c) => c.addEventListener('click', () => startMode(c.dataset.mode)));
document.querySelectorAll('[data-action="menu"]').forEach((b) => b.addEventListener('click', exitToMenu));

window.addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  menuScene.resize(innerWidth, innerHeight);
  mode?.resize(innerWidth, innerHeight);
});

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (mode) {
    mode.update(dt);
    mode.render();
  } else {
    menuScene.update(dt);
    menuScene.render();
  }
});

menuScene.resize(innerWidth, innerHeight);
// handy for debugging in the browser console: __slopfest.mode
window.__slopfest = { get mode() { return mode; }, renderer };
$('loading').classList.add('hidden');
$('menu').classList.remove('hidden');
