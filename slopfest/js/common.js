import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------- materials
const matCache = new Map();
export function mat(key, make) {
  if (!matCache.has(key)) matCache.set(key, make());
  return matCache.get(key);
}
export const isShared = (m) => [...matCache.values()].includes(m);

// Give an object its own material copies, so per-object effects such as a hit flash
// don't leak to every other object that uses the shared material.
export function ownMaterials(obj) {
  obj.traverse((o) => {
    if (o.isMesh) o.material = o.material.clone();
  });
  return obj;
}

export function flash(obj, color = 0xff2222, amount = 1) {
  obj.traverse((o) => {
    if (o.isMesh && o.material.emissive) {
      if (o.userData.baseEmissive === undefined) o.userData.baseEmissive = o.material.emissive.getHex();
      if (amount > 0) o.material.emissive.setHex(color);
      else o.material.emissive.setHex(o.userData.baseEmissive);
    }
  });
}

export function disposeScene(scene) {
  scene.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of ms) if (!isShared(m)) m.dispose();
    }
  });
}

// ---------------------------------------------------------------- sky, lights, snow
export function makeSky(scene, top = '#0a1633', bottom = '#3d5c8f') {
  const c = document.createElement('canvas');
  c.width = 2; c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, top); grad.addColorStop(1, bottom);
  g.fillStyle = grad; g.fillRect(0, 0, 2, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  scene.background = t;

  const n = 900, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const th = Math.random() * Math.PI * 2, ph = Math.random() * Math.PI * 0.42;
    const r = 400;
    pos[i * 3] = Math.cos(th) * Math.sin(ph) * r;
    pos[i * 3 + 1] = Math.cos(ph) * r;
    pos[i * 3 + 2] = Math.sin(th) * Math.sin(ph) * r;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const stars = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false }));
  scene.add(stars);
  return stars;
}

export function setupLights(scene, { size = 40, intensity = 1.6, target = new THREE.Vector3() } = {}) {
  scene.add(new THREE.HemisphereLight(0xbfd8ff, 0xe8f0ff, 1.1));
  const sun = new THREE.DirectionalLight(0xfff1dd, intensity);
  sun.position.set(target.x + size * 0.6, size * 1.2, target.z + size * 0.4);
  sun.target.position.copy(target);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const cam = sun.shadow.camera;
  cam.left = -size; cam.right = size; cam.top = size; cam.bottom = -size;
  cam.near = 1; cam.far = size * 4;
  sun.shadow.bias = -0.0005;
  scene.add(sun, sun.target);
  return sun;
}

export class Snowfall {
  constructor(scene, tex, { count = 2500, width = 80, height = 30, depth = 80, center = new THREE.Vector3(), size = 0.25 } = {}) {
    this.w = width; this.h = height; this.d = depth; this.center = center.clone();
    this.pos = new Float32Array(count * 3);
    this.speed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.pos[i * 3] = (Math.random() - 0.5) * width;
      this.pos[i * 3 + 1] = Math.random() * height;
      this.pos[i * 3 + 2] = (Math.random() - 0.5) * depth;
      this.speed[i] = 1 + Math.random() * 1.6;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      map: tex('flake'), size, transparent: true, depthWrite: false, opacity: 0.9,
    }));
    this.points.frustumCulled = false;
    this.points.position.copy(this.center);
    scene.add(this.points);
    this.t = 0;
  }
  update(dt, follow) {
    this.t += dt;
    if (follow) this.points.position.set(follow.x, 0, follow.z);
    const p = this.pos;
    for (let i = 0; i < this.speed.length; i++) {
      p[i * 3 + 1] -= this.speed[i] * dt;
      p[i * 3] += Math.sin(this.t * 0.8 + i) * 0.4 * dt;
      if (p[i * 3 + 1] < 0) p[i * 3 + 1] += this.h;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}

// Bake a static prop (a group of plain meshes) into one mesh per material, which
// cuts draw calls a lot for trees, presents and houses.
export function mergeStatic(group) {
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert();
  const byMat = new Map();
  group.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone().applyMatrix4(inv.clone().multiply(o.matrixWorld));
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(g.index ? g.toNonIndexed() : g);
  });
  const out = new THREE.Group();
  for (const [m, geos] of byMat) {
    for (const g of geos) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, m);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    out.add(mesh);
  }
  group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
  out.userData = group.userData;
  return out;
}

// ---------------------------------------------------------------- props
export function makeTree(tex, h = 6, { ornaments = true, snowy = true } = {}) {
  const g = new THREE.Group();
  const pineMat = mat('pine', () => new THREE.MeshStandardMaterial({ map: tex('pine', 2, 2), roughness: 0.9 }));
  const barkMat = mat('bark', () => new THREE.MeshStandardMaterial({ map: tex('bark'), roughness: 1 }));
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(h * 0.05, h * 0.07, h * 0.2, 8), barkMat);
  trunk.position.y = h * 0.1;
  g.add(trunk);
  const layers = 4;
  for (let i = 0; i < layers; i++) {
    const r = h * (0.36 - i * 0.07), lh = h * 0.34;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, lh, 10), pineMat);
    cone.position.y = h * 0.2 + i * h * 0.17 + lh / 2;
    g.add(cone);
    if (snowy) {
      const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.45, lh * 0.35, 10),
        mat('snowcap', () => new THREE.MeshStandardMaterial({ map: tex('snow'), roughness: 0.8 })));
      cap.position.y = cone.position.y + lh * 0.33;
      g.add(cap);
    }
    if (ornaments) {
      const colors = [0xe0182c, 0xf3c64b, 0x2a7bff, 0xe8e8ff];
      for (let k = 0; k < 5 + (layers - i); k++) {
        const a = Math.random() * Math.PI * 2, y = Math.random() * 0.6;
        const rr = r * (1 - y) * 0.95;
        const o = new THREE.Mesh(new THREE.SphereGeometry(h * 0.025, 8, 6),
          mat('orn' + (k % 4), () => new THREE.MeshStandardMaterial({ color: colors[k % 4], metalness: 0.6, roughness: 0.25, emissive: colors[k % 4], emissiveIntensity: 0.25 })));
        o.position.set(Math.cos(a) * rr, cone.position.y - lh / 2 + y * lh, Math.sin(a) * rr);
        g.add(o);
      }
    }
  }
  if (ornaments) {
    const star = new THREE.Mesh(starGeometry(h * 0.07, h * 0.03, h * 0.02),
      mat('star', () => new THREE.MeshStandardMaterial({ color: 0xffd34d, emissive: 0xffb300, emissiveIntensity: 1.2, metalness: 0.5, roughness: 0.3 })));
    star.position.y = h * 0.2 + (layers - 1) * h * 0.17 + h * 0.36;
    g.add(star);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return mergeStatic(g);
}

export function starGeometry(rOuter, rInner, depth, points = 5) {
  const s = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? rInner : rOuter, a = Math.PI / 2 + (i * Math.PI) / points;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

const WRAPS = ['wrap_red', 'wrap_green', 'wrap_blue'];
export function makePresent(tex, w = 1, h = w, d = w, kind = Math.floor(Math.random() * 3)) {
  const g = new THREE.Group();
  const wrapName = WRAPS[kind % 3];
  const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
    mat(wrapName, () => new THREE.MeshStandardMaterial({ map: tex(wrapName), roughness: 0.6 })));
  box.position.y = h / 2;
  g.add(box);
  const ribbonMat = mat('ribbon', () => new THREE.MeshStandardMaterial({ map: tex('gold'), metalness: 0.6, roughness: 0.35 }));
  const rw = Math.min(w, d) * 0.14;
  const r1 = new THREE.Mesh(new THREE.BoxGeometry(w * 1.01, h * 1.01, rw), ribbonMat);
  const r2 = new THREE.Mesh(new THREE.BoxGeometry(rw, h * 1.01, d * 1.01), ribbonMat);
  r1.position.y = r2.position.y = h / 2;
  g.add(r1, r2);
  const bowR = Math.min(w, d) * 0.16;
  for (const s of [-1, 1]) {
    const bow = new THREE.Mesh(new THREE.TorusGeometry(bowR, bowR * 0.3, 6, 14), ribbonMat);
    bow.position.set(s * bowR * 0.8, h + bowR * 0.6, 0);
    bow.rotation.y = Math.PI / 2;
    bow.rotation.x = s * 0.5;
    g.add(bow);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return mergeStatic(g);
}

export function makeCandyCane(tex, h = 3, r = 0.12) {
  const pts = [];
  for (let i = 0; i <= 10; i++) pts.push(new THREE.Vector3(0, (i / 10) * h, 0));
  const hookR = h * 0.18;
  for (let i = 1; i <= 12; i++) {
    const a = (i / 12) * Math.PI;
    pts.push(new THREE.Vector3(hookR - Math.cos(a) * hookR, h + Math.sin(a) * hookR, 0));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const t = tex('candycane', 6, 1);
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, r, 10, false),
    mat('cane', () => new THREE.MeshStandardMaterial({ map: t, roughness: 0.35 })));
  m.castShadow = true;
  return m;
}

export function makeHouse(tex, w = 6, d = 5, h = 3.5) {
  const g = new THREE.Group();
  const walls = new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
    mat('brickwall', () => new THREE.MeshStandardMaterial({ map: tex('brick', 2, 1), roughness: 0.9 })));
  walls.position.y = h / 2;
  g.add(walls);
  // roof: triangular prism
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2 - 0.4, 0); shape.lineTo(0, h * 0.75); shape.lineTo(w / 2 + 0.4, 0); shape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(shape, { depth: d + 0.8, bevelEnabled: false });
  roofGeo.translate(0, h, -d / 2 - 0.4);
  const roof = new THREE.Mesh(roofGeo, mat('roofsnow', () => new THREE.MeshStandardMaterial({ map: tex('snow', 0.5, 0.5), roughness: 0.8 })));
  g.add(roof);
  const door = new THREE.Mesh(new THREE.BoxGeometry(w * 0.18, h * 0.55, 0.1),
    mat('door', () => new THREE.MeshStandardMaterial({ map: tex('wood'), roughness: 0.8 })));
  door.position.set(0, h * 0.275, d / 2 + 0.05);
  g.add(door);
  const winMat = mat('window', () => new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffaa33, emissiveIntensity: 1.3 }));
  for (const s of [-1, 1]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(w * 0.16, h * 0.22, 0.1), winMat);
    win.position.set(s * w * 0.3, h * 0.55, d / 2 + 0.05);
    g.add(win);
  }
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.6, 0.7), mat('brickwall'));
  chimney.position.set(w * 0.25, h + h * 0.5, 0);
  g.add(chimney);
  // wreath
  const wreath = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.12, 8, 16), mat('pine', () => new THREE.MeshStandardMaterial({ map: tex('pine', 2, 2), roughness: 0.9 })));
  wreath.position.set(0, h * 0.75, d / 2 + 0.12);
  g.add(wreath);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return mergeStatic(g);
}

// ---------------------------------------------------------------- characters
export function makeSnowman(tex, scale = 1, evil = true) {
  const g = new THREE.Group();
  const snowMat = new THREE.MeshStandardMaterial({ map: tex('snow'), roughness: 0.85, emissive: 0x000000 });
  const coal = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 });
  const eyeMat = evil ? new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 2 }) : coal;
  const sizes = [0.55, 0.42, 0.3];
  let y = 0;
  const parts = [];
  sizes.forEach((r, i) => {
    y += i === 0 ? r : r * 1.6;
    const s = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), snowMat);
    s.position.y = y;
    g.add(s);
    parts.push(s);
  });
  const head = parts[2];
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), eyeMat);
    eye.position.set(sx * 0.1, head.position.y + 0.07, 0.26);
    g.add(eye);
  }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.3, 8), new THREE.MeshStandardMaterial({ color: 0xff7a1a }));
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, head.position.y - 0.02, 0.4);
  g.add(nose);
  // angry brows
  if (evil) for (const sx of [-1, 1]) {
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.03), coal);
    brow.position.set(sx * 0.1, head.position.y + 0.15, 0.27);
    brow.rotation.z = sx * 0.45;
    g.add(brow);
  }
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), coal);
    b.position.set(0, parts[1].position.y + 0.18 - i * 0.16, 0.41 - Math.abs(i - 1) * 0.02);
    g.add(b);
  }
  const hat = new THREE.Group();
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.04, 16), coal);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.34, 16), coal);
  top.position.y = 0.18;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.225, 0.07, 16), new THREE.MeshStandardMaterial({ color: 0xc0182a }));
  band.position.y = 0.06;
  hat.add(brim, top, band);
  hat.position.y = head.position.y + 0.25;
  hat.rotation.z = 0.15;
  g.add(hat);
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.07, 8, 18), new THREE.MeshStandardMaterial({ map: tex('felt') }));
  scarf.rotation.x = Math.PI / 2;
  scarf.position.y = head.position.y - 0.24;
  g.add(scarf);
  // stick arms
  const stickMat = new THREE.MeshStandardMaterial({ map: tex('bark'), color: 0x8a6a4a });
  for (const sx of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.8, 5), stickMat);
    arm.position.set(sx * 0.68, parts[1].position.y + 0.12, 0);
    arm.rotation.z = sx * -1.0;
    g.add(arm);
  }
  g.scale.setScalar(scale);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.userData.height = (head.position.y + 0.6) * scale;
  return g;
}

export function makeGingerbread(tex, scale = 1) {
  const g = new THREE.Group();
  const gb = new THREE.MeshStandardMaterial({ map: tex('gingerbread'), roughness: 0.9 });
  const icing = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.4, 4, 10), gb);
  body.position.y = 0.95;
  body.scale.z = 0.55;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 14, 10), gb);
  head.position.y = 1.55;
  head.scale.z = 0.6;
  g.add(body, head);
  const limbs = [];
  for (const sx of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.35, 4, 8), gb);
    arm.position.set(sx * 0.4, 1.1, 0);
    arm.rotation.z = sx * 1.1;
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.38, 4, 8), gb);
    leg.position.set(sx * 0.16, 0.38, 0);
    g.add(arm, leg);
    limbs.push(arm, leg);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), icing);
    eye.position.set(sx * 0.09, 1.6, 0.15);
    g.add(eye);
  }
  for (let i = 0; i < 3; i++) {
    const btn = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshStandardMaterial({ color: [0xe0182c, 0x1d9b4a, 0xe0182c][i] }));
    btn.position.set(0, 1.12 - i * 0.16, 0.16);
    g.add(btn);
  }
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.015, 6, 12, Math.PI), icing);
  smile.position.set(0, 1.5, 0.155);
  smile.rotation.z = Math.PI;
  g.add(smile);
  g.userData.limbs = limbs;
  g.scale.setScalar(scale);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.userData.height = 1.85 * scale;
  return g;
}

export function makeYeti(tex, scale = 1) {
  const g = new THREE.Group();
  const fur = new THREE.MeshStandardMaterial({ map: tex('ice'), color: 0xeaf6ff, roughness: 1 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x4a6d8c, roughness: 0.8 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.9, 18, 14), fur);
  body.position.y = 1.4; body.scale.set(1, 1.15, 0.85);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), fur);
  head.position.y = 2.6;
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.35, 14, 10), dark);
  face.position.set(0, 2.55, 0.25); face.scale.set(1, 0.9, 0.6);
  g.add(body, head, face);
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshStandardMaterial({ color: 0x66e0ff, emissive: 0x33ccff, emissiveIntensity: 2.5 }));
    eye.position.set(sx * 0.13, 2.65, 0.45);
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.45, 8), new THREE.MeshStandardMaterial({ color: 0xddd0b0 }));
    horn.position.set(sx * 0.35, 3.0, 0); horn.rotation.z = -sx * 0.5;
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 0.9, 4, 10), fur);
    arm.position.set(sx * 1.0, 1.3, 0.1); arm.rotation.z = sx * 0.3;
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.4, 4, 10), fur);
    leg.position.set(sx * 0.4, 0.45, 0);
    g.add(eye, horn, arm, leg);
  }
  g.scale.setScalar(scale);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.userData.height = 3.3 * scale;
  return g;
}

// ---------------------------------------------------------------- health bar
export class HealthBar {
  constructor(width = 1, height = 0.12) {
    this.group = new THREE.Group();
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(width + 0.06, height + 0.06), new THREE.MeshBasicMaterial({ color: 0x111111 }));
    const fgGeo = new THREE.PlaneGeometry(width, height);
    fgGeo.translate(width / 2, 0, 0.001);
    this.fg = new THREE.Mesh(fgGeo, new THREE.MeshBasicMaterial({ color: 0x33dd55 }));
    this.fg.position.x = -width / 2;
    this.group.add(bg, this.fg);
    this.group.visible = false;
  }
  set(frac) {
    frac = Math.max(0, Math.min(1, frac));
    this.fg.scale.x = Math.max(0.0001, frac);
    this.fg.material.color.setHSL(frac * 0.33, 0.85, 0.5);
    this.group.visible = frac < 0.999;
  }
  face(camera) { this.group.quaternion.copy(camera.quaternion); }
}

// ---------------------------------------------------------------- particles
// A simple pool of bursting particles (snow puffs, crumbs, sparks).
export class Bursts {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    this.geo = new THREE.SphereGeometry(1, 6, 4);
    this.mats = new Map();
  }
  emit(pos, color = 0xffffff, count = 12, speed = 4, size = 0.12, life = 0.7) {
    if (!this.mats.has(color)) this.mats.set(color, new THREE.MeshBasicMaterial({ color }));
    const m = this.mats.get(color);
    for (let i = 0; i < count; i++) {
      const p = new THREE.Mesh(this.geo, m);
      const s = size * (0.6 + Math.random() * 0.8);
      p.scale.setScalar(s);
      p.position.copy(pos);
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9 + 0.2, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.8));
      this.scene.add(p);
      this.list.push({ p, v, life, max: life, s });
    }
  }
  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i];
      b.life -= dt;
      b.v.y -= 9 * dt;
      b.p.position.addScaledVector(b.v, dt);
      b.p.scale.setScalar(b.s * Math.max(0.01, b.life / b.max));
      if (b.life <= 0 || b.p.position.y < -0.5) {
        this.scene.remove(b.p);
        this.list.splice(i, 1);
      }
    }
  }
}

// ---------------------------------------------------------------- audio
let actx = null;
function ac() {
  if (!actx) {
    try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; }
  }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
function tone(freq, dur, type = 'square', vol = 0.08, slide = 0, delay = 0) {
  const a = ac(); if (!a) return;
  const t0 = a.currentTime + delay;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(a.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
function noise(dur, vol = 0.15, filterFreq = 1200) {
  const a = ac(); if (!a) return;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource(); src.buffer = buf;
  const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filterFreq;
  const g = a.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(a.destination);
  src.start();
}
export const sfx = {
  unlock: () => ac(),
  shoot: () => { noise(0.08, 0.12, 2500); tone(520, 0.06, 'square', 0.03, -300); },
  shotgun: () => { noise(0.22, 0.22, 1400); },
  launch: () => { tone(200, 0.25, 'sawtooth', 0.05, 300); noise(0.1, 0.05, 800); },
  boom: () => { noise(0.6, 0.3, 500); tone(90, 0.4, 'sine', 0.2, -60); },
  hit: () => tone(880, 0.05, 'triangle', 0.06),
  hurt: () => tone(180, 0.2, 'sawtooth', 0.08, -80),
  place: () => { tone(660, 0.08, 'triangle', 0.08); tone(990, 0.12, 'triangle', 0.08, 0, 0.07); },
  coin: () => { tone(1320, 0.06, 'square', 0.03); tone(1760, 0.1, 'square', 0.03, 0, 0.05); },
  pop: () => tone(300, 0.1, 'sine', 0.1, 400),
  reload: () => { tone(400, 0.05, 'square', 0.04); tone(600, 0.05, 'square', 0.04, 0, 0.12); },
  move: () => { tone(320, 0.05, 'triangle', 0.08); },
  capture: () => { tone(500, 0.06, 'square', 0.05); noise(0.1, 0.08, 1800); },
  jingle: () => {
    // "Jingle"-style bells: original short arpeggio
    const notes = [659, 784, 988, 1319, 988, 1319];
    notes.forEach((n, i) => tone(n, 0.25, 'triangle', 0.06, 0, i * 0.11));
  },
  lose: () => { [392, 349, 311, 262].forEach((n, i) => tone(n, 0.35, 'triangle', 0.08, 0, i * 0.25)); },
};

// ---------------------------------------------------------------- UI helpers
export const $ = (id) => document.getElementById(id);

export function showMessage(title, text, buttons) {
  $('message-title').textContent = title;
  $('message-text').textContent = text;
  const box = $('message-buttons');
  box.innerHTML = '';
  for (const [label, fn, cls] of buttons) {
    const b = document.createElement('button');
    b.className = 'btn ' + (cls || '');
    b.textContent = label;
    b.onclick = () => { hideMessage(); fn(); };
    box.appendChild(b);
  }
  $('message').classList.remove('hidden');
}
export function hideMessage() { $('message').classList.add('hidden'); }
