// Point-light pooling. Every lamp, fire and muzzle flash is a "source": a PointLight
// that is never added to the scene. A fixed handful of real lights follow whichever
// sources matter most to the current view. three.js shades every lit pixel once per
// light in the scene, so the cost now depends on the pool size, not on how many lamps
// the village has, and the count never changes during play (a change would
// recompile every shader).
import * as THREE from 'three';

const _sphere = new THREE.Sphere(), _frustum = new THREE.Frustum(), _m = new THREE.Matrix4();

export class LightPool {
  // sizes: { world: n, fx: n } real lights per channel. World sources fade in and
  // out as they swap; fx sources (muzzle flashes, explosions) switch instantly.
  constructor(scene, sizes) {
    this.scene = scene;
    this.sources = [];
    this.channels = { world: [], fx: [] };
    this.setSizes(sizes);
  }

  setSizes(sizes) {
    for (const [ch, n] of Object.entries(sizes)) {
      const slots = this.channels[ch];
      while (slots.length > n) { const s = slots.pop(); this.scene.remove(s.L); if (s.src) s.src.slot = null; }
      while (slots.length < n) {
        const L = new THREE.PointLight(0xffffff, 0, 10, 2);
        L.userData.dynamic = true;
        this.scene.add(L);
        slots.push({ L, src: null });
      }
    }
  }

  // L: a PointLight kept out of the scene; its position, colour, intensity, distance
  // and decay are copied to a real light while it holds a slot.
  add(L, channel = 'world') {
    this.sources.push({ L, channel, f: 0, slot: null, score: 0 });
    return L;
  }

  update(dt, camera) {
    camera.updateMatrixWorld();
    _frustum.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const cam = camera.position;
    for (const s of this.sources) {
      const L = s.L, r = L.distance || 30;
      s.score = 0;
      if (L.intensity <= 0.01 || !L.visible) continue;
      // nothing it lights can be on screen
      _sphere.set(L.position, r);
      if (!_frustum.intersectsSphere(_sphere)) continue;
      const d = L.position.distanceTo(cam);
      s.score = L.intensity * Math.max(0, 1 - d / (r + 25)) ** 2;
      // a light already showing keeps its slot unless something clearly beats it
      if (s.slot) s.score *= 1.35;
    }
    for (const [ch, slots] of Object.entries(this.channels)) {
      if (!slots.length) continue;
      const want = this.sources.filter((s) => s.channel === ch && s.score > 0).sort((a, b) => b.score - a.score).slice(0, slots.length);
      const wanted = new Set(want);
      const instant = ch === 'fx';
      // fade out (or drop) the ones that lost their place
      for (const slot of slots) {
        const s = slot.src;
        if (!s) continue;
        if (!wanted.has(s) || instant) {
          s.f = instant ? 0 : Math.max(0, s.f - dt * 4);
          if (s.f <= 0) { s.slot = null; slot.src = null; }
        }
      }
      for (const s of want) {
        if (!s.slot) {
          const free = slots.find((x) => !x.src);
          if (!free) continue;  // waits for a fading light to let go
          free.src = s; s.slot = free; s.f = instant ? 1 : 0;
        }
        s.f = instant ? 1 : Math.min(1, s.f + dt * 4);
      }
      for (const slot of slots) {
        const L = slot.L, s = slot.src;
        if (!s) { L.intensity = 0; continue; }
        const S = s.L;
        L.position.copy(S.position); L.color.copy(S.color);
        L.distance = S.distance; L.decay = S.decay;
        L.intensity = S.intensity * s.f * s.f * (3 - 2 * s.f);
      }
    }
  }
}

// pool sizes by quality: Low, Medium, High, Ultra
export const POOL_SIZES = [{ world: 2, fx: 1 }, { world: 4, fx: 1 }, { world: 6, fx: 1 }, { world: 8, fx: 2 }];
