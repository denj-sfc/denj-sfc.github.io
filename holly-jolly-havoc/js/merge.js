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

function build(list, matrixOf) {
  const geos = list.map((m) => prep(m.geometry, matrixOf(m)));
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  if (!merged) return null;
  merged.computeBoundingSphere();
  const out = new THREE.Mesh(merged, list[0].material);
  out.castShadow = list[0].castShadow; out.receiveShadow = list[0].receiveShadow;
  out.renderOrder = list[0].renderOrder;
  return out;
}

// Flatten every static mesh below root into world-space merged meshes (one per material).
export function mergeWorld(root, isDynamic = () => false) {
  root.updateMatrixWorld(true);
  const buckets = new Map();
  const visit = (o) => {
    // hidden things (e.g. the mittens on wall-buy guns) stay as they are: merged, they'd be drawn
    if (isDynamic(o) || o.userData.dynamic || !o.visible) return;
    if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && o.children.length === 0 && !Array.isArray(o.material)) {
      const k = bucketKey(o);
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(o);
      return;
    }
    for (const c of [...o.children]) visit(c);
  };
  for (const c of [...root.children]) visit(c);
  let before = 0, after = 0;
  for (const list of buckets.values()) {
    before += list.length;
    if (list.length < 2) { after += list.length; continue; }
    const m = build(list, (x) => x.matrixWorld);
    if (!m) { after += list.length; continue; }
    for (const x of list) x.parent.remove(x);
    root.add(m);
    after++;
  }
  // drop groups that are now empty
  const prune = (o) => { for (const c of [...o.children]) { prune(c); if ((c.type === 'Group' || c.type === 'Object3D') && c.children.length === 0 && !c.userData.dynamic) o.remove(c); } };
  prune(root);
  return { before, after };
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
