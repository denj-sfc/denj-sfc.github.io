// "Silent Night": the village's hidden quest, in the spirit of a Zombies easter egg.
//
//  0  a crumpled letter on the great tree's plinth starts it (E to read)
//  1  with the power on, three silver bells appear:
//       - one hangs in the Frost Chapel rafters: shoot it down, then pick it up
//       - one is frozen in a block of ice on the Frozen Pond: blow the ice open
//       - one is in the Gingerbread Bakery oven: hold E to reach in (it burns)
//     hang all three on the bell frame beside the chapel dais
//  2  three soul lanterns light up (Toy Factory, Reindeer Depot, Market Street):
//     kill enemies close to each one until it's full
//  3  forge the Frozen Star at the Star Forge (free, takes a little while)
//  4  carry it back to the great tree (if the carrier goes down, it drops)
//  5  the Frost Wraith descends: twice it hides behind an ice shield that only
//     breaks once its three crystals are shot
//  6  reward: every perk (kept for good) and fully forged weapons for everyone
//
// Hidden path, "Warm Hands" (optional, any time from the lanterns until the star
// is placed): a child's red mittens are frozen into the pond's edge. Pry them out
// (hold E), hang them by the Woodcutter's Lodge fire to dry, take them back, and
// carry them to the tree with the star. The Wraith then shields only once, and its
// defeat gives the true ending: an extra Santa's Gift, armour and more cookies.
// The Frostmere Chronicles (chronicles.js) hint at it.
//
// The host owns the quest state; clients send what they did ('eq' events) and
// mirror the state the host sends with the map state. Effects come from diffing
// old and new state, so the host and every client play them the same way.
import * as THREE from 'three';
import { raySphere } from './collide.js';
import { mat, glowMat, mesh } from './materials.js';
import { TX } from './textures.js';
import { audio } from './audio.js';
import { PERK_KEYS } from './perks.js';
import { MAX_WLEVEL } from './weapons.js';
import { remap } from './layout.js';

export const ST = { LETTER: 0, BELLS: 1, LANTERNS: 2, FORGE: 3, STAR: 4, BOSS: 5, DONE: 6 };
const F_CHAPEL = 1, F_POND = 2, F_OVEN = 4, F_SHOT = 8, F_ICE = 16;
const F_MITT = 32, F_HUNG = 64, F_WARM = 128, F_GIFT = 256;   // the hidden "Warm Hands" path

// Places are given in the original map's coordinates and moved into the bigger grid.
const R = (x, z) => remap(x, z);
const V = (x, y, z) => { const p = remap(x, z); return new THREE.Vector3(p.x, y, p.z); };
const TREE = R(0, 0);                                 // the great tree
const LETTER = R(-2.5, 2.4);                          // on the tree's plinth
const CHAPEL_BELL = V(31, 5.3, -24);                  // hanging in the chapel rafters
const POND_BELL = R(-26.5, -2.6);                     // frozen into the pond
const OVEN = R(25, 33.5);                             // in front of the bakery oven
const FRAME = R(16.2, -34.7);                         // bell frame beside the chapel dais
const LANTERNS = [{ ...R(-30, -20), name: 'Toy Factory' }, { ...R(28, -4), name: 'Reindeer Depot' }, { ...R(-6, 28.5), name: 'Market Street' }];
const CRYSTALS = [[8.5, -7.5], [-8.5, -7.5], [0, 9.5]].map(([x, z]) => { const p = R(x, z); return [p.x, p.z]; });
const TREE_R = 5.2;           // how close to the tree you need to be to place the star
const SOUL_R = 7.5;           // kills this close to a lantern feed it
const FORGE_TIME = 15;
const OVEN_TIME = 2.6;
const PHASES = [0.66, 0.33];  // health fractions where the Wraith shields up
const MITTENS = R(-26, 3.6);                         // frozen into the ice near the pond's south edge
const HEARTH = R(-17, 14.6);                         // in front of the lodge fireplace
const TREE_MITTENS = V(2.4, 0.5, 2.6);               // tucked on the plinth beside the letter
const PRY_TIME = 3;
const DRY_TIME = 20;

const LETTER_TEXT = `<p>Dear Santa,</p>
<p>The great star of Frostmere has gone cold, and something old and hungry sleeps under the snow.
If anyone finds this, please finish what I couldn't.</p>
<ul>
<li>Wake the village lights first. The <b>silver bells</b> only shine when the power hums.</li>
<li>One hangs high above the pews. It won't come down politely.</li>
<li>One sleeps in the pond's frozen heart. Only a bang will wake it.</li>
<li>One is baking where it's hottest. Mind your fingers.</li>
</ul>
<p>Hang them by the Forge and let them ring. After that, the lanterns will be hungry…</p>
<p class="sig">A very naughty elf</p>`;

const fresh = () => ({ st: 0, f: 0, hung: 0, souls: [0, 0, 0], need: 12, forge: -1, car: '', drop: null, sh: 0, cr: 0, ph: 0, time: 0, dry: -1 });
const bits = (n) => (n & 1) + ((n >> 1) & 1) + ((n >> 2) & 1);
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function bellGeo() {
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    pts.push(new THREE.Vector2(0.08 + 0.18 * Math.pow(t, 1.6) + (t > 0.85 ? (t - 0.85) * 0.6 : 0), 0.42 - t * 0.42));
  }
  return new THREE.LatheGeometry(pts, 18);
}
function makeMittens() {
  const g = new THREE.Group();
  const red = mat('knit', { color: 0xc0182a }), white = mat('knit', { color: 0xf4f0e8 });
  for (const e of [-1, 1]) {
    const m = new THREE.Group();
    const palm = mesh(new THREE.BoxGeometry(0.15, 0.2, 0.07), red); palm.position.y = 0.1; m.add(palm);
    const thumb = mesh(new THREE.BoxGeometry(0.05, 0.09, 0.06), red); thumb.position.set(e * 0.09, 0.08, 0); thumb.rotation.z = -e * 0.4; m.add(thumb);
    const cuff = mesh(new THREE.BoxGeometry(0.17, 0.06, 0.08), white); cuff.position.y = -0.02; m.add(cuff);
    m.position.x = e * 0.12; m.rotation.z = e * 0.15;
    g.add(m);
  }
  return g;
}
function starGeo() {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.17 : 0.42;
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r); else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 1 });
  g.center();
  return g;
}

export class Quest {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.world = game.world;
    this.s = fresh();
    this.wisps = [];
    this.fx = [];
    this.build();
    this.reset();
  }

  // ------------------------------------------------------------ props
  dyn(obj) { obj.userData.dynamic = true; this.scene.add(obj); return obj; }
  halo(color, size, opacity = 0.8) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.glow, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity }));
    s.scale.setScalar(size);
    return s;
  }
  makeBell() {
    const g = new THREE.Group();
    const silver = mat('metal', { color: 0xe4e8f2, metalness: 0.95, roughness: 0.22 });
    g.add(mesh(bellGeo(), silver));
    const clap = mesh(new THREE.SphereGeometry(0.06, 10, 8), silver); clap.position.y = -0.02; g.add(clap);
    const loop = mesh(new THREE.TorusGeometry(0.06, 0.018, 6, 12), silver); loop.position.y = 0.46; g.add(loop);
    const h = this.halo(0xcfe8ff, 0.9, 0.35); h.position.y = 0.2; g.add(h);
    g.userData.halo = h;
    return g;
  }

  build() {
    const W = this.world, stations = this.game.map.stations;
    const add = (o) => { stations.push({ kind: 'quest', r: 1.6, pri: 0.05, ...o, use: new THREE.Vector3(o.x, 0, o.z) }); };

    // the letter: a rolled-up scroll with a red ribbon
    const letter = this.dyn(new THREE.Group());
    const paper = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.5, 12), mat(null, { color: 0xf0e2c0, roughness: 0.9 }));
    paper.rotation.z = Math.PI / 2; letter.add(paper);
    const ribbon = mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 12), mat('felt', { color: 0xc0182a }));
    ribbon.rotation.z = Math.PI / 2; letter.add(ribbon);
    const lh = this.halo(0xffe0a0, 0.7, 0.3); letter.add(lh);
    letter.position.set(LETTER.x, 0.48, LETTER.z); letter.rotation.y = 0.8;
    this.letter = letter;
    const la = Math.atan2(LETTER.z - TREE.z, LETTER.x - TREE.x);
    add({ x: TREE.x + Math.cos(la) * 4.1, z: TREE.z + Math.sin(la) * 4.1, r: 1.5, active: () => true, describe: () => ({ text: this.s.st === ST.LETTER ? 'Read the crumpled letter' : 'Read the letter again', act: () => this.readLetter() }) });

    // chapel bell, hanging on a rope from the rafters
    this.chapelBell = this.dyn(this.makeBell());
    this.chapelBell.scale.setScalar(1.25);
    this.rope = this.dyn(mesh(new THREE.CylinderGeometry(0.015, 0.015, 1, 5), mat(null, { color: 0x8a6a40 })));
    add({ x: CHAPEL_BELL.x, z: CHAPEL_BELL.z, active: () => (this.s.f & F_SHOT) && !(this.s.f & F_CHAPEL), describe: () => ({ text: 'Pick up the silver bell', act: () => this.send('bell', 0) }) });

    // pond bell, frozen into a block of ice
    const iceM = new THREE.MeshStandardMaterial({ color: 0xbfe6ff, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.55, emissive: 0x204060, emissiveIntensity: 0.3 });
    this.ice = this.dyn(mesh(new THREE.BoxGeometry(1.3, 1.1, 1.3), iceM));
    this.ice.position.set(POND_BELL.x, 0.56, POND_BELL.z); this.ice.rotation.y = 0.4;
    this.iceBox = W.addCollider(POND_BELL.x, 0, POND_BELL.z, 1.3, 1.1, 1.3, { noNav: true });
    this.pondBell = this.dyn(this.makeBell());
    this.pondBell.position.set(POND_BELL.x, 0.36, POND_BELL.z);
    add({ x: POND_BELL.x, z: POND_BELL.z + 1.2, r: 1.8, active: () => (this.s.f & F_ICE) && !(this.s.f & F_POND), describe: () => ({ text: 'Pick up the silver bell', act: () => this.send('bell', 1) }) });

    // a glint in the bakery oven
    this.ovenGlint = this.dyn(this.halo(0xe8f4ff, 0.5, 0.9));
    this.ovenGlint.position.copy(V(25.3, 0.8, 34.45));
    this.ovenT = 0; this.ovenBurnT = 0;
    add({ x: OVEN.x, z: OVEN.z, r: 1.5, active: () => this.bellsOut() && !(this.s.f & F_OVEN), describe: (dt, input) => this.ovenPrompt(dt, input) });

    // the bell frame beside the chapel dais
    const frame = this.dyn(new THREE.Group());
    // a carved bell stand: turned posts with gilt finials, a beam with three empty hooks
    const wood = mat('walnut', { roughness: 0.5, clearcoat: 0.4, clearcoatRoughness: 0.3 }), gold = mat('gold', { metalness: 1, roughness: 0.25 });
    const prof = [[0.12, 0], [0.12, 0.08], [0.07, 0.14], [0.06, 0.5], [0.09, 0.58], [0.05, 0.66], [0.05, 2.0], [0.08, 2.08], [0.08, 2.4]].map(([r, y]) => new THREE.Vector2(r, y));
    for (const e of [-1, 1]) {
      const p = mesh(new THREE.LatheGeometry(prof, 20), wood); p.position.set(e * 0.85, 0.1, 0); frame.add(p);
      const fin = mesh(new THREE.SphereGeometry(0.09, 16, 10), gold); fin.position.set(e * 0.85, 2.58, 0); frame.add(fin);
    }
    const beam = mesh(new THREE.BoxGeometry(2.0, 0.16, 0.18), wood); beam.position.y = 2.36; frame.add(beam);
    for (const x of [-0.55, 0, 0.55]) {
      const hook = mesh(new THREE.TorusGeometry(0.05, 0.012, 8, 16, Math.PI * 1.5), gold); hook.position.set(x, 2.2, 0); hook.rotation.z = Math.PI * 0.75; frame.add(hook);
      const stem = mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.08, 6), gold); stem.position.set(x, 2.26, 0); frame.add(stem);
    }
    const foot = mesh(new THREE.BoxGeometry(2.1, 0.1, 0.7), wood); foot.position.y = 0.05; frame.add(foot);
    this.frameBells = [-0.55, 0, 0.55].map((x) => { const b = this.makeBell(); b.position.set(x, 1.72, 0); b.visible = false; frame.add(b); return b; });
    frame.position.set(FRAME.x, 0, FRAME.z);
    W.addCollider(FRAME.x, 0, FRAME.z, 2, 2.4, 0.6);
    add({ x: FRAME.x, z: FRAME.z + 1.3, active: () => this.s.st >= ST.BELLS, describe: () => this.framePrompt() });

    // soul lanterns
    this.lanterns = LANTERNS.map((L, i) => {
      const g = this.dyn(new THREE.Group());
      const iron = mat('metal', { color: 0x30343c, metalness: 0.7, roughness: 0.45 });
      const post = mesh(new THREE.CylinderGeometry(0.06, 0.09, 1.7, 8), iron); post.position.y = 0.85; g.add(post);
      const base = mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.14, 10), iron); base.position.y = 0.07; g.add(base);
      const cage = mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.5, 6, 1, true), new THREE.MeshStandardMaterial({ color: 0x9adfff, transparent: true, opacity: 0.35, roughness: 0.1, side: THREE.DoubleSide }));
      cage.position.y = 1.95; g.add(cage);
      const cap = mesh(new THREE.ConeGeometry(0.3, 0.25, 6), iron); cap.position.y = 2.32; g.add(cap);
      const coreM = new THREE.MeshBasicMaterial({ color: 0x3a6a8a, toneMapped: false });
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), coreM); core.position.y = 1.95; g.add(core);
      const h = this.halo(0x60c8ff, 1.2, 0); h.position.y = 1.95; g.add(h);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 40, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0x80d8ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide }));
      beam.position.y = 20; g.add(beam);
      g.position.set(L.x, 0, L.z);
      return { ...L, i, g, core, coreM, h, beam, pulse: 0 };
    });

    // the Frozen Star
    const starM = new THREE.MeshStandardMaterial({ color: 0xdff4ff, emissive: 0x60c8ff, emissiveIntensity: 1.6, metalness: 0.3, roughness: 0.15 });
    this.star = this.dyn(new THREE.Group());
    this.star.add(new THREE.Mesh(starGeo(), starM));
    this.star.add(this.halo(0x80d0ff, 1.8, 0.8));
    this.star.visible = false;
    this.starPos = new THREE.Vector3();
    add({ x: 0, z: 0, r: 1.8, active: () => this.s.st === ST.STAR && !!this.s.drop, dist: (P) => Math.hypot(P.pos.x - this.s.drop[0], P.pos.z - this.s.drop[1]), describe: () => ({ text: 'Pick up the Frozen Star', act: () => this.send('grab') }) });
    // forge: the star (higher priority than the forge's own prompt)
    const F = this.game.map.stations.find((s) => s.kind === 'forge');
    this.forgeSpot = F;
    add({ x: F.use.x, z: F.use.z, pri: 0.2, active: () => this.s.st === ST.FORGE, describe: () => this.forgePrompt() });
    // the tree: anywhere around the plinth
    add({ x: TREE.x, z: TREE.z, r: TREE_R, pri: 1, active: () => this.s.st === ST.STAR && this.s.car === this.me(), dist: (P) => Math.hypot(P.pos.x - TREE.x, P.pos.z - TREE.z), describe: () => ({ text: 'Return the Frozen Star to the great tree', sub: this.s.f & F_WARM ? 'The warm mittens go with it' : this.s.f & F_MITT ? 'The mittens by the fire aren’t ready…' : '', act: () => this.send('place') }) });

    // hidden path: the child's mittens, frozen at the pond's edge
    this.mittIce = this.dyn(new THREE.Group());
    const mi = mesh(new THREE.BoxGeometry(0.7, 0.45, 0.6), new THREE.MeshStandardMaterial({ color: 0xbfe6ff, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.6, emissive: 0x204060, emissiveIntensity: 0.25 }));
    mi.position.y = 0.2; this.mittIce.add(mi);
    const fm = makeMittens(); fm.rotation.x = -Math.PI / 2; fm.position.y = 0.18; this.mittIce.add(fm);
    this.mittIce.position.set(MITTENS.x, 0, MITTENS.z); this.mittIce.rotation.y = 0.6;
    this.pryT = 0; this.pryHurtT = 0;
    add({ x: MITTENS.x, z: MITTENS.z, r: 1.6, active: () => this.mittensOut() && !(this.s.f & F_MITT), describe: (dt, input) => this.pryPrompt(dt, input) });
    // drying by the lodge fire
    this.mantelMitts = this.dyn(makeMittens());
    this.mantelMitts.position.copy(V(-15.2, 1.72, 13.72));
    add({ x: HEARTH.x, z: HEARTH.z, r: 1.8, active: () => (this.s.f & F_MITT) && !(this.s.f & F_WARM) && this.s.st < ST.BOSS, describe: () => this.hearthPrompt() });
    // given to the tree
    this.treeMitts = this.dyn(makeMittens());
    this.treeMitts.position.copy(TREE_MITTENS); this.treeMitts.rotation.y = -0.6;

    // the Wraith's ice crystals and shield
    const crM = new THREE.MeshStandardMaterial({ color: 0xc8f0ff, emissive: 0x40b0ff, emissiveIntensity: 1.4, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.9 });
    this.crystals = CRYSTALS.map(([x, z]) => {
      const g = this.dyn(new THREE.Group());
      const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.5, 0), crM); c.scale.y = 1.7; g.add(c);
      g.add(this.halo(0x60c0ff, 2.4, 0.7));
      g.position.set(x, 2.6, z); g.visible = false;
      const beam = this.dyn(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 6, 1, true), new THREE.MeshBasicMaterial({ color: 0x80d8ff, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })));
      beam.visible = false;
      return { x, z, g, c, beam };
    });
    this.shield = this.dyn(new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x80d8ff, wireframe: true, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })));
    this.shield.visible = false;
  }

  // ------------------------------------------------------------ helpers
  me() { return this.game.mp ? this.game.mp.you : 'me'; }
  get auth() { return !this.game.isClient; }
  get holding() { return this.s.st === ST.BOSS; }
  get shieldUp() { return this.s.st === ST.BOSS && !!this.s.sh; }
  bellsOut() { return this.s.st >= ST.BELLS && this.game.map.powered; }
  mittensOut(s = this.s) { return s.st >= ST.LANTERNS && s.st < ST.BOSS; }
  carried() { return bits(this.s.f & 7) - this.s.hung; }
  name(id) { return !id || id === this.me() ? 'You' : this.game.mp?.name(id) || 'Someone'; }
  boss() { return this.game.enemies.list.find((e) => e.key === 'wraith' && !e.dead); }

  reset() {
    this.s = fresh();
    this.t0 = 0; this.bossT = 0; this.bossSpawned = false;
    this.ovenT = 0; this.pryT = 0; this.joinedAt = this.game.time;
    for (const w of this.wisps) this.scene.remove(w.s);
    this.wisps = [];
    this.timers = [];
    this.fireworks = 0; this.starFly = null; this.fall = null; this.ring = null;
    this.apply(this.s, true, fresh());
    this.game.hud?.questTag(null);
    if (this.world.treeStar) this.world.treeStar.visible = true;
    this.world.treeK = 1;
  }

  // ------------------------------------------------------------ actions
  // the local player did something: the host applies it, clients ask the host
  send(a, arg = 0) {
    if (this.auth) this.act(a, arg, this.me());
    else this.game.mp.event(['eq', a, arg]);
  }
  // host: validate and apply
  act(a, arg, by) {
    const g = this.game, s = { ...this.s, souls: [...this.s.souls] };
    const powered = g.map.powered;
    switch (a) {
      case 'letter': if (s.st !== ST.LETTER) return; s.st = ST.BELLS; this.t0 = g.time; break;
      case 'shoot': if (s.st < ST.BELLS || !powered || s.f & F_SHOT) return; s.f |= F_SHOT; break;
      case 'ice': if (s.st < ST.BELLS || !powered || s.f & F_ICE) return; s.f |= F_ICE; break;
      case 'oven': if (s.st < ST.BELLS || !powered || s.f & F_OVEN) return; s.f |= F_OVEN; break;
      case 'bell': {
        const need = arg === 0 ? F_SHOT : F_ICE, bit = arg === 0 ? F_CHAPEL : F_POND;
        if (!(s.f & need) || s.f & bit) return;
        s.f |= bit; break;
      }
      case 'hang': {
        if (s.st !== ST.BELLS || bits(s.f & 7) - s.hung <= 0) return;
        s.hung++;
        if (s.hung >= 3) { s.st = ST.LANTERNS; s.need = 12 + 6 * (g.playerCount() - 1); s.souls = [0, 0, 0]; }
        break;
      }
      case 'forge': if (s.st !== ST.FORGE || s.forge >= 0 || !powered) return; s.forge = FORGE_TIME; break;
      case 'take': if (s.st !== ST.FORGE || s.forge !== 0) return; s.st = ST.STAR; s.car = by; s.forge = -1; break;
      case 'grab': if (s.st !== ST.STAR || !s.drop) return; s.car = by; s.drop = null; break;
      case 'place': if (s.st !== ST.STAR || s.car !== by) return; s.st = ST.BOSS; s.car = ''; if (s.f & F_WARM) s.f |= F_GIFT; this.bossT = 4; this.bossSpawned = false; break;
      case 'pry': if (!this.mittensOut(s) || s.f & F_MITT) return; s.f |= F_MITT; break;
      case 'dry': if (!(s.f & F_MITT) || s.f & F_HUNG || s.st >= ST.BOSS) return; s.f |= F_HUNG; s.dry = DRY_TIME; break;
      case 'warm': if (!(s.f & F_HUNG) || s.f & F_WARM || s.dry !== 0 || s.st >= ST.BOSS) return; s.f |= F_WARM; s.dry = -1; break;
      case 'crystal': {
        if (!s.sh || !(s.cr & (1 << arg))) return;
        s.cr &= ~(1 << arg);
        if (!s.cr) s.sh = 0;
        break;
      }
      default: return;
    }
    this.commit(s, by);
  }
  commit(s, by = null) {
    const old = this.s;
    this.s = s;
    this.apply(s, false, old, by);
    if (this.game.map) this.game.map.netT = 0;   // send it right away
  }

  // host: kills near lanterns feed them; the Wraith's death ends the quest
  onKill(e) {
    if (!this.auth) return;
    const s = this.s;
    if (s.st === ST.LANTERNS && !e.T.boss) {
      for (const L of this.lanterns) {
        if (s.souls[L.i] >= s.need) continue;
        if (Math.hypot(e.pos.x - L.x, e.pos.z - L.z) > SOUL_R) continue;
        const n = { ...s, souls: [...s.souls] };
        n.souls[L.i]++;
        this.wisp(e.center.clone(), L);
        if (n.souls.every((v) => v >= n.need)) n.st = ST.FORGE;
        this.commit(n);
        return;
      }
    }
    if (s.st === ST.BOSS && e.key === 'wraith') this.commit({ ...s, st: ST.DONE, sh: 0, cr: 0, time: Math.round(this.game.time - this.t0) });
  }
  // the local player's bullets
  shot(origin, dir, maxT) {
    const s = this.s;
    if (s.st >= ST.BELLS && this.game.map.powered && !(s.f & F_SHOT)) {
      const t = raySphere(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, CHAPEL_BELL.x, CHAPEL_BELL.y + 0.1, CHAPEL_BELL.z, 0.55);
      if (t >= 0 && t <= maxT + 0.3) this.send('shoot');
    }
    if (s.sh) this.crystals.forEach((c, i) => {
      if (!(s.cr & (1 << i))) return;
      const t = raySphere(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, c.x, c.g.position.y, c.z, 0.75);
      if (t >= 0 && t <= maxT + 0.5) this.send('crystal', i);
    });
  }
  // the local player's explosions
  blast(pos, r) {
    const s = this.s;
    if (s.st >= ST.BELLS && this.game.map.powered && !(s.f & F_ICE) && Math.hypot(pos.x - POND_BELL.x, pos.z - POND_BELL.z) < r + 1 && pos.y < 3) this.send('ice');
    if (s.st >= ST.BELLS && this.game.map.powered && !(s.f & F_SHOT) && pos.distanceTo(CHAPEL_BELL) < r + 0.5) this.send('shoot');
    if (s.sh) this.crystals.forEach((c, i) => { if (s.cr & (1 << i) && pos.distanceTo(c.g.position) < r + 0.6) this.send('crystal', i); });
  }
  readLetter() {
    this.game.hud.letter(LETTER_TEXT);
    audio.play('letter');
    if (this.s.st === ST.LETTER) this.send('letter');
  }

  // ------------------------------------------------------------ prompts
  ovenPrompt(dt, input) {
    const g = this.game, P = g.player;
    if (input.down.has('KeyE')) {
      this.ovenT += dt;
      this.ovenBurnT -= dt;
      if (this.ovenBurnT <= 0) {
        this.ovenBurnT = 0.7;
        if (P.hp > 12) P.hurt(6, new THREE.Vector3(OVEN.x, 0, OVEN.z + 2));
        g.fx.burst(V(25, 0.9, 34.3), { count: 6, color: 0xff9030, speed: 2, size: 0.2, glow: true, gravity: -3, life: 0.5 });
      }
      if (this.ovenT >= OVEN_TIME) { this.ovenT = 0; this.send('oven'); }
    } else { this.ovenT = 0; this.ovenBurnT = 0; }
    return { text: this.ovenT > 0 ? `Reaching in… ${Math.round((this.ovenT / OVEN_TIME) * 100)}%` : 'Hold <kbd>E</kbd> to reach into the oven', sub: 'Something silver glints in the fire. It looks hot.', hold: true };
  }
  pryPrompt(dt, input) {
    const g = this.game, P = g.player;
    if (input.down.has('KeyE')) {
      this.pryT += dt;
      this.pryHurtT -= dt;
      if (this.pryHurtT <= 0) {
        this.pryHurtT = 0.8;
        if (P.hp > 12) P.hurt(4, new THREE.Vector3(MITTENS.x, 0, MITTENS.z));
        g.fx.burst(new THREE.Vector3(MITTENS.x, 0.4, MITTENS.z), { count: 6, color: 0xd8f2ff, speed: 2, size: 0.15, life: 0.5 });
      }
      if (this.pryT >= PRY_TIME) { this.pryT = 0; this.send('pry'); }
    } else { this.pryT = 0; this.pryHurtT = 0; }
    return { text: this.pryT > 0 ? `Prying them loose… ${Math.round((this.pryT / PRY_TIME) * 100)}%` : 'Hold <kbd>E</kbd> to pry the mittens out of the ice', sub: 'A pair of tiny red mittens, frozen solid. Your fingers go numb.', hold: true };
  }
  hearthPrompt() {
    const s = this.s;
    if (!(s.f & F_HUNG)) return { text: 'Hang the frozen mittens by the fire', sub: 'They need to thaw out', act: () => this.send('dry') };
    if (s.dry > 0) return { text: `The mittens are drying… ${Math.ceil(s.dry)}` };
    return { text: 'Take the warm mittens', sub: 'Something warm to give', act: () => this.send('warm') };
  }
  framePrompt() {
    const n = this.carried(), s = this.s;
    if (s.st > ST.BELLS) return { text: 'The silver bells hang quietly' };
    if (n > 0) return { text: `Hang the silver bell${n > 1 ? 's' : ''}`, sub: `${s.hung} of 3 hung`, act: () => this.send('hang') };
    return { text: 'An empty bell frame', sub: `${s.hung} of 3 bells hung` };
  }
  forgePrompt() {
    const s = this.s;
    if (!this.game.map.powered) return { text: 'The Star Forge is cold', sub: 'Turn on the power in the Toy Factory' };
    if (s.forge < 0) return { text: 'Forge the Frozen Star', sub: 'The lanterns’ souls are waiting', act: () => this.send('forge') };
    if (s.forge > 0) return { text: `Forging the Frozen Star… ${Math.ceil(s.forge)}` };
    return { text: 'Take the Frozen Star', sub: 'Carry it back to the great tree', act: () => this.send('take') };
  }

  // ------------------------------------------------------------ effects: old -> new state
  apply(s, instant, old = this.s, by = null) {
    const g = this.game, hud = g.hud, W = this.world;
    const quiet = instant || g.time - (this.joinedAt ?? 0) < 1.5;
    const who = this.name(by);
    const fxOn = !quiet && hud;

    this.letter.visible = true;
    this.letter.children[2].visible = s.st === ST.LETTER;

    // chapel bell: hangs, falls when shot, gone when picked up
    const shot = s.f & F_SHOT, took0 = s.f & F_CHAPEL;
    if (shot && !(old.f & F_SHOT) && fxOn) {
      this.fall = { t: 0 };
      audio.play('silverBell', { pos: CHAPEL_BELL });
      g.fx.sparkle(CHAPEL_BELL.clone(), 0xffffff, 12, 3, 0.3);
      hud.toast('🔔 Something clangs in the chapel rafters', 'power', '#cfe8ff');
    }
    if (shot && quiet) this.fall = null;
    if (!shot) this.fall = null;
    this.chapelBell.visible = !took0;
    this.rope.visible = !shot;

    // the pond's ice
    if (s.f & F_ICE && !(old.f & F_ICE) && fxOn) {
      const at = this.ice.position.clone();
      g.fx.burst(at, { count: 50, color: 0xd8f2ff, speed: 7, size: 0.22, life: 1.2 });
      g.fx.sparkle(at, 0xbfe8ff, 20, 5, 0.35);
      audio.play('crystal', { pos: at });
      hud.toast('🔔 The ice cracks open', 'power', '#cfe8ff');
    }
    this.ice.visible = !(s.f & F_ICE);
    this.iceBox.off = !!(s.f & F_ICE);
    this.pondBell.visible = !(s.f & F_POND);

    // a bell found
    const found = bits(s.f & 7), foundOld = bits(old.f & 7);
    if (found > foundOld && fxOn) {
      audio.play('silverBell', { pitch: [1, 1.12, 1.26][found - 1] || 1 });
      hud.toast(`🔔 ${who === 'You' ? 'You found' : who + ' found'} a silver bell (${found}/3)`, 'power', '#e8f4ff');
      if (s.f & F_OVEN && !(old.f & F_OVEN)) g.fx.burst(V(25, 1, 34.2), { count: 20, color: 0xff9030, speed: 4, size: 0.2, glow: true, gravity: -2 });
    }
    this.ovenGlint.visible = this.bellsOutFor(s) && !(s.f & F_OVEN);

    // bells hung on the frame
    this.frameBells.forEach((b, i) => { b.visible = i < s.hung; });
    if (s.hung > old.hung && fxOn) {
      audio.play('silverBell', { pos: new THREE.Vector3(FRAME.x, 1.7, FRAME.z), pitch: [0.84, 1, 1.19][s.hung - 1] || 1 });
      this.ring = { t: 0, i: s.hung - 1 };
    }

    // stage changes
    if (s.st !== old.st && fxOn) this.onStage(s, old, who);
    if (s.st >= ST.LANTERNS && s.st < ST.BOSS) { if (W.treeStar) W.treeStar.visible = false; W.treeK = 0.35; }
    else if (s.st < ST.LANTERNS || s.st >= ST.BOSS) { if (W.treeStar && !this.starFly) W.treeStar.visible = true; W.treeK = s.st >= ST.DONE ? 1.6 : 1; }

    // lanterns
    for (const L of this.lanterns) {
      const lit = s.st >= ST.LANTERNS, full = s.souls[L.i] >= s.need || s.st > ST.LANTERNS;
      const k = s.st > ST.LANTERNS ? 1 : Math.min(1, s.souls[L.i] / s.need);
      L.coreM.color.setHex(!lit ? 0x2a4a5a : full ? 0xe0f8ff : 0x4ab0ff);
      L.h.material.opacity = lit ? 0.25 + k * 0.75 : 0;
      L.h.scale.setScalar(1 + k * 1.6);
      L.full = full && lit;
      if (s.souls[L.i] > old.souls[L.i] && fxOn) {
        L.pulse = 1;
        if (!g.isHost && this.auth === false) this.wisp(new THREE.Vector3(L.x + (Math.random() - 0.5) * 8, 1.2, L.z + (Math.random() - 0.5) * 8), L);
        if (s.souls[L.i] >= s.need && old.souls[L.i] < s.need) { audio.play('quest'); hud.toast(`🏮 The ${L.name} lantern is full`, 'power', '#9adfff'); }
      }
    }

    // hidden path: the mittens
    this.mittIce.visible = this.mittensOut(s) && !(s.f & F_MITT);
    this.mantelMitts.visible = !!(s.f & F_HUNG) && !(s.f & F_WARM) && s.st < ST.BOSS;
    this.treeMitts.visible = !!(s.f & F_GIFT) && s.st < ST.DONE;
    if (fxOn) {
      const gained = s.f & ~old.f;
      if (gained & F_MITT) { audio.play('crystal', { pos: this.mittIce.position }); g.fx.sparkle(this.mittIce.position.clone().setY(0.4), 0xffd0d0, 12, 2, 0.25); hud.toast(`🧤 ${who === 'You' ? 'You pried' : who + ' pried'} a pair of tiny red mittens out of the ice`, 'power', '#ffb0b0'); }
      if (gained & F_HUNG) { audio.play('pickup'); hud.toast('🧤 The mittens are drying by the lodge fire', 'power', '#ffb0b0'); }
      if (s.dry === 0 && old.dry > 0) { audio.play('quest'); hud.toast('🧤 The mittens by the fire are warm and dry', 'power', '#ffb0b0'); }
      if (gained & F_WARM) { audio.play('pickup'); hud.toast(`🧤 ${who === 'You' ? 'You took' : who + ' took'} the warm mittens. Bring them with the star`, 'power', '#ffb0b0'); }
      if (gained & F_GIFT) { audio.play('silverBell', { pitch: 1.4 }); g.fx.sparkle(TREE_MITTENS.clone(), 0xffe0a0, 16, 2, 0.3); hud.toast('🧤 The warm mittens are tucked beside the tree', 'power', '#ffb0b0'); }
    }

    // the star
    if (s.forge > 0 && old.forge < 0 && fxOn) { audio.play('forge'); hud.toast('✦ The Star Forge roars', 'power', '#9adfff'); }
    if (s.forge === 0 && old.forge > 0 && fxOn) { audio.play('quest'); hud.toast('⭐ The Frozen Star is ready', 'power', '#9adfff'); }
    if (s.car && s.car !== old.car && fxOn) { audio.play('pickup'); if (s.car !== this.me()) hud.toast(`⭐ ${who} has the Frozen Star`, 'power', '#9adfff'); }
    if (s.drop && !old.drop && fxOn) { audio.play('deny'); hud.toast('⭐ The Frozen Star was dropped!', 'power', '#ff9a9a'); }

    // the Wraith's shield
    if (s.sh && !old.sh && fxOn) {
      audio.play('shield');
      hud.banner('The Wraith shields itself!', 'Shoot its three ice crystals to break the shield', 3, true);
    }
    for (let i = 0; i < 3; i++) {
      const on = !!(s.sh && s.cr & (1 << i)), was = !!(old.sh && old.cr & (1 << i));
      this.crystals[i].g.visible = on; this.crystals[i].beam.visible = on;
      if (was && !on && fxOn) {
        const at = this.crystals[i].g.position.clone();
        g.fx.burst(at, { count: 40, color: 0xbfe8ff, speed: 8, size: 0.2, life: 1, glow: true });
        audio.play('crystal', { pos: at });
      }
    }
    if (!s.sh && old.sh && s.st === ST.BOSS && fxOn) { audio.play('crystal', { pitch: 0.6 }); hud.toast('The shield shatters!', 'power', '#9adfff'); const b = this.boss(); if (b) g.fx.burst(b.center, { count: 60, color: 0x9adfff, speed: 9, size: 0.25, glow: true }); }

    this.updateTag();
  }
  bellsOutFor(s) { return s.st >= ST.BELLS && this.game.map.powered; }

  onStage(s, old, who) {
    const g = this.game, hud = g.hud;
    if (s.st === ST.BELLS) {
      hud.toast(who === 'You' ? '📜 A quest begins…' : `📜 ${who} found a strange letter`, 'power', '#ffe0a0');
      audio.play('quest');
    } else if (s.st === ST.LANTERNS) {
      audio.play('bellPeal');
      g.shake(0.2);
      this.later(0.4, () => hud.banner('The bells ring out across Frostmere', '…and somewhere in the dark, three lanterns flicker awake', 4.5));
      if (this.world.treeStar) this.world.treeStar.visible = false;
    } else if (s.st === ST.FORGE) {
      audio.play('quest');
      hud.banner('The lanterns burn bright', 'Their souls have gone to the Star Forge', 4);
    } else if (s.st === ST.STAR && s.car === this.me()) {
      hud.toast('⭐ You have the Frozen Star. Take it to the great tree!', 'power', '#9adfff');
    } else if (s.st === ST.BOSS) {
      this.starFly = { t: 0, from: this.starPos.clone() };
      audio.play('powerOn');
      hud.banner('The star blazes on the great tree…', 'Something answers it', 3.5);
      this.later(3.6, () => { if (this.s.st === ST.BOSS) { audio.play('boss', { vol: 1.4 }); hud.banner('THE FROST WRAITH DESCENDS', this.s.f & F_GIFT ? 'It falters when it sees the little mittens…' : 'End this, once and for all', 3.5, true); g.shake(0.8); } });
    } else if (s.st === ST.DONE) {
      if (s.f & F_GIFT) {
        // the true ending: the Wraith remembers
        this.later(0.8, () => {
          hud.banner('The Wraith remembers…', 'It takes the little mittens, and melts into warm light', 3.4);
          const top = V(0, 6, 0);
          g.fx.burst(top, { count: 90, color: 0xffd890, speed: 8, size: 0.3, life: 1.8, glow: true, gravity: -1 });
          g.fx.sparkle(TREE_MITTENS.clone(), 0xffe0a0, 30, 4, 0.4);
          audio.play('powerOn');
        });
        this.later(4.4, () => this.reward(s));
      } else this.later(2.6, () => this.reward(s));
    }
  }

  // every player gets the blessing on their own screen
  reward(s) {
    const g = this.game, P = g.player, A = g.arsenal;
    audio.play('bellPeal');
    const warm = !!(s.f & F_GIFT);
    g.hud.banner(warm ? 'SILENT NIGHT · HOLY NIGHT' : 'SILENT NIGHT', `Frostmere is saved${s.time ? ` (quest time ${fmtTime(s.time)})` : ''}. Santa's Blessing: every perk, for good, and fully forged weapons${warm ? ', plus a gift from a grateful ghost' : ''}.`, 7);
    g.perks.blessed = true;
    for (const k of PERK_KEYS) g.perks.owned.add(k);
    g.recalcMaxHp();
    if (!P.downed && !P.dead) P.hp = P.maxHp;
    for (const id of A.carried) { while (A.level[id] < MAX_WLEVEL) A.levelUp(id); A.refill(id, 1, true); }
    A.grenades = A.maxGrenades;
    g.cookies += 5000;
    this.fireworks = 7;
    if (warm) {
      g.cookies += 5000;
      P.armor = P.maxArmor;
      this.fireworks = 12;
      this.later(7.5, () => { const G = g.gifts; if (g.state === 'playing' && !G.open && G.pendingT <= 0 && !g.modal && G.available.length) G.show(); });
    }
    try {
      const rec = JSON.parse(localStorage.getItem('hjh-quest') || '{}');
      rec.done = (rec.done || 0) + 1;
      if (warm) rec.warm = (rec.warm || 0) + 1;
      if (s.time && (!rec.best || s.time < rec.best)) rec.best = s.time;
      localStorage.setItem('hjh-quest', JSON.stringify(rec));
    } catch { /* ignore */ }
  }

  updateTag() {
    const s = this.s, hud = this.game.hud;
    if (!hud) return;
    if (s.st === ST.STAR && s.car === this.me()) hud.questTag('⭐ Carrying the Frozen Star: return it to the great tree');
    else if (s.st === ST.BOSS && s.sh) hud.questTag(`❄ Shoot the ice crystals (${bits(s.cr)} left)`);
    else hud.questTag(null);
  }

  // run something a little later, in game time (pauses with the game, cleared on reset)
  later(t, fn) { this.timers.push({ t, fn }); }

  // ------------------------------------------------------------ souls
  wisp(from, L) {
    const s = this.halo(0x8ad8ff, 0.7, 1);
    s.position.copy(from);
    this.scene.add(s);
    this.wisps.push({ s, from: from.clone(), L, t: 0 });
    audio.play('soul', { pos: from });
  }

  // ------------------------------------------------------------ per frame
  update(dt) {
    const g = this.game, s = this.s, t = g.time;
    for (let i = this.timers.length - 1; i >= 0; i--) { const T = this.timers[i]; if ((T.t -= dt) <= 0) { this.timers.splice(i, 1); T.fn(); } }
    // host: forge timer, the star carrier, the Wraith
    if (this.auth && g.state === 'playing') this.hostUpdate(dt);
    else {
      if (s.forge > 0) s.forge = Math.max(0.01, s.forge - dt);
      if (s.dry > 0) s.dry = Math.max(0.01, s.dry - dt);
    }
    // steam rising off the drying mittens
    if (s.dry > 0 && Math.random() < dt * 6) g.fx.burst(this.mantelMitts.position.clone(), { count: 1, color: 0xffffff, speed: 0.6, size: 0.18, life: 1.2, gravity: -1.5 });

    // chapel bell: sways, then drops when shot
    if (!(s.f & F_SHOT)) {
      const sway = Math.sin(t * 1.3) * 0.08;
      this.chapelBell.position.set(CHAPEL_BELL.x + Math.sin(sway) * 1.4, CHAPEL_BELL.y, CHAPEL_BELL.z);
      this.chapelBell.rotation.z = sway;
      const top = 7, len = top - (CHAPEL_BELL.y + 0.55);
      this.rope.scale.y = len; this.rope.position.set(CHAPEL_BELL.x + Math.sin(sway) * 0.7, CHAPEL_BELL.y + 0.55 + len / 2, CHAPEL_BELL.z); this.rope.rotation.z = sway;
    } else if (this.fall) {
      this.fall.t += dt;
      const k = Math.min(1, this.fall.t / 0.9);
      this.chapelBell.position.set(CHAPEL_BELL.x, CHAPEL_BELL.y - (CHAPEL_BELL.y - 0.05) * k * k, CHAPEL_BELL.z);
      this.chapelBell.rotation.z = k * 1.4;
      if (k >= 1) { this.fall = null; audio.play('silverBell', { pos: CHAPEL_BELL, pitch: 0.7, vol: 0.8 }); g.fx.puff(this.chapelBell.position.clone(), 0xffffff, 6, 0.8); }
    } else { this.chapelBell.position.set(CHAPEL_BELL.x, 0.05, CHAPEL_BELL.z); this.chapelBell.rotation.z = 1.4; }
    // bells only show with the power on and the quest started
    const out = this.bellsOut();
    this.chapelBell.visible = out && !(s.f & F_CHAPEL);
    this.rope.visible = out && !(s.f & F_SHOT);
    this.pondBell.visible = out && !(s.f & F_POND);
    this.ovenGlint.visible = out && !(s.f & F_OVEN);
    this.ovenGlint.material.opacity = 0.5 + Math.sin(t * 4) * 0.35;
    for (const b of [this.chapelBell, this.pondBell]) b.userData.halo.material.opacity = 0.25 + Math.sin(t * 2.5) * 0.15;
    this.letter.children[2].material.opacity = 0.2 + Math.sin(t * 2) * 0.12;
    // a hung bell swings for a moment after it rings
    if (this.ring) {
      this.ring.t += dt;
      const b = this.frameBells[this.ring.i];
      if (b) b.rotation.z = Math.sin(this.ring.t * 9) * 0.5 * Math.max(0, 1 - this.ring.t / 2);
      if (this.ring.t > 2) this.ring = null;
    }

    // lanterns
    for (const L of this.lanterns) {
      L.pulse = Math.max(0, L.pulse - dt * 2);
      L.core.scale.setScalar(1 + L.pulse * 0.8 + (s.st >= ST.LANTERNS ? Math.sin(t * 3 + L.i) * 0.08 : 0));
      L.beam.material.opacity = L.full && s.st <= ST.FORGE ? 0.12 + Math.sin(t * 2 + L.i) * 0.04 : 0;
    }
    // soul wisps
    for (let i = this.wisps.length - 1; i >= 0; i--) {
      const w = this.wisps[i];
      w.t += dt / 0.9;
      const k = Math.min(1, w.t);
      const to = new THREE.Vector3(w.L.x, 1.95, w.L.z);
      w.s.position.lerpVectors(w.from, to, k * k * (3 - 2 * k));
      w.s.position.y += Math.sin(k * Math.PI) * 2.2;
      if (k >= 1) { this.scene.remove(w.s); w.s.material.dispose(); this.wisps.splice(i, 1); w.L.pulse = 1; }
    }

    // the star: in the forge, carried, dropped, or flying to the tree
    this.updateStar(dt);

    // the Wraith: shield bubble and crystal beams
    const boss = s.st === ST.BOSS ? this.boss() : null;
    this.shield.visible = !!(boss && s.sh);
    if (this.shield.visible) {
      const r = boss.T.height * boss.scale * 0.6;
      this.shield.position.copy(boss.center);
      this.shield.scale.setScalar(r * (1 + Math.sin(t * 6) * 0.03));
      this.shield.rotation.y += dt * 0.8; this.shield.rotation.x += dt * 0.3;
    }
    this.crystals.forEach((c, i) => {
      if (!c.g.visible) return;
      c.g.position.y = 2.6 + Math.sin(t * 2 + i * 2) * 0.25;
      c.c.rotation.y += dt * 1.5;
      if (boss) {
        const a = c.g.position, b = boss.center, L = a.distanceTo(b);
        c.beam.visible = true;
        c.beam.position.lerpVectors(a, b, 0.5);
        c.beam.scale.set(1, L, 1);
        c.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      } else c.beam.visible = false;
    });

    // victory fireworks over the square
    if (this.fireworks > 0) {
      this.fireworks -= dt;
      if (Math.random() < dt * 5) {
        const p = new THREE.Vector3(TREE.x + (Math.random() - 0.5) * 30, 14 + Math.random() * 8, TREE.z + (Math.random() - 0.5) * 30);
        const c = [0xffd040, 0xff4060, 0x60ff90, 0x60c0ff, 0xffffff][(Math.random() * 5) | 0];
        g.fx.burst(p, { count: 50, color: c, speed: 9, size: 0.28, life: 1.6, glow: true, gravity: 3, up: 0 });
        audio.play('explode', { pos: p, vol: 0.25 });
      }
    }
  }

  updateStar(dt) {
    const g = this.game, s = this.s, star = this.star, t = g.time;
    const F = this.forgeSpot;
    let show = false;
    if (this.starFly) {
      const f = this.starFly;
      f.t += dt / 2.2;
      const k = Math.min(1, f.t);
      const top = this.world.treeStar ? this.world.treeStar.getWorldPosition(new THREE.Vector3()) : V(0, 13, 0);
      this.starPos.lerpVectors(f.from, top, k * k * (3 - 2 * k));
      this.starPos.y += Math.sin(k * Math.PI) * 4;
      show = true;
      if (k >= 1) {
        this.starFly = null; show = false;
        if (this.world.treeStar) this.world.treeStar.visible = true;
        g.fx.burst(top, { count: 80, color: 0xbfe8ff, speed: 10, size: 0.3, life: 1.4, glow: true, gravity: 2 });
        g.fx.sparkle(top, 0xffffff, 30, 6, 0.4);
        g.shake(0.4);
      }
    } else if (s.st === ST.FORGE && s.forge >= 0) {
      this.starPos.set(F.x, 2.9 + Math.sin(t * 2) * 0.1, F.z);
      show = true;
      star.scale.setScalar(s.forge > 0 ? 0.5 + (1 - s.forge / FORGE_TIME) * 0.5 : 1);
      if (s.forge > 0 && Math.random() < dt * 20) g.fx.burst(this.starPos.clone(), { count: 1, color: 0x9adfff, speed: 2, size: 0.15, glow: true, gravity: -2, life: 0.5 });
    } else if (s.st === ST.STAR) {
      star.scale.setScalar(1);
      if (s.drop) { this.starPos.set(s.drop[0], 0.7 + Math.sin(t * 3) * 0.1, s.drop[1]); show = true; }
      else if (s.car && s.car !== this.me()) {
        const r = g.mp?.remotes.get(s.car);
        if (r) { this.starPos.set(r.pos.x, r.pos.y + 2.5 + Math.sin(t * 3) * 0.08, r.pos.z); show = true; }
      }
    }
    star.visible = show;
    if (show) { star.position.copy(this.starPos); star.rotation.y += dt * 2; }
  }

  hostUpdate(dt) {
    const g = this.game, s = this.s;
    if (s.st === ST.FORGE && s.forge > 0) {
      s.forge -= dt;
      if (s.forge <= 0) this.commit({ ...s, forge: 0 });
    }
    if (s.dry > 0) {
      s.dry -= dt;
      if (s.dry <= 0) this.commit({ ...s, dry: 0 });
    }
    // the carrier went down or left: the star falls where they were
    if (s.st === ST.STAR && s.car && !s.drop) {
      let drop = null;
      if (s.car === this.me()) { const P = g.player; if (P.downed || P.dead) drop = [P.pos.x, P.pos.z]; }
      else {
        const r = g.mp?.remotes.get(s.car);
        if (!r) drop = [0, -6];
        else if (r.s !== 0) drop = [r.pos.x, r.pos.z];
      }
      if (drop) this.commit({ ...s, car: '', drop: drop.map((v) => Math.round(v * 10) / 10) });
    }
    if (s.st === ST.BOSS) {
      if (!this.bossSpawned) {
        this.bossT -= dt;
        if (this.bossT <= 0) this.spawnBoss();
      } else {
        const b = this.boss();
        if (b && !s.sh && s.ph < (s.f & F_GIFT ? 1 : PHASES.length) && b.hp / b.maxHp < PHASES[s.ph]) {
          this.commit({ ...s, sh: 1, cr: 7, ph: s.ph + 1 });
          g.waves.summon('frostling', 2 + g.playerCount(), b.pos);
        }
        // the Wraith left without dying (it shouldn't): bring it back
        if (!b && this.bossSpawned && s.st === ST.BOSS && !this.respawnT) this.respawnT = 3;
        if (this.respawnT && (this.respawnT -= dt) <= 0) { this.respawnT = 0; if (!this.boss() && this.s.st === ST.BOSS) this.spawnBoss(); }
      }
    }
  }
  spawnBoss() {
    const g = this.game, W = g.waves;
    this.bossSpawned = true;
    if (!W.p) W.p = W.params(Math.max(1, W.wave));
    const at = V(0, 0, -7.5);
    g.fx.puff(at.clone().setY(1), 0xbfe8ff, 30, 3, 1.6);
    g.fx.burst(at.clone().setY(1), { count: 60, color: 0xd8f2ff, speed: 10, size: 0.3, life: 1.2, glow: true });
    const e = W.spawn('wraith', at, { hpMul: 1 + 0.6 * (g.playerCount() - 1) });
    W.bosses.push(e);
    g.hud.bossBar(e);
  }

  // ------------------------------------------------------------ online
  netState() {
    const s = this.s;
    return [s.st, s.f, s.hung, s.souls, s.need, s.forge < 0 ? -1 : Math.round(s.forge * 10) / 10, s.car, s.drop || 0, s.sh, s.cr, s.ph, s.time, s.dry < 0 ? -1 : Math.round(s.dry * 10) / 10];
  }
  applyNet(q) {
    if (!Array.isArray(q)) return;
    const [st, f, hung, souls, need, forge, car, drop, sh, cr, ph, time, dry = -1] = q;
    const n = { st, f, hung, souls: [...souls], need, forge, car, drop: drop || null, sh, cr, ph, time, dry };
    const o = this.s;
    if (o.st === n.st && o.f === n.f && o.hung === n.hung && o.souls.join() === n.souls.join() && o.car === n.car && String(o.drop) === String(n.drop) && o.sh === n.sh && o.cr === n.cr && (o.forge < 0) === (n.forge < 0) && (o.forge === 0) === (n.forge === 0) && (o.dry < 0) === (n.dry < 0) && (o.dry === 0) === (n.dry === 0)) {
      if (n.forge > 0) o.forge = n.forge;
      if (n.dry > 0) o.dry = n.dry;
      return;
    }
    this.s = n;
    this.apply(n, false, o);
  }

  // ------------------------------------------------------------ the pause screen's quest log
  log() {
    const s = this.s;
    if (s.st === ST.LETTER) return '';
    const row = (done, text) => `<li class="${done ? 'done' : ''}">${done ? '✔' : '•'} ${text}</li>`;
    const out = [row(true, 'Read the naughty letter')];
    const found = bits(s.f & 7);
    out.push(row(found >= 3, `Find the three silver bells (${found}/3)${!this.game.map.powered && found < 3 ? ' · they only shine with the power on' : ''}`));
    out.push(row(s.hung >= 3, `Hang them by the Star Forge (${s.hung}/3)`));
    if (s.st >= ST.LANTERNS) out.push(row(s.st > ST.LANTERNS, `Feed the soul lanterns (${s.souls.map((v) => Math.min(v, s.need)).join(' · ')} of ${s.need})`));
    if (s.st >= ST.FORGE) out.push(row(s.st > ST.FORGE, 'Forge the Frozen Star'));
    if (s.st >= ST.STAR) out.push(row(s.st > ST.STAR, 'Return it to the great tree'));
    if (s.f & F_MITT) {
      out.push(row(!!(s.f & F_WARM), `Warm the child's mittens by the lodge fire${s.dry > 0 ? ` (${Math.ceil(s.dry)}s)` : ''}`));
      out.push(row(!!(s.f & F_GIFT), 'Give them to the great tree with the star'));
    }
    if (s.st >= ST.BOSS) out.push(row(s.st > ST.BOSS, 'Defeat the Frost Wraith'));
    if (s.st >= ST.DONE) out.push(`<li class="done">★ Quest complete${s.time ? ` in ${fmtTime(s.time)}` : ''}!</li>`);
    else out.push('<li class="unk">• ???</li>');
    return `<b>🔔 Silent Night</b><ul>${out.join('')}</ul>`;
  }
}
