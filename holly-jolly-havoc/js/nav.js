// Grid flow field: Dijkstra outwards from every living player's cell, so each enemy
// can follow the gradient to the nearest player around obstacles without
// per-enemy pathfinding.

const SQ2 = Math.SQRT2;

export class Nav {
  // carve: open a path through barricaded windows (off for bosses, who don't fit)
  // bounds: the rectangle the grid covers ({ minX, maxX, minZ, maxZ })
  constructor(world, bounds, cell = 1, { carve = true } = {}) {
    this.cell = cell; this.carve = carve;
    this.x0 = bounds.minX; this.z0 = bounds.minZ;
    this.nx = Math.round((bounds.maxX - bounds.minX) / cell); this.nz = Math.round((bounds.maxZ - bounds.minZ) / cell);
    const N = this.nx * this.nz;
    this.blocked = new Uint8Array(N);
    // window corridors are one-way: wid is the window (index + 1) a cell belongs to,
    // wside which side of the wall it's on (-1 outside, +1 inside). The horde climbs in, never back out.
    this.wid = new Int16Array(N);
    this.wside = new Int8Array(N);
    this.dist = new Float32Array(N).fill(Infinity);
    this.heap = new Int32Array(N * 8);
    this.hd = new Float32Array(N * 8);
    this.world = world;
    this.refresh(-Infinity, Infinity, -Infinity, Infinity);
    this.key = '';
    this.timer = 0;
  }
  // recompute which cells are blocked inside a rectangle (a door opened)
  refresh(minX, maxX, minZ, maxZ) {
    const { nx, nz, x0, z0, cell, world } = this;
    const pad = 0.55;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell;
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
      if (i === 0 || j === 0 || i === nx - 1 || j === nz - 1) bl = 1;
      this.blocked[j * nx + i] = bl;
    }
    // the gap of a window is narrower than the padding, so carve a corridor through it
    (world.windows || []).forEach((w, wi) => {
      if (!w || !this.carve) return;
      // every cell whose centre is inside the opening (so the corridor lines up with the
      // gap whether the window sits on a cell edge or a cell centre), 2 m either side
      const ci = Math.floor((w.c.x - x0) / cell), cj = Math.floor((w.c.z - z0) / cell);
      for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) {
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
        const cx = x0 + (i + 0.5) * cell - w.c.x, cz = z0 + (j + 0.5) * cell - w.c.z;
        const along = cx * w.t[0] + cz * w.t[1], side = cx * w.n[0] + cz * w.n[1];
        if (Math.abs(along) > 0.55 || Math.abs(side) > 2) continue;
        const k = j * nx + i;
        this.blocked[k] = 0;
        this.wid[k] = wi + 1;
        this.wside[k] = side > 0 ? 1 : -1;
      }
    });
    this.key = '';
  }
  cellOf(x, z) {
    const i = Math.floor((x - this.x0) / this.cell), j = Math.floor((z - this.z0) / this.cell);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -1;
    return j * this.nx + i;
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
    const n = this.nx, nz = this.nz, dist = this.dist, bl = this.blocked;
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
      const ci = Math.floor((p.x - this.x0) / this.cell), cj = Math.floor((p.z - this.z0) / this.cell);
      let seeded = false;
      for (let r = 0; r <= 3 && !seeded; r++) {
        for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const i = ci + di, j = cj + dj;
          if (i < 0 || j < 0 || i >= n || j >= nz) continue;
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
        if (ii < 0 || jj < 0 || ii >= n || jj >= nz) continue;
        const kk = jj * n + ii;
        if (bl[kk]) continue;
        if (di && dj && (bl[j * n + ii] || bl[jj * n + i])) continue; // no corner cutting
        if (this.outward(kk, k)) continue;
        const nd = d0 + (di && dj ? SQ2 : 1);
        if (nd < dist[kk]) { dist[kk] = nd; push(kk, nd); }
      }
    }
  }
  // Writes a unit XZ direction into out; returns false if no path.
  dirAt(x, z, out) {
    const n = this.nx, nz = this.nz, c = this.cellOf(x, z);
    if (c < 0) return false;
    const i = c % n, j = (c / n) | 0;
    let best = this.dist[c], bi = -1, bj = -1;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= n || jj >= nz) continue;
      const kk = jj * n + ii;
      if (this.blocked[kk]) continue;
      if (di && dj && (this.blocked[j * n + ii] || this.blocked[jj * n + i])) continue;
      if (this.outward(c, kk)) continue;
      const d = this.dist[kk] + (di && dj ? 0.01 : 0);
      if (d < best) { best = d; bi = ii; bj = jj; }
    }
    if (bi < 0) return false;
    const tx = this.x0 + (bi + 0.5) * this.cell, tz = this.z0 + (bj + 0.5) * this.cell;
    const dx = tx - x, dz = tz - z, L = Math.hypot(dx, dz) || 1;
    out.x = dx / L; out.z = dz / L;
    return true;
  }
  // stepping from cell a to cell b climbs back out through a window
  outward(a, b) { const w = this.wid[a]; return w !== 0 && w === this.wid[b] && this.wside[a] > this.wside[b]; }
  distAt(x, z) { const c = this.cellOf(x, z); return c < 0 ? Infinity : this.dist[c]; }
  // Walkable straight line between two points (sampled every half cell).
  los(ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
    const steps = Math.ceil(L / (this.cell * 0.5));
    for (let s = 1; s < steps; s++) {
      const t = s / steps, c = this.cellOf(ax + dx * t, az + dz * t);
      // a window isn't a clear line: go by the flow field there, which knows they're one-way
      if (c < 0 || this.blocked[c] || this.wid[c]) return false;
    }
    return true;
  }
}
