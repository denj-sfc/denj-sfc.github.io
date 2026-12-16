// Builds the arena: a walled winter village square with eight enchanted gates.
import * as THREE from 'three';
import { TX, mulberry32 } from './textures.js';
import { mat, glowMat, tiledBox, scaleUV, mesh, makePresent } from './materials.js';

export const ARENA = 36;          // wall centre line
const WALL_T = 1.4, WALL_H = 2.8;
const GATE_OFF = 16, GATE_W = 4.4;

const BULB_COLORS = [0xff3040, 0x30ff70, 0xffc840, 0x4090ff, 0xfff0d0, 0xff60d0];

export function buildWorld(scene, quality = 2) {
  const W = { boxes: [], cyls: [], spawns: [], gates: [], pond: null, anim: [], emitters: [], lamps: [] };
  const rnd = mulberry32(1234);
  const bulbs = [];      // {x,y,z,c}
  const icicles = [];    // {x,y,z,s}

  const addCollider = (x, y, z, w, h, d, extra = {}) => {
    const b = { minX: x - w / 2, maxX: x + w / 2, minY: y, maxY: y + h, minZ: z - d / 2, maxZ: z + d / 2, ...extra };
    W.boxes.push(b);
    return b;
  };
  // Box resting on y, centred on x,z.
  const addBox = (w, h, d, x, y, z, material, { tile = 2, collide = true, cast = true, rotY = 0, parent = scene } = {}) => {
    const m = mesh(tiledBox(w, h, d, tile), material, { cast });
    m.position.set(x, y + h / 2, z);
    m.rotation.y = rotY;
    parent.add(m);
    if (collide) {
      const sw = rotY ? Math.abs(Math.cos(rotY)) * w + Math.abs(Math.sin(rotY)) * d : w;
      const sd = rotY ? Math.abs(Math.sin(rotY)) * w + Math.abs(Math.cos(rotY)) * d : d;
      addCollider(x, y, z, sw, h, sd);
    }
    return m;
  };
  const addCyl = (x, z, r, h, y = 0) => W.cyls.push({ x, z, r, minY: y, maxY: y + h });

  // ---------------------------------------------------------------- sky, fog, lights
  scene.background = TX.sky;
  scene.fog = new THREE.FogExp2(0x1d2f57, 0.0135);

  // the environment map (graphics.js) adds soft fill light, so the hemisphere is dimmer
  const hemi = new THREE.HemisphereLight(0x9ab8ff, 0x3a3550, 0.75);
  scene.add(hemi);
  const moonDir = new THREE.Vector3(-0.45, 0.62, -0.64).normalize();
  const moon = new THREE.DirectionalLight(0xc4d8ff, 1.5);
  moon.position.copy(moonDir).multiplyScalar(60);
  moon.target.position.set(0, 0, 0);
  if (quality >= 1) {
    moon.castShadow = true;
    const s = quality >= 2 ? 2048 : 1024;
    moon.shadow.mapSize.set(s, s);
    const c = moon.shadow.camera;
    c.left = -48; c.right = 48; c.top = 48; c.bottom = -48; c.near = 1; c.far = 140;
    moon.shadow.bias = -0.0005; moon.shadow.normalBias = 0.04;
  }
  scene.add(moon, moon.target);
  W.moonLight = moon;

  const moonSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.moon, fog: false, depthWrite: false, toneMapped: false, color: 0xffffff }));
  moonSprite.position.copy(moonDir).multiplyScalar(380);
  moonSprite.scale.setScalar(70);
  scene.add(moonSprite);

  // ---------------------------------------------------------------- ground
  const ground = mesh(scaleUV(new THREE.PlaneGeometry(320, 320), 80), mat('snow', { roughness: 0.92, color: 0xcfd9ec }), { cast: false });
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  W.groundMat = ground.material; W.moonDir = moonDir;
  const plaza = mesh(scaleUV(new THREE.CircleGeometry(10.5, 48), 6), mat('cobble', { roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }), { cast: false });
  plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.01;
  scene.add(plaza);
  // gentle snow drifts for variety (decorative)
  const driftGeo = new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const snowMat = mat('snow', { roughness: 0.95 });
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2, r = 12 + rnd() * 22;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const d = mesh(driftGeo, snowMat, { cast: false });
    d.scale.set(2 + rnd() * 3, 0.12 + rnd() * 0.12, 1.6 + rnd() * 2.5);
    d.position.set(x, -0.05, z);
    d.rotation.y = rnd() * 3;
    scene.add(d);
  }

  // ---------------------------------------------------------------- perimeter walls + gates
  const stone = mat('stone', { roughness: 0.9 });
  const A = ARENA;
  const segs = [[-A - WALL_T / 2, -GATE_OFF - GATE_W / 2], [-GATE_OFF + GATE_W / 2, GATE_OFF - GATE_W / 2], [GATE_OFF + GATE_W / 2, A + WALL_T / 2]];
  const barrierMat = new THREE.MeshBasicMaterial({ map: TX.barrier, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, color: 0x88ddff, toneMapped: false });
  W.barrierMat = barrierMat;
  const candy = mat('candy', { roughness: 0.35 });
  for (const side of ['n', 's', 'e', 'w']) {
    const horiz = side === 'n' || side === 's';
    const sgn = side === 'n' || side === 'w' ? -1 : 1;
    for (const [a, b] of segs) {
      const len = b - a, mid = (a + b) / 2;
      const [x, z, w, d] = horiz ? [mid, sgn * A, len, WALL_T] : [sgn * A, mid, WALL_T, len];
      addBox(w, WALL_H, d, x, 0, z, stone, { tile: 2.8 });
      addBox(w + 0.2, 0.3, d + 0.2, x, WALL_H, z, snowMat, { tile: 3, collide: false });
      addCollider(x, WALL_H, z, w, 40, d, { noBullet: true });
      // string lights sagging along the top of the wall
      const n = Math.floor(len / 0.9);
      for (let i = 0; i <= n; i++) {
        const t = i / n, along = a + t * len;
        const py = WALL_H - 0.14 - Math.sin((((along - a) / 3) % 1) * Math.PI) * 0.3;
        const off = (WALL_T / 2 + 0.05) * -sgn;
        bulbs.push(horiz ? { x: along, y: py, z: sgn * A + off } : { x: sgn * A + off, y: py, z: along });
      }
    }
    for (const g of [-GATE_OFF, GATE_OFF]) {
      const [gx, gz] = horiz ? [g, sgn * A] : [sgn * A, g];
      // pillars with lanterns
      for (const e of [-1, 1]) {
        const off = e * (GATE_W / 2 + 0.6);
        const [px, pz] = horiz ? [gx + off, gz] : [gx, gz + off];
        addBox(1.2, 3.6, 1.6, px, 0, pz, stone, { tile: 2.8 });
        addBox(1.4, 0.3, 1.8, px, 3.6, pz, snowMat, { collide: false });
        addCollider(px, 3.6, pz, 1.2, 40, 1.6, { noBullet: true });
        const lantern = mesh(new THREE.BoxGeometry(0.45, 0.6, 0.45), glowMat(0xffc56a));
        lantern.position.set(px, 4.2, pz);
        scene.add(lantern);
        W.lamps.push(new THREE.Vector3(px, 4.2, pz));
      }
      // candy cane arch over the gate
      const arch = mesh(new THREE.TorusGeometry(GATE_W / 2 + 0.6, 0.16, 10, 28, Math.PI), candy);
      arch.position.set(gx, 3.6, gz);
      if (!horiz) arch.rotation.y = Math.PI / 2;
      scene.add(arch);
      const wreath = mesh(new THREE.TorusGeometry(0.55, 0.2, 8, 18), mat('pine'));
      wreath.position.set(gx, 4.6 + GATE_W / 2 - 0.4, gz);
      if (!horiz) wreath.rotation.y = Math.PI / 2;
      scene.add(wreath);
      // enchanted barrier: blocks the player, lets the horde through
      const bw = GATE_W + 0.2;
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(bw, 3.6), barrierMat);
      plane.position.set(gx, 1.8, gz);
      if (!horiz) plane.rotation.y = Math.PI / 2;
      scene.add(plane);
      if (horiz) addCollider(gx, 0, gz, bw, 60, 0.6, { playerOnly: true });
      else addCollider(gx, 0, gz, 0.6, 60, bw, { playerOnly: true });
      const out = new THREE.Vector3(horiz ? gx : gx + sgn * 8, 0, horiz ? gz + sgn * 8 : gz);
      const inside = new THREE.Vector3(horiz ? gx : gx - sgn * 3, 0, horiz ? gz - sgn * 3 : gz);
      W.spawns.push(out);
      W.gates.push({ pos: new THREE.Vector3(gx, 0, gz), inside, out, horiz });
    }
  }

  // ---------------------------------------------------------------- the great tree
  const PLINTH_R = 3.4;
  const plinth = mesh(scaleUV(new THREE.CylinderGeometry(PLINTH_R, PLINTH_R + 0.15, 0.4, 40), 6, 0.5), stone);
  plinth.position.y = 0.2;
  scene.add(plinth);
  addCyl(0, 0, PLINTH_R, 0.4);
  const tree = makePineTree(13, { ornaments: true });
  tree.position.y = 0.4;
  scene.add(tree);
  addCyl(0, 0, 1.1, 14, 0.4);
  W.treeStar = tree.userData.star;
  // lights spiralling round the tree
  {
    const ra = tree.userData.radiusAt, y0 = 2.6, y1 = tree.userData.top * 0.93;
    for (let i = 0; i < 260; i++) {
      const t = i / 260, y = y0 + t * (y1 - y0), r = ra(y) + 0.06;
      const a = t * Math.PI * 2 * 8;
      bulbs.push({ x: Math.cos(a) * r, y: y + 0.4, z: Math.sin(a) * r });
    }
  }
  const treeLight = new THREE.PointLight(0xffb060, 60, 32, 1.6);
  treeLight.position.set(0, 7.5, 0);
  scene.add(treeLight);
  W.treeLight = treeLight;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.2, r = 2.6;
    const s = 0.5 + rnd() * 0.4;
    const p = makePresent(s, s * (0.7 + rnd() * 0.5), s, i);
    p.position.set(Math.cos(a) * r, 0.4, Math.sin(a) * r);
    p.rotation.y = rnd() * 3;
    scene.add(p);
  }

  // ---------------------------------------------------------------- houses
  const houses = [
    { x: -24, z: -24, wall: 'brick', face: 'z+' },
    { x: 24, z: -24, wall: 'ginger', face: 'z+' },
    { x: -24, z: 24, wall: 'planks', face: 'z-' },
    { x: 24, z: 24, wall: 'brick', face: 'z-' },
  ];
  for (const h of houses) buildHouse(h);

  function buildHouse({ x, z, wall, face }) {
    const w = 9, d = 7, hh = 4;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    if (face === 'z-') g.rotation.y = Math.PI;
    scene.add(g);
    const wm = mat(wall, { roughness: 0.9 });
    addBox(w, hh, d, 0, 0, 0, wm, { tile: wall === 'ginger' ? 3 : 2.4, collide: false, parent: g });
    addCollider(x, 0, z, w, 7.5, d);
    // gable roof made of two slabs
    const roofM = mat('roof', { roughness: 0.85 });
    const pitch = 0.6, half = d / 2 + 0.5, slabW = half / Math.cos(pitch);
    for (const s of [-1, 1]) {
      const slab = mesh(tiledBox(w + 1, 0.25, slabW, 3), roofM);
      slab.position.set(0, hh + Math.tan(pitch) * half / 2 + 0.05, s * half / 2);
      slab.rotation.x = s * pitch;
      g.add(slab);
    }
    // gable triangles
    const tri = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, Math.tan(pitch) * d / 2)]);
    const triGeo = scaleUV(new THREE.ShapeGeometry(tri), 0.4);
    for (const s of [-1, 1]) {
      const t = mesh(triGeo, wm);
      t.position.set(s * w / 2, hh, 0);
      t.rotation.y = s * Math.PI / 2;
      g.add(t);
    }
    // chimney
    addBox(0.9, 2.2, 0.9, w * 0.28, hh + 0.8, -d * 0.2, mat('brick'), { collide: false, parent: g, tile: 1.5 });
    const cw = new THREE.Vector3(w * 0.28, hh + 3.2, -d * 0.2).applyMatrix4(g.matrixWorld.compose(g.position, g.quaternion, g.scale));
    W.emitters.push({ type: 'smoke', pos: cw });
    // door + windows on the front
    const front = d / 2 + 0.03;
    const door = mesh(new THREE.PlaneGeometry(1.4, 2.4), mat('planks', { color: 0x9a5a3a }));
    door.position.set(0, 1.2, front);
    g.add(door);
    const wreath = mesh(new THREE.TorusGeometry(0.3, 0.1, 8, 16), mat('pine'));
    wreath.position.set(0, 1.9, front + 0.05);
    g.add(wreath);
    const bow = mesh(new THREE.SphereGeometry(0.08, 8, 6), mat(null, { color: 0xc0182a }));
    bow.position.set(0, 1.62, front + 0.1);
    g.add(bow);
    const winM = new THREE.MeshStandardMaterial({ map: TX.window, emissiveMap: TX.window, emissive: 0xffffff, emissiveIntensity: 1.4, roughness: 0.4 });
    for (const wx of [-2.8, 2.8]) {
      const wi = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), winM);
      wi.position.set(wx, 2, front);
      g.add(wi);
      const sill = mesh(new THREE.BoxGeometry(1.7, 0.18, 0.3), snowMat);
      sill.position.set(wx, 1.25, front);
      g.add(sill);
    }
    for (const s of [-1, 1]) {
      const wi = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), winM);
      wi.position.set(s * (w / 2 + 0.03), 2, 0);
      wi.rotation.y = s * Math.PI / 2;
      g.add(wi);
    }
    if (wall === 'ginger') {
      // icing trim and gumdrops for the gingerbread house
      const icing = mat(null, { color: 0xffffff, roughness: 0.4 });
      for (let i = 0; i < 12; i++) {
        const gd = mesh(new THREE.SphereGeometry(0.16, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(null, { color: [0xe0182c, 0x1db04a, 0xffc020, 0x3070ff][i % 4], roughness: 0.3 }));
        gd.position.set(-w / 2 + 0.4 + i * ((w - 0.8) / 11), hh + 0.02, front - 0.1);
        g.add(gd);
      }
      const band = mesh(new THREE.BoxGeometry(w + 0.1, 0.14, d + 0.1), icing);
      band.position.y = hh - 0.07;
      g.add(band);
      for (const s of [-1, 1]) {
        const cane = mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.6, 10), candy);
        cane.position.set(s * 1.0, 1.3, front + 0.12);
        g.add(cane);
      }
    }
    // string lights along the front and back eaves, icicles below
    g.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    for (const s of [-1, 1]) {
      for (let i = 0; i <= 18; i++) {
        const lx = -w / 2 - 0.3 + (i / 18) * (w + 0.6);
        v.set(lx, hh - 0.05 - Math.abs(Math.sin(i * 0.9)) * 0.12, s * (half + 0.05)).applyMatrix4(g.matrixWorld);
        bulbs.push({ x: v.x, y: v.y, z: v.z });
        if (i % 2 === 0) {
          v.set(lx + 0.25, hh - 0.15, s * (half - 0.1)).applyMatrix4(g.matrixWorld);
          icicles.push({ x: v.x, y: v.y, z: v.z, s: 0.5 + rnd() * 0.8 });
        }
      }
    }
  }

  // ---------------------------------------------------------------- frozen pond (slippery!)
  const pond = { x: -16, z: 8, r: 6.5 };
  W.pond = pond;
  const ice = mesh(scaleUV(new THREE.CircleGeometry(pond.r, 48), 2.5), mat('ice', { roughness: 0.08, metalness: 0.15, polygonOffset: true, polygonOffsetFactor: -2 }), { cast: false });
  ice.rotation.x = -Math.PI / 2; ice.position.set(pond.x, 0.015, pond.z);
  scene.add(ice);
  const rim = mesh(new THREE.TorusGeometry(pond.r + 0.1, 0.35, 8, 48), snowMat);
  rim.rotation.x = -Math.PI / 2; rim.scale.z = 0.5; rim.position.set(pond.x, 0.02, pond.z);
  scene.add(rim);
  for (let i = 0; i < 7; i++) {
    const a = rnd() * Math.PI * 2, rr = pond.r + 0.6 + rnd() * 0.6;
    const rock = mesh(new THREE.DodecahedronGeometry(0.35 + rnd() * 0.35, 0), mat('stone', { flatShading: true }));
    rock.position.set(pond.x + Math.cos(a) * rr, 0.1, pond.z + Math.sin(a) * rr);
    rock.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
    scene.add(rock);
  }

  // ---------------------------------------------------------------- cover: forts, crates, presents, stalls, sleigh
  const forts = [[0, -16, 7, 0], [-27, -4, 6, 1], [27, 0, 6, 1], [-4, 21, 6, 0], [9, 27, 5, 0], [-11, -27, 5, 0]];
  for (const [x, z, len, vert] of forts) {
    const [w, d] = vert ? [1.0, len] : [len, 1.0];
    addBox(w, 0.95, d, x, 0, z, snowMat, { tile: 2 });
    // a heap of snowballs behind each fort
    for (let i = 0; i < 5; i++) {
      const b = mesh(new THREE.SphereGeometry(0.16, 10, 8), snowMat);
      const o = (i - 2) * 0.3;
      b.position.set(x + (vert ? 0.75 : o), 0.16 + (i === 2 ? 0.2 : 0), z + (vert ? o : 0.75));
      scene.add(b);
    }
  }
  const crateM = mat('crate', { roughness: 0.85 });
  const crates = [[6, 9], [7.3, 10.3], [-7, -6], [20, -12], [-19, -16], [9, -24], [-9, 29], [30, -8], [-31, 18], [29, 30.5], [-30, -30.5]];
  for (const [x, z] of crates) {
    const c = mesh(new THREE.BoxGeometry(1.2, 1.2, 1.2), crateM);
    const ry = (rnd() - 0.5) * 0.3;
    c.position.set(x, 0.6, z); c.rotation.y = ry;
    scene.add(c);
    addCollider(x, 0, z, 1.25, 1.2, 1.25);
  }
  const stacks = [[-5, 12], [4, -11], [23, 7], [-21, -8], [13, 20], [-14, 22], [0, 31], [31, -24]];
  stacks.forEach(([x, z], i) => {
    const s1 = 1.0 + rnd() * 0.2;
    const p1 = makePresent(s1, 0.8, s1, i);
    p1.position.set(x, 0, z); p1.rotation.y = rnd();
    scene.add(p1);
    addCollider(x, 0, z, s1 * 1.1, 0.8, s1 * 1.1);
    const s2 = 0.55 + rnd() * 0.15;
    const p2 = makePresent(s2, s2, s2, i + 2);
    p2.position.set(x + (rnd() - 0.5) * 0.3, 0.8, z + (rnd() - 0.5) * 0.3); p2.rotation.y = rnd() * 3;
    scene.add(p2);
    addCollider(x, 0.8, z, s2, s2, s2);
    const s3 = 0.5;
    const p3 = makePresent(s3, s3 * 0.8, s3, i + 4);
    p3.position.set(x + s1 * 0.8, 0, z + 0.3); p3.rotation.y = rnd() * 3;
    scene.add(p3);
    addCollider(x + s1 * 0.8, 0, z + 0.3, s3, s3 * 0.8, s3);
  });

  buildStall(13, -8, 0, 0);
  buildStall(-10, -13, Math.PI / 2, 1);
  function buildStall(x, z, rot, variant) {
    const g = new THREE.Group();
    g.position.set(x, 0, z); g.rotation.y = rot;
    scene.add(g);
    const wood = mat('planks', { roughness: 0.85 });
    addBox(3.4, 1.1, 1.2, 0, 0, 0, wood, { parent: g, collide: false, tile: 1.6 });
    const vertical = Math.abs(Math.sin(rot)) > 0.5;
    addCollider(x, 0, z, vertical ? 1.2 : 3.4, 1.1, vertical ? 3.4 : 1.2);
    for (const sx of [-1.6, 1.6]) {
      const post = mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.8, 8), wood);
      post.position.set(sx, 1.4, -0.5);
      g.add(post);
    }
    const awning = mesh(new THREE.BoxGeometry(3.8, 0.08, 1.9), mat('candy', { roughness: 0.5 }));
    awning.position.set(0, 2.75, 0.2); awning.rotation.x = 0.28;
    g.add(awning);
    const awnSnow = mesh(new THREE.BoxGeometry(3.6, 0.06, 0.8), snowMat);
    awnSnow.position.set(0, 2.94, -0.15); awnSnow.rotation.x = 0.28;
    g.add(awnSnow);
    for (let i = 0; i < 4; i++) {
      const s = 0.3 + rnd() * 0.2;
      const p = makePresent(s, s, s, i + variant);
      p.position.set(-1.2 + i * 0.8, 1.1, 0);
      p.rotation.y = rnd();
      g.add(p);
    }
    const mug = mesh(new THREE.CylinderGeometry(0.1, 0.09, 0.2, 10), mat(null, { color: 0xc0182a }));
    mug.position.set(1.4, 1.2, 0.35);
    g.add(mug);
    g.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    for (let i = 0; i <= 10; i++) {
      v.set(-1.9 + i * 0.38, 2.42 - Math.abs(Math.sin(i * 0.8)) * 0.1, 1.12).applyMatrix4(g.matrixWorld);
      bulbs.push({ x: v.x, y: v.y, z: v.z });
    }
  }

  buildSleigh(19, 14, -0.5);
  function buildSleigh(x, z, rot) {
    const g = new THREE.Group();
    g.position.set(x, 0, z); g.rotation.y = rot;
    scene.add(g);
    const red = mat(null, { color: 0xb3121f, roughness: 0.4, metalness: 0.2 });
    const gold = mat('gold', { roughness: 0.3, metalness: 0.8 });
    const body = mesh(new THREE.BoxGeometry(3.6, 0.8, 1.8), red);
    body.position.set(0, 0.75, 0); g.add(body);
    const back = mesh(new THREE.BoxGeometry(0.4, 1.3, 1.8), red);
    back.position.set(-1.7, 1.2, 0); g.add(back);
    const curl = mesh(new THREE.TorusGeometry(0.5, 0.18, 8, 16, Math.PI * 1.3), red);
    curl.position.set(1.8, 1.0, 0); curl.rotation.z = -0.6; curl.scale.z = 4.5; g.add(curl);
    for (const s of [-0.8, 0.8]) {
      const runner = mesh(new THREE.BoxGeometry(4.2, 0.08, 0.1), gold);
      runner.position.set(0.1, 0.12, s); g.add(runner);
      const tip = mesh(new THREE.TorusGeometry(0.3, 0.05, 6, 12, Math.PI), gold);
      tip.position.set(2.2, 0.42, s); tip.rotation.z = -Math.PI / 2; g.add(tip);
      for (const px of [-1.2, 0, 1.2]) {
        const st = mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.3, 6), gold);
        st.position.set(px, 0.27, s); g.add(st);
      }
    }
    const trim = mesh(new THREE.BoxGeometry(3.65, 0.1, 1.85), gold);
    trim.position.set(0, 1.15, 0); g.add(trim);
    const sack = mesh(new THREE.SphereGeometry(0.8, 14, 10), mat('felt', { color: 0x8a5a3a }));
    sack.position.set(-0.6, 1.6, 0); sack.scale.set(1, 0.9, 0.9); g.add(sack);
    for (let i = 0; i < 4; i++) {
      const p = makePresent(0.4, 0.4, 0.4, i);
      p.position.set(0.4 + (i % 2) * 0.5, 1.15, -0.4 + Math.floor(i / 2) * 0.7); p.rotation.y = rnd() * 3;
      g.add(p);
    }
    const c = Math.cos(rot), s = Math.sin(rot);
    addCollider(x, 0, z, Math.abs(c) * 4.4 + Math.abs(s) * 2, 1.15, Math.abs(s) * 4.4 + Math.abs(c) * 2);
  }

  // ---------------------------------------------------------------- lamp posts
  const lampSpots = [[9, 9], [-9, 9], [9, -9], [-9, -9], [0, -27], [0, 26], [-27, 9], [27, -9], [-15, 30], [16, -30]];
  const lampLights = quality >= 2 ? 6 : quality >= 1 ? 4 : 2;
  lampSpots.forEach(([x, z], i) => {
    const post = mesh(new THREE.CylinderGeometry(0.09, 0.13, 3.6, 10), candy);
    post.position.set(x, 1.8, z);
    scene.add(post);
    const cap = mesh(new THREE.CylinderGeometry(0.32, 0.22, 0.12, 8), mat('metal', { metalness: 0.7, roughness: 0.4, color: 0x333333 }));
    cap.position.set(x, 4.25, z); scene.add(cap);
    const lamp = mesh(new THREE.BoxGeometry(0.34, 0.5, 0.34), glowMat(0xffd28a));
    lamp.position.set(x, 3.95, z); scene.add(lamp);
    addCyl(x, z, 0.16, 4);
    W.lamps.push(new THREE.Vector3(x, 3.95, z));
    if (i < lampLights) {
      const L = new THREE.PointLight(0xffc27a, 36, 17, 1.7);
      L.position.set(x, 3.7, z);
      scene.add(L);
    }
  });
  // soft glow halos around every lamp
  const haloMat = new THREE.SpriteMaterial({ map: TX.glow, color: 0xffc070, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 });
  for (const p of W.lamps) {
    const s = new THREE.Sprite(haloMat);
    s.position.copy(p); s.scale.setScalar(2.4);
    scene.add(s);
  }

  // inner corner trees
  for (const [x, z, h] of [[-31, 4, 6], [31, 12, 6.5], [-12, 31, 5], [12, -31.5, 5.5], [31, -31, 5], [-31, 31, 5.5], [5, 31, 4.5], [-31, -15, 5]]) {
    const t = makePineTree(h, { ornaments: false });
    t.position.set(x, 0, z);
    scene.add(t);
    addCyl(x, z, 0.5, h);
  }

  // ---------------------------------------------------------------- forest + mountains outside
  buildForest(scene, W, rnd);
  const mtnMat = new THREE.MeshStandardMaterial({ map: TX.snow, color: 0x8899bb, roughness: 1, flatShading: true });
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + rnd() * 0.2, r = 170 + rnd() * 60;
    const h = 40 + rnd() * 50, w = 40 + rnd() * 40;
    const m = new THREE.Mesh(new THREE.ConeGeometry(w, h, 6 + Math.floor(rnd() * 3), 1), mtnMat);
    m.position.set(Math.cos(a) * r, h / 2 - 4, Math.sin(a) * r);
    m.rotation.y = rnd() * 3;
    scene.add(m);
  }

  // ---------------------------------------------------------------- instanced bulbs + icicles
  const bulbGeo = new THREE.SphereGeometry(0.075, 8, 6);
  const bulbMesh = new THREE.InstancedMesh(bulbGeo, new THREE.MeshBasicMaterial({ toneMapped: false }), bulbs.length);
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  bulbs.forEach((b, i) => {
    m4.makeTranslation(b.x, b.y, b.z);
    bulbMesh.setMatrixAt(i, m4);
    b.c = BULB_COLORS[i % BULB_COLORS.length];
    bulbMesh.setColorAt(i, col.setHex(b.c).multiplyScalar(2.2));
  });
  scene.add(bulbMesh);
  W.bulbs = { mesh: bulbMesh, list: bulbs, timer: 0 };
  if (icicles.length) {
    const icGeo = new THREE.ConeGeometry(0.06, 0.5, 6);
    icGeo.rotateX(Math.PI); icGeo.translate(0, -0.25, 0);
    const icMesh = new THREE.InstancedMesh(icGeo, new THREE.MeshStandardMaterial({ color: 0xdff4ff, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.85 }), icicles.length);
    icicles.forEach((ic, i) => { m4.makeScale(1, ic.s, 1).setPosition(ic.x, ic.y, ic.z); icMesh.setMatrixAt(i, m4); });
    scene.add(icMesh);
  }

  W.update = (dt, time) => {
    barrierMat.map.offset.y = (time * 0.15) % 1;
    barrierMat.map.offset.x = Math.sin(time * 0.7) * 0.05;
    barrierMat.opacity = 0.7 + Math.sin(time * 3) * 0.15;
    treeLight.intensity = 45 + Math.sin(time * 2.3) * 6 + Math.sin(time * 7.1) * 3;
    if (W.treeStar) { W.treeStar.rotation.y = time * 0.6; W.treeStar.userData.glow.material.opacity = 0.75 + Math.sin(time * 3) * 0.2; }
    // twinkle: chase pattern + random sparkles
    const B = W.bulbs;
    B.timer -= dt;
    if (B.timer <= 0) {
      B.timer = 0.12;
      const phase = Math.floor(time * 4);
      for (let i = 0; i < B.list.length; i++) {
        const on = ((i + phase) % 5 !== 0) || Math.random() < 0.3;
        col.setHex(B.list[i].c).multiplyScalar(on ? 2.2 : 0.35);
        B.mesh.setColorAt(i, col);
      }
      B.mesh.instanceColor.needsUpdate = true;
    }
  };
  return W;
}

// ------------------------------------------------------------------ pine tree model
const pineGeoCache = new Map();
export function makePineTree(h = 6, { ornaments = false } = {}) {
  const g = new THREE.Group();
  const trunk = mesh(new THREE.CylinderGeometry(h * 0.04, h * 0.06, h * 0.25, 8), mat('bark'));
  trunk.position.y = h * 0.12;
  g.add(trunk);
  const pine = mat('pine', { roughness: 0.95, side: THREE.DoubleSide });
  const snow = mat('snow', { roughness: 0.95, side: THREE.DoubleSide });
  const layers = 5;
  const L = [];
  for (let i = 0; i < layers; i++) { const t = i / layers; L.push({ r: h * 0.36 * (1 - t * 0.75), lh: h * 0.32, base: h * 0.18 + t * h * 0.62 }); }
  // outer radius of the foliage at local height y
  const radiusAt = (y) => { let r = 0; for (const l of L) if (y >= l.base && y <= l.base + l.lh) r = Math.max(r, l.r * (1 - (y - l.base) / l.lh)); return r; };
  g.userData.radiusAt = radiusAt;
  g.userData.top = L[layers - 1].base + L[layers - 1].lh;
  for (let i = 0; i < layers; i++) {
    const t = i / layers;
    const r = h * 0.36 * (1 - t * 0.75), lh = h * 0.32;
    const key = `${r.toFixed(2)}_${lh.toFixed(2)}`;
    if (!pineGeoCache.has(key)) pineGeoCache.set(key, scaleUV(new THREE.ConeGeometry(r, lh, 14, 1, true), 3, 1));
    const cone = mesh(pineGeoCache.get(key), pine);
    cone.position.y = h * 0.18 + t * h * 0.62 + lh / 2;
    cone.rotation.y = i;
    g.add(cone);
    const cap = mesh(new THREE.ConeGeometry(r * 0.45, lh * 0.3, 14, 1, true), snow);
    cap.position.y = cone.position.y + lh * 0.36;
    g.add(cap);
  }
  if (ornaments) {
    const colors = [0xd01828, 0xf2c34d, 0x2060e0, 0xe8e8f0, 0x18a050, 0xe040b0];
    const geo = new THREE.SphereGeometry(h * 0.013, 12, 8);
    const rnd = mulberry32(77);
    const count = 110;
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.15, metalness: 0.6 }), count);
    const m4 = new THREE.Matrix4(), c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2;
      const y = L[0].base + 0.3 + rnd() * (g.userData.top * 0.9 - L[0].base - 0.3);
      const r = radiusAt(y) + h * 0.008;
      m4.makeTranslation(Math.cos(a) * r, y - h * 0.012, Math.sin(a) * r);
      inst.setMatrixAt(i, m4);
      inst.setColorAt(i, c.setHex(colors[i % colors.length]));
    }
    inst.castShadow = true;
    g.add(inst);
    // star on top
    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2, rr = i % 2 ? h * 0.035 : h * 0.085;
      if (i === 0) shape.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else shape.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    const starGeo = new THREE.ExtrudeGeometry(shape, { depth: h * 0.02, bevelEnabled: true, bevelSize: h * 0.008, bevelThickness: h * 0.008, bevelSegments: 1 });
    starGeo.center();
    const star = new THREE.Mesh(starGeo, glowMat(0xffd84a));
    star.position.y = h * 0.97;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.glow, color: 0xffd060, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(h * 0.3);
    star.add(glow);
    star.userData.glow = glow;
    star.userData.dynamic = true;
    g.add(star);
    g.userData.star = star;
  }
  return g;
}

function buildForest(scene, W, rnd) {
  const A = ARENA, spots = [];
  let tries = 0;
  while (spots.length < 230 && tries++ < 5000) {
    const x = (rnd() * 2 - 1) * 95, z = (rnd() * 2 - 1) * 95;
    const m = Math.max(Math.abs(x), Math.abs(z));
    if (m < A + 3.5) continue;
    // keep corridors in front of every gate open
    let blocked = false;
    for (const gt of W.gates) {
      const along = gt.horiz ? Math.abs(x - gt.pos.x) : Math.abs(z - gt.pos.z);
      const outward = gt.horiz ? Math.sign(gt.pos.z) * z : Math.sign(gt.pos.x) * x;
      if (along < 5.5 && outward > A - 2 && outward < A + 20) { blocked = true; break; }
    }
    if (blocked) continue;
    if (spots.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < 9)) continue;
    spots.push({ x, z, h: 6 + rnd() * 7, r: rnd() * 6 });
  }
  const H = 1;
  const trunkGeo = new THREE.CylinderGeometry(0.04 * H, 0.06 * H, 0.25 * H, 6); trunkGeo.translate(0, 0.12, 0);
  const layerGeos = [], capGeos = [];
  for (let i = 0; i < 4; i++) {
    const t = i / 4, r = 0.36 * (1 - t * 0.75), lh = 0.34;
    const g = scaleUV(new THREE.ConeGeometry(r, lh, 9, 1, true), 3, 1); g.translate(0, 0.18 + t * 0.62 + lh / 2, 0); layerGeos.push(g);
    const c = new THREE.ConeGeometry(r * 0.45, lh * 0.3, 9, 1, true); c.translate(0, 0.18 + t * 0.62 + lh / 2 + lh * 0.36, 0); capGeos.push(c);
  }
  const mk = (geo, material) => {
    const im = new THREE.InstancedMesh(geo, material, spots.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    spots.forEach((sp, i) => { q.setFromAxisAngle(up, sp.r); s.setScalar(sp.h); p.set(sp.x, 0, sp.z); m4.compose(p, q, s); im.setMatrixAt(i, m4); });
    im.castShadow = false; im.receiveShadow = false;
    scene.add(im);
  };
  mk(trunkGeo, mat('bark'));
  const pine = mat('pine', { roughness: 0.95 }), snow = mat('snow', { roughness: 0.95 });
  layerGeos.forEach((g) => mk(g, pine));
  capGeos.forEach((g) => mk(g, snow));
  // trees close to the arena block enemy movement too
  for (const sp of spots) if (Math.abs(sp.x) < 52 && Math.abs(sp.z) < 52) W.cyls.push({ x: sp.x, z: sp.z, r: 0.5, minY: 0, maxY: sp.h });
}
