// Automatic resolution: when frames start taking too long, draw fewer pixels
// (scale the pixel ratio down in steps), and creep back up while there's headroom.
// That lets a slower GPU keep High or Ultra's lighting and effects at a slightly
// softer image, instead of having to drop to a lower setting.
//
// Judged once a second on the average frame time. A step down that doesn't make
// frames faster (the CPU, not the GPU, is the limit, or the browser caps the
// frame rate) is undone, and the scale stays put for a while, longer each time.

const SLOW = 1 / 50;  // under 50 fps: too slow
const FAST = 1 / 57;  // 57+ fps: room to sharpen

export class AutoRes {
  constructor(game) {
    this.game = game;
    this.scale = 1;
    this.min = 0.6;
    this.acc = 0; this.n = 0;
    this.slow = 0; this.fast = 0;
    this.hold = 0;            // seconds before trying to go up again
    this.floor = 0; this.floorT = 0;
    this.fails = 0;           // steps down that didn't help: each one waits twice as long
    this.pending = null;      // a change waiting to be judged
  }

  get enabled() { return this.game.settings.autoRes !== false; }

  frame(dt) {
    if (!this.enabled) { if (this.scale !== 1) this.set(1); return; }
    // a hitch (tab switch, shader compile, loading) says nothing about steady speed
    if (dt > 0.25) return;
    this.acc += dt; this.n++;
    if (this.acc < 1) return;
    const avg = this.acc / this.n;
    this.acc = 0; this.n = 0;
    this.hold = Math.max(0, this.hold - 1);
    if (this.floorT > 0 && --this.floorT === 0) this.floor = 0;

    if (this.pending) {
      const p = this.pending;
      // the frame after a change reallocates buffers: judge on the next second
      if (p.skip-- > 0) return;
      this.pending = null;
      if (p.down && avg > p.before * 0.95) {
        // fewer pixels, no faster: put it back and leave it a while (1, 2, 4… minutes)
        this.set(p.from);
        this.floor = p.from; this.floorT = Math.min(600, 60 * 2 ** this.fails++);
        return;
      }
      if (!p.down && avg > SLOW) {
        // sharper and now dropping frames: back down, and wait before trying again
        this.set(p.from);
        this.hold = 30;
        return;
      }
    }

    this.slow = avg > SLOW ? this.slow + 1 : 0;
    this.fast = avg < FAST ? this.fast + 1 : 0;
    const lo = Math.max(this.min, this.floor);
    if (this.slow >= 2 && this.scale > lo + 0.01) {
      const from = this.scale;
      this.set(Math.max(lo, Math.round((this.scale - 0.1) * 100) / 100));
      this.pending = { down: true, from, before: avg, skip: 1 };
      this.slow = 0; this.hold = Math.max(this.hold, 5);
    } else if (this.fast >= 4 && this.hold === 0 && this.scale < 1) {
      const from = this.scale;
      this.set(Math.min(1, Math.round((this.scale + 0.05) * 100) / 100));
      this.pending = { down: false, from, before: avg, skip: 1 };
      this.fast = 0;
    }
  }

  set(s) {
    if (s === this.scale) return;
    this.scale = s;
    this.game.applyQuality();
  }
}
