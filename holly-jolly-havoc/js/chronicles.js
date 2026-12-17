// Frostmere Chronicles — six hidden music boxes scattered across the village.
// Each holds a lore entry about the events that led to the Silent Night quest.
// Find one and press E to read it; collect all six to uncover the full story
// and earn a cookie bonus.
//
// Chronicles register themselves as 'quest'-kind stations so the existing
// interact system picks them up for free. They are dynamic objects (never
// merged) and reset each new run.
import * as THREE from 'three';
import { mat, mesh } from './materials.js';
import { TX } from './textures.js';
import { audio } from './audio.js';
import { remap } from './layout.js';

// ------------------------------------------------------------------ lore data
// Positions are chosen to be inside each zone but away from existing stations.
// (positions are in the original map's coordinates, moved into the bigger grid below)
const ENTRIES = [
  {
    id: 'square', zone: 'Town Square', x: 8, z: 9,
    title: 'A Damp Journal',
    html: `
<p><i>Journal of Aldric Snowcroft, Day 342:</i></p>
<p>The great star has gone dark for the first time in living memory. We've tried relighting it with every candle in the village but it won't respond to ordinary flame.</p>
<p>Old Mira says it only brightens when it <b>hears bells</b> — three in harmony, the way they rang on the founding night. Silver ones, she insists. Something about the metal's memory.</p>
<p>I don't understand her old ways, but the star being dark scares me more than I'll admit.</p>`,
  },
  {
    id: 'factory', zone: 'Toy Factory', x: -29, z: -27,
    title: 'A Production Log',
    html: `
<p><i>Toy Factory Log — Wrenchmaster Bramble, Final Entry:</i></p>
<p>Third shift gone and I still hear it. Inside the walls. Not mice — something that breathes wrong, slow and cold.</p>
<p>Night-frost started in zone three two days after the star went dark. Everything froze solid, even the candy that shouldn't. Sending the workers home early.</p>
<p>If anyone finds this book: <b>don't stay in the factory past sundown.</b> It listens.</p>`,
  },
  {
    id: 'chapel', zone: 'Frost Chapel', x: 27, z: -27,
    title: 'An Annotated Hymn Book',
    html: `
<p><i>Written in the margins of Hymn 44, 'Come Ye Faithful of the Frost':</i></p>
<p>The Wraith is not a demon. It is what comes when warmth leaves a place entirely — not an absence, but a <b>presence</b>. The old texts call it a Memory of Cold.</p>
<p>Its one weakness is light it recognises: the fire it once loved before it forgot what love was. When the great star blazes again, it will remember what it was.</p>
<p>Whether it wants to remember is a different question. Perhaps it only needs something <b>warm</b> to hold.</p>
<p class="sig">— Prior Vesper</p>`,
  },
  {
    id: 'pond', zone: 'Frozen Pond', x: -19, z: 1.5, sink: 0.09,
    title: "A Child's Drawing",
    html: `
<p><i>(A drawing in a waterproof pouch, found frozen into the pond's edge. On the back, in a child's handwriting:)</i></p>
<p>I saw the frost monster last night. It doesn't walk on the snow — it goes <i>through</i> it. It looked at me and I think it used to be a person, because it had <b>sad eyes</b>, not angry ones.</p>
<p>I left my mittens by the pond so it would have something warm to touch.</p>
<p>They were gone in the morning.</p>`,
  },
  {
    id: 'depot', zone: 'Reindeer Depot', x: 31, z: 1.8,
    title: "A Stablehand's Letter",
    html: `
<p><i>Fenn Brightwater, Head Stablehand — Letter, unsent:</i></p>
<p>The reindeer won't leave the barn. Nine of them, the strongest in the county, and not one will step onto the snow.</p>
<p>I looked it up in the old almanac: <i>'When animals neither flee nor freeze but push inward, they are protecting something.'</i></p>
<p>I don't know what they're protecting. <b>I've started sleeping in the barn too.</b></p>`,
  },
  {
    id: 'cabin', zone: "Woodcutter's Lodge", x: -23.2, z: 25.3,
    title: 'The Last Entry',
    final: true,
    html: `
<p><i>(This is the elf's own writing. The final journal entry.)</i></p>
<p>If you found all of them, then you're exactly who I hoped would come.</p>
<p>The Frost Wraith was my fault. I went into the old chamber beneath the forge and took what was sealed there — I thought it was treasure. When I realised what I'd done I scattered the pages of the unsealing ritual, left clues I thought only the right person would follow.</p>
<p><b>The bells will work. The lanterns will work. The forge will work.</b> I believe it.</p>
<p>Please finish what I couldn't. I'm sorry about the oven.</p>
<p class="sig">— Pepper Nib, Formerly Chief Artificer</p>`,
  },
].map((e) => ({ ...e, ...remap(e.x, e.z) }));

// ---------------------------------------------------------------- 3D model
function buildMusicBox() {
  const wood  = mat('planks', { color: 0x5a3522, roughness: 0.75 });
  const metal = mat('metal',  { color: 0x8a8e98, metalness: 0.85, roughness: 0.35 });
  const root  = new THREE.Group();

  // wooden case
  root.add(mesh(new THREE.BoxGeometry(0.52, 0.2, 0.42), wood));

  // turntable plate
  const plate = mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.025, 16), metal);
  plate.position.y = 0.213;
  root.add(plate);

  // the record — spins when unfound
  const record = mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.022, 20),
    mat(null, { color: 0x151520, roughness: 0.6, metalness: 0.15 }));
  record.position.y = 0.238;
  root.add(record);                     // children[2] ← spinning disc

  // red label at centre
  const label = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.023, 12),
    mat(null, { color: 0xc0182a, roughness: 0.5 }));
  label.position.y = 0.24;
  root.add(label);

  // spindle
  const spindle = mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.1, 8), metal);
  spindle.position.y = 0.3;
  root.add(spindle);

  // tone arm
  const arm = mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.38, 6), metal);
  arm.position.set(0.1, 0.33, -0.07);
  arm.rotation.z = -0.95;
  arm.rotation.y = 0.3;
  root.add(arm);

  // horn (open-ended cone flared outward)
  const hornGeo = new THREE.ConeGeometry(0.145, 0.28, 13, 1, true);
  const hornMat = new THREE.MeshStandardMaterial({
    color: 0xc8a040, metalness: 0.72, roughness: 0.38, side: THREE.DoubleSide,
  });
  const horn = new THREE.Mesh(hornGeo, hornMat);
  horn.position.set(0.29, 0.44, -0.17);
  horn.rotation.z = -0.98;
  horn.rotation.y = 0.3;
  root.add(horn);

  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return root;
}

// ----------------------------------------------------------------- class
const REC_KEY = 'hjh-chronicles';
export function loadChronicleRecord() {
  try { return JSON.parse(localStorage.getItem(REC_KEY) || 'null') || { seen: [], done: 0 }; } catch { return { seen: [], done: 0 }; }
}
export const CHRONICLE_COUNT = ENTRIES.length;

export class Chronicles {
  constructor(game) {
    this.game         = game;
    this.scene        = game.scene;
    this.found        = new Set();
    this.total        = ENTRIES.length;
    this._objs        = [];
    this._completionT = 0;
    this._build();
  }

  _dyn(o) { o.userData.dynamic = true; this.scene.add(o); return o; }

  // the final entry only turns up once the other five have been read
  unlocked(E) { return !E.final || this.found.size >= this.total - 1; }

  _build() {
    for (const E of ENTRIES) {
      const root = buildMusicBox();
      // only the case casts: the rest is too small to see in the moon's shadow map
      root.children.forEach((c, i) => { if (i > 0) c.traverse((o) => { o.castShadow = false; }); });
      root.position.set(E.x, -(E.sink || 0), E.z);
      // deterministic rotation so each box faces a slightly different direction
      root.rotation.y = ((E.x * 2.3 + E.z * 1.7) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      this._dyn(root);

      // ambient glow sprite
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: TX.glow, color: 0xffe8a0, transparent: true,
        depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5,
      }));
      glow.scale.setScalar(0.95);
      glow.position.set(E.x, 0.65, E.z);
      this._dyn(glow);

      const disc = root.children[2];   // the record mesh (see buildMusicBox)
      this._objs.push({ E, root, glow, disc });

      // register as an interactive station: the interact() loop handles
      // 'quest'-kind stations with an active() + describe() contract
      this.game.map.stations.push({
        kind:     'quest',
        x: E.x,  z: E.z,
        use:      new THREE.Vector3(E.x, 0, E.z),
        r:        2.0,
        pri:      0.02,
        active:   () => this.unlocked(E),
        describe: () => ({
          text: this.found.has(E.id)
            ? `📖 Read "${E.title}" again`
            : `📖 Frostmere Chronicle: "${E.title}"`,
          act: () => this._read(E),
        }),
      });
    }
  }

  _read(E) {
    const g     = this.game;
    if (!this.unlocked(E)) return;
    const isNew = !this.found.has(E.id);
    this.found.add(E.id);

    // show lore in the same letter panel the quest uses
    const header = `<p><i>${E.zone} · Chronicle ${this.found.size} of ${this.total}</i></p>`;
    g.hud.letter(header + E.html);
    audio.play('letter');

    if (!isNew) return;
    g.hud.toast(`📖 Chronicle ${this.found.size}/${this.total}: "${E.title}"`, 'power', '#ffe8a0');
    this._save(false);
    if (this.found.size === this.total - 1 && !this.found.has('cabin')) {
      this.game.quest?.later?.(2.5, () => g.hud.toast("🎶 A music box starts playing somewhere in the Woodcutter's Lodge…", 'power', '#ffe8a0'));
    }
    // the reward fires a few seconds later so the final entry can be read first
    if (this.found.size === this.total) this._completionT = 5.0;
  }

  // every entry ever read is kept, so the main menu can show lifetime progress
  _save(complete) {
    try {
      const rec = loadChronicleRecord();
      rec.seen = [...new Set([...(rec.seen || []), ...this.found])];
      if (complete) rec.done = (rec.done || 0) + 1;
      localStorage.setItem(REC_KEY, JSON.stringify(rec));
    } catch { /* ignore */ }
  }

  // cheat menu: read every entry at once
  findAll() {
    for (const E of ENTRIES) this.found.add(E.id);
    this._completionT = 0.5;
  }

  reset() {
    this.found.clear();
    this._completionT = 0;
  }

  // the pause screen's list
  log() {
    const rows = ENTRIES.map((E) => {
      if (this.found.has(E.id)) return `<li class="done">✔ ${E.title} <small>· ${E.zone}</small></li>`;
      if (!this.unlocked(E)) return '<li class="unk">• ???</li>';
      return `<li>• ??? <small>· ${E.zone}</small></li>`;
    });
    return `<b>📖 Frostmere Chronicles (${this.found.size}/${this.total})</b><ul>${rows.join('')}</ul>`;
  }

  update(dt) {
    const g = this.game, t = g.time;

    // completion banner + reward (delayed so the final entry can be read first)
    if (this._completionT > 0) {
      this._completionT -= dt;
      if (this._completionT <= 0) {
        this._completionT = 0;
        if (g.state === 'playing') {
          g.hud.banner('All Chronicles Found',
            "Pepper Nib's story is complete. +1,000 cookies.", 5);
          g.cookies += 1000;
          g.score   += 1000;
          audio.play('bellPeal');
          if (!g.cheated) this._save(true);
        }
      }
    }

    for (const obj of this._objs) {
      const open = this.unlocked(obj.E);
      obj.root.visible = open;
      obj.glow.visible = open;
      if (!open) continue;
      const found = this.found.has(obj.E.id);
      // glow fades out once found; pulses gently while undiscovered
      obj.glow.material.opacity = found
        ? 0.07
        : 0.26 + Math.sin(t * 2.5 + obj.E.x) * 0.13;
      // record spins while the box hasn't been read
      if (!found) obj.disc.rotation.y += dt * 1.6;
    }
  }
}
