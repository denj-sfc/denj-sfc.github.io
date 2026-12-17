// Where a bullet really lands. Collision uses simple boxes, which can be bigger than
// what's drawn (a crate's box, a chair's box), so marks placed on a collider can end up
// floating or buried. This indexes the static scenery's actual triangles in a coarse
// grid once, after the world is merged, so a shot can find the drawn surface near the
// point its collider trace stopped, by testing only the few triangles around it.
import * as THREE from 'three';

const CELL = 2; // metres, in x and z (each cell is a full-height column)
const _m = new THREE.Matrix4(), _n = new THREE.Vector3();

export class Surfaces {
  // root: the scene, after mergeWorld. skip(mesh) leaves a mesh out.
  constructor(root, skip = () => false) {
    const meshes = [];
    root.updateMatrixWorld(true);
    const visit = (o) => {
      if (!o.visible || o.userData.dynamic || skip(o)) return;
      if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !Array.isArray(o.material)) {
        const mt = o.material;
        // see-through things, effects and cut-out cards (foliage, lettering) don't take marks
        if (!mt.transparent && !mt.isShaderMaterial && !(mt.alphaTest > 0) && mt.visible !== false && mt.colorWrite !== false) meshes.push(o);
      }
      for (const c of o.children) visit(c);
    };
    visit(root);

    // world-space copies of every triangle (positions only)
    let total = 0;
    for (const o of meshes) { const g = o.geometry; total += (g.index ? g.index.count : g.attributes.position.count) / 3 | 0; }
    const P = new Float32Array(total * 9), owner = new Uint16Array(total);
    let t = 0;
    const v = new THREE.Vector3();
    meshes.forEach((o, mi) => {
      const g = o.geometry, pos = g.attributes.position, idx = g.index, n = (idx ? idx.count : pos.count) / 3 | 0;
      const identity = o.matrixWorld.equals(_m.identity());
      for (let i = 0; i < n; i++, t++) {
        for (let k = 0; k < 3; k++) {
          const j = idx ? idx.getX(i * 3 + k) : i * 3 + k;
          v.fromBufferAttribute(pos, j);
          if (!identity) v.applyMatrix4(o.matrixWorld);
          P[t * 9 + k * 3] = v.x; P[t * 9 + k * 3 + 1] = v.y; P[t * 9 + k * 3 + 2] = v.z;
        }
        owner[t] = mi;
      }
    });

    // grid footprint, ignoring the huge ground sheet (the collider's ground plane covers it)
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    const big = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      const b = i * 9;
      const mnx = Math.min(P[b], P[b + 3], P[b + 6]), mxx = Math.max(P[b], P[b + 3], P[b + 6]);
      const mnz = Math.min(P[b + 2], P[b + 5], P[b + 8]), mxz = Math.max(P[b + 2], P[b + 5], P[b + 8]);
      if (mxx - mnx > 120 || mxz - mnz > 120) { big[i] = 1; continue; }
      if (mnx < x0) x0 = mnx; if (mxx > x1) x1 = mxx; if (mnz < z0) z0 = mnz; if (mxz > z1) z1 = mxz;
    }
    this.x0 = Math.floor(x0) - CELL; this.z0 = Math.floor(z0) - CELL;
    this.nx = Math.ceil((x1 - this.x0) / CELL) + 2; this.nz = Math.ceil((z1 - this.z0) / CELL) + 2;
    const cells = this.nx * this.nz;
    // two passes: count per cell, then fill one flat array
    const start = new Uint32Array(cells + 1);
    const range = (i, cb) => {
      const b = i * 9;
      const a0 = Math.max(0, Math.floor((Math.min(P[b], P[b + 3], P[b + 6]) - this.x0) / CELL));
      const a1 = Math.min(this.nx - 1, Math.floor((Math.max(P[b], P[b + 3], P[b + 6]) - this.x0) / CELL));
      const c0 = Math.max(0, Math.floor((Math.min(P[b + 2], P[b + 5], P[b + 8]) - this.z0) / CELL));
      const c1 = Math.min(this.nz - 1, Math.floor((Math.max(P[b + 2], P[b + 5], P[b + 8]) - this.z0) / CELL));
      for (let cz = c0; cz <= c1; cz++) for (let cx = a0; cx <= a1; cx++) cb(cz * this.nx + cx);
    };
    for (let i = 0; i < total; i++) if (!big[i]) range(i, (c) => { start[c + 1]++; });
    for (let c = 0; c < cells; c++) start[c + 1] += start[c];
    const list = new Uint32Array(start[cells]), fill = start.slice(0, cells);
    for (let i = 0; i < total; i++) if (!big[i]) range(i, (c) => { list[fill[c]++] = i; });
    this.P = P; this.owner = owner; this.meshes = meshes; this.start = start; this.list = list;
    this.stamp = new Uint32Array(total); this.st = 0;
    this.tris = total;
  }

  // Nearest drawn surface along origin + dir * t for t in [t0, t1] (dir normalised).
  // Returns { t, point, normal (facing the shooter), mesh } or null.
  hit(o, d, t0, t1) {
    const P = this.P;
    if (++this.st === 0xffffffff) { this.stamp.fill(0); this.st = 1; }
    const st = this.st;
    let best = t1, bi = -1;
    // cells under the segment's footprint (it is short: a metre or so)
    const ax = o.x + d.x * t0, az = o.z + d.z * t0, bx = o.x + d.x * t1, bz = o.z + d.z * t1;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - this.x0) / CELL)), i1 = Math.min(this.nx - 1, Math.floor((Math.max(ax, bx) - this.x0) / CELL));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) - this.z0) / CELL)), j1 = Math.min(this.nz - 1, Math.floor((Math.max(az, bz) - this.z0) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = j * this.nx + i;
      for (let k = this.start[c], e = this.start[c + 1]; k < e; k++) {
        const tri = this.list[k];
        if (this.stamp[tri] === st) continue;
        this.stamp[tri] = st;
        // Möller–Trumbore, both faces
        const b = tri * 9;
        const e1x = P[b + 3] - P[b], e1y = P[b + 4] - P[b + 1], e1z = P[b + 5] - P[b + 2];
        const e2x = P[b + 6] - P[b], e2y = P[b + 7] - P[b + 1], e2z = P[b + 8] - P[b + 2];
        const px = d.y * e2z - d.z * e2y, py = d.z * e2x - d.x * e2z, pz = d.x * e2y - d.y * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (det > -1e-9 && det < 1e-9) continue;
        const inv = 1 / det;
        const sx = o.x - P[b], sy = o.y - P[b + 1], sz = o.z - P[b + 2];
        const u = (sx * px + sy * py + sz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const w = (d.x * qx + d.y * qy + d.z * qz) * inv;
        if (w < 0 || u + w > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (t >= t0 && t < best) { best = t; bi = tri; }
      }
    }
    if (bi < 0) return null;
    const b = bi * 9;
    const e1x = P[b + 3] - P[b], e1y = P[b + 4] - P[b + 1], e1z = P[b + 5] - P[b + 2];
    const e2x = P[b + 6] - P[b], e2y = P[b + 7] - P[b + 1], e2z = P[b + 8] - P[b + 2];
    _n.set(e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x).normalize();
    if (_n.x * d.x + _n.y * d.y + _n.z * d.z > 0) _n.negate();
    return {
      t: best,
      point: new THREE.Vector3(o.x + d.x * best, o.y + d.y * best, o.z + d.z * best),
      normal: { x: _n.x, y: _n.y, z: _n.z },
      mesh: this.meshes[this.owner[bi]],
    };
  }
}
