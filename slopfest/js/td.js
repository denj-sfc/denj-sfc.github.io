import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  $, makeSky, setupLights, Snowfall, makeTree, makePresent, makeCandyCane, makeHouse, makeSnowman,
  makeGingerbread, makeYeti, starGeometry, ownMaterials, flash, HealthBar, Bursts, sfx, mat, showMessage,
} from './common.js';

const COLS = 18, ROWS = 12, TILE = 2, MAX_WAVE = 20;
const WAYPOINTS = [[-2, 2], [4, 2], [4, 8], [9, 8], [9, 3], [14, 3], [14, 9], [19.5, 9]];

const cellToWorld = (c, r) => new THREE.Vector3((c - COLS / 2 + 0.5) * TILE, 0, (r - ROWS / 2 + 0.5) * TILE);

const TOWERS = {
  cannon: { name: 'Candy Cannon', icon: '🍬', cost: 100, range: 6.5, rate: 1.3, dmg: 22, desc: 'Fast peppermint shots at a single target.' },
  frost: { name: 'Frost Star', icon: '❄️', cost: 125, range: 5, rate: 0.9, dmg: 6, slow: 0.45, slowTime: 1.6, desc: 'Pulses cold that slows every enemy nearby.' },
  mortar: { name: 'Snowball Mortar', icon: '☃️', cost: 175, range: 9, rate: 0.45, dmg: 45, splash: 2.6, desc: 'Lobs huge snowballs that splash a group.' },
  sniper: { name: 'Elf Sniper', icon: '🏹', cost: 250, range: 15, rate: 0.5, dmg: 120, desc: 'Very long range and big damage, but a slow reload.' },
  tesla: { name: 'Tinsel Coil', icon: '⚡', cost: 320, range: 6, rate: 0.8, dmg: 34, chain: 4, desc: 'Festive lightning that jumps between 4 enemies.' },
};
const TOWER_KEYS = Object.keys(TOWERS);
const MAX_LEVEL = 3;

function towerStats(type, level) {
  const b = TOWERS[type], k = level - 1;
  return {
    ...b,
    dmg: b.dmg * (1 + 0.6 * k),
    range: b.range * (1 + 0.12 * k),
    rate: b.rate * (1 + 0.15 * k),
    slow: b.slow ? Math.max(0.25, b.slow - 0.08 * k) : undefined,
    chain: b.chain ? b.chain + k : undefined,
  };
}
const upgradeCost = (type, level) => Math.round(TOWERS[type].cost * 0.8 * level);

const ENEMIES = {
  snowman: { name: 'Rogue Snowman', hp: 70, speed: 2.4, reward: 7, damage: 1, radius: 0.6 },
  ginger: { name: 'Gingerbread Runner', hp: 38, speed: 4.3, reward: 6, damage: 1, radius: 0.5 },
  yeti: { name: 'Frost Yeti', hp: 420, speed: 1.4, reward: 28, damage: 3, radius: 1 },
  boss: { name: 'Blizzard King', hp: 3600, speed: 1.0, reward: 250, damage: 20, radius: 1.6 },
};

function buildWave(n) {
  const list = [];
  const count = 6 + n * 2;
  for (let i = 0; i < count; i++) {
    let type = 'snowman';
    if (n >= 2 && i % 3 === 1) type = 'ginger';
    if (n >= 4 && i % 7 === 6) type = 'yeti';
    if (n >= 12 && i % 4 === 3) type = 'yeti';
    list.push({ type, gap: type === 'ginger' ? 0.45 : type === 'yeti' ? 1.3 : 0.75 });
  }
  if (n % 5 === 0) list.push({ type: n === MAX_WAVE ? 'boss' : n >= 10 ? 'boss' : 'yeti', gap: 1.5 });
  if (n === 5) list.push({ type: 'yeti', gap: 0.8 }, { type: 'yeti', gap: 0.8 });
  return list;
}
const hpScale = (n) => 1 + (n - 1) * 0.2 + Math.max(0, n - 10) * 0.12;

export class TowerDefense {
  constructor(ctx) {
    this.ctx = ctx;
    this.tex = ctx.tex;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x2a4372, 45, 110);
    this.camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 1000);
    this.camera.position.set(0, 30, 28);
    this.controls = new OrbitControls(this.camera, ctx.renderer.domElement);
    this.controls.target.set(0, 0, 1);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = 1.25;
    this.controls.minDistance = 14;
    this.controls.maxDistance = 70;
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };

    this.money = 300; this.lives = 25; this.wave = 0;
    this.enemies = []; this.towers = []; this.projectiles = []; this.effects = [];
    this.queue = []; this.spawnTimer = 0; this.waveActive = false; this.over = false;
    this.speed = 1; this.placing = null; this.selected = null;
    this.grid = Array.from({ length: ROWS }, () => Array(COLS).fill(0)); // 0 free, 1 path, 2 tower
    this.time = 0;

    this.buildWorld();
    this.bursts = new Bursts(this.scene);
    this.snow = new Snowfall(this.scene, this.tex, { count: 2500, width: 70, depth: 60, height: 30 });
    this.setupUI();
    this.setupInput();
    this.updateHUD();
  }

  // ------------------------------------------------------------ world
  buildWorld() {
    const { scene, tex } = this;
    makeSky(scene);
    setupLights(scene, { size: 30 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ map: tex('snow', 30, 30), roughness: 0.9 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // buildable field: a slightly darker frosted pad with grid lines
    const pad = new THREE.Mesh(new THREE.BoxGeometry(COLS * TILE + 0.6, 0.2, ROWS * TILE + 0.6),
      new THREE.MeshStandardMaterial({ map: tex('snow', 6, 4), color: 0xdfe8f5, roughness: 0.95 }));
    pad.position.y = 0.0;
    pad.receiveShadow = true;
    scene.add(pad);
    const lines = [];
    for (let c = 0; c <= COLS; c++) {
      const x = (c - COLS / 2) * TILE;
      lines.push(x, 0.11, -ROWS, x, 0.11, ROWS);
    }
    for (let r = 0; r <= ROWS; r++) {
      const z = (r - ROWS / 2) * TILE;
      lines.push(-COLS, 0.11, z, COLS, 0.11, z);
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    scene.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x7f9cc4, transparent: true, opacity: 0.35 })));

    // path
    this.pathPts = WAYPOINTS.map(([c, r]) => cellToWorld(c, r).setY(0.15));
    this.segLens = [];
    this.pathLen = 0;
    for (let i = 0; i < this.pathPts.length - 1; i++) {
      const l = this.pathPts[i].distanceTo(this.pathPts[i + 1]);
      this.segLens.push(l);
      this.pathLen += l;
    }
    const pathMat = new THREE.MeshStandardMaterial({ map: tex('cobble', 0.5, 0.5), roughness: 0.9 });
    const tileGeo = new THREE.BoxGeometry(TILE, 0.12, TILE);
    const seen = new Set();
    for (let i = 0; i < WAYPOINTS.length - 1; i++) {
      let [c0, r0] = WAYPOINTS[i];
      const [c1, r1] = WAYPOINTS[i + 1];
      const steps = Math.max(Math.abs(c1 - c0), Math.abs(r1 - r0));
      for (let s = 0; s <= steps; s++) {
        const c = Math.round(c0 + ((c1 - c0) * s) / steps), r = Math.round(r0 + ((r1 - r0) * s) / steps);
        const key = c + ',' + r;
        if (seen.has(key)) continue;
        seen.add(key);
        if (r >= 0 && r < ROWS && c >= 0 && c < COLS) this.grid[r][c] = 1;
        const t = new THREE.Mesh(tileGeo, pathMat);
        t.position.copy(cellToWorld(c, r)).setY(0.1);
        t.receiveShadow = true;
        scene.add(t);
      }
    }

    // spawn cave (ice)
    const cave = new THREE.Mesh(new THREE.SphereGeometry(3.2, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: tex('ice'), roughness: 0.3, metalness: 0.1 }));
    cave.position.copy(this.pathPts[0]).setY(0);
    cave.position.x -= 1.5;
    cave.castShadow = true;
    const mouth = new THREE.Mesh(new THREE.CircleGeometry(1.6, 20, 0, Math.PI), new THREE.MeshBasicMaterial({ color: 0x0a1020 }));
    mouth.position.set(cave.position.x + 3.05, 0.05, cave.position.z);
    mouth.rotation.y = Math.PI / 2;
    scene.add(cave, mouth);

    // Santa's workshop (the base)
    const end = this.pathPts[this.pathPts.length - 1];
    const house = makeHouse(tex, 6, 6, 4);
    house.position.set(end.x + 2.5, 0, end.z);
    house.rotation.y = -Math.PI / 2;
    scene.add(house);
    const bigTree = makeTree(tex, 7);
    bigTree.position.set(end.x + 3, 0, end.z - 6);
    scene.add(bigTree);
    for (let i = 0; i < 6; i++) {
      const p = makePresent(tex, 0.8, 0.7, 0.8, i);
      p.position.set(end.x + 0.5 + (i % 3) * 1.1, 0, end.z + 4 + Math.floor(i / 3) * 1.1);
      scene.add(p);
    }

    // scenery ring
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2;
      const rx = COLS * TILE * 0.5 + 6 + Math.random() * 22, rz = ROWS * TILE * 0.5 + 6 + Math.random() * 22;
      const x = Math.cos(a) * rx, z = Math.sin(a) * rz;
      if (Math.abs(z - end.z) < 6 && x > 10) continue;
      if (Math.abs(z - this.pathPts[0].z) < 6 && x < -10) continue;
      const t = makeTree(tex, 4 + Math.random() * 5, { ornaments: Math.random() < 0.3 });
      t.position.set(x, 0, z);
      scene.add(t);
    }
    for (const [x, z] of [[-20, -14], [20, -14], [-20, 14], [20, 15]]) {
      const c = makeCandyCane(tex, 3.2, 0.16);
      c.position.set(x, 0, z);
      c.rotation.y = Math.random() * 6;
      scene.add(c);
    }

    // hover tile & range ring
    this.hoverTile = new THREE.Mesh(new THREE.PlaneGeometry(TILE * 0.96, TILE * 0.96),
      new THREE.MeshBasicMaterial({ color: 0x44ff66, transparent: true, opacity: 0.4, depthWrite: false }));
    this.hoverTile.rotation.x = -Math.PI / 2;
    this.hoverTile.visible = false;
    scene.add(this.hoverTile);
    this.rangeRing = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 64),
      new THREE.MeshBasicMaterial({ color: 0xffe58a, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }));
    this.rangeRing.rotation.x = -Math.PI / 2;
    this.rangeRing.position.y = 0.2;
    this.rangeRing.visible = false;
    this.rangeFill = new THREE.Mesh(new THREE.CircleGeometry(1, 64),
      new THREE.MeshBasicMaterial({ color: 0xffe58a, transparent: true, opacity: 0.12, depthWrite: false }));
    this.rangeFill.rotation.x = -Math.PI / 2;
    this.rangeFill.position.y = 0.19;
    this.rangeFill.visible = false;
    scene.add(this.rangeRing, this.rangeFill);
    this.ground = pad;
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.1);
  }

  pathPoint(d, out = new THREE.Vector3()) {
    d = Math.max(0, Math.min(d, this.pathLen));
    for (let i = 0; i < this.segLens.length; i++) {
      if (d <= this.segLens[i] || i === this.segLens.length - 1) {
        return out.lerpVectors(this.pathPts[i], this.pathPts[i + 1], Math.min(1, d / this.segLens[i]));
      }
      d -= this.segLens[i];
    }
    return out.copy(this.pathPts[this.pathPts.length - 1]);
  }

  // ------------------------------------------------------------ towers
  buildTowerMesh(type) {
    const { tex } = this;
    const g = new THREE.Group();
    const turret = new THREE.Group();
    const woodMat = mat('td-wood', () => new THREE.MeshStandardMaterial({ map: tex('wood'), roughness: 0.8 }));
    const goldMat = mat('td-gold', () => new THREE.MeshStandardMaterial({ map: tex('gold'), metalness: 0.7, roughness: 0.3 }));
    const caneMat = mat('td-cane', () => new THREE.MeshStandardMaterial({ map: tex('candycane', 1, 2), roughness: 0.35 }));
    const iceMat = mat('td-ice', () => new THREE.MeshStandardMaterial({ map: tex('ice'), roughness: 0.2, metalness: 0.1, emissive: 0x2266aa, emissiveIntensity: 0.3 }));
    let muzzle = new THREE.Object3D();
    if (type === 'cannon') {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.9, 0.6, 12), woodMat);
      base.position.y = 0.3;
      g.add(base);
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 12), caneMat);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 1.3, 12), caneMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.z = 0.6;
      turret.add(body, barrel);
      turret.position.y = 1.0;
      muzzle.position.set(0, 0, 1.3);
    } else if (type === 'mortar') {
      const base = makePresent(tex, 1.4, 0.8, 1.4, 1);
      g.add(base);
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.4, 0.9, 14, 1, true), goldMat);
      bowl.material.side = THREE.DoubleSide;
      bowl.rotation.x = -0.6;
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 10), mat('td-snow', () => new THREE.MeshStandardMaterial({ map: tex('snow') })));
      ball.position.set(0, 0.25, 0.1);
      turret.add(bowl, ball);
      turret.position.y = 1.2;
      muzzle.position.set(0, 0.6, 0.4);
    } else if (type === 'frost') {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, 1.6, 6), iceMat);
      pillar.position.y = 0.8;
      g.add(pillar);
      const star = new THREE.Mesh(starGeometry(0.7, 0.3, 0.2, 6), iceMat);
      turret.add(star);
      turret.position.y = 2.2;
      turret.userData.spin = true;
    } else if (type === 'sniper') {
      for (const [x, z] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.8, 6), woodMat);
        leg.position.set(x, 0.9, z);
        g.add(leg);
      }
      const plat = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.15, 1.6), woodMat);
      plat.position.y = 1.85;
      g.add(plat);
      const elfBody = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.8, 10), mat('td-elf', () => new THREE.MeshStandardMaterial({ color: 0x1d8b3a })));
      elfBody.position.y = 0.4;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), mat('td-skin', () => new THREE.MeshStandardMaterial({ color: 0xffd0a8 })));
      head.position.y = 0.95;
      const hat = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 10), mat('td-hat', () => new THREE.MeshStandardMaterial({ color: 0xc0182a })));
      hat.position.set(0, 1.3, -0.05);
      hat.rotation.x = -0.4;
      const bow = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.03, 6, 16, Math.PI), woodMat);
      bow.position.set(0.15, 0.6, 0.35);
      bow.rotation.set(0, Math.PI / 2, Math.PI / 2);
      turret.add(elfBody, head, hat, bow);
      turret.position.y = 1.92;
      muzzle.position.set(0.15, 0.6, 0.5);
    } else if (type === 'tesla') {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.85, 0.4, 12), woodMat);
      base.position.y = 0.2;
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2, 8), goldMat);
      rod.position.y = 1.2;
      g.add(base, rod);
      for (let i = 0; i < 5; i++) {
        const coil = new THREE.Mesh(new THREE.TorusGeometry(0.5 - i * 0.07, 0.06, 6, 20),
          mat('td-tinsel' + (i % 2), () => new THREE.MeshStandardMaterial({ color: i % 2 ? 0xe0182c : 0x22aa55, metalness: 0.8, roughness: 0.3 })));
        coil.rotation.x = Math.PI / 2;
        coil.position.y = 0.6 + i * 0.32;
        g.add(coil);
      }
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.35, 16, 12), mat('td-orb', () => new THREE.MeshStandardMaterial({ color: 0xfff2a0, emissive: 0xffd34d, emissiveIntensity: 1.5 })));
      turret.add(orb);
      turret.position.y = 2.4;
    }
    turret.add(muzzle);
    g.add(turret);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    return { group: g, turret, muzzle };
  }

  placeTower(type, c, r) {
    const def = TOWERS[type];
    if (this.money < def.cost || this.grid[r][c] !== 0) return false;
    this.money -= def.cost;
    const { group, turret, muzzle } = this.buildTowerMesh(type);
    group.position.copy(cellToWorld(c, r)).setY(0.1);
    this.scene.add(group);
    const t = { type, c, r, level: 1, cd: 0, invested: def.cost, group, turret, muzzle, stars: [] };
    this.grid[r][c] = 2;
    this.towers.push(t);
    sfx.place();
    this.bursts.emit(group.position.clone().setY(0.5), 0xffffff, 16, 4, 0.12);
    this.updateHUD();
    return t;
  }

  upgradeTower(t) {
    if (t.level >= MAX_LEVEL) return;
    const cost = upgradeCost(t.type, t.level);
    if (this.money < cost) return;
    this.money -= cost;
    t.invested += cost;
    t.level++;
    t.group.scale.setScalar(1 + (t.level - 1) * 0.1);
    const s = new THREE.Mesh(starGeometry(0.18, 0.08, 0.06), mat('td-gold'));
    s.position.set(-0.6 + (t.level - 2) * 0.4, 0.4, 1.0);
    t.group.add(s);
    sfx.coin();
    this.bursts.emit(t.group.position.clone().setY(1.5), 0xffd34d, 20, 5, 0.1);
    this.updateHUD();
    this.showInfo(t);
  }

  sellTower(t) {
    this.money += Math.floor(t.invested * 0.7);
    this.scene.remove(t.group);
    this.grid[t.r][t.c] = 0;
    this.towers.splice(this.towers.indexOf(t), 1);
    this.selected = null;
    this.showInfo(null);
    sfx.coin();
    this.updateHUD();
  }

  // ------------------------------------------------------------ enemies
  spawnEnemy(type) {
    const def = ENEMIES[type];
    let mesh;
    if (type === 'snowman') mesh = makeSnowman(this.tex, 0.95);
    else if (type === 'ginger') mesh = makeGingerbread(this.tex, 0.85);
    else if (type === 'yeti') mesh = makeYeti(this.tex, 0.75);
    else mesh = makeYeti(this.tex, 1.3);
    ownMaterials(mesh);
    if (type === 'boss') mesh.traverse((o) => { if (o.isMesh && o.material.map) o.material.color.setHex(0x9fd0ff); });
    const holder = new THREE.Group();
    holder.add(mesh);
    holder.position.copy(this.pathPts[0]);
    this.scene.add(holder);
    const hb = new HealthBar(type === 'boss' ? 2.4 : 1.1, type === 'boss' ? 0.2 : 0.12);
    this.scene.add(hb.group);
    const hp = def.hp * hpScale(this.wave);
    this.enemies.push({ type, def, holder, mesh, hb, hp, maxHp: hp, dist: 0, slowT: 0, slowF: 1, flashT: 0, wob: Math.random() * 10, height: mesh.userData.height, dead: false });
  }

  damageEnemy(e, amount) {
    if (e.dead) return;
    e.hp -= amount;
    e.flashT = 0.08;
    flash(e.mesh, 0xff3333, 1);
    if (e.hp <= 0) {
      e.dead = true;
      this.money += e.def.reward;
      const color = e.type === 'ginger' ? 0xb06a30 : 0xffffff;
      this.bursts.emit(e.holder.position.clone().setY(1), color, e.type === 'boss' ? 60 : 18, 5, e.type === 'boss' ? 0.3 : 0.15);
      sfx.pop();
      this.removeEnemy(e);
      this.updateHUD();
    }
  }

  removeEnemy(e) {
    e.dead = true;
    this.scene.remove(e.holder);
    this.scene.remove(e.hb.group);
    for (const g of [e.holder, e.hb.group]) g.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    const i = this.enemies.indexOf(e);
    if (i >= 0) this.enemies.splice(i, 1);
  }

  // ------------------------------------------------------------ combat
  findTargets(pos, range) {
    return this.enemies.filter((e) => !e.dead && Math.hypot(e.holder.position.x - pos.x, e.holder.position.z - pos.z) <= range);
  }

  fire(t, st) {
    const pos = t.group.position;
    const inRange = this.findTargets(pos, st.range);
    if (t.type === 'frost') {
      if (!inRange.length) return false;
      for (const e of inRange) {
        e.slowT = st.slowTime;
        e.slowF = st.slow;
        this.damageEnemy(e, st.dmg);
      }
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48),
        new THREE.MeshBasicMaterial({ color: 0x99ddff, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.copy(pos).setY(0.4);
      this.scene.add(ring);
      this.effects.push({ obj: ring, life: 0.5, max: 0.5, grow: st.range });
      return true;
    }
    if (!inRange.length) return false;
    inRange.sort((a, b) => b.dist - a.dist);
    const target = inRange[0];
    const tp = target.holder.position;
    t.turret.rotation.y = Math.atan2(tp.x - pos.x, tp.z - pos.z);
    t.turret.updateMatrixWorld(true);
    const from = t.muzzle.getWorldPosition(new THREE.Vector3());
    const aim = tp.clone().setY(target.height * 0.5);

    if (t.type === 'cannon') {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), mat('td-cane'));
      m.position.copy(from);
      this.scene.add(m);
      this.projectiles.push({ kind: 'homing', mesh: m, target, speed: 22, dmg: st.dmg, last: aim.clone() });
      sfx.shoot();
    } else if (t.type === 'mortar') {
      const flight = 1.1;
      const land = this.pathPoint(target.dist + target.def.speed * (target.slowT > 0 ? target.slowF : 1) * flight);
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 10), mat('td-snow'));
      m.position.copy(from);
      m.castShadow = true;
      this.scene.add(m);
      this.projectiles.push({ kind: 'arc', mesh: m, from: from.clone(), to: land.clone().setY(0.2), t: 0, flight, dmg: st.dmg, splash: st.splash });
      sfx.launch();
    } else if (t.type === 'sniper') {
      this.damageEnemy(target, st.dmg);
      this.addBolt([from, aim], 0xfff6c0, 0.15);
      sfx.shoot();
    } else if (t.type === 'tesla') {
      const hit = [target];
      let cur = target;
      while (hit.length < st.chain) {
        const next = this.enemies
          .filter((e) => !e.dead && !hit.includes(e))
          .map((e) => ({ e, d: e.holder.position.distanceTo(cur.holder.position) }))
          .filter((x) => x.d < 4)
          .sort((a, b) => a.d - b.d)[0];
        if (!next) break;
        hit.push(next.e);
        cur = next.e;
      }
      let prev = from, dmg = st.dmg;
      for (const e of hit) {
        const p = e.holder.position.clone().setY(e.height * 0.5);
        this.addBolt(this.zigzag(prev, p), 0xfff27a, 0.18);
        this.damageEnemy(e, dmg);
        dmg *= 0.85;
        prev = p;
      }
      sfx.hit();
    }
    return true;
  }

  zigzag(a, b) {
    const pts = [a.clone()];
    const n = 6;
    for (let i = 1; i < n; i++) {
      const p = a.clone().lerp(b, i / n);
      p.x += (Math.random() - 0.5) * 0.5; p.y += (Math.random() - 0.5) * 0.5; p.z += (Math.random() - 0.5) * 0.5;
      pts.push(p);
    }
    pts.push(b.clone());
    return pts;
  }

  addBolt(points, color, life) {
    const geo = new THREE.BufferGeometry().setFromPoints(points);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true }));
    this.scene.add(line);
    this.effects.push({ obj: line, life, max: life });
  }

  // ------------------------------------------------------------ waves
  startWave() {
    if (this.waveActive || this.over || this.wave >= MAX_WAVE) return;
    this.wave++;
    this.queue = buildWave(this.wave);
    this.spawnTimer = 0;
    this.waveActive = true;
    sfx.jingle();
    this.updateHUD();
  }

  endWave() {
    this.waveActive = false;
    const bonus = 40 + this.wave * 6;
    this.money += bonus;
    sfx.coin();
    if (this.wave >= MAX_WAVE) {
      this.over = true;
      sfx.jingle();
      showMessage('Christmas is saved! 🎄', `You defended Santa's workshop through all ${MAX_WAVE} waves with ${this.lives} presents left.`,
        [['Play Again', () => this.restart(), 'go'], ['Main Menu', () => this.ctx.exitToMenu()]]);
    } else {
      this.setHint(`Wave ${this.wave} cleared! +${bonus} 🍪 bonus. Press Start Wave when you're ready.`);
    }
    this.updateHUD();
  }

  restart() {
    this.ctx.exitToMenu();
    document.querySelector('.card[data-mode="td"]').click();
  }

  // ------------------------------------------------------------ UI
  setupUI() {
    $('hud-td').classList.remove('hidden');
    $('td-maxwave').textContent = MAX_WAVE;
    const bar = $('td-towers');
    bar.innerHTML = '';
    TOWER_KEYS.forEach((k, i) => {
      const d = TOWERS[k];
      const b = document.createElement('button');
      b.className = 'tower-btn';
      b.dataset.type = k;
      b.title = `${d.name} [${i + 1}]: ${d.desc}`;
      b.innerHTML = `<span class="ti">${d.icon}</span><span class="tn">${d.name}</span><span class="tc">🍪 ${d.cost}</span>`;
      b.onclick = () => this.selectBuild(this.placing === k ? null : k);
      bar.appendChild(b);
    });
    this.onStart = () => this.startWave();
    this.onSpeed = () => {
      this.speed = this.speed === 1 ? 2 : this.speed === 2 ? 3 : 1;
      $('td-speed').textContent = `▶ ${this.speed}x`;
    };
    $('td-start').addEventListener('click', this.onStart);
    $('td-speed').addEventListener('click', this.onSpeed);
    $('td-speed').textContent = '▶ 1x';
    $('td-info').classList.add('hidden');
    this.setHint('Choose a tower below, then click a snowy tile to build it. Drag to rotate the camera, scroll to zoom, right-drag to pan.');
  }

  setHint(text) {
    const h = $('td-hint');
    h.textContent = text;
    h.classList.toggle('hidden', !text);
  }

  selectBuild(type) {
    this.placing = type;
    this.selected = null;
    this.showInfo(null);
    document.querySelectorAll('.tower-btn').forEach((b) => b.classList.toggle('selected', b.dataset.type === type));
    if (type) this.setHint(`Placing ${TOWERS[type].name}: ${TOWERS[type].desc} (Esc or right-click to cancel)`);
    else { this.hoverTile.visible = false; this.rangeRing.visible = this.rangeFill.visible = false; }
  }

  showInfo(t) {
    const p = $('td-info');
    if (!t) {
      p.classList.add('hidden');
      if (!this.placing) this.rangeRing.visible = this.rangeFill.visible = false;
      return;
    }
    const st = towerStats(t.type, t.level);
    const upCost = t.level < MAX_LEVEL ? upgradeCost(t.type, t.level) : null;
    const sell = Math.floor(t.invested * 0.7);
    p.innerHTML = `
      <h3>${st.icon} ${st.name}</h3>
      <div>Level ${'★'.repeat(t.level)}${'☆'.repeat(MAX_LEVEL - t.level)}</div>
      <div>Damage: ${Math.round(st.dmg)}</div>
      <div>Range: ${st.range.toFixed(1)}</div>
      <div>Fire rate: ${st.rate.toFixed(2)}/s</div>
      ${st.slow ? `<div>Slow: ${Math.round((1 - st.slow) * 100)}%</div>` : ''}
      ${st.chain ? `<div>Chains: ${st.chain}</div>` : ''}
      ${st.splash ? `<div>Splash radius: ${st.splash}</div>` : ''}
      <button class="btn go" id="td-up" ${upCost === null || this.money < upCost ? 'disabled' : ''}>${upCost === null ? 'Max level' : `Upgrade (🍪 ${upCost})`}</button>
      <button class="btn" id="td-sell">Sell (+🍪 ${sell})</button>`;
    p.classList.remove('hidden');
    $('td-up').onclick = () => this.upgradeTower(t);
    $('td-sell').onclick = () => this.sellTower(t);
    this.showRange(t.group.position, st.range);
  }

  showRange(pos, range) {
    for (const m of [this.rangeRing, this.rangeFill]) {
      m.visible = true;
      m.position.x = pos.x; m.position.z = pos.z;
      m.scale.setScalar(range);
    }
  }

  updateHUD() {
    $('td-wave').textContent = this.wave;
    $('td-money').textContent = this.money;
    $('td-lives').textContent = this.lives;
    const start = $('td-start');
    start.disabled = this.waveActive || this.over;
    start.textContent = this.waveActive ? `Wave ${this.wave} in progress` : `Start Wave ${this.wave + 1}`;
    document.querySelectorAll('.tower-btn').forEach((b) => b.classList.toggle('poor', this.money < TOWERS[b.dataset.type].cost));
    if (this.selected) {
      const up = $('td-up');
      if (up && this.selected.level < MAX_LEVEL) up.disabled = this.money < upgradeCost(this.selected.type, this.selected.level);
    }
  }

  // ------------------------------------------------------------ input
  setupInput() {
    const el = this.ctx.renderer.domElement;
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3();
    const cellAt = (ev) => {
      const r = el.getBoundingClientRect();
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, this.camera);
      if (!ray.ray.intersectPlane(this.groundPlane, hit)) return null;
      const c = Math.floor(hit.x / TILE + COLS / 2), rr = Math.floor(hit.z / TILE + ROWS / 2);
      if (c < 0 || c >= COLS || rr < 0 || rr >= ROWS) return null;
      return { c, r: rr };
    };
    let down = null;
    this.onMove = (ev) => {
      if (!this.placing) return;
      const cell = cellAt(ev);
      if (!cell) { this.hoverTile.visible = false; this.rangeRing.visible = this.rangeFill.visible = false; return; }
      const ok = this.grid[cell.r][cell.c] === 0 && this.money >= TOWERS[this.placing].cost;
      this.hoverTile.visible = true;
      this.hoverTile.position.copy(cellToWorld(cell.c, cell.r)).setY(0.22);
      this.hoverTile.material.color.setHex(ok ? 0x44ff66 : 0xff4444);
      this.showRange(this.hoverTile.position, TOWERS[this.placing].range);
    };
    this.onDown = (ev) => { down = { x: ev.clientX, y: ev.clientY, b: ev.button }; };
    this.onUp = (ev) => {
      if (!down || Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 6) { down = null; return; }
      const button = down.b;
      down = null;
      if (button === 2) { this.selectBuild(null); this.selected = null; this.showInfo(null); return; }
      if (button !== 0 || this.over) return;
      const cell = cellAt(ev);
      if (this.placing) {
        if (!cell) return;
        if (this.grid[cell.r][cell.c] !== 0) { this.setHint("You can't build there. Pick an empty snowy tile."); return; }
        if (this.money < TOWERS[this.placing].cost) { this.setHint('Not enough cookies! 🍪'); return; }
        this.placeTower(this.placing, cell.c, cell.r);
        if (!ev.shiftKey) this.selectBuild(null);
        this.setHint('');
        return;
      }
      const t = cell && this.towers.find((tw) => tw.c === cell.c && tw.r === cell.r);
      this.selected = t || null;
      this.showInfo(this.selected);
    };
    this.onKey = (ev) => {
      if (ev.key === 'Escape') { this.selectBuild(null); this.selected = null; this.showInfo(null); }
      const n = parseInt(ev.key, 10);
      if (n >= 1 && n <= TOWER_KEYS.length) this.selectBuild(TOWER_KEYS[n - 1]);
      if (ev.key === ' ') { ev.preventDefault(); this.startWave(); }
    };
    this.onCtx = (ev) => ev.preventDefault();
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('contextmenu', this.onCtx);
    window.addEventListener('keydown', this.onKey);
  }

  // ------------------------------------------------------------ loop
  update(dt) {
    this.controls.update();
    this.snow.update(dt);
    this.bursts.update(dt);
    if (!this.over) {
      const steps = this.speed;
      for (let i = 0; i < steps; i++) this.step(dt);
    }
    for (const e of this.enemies) {
      e.hb.group.position.copy(e.holder.position).setY(e.height + 0.4);
      e.hb.set(e.hp / e.maxHp);
      e.hb.face(this.camera);
    }
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const f = this.effects[i];
      f.life -= dt;
      f.obj.material.opacity = Math.max(0, f.life / f.max);
      if (f.grow) f.obj.scale.setScalar(0.3 + (1 - f.life / f.max) * f.grow);
      if (f.life <= 0) {
        this.scene.remove(f.obj);
        f.obj.geometry.dispose();
        f.obj.material.dispose();
        this.effects.splice(i, 1);
      }
    }
  }

  step(dt) {
    this.time += dt;
    // spawning
    if (this.waveActive && this.queue.length) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const next = this.queue.shift();
        this.spawnEnemy(next.type);
        this.spawnTimer = next.gap;
      }
    }
    // enemies
    const tmp = new THREE.Vector3();
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.slowT > 0) e.slowT -= dt;
      const sp = e.def.speed * (e.slowT > 0 ? e.slowF : 1);
      e.dist += sp * dt;
      if (e.dist >= this.pathLen) {
        this.lives -= e.def.damage;
        sfx.hurt();
        this.removeEnemy(e);
        this.updateHUD();
        if (this.lives <= 0) { this.gameOver(); return; }
        continue;
      }
      this.pathPoint(e.dist, e.holder.position);
      this.pathPoint(e.dist + 0.5, tmp);
      e.holder.rotation.y = Math.atan2(tmp.x - e.holder.position.x, tmp.z - e.holder.position.z);
      e.wob += dt * sp * 3;
      e.mesh.position.y = Math.abs(Math.sin(e.wob)) * (e.type === 'ginger' ? 0.25 : 0.1);
      e.mesh.rotation.z = Math.sin(e.wob) * 0.08;
      if (e.flashT > 0) {
        e.flashT -= dt;
        if (e.flashT <= 0) flash(e.mesh, 0, 0);
      }
    }
    // towers
    for (const t of this.towers) {
      const st = towerStats(t.type, t.level);
      t.cd -= dt;
      if (t.turret.userData.spin) t.turret.rotation.y += dt * 1.5;
      if (t.type === 'tesla') t.turret.position.y = 2.4 + Math.sin(this.time * 3) * 0.08;
      if (t.cd <= 0) {
        if (this.fire(t, st)) t.cd = 1 / st.rate;
        else t.cd = 0.1;
      }
    }
    // projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (p.kind === 'homing') {
        if (!p.target.dead) p.last.copy(p.target.holder.position).setY(p.target.height * 0.5);
        const d = p.last.clone().sub(p.mesh.position);
        const move = p.speed * dt;
        if (d.length() <= move) {
          if (!p.target.dead) this.damageEnemy(p.target, p.dmg);
          this.bursts.emit(p.mesh.position, 0xff4455, 5, 2.5, 0.07, 0.35);
          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
        } else {
          p.mesh.position.addScaledVector(d.normalize(), move);
          p.mesh.rotation.x += dt * 10;
        }
      } else if (p.kind === 'arc') {
        p.t += dt / p.flight;
        const k = Math.min(1, p.t);
        p.mesh.position.lerpVectors(p.from, p.to, k);
        p.mesh.position.y += Math.sin(k * Math.PI) * 5;
        if (k >= 1) {
          for (const e of this.findTargets(p.to, p.splash)) this.damageEnemy(e, p.dmg);
          this.bursts.emit(p.to.clone().setY(0.4), 0xffffff, 26, 6, 0.16);
          sfx.boom();
          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
        }
      }
    }
    // wave end
    if (this.waveActive && !this.queue.length && !this.enemies.length) this.endWave();
  }

  gameOver() {
    this.over = true;
    this.waveActive = false;
    sfx.lose();
    this.updateHUD();
    showMessage('Christmas is cancelled! ☃️', `The snowman horde stole every present on wave ${this.wave}.`,
      [['Try Again', () => this.restart(), 'go'], ['Main Menu', () => this.ctx.exitToMenu()]]);
  }

  render() { this.ctx.renderer.render(this.scene, this.camera); }
  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }

  dispose() {
    const el = this.ctx.renderer.domElement;
    el.removeEventListener('pointermove', this.onMove);
    el.removeEventListener('pointerdown', this.onDown);
    el.removeEventListener('pointerup', this.onUp);
    el.removeEventListener('contextmenu', this.onCtx);
    window.removeEventListener('keydown', this.onKey);
    $('td-start').removeEventListener('click', this.onStart);
    $('td-speed').removeEventListener('click', this.onSpeed);
    this.controls.dispose();
    $('hud-td').classList.add('hidden');
  }
}
