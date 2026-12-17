// Visual effects: GPU point particles, tracers, decals, gibs, rings, light flashes, damage numbers.
import * as THREE from 'three';
import { TX } from './textures.js';

const VERT = /* glsl */`
  attribute float size; attribute float alpha; attribute float shape; attribute vec3 pcolor;
  varying vec3 vColor; varying float vAlpha; varying float vShape; varying float vFog;
  uniform float scale; uniform float fogDensity;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * scale / max(0.1, -mv.z);
    gl_Position = projectionMatrix * mv;
    vColor = pcolor; vAlpha = alpha; vShape = shape;
    float d = -mv.z * fogDensity;
    vFog = 1.0 - exp(-d * d);
  }`;
const FRAG = /* glsl */`
  uniform sampler2D map; uniform vec3 fogColor; uniform float additive;
  varying vec3 vColor; varying float vAlpha; varying float vShape; varying float vFog;
  void main() {
    vec2 pc = gl_PointCoord;
    float col = mod(vShape, 2.0), row = floor(vShape / 2.0);
    vec2 uv = vec2((col + pc.x) * 0.5, 1.0 - (row + pc.y) * 0.5);
    vec4 t = texture2D(map, uv);
    float a = t.a * vAlpha;
    if (a < 0.01) discard;
    vec3 c = vColor * t.rgb;
    if (additive > 0.5) { gl_FragColor = vec4(c * a * (1.0 - vFog), 1.0); }
    else { gl_FragColor = vec4(mix(c, fogColor, vFog), a); }
  }`;

export const SHAPE = { DOT: 0, SMOKE: 1, SPARK: 2, FLAKE: 3 };

class Particles {
  constructor(scene, max, additive) {
    this.max = max; this.n = 0;
    this.p = []; // particle records
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max); this.alpha = new Float32Array(max); this.shape = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('shape', new THREE.BufferAttribute(this.shape, 1).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { map: { value: TX.atlas }, scale: { value: 500 }, fogDensity: { value: 0.0135 }, fogColor: { value: new THREE.Color(0x1d2f57) }, additive: { value: additive ? 1 : 0 } },
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    if (additive) { this.mat.blending = THREE.CustomBlending; this.mat.blendSrc = THREE.OneFactor; this.mat.blendDst = THREE.OneFactor; }
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
    scene.add(this.points);
  }
  spawn(o) {
    if (this.p.length >= this.max) this.p.shift();
    const c = typeof o.color === 'number' ? new THREE.Color(o.color) : (o.color || new THREE.Color(1, 1, 1));
    this.p.push({
      x: o.x, y: o.y, z: o.z, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0,
      life: o.life || 1, max: o.life || 1, s0: o.size ?? 0.3, s1: o.size1 ?? o.size ?? 0.3,
      r: c.r, g: c.g, b: c.b, a: o.alpha ?? 1, grav: o.gravity ?? 0, drag: o.drag ?? 0,
      shape: o.shape ?? 0, fadeIn: o.fadeIn ?? 0, floor: o.floor ?? true,
    });
  }
  update(dt) {
    const P = this.p;
    let w = 0;
    for (let i = 0; i < P.length; i++) {
      const q = P[i];
      q.life -= dt;
      if (q.life <= 0) continue;
      q.vy -= q.grav * dt;
      const k = Math.max(0, 1 - q.drag * dt);
      q.vx *= k; q.vy *= k; q.vz *= k;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      if (q.floor && q.y < 0.03) { q.y = 0.03; q.vy *= -0.3; q.vx *= 0.6; q.vz *= 0.6; }
      P[w++] = q;
    }
    P.length = w;
    for (let i = 0; i < w; i++) {
      const q = P[i], t = 1 - q.life / q.max;
      this.pos[i * 3] = q.x; this.pos[i * 3 + 1] = q.y; this.pos[i * 3 + 2] = q.z;
      this.col[i * 3] = q.r; this.col[i * 3 + 1] = q.g; this.col[i * 3 + 2] = q.b;
      this.size[i] = q.s0 + (q.s1 - q.s0) * t;
      let a = q.a * Math.min(1, q.life / (q.max * 0.4));
      if (q.fadeIn) a *= Math.min(1, t / q.fadeIn);
      this.alpha[i] = a;
      this.shape[i] = q.shape;
    }
    this.geo.setDrawRange(0, w);
    for (const k of ['position', 'pcolor', 'size', 'alpha', 'shape']) {
      const at = this.geo.attributes[k];
      at.needsUpdate = true;
      at.clearUpdateRanges?.();
      at.addUpdateRange?.(0, w * at.itemSize);
    }
  }
}

// Canvas textures for wall marks: a torn bullet hole, a splat of packed snow, a starburst of frost.
function markTexture(kind) {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), C = S / 2;
  let seed = kind.length * 977;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  if (kind === 'hole') {
    // drawn per pixel: a dark punched core, a ring of freshly chipped (paler) material
    // that reads on dark wood and pale stone alike, splinters and hairline cracks
    const img = g.createImageData(S, S), d = img.data;
    const rough = [], cracks = [];
    for (let i = 0; i < 24; i++) rough.push(0.75 + rnd() * 0.5);
    for (let i = 0; i < 9; i++) cracks.push([rnd() * Math.PI * 2, 0.5 + rnd() * 0.5]);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const dx = x + 0.5 - C, dy = y + 0.5 - C, r = Math.hypot(dx, dy) / C, a = Math.atan2(dy, dx);
      const f = ((a / (Math.PI * 2)) + 1) % 1 * 24, i0 = Math.floor(f) % 24, j = rough[i0] + (rough[(i0 + 1) % 24] - rough[i0]) * (f - Math.floor(f));
      const core = 0.2 * j, rim = 0.4 * j;
      let R = 0, G = 0, B = 0, A = 0;
      if (r < core) { const k = r / core; R = G = B = 8 + 20 * k; A = 1; }
      else if (r < rim) {
        // chipped ring: pale fresh material, darkest just outside the hole
        const k = (r - core) / (rim - core);
        const pale = Math.sin(k * Math.PI) ** 0.7;
        R = 40 + 55 * pale; G = 35 + 48 * pale; B = 30 + 40 * pale; A = 0.75 * (1 - k ** 2);
      }
      for (const [ca, cl] of cracks) {
        let da = (((a - ca) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2); da = Math.min(da, Math.PI * 2 - da);
        const w = 0.018 / Math.max(r, 0.05);
        if (r > core && r < cl && da < w) { const k = 1 - da / w; R = R * (1 - k) + 12 * k; G = G * (1 - k) + 10 * k; B = B * (1 - k) + 8 * k; A = Math.max(A, 0.85 * k * (1 - r / cl)); }
      }
      // soft soot beyond the rim
      if (r >= rim && r < 0.95) { const k = 1 - (r - rim) / (0.95 - rim); R = G = B = 20; A = Math.max(A, 0.35 * k * k); }
      const o = (y * S + x) * 4; d[o] = R; d[o + 1] = G; d[o + 2] = B; d[o + 3] = A * 255;
    }
    g.putImageData(img, 0, 0);
  } else if (kind === 'snow') {
    for (let i = 0; i < 40; i++) {
      const a = rnd() * Math.PI * 2, r = rnd() ** 1.6 * 52, w = (1 - r / 60) * 14 + 2;
      g.fillStyle = `rgba(255,255,255,${0.55 + rnd() * 0.4})`;
      g.beginPath(); g.arc(C + Math.cos(a) * r, C + Math.sin(a) * r, w, 0, Math.PI * 2); g.fill();
    }
    const gr = g.createRadialGradient(C, C, 0, C, C, 22);
    gr.addColorStop(0, 'rgba(225,235,250,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(C, C, 22, 0, Math.PI * 2); g.fill();
  } else {
    // frost: radial ice needles with small branches
    g.lineCap = 'round';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + rnd() * 0.3, len = 30 + rnd() * 28;
      const ex = C + Math.cos(a) * len, ey = C + Math.sin(a) * len;
      g.strokeStyle = 'rgba(230,245,255,0.95)'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(C, C); g.lineTo(ex, ey); g.stroke();
      for (let k = 0.35; k < 0.9; k += 0.2) {
        const bx = C + Math.cos(a) * len * k, by = C + Math.sin(a) * len * k, bl = len * (1 - k) * 0.45;
        g.lineWidth = 1.5;
        for (const s of [-1, 1]) { g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + Math.cos(a + s * 0.7) * bl, by + Math.sin(a + s * 0.7) * bl); g.stroke(); }
      }
    }
    const gr = g.createRadialGradient(C, C, 0, C, C, 30);
    gr.addColorStop(0, 'rgba(240,250,255,0.95)'); gr.addColorStop(1, 'rgba(200,230,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(C, C, 30, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// Normal map for a bullet hole: a raised, chipped lip around a deep pit, so the mark
// catches whatever light is about rather than being a flat sticker.
function holeNormalTexture() {
  const S = 64, C = S / 2, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S), d = img.data;
  const h = (x, y) => { const r = Math.hypot(x - C, y - C) / C; return r < 0.2 ? -0.6 + r * 3 : r < 0.4 ? 0.2 * Math.sin((r - 0.2) / 0.2 * Math.PI) : 0; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const nx = (h(x - 1, y) - h(x + 1, y)) * 1.5, ny = (h(x, y + 1) - h(x, y - 1)) * 1.5, L = Math.hypot(nx, ny, 1);
    const o = (y * S + x) * 4; d[o] = (nx / L * 0.5 + 0.5) * 255; d[o + 1] = (ny / L * 0.5 + 0.5) * 255; d[o + 2] = (1 / L * 0.5 + 0.5) * 255; d[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

export class Effects {
  constructor(game) {
    this.game = game;
    const scene = game.scene;
    this.scene = scene;
    this.soft = new Particles(scene, 2500, false);
    this.glow = new Particles(scene, 2500, true);
    // tracers
    const tg = new THREE.BoxGeometry(1, 1, 1); tg.translate(0, 0, 0.5);
    this.tracerGeo = tg;
    this.tracers = [];
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      m.visible = false; m.frustumCulled = false;
      scene.add(m);
      this.tracers.push({ m, life: 0, max: 0 });
    }
    // decals
    this.decals = [];
    const dg = new THREE.PlaneGeometry(1, 1); dg.rotateX(-Math.PI / 2);
    this.decalGeo = dg;
    this.decalMats = {
      splat: new THREE.MeshBasicMaterial({ map: TX.splat, transparent: true, depthWrite: false, color: 0xf4f8ff, polygonOffset: true, polygonOffsetFactor: -4 }),
      scorch: new THREE.MeshStandardMaterial({ map: TX.scorch, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 1 }),
    };
    // bullet marks on walls: one instanced pool per kind, reused oldest-first
    this.marks = {};
    const mg = new THREE.PlaneGeometry(1, 1);
    for (const [kind, n, tex, opts] of [
      ['hole', 200, markTexture('hole'), { roughness: 0.9, normalMap: holeNormalTexture() }],
      ['snow', 80, markTexture('snow'), { roughness: 0.6, color: 0xf6f9ff }],
      ['frost', 80, markTexture('frost'), { roughness: 0.25, metalness: 0.1, emissive: 0x2a4a66, emissiveIntensity: 0.4 }],
    ]) {
      const m = new THREE.InstancedMesh(mg, new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, ...opts }), n);
      m.count = 0; m.frustumCulled = false; m.renderOrder = 1;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(m);
      this.marks[kind] = { m, n, next: 0 };
    }
    this._mq = new THREE.Quaternion(); this._mq2 = new THREE.Quaternion(); this._mm = new THREE.Matrix4();
    this._mv = new THREE.Vector3(); this._ms = new THREE.Vector3(); this._mz = new THREE.Vector3(0, 0, 1);
    // rings (shockwaves + telegraphs)
    this.rings = [];
    const rg = new THREE.PlaneGeometry(2, 2); rg.rotateX(-Math.PI / 2);
    this.ringGeo = rg;
    // gibs
    this.gibs = [];
    // light flashes
    this.lights = [];
    for (let i = 0; i < 3; i++) {
      const L = new THREE.PointLight(0xffaa55, 0, 18, 1.6);
      game.world.lightPool.add(L, 'fx');
      this.lights.push({ L, life: 0, max: 1, peak: 0 });
    }
    // damage numbers
    this.numLayer = document.getElementById('dmg-layer');
    this.nums = [];
    this.v = new THREE.Vector3();
  }

  setScale(px) { this.soft.mat.uniforms.scale.value = px; this.glow.mat.uniforms.scale.value = px; }

  // ------------------------------------------------------------ particles
  burst(pos, { count = 10, color = 0xffffff, speed = 4, size = 0.15, size1, life = 0.6, gravity = 9, shape = 0, glow = false, up = 0.6, drag = 0.5, spread = 1, alpha = 1, dir = null } = {}) {
    const sys = glow ? this.glow : this.soft;
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      let vx = Math.random() * 2 - 1, vy = Math.random() * 2 - 1 + up, vz = Math.random() * 2 - 1;
      if (dir) { vx = vx * spread + dir.x; vy = vy * spread + dir.y; vz = vz * spread + dir.z; }
      const L = Math.hypot(vx, vy, vz) || 1, sp = speed * (0.35 + Math.random() * 0.8);
      sys.spawn({ x: pos.x, y: pos.y, z: pos.z, vx: vx / L * sp, vy: vy / L * sp, vz: vz / L * sp, life: life * (0.6 + Math.random() * 0.7), size: size * (0.6 + Math.random() * 0.8), size1: size1 ?? size * 0.3, color: c, gravity, shape, drag, alpha });
    }
  }
  puff(pos, color = 0xeef3ff, n = 6, size = 0.6, life = 0.8) {
    for (let i = 0; i < n; i++) this.soft.spawn({ x: pos.x + (Math.random() - 0.5) * 0.3, y: pos.y + (Math.random() - 0.5) * 0.3, z: pos.z + (Math.random() - 0.5) * 0.3, vx: (Math.random() - 0.5) * 2, vy: Math.random() * 1.5, vz: (Math.random() - 0.5) * 2, life: life * (0.7 + Math.random() * 0.6), size: size * 0.5, size1: size * (1.2 + Math.random()), color, shape: SHAPE.SMOKE, alpha: 0.7, drag: 2 });
  }
  smoke(pos, color = 0x9aa3b5, size = 1.2) {
    this.soft.spawn({ x: pos.x + (Math.random() - 0.5) * 0.3, y: pos.y, z: pos.z + (Math.random() - 0.5) * 0.3, vx: 0.4 + Math.random() * 0.3, vy: 1 + Math.random() * 0.5, vz: (Math.random() - 0.5) * 0.3, life: 4, size: size * 0.6, size1: size * 3, color, shape: SHAPE.SMOKE, alpha: 0.35, floor: false, fadeIn: 0.15 });
  }
  sparkle(pos, color = 0xffe08a, n = 6, speed = 3, size = 0.25) {
    this.burst(pos, { count: n, color, speed, size, life: 0.5, gravity: 2, shape: SHAPE.SPARK, glow: true });
  }
  impact(pos, normal, kind = 'snow') {
    const dir = normal ? { x: normal.x * 1.2, y: normal.y * 1.2 + 0.3, z: normal.z * 1.2 } : null;
    if (kind === 'snow') this.burst(pos, { count: 7, color: 0xf2f6ff, speed: 3.5, size: 0.12, life: 0.5, dir, spread: 0.7 });
    else if (kind === 'wood') this.burst(pos, { count: 6, color: 0x8a5a30, speed: 4, size: 0.08, life: 0.5, dir, spread: 0.7 });
    else this.burst(pos, { count: 6, color: 0xb0b6c4, speed: 4, size: 0.08, life: 0.4, dir, spread: 0.7 });
    this.glow.spawn({ x: pos.x, y: pos.y, z: pos.z, life: 0.08, size: 0.5, size1: 0.2, color: 0xffd9a0, shape: SHAPE.SPARK, floor: false });
  }

  // ------------------------------------------------------------ explosions
  explosion(pos, radius = 4, { confetti = true, color = 0xffa040 } = {}) {
    const p = pos;
    this.glow.spawn({ x: p.x, y: p.y, z: p.z, life: 0.25, size: radius * 2.6, size1: radius * 0.8, color, shape: SHAPE.DOT, floor: false });
    this.glow.spawn({ x: p.x, y: p.y, z: p.z, life: 0.15, size: radius * 3.5, size1: radius * 2, color: 0xffffff, shape: SHAPE.SPARK, floor: false });
    this.burst(p, { count: 30, color: 0xffd080, speed: radius * 4, size: 0.35, life: 0.6, gravity: 6, shape: SHAPE.SPARK, glow: true, drag: 1.5 });
    if (confetti) {
      const cols = [0xff2a3a, 0x2aff6a, 0xffd040, 0x4a9aff, 0xffffff, 0xff60d0];
      for (const c of cols) this.burst(p, { count: 7, color: c, speed: radius * 2.6, size: 0.14, size1: 0.12, life: 2.0, gravity: 4, shape: SHAPE.DOT, glow: true, drag: 1.8, up: 1.2 });
    }
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * radius * 0.5;
      this.soft.spawn({ x: p.x + Math.cos(a) * r, y: p.y + Math.random() * 0.5, z: p.z + Math.sin(a) * r, vx: Math.cos(a) * 2, vy: 1.5 + Math.random() * 2, vz: Math.sin(a) * 2, life: 1.8 + Math.random(), size: radius * 0.5, size1: radius * 1.4, color: 0x707888, shape: SHAPE.SMOKE, alpha: 0.6, drag: 1.2, fadeIn: 0.1, floor: false });
    }
    this.burst(p, { count: 16, color: 0xffffff, speed: radius * 2.4, size: 0.2, life: 1.0, gravity: 10 });
    this.ring(p, radius, 0xffc070, 0.35);
    this.flash(p, 0xffa050, 80, 0.3);
    if (p.y < 1.5) this.decal(p.x, p.z, 'scorch', radius * 1.1);
  }
  flash(pos, color, peak, dur) {
    let best = this.lights[0];
    for (const l of this.lights) if (l.life <= 0) { best = l; break; } else if (l.life < best.life) best = l;
    best.L.position.copy(pos); best.L.position.y += 0.6;
    best.L.color.setHex(color);
    best.life = dur; best.max = dur; best.peak = peak;
  }

  // ------------------------------------------------------------ tracers
  tracer(from, to, color = 0xfff0c0, width = 0.035, life = 0.07) {
    const t = this.tracers.find((q) => q.life <= 0) || this.tracers[0];
    const len = from.distanceTo(to);
    t.m.position.copy(from);
    t.m.lookAt(to);
    t.m.scale.set(width, width, len);
    t.m.material.color.setHex(color);
    t.m.material.opacity = 1;
    t.m.visible = true;
    t.life = life; t.max = life;
  }

  // ------------------------------------------------------------ wall marks
  // pos: the hit point, normal: the surface normal {x,y,z}, kind: hole | snow | frost
  bulletMark(pos, normal, kind = 'hole') {
    const pool = this.marks[kind] || this.marks.hole;
    const nv = this._mv.set(normal.x, normal.y, normal.z);
    if (nv.lengthSq() < 0.5) return;
    nv.normalize();
    this._mq.setFromUnitVectors(this._mz, nv);
    this._mq2.setFromAxisAngle(this._mz, Math.random() * Math.PI * 2);
    this._mq.multiply(this._mq2);
    const s = (kind === 'hole' ? 0.16 : kind === 'snow' ? 0.34 : 0.3) * (0.8 + Math.random() * 0.45);
    // a little proud of the surface, and a hair more for each newer mark so overlaps don't fight
    const off = 0.008 + pool.next * 0.00002;
    this._mm.compose(this._ms.set(pos.x + nv.x * off, pos.y + nv.y * off, pos.z + nv.z * off), this._mq, this._mv.set(s, s, s));
    pool.m.setMatrixAt(pool.next, this._mm);
    pool.next = (pool.next + 1) % pool.n;
    pool.m.count = Math.min(pool.n, Math.max(pool.m.count, pool.next === 0 ? pool.n : pool.next));
    pool.m.instanceMatrix.needsUpdate = true;
  }

  // A shot from o along d (normalised) stopped against the scenery's collider t metres
  // away: mark the drawn surface there, whatever it is. Snow just swallows the shot.
  markShot(o, d, t, kind = 'hole') {
    const S = this.game.surfaces;
    if (!S) return;
    const h = S.hit(o, d, Math.max(0, t - 0.75), t + 0.4);
    if (!h) return;
    const map = h.mesh.material.map;
    if (map && map === TX.snow) return;
    this.bulletMark(h.point, h.normal, kind);
  }

  // ------------------------------------------------------------ ground decals
  decal(x, z, kind = 'splat', size = 1) {
    if (this.decals.length >= 70) { const d = this.decals.shift(); this.scene.remove(d.m); }
    const m = new THREE.Mesh(this.decalGeo, kind === 'splat' ? this.decalMats.splat : this.decalMats.scorch.clone());
    m.position.set(x, 0.025 + this.decals.length * 0.0004, z);
    m.rotation.y = Math.random() * Math.PI * 2;
    m.scale.setScalar(size);
    m.receiveShadow = true;
    this.scene.add(m);
    this.decals.push({ m, life: kind === 'scorch' ? 14 : 10 });
  }

  // ------------------------------------------------------------ rings
  ring(pos, radius, color = 0xffffff, life = 0.4, { grow = true, telegraph = false, opacity = 0.9 } = {}) {
    const m = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ map: TX.ring, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity }));
    m.position.set(pos.x, (pos.y < 0.5 ? 0.05 : pos.y), pos.z);
    m.scale.setScalar(grow ? 0.1 : radius);
    this.scene.add(m);
    const r = { m, life, max: life, radius, grow, telegraph, opacity };
    this.rings.push(r);
    return r;
  }

  // ------------------------------------------------------------ gibs: shatter a model into flying pieces
  shatter(group, force = 6, origin = null) {
    group.updateMatrixWorld(true);
    const list = [];
    group.traverse((o) => { if (o.isMesh && o.visible && !o.userData.shadowOnly && !o.userData.overlay) list.push(o); });
    const c = new THREE.Vector3();
    group.getWorldPosition(c);
    for (const o of list) {
      const m = new THREE.Mesh(o.geometry, o.material);
      o.matrixWorld.decompose(m.position, m.quaternion, m.scale);
      m.castShadow = true;
      this.scene.add(m);
      const d = m.position.clone().sub(origin || c);
      d.y = Math.abs(d.y) + 0.5;
      d.normalize().multiplyScalar(force * (0.5 + Math.random()));
      d.y += 2 + Math.random() * 3;
      this.gibs.push({ m, v: d, av: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(12), life: 2.2 + Math.random(), s0: m.scale.clone(), r: 0.15 * m.scale.y });
    }
    while (this.gibs.length > 260) { const g = this.gibs.shift(); this.scene.remove(g.m); }
  }

  // ------------------------------------------------------------ floating damage numbers
  number(pos, value, kind = 'normal') {
    if (!this.numLayer) return;
    let n = this.nums.find((q) => q.life <= 0);
    if (!n) {
      if (this.nums.length >= 40) n = this.nums[0];
      else { const el = document.createElement('div'); el.className = 'dmg'; this.numLayer.appendChild(el); n = { el }; this.nums.push(n); }
    }
    n.el.textContent = typeof value === 'number' ? Math.round(value) : value;
    n.el.className = 'dmg ' + kind;
    n.pos = pos.clone(); n.pos.x += (Math.random() - 0.5) * 0.4;
    n.vy = 1.6; n.life = kind === 'cookie' ? 1.1 : 0.8; n.max = n.life;
    n.el.style.display = 'block';
  }

  update(dt, camera, w, h) {
    this.soft.update(dt);
    this.glow.update(dt);
    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      t.m.material.opacity = Math.max(0, t.life / t.max);
      if (t.life <= 0) t.m.visible = false;
    }
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i];
      d.life -= dt;
      const shared = d.m.material === this.decalMats.splat;
      if (d.life < 2) { if (shared) d.m.scale.multiplyScalar(1 - dt * 0.8); else d.m.material.opacity = Math.max(0, d.life / 2); }
      if (d.life <= 0) { this.scene.remove(d.m); if (!shared) d.m.material.dispose(); this.decals.splice(i, 1); }
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      const t = 1 - r.life / r.max;
      if (r.grow) r.m.scale.setScalar(Math.max(0.1, r.radius * (0.2 + 0.8 * Math.sqrt(t))));
      r.m.material.opacity = r.telegraph ? r.opacity * (0.5 + 0.5 * Math.sin(t * 40)) : r.opacity * (1 - t);
      if (r.life <= 0) { this.scene.remove(r.m); r.m.material.dispose(); this.rings.splice(i, 1); }
    }
    for (let i = this.gibs.length - 1; i >= 0; i--) {
      const g = this.gibs[i];
      g.life -= dt;
      g.v.y -= 18 * dt;
      g.m.position.addScaledVector(g.v, dt);
      g.m.rotation.x += g.av.x * dt; g.m.rotation.y += g.av.y * dt; g.m.rotation.z += g.av.z * dt;
      if (g.m.position.y < g.r) {
        g.m.position.y = g.r;
        g.v.y *= -0.35; g.v.x *= 0.6; g.v.z *= 0.6; g.av.multiplyScalar(0.6);
      }
      if (g.life < 0.5) g.m.scale.copy(g.s0).multiplyScalar(Math.max(0.01, g.life / 0.5));
      if (g.life <= 0) { this.scene.remove(g.m); this.gibs.splice(i, 1); }
    }
    for (const l of this.lights) {
      if (l.life <= 0) { l.L.intensity = 0; continue; }
      l.life -= dt;
      l.L.intensity = l.peak * Math.max(0, l.life / l.max);
    }
    for (const n of this.nums) {
      if (n.life <= 0) continue;
      n.life -= dt;
      n.pos.y += n.vy * dt; n.vy *= 0.94;
      this.v.copy(n.pos).project(camera);
      if (n.life <= 0 || this.v.z > 1) { n.el.style.display = 'none'; n.life = 0; continue; }
      const x = (this.v.x * 0.5 + 0.5) * w, y = (-this.v.y * 0.5 + 0.5) * h;
      const t = n.life / n.max;
      n.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${0.8 + Math.min(1, (1 - t) * 6) * 0.4})`;
      n.el.style.opacity = Math.min(1, t * 2.5);
    }
  }

  clear() {
    for (const g of this.gibs) this.scene.remove(g.m);
    this.gibs = [];
    for (const d of this.decals) this.scene.remove(d.m);
    this.decals = [];
    for (const k in this.marks) { this.marks[k].m.count = 0; this.marks[k].next = 0; }
    for (const r of this.rings) { this.scene.remove(r.m); r.m.material.dispose(); }
    this.rings = [];
    this.soft.p.length = 0; this.glow.p.length = 0;
    for (const n of this.nums) { n.life = 0; n.el.style.display = 'none'; }
  }
}

// Snowfall around the camera, animated entirely in the vertex shader.
export class Snowfall {
  constructor(scene, count = 5000, box = 60) {
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(count * 3), r = new Float32Array(count);
    for (let i = 0; i < count; i++) { p[i * 3] = Math.random() * box; p[i * 3 + 1] = Math.random() * 30; p[i * 3 + 2] = Math.random() * box; r[i] = Math.random(); }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('rnd', new THREE.BufferAttribute(r, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 }, cam: { value: new THREE.Vector3() }, box: { value: box }, map: { value: TX.flake }, scale: { value: 500 }, wind: { value: new THREE.Vector2(0.8, 0.3) }, roofs: { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector4(1e5, 1e5, 1e5, 1e5)) } },
      vertexShader: /* glsl */`
        attribute float rnd; uniform float time; uniform vec3 cam; uniform float box; uniform float scale; uniform vec2 wind; uniform vec4 roofs[6];
        varying float vA;
        void main() {
          vec3 p = position;
          float fall = 1.2 + rnd * 1.4;
          p.y = mod(p.y - time * fall, 30.0);
          p.x += time * wind.x + sin(time * (0.6 + rnd) + rnd * 20.0) * 0.6;
          p.z += time * wind.y + cos(time * (0.5 + rnd) + rnd * 13.0) * 0.6;
          p.x = mod(p.x - cam.x + box * 0.5, box) + cam.x - box * 0.5;
          p.z = mod(p.z - cam.z + box * 0.5, box) + cam.z - box * 0.5;
          p.y += cam.y - 8.0;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = (0.05 + rnd * 0.07) * scale / max(0.1, -mv.z);
          vA = smoothstep(box * 0.5, box * 0.3, length(mv.xyz)) * (0.6 + rnd * 0.4);
          // no snow under a roof
          for (int i = 0; i < 6; i++) { vec4 r = roofs[i]; if (p.x > r.x && p.x < r.y && p.z > r.z && p.z < r.w) vA = 0.0; }
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D map; varying float vA;
        void main() { vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(1.0, 1.0, 1.0, t.a * vA); }`,
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  // indoor areas as [minX, maxX, minZ, maxZ]
  setRoofs(rects) { rects.slice(0, 6).forEach((r, i) => this.mat.uniforms.roofs.value[i].set(...r)); }
  update(dt, cam) { this.mat.uniforms.time.value += dt; this.mat.uniforms.cam.value.copy(cam); }
}
