// Frostmere village: a grid of zones (three columns, four rows). The Town Square in the middle is where
// every run starts; everything else is bought open through doors and snowdrifts.
// Corner zones are indoor buildings. Shared by the world builder, the map logic,
// the wave director and the minimap.

// Zone sizes vary: columns and rows of different widths, so some areas are roomy and
// others tighter. The original map was a 3×3 grid of 24 m zones on the lines below;
// everything placed in it is still written in those old coordinates and moved into
// the bigger grid by remap(), which keeps things near a wall on that wall and keeps
// the middle of each zone together, adding the extra room in between.
export const X_LINES = [-52, -17, 15, 45];
export const Z_LINES = [-80, -50, -15, 17, 46];
export const BOUNDS = { minX: X_LINES[0], maxX: X_LINES[X_LINES.length - 1], minZ: Z_LINES[0], maxZ: Z_LINES[Z_LINES.length - 1] };
const OLD = [-36, -12, 12, 36];
const OLD_GRID = [['factory', 'yard', 'chapel'], ['pond', 'square', 'depot'], ['cabin', 'market', 'bakery']];
// per zone, in old coordinates: [x seam 1, x seam 2, z seam 1, z seam 2]. Things before
// seam 1 stay with the near wall, after seam 2 with the far wall, the rest with the middle.
const SEAMS = {
  factory: [-27.9, -13.6, -28, -14.5], yard: [-7.5, 7.5, -28, -14.5], chapel: [14, 34, -30.5, -14],
  pond: [-31.6, -13, -9, 8.5], square: [-7.5, 7.5, -9, 9], depot: [12.9, 32.4, -10, 6.5],
  cabin: [-29.6, -13.5, 15, 27], market: [-7.5, 7.5, 14.5, 33], bakery: [13.8, 32.5, 15, 29.8],
};
const cell = (v) => (v < OLD[1] ? 0 : v < OLD[2] ? 1 : 2);
const stretch = (v, a, b, A, B, s1, s2) => (v <= s1 ? A + (v - a) : v >= s2 ? B - (b - v) : (A + B) / 2 + v - (a + b) / 2);
export function remap(x, z) {
  const c = cell(x), r = cell(z), S = SEAMS[OLD_GRID[r][c]];
  return {
    x: stretch(x, OLD[c], OLD[c + 1], X_LINES[c], X_LINES[c + 1], S[0], S[1]),
    z: stretch(z, OLD[r], OLD[r + 1], Z_LINES[r + 1], Z_LINES[r + 2], S[2], S[3]),
  };
}
const R = (o) => ({ ...o, ...remap(o.x, o.z) });
const rect = (c, r) => [X_LINES[c], X_LINES[c + 1], Z_LINES[r], Z_LINES[r + 1]];

export const ZONES = {
  square: { name: 'Town Square', rect: rect(1, 2), start: true },
  yard: { name: 'Workshop Yard', rect: rect(1, 1) },
  factory: { name: 'Toy Factory', rect: rect(0, 1), indoor: true, ceil: 6, wall: 'brick', floor: 'planks', roof: 0x5a2020 },
  chapel: { name: 'Frost Chapel', rect: rect(2, 1), indoor: true, ceil: 7, wall: 'stone', floor: 'cobble', roof: 0x3a4a6a },
  pond: { name: 'Frozen Pond', rect: rect(0, 2) },
  depot: { name: 'Reindeer Depot', rect: rect(2, 2) },
  cabin: { name: "Woodcutter's Lodge", rect: rect(0, 3), indoor: true, ceil: 4.6, wall: 'planks', floor: 'planks', roof: 0x4a3020 },
  market: { name: 'Market Street', rect: rect(1, 3) },
  bakery: { name: 'Gingerbread Bakery', rect: rect(2, 3), indoor: true, ceil: 5, wall: 'ginger', floor: 'cobble', roof: 0x7a3a1a },
  // the far north, added later: two outdoor areas either side of the sorting office
  grove: { name: 'Candy Cane Grove', rect: rect(0, 0) },
  post: { name: 'North Pole Post Office', rect: rect(1, 0), indoor: true, ceil: 5.5, wall: 'brick', wallColor: 0xb8c4d8, floor: 'planks', roof: 0x24443a },
  rink: { name: 'Skating Rink', rect: rect(2, 0) },
};
export const ZONE_KEYS = Object.keys(ZONES);

// kind: 'drift' (snow and presents piled in a gap between outdoor zones) or 'door'
export const DOORS = [
  { id: 'n', x: 0, z: -12, a: 'square', b: 'yard', cost: 750, kind: 'drift' },
  { id: 'w', x: -12, z: 0, a: 'square', b: 'pond', cost: 750, kind: 'drift' },
  { id: 's', x: 0, z: 12, a: 'square', b: 'market', cost: 1000, kind: 'drift' },
  { id: 'e', x: 12, z: 0, a: 'square', b: 'depot', cost: 1000, kind: 'drift' },
  { id: 'fy', x: -12, z: -24, a: 'yard', b: 'factory', cost: 1250, kind: 'door' },
  { id: 'fp', x: -24, z: -12, a: 'pond', b: 'factory', cost: 1250, kind: 'door' },
  { id: 'cy', x: 12, z: -24, a: 'yard', b: 'chapel', cost: 1250, kind: 'door' },
  { id: 'cd', x: 24, z: -12, a: 'depot', b: 'chapel', cost: 1250, kind: 'door' },
  { id: 'lp', x: -24, z: 12, a: 'pond', b: 'cabin', cost: 1000, kind: 'door' },
  { id: 'lm', x: -12, z: 24, a: 'market', b: 'cabin', cost: 1000, kind: 'door' },
  { id: 'bm', x: 12, z: 24, a: 'market', b: 'bakery', cost: 1250, kind: 'door' },
  { id: 'bd', x: 24, z: 12, a: 'depot', b: 'bakery', cost: 1250, kind: 'door' },
  // the far north
  { id: 'py', x: -1, z: -50, a: 'yard', b: 'post', cost: 1500, kind: 'door', raw: true },
  { id: 'gf', x: -40, z: -50, a: 'factory', b: 'grove', cost: 1500, kind: 'door', raw: true },
  { id: 'gp', x: -17, z: -65, a: 'post', b: 'grove', cost: 1250, kind: 'door', raw: true },
  { id: 'rp', x: 15, z: -65, a: 'post', b: 'rink', cost: 1250, kind: 'door', raw: true },
  { id: 'rc', x: 41.5, z: -50, a: 'chapel', b: 'rink', cost: 1500, kind: 'door', raw: true },
].map((d) => (d.raw ? d : R(d)));
export const DOOR_W = 3.2, DOOR_H = 3.4;

// Barricaded windows: enemies spawn outside and tear their way in. `zone` is the
// zone the window lets them into; they spawn on the other side of the wall.
export const WINDOWS = [
  // the square's windows look out into the zones around it
  { x: 6, z: -12, zone: 'square' }, { x: -6, z: 12, zone: 'square' }, { x: -12, z: 6, zone: 'square' }, { x: 12, z: -6, zone: 'square' },
  { x: -6, z: -36, zone: 'yard' }, { x: 6, z: -36, zone: 'yard' }, { x: -12, z: -31, zone: 'yard' }, { x: 12, z: -31, zone: 'yard' },
  { x: -25, z: -36, zone: 'factory' }, { x: -16, z: -36, zone: 'factory' }, { x: -36, z: -22, zone: 'factory' },
  { x: 18, z: -36, zone: 'chapel' }, { x: 30, z: -36, zone: 'chapel' }, { x: 36, z: -24, zone: 'chapel' },
  { x: -36, z: -6, zone: 'pond' }, { x: -36, z: 6, zone: 'pond' }, { x: -31, z: 12, zone: 'pond' },
  { x: 36, z: -6, zone: 'depot' }, { x: 36, z: 6, zone: 'depot' }, { x: 31, z: 12, zone: 'depot' },
  { x: -36, z: 19, zone: 'cabin' }, { x: -28, z: 36, zone: 'cabin' }, { x: -18, z: 36, zone: 'cabin' },
  { x: -6, z: 36, zone: 'market' }, { x: 6, z: 36, zone: 'market' },
  { x: 36, z: 24, zone: 'bakery' }, { x: 20, z: 36, zone: 'bakery' }, { x: 30, z: 36, zone: 'bakery' },
  // the far north (already in new coordinates)
  { x: -52, z: -66, zone: 'grove', raw: true }, { x: -41, z: -80, zone: 'grove', raw: true }, { x: -27, z: -80, zone: 'grove', raw: true },
  { x: -9, z: -80, zone: 'post', raw: true }, { x: 7, z: -80, zone: 'post', raw: true },
  { x: 23, z: -80, zone: 'rink', raw: true }, { x: 37, z: -80, zone: 'rink', raw: true }, { x: 45, z: -66, zone: 'rink', raw: true },
].map((w) => (w.raw ? w : R(w)));
export const WIN_W = 1.8, BOARDS = 5;
// windows have a chest-high sill: the horde climbs over it, players can't
export const WIN_SILL = 0.95, WIN_TOP = 2.7;

// open ground inside each zone where bosses burst out of the snow
const OLD_GROUND = {
  square: [[-7, 7], [7, -7]], yard: [[0, -24]], factory: [[-22, -31]], chapel: [[24, -21]],
  pond: [[-24, -9]], depot: [[25, 0]], cabin: [[-21, 19]], market: [[0, 25]], bakery: [[24, 29]],
};
export const GROUND = Object.fromEntries(Object.entries(OLD_GROUND).map(([k, l]) => [k, l.map(([x, z]) => { const p = remap(x, z); return [p.x, p.z]; })]));
Object.assign(GROUND, { grove: [[-34, -68]], post: [[-1, -60]], rink: [[30, -58]] });

// Stations sit against a wall and face into their zone (f = facing direction).
const OLD_PERKS = {
  cocoa: { x: -8, z: -11.15, f: [0, 1] },
  pep: { x: -20.5, z: -34.9, f: [0, 1] },
  fizz: { x: 34.9, z: -16, f: [-1, 0] },
  rootbeer: { x: -34.9, z: 0, f: [1, 0] },
  eggnog: { x: 34.9, z: 0, f: [-1, 0] },
  stocking: { x: -34.9, z: 30, f: [1, 0] },
  kick: { x: 34.9, z: 30, f: [-1, 0] },
  // newer machines, placed straight in the current grid (raw)
  mulled: { x: 14.15, z: 27, f: [-1, 0], raw: true },     // market, east wall
  tally: { x: -16.15, z: -38, f: [1, 0], raw: true },     // yard, west wall
  topper: { x: -17.85, z: -70.5, f: [-1, 0], raw: true }, // grove, east wall
  steady: { x: 15.85, z: -59.5, f: [1, 0], raw: true },   // rink, west wall
};
export const PERK_SPOTS = Object.fromEntries(Object.entries(OLD_PERKS).map(([k, v]) => [k, v.raw ? v : R(v)]));
export const WALL_BUYS = [
  { id: 'flurry', x: 6, z: 11.55, f: [0, -1], price: 1000 },
  { id: 'rifle', x: -11.55, z: -18, f: [1, 0], price: 1400 },
  { id: 'bauble', x: -18, z: -11.55, f: [0, 1], price: 1500 },
  { id: 'icicle', x: 12.45, z: -17, f: [1, 0], price: 2500 },
  { id: 'revolver', x: 14.55, z: 36, f: [-1, 0], price: 900, raw: true },     // market
  { id: 'coach', x: 35, z: -14.55, f: [0, 1], price: 1250, raw: true },       // depot
  { id: 'dmr', x: -16.55, z: -53.75, f: [1, 0], price: 1750, raw: true },     // post office
  { id: 'lmg', x: 15.45, z: 38, f: [1, 0], price: 2250, raw: true },          // bakery
].map((w) => (w.raw ? w : R(w)));
export const BOX_SPOTS = [
  { x: 10.9, z: 6, f: [-1, 0] },
  { x: -10.9, z: -29, f: [1, 0] },
  { x: -35, z: -16, f: [1, 0] },
  { x: -17, z: 11, f: [0, -1] },
  { x: 18, z: -11, f: [0, 1] },
  { x: 0, z: 35, f: [0, -1] },
  { x: -35, z: 15.5, f: [1, 0] },
  { x: 35, z: 17, f: [-1, 0] },
].map(R).concat([
  { x: -1, z: -79, f: [0, 1], raw: true }, { x: 44, z: -55, f: [-1, 0], raw: true },
]);
export const POWER_SPOT = R({ x: -35.25, z: -32, f: [1, 0] });
export const FORGE_SPOT = R({ x: 24, z: -34.6, f: [0, 1] });
export const SWEATER_SPOT = R({ x: -24, z: 35.1, f: [0, -1], price: 1000 });
export const BOMBS_SPOT = R({ x: -11.55, z: 17, f: [1, 0], price: 300 });

// the old coordinates of the original 3×3 map, for content written against them
export const OLD_LINES = OLD;

export function zoneAt(x, z) {
  for (const k of ZONE_KEYS) {
    const [x0, x1, z0, z1] = ZONES[k].rect;
    if (x >= x0 && x < x1 && z >= z0 && z < z1) return k;
  }
  return null;
}
export const zoneCenter = (k) => { const [x0, x1, z0, z1] = ZONES[k].rect; return [(x0 + x1) / 2, (z0 + z1) / 2]; };
// is the wall at (x, z) a vertical line (constant x)?
export const isVertical = (x, z) => X_LINES.includes(x) && !Z_LINES.includes(z);
