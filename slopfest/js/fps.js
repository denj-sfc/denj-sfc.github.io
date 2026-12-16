import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import {
  $, makeSky, setupLights, Snowfall, makeTree, makePresent, makeCandyCane, makeHouse, makeSnowman,
  makeGingerbread, makeYeti, ownMaterials, flash, HealthBar, Bursts, sfx, mat, showMessage,
} from './common.js';

const ARENA = 44; // half size
const EYE = 1.65, RADIUS = 0.4, GRAVITY = 24, JUMP = 8.5;

const WEAPONS = [
  { name: 'Candy Cane Rifle', dmg: 22, rate: 9, mag: 30, reload: 1.4, spread: 0.012, auto: true, pellets: 1, kind: 'hitscan', sound: 'shoot' },
  { name: 'Snowball Shotgun', dmg: 14, rate: 1.3, mag: 6, reload: 1.8, spread: 0.075, auto: false, pellets: 9, kind: 'hitscan', sound: 'shotgun' },
  { name: 'Ornament Launcher', dmg: 150, rate: 1.1, mag: 4, reload: 2.2, spread: 0, auto: false, pellets: 1, kind: 'rocket', splash: 4.5, sound: 'launch' },
];

const ETYPES = {
  snowman: { hp: 60, speed: 3.2, radius: 0.6, ranged: true, range: 30, attackRate: 0.35, dmg: 6, score: 100 },
  ginger: { hp: 35, speed: 7.2, radius: 0.45, melee: true, dmg: 10, attackRate: 1.3, score: 120 },
  yeti: { hp: 340, speed: 2.8, radius: 1.0, melee: true, dmg: 28, attackRate: 0.7, score: 500 },
};

export class SnowballSiege {
  constructor(ctx) {
    this.ctx = ctx;
    this.tex = ctx.tex;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x3a5585, 25, 95);
    this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 1000);
    this.scene.add(this.camera);
    this.controls = new PointerLockControls(this.camera, ctx.renderer.domElement);

    this.pos = new THREE.Vector3(0, 0, 8);
    this.vel = new THREE.Vector3();
    this.onGround = true;
    this.health = 100;
    this.keys = {};
    this.boxes = [];
    this.solids = [];
    this.enemies = [];
    this.enemyRoots = [];
    this.balls = [];
    this.rockets = [];
    this.tracers = [];
    this.pickups = [];
    this.weapon = 0;
    this.ammo = WEAPONS.map((w) => w.mag);
    this.cooldown = 0;
    this.reloading = 0;
    this.firing = false;
    this.wave = 0;
    this.queue = [];
    this.spawnTimer = 0;
    this.betweenWaves = 2;
    this.score = 0;
    this.kills = 0;
    this.dead = false;
    this.recoil = 0;
    this.bob = 0;
    this.time = 0;

    this.buildWorld();
    this.buildViewmodels();
    this.bursts = new Bursts(this.scene);
    this.snow = new Snowfall(this.scene, this.tex, { count: 3000, width: 60, depth: 60, height: 22, size: 0.18 });
    this.setupInput();
    this.camera.position.copy(this.pos).setY(EYE);
    this.camera.lookAt(0, EYE, 0);

    $('hud-fps').classList.remove('hidden');
    $('fps-pause-title').textContent = 'Snowball Siege';
    $('fps-resume').textContent = 'Click to Play';
    $('fps-pause').classList.remove('hidden');
    this.updateHUD();
  }

  // ------------------------------------------------------------ world
  addBox(x, z, w, d, h, mesh) {
    this.boxes.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, h });
    if (mesh) this.solids.push(mesh);
  }

  buildWorld() {
    const { scene, tex } = this;
    makeSky(scene, '#0c1838', '#4a6a9c');
    setupLights(scene, { size: 50, intensity: 1.5 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), new THREE.MeshStandardMaterial({ map: tex('snow', 40, 40), roughness: 0.9 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    this.solids.push(ground);

    // perimeter ice walls
    const wallMat = mat('fps-icewall', () => new THREE.MeshStandardMaterial({ map: tex('ice', 8, 1), roughness: 0.25, metalness: 0.05 }));
    const H = 5;
    for (const [x, z, w, d] of [[0, -ARENA, ARENA * 2 + 2, 2], [0, ARENA, ARENA * 2 + 2, 2], [-ARENA, 0, 2, ARENA * 2 + 2], [ARENA, 0, 2, ARENA * 2 + 2]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, H, d), wallMat);
      m.position.set(x, H / 2, z);
      m.receiveShadow = true;
      scene.add(m);
      this.addBox(x, z, w, d, H, m);
    }

    const rnd = mulberry(7);
    const free = (x, z, r) => Math.hypot(x, z - 8) > r + 7 && this.boxes.every((b) => x + r < b.minX - 1.5 || x - r > b.maxX + 1.5 || z + r < b.minZ - 1.5 || z - r > b.maxZ + 1.5);

    // houses
    for (const [x, z, rot] of [[-26, -24, 0], [24, -26, 0], [-28, 22, Math.PI], [26, 24, Math.PI]]) {
      const h = makeHouse(tex, 8, 6, 4);
      h.position.set(x, 0, z);
      h.rotation.y = rot;
      scene.add(h);
      this.addBox(x, z, 8, 6, 4, h);
    }
    // central big tree with ring of presents
    const bigTree = makeTree(tex, 11);
    bigTree.position.set(0, 0, -6);
    scene.add(bigTree);
    this.addBox(0, -6, 5, 5, 11, bigTree);
    const light = new THREE.PointLight(0xffcc66, 40, 25);
    light.position.set(0, 8, -6);
    scene.add(light);

    // snow forts (low cover you can jump on)
    const fortMat = mat('fps-fort', () => new THREE.MeshStandardMaterial({ map: tex('snow', 3, 1), roughness: 0.9 }));
    for (let i = 0; i < 12; i++) {
      for (let tries = 0; tries < 30; tries++) {
        const horiz = rnd() < 0.5;
        const w = horiz ? 5 + rnd() * 5 : 1.2, d = horiz ? 1.2 : 5 + rnd() * 5;
        const x = (rnd() - 0.5) * (ARENA * 2 - 10), z = (rnd() - 0.5) * (ARENA * 2 - 10);
        if (!free(x, z, Math.max(w, d) / 2)) continue;
        const h = 1.1;
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), fortMat);
        m.position.set(x, h / 2, z);
        m.castShadow = m.receiveShadow = true;
        scene.add(m);
        this.addBox(x, z, w, d, h, m);
        break;
      }
    }
    // giant presents (crates)
    for (let i = 0; i < 18; i++) {
      for (let tries = 0; tries < 30; tries++) {
        const s = 1.6 + rnd() * 2.2, x = (rnd() - 0.5) * (ARENA * 2 - 8), z = (rnd() - 0.5) * (ARENA * 2 - 8);
        if (!free(x, z, s / 2)) continue;
        const hgt = s * (0.6 + rnd() * 0.5);
        const p = makePresent(tex, s, hgt, s, i);
        p.position.set(x, 0, z);
        scene.add(p);
        this.addBox(x, z, s, s, hgt, p);
        break;
      }
    }
    // trees
    for (let i = 0; i < 26; i++) {
      for (let tries = 0; tries < 30; tries++) {
        const x = (rnd() - 0.5) * (ARENA * 2 - 6), z = (rnd() - 0.5) * (ARENA * 2 - 6);
        if (!free(x, z, 1.2)) continue;
        const h = 5 + rnd() * 4;
        const t = makeTree(tex, h, { ornaments: rnd() < 0.35 });
        t.position.set(x, 0, z);
        scene.add(t);
        this.addBox(x, z, h * 0.45, h * 0.45, h, t);
        break;
      }
    }
    // candy cane pillars
    for (let i = 0; i < 10; i++) {
      for (let tries = 0; tries < 30; tries++) {
        const x = (rnd() - 0.5) * (ARENA * 2 - 6), z = (rnd() - 0.5) * (ARENA * 2 - 6);
        if (!free(x, z, 0.5)) continue;
        const c = makeCandyCane(tex, 3.5, 0.22);
        c.position.set(x, 0, z);
        c.rotation.y = rnd() * 6;
        scene.add(c);
        this.addBox(x, z, 0.5, 0.5, 4.2, c);
        break;
      }
    }
    // distant trees outside the wall
    for (let i = 0; i < 50; i++) {
      const a = rnd() * Math.PI * 2, r = ARENA + 6 + rnd() * 30;
      const t = makeTree(tex, 6 + rnd() * 6, { ornaments: false });
      t.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      scene.add(t);
    }
    this.spawnPoints = [[-ARENA + 4, -ARENA + 4], [ARENA - 4, -ARENA + 4], [-ARENA + 4, ARENA - 4], [ARENA - 4, ARENA - 4], [0, -ARENA + 4], [0, ARENA - 4], [-ARENA + 4, 0], [ARENA - 4, 0]];
  }

  // ------------------------------------------------------------ weapons
  buildViewmodels() {
    const { tex } = this;
    const cane = new THREE.MeshStandardMaterial({ map: tex('candycane', 1, 3), roughness: 0.35 });
    const wood = new THREE.MeshStandardMaterial({ map: tex('wood'), roughness: 0.7 });
    const gold = new THREE.MeshStandardMaterial({ map: tex('gold'), metalness: 0.8, roughness: 0.3 });
    const green = new THREE.MeshStandardMaterial({ map: tex('wrap_green'), roughness: 0.6 });
    const red = new THREE.MeshStandardMaterial({ color: 0xd01828, metalness: 0.7, roughness: 0.2 });
    const snowM = new THREE.MeshStandardMaterial({ map: tex('snow') });
    this.viewmodels = [];
    this.muzzles = [];

    // rifle
    let g = new THREE.Group(), muzzle = new THREE.Object3D();
    let m = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.75, 10), cane);
    m.rotation.x = Math.PI / 2; m.position.z = -0.35; g.add(m);
    m = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.35), wood); m.position.set(0, -0.03, 0.05); g.add(m);
    m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.07), wood); m.position.set(0, -0.14, 0.1); m.rotation.x = 0.3; g.add(m);
    m = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.22, 8), gold); m.rotation.x = Math.PI / 2; m.position.set(0, 0.07, -0.02); g.add(m);
    m = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.02, 6, 12, Math.PI), cane); m.position.set(0, 0.06, -0.72); m.rotation.y = Math.PI / 2; g.add(m);
    muzzle.position.set(0, 0, -0.75); g.add(muzzle);
    this.viewmodels.push(g); this.muzzles.push(muzzle);

    // shotgun
    g = new THREE.Group(); muzzle = new THREE.Object3D();
    for (const x of [-0.035, 0.035]) {
      m = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 10), gold);
      m.rotation.x = Math.PI / 2; m.position.set(x, 0, -0.3); g.add(m);
    }
    m = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.3), wood); m.position.set(0, -0.04, 0.08); g.add(m);
    m = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), snowM); m.position.set(0, 0.08, 0.05); g.add(m);
    muzzle.position.set(0, 0, -0.62); g.add(muzzle);
    this.viewmodels.push(g); this.muzzles.push(muzzle);

    // launcher
    g = new THREE.Group(); muzzle = new THREE.Object3D();
    m = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.8, 14), green);
    m.rotation.x = Math.PI / 2; m.position.z = -0.25; g.add(m);
    m = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.025, 8, 16), gold); m.position.z = -0.65; g.add(m);
    m = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), red); m.position.z = -0.62; g.add(m);
    m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.07), wood); m.position.set(0, -0.15, 0.0); m.rotation.x = 0.3; g.add(m);
    muzzle.position.set(0, 0, -0.7); g.add(muzzle);
    this.viewmodels.push(g); this.muzzles.push(muzzle);

    for (const vm of this.viewmodels) {
      vm.scale.setScalar(0.55);
      vm.position.set(0.22, -0.2, -0.5);
      vm.visible = false;
      this.camera.add(vm);
    }
    this.viewmodels[0].visible = true;
    this.rocketMat = red;
  }

  switchWeapon(i) {
    if (i === this.weapon || i < 0 || i >= WEAPONS.length) return;
    this.viewmodels[this.weapon].visible = false;
    this.weapon = i;
    this.viewmodels[i].visible = true;
    this.reloading = 0;
    this.cooldown = 0.25;
    this.recoil = 0.6;
    this.updateHUD();
  }

  reload() {
    const w = WEAPONS[this.weapon];
    if (this.reloading > 0 || this.ammo[this.weapon] === w.mag) return;
    this.reloading = w.reload;
    sfx.reload();
    this.updateHUD();
  }

  shoot() {
    const w = WEAPONS[this.weapon];
    if (this.cooldown > 0 || this.reloading > 0) return;
    if (this.ammo[this.weapon] <= 0) { this.reload(); return; }
    this.ammo[this.weapon]--;
    this.cooldown = 1 / w.rate;
    this.recoil = Math.min(1, this.recoil + (w.kind === 'rocket' ? 1 : w.pellets > 1 ? 0.9 : 0.35));
    sfx[w.sound]();
    this.camera.updateMatrixWorld();
    for (const r of this.enemyRoots) r.updateMatrixWorld(true);
    const origin = this.camera.getWorldPosition(new THREE.Vector3());
    const forward = this.camera.getWorldDirection(new THREE.Vector3());
    const muzzle = this.muzzles[this.weapon].getWorldPosition(new THREE.Vector3());

    if (w.kind === 'rocket') {
      const r = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), this.rocketMat);
      r.position.copy(muzzle);
      this.scene.add(r);
      this.rockets.push({ mesh: r, vel: forward.clone().multiplyScalar(34), life: 4 });
    } else {
      const ray = new THREE.Raycaster();
      ray.far = 200;
      let anyHit = false;
      for (let p = 0; p < w.pellets; p++) {
        const dir = forward.clone();
        dir.x += (Math.random() - 0.5) * 2 * w.spread;
        dir.y += (Math.random() - 0.5) * 2 * w.spread;
        dir.z += (Math.random() - 0.5) * 2 * w.spread;
        dir.normalize();
        ray.set(origin, dir);
        const hits = ray.intersectObjects([...this.enemyRoots, ...this.solids], true);
        let end = origin.clone().addScaledVector(dir, 80);
        if (hits.length) {
          const h = hits[0];
          end = h.point;
          const enemy = findEnemy(h.object);
          if (enemy && !enemy.dead) {
            const head = h.point.y > enemy.holder.position.y + enemy.height * 0.78;
            this.damageEnemy(enemy, w.dmg * (head ? 1.6 : 1));
            anyHit = true;
            this.bursts.emit(h.point, enemy.type === 'ginger' ? 0xa0602a : 0xffffff, 4, 3, 0.06, 0.4);
          } else {
            this.bursts.emit(h.point, 0xeef4ff, 3, 2, 0.05, 0.3);
          }
        }
        if (p < 3) this.addTracer(muzzle, end, w.pellets > 1 ? 0xffffff : 0xff6070);
      }
      if (anyHit) this.hitMarker();
    }
    if (this.ammo[this.weapon] === 0) this.reload();
    this.updateHUD();
  }

  addTracer(a, b, color) {
    const geo = new THREE.BufferGeometry().setFromPoints([a.clone(), b.clone()]);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }));
    this.scene.add(line);
    this.tracers.push({ obj: line, life: 0.07 });
  }

  hitMarker() {
    const c = $('fps-cross');
    c.classList.add('hit');
    clearTimeout(this._hitT);
    this._hitT = setTimeout(() => c.classList.remove('hit'), 120);
    sfx.hit();
  }

  explode(pos, w) {
    sfx.boom();
    this.bursts.emit(pos, 0xffffff, 30, 9, 0.2, 0.8);
    this.bursts.emit(pos, 0xe0182c, 14, 7, 0.12, 0.6);
    this.bursts.emit(pos, 0xffd34d, 14, 7, 0.1, 0.6);
    let hit = false;
    for (const e of [...this.enemies]) {
      const d = e.holder.position.clone().setY(pos.y).distanceTo(pos);
      if (d < w.splash + e.def.radius) {
        this.damageEnemy(e, w.dmg * (1 - (d / (w.splash + e.def.radius)) * 0.6));
        hit = true;
      }
    }
    if (hit) this.hitMarker();
    const pd = pos.distanceTo(this.pos.clone().setY(1));
    if (pd < 3) this.hurt(Math.round((1 - pd / 3) * 25));
  }

  // ------------------------------------------------------------ enemies
  spawnEnemy(type) {
    const def = ETYPES[type];
    let mesh;
    if (type === 'snowman') mesh = makeSnowman(this.tex, 1.05);
    else if (type === 'ginger') mesh = makeGingerbread(this.tex, 1);
    else mesh = makeYeti(this.tex, 1);
    ownMaterials(mesh);
    const holder = new THREE.Group();
    holder.add(mesh);
    const sp = this.spawnPoints
      .map(([x, z]) => ({ x, z, d: Math.hypot(x - this.pos.x, z - this.pos.z) }))
      .filter((s) => s.d > 22)
      .sort(() => Math.random() - 0.5)[0] || { x: this.spawnPoints[0][0], z: this.spawnPoints[0][1] };
    holder.position.set(sp.x + (Math.random() - 0.5) * 4, 0, sp.z + (Math.random() - 0.5) * 4);
    this.scene.add(holder);
    const hb = new HealthBar(type === 'yeti' ? 1.6 : 1, 0.1);
    this.scene.add(hb.group);
    const hpMul = 1 + (this.wave - 1) * 0.08;
    const e = {
      type, def, holder, mesh, hb, hp: def.hp * hpMul, maxHp: def.hp * hpMul, dead: false,
      height: mesh.userData.height, attackCd: 1 + Math.random() * 2, strafe: Math.random() < 0.5 ? 1 : -1,
      stuckT: 0, detour: null, detourT: 0, lastPos: holder.position.clone(), flashT: 0, t: Math.random() * 10,
    };
    holder.userData.enemy = e;
    this.enemies.push(e);
    this.enemyRoots.push(holder);
  }

  damageEnemy(e, dmg) {
    if (e.dead) return;
    e.hp -= dmg;
    e.flashT = 0.08;
    flash(e.mesh, 0xff2222, 1);
    if (e.hp <= 0) {
      e.dead = true;
      this.kills++;
      this.score += e.def.score;
      sfx.pop();
      const pos = e.holder.position.clone().setY(e.height * 0.5);
      this.bursts.emit(pos, e.type === 'ginger' ? 0xa0602a : 0xffffff, e.type === 'yeti' ? 50 : 24, 6, e.type === 'yeti' ? 0.25 : 0.15, 0.9);
      if (Math.random() < (e.type === 'yeti' ? 1 : 0.18)) this.dropCookie(e.holder.position);
      this.scene.remove(e.holder, e.hb.group);
      for (const g of [e.holder, e.hb.group]) g.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
      this.enemies.splice(this.enemies.indexOf(e), 1);
      this.enemyRoots.splice(this.enemyRoots.indexOf(e.holder), 1);
      this.updateHUD();
    }
  }

  dropCookie(at) {
    const cookie = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.1, 18),
      mat('fps-cookie', () => new THREE.MeshStandardMaterial({ map: this.tex('gingerbread'), emissive: 0x442200, emissiveIntensity: 0.6 })));
    cookie.rotation.x = Math.PI / 2;
    const g = new THREE.Group();
    g.add(cookie);
    g.position.set(at.x, 0.8, at.z);
    this.scene.add(g);
    this.pickups.push({ obj: g, life: 25 });
  }

  // circle vs AABB push-out. Returns true if a collision happened.
  collide(p, r, feetY) {
    let hit = false;
    for (const b of this.boxes) {
      if (feetY >= b.h - 0.05) continue;
      const cx = Math.max(b.minX, Math.min(p.x, b.maxX)), cz = Math.max(b.minZ, Math.min(p.z, b.maxZ));
      const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (b.h - feetY < 0.45 && p === this.pos) { p.y = b.h; continue; } // step up
      hit = true;
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2);
        p.x = cx + (dx / d) * r; p.z = cz + (dz / d) * r;
      } else {
        // center inside box: push out the shortest way
        const opts = [[p.x - b.minX, -1, 0], [b.maxX - p.x, 1, 0], [p.z - b.minZ, 0, -1], [b.maxZ - p.z, 0, 1]].sort((a, c) => a[0] - c[0])[0];
        if (opts[1]) p.x = opts[1] < 0 ? b.minX - r : b.maxX + r; else p.z = opts[2] < 0 ? b.minZ - r : b.maxZ + r;
      }
    }
    return hit;
  }

  groundHeight(p, r) {
    let g = 0;
    for (const b of this.boxes) {
      if (p.x + r * 0.5 > b.minX && p.x - r * 0.5 < b.maxX && p.z + r * 0.5 > b.minZ && p.z - r * 0.5 < b.maxZ && b.h <= p.y + 0.05) g = Math.max(g, b.h);
    }
    return g;
  }

  lineOfSight(from, to) {
    const dir = to.clone().sub(from);
    const len = dir.length();
    const ray = new THREE.Raycaster(from, dir.normalize(), 0, len);
    return ray.intersectObjects(this.solids, true).length === 0;
  }

  updateEnemies(dt) {
    const player = this.pos;
    const tmp = new THREE.Vector3();
    for (const e of this.enemies) {
      const p = e.holder.position;
      e.t += dt;
      const toP = tmp.set(player.x - p.x, 0, player.z - p.z);
      const dist = toP.length();
      toP.normalize();
      let dir = toP.clone();
      if (e.def.ranged) {
        // snowmen keep a middle distance and strafe
        if (dist < 11) dir.negate();
        else if (dist < 20) dir = new THREE.Vector3(-toP.z * e.strafe, 0, toP.x * e.strafe);
        if (Math.random() < dt * 0.3) e.strafe *= -1;
      }
      if (e.detourT > 0) { e.detourT -= dt; dir = e.detour; }
      // separation
      for (const o of this.enemies) {
        if (o === e) continue;
        const dx = p.x - o.holder.position.x, dz = p.z - o.holder.position.z, d = Math.hypot(dx, dz);
        const min = e.def.radius + o.def.radius;
        if (d < min && d > 0.001) { dir.x += (dx / d) * 1.5; dir.z += (dz / d) * 1.5; }
      }
      dir.normalize();
      const stop = e.def.melee && dist < e.def.radius + 0.9;
      const speed = stop ? 0 : e.def.speed;
      p.x += dir.x * speed * dt;
      p.z += dir.z * speed * dt;
      this.collide(p, e.def.radius, 0);
      p.x = Math.max(-ARENA + 1.5, Math.min(ARENA - 1.5, p.x));
      p.z = Math.max(-ARENA + 1.5, Math.min(ARENA - 1.5, p.z));
      // stuck detection
      e.stuckT += dt;
      if (e.stuckT > 0.8) {
        if (speed > 0 && p.distanceTo(e.lastPos) < speed * 0.8 * 0.25 && e.detourT <= 0) {
          const s = Math.random() < 0.5 ? 1 : -1;
          e.detour = new THREE.Vector3(-toP.z * s, 0, toP.x * s);
          e.detourT = 1 + Math.random();
        }
        e.lastPos.copy(p);
        e.stuckT = 0;
      }
      e.holder.rotation.y = Math.atan2(player.x - p.x, player.z - p.z);
      // animation
      const moving = speed > 0;
      e.mesh.position.y = moving ? Math.abs(Math.sin(e.t * (e.type === 'ginger' ? 14 : 7))) * (e.type === 'ginger' ? 0.25 : 0.12) : 0;
      if (e.mesh.userData.limbs) e.mesh.userData.limbs.forEach((l, i) => { l.rotation.x = Math.sin(e.t * 14 + (i % 2 ? Math.PI : 0)) * 0.7; });
      if (e.flashT > 0) { e.flashT -= dt; if (e.flashT <= 0) flash(e.mesh, 0, 0); }
      // attacks
      e.attackCd -= dt;
      if (e.attackCd <= 0) {
        if (e.def.melee && dist < e.def.radius + 1.3 && Math.abs(player.y - p.y) < 2) {
          this.hurt(e.def.dmg);
          e.attackCd = 1 / e.def.attackRate;
          e.mesh.rotation.x = 0.4;
          setTimeout(() => { e.mesh.rotation.x = 0; }, 150);
        } else if (e.def.ranged && dist < e.def.range) {
          const from = p.clone().setY(e.height * 0.75);
          const target = player.clone().setY(player.y + 1.2);
          if (this.lineOfSight(from, target)) this.throwSnowball(from, target, e.def.dmg);
          e.attackCd = 1 / e.def.attackRate * (0.7 + Math.random() * 0.6);
        } else e.attackCd = 0.3;
      }
      e.hb.group.position.set(p.x, e.height + 0.35, p.z);
      e.hb.set(e.hp / e.maxHp);
      e.hb.face(this.camera);
    }
  }

  throwSnowball(from, target, dmg) {
    const speed = 20;
    const lead = target.clone().addScaledVector(this.vel.clone().setY(0), from.distanceTo(target) / speed * 0.6);
    const dir = lead.sub(from);
    const t = dir.length() / speed;
    const vel = dir.normalize().multiplyScalar(speed);
    vel.y += 0.5 * 9 * t;
    const wobble = 0.8 + t * 1.2;
    vel.x += (Math.random() - 0.5) * wobble; vel.z += (Math.random() - 0.5) * wobble;
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), mat('fps-ball', () => new THREE.MeshStandardMaterial({ map: this.tex('snow') })));
    m.position.copy(from);
    m.castShadow = true;
    this.scene.add(m);
    this.balls.push({ mesh: m, vel, dmg, life: 4 });
  }

  hurt(dmg) {
    if (this.dead) return;
    this.health = Math.max(0, this.health - dmg);
    sfx.hurt();
    const d = $('fps-damage');
    d.style.transition = 'none';
    d.style.opacity = Math.min(1, 0.35 + dmg / 30);
    requestAnimationFrame(() => { d.style.transition = 'opacity 0.5s'; d.style.opacity = 0; });
    this.updateHUD();
    if (this.health <= 0) this.die();
  }

  die() {
    this.dead = true;
    this.firing = false;
    this.controls.unlock();
    sfx.lose();
    showMessage('You got snowed under! ☃️', `You survived to wave ${this.wave} with ${this.kills} kills and a score of ${this.score}.`,
      [['Try Again', () => { this.ctx.exitToMenu(); document.querySelector('.card[data-mode="fps"]').click(); }, 'go'],
        ['Main Menu', () => this.ctx.exitToMenu()]]);
  }

  // ------------------------------------------------------------ waves
  nextWave() {
    this.wave++;
    const n = this.wave;
    const q = [];
    for (let i = 0; i < 3 + n * 2; i++) q.push('snowman');
    if (n >= 2) for (let i = 0; i < Math.floor(n * 1.5); i++) q.push('ginger');
    if (n >= 3) for (let i = 0; i < Math.floor(n / 3); i++) q.push('yeti');
    this.queue = q.sort(() => Math.random() - 0.5);
    this.spawnTimer = 1;
    this.banner(`Wave ${n}`);
    sfx.jingle();
    this.updateHUD();
  }

  banner(text, time = 2200) {
    const b = $('fps-banner');
    b.textContent = text;
    b.classList.add('show');
    clearTimeout(this._bannerT);
    this._bannerT = setTimeout(() => b.classList.remove('show'), time);
  }

  // ------------------------------------------------------------ input
  setupInput() {
    this.onKeyDown = (e) => {
      this.keys[e.code] = true;
      if (!this.controls.isLocked) return;
      if (e.code === 'KeyR') this.reload();
      if (e.code === 'Digit1') this.switchWeapon(0);
      if (e.code === 'Digit2') this.switchWeapon(1);
      if (e.code === 'Digit3') this.switchWeapon(2);
      if (e.code === 'Space') e.preventDefault();
    };
    this.onKeyUp = (e) => { this.keys[e.code] = false; };
    this.onMouseDown = (e) => {
      if (!this.controls.isLocked || e.button !== 0) return;
      this.firing = true;
      this.shoot();
    };
    this.onMouseUp = (e) => { if (e.button === 0) this.firing = false; };
    this.onWheel = (e) => {
      if (!this.controls.isLocked) return;
      this.switchWeapon((this.weapon + (e.deltaY > 0 ? 1 : -1) + WEAPONS.length) % WEAPONS.length);
    };
    this.onLock = () => {
      $('fps-pause').classList.add('hidden');
      if (this.wave === 0) this.nextWave();
    };
    this.onUnlock = () => {
      this.firing = false;
      this.keys = {};
      if (!this.dead) {
        $('fps-pause-title').textContent = 'Paused';
        $('fps-resume').textContent = 'Resume';
        $('fps-pause').classList.remove('hidden');
      }
    };
    this.onResume = () => {
      sfx.unlock();
      try {
        const r = this.ctx.renderer.domElement.requestPointerLock();
        if (r && r.catch) r.catch(() => {});
      } catch { /* browser refused; user can click again */ }
    };
    document.addEventListener('keydown', this.onKeyDown);
    document.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('mousedown', this.onMouseDown);
    document.addEventListener('mouseup', this.onMouseUp);
    document.addEventListener('wheel', this.onWheel);
    this.controls.addEventListener('lock', this.onLock);
    this.controls.addEventListener('unlock', this.onUnlock);
    $('fps-resume').addEventListener('click', this.onResume);
  }

  updateHUD() {
    const w = WEAPONS[this.weapon];
    $('fps-health-fill').style.width = this.health + '%';
    $('fps-health-text').textContent = Math.ceil(this.health);
    $('fps-weapon').textContent = `[${this.weapon + 1}] ${w.name}`;
    $('fps-ammo').textContent = this.reloading > 0 ? 'Reloading…' : `${this.ammo[this.weapon]} / ${w.mag}`;
    $('fps-wave').textContent = this.wave;
    $('fps-left').textContent = this.enemies.length + this.queue.length;
    $('fps-score').textContent = this.score;
  }

  // ------------------------------------------------------------ loop
  update(dt) {
    this.time += dt;
    this.snow.update(dt, this.pos);
    this.bursts.update(dt);
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) { this.scene.remove(t.obj); t.obj.geometry.dispose(); t.obj.material.dispose(); this.tracers.splice(i, 1); }
    }
    const active = this.controls.isLocked && !this.dead;
    if (!active) return;

    // movement
    const k = this.keys;
    const fwd = new THREE.Vector3();
    this.camera.getWorldDirection(fwd);
    fwd.y = 0; fwd.normalize();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const wish = new THREE.Vector3();
    if (k.KeyW || k.ArrowUp) wish.add(fwd);
    if (k.KeyS || k.ArrowDown) wish.sub(fwd);
    if (k.KeyD || k.ArrowRight) wish.add(right);
    if (k.KeyA || k.ArrowLeft) wish.sub(right);
    const sprint = k.ShiftLeft || k.ShiftRight;
    const speed = sprint ? 11 : 7;
    if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(speed);
    const accel = this.onGround ? 14 : 4;
    this.vel.x += (wish.x - this.vel.x) * Math.min(1, accel * dt);
    this.vel.z += (wish.z - this.vel.z) * Math.min(1, accel * dt);
    if (k.Space && this.onGround) { this.vel.y = JUMP; this.onGround = false; }
    this.vel.y -= GRAVITY * dt;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.pos.y += this.vel.y * dt;
    this.collide(this.pos, RADIUS, this.pos.y);
    const g = this.groundHeight(this.pos, RADIUS);
    if (this.pos.y <= g) { this.pos.y = g; this.vel.y = 0; this.onGround = true; } else this.onGround = this.pos.y - g < 0.02;
    const moving = wish.lengthSq() > 0 && this.onGround;
    this.bob += dt * (moving ? (sprint ? 14 : 10) : 0);
    const bobY = moving ? Math.sin(this.bob) * 0.05 : 0;
    this.camera.position.set(this.pos.x, this.pos.y + EYE + bobY, this.pos.z);

    // weapon
    this.cooldown -= dt;
    if (this.reloading > 0) {
      this.reloading -= dt;
      if (this.reloading <= 0) { this.reloading = 0; this.ammo[this.weapon] = WEAPONS[this.weapon].mag; this.updateHUD(); }
    }
    if (this.firing && WEAPONS[this.weapon].auto) this.shoot();
    this.recoil = Math.max(0, this.recoil - dt * 5);
    const vm = this.viewmodels[this.weapon];
    vm.position.set(0.22 + Math.cos(this.bob * 0.5) * (moving ? 0.008 : 0), -0.2 + Math.abs(Math.sin(this.bob * 0.5)) * (moving ? 0.01 : 0) - (this.reloading > 0 ? 0.1 : 0), -0.5 + this.recoil * 0.05);
    vm.rotation.x = this.recoil * 0.25 + (this.reloading > 0 ? -0.6 : 0);

    // waves
    if (this.queue.length) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.enemies.length < 14) {
        this.spawnEnemy(this.queue.shift());
        this.spawnTimer = Math.max(0.35, 1.4 - this.wave * 0.08);
        this.updateHUD();
      }
    } else if (!this.enemies.length && this.wave > 0) {
      if (this.betweenWaves === null) {
        this.betweenWaves = 4;
        const heal = Math.min(25, 100 - this.health);
        this.health += heal;
        this.score += this.wave * 250;
        this.banner(`Wave ${this.wave} cleared!${heal > 0 ? ` +${heal} health` : ''}`);
        sfx.coin();
        this.updateHUD();
      }
      this.betweenWaves -= dt;
      if (this.betweenWaves <= 0) { this.betweenWaves = null; this.nextWave(); }
    }
    if (this.queue.length || this.enemies.length) this.betweenWaves = null;

    this.updateEnemies(dt);

    // enemy snowballs
    const chest = this.pos.clone().setY(this.pos.y + 1.1);
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.vel.y -= 9 * dt;
      b.mesh.position.addScaledVector(b.vel, dt);
      b.life -= dt;
      const p = b.mesh.position;
      let gone = b.life <= 0 || p.y < 0.1;
      if (!gone && p.distanceTo(chest) < 0.75) { this.hurt(b.dmg); gone = true; }
      if (!gone) for (const box of this.boxes) {
        if (p.x > box.minX && p.x < box.maxX && p.z > box.minZ && p.z < box.maxZ && p.y < box.h) { gone = true; break; }
      }
      if (gone) {
        this.bursts.emit(p, 0xffffff, 8, 3, 0.08, 0.5);
        this.scene.remove(b.mesh);
        this.balls.splice(i, 1);
      }
    }
    // player rockets
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.vel.y -= 3 * dt;
      r.mesh.position.addScaledVector(r.vel, dt);
      r.life -= dt;
      const p = r.mesh.position;
      let boom = r.life <= 0 || p.y < 0.15;
      if (!boom) for (const box of this.boxes) {
        if (p.x > box.minX && p.x < box.maxX && p.z > box.minZ && p.z < box.maxZ && p.y < box.h) { boom = true; break; }
      }
      if (!boom) for (const e of this.enemies) {
        const ep = e.holder.position;
        if (Math.hypot(p.x - ep.x, p.z - ep.z) < e.def.radius + 0.3 && p.y < e.height + 0.2) { boom = true; break; }
      }
      if (boom) {
        this.explode(p.clone(), WEAPONS[2]);
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        this.rockets.splice(i, 1);
      }
    }
    // pickups
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const c = this.pickups[i];
      c.life -= dt;
      c.obj.rotation.y += dt * 2;
      c.obj.position.y = 0.8 + Math.sin(this.time * 3 + i) * 0.15;
      const near = Math.hypot(c.obj.position.x - this.pos.x, c.obj.position.z - this.pos.z) < 1.3 && Math.abs(this.pos.y - c.obj.position.y) < 2;
      if ((near && this.health < 100) || c.life <= 0) {
        if (near) { this.health = Math.min(100, this.health + 25); sfx.coin(); this.updateHUD(); }
        this.scene.remove(c.obj);
        this.pickups.splice(i, 1);
      }
    }
  }

  render() { this.ctx.renderer.render(this.scene, this.camera); }
  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }

  dispose() {
    document.removeEventListener('keydown', this.onKeyDown);
    document.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('mousedown', this.onMouseDown);
    document.removeEventListener('mouseup', this.onMouseUp);
    document.removeEventListener('wheel', this.onWheel);
    this.controls.removeEventListener('lock', this.onLock);
    this.controls.removeEventListener('unlock', this.onUnlock);
    $('fps-resume').removeEventListener('click', this.onResume);
    this.dead = true;
    if (this.controls.isLocked) this.controls.unlock();
    this.controls.dispose();
    clearTimeout(this._bannerT);
    $('fps-banner').classList.remove('show');
    $('hud-fps').classList.add('hidden');
    $('fps-pause').classList.add('hidden');
  }
}

function findEnemy(obj) {
  while (obj) {
    if (obj.userData.enemy) return obj.userData.enemy;
    obj = obj.parent;
  }
  return null;
}

function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
