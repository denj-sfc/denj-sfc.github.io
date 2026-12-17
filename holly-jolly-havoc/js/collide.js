// Lightweight collision + raycasting against axis-aligned boxes and vertical cylinders.
//
// Colliders never move after the world is built (doors and windows only flip
// flags), so every query goes through a coarse static grid instead of scanning
// all ~800 colliders. The grid rebuilds itself if colliders are added later.

const CELL = 4;
const EPS = 0.01;

function grid(world) {
  const nb = world.boxes.length, nc = world.cyls.length;
  let G = world._cgrid;
  if (G && G.nb === nb && G.nc === nc) return G;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const b of world.boxes) { if (b.minX < x0) x0 = b.minX; if (b.maxX > x1) x1 = b.maxX; if (b.minZ < z0) z0 = b.minZ; if (b.maxZ > z1) z1 = b.maxZ; }
  for (const c of world.cyls) { if (c.x - c.r < x0) x0 = c.x - c.r; if (c.x + c.r > x1) x1 = c.x + c.r; if (c.z - c.r < z0) z0 = c.z - c.r; if (c.z + c.r > z1) z1 = c.z + c.r; }
  if (!(x1 >= x0)) { x0 = z0 = 0; x1 = z1 = 1; }
  x0 -= 1; z0 -= 1; x1 += 1; z1 += 1;
  const nx = Math.max(1, Math.ceil((x1 - x0) / CELL)), nz = Math.max(1, Math.ceil((z1 - z0) / CELL));
  G = { nb, nc, x0, z0, x1: x0 + nx * CELL, z1: z0 + nz * CELL, nx, nz, B: [], C: [], sb: new Uint32Array(nb), sc: new Uint32Array(nc), stamp: 0, ob: [], oc: [] };
  for (let i = 0; i < nx * nz; i++) { G.B.push([]); G.C.push([]); }
  const add = (lists, item, ax, az, bx, bz) => {
    const i0 = Math.max(0, Math.floor((ax - EPS - G.x0) / CELL)), i1 = Math.min(nx - 1, Math.floor((bx + EPS - G.x0) / CELL));
    const j0 = Math.max(0, Math.floor((az - EPS - G.z0) / CELL)), j1 = Math.min(nz - 1, Math.floor((bz + EPS - G.z0) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) lists[j * nx + i].push(item);
  };
  world.boxes.forEach((b, k) => add(G.B, k, b.minX, b.minZ, b.maxX, b.maxZ));
  world.cyls.forEach((c, k) => add(G.C, k, c.x - c.r, c.z - c.r, c.x + c.r, c.z + c.r));
  world._cgrid = G;
  return G;
}

// Colliders whose footprint may touch the rectangle [ax,bx]×[az,bz], in
// world order. Fills G.ob / G.oc (reused arrays: copy before nesting queries).
function query(world, ax, az, bx, bz) {
  const G = grid(world), ob = G.ob, oc = G.oc;
  ob.length = 0; oc.length = 0;
  const s = ++G.stamp;
  if (s === 0xffffffff) { G.sb.fill(0); G.sc.fill(0); G.stamp = 1; }
  const st = G.stamp;
  const i0 = Math.max(0, Math.floor((ax - G.x0) / CELL)), i1 = Math.min(G.nx - 1, Math.floor((bx - G.x0) / CELL));
  const j0 = Math.max(0, Math.floor((az - G.z0) / CELL)), j1 = Math.min(G.nz - 1, Math.floor((bz - G.z0) / CELL));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const c = j * G.nx + i;
    for (const k of G.B[c]) if (G.sb[k] !== st) { G.sb[k] = st; ob.push(k); }
    for (const k of G.C[c]) if (G.sc[k] !== st) { G.sc[k] = st; oc.push(k); }
  }
  if (i1 > i0 || j1 > j0) { ob.sort((a, b) => a - b); oc.sort((a, b) => a - b); }
  return G;
}

// Push a vertical cylinder (x,z,radius, feet y, height) out of all colliders.
// Returns the last collision normal (or null). `who` = 'player' | 'enemy'.
// ghost: an enemy that got stuck slips through props, but never through walls,
// closed doors or boarded windows.
export function resolveCircle(world, p, radius, height, who, stepH = 0.45, outN = null, ghost = false) {
  let hit = false;
  const boxes = world.boxes, cyls = world.cyls;
  for (let iter = 0; iter < 2; iter++) {
    // generous margin: pushes inside this pass can move p by up to ~radius
    const m = radius * 2 + 0.5;
    const G = query(world, p.x - m, p.z - m, p.x + m, p.z + m);
    const ob = G.ob, oc = G.oc;
    for (let q = 0; q < ob.length; q++) {
      const b = boxes[ob[q]];
      if (b.off || b.ceiling) continue;
      if (b.playerOnly && who !== 'player') continue;
      if (b.win && who !== 'player' && b.win.boards <= 0) continue;
      if (ghost && !b.hard) continue;
      if (b.maxY <= p.y + stepH || b.minY >= p.y + height) continue;
      const cx = p.x < b.minX ? b.minX : p.x > b.maxX ? b.maxX : p.x;
      const cz = p.z < b.minZ ? b.minZ : p.z > b.maxZ ? b.maxZ : p.z;
      let dx = p.x - cx, dz = p.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= radius * radius) continue;
      hit = true;
      if (d2 > 1e-9) {
        const d = Math.sqrt(d2), push = radius - d;
        dx /= d; dz /= d;
        p.x += dx * push; p.z += dz * push;
        if (outN) { outN.x = dx; outN.z = dz; }
      } else {
        // centre inside the box: leave along the shallowest axis
        const l = p.x - b.minX, r = b.maxX - p.x, f = p.z - b.minZ, k = b.maxZ - p.z;
        const mn = Math.min(l, r, f, k);
        if (mn === l) { p.x = b.minX - radius; if (outN) { outN.x = -1; outN.z = 0; } }
        else if (mn === r) { p.x = b.maxX + radius; if (outN) { outN.x = 1; outN.z = 0; } }
        else if (mn === f) { p.z = b.minZ - radius; if (outN) { outN.x = 0; outN.z = -1; } }
        else { p.z = b.maxZ + radius; if (outN) { outN.x = 0; outN.z = 1; } }
      }
    }
    if (ghost) continue;
    for (let q = 0; q < oc.length; q++) {
      const c = cyls[oc[q]];
      if (c.maxY <= p.y + stepH || c.minY >= p.y + height) continue;
      let dx = p.x - c.x, dz = p.z - c.z;
      const rr = c.r + radius, d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr) continue;
      hit = true;
      const d = Math.sqrt(d2) || 1e-4;
      dx /= d; dz /= d;
      p.x = c.x + dx * rr; p.z = c.z + dz * rr;
      if (outN) { outN.x = dx; outN.z = dz; }
    }
  }
  return hit;
}

// Highest walkable surface under (x,z) that is at or below y + stepH.
export function groundHeight(world, x, z, y, radius, stepH = 0.45) {
  let g = 0;
  const r = radius * 0.6;
  const G = query(world, x - r, z - r, x + r, z + r);
  for (const k of G.ob) {
    const b = world.boxes[k];
    if (b.playerOnly || b.off || b.ceiling || b.win || b.maxY > y + stepH || b.maxY <= g) continue;
    if (x < b.minX - r || x > b.maxX + r || z < b.minZ - r || z > b.maxZ + r) continue;
    g = b.maxY;
  }
  for (const k of G.oc) {
    const c = world.cyls[k];
    if (c.maxY > y + stepH || c.maxY <= g) continue;
    const dx = x - c.x, dz = z - c.z;
    if (dx * dx + dz * dz < (c.r + r) * (c.r + r)) g = c.maxY;
  }
  return g;
}

// Is the point inside any solid collider?
export function pointSolid(world, x, y, z, pad = 0) {
  if (y < 0) return true;
  const G = query(world, x - pad, z - pad, x + pad, z + pad);
  for (const k of G.ob) {
    const b = world.boxes[k];
    if (b.playerOnly || b.off || b.win) continue;
    if (x > b.minX - pad && x < b.maxX + pad && y > b.minY - pad && y < b.maxY + pad && z > b.minZ - pad && z < b.maxZ + pad) return b;
  }
  for (const k of G.oc) {
    const c = world.cyls[k];
    if (y < c.minY - pad || y > c.maxY + pad) continue;
    const dx = x - c.x, dz = z - c.z;
    if (dx * dx + dz * dz < (c.r + pad) * (c.r + pad)) return c;
  }
  return null;
}

// Ray against the static world. Returns {t, nx, ny, nz} or null. dir must be normalised.
// Walks the grid cells along the ray in order and stops as soon as the best
// hit lies before the cell being left (a hit point always lies in a cell its
// collider is registered in, so nothing nearer can be missed).
export function rayWorld(world, ox, oy, oz, dx, dy, dz, maxT) {
  let best = maxT, nx = 0, ny = 0, nz = 0, found = false, box = null;
  // ground plane
  if (dy < 0) {
    const t = -oy / dy;
    if (t > 0 && t < best) { best = t; nx = 0; ny = 1; nz = 0; found = true; box = null; }
  }
  const G = grid(world);
  // clip the ray to the grid's footprint
  let t0 = 0, t1 = maxT;
  if (Math.abs(dx) < 1e-12) { if (ox < G.x0 || ox > G.x1) t1 = -1; }
  else { const a = (G.x0 - ox) / dx, b = (G.x1 - ox) / dx; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
  if (Math.abs(dz) < 1e-12) { if (oz < G.z0 || oz > G.z1) t1 = -1; }
  else { const a = (G.z0 - oz) / dz, b = (G.z1 - oz) / dz; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
  if (t0 > t1) return found ? { t: best, nx, ny, nz, box } : null;

  const s = ++G.stamp;
  if (s === 0xffffffff) { G.sb.fill(0); G.sc.fill(0); G.stamp = 1; }
  const st = G.stamp;
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
  const A = dx * dx + dz * dz;
  let ci = Math.min(G.nx - 1, Math.max(0, Math.floor((ox + dx * t0 - G.x0) / CELL)));
  let cj = Math.min(G.nz - 1, Math.max(0, Math.floor((oz + dz * t0 - G.z0) / CELL)));
  const si = dx > 0 ? 1 : -1, sj = dz > 0 ? 1 : -1;
  let tMaxX = dx > 1e-12 ? (G.x0 + (ci + 1) * CELL - ox) * ix : dx < -1e-12 ? (G.x0 + ci * CELL - ox) * ix : Infinity;
  let tMaxZ = dz > 1e-12 ? (G.z0 + (cj + 1) * CELL - oz) * iz : dz < -1e-12 ? (G.z0 + cj * CELL - oz) * iz : Infinity;
  const tDX = Math.abs(dx) > 1e-12 ? CELL / Math.abs(dx) : Infinity, tDZ = Math.abs(dz) > 1e-12 ? CELL / Math.abs(dz) : Infinity;
  for (;;) {
    const cell = cj * G.nx + ci;
    for (const k of G.B[cell]) {
      if (G.sb[k] === st) continue;
      G.sb[k] = st;
      const b = world.boxes[k];
      if (b.playerOnly || b.noBullet || b.off || b.win) continue;
      let ta = (b.minX - ox) * ix, tb = (b.maxX - ox) * ix;
      let tmin = Math.min(ta, tb), tmax = Math.max(ta, tb), axis = 0;
      ta = (b.minY - oy) * iy; tb = (b.maxY - oy) * iy;
      let a = Math.min(ta, tb), c = Math.max(ta, tb);
      if (a > tmin) { tmin = a; axis = 1; }
      if (c < tmax) tmax = c;
      ta = (b.minZ - oz) * iz; tb = (b.maxZ - oz) * iz;
      a = Math.min(ta, tb); c = Math.max(ta, tb);
      if (a > tmin) { tmin = a; axis = 2; }
      if (c < tmax) tmax = c;
      if (tmax < Math.max(tmin, 0) || tmin < 0 || tmin >= best) continue;
      best = tmin; found = true; box = b;
      nx = axis === 0 ? -Math.sign(dx) : 0; ny = axis === 1 ? -Math.sign(dy) : 0; nz = axis === 2 ? -Math.sign(dz) : 0;
    }
    if (A >= 1e-8) for (const k of G.C[cell]) {
      if (G.sc[k] === st) continue;
      G.sc[k] = st;
      const cy = world.cyls[k];
      const px = ox - cy.x, pz = oz - cy.z;
      const B = 2 * (px * dx + pz * dz), C = px * px + pz * pz - cy.r * cy.r;
      const disc = B * B - 4 * A * C;
      if (disc < 0) continue;
      const t = (-B - Math.sqrt(disc)) / (2 * A);
      if (t < 0 || t >= best) continue;
      const y = oy + dy * t;
      if (y < cy.minY || y > cy.maxY) continue;
      best = t; found = true; box = cy;
      nx = (px + dx * t) / cy.r; ny = 0; nz = (pz + dz * t) / cy.r;
    }
    const tExit = Math.min(tMaxX, tMaxZ);
    if (best <= tExit || tExit > t1) break;
    if (tMaxX < tMaxZ) { ci += si; tMaxX += tDX; } else { cj += sj; tMaxZ += tDZ; }
    if (ci < 0 || ci >= G.nx || cj < 0 || cj >= G.nz) break;
  }
  return found ? { t: best, nx, ny, nz, box } : null;
}

// Ray vs sphere: returns entry distance or -1.
export function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) {
  const px = ox - cx, py = oy - cy, pz = oz - cz;
  const b = px * dx + py * dy + pz * dz;
  const c = px * px + py * py + pz * pz - r * r;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const s = Math.sqrt(disc);
  let t = -b - s;
  if (t < 0) t = -b + s;
  return t < 0 ? -1 : t;
}

// Distance from point to segment, squared.
export function distToSegment2(px, py, pz, ax, ay, az, bx, by, bz) {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const L = abx * abx + aby * aby + abz * abz;
  const t = L > 0 ? Math.max(0, Math.min(1, (apx * abx + apy * aby + apz * abz) / L)) : 0;
  const qx = ax + abx * t - px, qy = ay + aby * t - py, qz = az + abz * t - pz;
  return qx * qx + qy * qy + qz * qz;
}
