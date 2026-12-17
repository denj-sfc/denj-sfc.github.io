// Draw-call reduction: bake many small meshes that share a material into one geometry.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function prep(geo, matrix) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (!g.attributes.normal) g.computeVertexNormals();
  g.morphAttributes = {};
  g.clearGroups();
  g.applyMatrix4(matrix);
  return g;
}

function bucketKey(m) { return m.material.uuid + (m.castShadow ? 'c' : '') + (m.receiveShadow ? 'r' : ''); }

// a material whose shadow depends on its texture (cut-outs) casts as a whole mesh,
// so its casting and non-casting parts must stay apart
const ownShadow = (mt) => mt.alphaTest > 0 || !!mt.alphaMap;
// for the world merge: casting and non-casting parts share a mesh, which remembers
// which vertex ranges cast (see buildShadowProxy)
function worldKey(m) { return m.material.uuid + (m.receiveShadow ? 'r' : '') + (ownShadow(m.material) || m.customDepthMaterial ? (m.castShadow ? 'c' : '') : ''); }

function build(list, matrixOf) {
  const geos = list.map((m) => prep(m.geometry, matrixOf(m)));
  const merged = mergeGeometries(geos, false);
  if (!merged) { for (const g of geos) g.dispose(); return null; }
  // vertex ranges that came from meshes casting shadows
  const castRanges = [];
  let at = 0;
  geos.forEach((g, i) => {
    const n = g.attributes.position.count;
    if (list[i].castShadow) { const last = castRanges[castRanges.length - 1]; if (last && last[0] + last[1] === at) last[1] += n; else castRanges.push([at, n]); }
    at += n;
  });
  for (const g of geos) g.dispose();
  merged.computeBoundingSphere();
  const out = new THREE.Mesh(merged, list[0].material);
  out.castShadow = castRanges.length > 0; out.receiveShadow = list[0].receiveShadow;
  out.userData.castRanges = castRanges;
  out.renderOrder = list[0].renderOrder;
  return out;
}

// A mesh with a material per group (a log with bark round its side and cut wood on its
// ends) is split into one mesh per group, so each part can join its material's merge
// instead of costing a draw per group in every pass.
function splitByGroup(o) {
  const src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
  const parts = [];
  for (const gr of src.groups) {
    const mt = o.material[gr.materialIndex];
    if (!mt || gr.count <= 0) continue;
    const g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(src.attributes)) {
      const n = a.itemSize, end = Math.min(a.count, gr.start + gr.count);
      g.setAttribute(k, new THREE.BufferAttribute(a.array.slice(gr.start * n, end * n), n, a.normalized));
    }
    const m = new THREE.Mesh(g, mt);
    m.position.copy(o.position); m.quaternion.copy(o.quaternion); m.scale.copy(o.scale);
    m.castShadow = o.castShadow; m.receiveShadow = o.receiveShadow; m.renderOrder = o.renderOrder;
    parts.push(m);
  }
  if (src !== o.geometry) src.dispose();
  return parts;
}

// Flatten every static mesh below root into world-space merged meshes (one per material).
export function mergeWorld(root, isDynamic = () => false) {
  const multi = [];
  const find = (o) => {
    if (isDynamic(o) || o.userData.dynamic || !o.visible) return;
    if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && o.children.length === 0 && Array.isArray(o.material) && o.geometry.groups.length) multi.push(o);
    for (const c of o.children) find(c);
  };
  for (const c of root.children) find(c);
  for (const o of multi) { const p = o.parent; for (const m of splitByGroup(o)) p.add(m); p.remove(o); }
  root.updateMatrixWorld(true);
  const buckets = new Map();
  const visit = (o) => {
    // hidden things (e.g. the mittens on wall-buy guns) stay as they are: merged, they'd be drawn
    if (isDynamic(o) || o.userData.dynamic || !o.visible) return;
    if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && o.children.length === 0 && !Array.isArray(o.material)) {
      const k = worldKey(o);
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(o);
      return;
    }
    for (const c of [...o.children]) visit(c);
  };
  for (const c of [...root.children]) visit(c);
  let before = 0, after = 0;
  const merged = [];
  for (const list of buckets.values()) {
    before += list.length;
    if (list.length < 2) { after += list.length; continue; }
    const m = build(list, (x) => x.matrixWorld);
    if (!m) { after += list.length; continue; }
    for (const x of list) x.parent.remove(x);
    root.add(m);
    merged.push(m);
    after++;
  }
  // drop groups that are now empty
  const prune = (o) => { for (const c of [...o.children]) { prune(c); if ((c.type === 'Group' || c.type === 'Object3D') && c.children.length === 0 && !c.userData.dynamic) o.remove(c); } };
  prune(root);
  return { before, after, merged };
}

// Shadow proxy: the merged scenery is drawn into the shadow map as a few
// position-only meshes cut into square chunks (so the shadow camera can skip the
// ones outside its box), instead of one draw per material. The scenery itself
// stops casting. The proxies stay hidden except while the shadow map is drawn
// (see Game.render), so they never cost anything in the main view.
export function buildShadowProxy(group, meshes, cell = 24) {
  const chunks = new Map();
  let taken = 0;
  for (const m of meshes) {
    const mt = m.material;
    if (!m.castShadow || mt.alphaTest > 0 || mt.alphaMap || m.customDepthMaterial) continue;
    // which faces the shadow pass draws: three renders the back faces of one-sided materials
    const side = shadowSideOf(mt);
    const pos = m.geometry.attributes.position, a = pos.array, n = pos.count;
    // only the parts that came from casting meshes (see build)
    for (const [r0, rn] of m.userData.castRanges || [[0, n]]) for (let i = r0; i + 2 < r0 + rn; i += 3) {
      const o = i * 3;
      const cx = (a[o] + a[o + 3] + a[o + 6]) / 3, cz = (a[o + 2] + a[o + 5] + a[o + 8]) / 3;
      const key = side + ':' + Math.floor(cx / cell) + ':' + Math.floor(cz / cell);
      let c = chunks.get(key);
      if (!c) chunks.set(key, (c = { side, v: [] }));
      for (let k = 0; k < 9; k++) c.v.push(a[o + k]);
    }
    m.castShadow = false;
    taken++;
  }
  for (const c of chunks.values()) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(c.v, 3));
    g.computeBoundingSphere();
    const p = new THREE.Mesh(g, proxyMat(c.side));
    p.castShadow = true; p.receiveShadow = false;
    p.matrixAutoUpdate = false;
    group.add(p);
  }
  return { group, meshes: taken, chunks: chunks.size };
}

// Merge sibling meshes (in their parent's space) into one geometry, part after part.
// counts[i] is how many vertices part i added, for drawRange.
export function mergeParts(meshes) {
  const geos = meshes.map((m) => { m.updateMatrix(); const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(); g.applyMatrix4(m.matrix); return g; });
  const counts = geos.map((g) => g.attributes.position.count);
  const geometry = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  return { geometry, counts };
}

// The group shadow proxies live in: hidden except while the shadow map is drawn.
export function shadowGroup() {
  const group = new THREE.Group();
  group.name = 'shadowProxy';
  group.visible = false;
  group.userData.dynamic = true;
  return group;
}

// only ever drawn by the shadow pass, which goes by shadowSide
const proxyMats = {};
function proxyMat(side) { return proxyMats[side] || (proxyMats[side] = new THREE.MeshBasicMaterial({ shadowSide: side, colorWrite: false })); }
const shadowSideOf = (mt) => mt.shadowSide ?? (mt.side === THREE.DoubleSide ? THREE.DoubleSide : mt.side === THREE.BackSide ? THREE.FrontSide : THREE.BackSide);

// One shadow-only mesh standing in for a set of small moving parts (window boards,
// a door and its trim) while they're at rest. counts[i] is how many vertices part i
// added, in order, so a drawRange can leave the last few out.
export function partsProxy(group, meshes) {
  const v = [], counts = [], tmp = new THREE.Vector3();
  let side = THREE.BackSide;
  for (const m of meshes) {
    m.updateWorldMatrix(true, false);
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
    const a = g.attributes.position;
    for (let i = 0; i < a.count; i++) { tmp.fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld); v.push(tmp.x, tmp.y, tmp.z); }
    if (g !== m.geometry) g.dispose();
    counts.push(a.count);
    const mt = Array.isArray(m.material) ? m.material[0] : m.material;
    if (shadowSideOf(mt) === THREE.DoubleSide) side = THREE.DoubleSide;
    m.castShadow = false;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  geo.computeBoundingSphere();
  const p = new THREE.Mesh(geo, proxyMat(side));
  p.castShadow = true; p.matrixAutoUpdate = false;
  group.add(p);
  return { mesh: p, counts, parts: meshes };
}

// The layer shadow-only stand-ins live on: the moon's shadow camera sees it, the
// player's camera doesn't, so they cost nothing in the main view.
export const SHADOW_LAYER = 7;

// Moving models (enemies): under every pivot, the meshes that cast shadows are drawn
// into the shadow map as one position-only mesh instead of one draw each. It moves
// with the pivot, so the shadow is unchanged. Meshes in `keep` (parts that animate or
// hide on their own) cast for themselves.
export function pivotShadows(root, keep = new Set()) {
  const nodes = [];
  root.traverse((o) => nodes.push(o));
  const tmp = new THREE.Vector3();
  for (const node of nodes) {
    const bySide = new Map();
    for (const c of node.children) {
      if (!c.isMesh || c.isInstancedMesh || !c.castShadow || !c.visible || keep.has(c) || c.userData.shadowOnly || Array.isArray(c.material)) continue;
      const mt = c.material;
      if (mt.alphaTest > 0 || mt.alphaMap || c.customDepthMaterial) continue;
      const side = shadowSideOf(mt);
      if (!bySide.has(side)) bySide.set(side, []);
      bySide.get(side).push(c);
    }
    for (const [side, list] of bySide) {
      if (list.length < 2) continue;
      const v = [];
      for (const c of list) {
        c.updateMatrix();
        const g = c.geometry.index ? c.geometry.toNonIndexed() : c.geometry, a = g.attributes.position;
        for (let i = 0; i < a.count; i++) { tmp.fromBufferAttribute(a, i).applyMatrix4(c.matrix); v.push(tmp.x, tmp.y, tmp.z); }
        if (g !== c.geometry) g.dispose();
        c.castShadow = false;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      geo.computeBoundingSphere();
      const p = new THREE.Mesh(geo, proxyMat(side));
      p.castShadow = true; p.receiveShadow = false;
      p.layers.set(SHADOW_LAYER);
      p.userData.shadowOnly = true;
      node.add(p);
    }
  }
}

// Merge the direct mesh children of every node under root (keeps pivots animatable).
export function mergeChildren(root, keep = new Set()) {
  const nodes = [];
  root.traverse((o) => nodes.push(o));
  for (const node of nodes) {
    const buckets = new Map();
    for (const c of node.children) {
      if (!c.isMesh || c.isInstancedMesh || c.children.length || keep.has(c) || Array.isArray(c.material)) continue;
      const k = bucketKey(c);
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(c);
    }
    for (const list of buckets.values()) {
      if (list.length < 2) continue;
      for (const c of list) c.updateMatrix();
      const m = build(list, (x) => x.matrix);
      if (!m) continue;
      for (const c of list) node.remove(c);
      node.add(m);
    }
  }
}

// Bake everything below root (however deeply nested) into one mesh per material, in
// root's own space: for things that move as a whole (a carousel, a toy train car) and
// so can't join the world merge. Meshes in `keep` (and their subtrees) stay as they are.
export function flattenGroup(root, keep = new Set()) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), buckets = new Map(), rel = new THREE.Matrix4();
  root.traverse((o) => {
    if (o === root || !o.isMesh || o.isInstancedMesh || Array.isArray(o.material)) return;
    for (let p = o; p && p !== root; p = p.parent) if (keep.has(p) || p.userData.dynamic) return;
    const k = bucketKey(o);
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(o);
  });
  for (const list of buckets.values()) {
    const m = build(list, (x) => rel.multiplyMatrices(inv, x.matrixWorld));
    if (!m) continue;
    for (const x of list) x.parent.remove(x);
    root.add(m);
  }
  const prune = (o) => { for (const c of [...o.children]) { prune(c); if ((c.type === 'Group' || c.type === 'Object3D') && c.children.length === 0) o.remove(c); } };
  prune(root);
  return root;
}
