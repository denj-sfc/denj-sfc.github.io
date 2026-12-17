// Frostmere village: a 3×3 grid of zones. The Town Square in the middle is where
// every run starts; everything else is bought open through doors and snowdrifts.
// Corner zones are indoor buildings. Shared by the world builder, the map logic,
// the wave director and the minimap.

export const LINES = [-36, -12, 12, 36];   // wall lines on both axes
export const EDGE = 36;

export const ZONES = {
  square: { name: 'Town Square', rect: [-12, 12, -12, 12], start: true },
  yard: { name: 'Workshop Yard', rect: [-12, 12, -36, -12] },
  factory: { name: 'Toy Factory', rect: [-36, -12, -36, -12], indoor: true, ceil: 6, wall: 'brick', floor: 'planks', roof: 0x5a2020 },
  chapel: { name: 'Frost Chapel', rect: [12, 36, -36, -12], indoor: true, ceil: 7, wall: 'stone', floor: 'cobble', roof: 0x3a4a6a },
  pond: { name: 'Frozen Pond', rect: [-36, -12, -12, 12] },
  depot: { name: 'Reindeer Depot', rect: [12, 36, -12, 12] },
  cabin: { name: "Woodcutter's Lodge", rect: [-36, -12, 12, 36], indoor: true, ceil: 4.6, wall: 'planks', floor: 'planks', roof: 0x4a3020 },
  market: { name: 'Market Street', rect: [-12, 12, 12, 36] },
  bakery: { name: 'Gingerbread Bakery', rect: [12, 36, 12, 36], indoor: true, ceil: 5, wall: 'ginger', floor: 'cobble', roof: 0x7a3a1a },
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
];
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
];
export const WIN_W = 1.8, BOARDS = 5;

// open ground inside each zone where bosses burst out of the snow
export const GROUND = {
  square: [[-7, 7], [7, -7]], yard: [[0, -24]], factory: [[-22, -31]], chapel: [[24, -21]],
  pond: [[-24, -9]], depot: [[25, 0]], cabin: [[-21, 19]], market: [[0, 25]], bakery: [[24, 29]],
};

// Stations sit against a wall and face into their zone (f = facing direction).
export const PERK_SPOTS = {
  cocoa: { x: -8, z: -11.15, f: [0, 1] },
  pep: { x: -20.5, z: -34.9, f: [0, 1] },
  fizz: { x: 34.9, z: -16, f: [-1, 0] },
  rootbeer: { x: -34.9, z: 0, f: [1, 0] },
  eggnog: { x: 34.9, z: 0, f: [-1, 0] },
  stocking: { x: -34.9, z: 30, f: [1, 0] },
  kick: { x: 34.9, z: 30, f: [-1, 0] },
};
export const WALL_BUYS = [
  { id: 'flurry', x: 6, z: 11.55, f: [0, -1], price: 1000 },
  { id: 'rifle', x: -11.55, z: -18, f: [1, 0], price: 1400 },
  { id: 'bauble', x: -18, z: -11.55, f: [0, 1], price: 1500 },
  { id: 'icicle', x: 12.45, z: -17, f: [1, 0], price: 2500 },
];
export const BOX_SPOTS = [
  { x: 10.9, z: 6, f: [-1, 0] },
  { x: 0, z: -35, f: [0, 1] },
  { x: -35, z: -16, f: [1, 0] },
  { x: -17, z: 11, f: [0, -1] },
  { x: 18, z: -11, f: [0, 1] },
  { x: 0, z: 35, f: [0, -1] },
  { x: -35, z: 15.5, f: [1, 0] },
  { x: 35, z: 17, f: [-1, 0] },
];
export const POWER_SPOT = { x: -35.25, z: -32, f: [1, 0] };
export const FORGE_SPOT = { x: 24, z: -34.6, f: [0, 1] };
export const SWEATER_SPOT = { x: -24, z: 35.1, f: [0, -1], price: 1000 };
export const BOMBS_SPOT = { x: -11.55, z: 17, f: [1, 0], price: 300 };

export function zoneAt(x, z) {
  for (const k of ZONE_KEYS) {
    const [x0, x1, z0, z1] = ZONES[k].rect;
    if (x >= x0 && x < x1 && z >= z0 && z < z1) return k;
  }
  return null;
}
export const zoneCenter = (k) => { const [x0, x1, z0, z1] = ZONES[k].rect; return [(x0 + x1) / 2, (z0 + z1) / 2]; };
// is the wall at (x, z) a vertical line (constant x)?
export const isVertical = (x, z) => LINES.includes(x) && !LINES.includes(z);
