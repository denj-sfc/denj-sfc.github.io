// Builds Frostmere village: a grid of zones (see layout.js), walled off from each other,
// with doors and snowdrifts to buy through, barricaded windows the horde climbs in by,
// indoor buildings and the great tree in the Town Square.
import * as THREE from 'three';
import { TX, mulberry32 } from './textures.js';
import { mat, glowMat, tiledBox, scaleUV, mesh, makePresent, roundedBox, projectUV } from './materials.js';
import { flameMaterial, updateFlames } from './graphics.js';
import { LightPool, POOL_SIZES } from './lightpool.js';
import { shadowGroup, partsProxy, mergeParts, mergeChildren, SHADOW_LAYER } from './merge.js';
import { decorate } from './decor.js';
import { ZONES, ZONE_KEYS, DOORS, WINDOWS, X_LINES, Z_LINES, BOUNDS, remap, DOOR_W, DOOR_H, WIN_W, WIN_SILL, WIN_TOP, BOARDS, isVertical, zoneCenter } from './layout.js';

const OUT_H = 2.8;                    // outdoor wall height
const WIN_H = WIN_TOP;                // top of a window opening

const BULB_COLORS = [0xff3040, 0x30ff70, 0xffc840, 0x4090ff, 0xfff0d0, 0xff60d0];

// a sign with big text, drawn on a canvas
const signCache = new Map();
export function signTexture(title, sub = '', { w = 512, h = 256, bg = '#3a2414', fg = '#ffe7b0', accent = '#ffcf5a' } = {}) {
  const key = [title, sub, w, h, bg, fg].join('|');
  if (signCache.has(key)) return signCache.get(key);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  // wood grain
  x.globalAlpha = 0.14;
  for (let i = 0; i < 26; i++) { x.fillStyle = i % 2 ? '#000' : '#fff'; x.fillRect(0, (i / 26) * h + Math.sin(i * 7) * 3, w, 2 + (i % 3)); }
  x.globalAlpha = 1;
  x.strokeStyle = accent; x.lineWidth = 8; x.strokeRect(8, 8, w - 16, h - 16);
  x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  const big = sub ? h * 0.3 : h * 0.4;
  x.font = `bold ${big}px "Trebuchet MS", sans-serif`;
  let tw = x.measureText(title).width;
  if (tw > w * 0.88) { x.font = `bold ${big * (w * 0.88) / tw}px "Trebuchet MS", sans-serif`; }
  x.shadowColor = 'rgba(0,0,0,0.6)'; x.shadowBlur = 6;
  x.fillText(title, w / 2, sub ? h * 0.38 : h / 2);
  if (sub) {
    x.fillStyle = accent; x.font = `bold ${h * 0.22}px "Trebuchet MS", sans-serif`;
    tw = x.measureText(sub).width;
    if (tw > w * 0.88) x.font = `bold ${h * 0.22 * (w * 0.88) / tw}px "Trebuchet MS", sans-serif`;
    x.fillText(sub, w / 2, h * 0.72);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  signCache.set(key, t);
  return t;
}

export function buildWorld(scene, quality = 2) {
  const W = { boxes: [], cyls: [], emitters: [], lamps: [], doors: [], windows: [], lights: [], fires: [], powerMats: [], anim: [] };
  const rnd = mulberry32(1234);
  const bulbs = [];      // {x,y,z,c}
  const icicles = [];    // {x,y,z,s}
  // a few real lights follow the lamps and fires that matter to the view (see lightpool.js)
  W.lightPool = new LightPool(scene, POOL_SIZES[Math.max(0, Math.min(3, quality))]);

  // Much of the village below is placed in the original map's coordinates; while RM is
  // on, everything added to the scene or registered as a collider is moved into the new,
  // bigger grid by remap() (layout.js). Each object moves as a whole, by where it stands.
  let RM = false;
  const sceneAdd = scene.add.bind(scene);
  scene.add = (...objs) => {
    if (RM) for (const o of objs) { const p = remap(o.position.x, o.position.z); o.position.x = p.x; o.position.z = p.z; }
    return sceneAdd(...objs);
  };
  const remapped = (fn) => { const was = RM; RM = true; try { return fn(); } finally { RM = was; } };
  const raw = (fn) => { const was = RM; RM = false; try { return fn(); } finally { RM = was; } };
  const addCollider = (x, y, z, w, h, d, extra = {}) => {
    if (RM) ({ x, z } = remap(x, z));
    const b = { minX: x - w / 2, maxX: x + w / 2, minY: y, maxY: y + h, minZ: z - d / 2, maxZ: z + d / 2, ...extra };
    W.boxes.push(b);
    return b;
  };
  W.addCollider = addCollider;
  // Box resting on y, centred on x,z.
  const addBox = (w, h, d, x, y, z, material, { tile = 2, collide = true, cast = true, rotY = 0, parent = scene, extra = {} } = {}) => {
    const m = mesh(tiledBox(w, h, d, tile), material, { cast });
    m.position.set(x, y + h / 2, z);
    m.rotation.y = rotY;
    parent.add(m);
    if (collide) {
      const sw = rotY ? Math.abs(Math.cos(rotY)) * w + Math.abs(Math.sin(rotY)) * d : w;
      const sd = rotY ? Math.abs(Math.sin(rotY)) * w + Math.abs(Math.cos(rotY)) * d : d;
      addCollider(x, y, z, sw, h, sd, extra);
    }
    return m;
  };
  const addCyl = (x, z, r, h, y = 0) => { if (RM) ({ x, z } = remap(x, z)); W.cyls.push({ x, z, r, minY: y, maxY: y + h }); };
  W.addBox = addBox; W.addCyl = addCyl;
  // a box spanning [a, b] along a wall line
  const segBox = (vert, at, a, b, y0, y1, T, material, tile, extra) => {
    const len = b - a, mid = (a + b) / 2;
    if (len <= 0.01 || y1 - y0 <= 0.01) return null;
    return vert ? addBox(T, y1 - y0, len, at, y0, mid, material, { tile, extra }) : addBox(len, y1 - y0, T, mid, y0, at, material, { tile, extra });
  };
  const at3 = (vert, line, along, y = 0) => (vert ? new THREE.Vector3(line, y, along) : new THREE.Vector3(along, y, line));

  // ---------------------------------------------------------------- sky, fog, lights
  scene.background = TX.sky;
  scene.fog = new THREE.FogExp2(0x1d2f57, 0.0115);
  const hemi = new THREE.HemisphereLight(0x9ab8ff, 0x3a3550, 0.75);
  scene.add(hemi);
  const moonDir = new THREE.Vector3(-0.45, 0.62, -0.64).normalize();
  const moon = new THREE.DirectionalLight(0xc4d8ff, 1.5);
  moon.position.copy(moonDir).multiplyScalar(70);
  moon.target.position.set(0, 0, 0);
  if (quality >= 1) {
    moon.castShadow = true;
    const s = quality >= 2 ? 2048 : 1024;
    moon.shadow.mapSize.set(s, s);
    const c = moon.shadow.camera;
    c.left = -50; c.right = 50; c.top = 50; c.bottom = -50; c.near = 1; c.far = 160;
    moon.shadow.bias = -0.0005; moon.shadow.normalBias = 0.04;
  }
  sceneAdd(moon, moon.target);
  W.moonLight = moon;
  // shadow-only stand-ins for moving models (see pivotShadows)
  moon.shadow.camera.layers.enable(SHADOW_LAYER);
  // the shadow map covers 100 m around whoever is looking, not the whole village
  // It follows in whole shadow-map texels, measured across the moon's view: moved by
  // anything else, every shadow edge is rasterised afresh and the stair-steps along it
  // crawl and pop as you walk.
  const lf = moonDir.clone().negate(), lr = new THREE.Vector3().crossVectors(lf, new THREE.Vector3(0, 1, 0)).normalize();
  const lu = new THREE.Vector3().crossVectors(lr, lf).normalize(), _ft = new THREE.Vector3();
  W.followShadow = (p) => {
    const c = moon.shadow.camera, texel = (c.right - c.left) / moon.shadow.mapSize.x;
    const r = Math.round((p.x * lr.x + p.y * lr.y + p.z * lr.z) / texel) * texel;
    const u = Math.round((p.x * lu.x + p.y * lu.y + p.z * lu.z) / texel) * texel;
    const f = p.x * lf.x + p.y * lf.y + p.z * lf.z;
    _ft.copy(lr).multiplyScalar(r).addScaledVector(lu, u).addScaledVector(lf, f);
    if (_ft.distanceToSquared(moon.target.position) < 1e-10) return;
    moon.target.position.copy(_ft); moon.position.copy(moonDir).multiplyScalar(70).add(_ft);
    moon.target.updateMatrixWorld();
  };
  const moonSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.moon, fog: false, depthWrite: false, toneMapped: false, color: 0xffffff }));
  moonSprite.position.copy(moonDir).multiplyScalar(380);
  moonSprite.scale.setScalar(70);
  scene.add(moonSprite);

  // ---------------------------------------------------------------- ground
  const ground = mesh(scaleUV(new THREE.PlaneGeometry(700, 700), 175), mat('snow', { roughness: 0.92, color: 0xcfd9ec }), { cast: false });
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  W.groundMat = ground.material; W.moonDir = moonDir;
  const snowMat = mat('snow', { roughness: 0.95 });
  const cobble = mat('cobble', { roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 });
  const flat = (w, d, x, z, material, rep, y = 0.012) => {
    const m = mesh(scaleUV(new THREE.PlaneGeometry(w, d), w / rep, d / rep), material, { cast: false });
    m.rotation.x = -Math.PI / 2; m.position.set(x, y, z);
    scene.add(m);
    return m;
  };
  const zc = (k) => zoneCenter(k);
  const zsize = (k) => { const [x0, x1, z0, z1] = ZONES[k].rect; return [x1 - x0, z1 - z0]; };
  const plaza = mesh(scaleUV(new THREE.CircleGeometry(12, 56), 7), cobble, { cast: false });
  plaza.rotation.x = -Math.PI / 2; plaza.position.set(zc('square')[0], 0.012, zc('square')[1]);
  scene.add(plaza);
  flat(5, zsize('yard')[1], zc('yard')[0], zc('yard')[1], cobble, 3.5);       // workshop yard lane
  flat(7, zsize('market')[1], zc('market')[0], zc('market')[1], cobble, 3.5); // market street
  flat(zsize('depot')[0], 5, zc('depot')[0], zc('depot')[1], cobble, 3.5);    // depot lane
  const driftGeo = new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  // keep drifts off the pond and the rink (centre, radii with a margin for the drift itself)
  const pondC = remap(-24, -1);
  const noDrift = [[pondC.x, pondC.z, 10, 10], [30, -66, 14, 11]];
  const onIce = (x, z) => noDrift.some(([cx, cz, rx, rz]) => ((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2 < 1);
  for (const k of ZONE_KEYS.filter((q) => !ZONES[q].indoor)) {
    const [x0, x1, z0, z1] = ZONES[k].rect;
    for (let i = 0; i < 7; i++) {
      const d = mesh(driftGeo, snowMat, { cast: false });
      d.scale.set(1.5 + rnd() * 2.5, 0.1 + rnd() * 0.1, 1.2 + rnd() * 2);
      let x, z, tries = 0;
      do { x = x0 + 3 + rnd() * (x1 - x0 - 6); z = z0 + 3 + rnd() * (z1 - z0 - 6); } while (onIce(x, z) && ++tries < 20);
      d.position.set(x, -0.05, z);
      d.rotation.y = rnd() * 3;
      scene.add(d);
    }
  }

  const plankMat = mat('planks', { color: 0xc29a6a, roughness: 0.8 });
  const hay = mat('straw', { roughness: 1 });
  const hayEnd = mat('straw_end', { roughness: 1 });
  const twine = mat(null, { color: 0x6a4e2e, roughness: 0.9 });
  // A round bale: straw wound round the circumference (the photo's strands run along v,
  // so the side's UVs are swapped and scaled to its 0.54 m tile) with spiral ends.
  const STRAW_TILE = 0.54;
  const roundBale = (r, len) => {
    const geo = new THREE.CylinderGeometry(r, r, len, 20, 1);
    const uv = geo.attributes.uv, sideVerts = 21 * 2;
    for (let i = 0; i < sideVerts; i++) { const u = uv.getX(i), v = uv.getY(i); uv.setXY(i, v * len / STRAW_TILE, u * Math.PI * 2 * r / STRAW_TILE); }
    const m = new THREE.Mesh(geo, [hay, hayEnd, hayEnd]); m.castShadow = m.receiveShadow = true;
    return m;
  };
  // a square bale: soft edges and two bands of twine
  const squareBale = (w, h, d) => {
    const g = new THREE.Group();
    g.add(mesh(projectUV(roundedBox(w, h, d, 0.07), STRAW_TILE), hay));
    for (const e of [-1, 1]) { const t = mesh(new THREE.BoxGeometry(0.03, h + 0.012, d + 0.012), twine, { cast: false }); t.position.x = e * w * 0.25; g.add(t); }
    return g;
  };
  const pointLight = (x, y, z, color, intensity, range, { flicker = 0, power = false } = {}) => {
    const L = new THREE.PointLight(color, intensity, range, 1.6);
    if (RM) ({ x, z } = remap(x, z));
    L.position.set(x, y, z);
    W.lightPool.add(L);
    W.lights.push({ L, base: intensity, flicker, power, seed: rnd() * 10 });
    return L;
  };
  const hangLamp = (x, y, z, color = 0xffd28a) => {
    const cord = mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 4), mat(null, { color: 0x222222 }));
    cord.position.set(x, y + 0.4, z); scene.add(cord);
    const shade = mesh(new THREE.ConeGeometry(0.45, 0.35, 12, 1, true), mat('metal', { color: 0x2a4a3a, metalness: 0.5, roughness: 0.5, side: THREE.DoubleSide }));
    shade.position.set(x, y, z); scene.add(shade);
    const bulb = mesh(new THREE.SphereGeometry(0.14, 10, 8), glowMat(color));
    bulb.position.set(x, y - 0.12, z); scene.add(bulb);
  };

  W.embers = [];
  const hearth = (o) => { const { group, emberM } = buildHearth(o); scene.add(group); W.embers.push(emberM); return group; };

  // ---------------------------------------------------------------- walls between zones
  const stone = mat('stone', { roughness: 0.9 });
  // glossy boiled sugar: a clear lacquer coat over the stripes
  const candy = mat('candy', { roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
  const wood = mat('planks', { roughness: 0.85 });
  const darkWood = mat('planks', { roughness: 0.8, color: 0x8a6448 });
  const zoneWall = (k) => mat(ZONES[k].wall, { roughness: 0.9, ...(ZONES[k].wallColor ? { color: ZONES[k].wallColor } : ZONES[k].wall === 'planks' ? { color: 0xd8a878 } : {}) });
  const doorsOn = (vert, line, a, b) => DOORS.filter((d) => isVertical(d.x, d.z) === vert && (vert ? d.x : d.z) === line && (vert ? d.z : d.x) > a && (vert ? d.z : d.x) < b);
  const winsOn = (vert, line, a, b) => WINDOWS.map((w, i) => ({ ...w, i })).filter((w) => isVertical(w.x, w.z) === vert && (vert ? w.x : w.z) === line && (vert ? w.z : w.x) > a && (vert ? w.z : w.x) < b);
  for (const vert of [true, false]) {
    const spans = vert ? Z_LINES : X_LINES;
    for (const line of vert ? X_LINES : Z_LINES) {
      for (let s = 0; s < spans.length - 1; s++) {
        const a = spans[s], b = spans[s + 1];
        // zones either side of this stretch of wall
        const mid = (a + b) / 2;
        const side = (o) => { const p = vert ? [line + o, mid] : [mid, line + o]; return ZONE_KEYS.find((k) => { const [x0, x1, z0, z1] = ZONES[k].rect; return p[0] > x0 && p[0] < x1 && p[1] > z0 && p[1] < z1; }) || null; };
        const zA = side(-1), zB = side(1);
        const indoor = [zA, zB].filter((k) => k && ZONES[k].indoor);
        const outer = !zA || !zB;
        const H = indoor.length ? Math.max(...indoor.map((k) => ZONES[k].ceil)) : OUT_H;
        const T = outer ? 1.2 : 0.8;
        const material = indoor.length ? zoneWall(indoor[0]) : stone;
        const tile = indoor.length ? (ZONES[indoor[0]].wall === 'ginger' ? 3 : 2.4) : 2.8;
        const ops = [...doorsOn(vert, line, a, b).map((d) => ({ t: vert ? d.z : d.x, w: DOOR_W, h: DOOR_H, door: d })), ...winsOn(vert, line, a, b).map((w) => ({ t: vert ? w.z : w.x, w: WIN_W, h: WIN_H, win: w }))].sort((p, q) => p.t - q.t);
        let cur = a - (s === 0 ? T / 2 : 0);
        const end = b + (s === spans.length - 2 ? T / 2 : 0);
        // invisible and tall: nobody climbs or rocket-jumps over a wall
        const tall = (p, q, y0) => { if (q - p > 0.01) { const m = (p + q) / 2; if (vert) addCollider(line, y0, m, T, 60 - y0, q - p, { noBullet: true, hard: true }); else addCollider(m, y0, line, q - p, 60 - y0, T, { noBullet: true, hard: true }); } };
        for (const o of ops) {
          segBox(vert, line, cur, o.t - o.w / 2, 0, H, T, material, tile, { hard: true });
          tall(cur, o.t - o.w / 2, H);
          // lintel above the opening; a window also has a solid sill below it
          if (H > o.h) segBox(vert, line, o.t - o.w / 2, o.t + o.w / 2, o.h, H, T, material, tile, { hard: true });
          // (no collider: the horde climbs through it, and the window's own collider stops players)
          if (o.win) { if (vert) addBox(T, WIN_SILL, o.w, line, 0, o.t, material, { tile, collide: false }); else addBox(o.w, WIN_SILL, T, o.t, 0, line, material, { tile, collide: false }); }
          if (o.door) tall(o.t - o.w / 2, o.t + o.w / 2, Math.max(H, DOOR_H + 0.25));
          cur = o.t + o.w / 2;
        }
        segBox(vert, line, cur, end, 0, H, T, material, tile, { hard: true });
        tall(cur, end, H);
        if (!indoor.length) {
          // snow on top and lights sagging along it
          const cap = vert ? new THREE.BoxGeometry(T + 0.2, 0.3, b - a + T) : new THREE.BoxGeometry(b - a + T, 0.3, T + 0.2);
          const cm = mesh(cap, snowMat); cm.position.copy(at3(vert, line, mid, H + 0.15)); scene.add(cm);
          const n = Math.floor((b - a) / 0.9);
          for (const sgn of outer ? [zA ? 1 : -1].map((q) => -q) : [-1, 1]) {
            for (let i = 0; i <= n; i++) {
              const t = i / n, along = a + t * (b - a);
              if (ops.some((o) => Math.abs(o.t - along) < o.w / 2 + 0.2)) continue;
              const py = H - 0.14 - Math.sin((((along - a) / 3) % 1) * Math.PI) * 0.3;
              const p = at3(vert, line + sgn * (T / 2 + 0.05), along, py);
              bulbs.push({ x: p.x, y: p.y, z: p.z });
            }
          }
        }
        for (const o of ops) {
          if (o.door) buildDoor(o.door, vert, H, T, !indoor.length);
          else buildWindow(o.win, vert, H, T, material);
        }
      }
    }
  }

  // ---------------------------------------------------------------- doors and snowdrifts
  function buildDoor(def, vert, H, T, outdoor) {
    const c = new THREE.Vector3(def.x, 0, def.z);
    const [cbx, cbz] = zoneCenter(def.b);
    const g = new THREE.Group();
    g.position.copy(c);
    if (vert) g.rotation.y = Math.PI / 2;
    g.userData.dynamic = true;
    scene.add(g);
    // collider fills the gap (bullets stop at it too)
    const box = vert ? addCollider(def.x, 0, def.z, T + 0.1, 60, DOOR_W, { hard: true, door: def.id }) : addCollider(def.x, 0, def.z, DOOR_W, 60, T + 0.1, { hard: true, door: def.id });
    const parts = [];
    if (def.kind === 'drift') {
      // pillars + candy cane arch, then a heap of snow and presents in the gap
      for (const e of [-1, 1]) {
        const p = at3(vert, vert ? def.x : def.z, (vert ? def.z : def.x) + e * (DOOR_W / 2 + 0.55));
        addBox(1.1, 3.6, 1.1, p.x, 0, p.z, stone, { tile: 2.8, collide: true, extra: { hard: true } });
        addBox(1.3, 0.3, 1.3, p.x, 3.6, p.z, snowMat, { collide: false });
        const lantern = mesh(new THREE.BoxGeometry(0.4, 0.55, 0.4), glowMat(0xffc56a));
        lantern.position.set(p.x, 4.15, p.z);
        scene.add(lantern);
        W.lamps.push(new THREE.Vector3(p.x, 4.15, p.z));
      }
      const arch = mesh(new THREE.TorusGeometry(DOOR_W / 2 + 0.55, 0.16, 10, 28, Math.PI), candy);
      arch.position.set(c.x, 3.6, c.z);
      if (vert) arch.rotation.y = Math.PI / 2;
      scene.add(arch);
      const heap = mesh(new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), snowMat);
      heap.scale.set(DOOR_W / 2 + 0.3, 2.3, 1.3);
      g.add(heap); parts.push(heap);
      for (let i = 0; i < 5; i++) {
        const s = 0.5 + rnd() * 0.35;
        const p = makePresent(s, s * 0.8, s, i);
        p.position.set(-1.2 + i * 0.6, 0.6 + rnd() * 1.0, (rnd() - 0.5) * 1.4);
        p.rotation.set(rnd() * 0.6, rnd() * 3, rnd() * 0.6);
        g.add(p); parts.push(p);
      }
      // sawhorse barrier
      const bar = mesh(new THREE.BoxGeometry(DOOR_W + 0.4, 0.22, 0.08), candy);
      bar.position.set(0, 1.1, 0.0); g.add(bar); parts.push(bar);
    } else {
      // two wooden doors with a wreath
      const red = mat('planks', { color: 0xa84a3a, roughness: 0.75 });
      const gold = mat('gold', { metalness: 0.8, roughness: 0.3 });
      for (const e of [-1, 1]) {
        const hinge = new THREE.Group();
        hinge.position.set(e * DOOR_W / 2, 0, 0);
        const leaf = mesh(tiledBox(DOOR_W / 2 - 0.04, DOOR_H - 0.05, 0.14, 1.4), red);
        leaf.position.set(-e * (DOOR_W / 4), (DOOR_H - 0.05) / 2, 0);
        hinge.add(leaf);
        const knob = mesh(new THREE.SphereGeometry(0.06, 8, 6), gold);
        knob.position.set(-e * (DOOR_W / 2 - 0.25), 1.15, 0.1); hinge.add(knob);
        const knob2 = knob.clone(); knob2.position.z = -0.1; hinge.add(knob2);
        for (const y of [0.5, DOOR_H - 0.6]) { const strap = mesh(new THREE.BoxGeometry(DOOR_W / 2 - 0.2, 0.08, 0.16), mat('metal', { color: 0x333333, metalness: 0.6, roughness: 0.4 })); strap.position.set(-e * DOOR_W / 4, y, 0); hinge.add(strap); }
        g.add(hinge); parts.push(hinge);
        hinge.userData.e = e;
      }
      for (const z of [-0.12, 0.12]) {
        const wreath = mesh(new THREE.TorusGeometry(0.32, 0.11, 8, 18), mat('pine'));
        wreath.position.set(0, 2.5, z); g.add(wreath); parts.push(wreath);
      }
      // frame
      const frame = mat('planks', { color: 0x6a4a30 });
      for (const e of [-1, 1]) addBox(vert ? T + 0.25 : 0.22, DOOR_H + 0.1, vert ? 0.22 : T + 0.25, c.x + (vert ? 0 : e * (DOOR_W / 2 + 0.11)), 0, c.z + (vert ? e * (DOOR_W / 2 + 0.11) : 0), frame, { collide: false });
      addBox(vert ? T + 0.25 : DOOR_W + 0.5, 0.22, vert ? DOOR_W + 0.5 : T + 0.25, c.x, DOOR_H, c.z, frame, { collide: false });
    }
    // price signs on both faces
    const sign = new THREE.MeshBasicMaterial({ map: signTexture(def.kind === 'drift' ? 'Snowdrift' : ZONES[def.b].name, `${def.cost} cookies`), toneMapped: false });
    const signs = [];
    for (const e of [-1, 1]) {
      const sm = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.75), sign);
      sm.position.set(0, def.kind === 'drift' ? 1.55 : 1.75, e * (T / 2 + (def.kind === 'drift' ? 0.75 : 0.12)));
      if (e < 0) sm.rotation.y = Math.PI;
      g.add(sm); signs.push(sm);
    }
    // which side of the door zone b is on, for swinging the doors into it
    const intoB = vert ? Math.sign(cbx - def.x) : Math.sign(cbz - def.z);
    W.doors.push({ def, g, box, parts, signs, vert, intoB, open: false, t: 0 });
  }

  // ---------------------------------------------------------------- barricaded windows
  function buildWindow(def, vert, H, T, wallMat) {
    const [cx, cz] = zoneCenter(def.zone);
    const n = vert ? [Math.sign(cx - def.x), 0] : [0, Math.sign(cz - def.z)];
    const t = [-n[1], n[0]];
    const c = new THREE.Vector3(def.x, 0, def.z);
    // frame posts and a sill
    const frame = mat('planks', { color: 0x5a3c26 });
    const SH = WIN_H - WIN_SILL;
    for (const e of [-1, 1]) {
      const p = c.clone().add(new THREE.Vector3(t[0] * e * (WIN_W / 2 + 0.08), 0, t[1] * e * (WIN_W / 2 + 0.08)));
      addBox(vert ? T + 0.2 : 0.16, SH, vert ? 0.16 : T + 0.2, p.x, WIN_SILL, p.z, frame, { collide: false });
    }
    addBox(vert ? T + 0.2 : WIN_W + 0.3, 0.16, vert ? WIN_W + 0.3 : T + 0.2, c.x, WIN_H - 0.08, c.z, frame, { collide: false });
    // a deep wooden sill, scuffed by everything that has climbed over it, with snow on top
    addBox(vert ? T + 0.4 : WIN_W + 0.4, 0.1, vert ? WIN_W + 0.4 : T + 0.4, c.x, WIN_SILL - 0.05, c.z, frame, { collide: false });
    addBox(vert ? T + 0.1 : WIN_W - 0.1, 0.07, vert ? WIN_W - 0.1 : T + 0.1, c.x, WIN_SILL + 0.05, c.z, snowMat, { collide: false });
    // boards (dynamic: they come and go)
    const g = new THREE.Group();
    g.userData.dynamic = true;
    g.position.copy(c);
    g.rotation.y = Math.atan2(n[0], n[1]);
    scene.add(g);
    const planks = [];
    for (let i = 0; i < BOARDS; i++) {
      const p = mesh(new THREE.BoxGeometry(WIN_W + 0.35, 0.24, 0.07), plankMat);
      p.position.set((rnd() - 0.5) * 0.1, WIN_SILL + 0.2 + i * (WIN_H - WIN_SILL - 0.4) / (BOARDS - 1), T / 2 + 0.07);
      p.rotation.z = (rnd() - 0.5) * 0.35;
      p.userData.base = { x: p.position.x, y: p.position.y, z: p.position.z, rz: p.rotation.z };
      g.add(p); planks.push(p);
    }
    // one collider: always blocks players, blocks enemies while any board is up
    const win = { i: def.i, zone: def.zone, c, n, t, boards: BOARDS, planks, g, tearer: null, tearT: 0, anim: [] };
    win.box = vert ? addCollider(def.x, 0, def.z, T + 0.3, 60, WIN_W + 0.1, { win, hard: true }) : addCollider(def.x, 0, def.z, WIN_W + 0.1, 60, T + 0.3, { win, hard: true });
    win.spawn = c.clone().add(new THREE.Vector3(-n[0] * 2.6, 0, -n[1] * 2.6));
    win.inside = c.clone().add(new THREE.Vector3(n[0] * 1.6, 0, n[1] * 1.6));
    W.windows[def.i] = win;
  }

  // polished red and cream marble tiles (a scanned checkered floor, recoloured)
  function checkerMat() {
    return mat('checker', { roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 });
  }

  const INTERIORS = {
    factory(Z) {
      // generator room in the north-west corner
      const brick = zoneWall('factory');
      addBox(0.4, Z.ceil, 7.5, -29, 0, -32.25, brick, { tile: 2.4, extra: { hard: true } });
      addBox(2.4, Z.ceil, 0.4, -34.8, 0, -28.5, brick, { tile: 2.4, extra: { hard: true } });
      addBox(2.0, Z.ceil, 0.4, -30.0, 0, -28.5, brick, { tile: 2.4, extra: { hard: true } });
      addBox(5.2, Z.ceil - 2.7, 0.4, -32.4, 2.7, -28.5, brick, { tile: 2.4, collide: false });
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.6), new THREE.MeshBasicMaterial({ map: signTexture('GENERATOR', '', { bg: '#2a2a2a', fg: '#ffd040', accent: '#ffd040' }), toneMapped: false }));
      sign.position.set(-32.4, 3.1, -28.28); scene.add(sign);
      // the generator: a humming iron box with glass tubes
      const iron = mat('metal', { color: 0x4a5058, metalness: 0.6, roughness: 0.45 });
      addBox(3, 2, 1.5, -32.6, 0, -34.9, iron, { tile: 1 });
      const tubeM = new THREE.MeshStandardMaterial({ color: 0x40ff90, emissive: 0x30ff80, emissiveIntensity: 0.15, roughness: 0.1, transparent: true, opacity: 0.8 });
      W.powerMats.push({ m: tubeM, off: 0.15, on: 2.2 });
      for (let i = 0; i < 4; i++) { const tb = mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.1, 12), tubeM); tb.position.set(-33.9 + i * 0.85, 2.55, -34.9); scene.add(tb); }
      for (let i = 0; i < 3; i++) { const pipe = mesh(new THREE.CylinderGeometry(0.1, 0.1, Z.ceil - 2, 8), iron); pipe.position.set(-34.2 + i * 1.6, 2 + (Z.ceil - 2) / 2, -35.5); scene.add(pipe); }
      // conveyor belts with toys
      const beltM = mat(null, { color: 0x2a2a2e, roughness: 0.7 });
      const frameM = mat('metal', { color: 0xc8a040, metalness: 0.6, roughness: 0.4 });
      for (const [bx, bz, len] of [[-21, -27, 9], [-22, -19.5, 10]]) {
        addBox(len, 0.75, 1.3, bx, 0, bz, frameM, { tile: 1 });
        addBox(len + 0.1, 0.08, 1.15, bx, 0.75, bz, beltM, { collide: false });
        for (let i = 0; i < len / 0.9; i++) { const r = mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.35, 8), frameM); r.rotation.x = Math.PI / 2; r.position.set(bx - len / 2 + 0.4 + i * 0.9, 0.7, bz); scene.add(r); }
        for (let i = 0; i < 4; i++) { const s = 0.4 + rnd() * 0.25; const p = makePresent(s, s, s, i + bz); p.position.set(bx - len / 2 + 1 + i * (len - 2) / 3, 0.83, bz + (rnd() - 0.5) * 0.4); p.rotation.y = rnd(); scene.add(p); }
        W.addCollider(bx, 0.75, bz, len, 0.55, 1.3);
      }
      // pillars, shelves of presents
      for (const [px, pz] of [[-26.5, -23.3], [-16.5, -23.3]]) { const col = mesh(new THREE.CylinderGeometry(0.35, 0.4, Z.ceil, 12), mat('brick')); col.position.set(px, Z.ceil / 2, pz); scene.add(col); addCyl(px, pz, 0.4, Z.ceil); }
      for (const [sx, len] of [[-31, 6], [-16.5, 5]]) {
        addBox(len, 0.1, 0.8, sx, 0.05, -12.9, darkWood, { collide: false });
        for (const y of [0.9, 1.8, 2.7]) addBox(len, 0.08, 0.8, sx, y, -12.9, darkWood, { collide: false });
        for (const e of [-1, 1]) addBox(0.1, 2.8, 0.8, sx + e * len / 2, 0, -12.9, darkWood, { collide: false });
        W.addCollider(sx, 0, -12.9, len, 2.8, 0.8);
        for (let i = 0; i < len * 2; i++) { const s = 0.35 + rnd() * 0.2; const p = makePresent(s, s, s, i); p.position.set(sx - len / 2 + 0.3 + (i % (len * 1)) * 0.95, 0.12 + Math.floor(i / len) * 0.9, -12.9); p.rotation.y = rnd(); scene.add(p); }
      }
      hangLamp(-21, 5.2, -27); hangLamp(-21, 5.2, -18); hangLamp(-32.5, 5.2, -32, 0xff8060);
      pointLight(-21, 4.6, -27, 0xffd8a0, 26, 22, { power: true });
      pointLight(-21, 4.6, -18, 0xffd8a0, 26, 22, { power: true });
    },
    chapel(Z) {
      const pew = mat('planks', { color: 0x9a6a48, roughness: 0.7 });
      for (const px of [20.2, 27.8]) for (const pz of [-29, -26, -23, -20, -17]) {
        addBox(3.4, 0.5, 0.55, px, 0, pz, pew, { tile: 1.5 });
        addBox(3.4, 0.55, 0.12, px, 0.5, pz + 0.28, pew, { tile: 1.5, collide: false });
        W.addCollider(px, 0.5, pz + 0.28, 3.4, 0.55, 0.12);
      }
      // altar dais
      addBox(10, 0.25, 3.6, 24, 0, -34.2, mat('stone', { color: 0xdde4f0 }), { tile: 1.5 });
      const cloth = mesh(new THREE.BoxGeometry(2.4, 1.05, 0.9), mat('felt', { color: 0xb01828 }));
      void cloth;
      for (const px of [16, 32]) for (const pz of [-30, -18]) {
        const col = mesh(scaleUV(new THREE.CylinderGeometry(0.45, 0.5, Z.ceil, 14), 2, 3), mat('stone', { color: 0xe8eef8 }));
        col.position.set(px, Z.ceil / 2, pz); scene.add(col); addCyl(px, pz, 0.5, Z.ceil);
      }
      // stained glass high on the walls
      const glassTex = stainedGlass();
      const glassM = new THREE.MeshBasicMaterial({ map: glassTex, toneMapped: false, color: 0xbbbbbb });
      const panes = [[18, -35.55, 0], [30, -35.55, 0], [24, -35.55, 0], [35.55, -30, -Math.PI / 2], [35.55, -18, -Math.PI / 2], [12.45, -30, Math.PI / 2], [12.45, -18, Math.PI / 2]];
      for (const [gx, gz, ry] of panes) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.6), glassM);
        p.position.set(gx, gx === 24 ? 5.2 : 4.4, gz); p.rotation.y = ry;
        scene.add(p);
      }
      // candles on stands either side of the forge
      for (const cx of [19.5, 28.5]) {
        // turned brass candle stand
        const prof = [[0, 0], [0.26, 0], [0.26, 0.04], [0.2, 0.08], [0.1, 0.14], [0.06, 0.22], [0.05, 0.8], [0.08, 0.84], [0.05, 0.9], [0.06, 1.0], [0.24, 1.05], [0.26, 1.1], [0, 1.1]];
        const stand = mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 32), mat('gold', { metalness: 1, roughness: 0.25 }));
        stand.position.set(cx, 0.25, -34.6); scene.add(stand); addCyl(cx, -34.6, 0.26, 1.1, 0.25);
        for (let i = 0; i < 3; i++) {
          const cnd = mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.3, 8), mat(null, { color: 0xfff4e0 }));
          cnd.position.set(cx - 0.15 + i * 0.15, 1.5, -34.6); scene.add(cnd);
          const fl = mesh(new THREE.SphereGeometry(0.035, 6, 4), glowMat(0xffc060)); fl.position.set(cx - 0.15 + i * 0.15, 1.69, -34.6); scene.add(fl);
        }
      }
      hangLamp(24, 6.2, -26, 0xcfe4ff); hangLamp(24, 6.2, -18, 0xcfe4ff);
      pointLight(24, 5.5, -24, 0xbcd4ff, 30, 26);
      pointLight(24, 3, -32.5, 0xffc080, 14, 10, { flicker: 0.1 });
    },
    cabin(Z) {
      const logs = zoneWall('cabin');
      // a log partition from the west wall, with a doorway, across part of the room
      raw(() => {
        const dw = remap(-28, 24.5), xe = remap(-21, 24.5).x, x0 = Z.rect[0];
        addBox(dw.x - 1.5 - x0, Z.ceil, 0.3, (x0 + dw.x - 1.5) / 2, 0, dw.z, logs, { tile: 2.4, extra: { hard: true } });
        addBox(xe - dw.x - 1.5, Z.ceil, 0.3, (dw.x + 1.5 + xe) / 2, 0, dw.z, logs, { tile: 2.4, extra: { hard: true } });
        addBox(3.0, Z.ceil - 2.7, 0.3, dw.x, 2.7, dw.z, logs, { tile: 2.4, collide: false });
      });
      // fireplace with a crackling fire
      const fs = mat('stone', { color: 0xb0a898 });
      hearth({ x: -17, z: 12.9, w: 3, h: 2.2, d: 1.0, ow: 1.5, oh: 1.1, oy: 0.12, depth: 0.6, body: fs });
      addCollider(-17, 0, 12.9, 3, 2.2, 1.0);
      addBox(1.8, Z.ceil - 2.2, 0.8, -17, 2.2, 12.8, fs, { tile: 1.5, collide: false });
      // stone hearth slab in front of the opening
      addBox(3.4, 0.1, 0.7, -17, 0, 13.75, mat('stone', { color: 0x9a948a }), { tile: 1.5, collide: false });
      addBox(3.3, 0.2, 1.3, -17, 2.2, 13.0, darkWood, { collide: false });
      for (let i = 0; i < 4; i++) { const sk = mesh(new THREE.BoxGeometry(0.3, 0.45, 0.06), mat('knit', { color: [0xc0182a, 0x1d8a44, 0xffffff, 0xc0182a][i] })); sk.position.set(-18.2 + i * 0.8, 1.95, 13.7); scene.add(sk); }
      pointLight(-17, 1.2, 14.4, 0xff9040, 22, 16, { flicker: 0.35 });
      // table, benches, rug
      addBox(2.6, 0.8, 1.1, -21, 0, 18.5, darkWood, { tile: 1.2 });
      for (const e of [-1, 1]) addBox(2.4, 0.45, 0.4, -21, 0, 18.5 + e * 0.95, darkWood, { tile: 1.2 });
      const rug = mesh(new THREE.CircleGeometry(2.4, 32), mat('knit', { color: 0xb02a2a, polygonOffset: true, polygonOffsetFactor: -4 }), { cast: false });
      rug.rotation.x = -Math.PI / 2; rug.position.set(-17, 0.02, 17); scene.add(rug);
      // bunks along the back wall, west of the window, leaving the east end for the sweater rack
      // Free-standing bunk beds: four posts, two slatted decks with mattresses, pillows
      // and blankets, a guard rail on the top bunk and a ladder at the open end.
      const bunkWood = mat('walnut', { color: 0xb08060, roughness: 0.7 });
      const sheetM = mat('felt', { color: 0xf0ece4 });
      const BZ = 34.75, BL = 2.2, BD = 1.0;
      const part = (w, h, d, x, y, z, m, r = 0.015) => { const o = mesh(projectUV(roundedBox(w, h, d, r), 0.6), m); o.position.set(x, y, z); scene.add(o); return o; };
      [[-33.9, 0x2a5aa0, 0x1d7a44], [-30.9, 0xb02a2a, 0x2a5aa0]].forEach(([bx, c1, c2]) => {
        for (const ex of [-1, 1]) for (const ez of [-1, 1]) part(0.09, 2.15, 0.09, bx + ex * (BL / 2 - 0.045), 1.075, BZ + ez * (BD / 2 - 0.045), bunkWood);
        for (const [y, blanket] of [[0.38, c1], [1.55, c2]]) {
          // side rails and end boards, then the mattress, sheet, pillow and folded-back blanket
          for (const ez of [-1, 1]) part(BL - 0.1, 0.14, 0.05, bx, y, BZ + ez * (BD / 2 - 0.05), bunkWood);
          for (const ex of [-1, 1]) part(0.05, 0.3, BD - 0.1, bx + ex * (BL / 2 - 0.05), y + 0.08, BZ, bunkWood);
          part(BL - 0.16, 0.14, BD - 0.14, bx, y + 0.12, BZ, sheetM, 0.05);
          part(0.36, 0.1, BD * 0.6, bx - BL / 2 + 0.3, y + 0.23, BZ, sheetM, 0.045);
          part(BL * 0.62, 0.05, BD - 0.1, bx + BL * 0.17, y + 0.205, BZ, mat('knit', { color: blanket }), 0.02);
        }
        // guard rail along the top bunk's open side
        part(BL - 0.5, 0.06, 0.05, bx - 0.2, 1.9, BZ - BD / 2 + 0.045, bunkWood);
        // ladder at the east end
        const lx = bx + BL / 2 - 0.3, lz = BZ - BD / 2 - 0.06;
        for (const e of [-1, 1]) part(0.05, 1.9, 0.05, lx + e * 0.17, 0.95, lz, bunkWood, 0.01);
        for (let k = 0; k < 4; k++) { const rung = mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.34, 8), bunkWood); rung.rotation.z = Math.PI / 2; rung.position.set(lx, 0.45 + k * 0.38, lz); scene.add(rung); }
        W.addCollider(bx, 0, BZ, BL, 2.15, BD);
      });
      // antlers over the fireplace
      const ant = mat(null, { color: 0xe8dcc0, roughness: 0.6 });
      for (const e of [-1, 1]) for (let i = 0; i < 3; i++) { const a = mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.5, 5), ant); a.position.set(-17 + e * (0.25 + i * 0.12), 3.4 + i * 0.12, 13.25); a.rotation.z = -e * (0.6 + i * 0.3); scene.add(a); }
      hangLamp(-26, 4.0, 19, 0xffc070);
      pointLight(-26, 3.6, 19, 0xffc070, 16, 16, { flicker: 0.08 });
    },
    bakery(Z) {
      // oven
      const ob = mat('brick', { color: 0xd09070 });
      hearth({ x: 25, z: 35.2, rotY: Math.PI, w: 3.2, h: 2.4, d: 1.3, ow: 1.6, oh: 0.8, oy: 0.55, depth: 0.7, body: ob });
      addCollider(25, 0, 35.2, 3.2, 2.4, 1.3);
      // iron lintel over the mouth
      const lintel = mesh(roundedBox(1.9, 0.1, 0.08, 0.02), mat('gunmetal', { metalness: 0.6, roughness: 0.5 }));
      lintel.position.set(25, 1.42, 34.52); scene.add(lintel);
      pointLight(25, 1.1, 33.6, 0xff8030, 18, 12, { flicker: 0.25 });
      // counters with cakes
      // varnished walnut cabinets under polished marble tops
      const counterM = mat('marble', { roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.1 });
      const cabinetM = mat('walnut', { roughness: 0.6, clearcoat: 0.3, clearcoatRoughness: 0.3 });
      addBox(9, 1.0, 1.1, 20.5, 0, 21, cabinetM, { tile: 2 });
      addBox(9.2, 0.08, 1.25, 20.5, 1.0, 21, counterM, { collide: false, tile: 1.6 });
      addBox(1.1, 1.0, 6, 28.5, 0, 24.5, cabinetM, { tile: 2 });
      addBox(1.25, 0.08, 6.2, 28.5, 1.0, 24.5, counterM, { collide: false, tile: 1.6 });
      // a kick plinth along the floor
      addBox(9.02, 0.1, 1.0, 20.5, 0, 21.04, mat('walnut', { color: 0x6a5040 }), { collide: false, tile: 2 });
      addBox(1.0, 0.1, 6.02, 28.54, 0, 24.5, mat('walnut', { color: 0x6a5040 }), { collide: false, tile: 2 });
      const cakes = [
        { icing: 0xfdf8f0, glaze: 0x3a1a0c, cut: true, choc: true }, { icing: 0xffb8d8, glaze: null }, { icing: 0xbfe6ff, glaze: 0xffffff, cut: true },
        { icing: 0xfff0b8, glaze: 0xc8762a }, { icing: 0xc8f0d8, glaze: 0xff7aa8, cut: true }, { icing: 0xe4d0ff, glaze: null },
      ];
      cakes.forEach((c, i) => { const ck = makeCake(31 + i, { r: 0.3 - (i % 2) * 0.04, h: 0.3 + (i % 3) * 0.04, ...c }); ck.position.set(17 + i * 1.4, 1.08, 21); ck.rotation.y = (i % 3 - 1) * 0.3; scene.add(ck); });
      // giant cookies on the walls and flour sacks
      const cookieM = mat('ginger', { color: 0xf0c890 });
      for (const [gx, gz, ry] of [[13, 30, Math.PI / 2], [35, 26.5, -Math.PI / 2], [20, 12.6, 0], [30, 12.6, 0]]) {
        const ck = mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.12, 24), cookieM); ck.rotation.set(Math.PI / 2, 0, ry); ck.position.set(gx, 3, gz); scene.add(ck);
        for (let i = 0; i < 5; i++) { const ch = mesh(new THREE.SphereGeometry(0.09, 6, 4), mat(null, { color: 0x3a1a0a })); ch.position.set(gx + (gz === 12.6 ? (rnd() - 0.5) * 1 : 0), 3 + (rnd() - 0.5) * 1, gz + (gz === 12.6 ? 0.08 : (rnd() - 0.5) * 1)); scene.add(ch); }
      }
      for (let i = 0; i < 4; i++) { const sack = makeSack({ r: 0.4, h: 1.05 - (i % 2) * 0.12, color: 0xfffaf2, flat: 0.72, lump: 0.05, seed: 40 + i, label: true, weave: 0.07, lean: (i % 2 ? 0.08 : -0.06) }); sack.position.set(33.7, 0, 33.5 - i * 0.95); sack.rotation.set(0, -Math.PI / 2 + (i - 1.5) * 0.12, (i % 2 ? 1 : -1) * 0.05); scene.add(sack); }
      W.addCollider(33.6, 0, 32.1, 1.0, 1.2, 4);
      // stripes at 45°: UVs stretched to the pillar's real height-to-girth ratio
      for (const [px, pz] of [[18, 29], [31, 29]]) { const cane = mesh(scaleUV(new THREE.CylinderGeometry(0.3, 0.3, Z.ceil, 32), 1, Z.ceil / (Math.PI * 0.6)), candy); cane.position.set(px, Z.ceil / 2, pz); scene.add(cane); addCyl(px, pz, 0.32, Z.ceil); }
      hangLamp(21, 4.4, 26, 0xffe0b0); hangLamp(28, 4.4, 17, 0xffe0b0);
      pointLight(23, 4, 23, 0xffd8b0, 22, 22);
    },
  };

  // ---------------------------------------------------------------- the far north's interiors
  // (written directly in the new grid's coordinates)
  const NEW_INTERIORS = {
    // The sorting office: a long counter with a brass grille, walls of pigeonholes,
    // sorting tables heaped with letters and parcels, sacks of mail everywhere.
    post(Z) {
      const [x0, x1, z0, z1] = Z.rect, cx = (x0 + x1) / 2;
      const walnut = mat('walnut', { roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.3 });
      const brass = mat('gold', { metalness: 1, roughness: 0.3 });
      const marble = mat('marble', { roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.1 });
      // service counter in two runs either side of the way in from the yard
      const cz = z1 - 5.5;
      for (const [ax, bx] of [[x0 + 3, cx - 4], [cx + 4, x1 - 2]]) {
        const len = bx - ax, mx = (ax + bx) / 2;
        addBox(len, 1.0, 0.9, mx, 0, cz, walnut, { tile: 2 });
        addBox(len + 0.1, 0.06, 1.05, mx, 1.0, cz, marble, { collide: false, tile: 1.6 });
        for (let x = ax + 0.15; x <= bx - 0.1; x += 0.22) { const b = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.7, 6), brass); b.position.set(x, 1.41, cz - 0.3); scene.add(b); }
        addBox(len, 0.05, 0.06, mx, 1.76, cz - 0.3, brass, { collide: false, tile: 0 });
        for (let x = ax + 1.2; x < bx - 0.8; x += 2.6) {
          const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.28), new THREE.MeshBasicMaterial({ map: signTexture('POST', '', { w: 256, h: 80, bg: '#1d3a2a', fg: '#ffe7b0' }), toneMapped: false }));
          sign.position.set(x, 1.95, cz - 0.3); sign.rotation.y = Math.PI; scene.add(sign);
          const s2 = sign.clone(); s2.rotation.y = 0; s2.position.z = cz - 0.29; scene.add(s2);
        }
      }
      // walls of pigeonholes stuffed with letters
      const holes = pigeonholeTexture();
      const unit = (len, x, z, ry) => {
        const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; scene.add(g);
        const box = mesh(projectUV(roundedBox(len, 2.6, 0.5, 0.03), 0.9), walnut); box.position.set(0, 1.3, 0); g.add(box);
        const tx = holes.clone(); tx.repeat.set(len / 2, 1); tx.needsUpdate = true;
        const face = mesh(new THREE.PlaneGeometry(len - 0.12, 2.3), new THREE.MeshStandardMaterial({ map: tx, roughness: 0.8 }), { cast: false });
        face.position.set(0, 1.35, 0.252); g.add(face);
        const c = Math.abs(Math.sin(ry)) > 0.5;
        addCollider(x, 0, z, c ? 0.5 : len, 2.6, c ? len : 0.5);
      };
      unit(4, x0 + 2.6, z0 + 0.7, 0); unit(4, cx - 4.4, z0 + 0.7, 0); unit(3.5, cx + 3.6, z0 + 0.7, 0); unit(4, x1 - 2.9, z0 + 0.7, 0);
      for (const [x, ry] of [[x0 + 0.7, Math.PI / 2], [x1 - 0.7, -Math.PI / 2]]) { unit(5.5, x, -72.5, ry); unit(4, x, -58.5, ry); }
      // sorting tables
      const tableM = mat('planks', { color: 0xb08860, roughness: 0.7 });
      const paper = [0xf4efe4, 0xffffff, 0xf8e0e8, 0xe0ecf8, 0xf2e6c8];
      const prng = mulberry32(808);
      for (const [tx, tz] of [[cx - 7, -71], [cx + 5, -71], [cx - 8, -60], [cx + 6, -60]]) {
        addBox(5, 0.06, 1.3, tx, 0.86, tz, tableM, { collide: false, tile: 1.5 });
        for (const ex of [-1, 1]) for (const ez of [-1, 1]) addBox(0.08, 0.86, 0.08, tx + ex * 2.35, 0, tz + ez * 0.55, tableM, { collide: false, tile: 0 });
        addCollider(tx, 0, tz, 5, 0.92, 1.3);
        // heaps of envelopes and a few parcels
        for (let i = 0; i < 26; i++) {
          const e = mesh(new THREE.BoxGeometry(0.22, 0.008, 0.11), mat(null, { color: paper[i % paper.length], roughness: 0.9 }), { cast: false });
          e.position.set(tx + (prng() - 0.5) * 4.2, 0.925 + prng() * 0.05, tz + (prng() - 0.5) * 0.9); e.rotation.y = prng() * Math.PI; scene.add(e);
        }
        for (let i = 0; i < 3; i++) { const sz = 0.25 + prng() * 0.2; const pk = makePresent(sz, sz * 0.7, sz, i + Math.round(tx)); pk.position.set(tx - 1.8 + i * 1.6 + prng() * 0.4, 0.89, tz + (prng() - 0.5) * 0.5); pk.rotation.y = prng() * 3; scene.add(pk); }
      }
      // sacks of mail in the corners
      const mail = ['MAIL', '✉ NORTH POLE POST ✉', '#2a3a8a'];
      for (const [sx, sz] of [[x0 + 2.2, z0 + 2.4], [x0 + 3.2, z0 + 2.9], [x1 - 2.2, z0 + 2.4], [x1 - 3.3, z0 + 2.8], [x1 - 2.6, z1 - 2], [x1 - 3.6, z1 - 2.3], [x0 + 2.4, z1 - 2]]) {
        const sk = makeSack({ r: 0.38, h: 0.95, color: 0xe8dcc4, flat: 0.75, lump: 0.07, seed: Math.round(sx * 7 + sz), label: mail, weave: 0.08, lean: (prng() - 0.5) * 0.15 });
        sk.position.set(sx, 0, sz); sk.rotation.y = prng() * 6; scene.add(sk); addCyl(sx, sz, 0.4, 1);
      }
      // a red pillar box for letters to Santa
      const red = mat('paint', { color: 0xc01020, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 });
      const pb = new THREE.Group(); pb.position.set(cx - 6.5, 0, z1 - 1.2); scene.add(pb);
      const body = mesh(new THREE.CylinderGeometry(0.34, 0.36, 1.3, 32), red); body.position.y = 0.65; pb.add(body);
      const cap = mesh(new THREE.SphereGeometry(0.38, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), red); cap.position.y = 1.32; cap.scale.y = 0.6; pb.add(cap);
      const band = mesh(new THREE.CylinderGeometry(0.385, 0.385, 0.06, 32), brass); band.position.y = 1.32; pb.add(band);
      const slot = mesh(new THREE.BoxGeometry(0.3, 0.05, 0.05), mat(null, { color: 0x111111 })); slot.position.set(0, 1.05, -0.34); pb.add(slot);
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.3), new THREE.MeshBasicMaterial({ map: signTexture('LETTERS', 'to Santa', { w: 256, h: 150, bg: '#7a0a14', fg: '#ffe7b0' }), toneMapped: false }));
      plate.position.set(0, 0.75, -0.365); plate.rotation.y = Math.PI; pb.add(plate);
      addCyl(cx - 6.5, z1 - 1.2, 0.4, 1.5);
      hangLamp(cx - 7, 4.9, -63); hangLamp(cx + 6, 4.9, -63); hangLamp(cx, 4.9, -73); hangLamp(cx, 4.9, -55);
      pointLight(cx, 4.5, -58, 0xffd8a8, 24, 22);
      pointLight(cx, 4.5, -72, 0xffd8a8, 24, 22);
    },
  };

  function stainedGlass() {
    const c = document.createElement('canvas'); c.width = 128; c.height = 208;
    const x = c.getContext('2d');
    x.fillStyle = '#1a1a22'; x.fillRect(0, 0, 128, 208);
    const cols = ['#d0203a', '#2a60d0', '#20a050', '#e0b020', '#8040c0', '#20b0c0'];
    const r = mulberry32(9);
    for (let j = 0; j < 13; j++) for (let i = 0; i < 8; i++) { x.fillStyle = cols[(r() * cols.length) | 0]; x.fillRect(i * 16 + 2, j * 16 + 2, 13, 13); }
    x.fillStyle = '#ffe070'; x.beginPath();
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? 14 : 34; x.lineTo(64 + Math.cos(a) * rr, 70 + Math.sin(a) * rr); }
    x.fill();
    x.globalCompositeOperation = 'destination-in';
    x.beginPath(); x.moveTo(0, 208); x.lineTo(0, 64); x.arc(64, 64, 64, Math.PI, 0); x.lineTo(128, 208); x.fill();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  // ---------------------------------------------------------------- indoor buildings
  const roofM = mat('roof', { roughness: 0.85 });
  for (const k of ZONE_KEYS) {
    const Z = ZONES[k];
    if (!Z.indoor) continue;
    const [x0, x1, z0, z1] = Z.rect, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
    // floor and ceiling
    const fm = Z.floor === 'planks' ? mat('planks', { roughness: 0.7, color: 0xd0a070, polygonOffset: true, polygonOffsetFactor: -2 }) : k === 'bakery' ? checkerMat() : mat('cobble', { roughness: 0.75, color: 0xc8d0e0, polygonOffset: true, polygonOffsetFactor: -2 });
    flat(w, d, cx, cz, fm, Z.floor === 'planks' ? 2.4 : 2);
    // the ceiling casts: it seals the building off from moonlight that gets in under the
    // roof through the gable ends (which don't cast), or that light lands on the floor
    const ceil = mesh(scaleUV(new THREE.PlaneGeometry(w, d), w / 2.4, d / 2.4), mat('planks', { color: 0x6a4a34, roughness: 0.9, side: THREE.DoubleSide }));
    ceil.rotation.x = Math.PI / 2; ceil.position.set(cx, Z.ceil, cz);
    scene.add(ceil);
    addCollider(cx, Z.ceil, cz, w, 0.4, d, { ceiling: true });
    // rafters
    for (let i = 1; i < 6; i++) addBox(w, 0.3, 0.3, cx, Z.ceil - 0.3, z0 + (i / 6) * d, darkWood, { collide: false, tile: 1.5 });
    // gable roof with snow, ridge along x
    const pitch = 0.42, half = d / 2 + 0.8, slabW = half / Math.cos(pitch), rise = Math.tan(pitch) * half;
    for (const s of [-1, 1]) {
      const slab = mesh(scaleUV(new THREE.BoxGeometry(w + 1.6, 0.35, slabW), (w + 1.6) / 6, slabW / 6), mat('roof', { roughness: 0.85, color: Z.roof || 0xffffff }));
      slab.position.set(cx, Z.ceil + 0.4 + rise / 2, cz + s * half / 2);
      slab.rotation.x = s * pitch;
      scene.add(slab);
    }
    void roofM;
    // The roof sits a little above the walls (it pitches up from its overhanging eave), so
    // close the gap: a band of wall along each eave, and gable ends that rise straight up
    // to the underside of the roof before following its slope.
    const thick = (line, ext) => (line === ext[0] || line === ext[1] ? 1.2 : 0.8);
    const gap = 0.24 + Math.tan(pitch) * 0.8 + 0.06;
    for (const zl of [z0, z1]) {
      const tz = thick(zl, [BOUNDS.minZ, BOUNDS.maxZ]);
      addBox(w + 1.2, gap, tz, cx, Z.ceil, zl, zoneWall(k), { collide: false, tile: 2.4 });
    }
    for (const s of [-1, 1]) {
      const xl = s < 0 ? x0 : x1, tx = thick(xl, [BOUNDS.minX, BOUNDS.maxX]), hw = d / 2 + 0.6;
      const pent = new THREE.Shape([new THREE.Vector2(-hw, 0), new THREE.Vector2(hw, 0), new THREE.Vector2(hw, gap), new THREE.Vector2(0, gap + Math.tan(pitch) * hw), new THREE.Vector2(-hw, gap)]);
      const tm = mesh(scaleUV(new THREE.ShapeGeometry(pent), 0.4), zoneWall(k), { cast: false });
      tm.position.set(xl + s * (tx / 2 + 0.01), Z.ceil - 0.01, cz);
      tm.rotation.y = s * Math.PI / 2;
      scene.add(tm);
    }
    // chimney + smoke
    const chx = cx + w * 0.25, chz = cz - d * 0.15;
    addBox(1.4, rise + 2.2, 1.4, chx, Z.ceil, chz, mat('brick'), { collide: false, tile: 1.5 });
    W.emitters.push({ type: 'smoke', pos: new THREE.Vector3(chx, Z.ceil + rise + 2.6, chz) });
    // eave lights and icicles
    for (const s of [-1, 1]) {
      for (let i = 0; i <= 30; i++) {
        const lx = x0 - 0.8 + (i / 30) * (w + 1.6);
        bulbs.push({ x: lx, y: Z.ceil + 0.15 - Math.abs(Math.sin(i * 0.9)) * 0.12, z: cz + s * (half + 0.1) });
        if (i % 2 === 0) icicles.push({ x: lx + 0.3, y: Z.ceil + 0.05, z: cz + s * (half - 0.05), s: 0.5 + rnd() * 0.9 });
      }
    }
    // the original buildings are furnished in the old map's coordinates
    if (NEW_INTERIORS[k]) NEW_INTERIORS[k](Z); else remapped(() => INTERIORS[k]?.(Z));
  }

  // ---------------------------------------------------------------- the great tree (Town Square)
  // (the old map's outdoor dressing, moved into the new grid as it is added)
  RM = true;
  const TC = remap(0, 0);
  W.treeAt = TC;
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
  {
    const ra = tree.userData.radiusAt, y0 = 2.6, y1 = tree.userData.top * 0.93;
    for (let i = 0; i < 260; i++) {
      const t = i / 260, y = y0 + t * (y1 - y0), r = ra(y) + 0.06;
      const a = t * Math.PI * 2 * 8;
      bulbs.push({ x: TC.x + Math.cos(a) * r, y: y + 0.4, z: TC.z + Math.sin(a) * r });
    }
  }
  const treeLight = new THREE.PointLight(0xffb060, 60, 30, 1.6);
  treeLight.position.set(TC.x, 7.5, TC.z);
  W.lightPool.add(treeLight);
  W.treeLight = treeLight;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.2, r = 2.6;
    const s = 0.5 + rnd() * 0.4;
    const p = makePresent(s, s * (0.7 + rnd() * 0.5), s, i);
    p.position.set(Math.cos(a) * r, 0.4, Math.sin(a) * r);
    p.rotation.y = rnd() * 3;
    scene.add(p);
  }

  // ---------------------------------------------------------------- frozen pond (slippery!)
  const pc = remap(-24, -1);
  const pond = { x: pc.x, z: pc.z, r: 6.2 };
  W.pond = pond;
  W.ice = [{ x: pond.x, z: pond.z, rx: pond.r, rz: pond.r }];
  RM = false;
  const ice = mesh(scaleUV(new THREE.CircleGeometry(pond.r, 48), 2.5), mat('ice', { roughness: 0.25, metalness: 0.15, polygonOffset: true, polygonOffsetFactor: -2 }), { cast: false });
  ice.rotation.x = -Math.PI / 2; ice.position.set(pond.x, 0.015, pond.z);
  scene.add(ice);
  const rim = mesh(new THREE.TorusGeometry(pond.r + 0.1, 0.35, 8, 48), snowMat);
  rim.rotation.x = -Math.PI / 2; rim.scale.z = 0.5; rim.position.set(pond.x, 0.02, pond.z);
  scene.add(rim);
  for (let i = 0; i < 8; i++) {
    const a = rnd() * Math.PI * 2, rr = pond.r + 0.6 + rnd() * 0.6;
    const rock = mesh(new THREE.DodecahedronGeometry(0.35 + rnd() * 0.35, 0), mat('rock', { color: 0xc8ccd4, flatShading: true }));
    rock.position.set(pond.x + Math.cos(a) * rr, 0.1, pond.z + Math.sin(a) * rr);
    rock.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
    scene.add(rock);
  }
  RM = true;

  // ---------------------------------------------------------------- outdoor cover and decoration
  const fort = (x, z, len, vert) => {
    const [w, d] = vert ? [1.0, len] : [len, 1.0];
    addBox(w, 0.95, d, x, 0, z, snowMat, { tile: 2 });
    for (let i = 0; i < 5; i++) {
      const b = mesh(new THREE.SphereGeometry(0.16, 10, 8), snowMat);
      const o = (i - 2) * 0.3;
      b.position.set(x + (vert ? 0.75 : o), 0.16 + (i === 2 ? 0.2 : 0), z + (vert ? o : 0.75));
      scene.add(b);
    }
  };
  const crateM = mat('crate', { roughness: 0.85 });
  const crate = (x, z, s = 1.2) => {
    const c = mesh(new THREE.BoxGeometry(s, s, s), crateM);
    c.position.set(x, s / 2, z); c.rotation.y = (rnd() - 0.5) * 0.3;
    scene.add(c);
    addCollider(x, 0, z, s + 0.05, s, s + 0.05);
  };
  const stack = (x, z, i) => {
    const s1 = 1.0 + rnd() * 0.2;
    const p1 = makePresent(s1, 0.8, s1, i); p1.position.set(x, 0, z); p1.rotation.y = rnd(); scene.add(p1);
    addCollider(x, 0, z, s1 * 1.1, 0.8, s1 * 1.1);
    const s2 = 0.55 + rnd() * 0.15;
    const p2 = makePresent(s2, s2, s2, i + 2); p2.position.set(x + (rnd() - 0.5) * 0.3, 0.8, z + (rnd() - 0.5) * 0.3); p2.rotation.y = rnd() * 3; scene.add(p2);
    addCollider(x, 0.8, z, s2, s2, s2);
  };
  // square
  stack(-6.5, 5.5, 0); stack(6, -5.5, 3);
  // workshop yard: sleigh, crates, workbench stalls, a snow fort
  buildSleigh(6, -25, 0.5);
  crate(-6, -21.5); crate(-7.3, -20.4); crate(-6.4, -20.8, 0.8);
  buildStall(-6, -29.5, 0, 0);
  fort(5, -31, 4, false); fort(-3, -17.5, 4, false);
  // pond: trees and a bench
  // depot: stables, hay, a sleigh
  buildStables(18, 9.5);
  buildSleigh(27.5, -4, -0.3);
  for (const [hx, hz] of [[30, 4], [31.2, 4.3], [17, -4], [22, -7]]) {
    const h = roundBale(0.6, 1.1);
    h.rotation.z = Math.PI / 2; h.rotation.y = rnd(); h.position.set(hx, 0.6, hz); scene.add(h);
    addCyl(hx, hz, 0.65, 1.2);
  }
  fort(25, 5, 4, false);
  // market street: stalls both sides
  buildStall(-8, 20, Math.PI / 2, 1);
  buildStall(-8, 29.5, Math.PI / 2, 2);
  buildStall(8, 20, -Math.PI / 2, 3);
  buildStall(8, 29.5, -Math.PI / 2, 4);
  crate(-3, 31); stack(3.5, 17, 5);

  // ---------------------------------------------------------------- the far north outdoors
  function buildNorth() {
    const lampPost = (x, z) => {
      const post = mesh(new THREE.CylinderGeometry(0.09, 0.13, 3.6, 10), candy); post.position.set(x, 1.8, z); scene.add(post);
      const cap = mesh(new THREE.CylinderGeometry(0.32, 0.22, 0.12, 8), mat('metal', { metalness: 0.7, roughness: 0.4, color: 0x333333 })); cap.position.set(x, 4.25, z); scene.add(cap);
      const lamp = mesh(new THREE.BoxGeometry(0.34, 0.5, 0.34), glowMat(0xffd28a)); lamp.position.set(x, 3.95, z); scene.add(lamp);
      addCyl(x, z, 0.16, 4);
      W.lamps.push(new THREE.Vector3(x, 3.95, z));
      const h = new THREE.Sprite(haloMat); h.position.set(x, 3.95, z); h.scale.setScalar(2.4); scene.add(h);
    };
    const tree = (x, z, h) => { const t = makePineTree(h); t.position.set(x, 0, z); scene.add(t); addCyl(x, z, 0.5, h); };

    // Candy Cane Grove: firs, giant candy canes and sugared gumdrops either side of a
    // path from the factory door round to the post office
    flat(4, 15, -40, -57.5, cobble, 3.5);
    flat(25, 4, -29.5, -65, cobble, 3.5);
    for (const [x, z, h] of [[-48, -55, 6.5], [-47, -76, 7], [-33, -77, 6], [-21, -76, 7.5], [-22, -54, 5.5], [-31, -56, 6], [-26, -71, 6.5], [-35, -71, 5.5]]) tree(x, z, h);
    const caneGeo = scaleUV(new THREE.CylinderGeometry(0.17, 0.19, 3.2, 20), 1, 3.2 / (Math.PI * 0.36));
    for (const [x, z, ry] of [[-36, -58, 0.3], [-44, -60, 2], [-28, -60, 4], [-31, -74, 1], [-41, -75, 5], [-20, -70, 3]]) {
      const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; scene.add(g);
      const stem = mesh(caneGeo, candy); stem.position.y = 1.6; g.add(stem);
      const hook = mesh(scaleUV(new THREE.TorusGeometry(0.45, 0.18, 14, 24, Math.PI), 4, 1), candy); hook.position.set(0.45, 3.2, 0); g.add(hook);
      addCyl(x, z, 0.25, 3.6);
    }
    const sugar = (c) => mat('frosting', { color: c, roughness: 0.55, clearcoat: 0.4, clearcoatRoughness: 0.5 });
    for (const [x, z, r, c] of [[-24, -58, 0.9, 0xe02040], [-47, -63, 0.8, 0x30c060], [-37, -77, 1.0, 0x9040d0], [-19, -57, 0.7, 0xf0c020], [-29, -78, 0.8, 0xff7a20], [-45, -52.5, 0.7, 0xff60b0]]) {
      const gd = mesh(new THREE.SphereGeometry(r, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), sugar(c)); gd.scale.y = 1.15; gd.position.set(x, 0, z); scene.add(gd);
      addCyl(x, z, r * 0.9, r * 1.1);
    }
    fort(-34, -61.5, 4, false); fort(-24, -69, 4, true);
    lampPost(-38, -62.5); lampPost(-24, -62.5);

    // Skating Rink: an oval of glassy ice inside low boards, benches and a cocoa stall,
    // strings of lights criss-crossing overhead
    const rink = { x: 30, z: -66, rx: 9.5, rz: 6.5 };
    W.ice.push(rink);
    const rinkIce = mesh(scaleUV(new THREE.CircleGeometry(1, 72), 3, 2), mat('ice', { roughness: 0.12, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05, polygonOffset: true, polygonOffsetFactor: -2 }), { cast: false });
    rinkIce.rotation.x = -Math.PI / 2; rinkIce.scale.set(rink.rx, rink.rz, 1); rinkIce.position.set(rink.x, 0.016, rink.z); scene.add(rinkIce);
    const line = mesh(new THREE.PlaneGeometry(0.3, rink.rz * 2 - 0.4), mat(null, { color: 0xc01828, roughness: 0.3, polygonOffset: true, polygonOffsetFactor: -3 }), { cast: false });
    line.rotation.x = -Math.PI / 2; line.position.set(rink.x, 0.018, rink.z); scene.add(line);
    const ring = mesh(new THREE.RingGeometry(1.9, 2.1, 48), mat(null, { color: 0x2050c0, roughness: 0.3, polygonOffset: true, polygonOffsetFactor: -3 }), { cast: false });
    ring.rotation.x = -Math.PI / 2; ring.position.set(rink.x, 0.019, rink.z); scene.add(ring);
    const boardM = mat('paint', { color: 0xf4f6fa, roughness: 0.35, clearcoat: 0.8 }), railM = mat('paint', { color: 0xc01828, roughness: 0.3, clearcoat: 1 });
    const N = 44, bx = rink.rx + 0.35, bz = rink.rz + 0.35;
    const pt = (a) => [rink.x + Math.cos(a) * bx, rink.z + Math.sin(a) * bz];
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2, am = (a0 + a1) / 2;
      // gaps to skate in by at each end and each side
      if ([0, Math.PI / 2, Math.PI, Math.PI * 1.5, Math.PI * 2].some((g) => Math.abs(am - g) < 0.16)) continue;
      const [ax, az] = pt(a0), [cx2, cz2] = pt(a1), len = Math.hypot(cx2 - ax, cz2 - az), ry = -Math.atan2(cz2 - az, cx2 - ax);
      const b = mesh(new THREE.BoxGeometry(len + 0.04, 1.0, 0.08), boardM); b.position.set((ax + cx2) / 2, 0.5, (az + cz2) / 2); b.rotation.y = ry; scene.add(b);
      const r = mesh(new THREE.BoxGeometry(len + 0.06, 0.07, 0.14), railM); r.position.set((ax + cx2) / 2, 1.03, (az + cz2) / 2); r.rotation.y = ry; scene.add(r);
      for (let k = 0; k <= 2; k++) { const t = k / 2; W.cyls.push({ x: ax + (cx2 - ax) * t, z: az + (cz2 - az) * t, r: 0.18, minY: 0, maxY: 1.06 }); }
    }
    const bench = (x, z, ry) => {
      const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; scene.add(g);
      const wd = mat('walnut', { roughness: 0.6 });
      const seat = mesh(projectUV(roundedBox(2.2, 0.07, 0.45, 0.02), 0.9), wd); seat.position.y = 0.45; g.add(seat);
      const back = mesh(projectUV(roundedBox(2.2, 0.4, 0.06, 0.02), 0.9), wd); back.position.set(0, 0.8, -0.22); back.rotation.x = -0.12; g.add(back);
      for (const e of [-1, 1]) { const l = mesh(new THREE.BoxGeometry(0.06, 0.45, 0.4), mat('gunmetal', { metalness: 0.7, roughness: 0.45 })); l.position.set(e * 0.95, 0.225, 0); g.add(l); }
      const c = Math.abs(Math.sin(ry)) > 0.5;
      addCollider(x, 0, z, c ? 0.5 : 2.2, 0.5, c ? 2.2 : 0.5);
    };
    bench(24, -56.8, Math.PI); bench(36, -56.8, Math.PI); bench(24, -75.2, 0); bench(36, -75.2, 0);
    buildStall(19.6, -54.5, Math.PI, 6);
    for (const [x, z] of [[19, -58.5], [41, -58.5], [19, -73.5], [41, -73.5]]) lampPost(x, z);
    // lights strung corner to corner, sagging in the middle
    for (const [a, b] of [[[19, -58.5], [41, -73.5]], [[19, -73.5], [41, -58.5]]]) {
      for (let i = 0; i <= 40; i++) { const t = i / 40; bulbs.push({ x: a[0] + (b[0] - a[0]) * t, y: 4.1 - Math.sin(Math.PI * t) * 0.9, z: a[1] + (b[1] - a[1]) * t }); }
    }
    for (const [x, z, h] of [[17.5, -78, 6], [43, -78, 6.5], [17.5, -51.5, 5]]) tree(x, z, h);
  }

  function buildStall(x, z, rot, variant) {
    const g = new THREE.Group();
    g.position.set(x, 0, z); g.rotation.y = rot;
    scene.add(g);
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

  function buildSleigh(x, z, rot) {
    const g = new THREE.Group();
    g.position.set(x, 0, z); g.rotation.y = rot;
    scene.add(g);
    // lacquered red coachwork with gold trim
    const red = mat('paint', { color: 0xc8202c, roughness: 0.3, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.06 });
    const gold = mat('gold', { roughness: 0.25, metalness: 1 });
    const body = mesh(projectUV(roundedBox(3.6, 0.8, 1.8, 0.07, 3), 1), red);
    body.position.set(0, 0.75, 0); g.add(body);
    const back = mesh(projectUV(roundedBox(0.4, 1.3, 1.8, 0.1, 3), 1), red);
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
    const trim = mesh(projectUV(roundedBox(3.66, 0.08, 1.86, 0.03), 0.5), gold);
    trim.position.set(0, 1.15, 0); g.add(trim);
    // Santa's sack, bulging with presents and tied with gold cord
    const sack = makeSack({ r: 0.62, h: 1.25, color: 0xd04848, flat: 0.85, lump: 0.13, seed: 7, tie: 0xffd060 });
    sack.position.set(-0.75, 1.1, 0); sack.rotation.set(0.12, 0.4, 0.18); g.add(sack);
    for (let i = 0; i < 4; i++) {
      const p = makePresent(0.4, 0.4, 0.4, i);
      p.position.set(0.4 + (i % 2) * 0.5, 1.15, -0.4 + Math.floor(i / 2) * 0.7); p.rotation.y = rnd() * 3;
      g.add(p);
    }
    const c = Math.cos(rot), s = Math.sin(rot);
    addCollider(x, 0, z, Math.abs(c) * 4.4 + Math.abs(s) * 2, 1.15, Math.abs(s) * 4.4 + Math.abs(c) * 2);
  }

  // three open-fronted stalls for the reindeer, roofed, against the south wall
  function buildStables(x, z) {
    const board = mat('planks', { color: 0x9a7050, roughness: 0.85 });
    const W3 = 9, D = 3.2;
    addBox(W3, 2.4, 0.2, x, 0, z + D / 2 - 0.1, board, { tile: 1.6 });
    for (let i = 0; i <= 3; i++) addBox(0.2, 2.0, D, x - W3 / 2 + i * (W3 / 3), 0, z, board, { tile: 1.6 });
    const roof = mesh(new THREE.BoxGeometry(W3 + 0.8, 0.15, D + 1.2), mat('roof', { color: 0x5a3a2a }));
    roof.position.set(x, 2.7, z - 0.2); roof.rotation.x = -0.18; scene.add(roof);
    for (let i = 0; i < 3; i++) {
      const hb = squareBale(1.4, 0.6, 0.8); hb.position.set(x - W3 / 3 + i * (W3 / 3), 0.3, z + 0.6); scene.add(hb);
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.4), new THREE.MeshBasicMaterial({ map: signTexture(['DASHER', 'PRANCER', 'COMET'][i], '', { w: 256, h: 96 }), toneMapped: false }));
      plate.position.set(x - W3 / 3 + i * (W3 / 3), 2.2, z - D / 2 + 0.05); plate.rotation.y = Math.PI; scene.add(plate);
      plate.rotation.y = 0;
    }
    const o = RM ? remap(x, z) : { x, z }, ox = o.x - x, oz = o.z - z;
    for (let i = 0; i <= 24; i++) bulbs.push({ x: ox + x - W3 / 2 - 0.4 + (i / 24) * (W3 + 0.8), y: 2.45 - Math.abs(Math.sin(i * 0.8)) * 0.1, z: oz + z - D / 2 - 0.75 });
  }

  // ---------------------------------------------------------------- lamp posts
  const lampSpots = [[8.5, 8.5], [-8.5, -7], [8.5, -8.5], [-8.5, 8.5], [-4.5, -26], [4.5, 25], [-17, 3], [26, -8.5], [-4.5, 18], [20, 4]];
  lampSpots.forEach(([x, z], i) => {
    const post = mesh(new THREE.CylinderGeometry(0.09, 0.13, 3.6, 10), candy);
    post.position.set(x, 1.8, z);
    scene.add(post);
    const cap = mesh(new THREE.CylinderGeometry(0.32, 0.22, 0.12, 8), mat('metal', { metalness: 0.7, roughness: 0.4, color: 0x333333 }));
    cap.position.set(x, 4.25, z); scene.add(cap);
    const lamp = mesh(new THREE.BoxGeometry(0.34, 0.5, 0.34), glowMat(0xffd28a));
    lamp.position.set(x, 3.95, z); scene.add(lamp);
    addCyl(x, z, 0.16, 4);
    const lp = remap(x, z);
    W.lamps.push(new THREE.Vector3(lp.x, 3.95, lp.z));
    // the first three lamps light their surroundings (as on High before the light pool);
    // more would shine through walls, as lamps cast no shadows
    if (i < 3) pointLight(x, 3.7, z, 0xffc27a, 36, 17);
  });
  RM = false;
  const haloMat = new THREE.SpriteMaterial({ map: TX.glow, color: 0xffc070, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 });
  for (const p of W.lamps) {
    const s = new THREE.Sprite(haloMat);
    s.position.copy(p); s.scale.setScalar(2.4);
    scene.add(s);
  }

  // trees dotted round the outdoor zones
  remapped(() => {
    for (const [x, z, h] of [[-33, -9.5, 5.5], [-14.5, -7, 5], [-34, 9, 6], [-9.5, 33.5, 4.5], [9, -34.5, 5], [-9, -34.5, 4.5], [33, -9, 5], [28, 9, 5.5]]) {
      const t = makePineTree(h, { ornaments: false });
      t.position.set(x, 0, z);
      scene.add(t);
      addCyl(x, z, 0.5, h);
    }
  });
  // and a few more in the extra room the bigger grid gives the old outdoor zones
  for (const [x, z, h] of [[-46, -9, 6], [-44, 10, 5.5], [-22, 13, 5], [-11, -38, 5], [11, 43, 5], [12, 21.5, 4.5], [18, -11, 6], [41, 10, 5]]) {
    const t = makePineTree(h, { ornaments: false });
    t.position.set(x, 0, z);
    scene.add(t);
    addCyl(x, z, 0.5, h);
  }
  buildNorth();
  // props, wall detail and little scenes all over the village (decor.js)
  const decor = decorate(scene, W, { bulbs, pointLight, signTexture, makeSack, buildStall });
  W.decorSkipped = decor.skipped; W.decorTris = decor.tris;

  // ---------------------------------------------------------------- forest + mountains outside
  const houses = buildOutskirts(scene, W, rnd);
  buildForest(scene, W, rnd, houses);
  const mtnMat = new THREE.MeshStandardMaterial({ map: TX.snow, color: 0x8899bb, roughness: 1, flatShading: true });
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + rnd() * 0.2, r = 230 + rnd() * 70;
    const h = 55 + rnd() * 65, w = 50 + rnd() * 50;
    const m = new THREE.Mesh(new THREE.ConeGeometry(w, h, 6 + Math.floor(rnd() * 3), 1), mtnMat);
    m.position.set(Math.cos(a) * r, h / 2 - 4, Math.sin(a) * r);
    m.rotation.y = rnd() * 3;
    scene.add(m);
  }

  // ---------------------------------------------------------------- instanced bulbs + icicles
  // a bulb hanging from its wire: rounded glass tapering to the socket, instead of a
  // six-sided ball (no more triangles than a smooth sphere would need)
  const bulbGeo = new THREE.LatheGeometry([[0, -0.105], [0.05, -0.075], [0.064, -0.02], [0.05, 0.035], [0.026, 0.075], [0, 0.082]].map(([r, y]) => new THREE.Vector2(r, y)), 8);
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

  // power: the factory lights come up and the generator tubes glow
  W.power = false;
  W.setPower = (on) => {
    W.power = on;
    for (const p of W.powerMats) p.m.emissiveIntensity = on ? p.on : p.off;
  };
  W.setPower(false);

  W.update = (dt, time) => {
    treeLight.intensity = (45 + Math.sin(time * 2.3) * 6 + Math.sin(time * 7.1) * 3) * (W.treeK ?? 1);
    if (W.treeStar) { W.treeStar.rotation.y = time * 0.6; W.treeStar.userData.glow.material.opacity = 0.75 + Math.sin(time * 3) * 0.2; }
    for (const l of W.lights) {
      let k = 1;
      if (l.power && !W.power) k = 0.18 + (Math.sin(time * 23 + l.seed) > 0.93 ? 0.5 : 0);
      if (l.flicker) k *= 1 - l.flicker * (0.5 + 0.5 * Math.sin(time * 11 + l.seed) * Math.sin(time * 7.3 + l.seed * 2));
      l.L.intensity = l.base * k;
    }
    updateFlames(time);
    decor.update(dt, time);
    for (let i = 0; i < W.embers.length; i++) W.embers[i].emissiveIntensity = 1.7 + Math.sin(time * 3.1 + i) * 0.25 + Math.sin(time * 7.7 + i * 2) * 0.15;
    for (let i = 0; i < W.fires.length; i++) {
      const f = W.fires[i];
      if (f.isMesh && f.geometry.type === 'ConeGeometry') f.scale.set(1, 0.8 + Math.sin(time * 13 + i * 2) * 0.25, 1);
    }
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
  // shadow-only stand-ins for the window boards and the doors while they're at rest
  // (one draw each in the shadow map instead of one per board and per piece of trim)
  W.shadowGroup = shadowGroup();
  sceneAdd(W.shadowGroup);
  scene.updateMatrixWorld(true);
  for (const w of W.windows) if (w) w.shadow = partsProxy(W.shadowGroup, w.planks);
  // the boards still up are drawn as one mesh, trimmed by drawRange; a loose plank
  // only shows while it flies off (MapState.setBoards)
  for (const w of W.windows) {
    if (!w) continue;
    const { geometry, counts } = mergeParts(w.planks);
    w.boardMesh = new THREE.Mesh(geometry, w.planks[0].material);
    w.boardMesh.receiveShadow = true;
    w.boardCounts = counts;
    w.g.add(w.boardMesh);
    for (const p of w.planks) { p.visible = false; p.userData.up = true; }
  }
  // door leaves and the presents in drifts move as units: merge inside each of them
  for (const d of W.doors) mergeChildren(d.g, new Set([...d.parts, ...d.signs]));
  for (const d of W.doors) {
    const cast = [];
    d.g.traverse((o) => { if (o.isMesh && o.castShadow && o.visible) cast.push(o); });
    d.shadow = partsProxy(W.shadowGroup, cast);
  }
  // boards: the first `boards` planks are up (see MapState.setBoards)
  const upTo = (counts, k) => { let n = 0; for (let i = 0; i < Math.min(k, counts.length); i++) n += counts[i]; return n; };
  W.setWindowShadow = (w) => {
    const s = w.shadow;
    if (s) { const n = upTo(s.counts, w.boards); s.mesh.geometry.setDrawRange(0, n); s.mesh.visible = n > 0; }
    if (w.boardMesh) { const n = upTo(w.boardCounts, w.boards); w.boardMesh.geometry.setDrawRange(0, n); w.boardMesh.visible = n > 0; }
  };
  // an opening door's pieces move, so they cast for themselves until it's closed again
  W.setDoorShadow = (d, closed) => {
    d.shadow.mesh.visible = closed;
    for (const m of d.shadow.parts) m.castShadow = !closed;
  };
  delete scene.add; // back to the ordinary Object3D.add
  return W;
}

// ------------------------------------------------------------------ pine tree model
// A fire set in a real opening: the block is built around a sooty recess holding an
// ember bed, a few logs and flickering tongues of flame. In its own frame the front
// faces +z; rotY turns it to face the room. ow × oh is the opening, oy its sill height.
let hearthM = null;
export function buildHearth({ x = 0, y = 0, z = 0, rotY = 0, w, h, d, ow, oh, oy = 0, depth, body, tile = 1.5 }) {
  if (!hearthM) hearthM = { soot: mat('brick', { color: 0x30241e, roughness: 1 }), bark: mat('bark', { color: 0x8a7a6a }), char: mat(null, { color: 0x1c120c, roughness: 1 }) };
  const { soot: sootM, bark: barkM, char: charM } = hearthM;
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = rotY;
  const addBox = (bw, bh, bd, px, py, pz, m) => { const b = mesh(tiledBox(bw, bh, bd, tile), m); b.position.set(px, py + bh / 2, pz); g.add(b); return b; };
  const zf = d / 2, zr = zf - depth, cz = (zf + zr) / 2, side = (w - ow) / 2;
  addBox(w, h, d - depth, 0, 0, (zr - d / 2) / 2, body);
  for (const e of [-1, 1]) addBox(side, h, depth, e * (ow + side) / 2, 0, cz, body);
  if (oy > 0) addBox(ow, oy, depth, 0, 0, cz, body);
  addBox(ow, h - oy - oh, depth, 0, oy + oh, cz, body);
  // soot-blackened lining
  const lin = (gw, gh, px, py, pz, rx, ry) => { const m = mesh(scaleUV(new THREE.PlaneGeometry(gw, gh), gw / tile, gh / tile), sootM, { cast: false }); m.position.set(px, py, pz); m.rotation.set(rx, ry, 0); g.add(m); };
  lin(ow, oh, 0, oy + oh / 2, zr + 0.004, 0, 0);
  for (const e of [-1, 1]) lin(depth, oh, e * (ow / 2 - 0.004), oy + oh / 2, cz, 0, -e * Math.PI / 2);
  lin(ow, depth, 0, oy + oh - 0.004, cz, Math.PI / 2, 0);
  lin(ow, depth, 0, oy + 0.004, cz, -Math.PI / 2, 0);
  // glowing ember bed
  const emberM = new THREE.MeshStandardMaterial({ map: TX.embers, emissiveMap: TX.embers_e, emissive: 0xffffff, emissiveIntensity: 2, roughness: 1 });
  const bed = mesh(new THREE.PlaneGeometry(ow * 0.8, depth * 0.7), emberM, { cast: false });
  bed.rotation.x = -Math.PI / 2; bed.position.set(0, oy + 0.012, cz); g.add(bed);
  // logs, charred at the ends
  const lr = Math.min(0.08, oh * 0.08);
  const log = (len, px, py, pz, ry, rz = 0) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(lr, lr * 1.1, len, 10), [barkM, charM, charM]);
    m.castShadow = true; m.rotation.set(0, ry, Math.PI / 2 + rz); m.position.set(px, py, pz); g.add(m);
  };
  log(ow * 0.7, 0, oy + lr, cz - depth * 0.12, 0.12);
  log(ow * 0.62, 0.05, oy + lr, cz + depth * 0.15, -0.1);
  log(ow * 0.55, -0.05, oy + lr * 2.6, cz, 0.5, 0.1);
  // tongues of flame: crossed pairs of planes, each with its own flicker
  const flames = new THREE.Group(); g.add(flames);
  const n = Math.max(3, Math.round(ow / 0.32)), fw = ow * 0.42, fh = oh * 0.82;
  for (let i = 0; i < n; i++) {
    const fx = (i / (n - 1) - 0.5) * ow * 0.62, s = 0.75 + ((i * 37) % 10) / 20;
    const geo = new THREE.PlaneGeometry(fw * s, fh * s); geo.translate(0, fh * s / 2, 0);
    for (const a of [-0.55, 0.55]) {
      const f = new THREE.Mesh(geo, flameMaterial(i * 0.37 + (a > 0 ? 0.5 : 0), 1.5));
      f.position.set(fx, oy + lr, cz + (a > 0 ? 0.03 : -0.03)); f.rotation.y = a; f.renderOrder = 5;
      f.userData.dynamic = true; flames.add(f);
    }
  }
  return { group: g, emberM, flames };
}

// Pigeonholes: a grid of dark cubbies, most of them holding a few letters.
let pigeonTex = null;
function pigeonholeTexture() {
  if (pigeonTex) return pigeonTex;
  const Wd = 512, Hd = 576, c = document.createElement('canvas'); c.width = Wd; c.height = Hd;
  const x = c.getContext('2d'), r = mulberry32(515);
  x.fillStyle = '#5a3a24'; x.fillRect(0, 0, Wd, Hd);
  const cols = 8, rows = 9, cw = Wd / cols, ch = Hd / rows, f = 7;
  const paper = ['#f4efe4', '#ffffff', '#f6d8e0', '#d8e6f6', '#efe0b8', '#e8c8a0'];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const px = i * cw + f / 2, py = j * ch + f / 2, w = cw - f, h = ch - f;
    const g = x.createLinearGradient(0, py, 0, py + h); g.addColorStop(0, '#120a06'); g.addColorStop(1, '#2e1c10');
    x.fillStyle = g; x.fillRect(px, py, w, h);
    const n = Math.floor(r() * 5);
    for (let k = 0; k < n; k++) {
      const ew = w * (0.55 + r() * 0.35), eh = h * (0.1 + r() * 0.08);
      x.save(); x.translate(px + w / 2 + (r() - 0.5) * 6, py + h - 3 - k * eh * 0.85); x.rotate((r() - 0.5) * 0.12);
      x.fillStyle = paper[Math.floor(r() * paper.length)]; x.fillRect(-ew / 2, -eh, ew, eh);
      x.fillStyle = 'rgba(170,30,40,0.85)'; x.fillRect(ew / 2 - 9, -eh + 2, 5, Math.max(3, eh - 4));
      x.restore();
    }
    x.fillStyle = '#c8a040'; x.fillRect(px + w / 2 - 7, py + h + 1, 14, 3);
  }
  pigeonTex = new THREE.CanvasTexture(c); pigeonTex.colorSpace = THREE.SRGBColorSpace; pigeonTex.wrapS = THREE.RepeatWrapping; pigeonTex.anisotropy = 4;
  return pigeonTex;
}

// ---------------------------------------------------------------- cakes and sacks
// A layer cake on a porcelain plate: frosted sides, a glossy glaze dripping over the
// rim, piped rosettes with cherries, a beaded border, and (if cut) a wedge missing so
// the sponge and filling show.
let rosetteGeo = null;
function rosette() {
  if (rosetteGeo) return rosetteGeo;
  const pts = [[0, 0], [0.03, 0.002], [0.034, 0.013], [0.027, 0.028], [0.016, 0.04], [0.006, 0.05], [0, 0.054]].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(pts, 24), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(x, z), k = 1 + 0.18 * Math.cos(a * 8 + y * 90);
    p.setXYZ(i, x * k, y, z * k);
  }
  g.computeVertexNormals();
  return (rosetteGeo = g);
}
export function makeCake(seed, { r = 0.3, h = 0.3, icing = 0xffffff, glaze = null, cut = false, choc = false } = {}) {
  const rnd = mulberry32(seed), g = new THREE.Group();
  const frost = mat('frosting', { color: icing, roughness: 0.5, clearcoat: 0.2, clearcoatRoughness: 0.4 });
  const glazeM = glaze === null ? frost : mat(null, { color: glaze, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 });
  const plate = mesh(new THREE.CylinderGeometry(r * 1.28, r * 1.12, 0.02, 48), mat(null, { color: 0xf5f3ef, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03 }));
  plate.position.y = 0.01; g.add(plate);
  const y0 = 0.02, cw = cut ? 0.95 : 0, t0 = cw / 2, tl = Math.PI * 2 - cw;
  const body = new THREE.Mesh(scaleUV(new THREE.CylinderGeometry(r, r, h, 64, 1, false, t0, tl), 2, 1), [frost, glazeM, frost]);
  body.castShadow = body.receiveShadow = true; body.position.y = y0 + h / 2; g.add(body);
  if (cut) {
    // the two cut faces, centre to rim, sponge texture u outward and v upward
    const spongeM = mat(choc ? 'sponge_choc' : 'sponge', { roughness: 0.85, side: THREE.DoubleSide });
    for (const a of [t0, t0 + tl]) {
      const geo = new THREE.PlaneGeometry(r, h); geo.translate(r / 2, 0, 0);
      const f = mesh(geo, spongeM); f.position.y = y0 + h / 2; f.rotation.y = a - Math.PI / 2; g.add(f);
    }
  }
  // glaze running down over the rim in drips of different lengths
  if (glaze !== null) {
    const dh = 0.11, drips = Array.from({ length: 9 }, () => [rnd() * Math.PI * 2, 0.4 + rnd() * 0.6, 0.06 + rnd() * 0.08]);
    const L = (a) => { let m = 0.22; for (const [c, amp, w] of drips) { let d = Math.abs(a - c); d = Math.min(d, Math.PI * 2 - d); m = Math.max(m, amp * Math.exp(-((d / w) ** 2))); } return m; };
    const geo = new THREE.CylinderGeometry(r * 1.012, r * 1.012, dh, 96, 6, true, t0, tl), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), t = (dh / 2 - y) / dh, a = Math.atan2(x, z);
      const swell = 1 + 0.01 * Math.sin(Math.PI * t);
      p.setXYZ(i, x * swell, dh / 2 - t * dh * L(a), z * swell);
    }
    geo.computeVertexNormals();
    const ring = mesh(geo, glazeM); ring.position.y = y0 + h - dh / 2 + 0.002; g.add(ring);
  }
  // rosettes round the top, some with a cherry; beads round the foot
  const piped = mat('frosting', { color: glaze === null ? 0xffffff : icing, roughness: 0.45 });
  const n = 12, ros = new THREE.InstancedMesh(rosette(), piped, n), m4 = new THREE.Matrix4();
  let k = 0;
  const cherryM = mat(null, { color: 0xb00a1a, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.03 }), stemM = mat(null, { color: 0x5a4020, roughness: 0.8 });
  for (let i = 0; i < n; i++) {
    const a = t0 + (i + 0.5) / n * tl;
    if (cut && (a < t0 + 0.15 || a > t0 + tl - 0.15)) continue;
    const x = Math.sin(a) * r * 0.8, z = Math.cos(a) * r * 0.8;
    m4.makeRotationY(rnd() * 6); m4.setPosition(x, y0 + h, z); ros.setMatrixAt(k++, m4);
    if (i % 3 === 0) {
      const ch = mesh(new THREE.SphereGeometry(0.026, 14, 10), cherryM); ch.position.set(x, y0 + h + 0.07, z); g.add(ch);
      const st = mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.06, 4), stemM); st.position.set(x + 0.008, y0 + h + 0.115, z); st.rotation.z = -0.35; g.add(st);
    }
  }
  ros.count = k; ros.castShadow = true; g.add(ros);
  const nb = Math.round(tl * r / 0.032), beads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.017, 10, 6), piped, nb);
  for (let i = 0; i < nb; i++) { const a = t0 + (i + 0.5) / nb * tl; m4.makeScale(1, 0.85, 1); m4.setPosition(Math.sin(a) * (r + 0.004), y0 + 0.012, Math.cos(a) * (r + 0.004)); beads.setMatrixAt(i, m4); }
  g.add(beads);
  return g;
}

// A tied sack of hessian: a lathe profile (base, bulging body, gathered neck, ruffled
// top) squashed flat a little and pushed into lumps by whatever is inside.
function sackShape(r, h, flat, lump, seed, lean = 0) {
  const q = mulberry32(seed), ph = [q() * 6, q() * 6, q() * 6];
  return (x, y, z) => {
    const a = Math.atan2(x, z), t = y / h;
    let k = 1;
    if (t < 0.86) k += lump * Math.sin(Math.PI * Math.min(1, t / 0.86)) * (Math.sin(a * 3 + ph[0] + t * 5) * 0.5 + Math.sin(a * 5 + ph[1] - t * 7) * 0.3 + Math.sin(a * 2 + ph[2] + t * 11) * 0.2);
    else if (t > 0.9) k += 0.22 * Math.sin(a * 9 + ph[0]) * smoothstep((t - 0.9) / 0.1);
    // slumped: the base spreads a little and the top sags to one side
    k *= 1 + 0.08 * Math.max(0, 1 - t / 0.3);
    return [x * k + lean * h * t * t, y * (1 - 0.06 * t), z * k * flat];
  };
}
const smoothstep = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
const sackDecals = new Map();
export function makeSack({ r = 0.45, h = 1.1, color = 0xffffff, flat = 0.8, lump = 0.06, seed = 1, tie = 0x6a5030, label = false, weave = 0.12, lean = 0 } = {}) {
  const g = new THREE.Group();
  const prof = [[0, 0], [0.7, 0], [0.92, 0.04], [1, 0.16], [1, 0.42], [0.93, 0.6], [0.76, 0.74], [0.5, 0.83], [0.27, 0.87], [0.21, 0.895], [0.27, 0.94], [0.38, 0.99], [0.4, 1.0], [0.3, 0.985], [0.15, 0.95], [0, 0.94]];
  const geo = new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x * r, y * h)), 40);
  const f = sackShape(r, h, flat, lump, seed, lean), p = geo.attributes.position;
  // each vertex's angle round the sack and height before it is pushed out of shape (the label's UVs)
  const ang = new Float32Array(p.count), hgt = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    ang[i] = Math.atan2(p.getX(i), p.getZ(i)); hgt[i] = p.getY(i);
    const v = f(p.getX(i), p.getY(i), p.getZ(i)); p.setXYZ(i, v[0], v[1], v[2]);
  }
  geo.computeVertexNormals();
  scaleUV(geo, Math.round((Math.PI * 2 * r) / weave), (h * 1.4) / weave);
  g.add(mesh(geo, mat('burlap', { color, roughness: 0.95 })));
  const rope = mesh(new THREE.TorusGeometry(r * 0.215, 0.016, 6, 24), mat('straw', { color: tie, roughness: 0.9 }));
  rope.rotation.x = Math.PI / 2; rope.scale.set(1, flat, 1); rope.position.set(lean * h * 0.8, h * 0.895 * (1 - 0.054), 0); g.add(rope);
  if (label) {
    // stencilled lettering, following the body's own bulge so it sits on the cloth
    const [word, sub, ink] = label === true ? ['FLOUR', '★ NORTH POLE MILL ★', '#9a2a2a'] : label;
    if (!sackDecals.has(word)) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 128;
      const x = c.getContext('2d');
      x.fillStyle = ink; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.font = 'bold 64px Georgia, serif'; x.fillText(word, 128, 58);
      x.font = 'bold 22px Georgia, serif'; x.fillStyle = '#2a4a8a'; x.fillText(sub, 128, 104);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      sackDecals.set(word, t);
    }
    const flourDecal = sackDecals.get(word);
    // the label is a copy of the body's own triangles around the front, lifted a few
    // millimetres along the surface: it can never sink into the cloth between rows
    const A0 = -0.55, A1 = 0.55, Y0 = h * 0.19, Y1 = h * 0.41;
    const idx = geo.index, nrm = geo.attributes.normal, lpos = [], lnrm = [], luv = [];
    for (let t = 0; t < idx.count; t += 3) {
      const tri = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
      // only triangles that overlap the label (the texture is clear outside it)
      if (tri.every((i) => ang[i] < A0 - 0.2) || tri.every((i) => ang[i] > A1 + 0.2)) continue;
      if (tri.some((i) => Math.abs(ang[i]) > 1.2) || tri.every((i) => hgt[i] < Y0) || tri.every((i) => hgt[i] > Y1)) continue;
      for (const i of tri) {
        lpos.push(p.getX(i) + nrm.getX(i) * 0.003, p.getY(i) + nrm.getY(i) * 0.003, p.getZ(i) + nrm.getZ(i) * 0.003);
        lnrm.push(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
        luv.push((ang[i] - A0) / (A1 - A0), (hgt[i] - Y0) / (Y1 - Y0));
      }
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lpos, 3));
    lg.setAttribute('normal', new THREE.Float32BufferAttribute(lnrm, 3));
    lg.setAttribute('uv', new THREE.Float32BufferAttribute(luv, 2));
    const decal = new THREE.Mesh(lg, new THREE.MeshStandardMaterial({ map: flourDecal, transparent: true, alphaTest: 0.3, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2 }));
    decal.userData.dynamic = true; g.add(decal);
  }
  return g;
}

const pineGeoCache = new Map();
const PINE_SEGS = 28; // even, so the rim alternates branch tip / notch
// Breaks a tier's perfectly circular rim into branch tips: every other rim vertex pushes out by
// `out` and sags by `drop`, fading to nothing at the apex. Only ever pushes outward, so
// ornaments and lights placed on the plain cone surface never end up floating in a notch.
function branchRim(geo, height, out, drop) {
  const p = geo.attributes.position;
  for (let v = 0; v < p.count; v++) {
    const x = p.getX(v), y = p.getY(v), z = p.getZ(v);
    const k = 0.5 - y / height; // 1 at the rim, 0 at the apex
    const rad = Math.hypot(x, z);
    if (rad < 1e-5 || k <= 0) continue;
    const tip = 0.5 + 0.5 * Math.cos(Math.atan2(z, x) * PINE_SEGS / 2);
    const s = 1 + (out * k * k * tip) / rad;
    p.setXYZ(v, x * s, y - drop * k * k * tip, z * s);
  }
  geo.computeVertexNormals();
  return geo;
}
// A bough card: a strip with its base at the origin reaching out along +x, bending down
// towards the tip, faced up (+y). One shared geometry, scaled per instance.
let boughGeo = null;
function bough() {
  if (boughGeo) return boughGeo;
  const g = new THREE.PlaneGeometry(1, 1, 1, 4); // x across, y along (0..1 after the shift)
  g.translate(0, 0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const across = p.getX(i), t = p.getY(i);
    p.setXYZ(i, t, 0.05 * Math.sin(Math.PI * t) - 0.06 * t * t, across * (1 - t * 0.3));
  }
  g.computeVertexNormals();
  return (boughGeo = g);
}
let boughMat = null;
function boughMaterial() {
  return boughMat || (boughMat = new THREE.MeshStandardMaterial({
    map: TX.pine_card, color: 0xb8c8b8, roughness: 0.95, side: THREE.DoubleSide, alphaTest: 0.35, alphaToCoverage: true,
  }));
}
// Rings of boughs over each tier. The tier's cone is a shrunken dark core; the boughs
// form the visible surface, each one sprouting from the core and running out along the
// slope to just past the tier's full radius, so the tips make a ragged, layered edge.
const CORE = 0.8;
function addBoughs(g, L, h, seed) {
  if (!TX.pine_card) return;
  const rnd = mulberry32(seed), list = [];
  for (const l of L) {
    const slant = Math.hypot(l.r, l.lh), width = slant * 0.34;
    const rows = [[0.04, 0.42], [0.3, 0.72], [0.58, 1.06]];
    rows.forEach(([fs, fe], row) => {
      const count = Math.max(6, Math.ceil((Math.PI * 2 * l.r * fe) / (width * 0.6)));
      for (let k = 0; k < count; k++) {
        const az = (k + (row % 2) * 0.5 + (rnd() - 0.5) * 0.4) / count * Math.PI * 2;
        const ff = fe * (0.94 + rnd() * 0.1);
        // start just outside the core, end at (or just past) the tier's true surface
        const r0 = l.r * fs * (CORE + 0.04), y0 = l.base + l.lh * (1 - fs);
        const r1 = l.r * ff * (1.0 + row * 0.03), y1 = l.base + l.lh * (1 - ff) + l.lh * 0.06;
        const len = Math.hypot(r1 - r0, y0 - y1);
        list.push({ az, x: Math.cos(az) * r0, y: y0, z: Math.sin(az) * r0, len, w: width * (0.85 + rnd() * 0.3) * (0.7 + 0.3 * fe), tilt: Math.atan2(y0 - y1, r1 - r0), roll: (rnd() - 0.5) * 0.5 });
      }
    });
  }
  const inst = new THREE.InstancedMesh(bough(), boughMaterial(), list.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
  list.forEach((b, i) => {
    // yaw to face outward, pitch down along the slope, a little roll
    e.set(b.roll, -b.az, -b.tilt, 'YZX'); q.setFromEuler(e);
    sc.set(b.len, b.len, b.w); ps.set(b.x, b.y, b.z);
    inst.setMatrixAt(i, m4.compose(ps, q, sc));
  });
  inst.castShadow = true; inst.receiveShadow = true;
  g.add(inst);
}

export function makePineTree(h = 6, { ornaments = false } = {}) {
  const g = new THREE.Group();
  const trunk = mesh(new THREE.CylinderGeometry(h * 0.04, h * 0.06, h * 0.25, 12), mat('bark'));
  trunk.position.y = h * 0.12;
  g.add(trunk);
  const boughs = !!TX.pine_card, core = boughs ? CORE : 1;
  const pine = mat('pine', { roughness: 0.95, ...(boughs ? { color: 0x50705a } : {}) });
  const snow = mat('snow', { roughness: 0.95, side: THREE.DoubleSide });
  // Everything seen from under or inside a tier (its underside, and the inner face of its cone)
  // uses one shaded-bough look. If the inner face shared the lit outer material, it showed up
  // from below as a bright band between tiers.
  const pineUnder = mat('pine', { color: 0x6f8f72, roughness: 1, side: THREE.DoubleSide });
  const pineInner = mat('pine', { color: 0x6f8f72, roughness: 1, side: THREE.BackSide });
  const layers = 5;
  const L = [];
  for (let i = 0; i < layers; i++) { const t = i / layers; L.push({ r: h * 0.36 * (1 - t * 0.75), lh: h * 0.32, base: h * 0.18 + t * h * 0.62 }); }
  const radiusAt = (y) => { let r = 0; for (const l of L) if (y >= l.base && y <= l.base + l.lh) r = Math.max(r, l.r * (1 - (y - l.base) / l.lh)); return r; };
  g.userData.radiusAt = radiusAt;
  g.userData.top = L[layers - 1].base + L[layers - 1].lh;
  for (let i = 0; i < layers; i++) {
    const t = i / layers;
    const r = h * 0.36 * (1 - t * 0.75), lh = h * 0.32;
    const key = `${r.toFixed(2)}_${lh.toFixed(2)}`;
    const droop = lh * 0.06;
    if (!pineGeoCache.has(key)) pineGeoCache.set(key, scaleUV(branchRim(new THREE.ConeGeometry(r, lh, PINE_SEGS, 3, true), lh, r * 0.1, droop), 3, 1));
    const cone = mesh(pineGeoCache.get(key), pine);
    cone.position.y = h * 0.18 + t * h * 0.62 + lh / 2;
    cone.rotation.y = i; cone.scale.set(core, 1, core);
    g.add(cone);
    const inner = mesh(cone.geometry, pineInner, { cast: false });
    inner.position.copy(cone.position); inner.rotation.y = i; inner.scale.copy(cone.scale);
    g.add(inner);
    // Close each tier from below with a shallow cone rising to the trunk, not a flat disc, so from
    // underneath it looks like boughs sloping up rather than a ceiling. Same rim as the tier above.
    const ud = lh * 0.35, ukey = `u${key}`;
    if (!pineGeoCache.has(ukey)) pineGeoCache.set(ukey, scaleUV(branchRim(new THREE.ConeGeometry(r, ud, PINE_SEGS, 2, true), ud, r * 0.1, droop), 3, 1));
    const under = mesh(pineGeoCache.get(ukey), pineUnder); // casts: it's what shades the tier below from the moon
    under.position.y = cone.position.y - lh / 2 + ud / 2 + 0.01;
    under.rotation.y = i; under.scale.set(core, 1, core);
    g.add(under);
    // snow cap on the same slope as the tier, a touch proud of it, covering the top 30%
    const ckey = `c${key}`;
    if (!pineGeoCache.has(ckey)) pineGeoCache.set(ckey, new THREE.ConeGeometry(r * 0.3 * 1.1, lh * 0.3 * 1.05, PINE_SEGS, 1, true));
    const cap = mesh(pineGeoCache.get(ckey), snow); cap.scale.set(core, 1, core);
    cap.position.y = cone.position.y + lh / 2 - lh * 0.3 * 1.05 / 2 + lh * 0.02;
    g.add(cap);
  }
  addBoughs(g, L, h, Math.round(h * 100));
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
      const r = radiusAt(y) + h * 0.03; // out among the boughs
      m4.makeTranslation(Math.cos(a) * r, y - h * 0.012, Math.sin(a) * r);
      inst.setMatrixAt(i, m4);
      inst.setColorAt(i, c.setHex(colors[i % colors.length]));
    }
    inst.castShadow = true;
    g.add(inst);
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

// Forest all round the village walls, thinning out into the distance, with clearings
// left for the farmsteads.
// Farmsteads out in the snow beyond the walls: log houses with glowing windows and
// smoking chimneys, and long low hills, so the village sits in a wider country.
function buildOutskirts(scene, W, rnd) {
  const B = BOUNDS, cx = (B.minX + B.maxX) / 2, cz = (B.minZ + B.maxZ) / 2, clear = [];
  const logM = mat('planks', { color: 0x9a7050, roughness: 0.9 }), roofM = mat('roof', { roughness: 0.85, color: 0x5a3a2a });
  const glow = new THREE.MeshBasicMaterial({ color: 0xffc070, toneMapped: false, fog: true });
  const snowM = mat('snow', { roughness: 0.95, color: 0xdfe6f2 });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rnd() * 0.3, r = 95 + rnd() * 70;
    const x = cx + Math.cos(a) * r * 1.1, z = cz + Math.sin(a) * r;
    const w = 7 + rnd() * 5, d = 5 + rnd() * 3, h = 3 + rnd() * 1.5, ry = rnd() * Math.PI;
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; scene.add(g);
    const body = mesh(tiledBox(w, h, d, 2.4), logM, { cast: false }); body.position.y = h / 2; g.add(body);
    const pitch = 0.6, half = d / 2 + 0.5, sw = half / Math.cos(pitch), rise = Math.tan(pitch) * half;
    for (const s of [-1, 1]) {
      const slab = mesh(scaleUV(new THREE.BoxGeometry(w + 1, 0.3, sw), (w + 1) / 6, sw / 6), roofM, { cast: false });
      slab.position.set(0, h + rise / 2, s * half / 2); slab.rotation.x = s * pitch; g.add(slab);
      const sn = mesh(new THREE.BoxGeometry(w + 1.05, 0.12, sw * 0.9), snowM, { cast: false });
      sn.position.set(0, h + rise / 2 + 0.2, s * half / 2); sn.rotation.x = s * pitch; g.add(sn);
    }
    const gable = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, Math.tan(pitch) * d / 2)]);
    for (const s of [-1, 1]) { const t = mesh(new THREE.ShapeGeometry(gable), logM, { cast: false }); t.position.set(s * (w / 2 + 0.01), h, 0); t.rotation.y = s * Math.PI / 2; g.add(t); }
    for (let k = 0; k < 2 + Math.floor(rnd() * 2); k++) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.0), glow);
      win.position.set(-w / 2 + 1.5 + k * 2.2, h * 0.5, d / 2 + 0.01); g.add(win);
    }
    const ch = mesh(tiledBox(0.8, rise + 1.6, 0.8, 1.5), mat('brick'), { cast: false }); ch.position.set(w * 0.3, h + (rise + 1.6) / 2, -0.6); g.add(ch);
    g.updateMatrixWorld(true);
    if (i % 2 === 0) W.emitters.push({ type: 'smoke', pos: new THREE.Vector3(w * 0.3, h + rise + 1.9, -0.6).applyMatrix4(g.matrixWorld) });
    clear.push({ x, z, r: Math.max(w, d) * 0.9 + 3 });
  }
  for (let i = 0; i < 14; i++) {
    const a = rnd() * Math.PI * 2, r = 120 + rnd() * 90;
    const hill = mesh(new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), snowM, { cast: false });
    hill.scale.set(30 + rnd() * 35, 6 + rnd() * 10, 22 + rnd() * 25); hill.rotation.y = rnd() * 3;
    hill.position.set(cx + Math.cos(a) * r, -1, cz + Math.sin(a) * r); scene.add(hill);
  }
  return clear;
}

function buildForest(scene, W, rnd, clear = []) {
  const B = BOUNDS, spots = [];
  const cx = (B.minX + B.maxX) / 2, cz = (B.minZ + B.maxZ) / 2;
  let tries = 0;
  while (spots.length < 900 && tries++ < 20000) {
    const x = cx + (rnd() * 2 - 1) * 200, z = cz + (rnd() * 2 - 1) * 200;
    const out = Math.max(B.minX - x, x - B.maxX, B.minZ - z, z - B.maxZ);
    if (out < 4.5) continue;
    // denser near the walls, sparser far off
    if (rnd() < Math.min(0.75, out / 160)) continue;
    if (clear.some((c) => (c.x - x) ** 2 + (c.z - z) ** 2 < c.r * c.r)) continue;
    if (spots.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < 9)) continue;
    spots.push({ x, z, h: 6 + rnd() * 7, r: rnd() * 6 });
  }
  const trunkGeo = new THREE.CylinderGeometry(0.04, 0.06, 0.25, 6); trunkGeo.translate(0, 0.12, 0);
  const layerGeos = [], capGeos = [];
  for (let i = 0; i < 4; i++) {
    const t = i / 4, r = 0.36 * (1 - t * 0.75), lh = 0.34;
    const g = scaleUV(new THREE.ConeGeometry(r, lh, 9, 1, true), 3, 1); g.translate(0, 0.18 + t * 0.62 + lh / 2, 0); layerGeos.push(g);
    const c = new THREE.ConeGeometry(r * 0.33, lh * 0.315, 9, 1, true); c.translate(0, 0.18 + t * 0.62 + lh - lh * 0.1575 + lh * 0.02, 0); capGeos.push(c);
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
  for (const sp of spots) if (sp.x > B.minX - 16 && sp.x < B.maxX + 16 && sp.z > B.minZ - 16 && sp.z < B.maxZ + 16) W.cyls.push({ x: sp.x, z: sp.z, r: 0.5, minY: 0, maxY: sp.h });
}
