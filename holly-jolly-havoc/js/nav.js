// Grid flow field: Dijkstra outwards from every living player's cell, so each enemy
// can follow the gradient to the nearest player around obstacles without
// per-enemy pathfinding.

const SQ2 = Math.SQRT2;

export class Nav {
  // carve: open a path through barricaded windows (off for bosses, who don't fit)
  constructor(world, half = 52, cell = 1, { carve = true } = {}) {
    this.half = half; this.cell = cell; this.carve = carve;
    this.n = Math.round((half * 2) / cell);
    const n = this.n;
    this.blocked = new Uint8Array(n * n);
    this.dist = new Float32Array(n * n).fill(Infinity);
    this.heap = new Int32Array(n * n * 8);
    this.hd = new Float32Array(n * n * 8);
    this.world = world;
    this.refresh(-Infinity, Infinity, -Infinity, Infinity);
    this.key = '';
    this.timer = 0;
  }
  // recompute which cells are blocked inside a rectangle (a door opened)
  refresh(minX, maxX, minZ, maxZ) {
    const { n, half, cell, world } = this;
    const pad = 0.55;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = -half + (i + 0.5) * cell, z = -half + (j + 0.5) * cell;
      if (x < minX - 1 || x > maxX + 1 || z < minZ - 1 || z > maxZ + 1) continue;
      let bl = 0;
      for (const b of world.boxes) {
        // windows stay open on the grid: the horde paths to them and tears the boards off
        if (b.playerOnly || b.off || b.win || b.ceiling || b.noNav || b.minY > 1.0) continue;
        if (x > b.minX - pad && x < b.maxX + pad && z > b.minZ - pad && z < b.maxZ + pad) { bl = 1; break; }
      }
      if (!bl) for (const c of world.cyls) {
        if (c.minY > 1.0) continue;
        const dx = x - c.x, dz = z - c.z;
        if (dx * dx + dz * dz < (c.r + pad) * (c.r + pad)) { bl = 1; break; }
      }
      if (i === 0 || j === 0 || i === n - 1 || j === n - 1) bl = 1;
      this.blocked[j * n + i] = bl;
    }
    // the gap of a window is narrower than the padding, so carve a corridor through it
    for (const w of this.carve ? world.windows || [] : []) {
      if (!w) continue;
      for (let a = -0.5; a <= 0.5; a += 1) for (let b = -1.5; b <= 1.5; b += 1) {
        const k = this.cellOf(w.c.x + w.t[0] * a + w.n[0] * b, w.c.z + w.t[1] * a + w.n[1] * b);
        if (k >= 0) this.blocked[k] = 0;
      }
    }
    this.key = '';
  }
  cellOf(x, z) {
    const i = Math.floor((x + this.half) / this.cell), j = Math.floor((z + this.half) / this.cell);
    if (i < 0 || j < 0 || i >= this.n || j >= this.n) return -1;
    return j * this.n + i;
  }
  // pts: [{x, z}, ...] targets to path towards
  update(dt, pts) {
    this.timer -= dt;
    const key = pts.map((p) => this.cellOf(p.x, p.z)).join(',');
    if (key === this.key && this.timer > 0) return;
    this.key = key; this.timer = 0.4;
    this.compute(pts);
  }
  compute(pts) {
    const n = this.n, dist = this.dist, bl = this.blocked;
    dist.fill(Infinity);
    let size = 0;
    const heap = this.heap, hd = this.hd;
    const push = (idx, d) => {
      let k = size++;
      heap[k] = idx; hd[k] = d;
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (hd[p] <= hd[k]) break;
        const ti = heap[p], td = hd[p]; heap[p] = heap[k]; hd[p] = hd[k]; heap[k] = ti; hd[k] = td; k = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      size--;
      heap[0] = heap[size]; hd[0] = hd[size];
      let k = 0;
      for (;;) {
        const l = k * 2 + 1, r = l + 1;
        let m = k;
        if (l < size && hd[l] < hd[m]) m = l;
        if (r < size && hd[r] < hd[m]) m = r;
        if (m === k) break;
        const ti = heap[m], td = hd[m]; heap[m] = heap[k]; hd[m] = hd[k]; heap[k] = ti; hd[k] = td; k = m;
      }
      return top;
    };
    // Seed: each target's cell, or nearby free cells if it stands on/next to an obstacle.
    for (const p of pts) {
      const ci = Math.floor((p.x + this.half) / this.cell), cj = Math.floor((p.z + this.half) / this.cell);
      let seeded = false;
      for (let r = 0; r <= 3 && !seeded; r++) {
        for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const i = ci + di, j = cj + dj;
          if (i < 0 || j < 0 || i >= n || j >= n) continue;
          const k = j * n + i;
          if (bl[k] || dist[k] <= r) continue;
          dist[k] = r; push(k, r); seeded = true;
        }
      }
    }
    while (size > 0) {
      const d0 = hd[0];
      const k = pop();
      if (d0 > dist[k]) continue;
      const i = k % n, j = (k / n) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
        const kk = jj * n + ii;
        if (bl[kk]) continue;
        if (di && dj && (bl[j * n + ii] || bl[jj * n + i])) continue; // no corner cutting
        const nd = d0 + (di && dj ? SQ2 : 1);
        if (nd < dist[kk]) { dist[kk] = nd; push(kk, nd); }
      }
    }
  }
  // Writes a unit XZ direction into out; returns false if no path.
  dirAt(x, z, out) {
    const n = this.n, c = this.cellOf(x, z);
    if (c < 0) return false;
    const i = c % n, j = (c / n) | 0;
    let best = this.dist[c], bi = -1, bj = -1;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
      const kk = jj * n + ii;
      if (this.blocked[kk]) continue;
      if (di && dj && (this.blocked[j * n + ii] || this.blocked[jj * n + i])) continue;
      const d = this.dist[kk] + (di && dj ? 0.01 : 0);
      if (d < best) { best = d; bi = ii; bj = jj; }
    }
    if (bi < 0) return false;
    const tx = -this.half + (bi + 0.5) * this.cell, tz = -this.half + (bj + 0.5) * this.cell;
    const dx = tx - x, dz = tz - z, L = Math.hypot(dx, dz) || 1;
    out.x = dx / L; out.z = dz / L;
    return true;
  }
  distAt(x, z) { const c = this.cellOf(x, z); return c < 0 ? Infinity : this.dist[c]; }
  // Walkable straight line between two points (sampled every half cell).
  los(ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
    const steps = Math.ceil(L / (this.cell * 0.5));
    for (let s = 1; s < steps; s++) {
      const t = s / steps, c = this.cellOf(ax + dx * t, az + dz * t);
      if (c < 0 || this.blocked[c]) return false;
    }
    return true;
  }
}
