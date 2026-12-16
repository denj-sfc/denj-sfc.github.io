import * as THREE from 'three';

const NAMES = [
  'snow', 'ice', 'pine', 'wood', 'bark', 'brick', 'cobble', 'candycane',
  'wrap_red', 'wrap_green', 'wrap_blue', 'gingerbread', 'gold', 'board', 'felt', 'flake',
];

// Loads every PNG in /textures. Returns get(name, repeatX, repeatY) which hands back a
// texture configured for tiling (clones share the same image on the GPU).
export async function loadTextures(renderer, onProgress) {
  const loader = new THREE.TextureLoader();
  const base = {};
  let done = 0;
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  await Promise.all(NAMES.map((name) => new Promise((resolve) => {
    loader.load(`textures/${name}.png`, (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = Math.min(8, maxAniso);
      base[name] = t;
      onProgress?.(++done / NAMES.length);
      resolve();
    }, undefined, () => {
      // Missing file: fall back to a 1px texture so the game still runs.
      const data = new Uint8Array([200, 200, 200, 255]);
      const t = new THREE.DataTexture(data, 1, 1);
      t.needsUpdate = true;
      base[name] = t;
      onProgress?.(++done / NAMES.length);
      resolve();
    });
  })));

  const cache = new Map();
  return function get(name, rx = 1, ry = rx) {
    const key = `${name}:${rx}:${ry}`;
    if (cache.has(key)) return cache.get(key);
    const src = base[name];
    let t = src;
    if (rx !== 1 || ry !== 1) {
      t = src.clone();
      t.repeat.set(rx, ry);
      t.needsUpdate = true;
    }
    cache.set(key, t);
    return t;
  };
}
