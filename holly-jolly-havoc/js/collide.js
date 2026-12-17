// Lightweight collision + raycasting against axis-aligned boxes and vertical cylinders.

// Push a vertical cylinder (x,z,radius, feet y, height) out of all colliders.
// Returns the last collision normal (or null). `who` = 'player' | 'enemy'.
// ghost: an enemy that got stuck slips through props, but never through walls,
// closed doors or boarded windows.
export function resolveCircle(world, p, radius, height, who, stepH = 0.45, outN = null, ghost = false) {
  let hit = false;
  for (let iter = 0; iter < 2; iter++) {
    for (const b of world.boxes) {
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
        const m = Math.min(l, r, f, k);
        if (m === l) { p.x = b.minX - radius; if (outN) { outN.x = -1; outN.z = 0; } }
        else if (m === r) { p.x = b.maxX + radius; if (outN) { outN.x = 1; outN.z = 0; } }
        else if (m === f) { p.z = b.minZ - radius; if (outN) { outN.x = 0; outN.z = -1; } }
        else { p.z = b.maxZ + radius; if (outN) { outN.x = 0; outN.z = 1; } }
      }
    }
    if (ghost) continue;
    for (const c of world.cyls) {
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
  for (const b of world.boxes) {
    if (b.playerOnly || b.off || b.ceiling || b.win || b.maxY > y + stepH || b.maxY <= g) continue;
    if (x < b.minX - r || x > b.maxX + r || z < b.minZ - r || z > b.maxZ + r) continue;
    g = b.maxY;
  }
  for (const c of world.cyls) {
    if (c.maxY > y + stepH || c.maxY <= g) continue;
    const dx = x - c.x, dz = z - c.z;
    if (dx * dx + dz * dz < (c.r + r) * (c.r + r)) g = c.maxY;
  }
  return g;
}

// Is the point inside any solid collider?
export function pointSolid(world, x, y, z, pad = 0) {
  if (y < 0) return true;
  for (const b of world.boxes) {
    if (b.playerOnly || b.off || b.win) continue;
    if (x > b.minX - pad && x < b.maxX + pad && y > b.minY - pad && y < b.maxY + pad && z > b.minZ - pad && z < b.maxZ + pad) return b;
  }
  for (const c of world.cyls) {
    if (y < c.minY - pad || y > c.maxY + pad) continue;
    const dx = x - c.x, dz = z - c.z;
    if (dx * dx + dz * dz < (c.r + pad) * (c.r + pad)) return c;
  }
  return null;
}

// Ray against the static world. Returns {t, nx, ny, nz} or null. dir must be normalised.
export function rayWorld(world, ox, oy, oz, dx, dy, dz, maxT) {
  let best = maxT, nx = 0, ny = 0, nz = 0, found = false, box = null;
  // ground plane
  if (dy < 0) {
    const t = -oy / dy;
    if (t > 0 && t < best) { best = t; nx = 0; ny = 1; nz = 0; found = true; box = null; }
  }
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
  for (const b of world.boxes) {
    if (b.playerOnly || b.noBullet || b.off || b.win) continue;
    let t1 = (b.minX - ox) * ix, t2 = (b.maxX - ox) * ix;
    let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2), axis = 0;
    t1 = (b.minY - oy) * iy; t2 = (b.maxY - oy) * iy;
    let a = Math.min(t1, t2), c = Math.max(t1, t2);
    if (a > tmin) { tmin = a; axis = 1; }
    if (c < tmax) tmax = c;
    t1 = (b.minZ - oz) * iz; t2 = (b.maxZ - oz) * iz;
    a = Math.min(t1, t2); c = Math.max(t1, t2);
    if (a > tmin) { tmin = a; axis = 2; }
    if (c < tmax) tmax = c;
    if (tmax < Math.max(tmin, 0) || tmin < 0 || tmin >= best) continue;
    best = tmin; found = true; box = b;
    nx = axis === 0 ? -Math.sign(dx) : 0; ny = axis === 1 ? -Math.sign(dy) : 0; nz = axis === 2 ? -Math.sign(dz) : 0;
  }
  for (const cy of world.cyls) {
    const px = ox - cy.x, pz = oz - cy.z;
    const A = dx * dx + dz * dz;
    if (A < 1e-8) continue;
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
