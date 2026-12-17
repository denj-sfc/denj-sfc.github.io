// The village at run time: which zones are open, doors, barricades, the power,
// perk machines, wall-buys, the Mystery Present, the Star Forge and the rest.
// Online, the host owns the shared state (doors, power, boards, where the present
// is) and sends it out twice a second; buying and rolling stay personal.
import * as THREE from 'three';
import { ZONES, ZONE_KEYS, DOORS, GROUND, PERK_SPOTS, WALL_BUYS, BOX_SPOTS, POWER_SPOT, FORGE_SPOT, SWEATER_SPOT, BOMBS_SPOT, BOARDS, WIN_W, WIN_SILL, zoneAt } from './layout.js';
import { PERKS, PERK_KEYS, PERK_LIMIT } from './perks.js';
import { WEAPONS, WEAPON_ORDER, worldGun, MAX_WLEVEL, FORGE_COSTS, BOX_WEIGHTS } from './weapons.js';
import { mat, glowMat, mesh, makePresent, tiledBox, roundedBox, projectUV } from './materials.js';
import { signTexture, buildHearth } from './world.js';
import { TX } from './textures.js';
import { audio } from './audio.js';

export const BOX_COST = 950;
const FORGE_STAR_Y = 2.45;

// A London-pattern anvil in side view (x along its length, horn towards +x), extruded
// and then pinched: the waist narrows and the horn tapers to a rounded point.
function anvilGeometry() {
  const sh = new THREE.Shape();
  sh.moveTo(-0.3, 0); sh.lineTo(0.3, 0); sh.lineTo(0.28, 0.06);
  sh.quadraticCurveTo(0.13, 0.09, 0.12, 0.2); sh.lineTo(0.2, 0.26);
  sh.quadraticCurveTo(0.38, 0.29, 0.54, 0.355); sh.quadraticCurveTo(0.565, 0.37, 0.54, 0.38);
  sh.quadraticCurveTo(0.4, 0.42, 0.24, 0.42); sh.lineTo(-0.4, 0.42); sh.lineTo(-0.43, 0.4); sh.lineTo(-0.43, 0.33);
  sh.lineTo(-0.16, 0.3); sh.quadraticCurveTo(-0.12, 0.12, -0.28, 0.06); sh.lineTo(-0.3, 0);
  const D = 0.24, g = new THREE.ExtrudeGeometry(sh, { depth: D, steps: 1, curveSegments: 6, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2 });
  g.translate(0, 0, -D / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    let k = 1;
    if (x > 0.2) k = 1 - Math.min(1, (x - 0.2) / 0.36) * 0.8;
    else if (y > 0.05 && y < 0.3 && x > -0.17) k = 0.62 + 0.38 * Math.abs(y - 0.17) / 0.13;
    if (y < 0.05) k = 1.2;
    p.setZ(i, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}
const REBUILD_TIME = 0.5;
const REBUILD_PAY = 10, REBUILD_CAP = 30;    // cookies per board, boards paid per wave
const hex = (c) => '#' + c.toString(16).padStart(6, '0');
const ck = (n) => `${n.toLocaleString()} 🍪`;

export class MapState {
  constructor(game) {
    this.game = game;
    this.world = game.world;
    this.scene = game.scene;
    this.stations = [];
    this.netT = 0;
    this.prompt = null;
    this.rebuildT = 0;
    this.plankAnims = [];
    this.buildPerks();
    this.buildWallBuys();
    this.buildBox();
    this.buildForge();
    this.buildPower();
    this.buildSweater();
    this.buildBombs();
    this.active = new Set(['square']);
  }

  // a group standing at a spot, facing into its zone
  placed(spot, h = 0) {
    const g = new THREE.Group();
    g.position.set(spot.x, h, spot.z);
    g.rotation.y = Math.atan2(spot.f[0], spot.f[1]);
    this.scene.add(g);
    return g;
  }
  station(kind, spot, extra = {}) {
    const s = { kind, x: spot.x, z: spot.z, f: spot.f, use: new THREE.Vector3(spot.x + spot.f[0] * 1.1, 0, spot.z + spot.f[1] * 1.1), zone: zoneAt(spot.x + spot.f[0], spot.z + spot.f[1]), ...extra };
    this.stations.push(s);
    return s;
  }
  // collider for a station footprint (w across, d deep), in world axes
  footprint(spot, w, d, h = 2.4) {
    const along = Math.abs(spot.f[0]) > 0.5;
    this.world.addCollider(spot.x, 0, spot.z, along ? d : w, h, along ? w : d);
  }

  // ------------------------------------------------------------ builders
  buildPerks() {
    // vending machines: a lacquered steel cabinet with rounded edges, chrome trim, the
    // sign lit behind a glass front and a dark dispenser recess
    const trim = mat('gold', { metalness: 0.9, roughness: 0.28 });
    const chrome = mat('metal', { color: 0xf0f2f6, metalness: 1, roughness: 0.18 });
    const dark = mat('polymer', { color: 0x16161c, roughness: 0.7 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.04, roughness: 0.03, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02, depthWrite: false });
    for (const k of PERK_KEYS) {
      const P = PERKS[k], spot = PERK_SPOTS[k];
      const g = this.placed(spot);
      const body = mat('paint', { color: new THREE.Color(P.color).multiplyScalar(0.8).getHex(), metalness: 0.2, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.12 });
      const W = 1.3, H = 2.3, D = 0.9;
      const cab = mesh(projectUV(roundedBox(W, H, D, 0.07, 3), 0.6), body); cab.position.y = H / 2; g.add(cab);
      const top = mesh(projectUV(roundedBox(W + 0.1, 0.12, D + 0.1, 0.04), 0.3), trim); top.position.y = H; g.add(top);
      const base = mesh(projectUV(roundedBox(W + 0.1, 0.12, D + 0.1, 0.04), 0.3), trim); base.position.y = 0.06; g.add(base);
      // chrome strips down the front corners
      for (const e of [-1, 1]) { const st = mesh(projectUV(roundedBox(0.05, H - 0.2, 0.05, 0.02), 0.3), chrome); st.position.set(e * (W / 2 - 0.01), H / 2, D / 2 - 0.01); g.add(st); }
      const panelM = new THREE.MeshStandardMaterial({ map: signTexture(`${P.icon} ${P.name}`, P.desc, { w: 512, h: 512, bg: hex(new THREE.Color(P.color).multiplyScalar(0.35).getHex()), fg: '#fff6e0', accent: hex(P.color) }), emissive: 0xffffff, emissiveMap: null, emissiveIntensity: 0.14, roughness: 0.3 });
      panelM.emissiveMap = panelM.map;
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.26, 1.15), panelM);
      panel.position.set(0, 1.55, D / 2 + 0.006); g.add(panel);
      // the panel sits in a chrome frame behind glass
      const fw = W - 0.2, fh = 1.21;
      for (const [bw, bh, bx, by] of [[fw, 0.04, 0, 1.55 + fh / 2], [fw, 0.04, 0, 1.55 - fh / 2], [0.04, fh, -fw / 2, 1.55], [0.04, fh, fw / 2, 1.55]]) {
        const b = mesh(roundedBox(bw, bh, 0.05, 0.015), chrome); b.position.set(bx, by, D / 2 + 0.01); g.add(b);
      }
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(fw - 0.02, fh - 0.02), glass); pane.position.set(0, 1.55, D / 2 + 0.03); g.add(pane);
      const slot = mesh(roundedBox(0.66, 0.4, 0.08, 0.03), chrome); slot.position.set(0, 0.55, D / 2 - 0.01); g.add(slot);
      const hole = mesh(roundedBox(0.58, 0.32, 0.08, 0.02), dark); hole.position.set(0, 0.55, D / 2 + 0.005); g.add(hole);
      // vent slots low on each side
      for (const e of [-1, 1]) for (let i = 0; i < 5; i++) { const v = mesh(roundedBox(0.02, 0.03, 0.5, 0.008), dark); v.position.set(e * W / 2, 0.35 + i * 0.07, 0); g.add(v); }
      const lampM = new THREE.MeshStandardMaterial({ color: P.color, emissive: P.color, emissiveIntensity: 0.05, roughness: 0.2 });
      const dome = mesh(new THREE.SphereGeometry(0.22, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), lampM); dome.position.y = H + 0.06; g.add(dome);
      const bottle = mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.32, 10), lampM); bottle.position.set(0, 0.55, D / 2 + 0.02); g.add(bottle);
      // the price, on a little sign on top
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.3), new THREE.MeshBasicMaterial({ map: signTexture(P.mpCost ? `${P.cost} / ${P.mpCost}` : `${P.cost}`, '', { w: 256, h: 86 }), toneMapped: false }));
      sign.position.set(0, H + 0.45, 0.1); g.add(sign);
      this.footprint(spot, W + 0.1, D + 0.1);
      this.station('perk', spot, { perk: k, mats: [panelM, lampM] });
    }
  }

  buildWallBuys() {
    for (const wb of WALL_BUYS) {
      const g = this.placed(wb, 1.45);
      const board = mesh(tiledBox(1.9, 1.0, 0.08, 1.2), mat('planks', { color: 0x7a5236 }));
      g.add(board);
      // chalk-white outline glow behind the gun
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.6), new THREE.MeshBasicMaterial({ map: TX.glow, color: 0xffe0a0, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.position.set(0, 0.08, 0.05); g.add(glow);
      // sized to fill the board whatever its length (a revolver as much as a machine gun)
      const gun = worldGun(wb.id).g;
      const box = new THREE.Box3().setFromObject(gun), c = box.getCenter(new THREE.Vector3());
      const s = Math.min(2.4, 1.6 / (box.max.z - box.min.z));
      gun.scale.setScalar(s);
      gun.rotation.y = -Math.PI / 2;
      gun.position.set(s * c.z, 0.04 - s * c.y, 0.18);
      g.add(gun);
      const label = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.42), new THREE.MeshBasicMaterial({ map: signTexture(WEAPONS[wb.id].name, `${wb.price} · ammo ${this.ammoCost(wb.id, 1, wb.price)}`, { w: 512, h: 144 }), toneMapped: false }));
      label.position.set(0, -0.72, 0.06); g.add(label);
      this.station('wall', wb, { weapon: wb.id, price: wb.price });
    }
  }
  ammoCost(id, level = this.game.arsenal?.level[id] ?? 1, price = WALL_BUYS.find((w) => w.id === id)?.price ?? WEAPONS[id].price) {
    return Math.round((price / 2) * (level > 1 ? 2.5 : 1) / 50) * 50;
  }

  buildBox() {
    // a faint marker everywhere the present can turn up
    const rug = mat('knit', { color: 0x8a1a22, polygonOffset: true, polygonOffsetFactor: -4 });
    for (const s of BOX_SPOTS) {
      const r = mesh(new THREE.PlaneGeometry(2.6, 1.4), rug, { cast: false });
      r.rotation.x = -Math.PI / 2; r.rotation.z = -Math.atan2(s.f[0], s.f[1]);
      r.position.set(s.x + s.f[0] * 0.1, 0.02, s.z + s.f[1] * 0.1);
      this.scene.add(r);
    }
    const g = new THREE.Group();
    g.userData.dynamic = true;
    this.scene.add(g);
    const wrap = mat('wrap_gold', { roughness: 0.45 });
    const ribbon = mat(null, { color: 0xb3121f, roughness: 0.35, metalness: 0.3 });
    const body = mesh(new THREE.BoxGeometry(2.0, 0.85, 0.9), wrap); body.position.y = 0.425; g.add(body);
    for (const [w, d] of [[2.02, 0.14], [0.14, 0.92]]) { const rb = mesh(new THREE.BoxGeometry(w, 0.86, d), ribbon); rb.position.y = 0.425; g.add(rb); }
    const q = new THREE.MeshBasicMaterial({ map: signTexture('?', '', { w: 128, h: 128, bg: '#2a0a10', fg: '#ffe070', accent: '#ffe070' }), toneMapped: false });
    for (const e of [-1, 1]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.45), q); m.position.set(e * 0.6, 0.45, 0.452); g.add(m); }
    const lid = new THREE.Group(); lid.position.set(0, 0.85, -0.45); g.add(lid);
    const lidBox = mesh(new THREE.BoxGeometry(2.08, 0.16, 0.96), wrap); lidBox.position.set(0, 0.08, 0.45); lid.add(lidBox);
    const lidRib = mesh(new THREE.BoxGeometry(0.16, 0.17, 0.98), ribbon); lidRib.position.set(0, 0.08, 0.45); lid.add(lidRib);
    for (const a of [0.6, -0.6]) { const loop = mesh(new THREE.TorusGeometry(0.2, 0.06, 6, 12), ribbon); loop.position.set(0, 0.27, 0.45); loop.rotation.set(0.3, a + Math.PI / 4, 0); loop.scale.set(1, 1, 0.5); lid.add(loop); }
    // a pillar of light so you can find it from across the village
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 40, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0x9adfff, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false }));
    beam.position.y = 20; g.add(beam);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.0), new THREE.MeshBasicMaterial({ map: TX.glow, color: 0xffe0a0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    glow.position.set(0, 1.4, 0); g.add(glow);
    const show = new THREE.Group(); show.position.set(0, 1.35, 0); g.add(show);
    const coal = mesh(new THREE.DodecahedronGeometry(0.28, 0), mat(null, { color: 0x1a1a1a, roughness: 0.9, flatShading: true }));
    coal.visible = false; show.add(coal);
    this.box = { g, lid, beam, glow, show, coal, models: {}, spot: 0, state: 'idle', t: 0, uses: 0, weapon: null, mine: false };
    this.boxCol = this.world.addCollider(0, 0, 0, 2.0, 1.0, 0.9, { noNav: true });
    this.placeBox(0);
    this.station('box', BOX_SPOTS[0], { dynamic: true });
  }
  boxModel(id) {
    const B = this.box;
    if (!B.models[id]) {
      const m = worldGun(id).g;
      m.scale.setScalar(1.7);
      m.rotation.y = Math.PI / 2;
      m.visible = false;
      B.show.add(m);
      B.models[id] = m;
    }
    return B.models[id];
  }
  placeBox(i) {
    const B = this.box, s = BOX_SPOTS[i];
    B.spot = i;
    B.g.position.set(s.x, 0, s.z);
    B.g.rotation.y = Math.atan2(s.f[0], s.f[1]);
    const along = Math.abs(s.f[0]) > 0.5;
    const w = along ? 0.95 : 2.05, d = along ? 2.05 : 0.95;
    Object.assign(this.boxCol, { minX: s.x - w / 2, maxX: s.x + w / 2, minZ: s.z - d / 2, maxZ: s.z + d / 2 });
    const st = this.stations.find((x) => x.kind === 'box');
    if (st) { st.x = s.x; st.z = s.z; st.f = s.f; st.use.set(s.x + s.f[0] * 1.1, 0, s.z + s.f[1] * 1.1); st.zone = zoneAt(s.x + s.f[0], s.z + s.f[1]); }
  }

  buildForge() {
    const s = FORGE_SPOT, g = this.placed(s, 0.25);
    const stoneM = mat('stone', { color: 0xa8b0c0 });
    const ironM = mat('gunmetal', { color: 0x9aa0a8, metalness: 0.75, roughness: 0.4 });
    // a stone furnace around a real firebox, its mouth framed in iron
    const H = buildHearth({ z: -0.25, w: 2.6, h: 2.3, d: 1.1, ow: 1.2, oh: 0.75, oy: 0.55, depth: 0.6, body: stoneM, tile: 1.2 });
    g.add(H.group);
    const coalsM = H.emberM; coalsM.emissiveIntensity = 0.15;
    const flames = H.flames; flames.visible = false;
    const bar = (w, h, x, y) => { const m = mesh(projectUV(roundedBox(w, h, 0.08, 0.02), 0.25), ironM); m.position.set(x, y, 0.33); g.add(m); };
    bar(1.44, 0.12, 0, 1.36); bar(1.44, 0.08, 0, 0.53);
    for (const e of [-1, 1]) bar(0.12, 0.9, e * 0.66, 0.92);
    for (const e of [-1, 1]) { const rivet = mesh(new THREE.SphereGeometry(0.025, 8, 6), ironM); rivet.position.set(e * 0.55, 1.36, 0.38); g.add(rivet); }
    // a sloping hood gathers the smoke into a chimney up through the roof
    const ceil = ZONES[zoneAt(s.x, s.z)]?.ceil ?? 7;
    const hoodGeo = new THREE.CylinderGeometry(0.62, 1.95, 1.0, 4, 1); hoodGeo.rotateY(Math.PI / 4); hoodGeo.scale(1, 1, 0.58);
    const hood = mesh(projectUV(hoodGeo.toNonIndexed(), 1.2), stoneM); hood.position.set(0, 2.8, -0.25); g.add(hood);
    const stackH = ceil - 0.25 - 3.3;
    const stack = mesh(tiledBox(0.9, stackH, 0.72, 1.2), stoneM); stack.position.set(0, 3.3 + stackH / 2, -0.25); g.add(stack);
    const ledge = mesh(projectUV(roundedBox(2.8, 0.1, 1.24, 0.03), 1.2), stoneM); ledge.position.set(0, 2.33, -0.25); g.add(ledge);
    // the anvil: a cast profile with a tapering horn and narrow waist, on an oak stump
    const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.32, 0.5, 16), [mat('bark'), mat('walnut', { color: 0xc8a070 }), mat('walnut', { color: 0xc8a070 })]);
    stump.castShadow = stump.receiveShadow = true; stump.position.set(0, 0.25, 0.85); g.add(stump);
    const anvil = mesh(projectUV(anvilGeometry(), 0.25), ironM); anvil.position.set(0, 0.5, 0.85); g.add(anvil);
    const handle = mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.38, 8), mat('walnut')); handle.rotation.set(0, 0.5, Math.PI / 2); handle.position.set(-0.12, 0.96, 0.9); g.add(handle);
    const head = mesh(projectUV(roundedBox(0.07, 0.07, 0.17, 0.012), 0.25), ironM); head.rotation.y = 0.5; head.position.set(-0.29, 0.97, 0.99); g.add(head);
    const starM = new THREE.MeshStandardMaterial({ color: 0xffd84a, emissive: 0xffc030, emissiveIntensity: 0.1, metalness: 0.6, roughness: 0.3 });
    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + Math.PI / 2, rr = i % 2 ? 0.16 : 0.38; if (i === 0) shape.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else shape.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }); geo.center();
    const star = new THREE.Mesh(geo, starM); star.position.set(0, FORGE_STAR_Y, 0.85); star.userData.dynamic = true; g.add(star);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.46), new THREE.MeshBasicMaterial({ map: signTexture('STAR FORGE', `from ${FORGE_COSTS[0].toLocaleString()} cookies`, { w: 512, h: 148, bg: '#1a2238', fg: '#ffe9a0', accent: '#8fd8ff' }), toneMapped: false }));
    sign.position.set(0, 1.82, 0.31); g.add(sign);
    this.forge = { star, coalsM, starM, flames, busy: 0 };
    this.footprint(s, 3.0, 1.6, 2.6);
    this.station('forge', s);
  }

  buildPower() {
    const s = POWER_SPOT, g = this.placed(s, 1.1);
    const iron = mat('metal', { color: 0x4a5058, metalness: 0.6, roughness: 0.45 });
    g.add(mesh(new THREE.BoxGeometry(0.9, 1.3, 0.3), iron));
    const stripes = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.15), new THREE.MeshBasicMaterial({ map: TX.candy, toneMapped: false }));
    stripes.position.set(0, 0.55, 0.16); g.add(stripes);
    const lever = new THREE.Group(); lever.position.set(0, -0.05, 0.18); lever.userData.dynamic = true; g.add(lever);
    const arm = mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.6, 8), mat('metal', { color: 0xc0c4cc, metalness: 0.8, roughness: 0.3 })); arm.position.y = 0.3; lever.add(arm);
    const knob = mesh(new THREE.SphereGeometry(0.08, 10, 8), mat(null, { color: 0xc0182a, roughness: 0.3 })); knob.position.y = 0.62; lever.add(knob);
    lever.rotation.x = -0.7;
    const lampM = new THREE.MeshStandardMaterial({ color: 0xff3030, emissive: 0xff2020, emissiveIntensity: 1.5 });
    const lamp = mesh(new THREE.SphereGeometry(0.07, 8, 6), lampM); lamp.position.set(0.32, 0.45, 0.17); g.add(lamp);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.32), new THREE.MeshBasicMaterial({ map: signTexture('POWER', '', { w: 256, h: 84, bg: '#2a2a2a', fg: '#ffd040', accent: '#ffd040' }), toneMapped: false }));
    sign.position.set(0, 0.95, 0.06); g.add(sign);
    this.power = { lever, lampM };
    this.station('power', s);
  }

  buildSweater() {
    const s = SWEATER_SPOT, g = this.placed(s);
    const wood = mat('planks', { color: 0x7a5236 });
    for (const e of [-1, 1]) { const p = mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.9, 8), wood); p.position.set(e * 0.9, 0.95, 0); g.add(p); }
    const bar = mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.9, 8), wood); bar.rotation.z = Math.PI / 2; bar.position.y = 1.8; g.add(bar);
    [0xc0182a, 0x1d8a44, 0x2a5aa0].forEach((c, i) => {
      const sw = mesh(new THREE.BoxGeometry(0.5, 0.6, 0.12), mat('knit', { color: c })); sw.position.set(-0.6 + i * 0.6, 1.4, 0.02); g.add(sw);
      for (const e of [-1, 1]) { const sl = mesh(new THREE.BoxGeometry(0.14, 0.45, 0.1), mat('knit', { color: c })); sl.position.set(-0.6 + i * 0.6 + e * 0.3, 1.38, 0.02); sl.rotation.z = e * 0.35; g.add(sl); }
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.42), new THREE.MeshBasicMaterial({ map: signTexture('Ugly Sweater', `+50 armour · ${s.price}`, { w: 512, h: 144 }), toneMapped: false }));
    sign.position.set(0, 2.25, 0.05); g.add(sign);
    this.footprint(s, 2.0, 0.5, 2);
    this.station('sweater', s, { price: s.price });
  }

  buildBombs() {
    const s = BOMBS_SPOT, g = this.placed(s);
    const c = mesh(new THREE.BoxGeometry(1.0, 0.7, 0.6), mat('crate')); c.position.set(0, 0.35, 0.05); g.add(c);
    for (let i = 0; i < 5; i++) { const b = mesh(new THREE.SphereGeometry(0.15, 12, 8), mat(null, { color: [0x20a050, 0xc0182a, 0xd9a530][i % 3], roughness: 0.15, metalness: 0.6 })); b.position.set(-0.36 + i * 0.18, 0.78, 0.05 + (i % 2) * 0.1); g.add(b); }
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.4), new THREE.MeshBasicMaterial({ map: signTexture('Bauble Bombs', `refill · ${s.price}`, { w: 512, h: 156 }), toneMapped: false }));
    sign.position.set(0, 1.5, 0.02); g.add(sign);
    this.footprint(s, 1.0, 0.7, 0.8);
    this.station('bombs', s, { price: s.price });
  }

  // ------------------------------------------------------------ run lifecycle
  reset() {
    const W = this.world;
    for (const d of W.doors) {
      const was = d.open;
      d.open = false; d.t = 0; d.pendingT = 0;
      d.box.off = false;
      d.g.visible = true;
      for (const p of d.parts) { if (p.userData.base) { p.position.copy(p.userData.base); p.scale.copy(p.userData.baseS); } else { p.userData.base = p.position.clone(); p.userData.baseS = p.scale.clone(); } p.rotation.y = p.userData.baseRY ?? (p.userData.baseRY = p.rotation.y); }
      for (const s of d.signs) s.visible = true;
      for (const p of d.parts) p.visible = true;
      this.world.setDoorShadow?.(d, true);
      if (was) this.game.nav?.refresh(d.box.minX, d.box.maxX, d.box.minZ, d.box.maxZ);
    }
    for (const w of W.windows) this.setBoards(w, BOARDS, false);
    this.active = new Set(['square']);
    this.setPower(false, null, true);
    const B = this.box;
    B.state = 'idle'; B.t = 0; B.uses = 0; B.weapon = null; B.mine = false; B.target = null; B.g.visible = true; B.g.position.y = 0;
    this.placeBox(0);
    this.rebuiltThisWave = 0;
    this.prompt = null; this.rebuildT = 0;
    this.curZone = null;
    this.netT = 0;
    this.joinedAt = this.game.time;
    this.game.hud?.setPrompt(null);
    this.game.quest?.reset();
  }
  onWaveStart() { this.rebuiltThisWave = 0; }

  get powered() { return this.world.power; }
  isActive(zone) { return this.active.has(zone); }

  // ------------------------------------------------------------ doors
  doorById(id) { return this.world.doors.find((d) => d.def.id === id); }
  openDoor(id, by = null, instant = false) {
    const d = this.doorById(id), g = this.game;
    if (!d || d.open) return false;
    d.open = true; d.t = instant ? 1.1 : 0;   // instant: finish the animation on the next frame
    d.box.off = true;
    this.world.setDoorShadow?.(d, false);
    for (const s of d.signs) s.visible = false;
    if (d.def.kind === 'door') for (const p of d.parts) if (!p.userData.e) p.visible = false;
    const newly = [d.def.a, d.def.b].filter((z) => !this.active.has(z));
    for (const z of newly) this.active.add(z);
    g.nav?.refresh(d.box.minX, d.box.maxX, d.box.minZ, d.box.maxZ);
    if (!instant) {
      const at = new THREE.Vector3(d.def.x, 1.2, d.def.z);
      audio.play('door', { pos: at, vol: 1.1 });
      g.fx.puff(at, 0xffffff, 14, 1.6, 1.2);
      g.fx.burst(at, { count: 40, color: 0xffd060, speed: 6, size: 0.14, life: 1.6, gravity: 4, glow: true, up: 1.2 });
      const who = by && g.mp && by !== g.mp.you ? `${g.mp.name(by)} opened ` : '';
      for (const z of newly) g.hud.zoneBanner(ZONES[z].name, who ? `${who}the way in` : 'Unlocked');
      if (!newly.length) g.hud.toast(`${who || ''}Door opened`, 'ammo');
    }
    return true;
  }
  // the local player pays (or asks the host)
  buyDoor(d) {
    const g = this.game, cost = d.def.cost;
    if (g.cookies < cost) return this.deny();
    if (g.isClient) {
      if (d.pendingT > 0) return;
      d.pendingT = 1.5;
      g.mp.event(['door', d.def.id]);
      return;
    }
    g.cookies -= cost;
    this.openDoor(d.def.id, g.mp?.you);
    if (g.isHost) g.mp.event(['dopen', d.def.id, g.mp.you]);
  }

  // ------------------------------------------------------------ power
  setPower(on, by = null, instant = false) {
    const g = this.game;
    if (this.world.power === on && !instant) return;
    this.world.setPower(on);
    this.power.lever.rotation.x = on ? 0.7 : -0.7;
    this.power.lampM.color.setHex(on ? 0x30ff60 : 0xff3030); this.power.lampM.emissive.setHex(on ? 0x20ff50 : 0xff2020);
    for (const s of this.stations) if (s.kind === 'perk') { const lit = on || !PERKS[s.perk].power; s.mats[0].emissiveIntensity = lit ? 0.9 : 0.14; s.mats[1].emissiveIntensity = lit ? 2.2 : 0.05; }
    this.forge.coalsM.emissiveIntensity = on ? 2.5 : 0.15;
    this.forge.flames.visible = on;
    this.forge.starM.emissiveIntensity = on ? 1.6 : 0.1;
    if (on && !instant) {
      audio.play('powerOn', { vol: 1.2 });
      const who = by && g.mp && by !== g.mp.you ? `${g.mp.name(by)} turned it on` : 'Perk machines and the Star Forge are running';
      g.hud.banner('The power is on!', who, 3.5);
      g.shake(0.3);
    }
  }
  usePower() {
    const g = this.game;
    if (this.powered) return;
    if (g.isClient) { g.mp.event(['power']); return; }
    this.setPower(true, g.mp?.you);
    if (g.isHost) g.mp.event(['pwr', g.mp.you]);
  }

  // ------------------------------------------------------------ barricades
  // the window an enemy is standing outside of, if it still has boards
  // how high something at p is lifted climbing over a window's sill (0 away from windows)
  sillLift(p) {
    for (const w of this.world.windows) {
      if (!w) continue;
      const rx = p.x - w.c.x, rz = p.z - w.c.z;
      const s = Math.abs(rx * w.n[0] + rz * w.n[1]);
      if (s > 1.2 || Math.abs(rx * w.t[0] + rz * w.t[1]) > WIN_W / 2 + 0.4) continue;
      const k = Math.min(1, (1.2 - s) / 0.5);
      return WIN_SILL * k * k * (3 - 2 * k);
    }
    return 0;
  }
  windowAt(e) {
    for (const w of this.world.windows) {
      if (w.boards <= 0) continue;
      const rx = e.pos.x - w.c.x, rz = e.pos.z - w.c.z;
      const s = rx * w.n[0] + rz * w.n[1];
      if (s > 0.3 || s < -(1.25 + e.radius)) continue;
      if (Math.abs(rx * w.t[0] + rz * w.t[1]) > 1.4) continue;
      return w;
    }
    return null;
  }
  tearBoard(w, all = false) {
    if (w.boards <= 0) return;
    this.setBoards(w, all ? 0 : w.boards - 1, true);
  }
  setBoards(w, n, fx = true) {
    const old = w.boards;
    w.boards = Math.max(0, Math.min(BOARDS, n));
    this.world.setWindowShadow?.(w);
    // boards that are up are drawn by w.boardMesh; a plank mesh only shows while it flies off
    for (let i = 0; i < w.planks.length; i++) {
      const p = w.planks[i], b = p.userData.base;
      const want = i < w.boards;
      if (want && !p.userData.up) {
        p.userData.up = true;
        p.userData.flying = false; p.visible = false;
        p.position.set(b.x, b.y, b.z); p.rotation.set(0, 0, b.rz);
        if (fx) { this.game.fx.puff(w.c.clone().setY(b.y), 0xd8c0a0, 3, 0.4, 0.4); }
      } else if (!want && p.userData.up) {
        p.userData.up = false;
        if (fx) { p.position.set(b.x, b.y, b.z); p.rotation.set(0, 0, b.rz); p.visible = true; p.userData.flying = true; this.plankAnims.push({ p, t: 0, vx: (Math.random() - 0.5) * 2, vy: 2 + Math.random() * 2, vz: -3 - Math.random() * 2, rz: (Math.random() - 0.5) * 8 }); }
      }
    }
    if (fx && w.boards < old) {
      audio.play('boardBreak', { pos: w.c, pitch: 0.85 + Math.random() * 0.3 });
      this.game.fx.burst(w.c.clone().setY(1.3), { count: 10, color: 0xb08a5a, speed: 4, size: 0.1, life: 0.6 });
    }
    if (fx && w.boards > old) audio.play('hammer', { pos: w.c, pitch: 0.9 + Math.random() * 0.2 });
  }
  // a player nailed a board back up: points for the local player
  fixBoard(w) {
    const g = this.game;
    if (w.boards >= BOARDS) return;
    this.setBoards(w, w.boards + 1, true);
    if (g.isClient) g.mp.event(['fix', w.i]);
    if (this.rebuiltThisWave < REBUILD_CAP) {
      this.rebuiltThisWave++;
      const n = REBUILD_PAY * (g.powers.cookies > 0 ? 2 : 1);
      g.cookies += n;
      g.score += n;
      g.fx.number(w.c.clone().setY(1.8).addScaledVector(new THREE.Vector3(w.n[0], 0, w.n[1]), 0.6), `+${n} 🍪`, 'cookie');
    }
  }
  repairAll() { for (const w of this.world.windows) this.setBoards(w, BOARDS, true); }

  // ------------------------------------------------------------ spawning (host / solo)
  // an outside spot behind a barricade in an open zone, preferring ones near the players
  pickSpawn() {
    const g = this.game, pts = g.targets().map((t) => t.pos);
    if (!pts.length) pts.push(g.player.pos);
    const list = this.world.windows.filter((w) => this.active.has(w.zone));
    let tot = 0;
    const ws = list.map((w) => {
      let d = Infinity;
      for (const p of pts) d = Math.min(d, Math.hypot(p.x - w.c.x, p.z - w.c.z));
      const wt = d < 3.5 ? 0.15 : 1 / (1 + Math.max(0, d - 10) / 8);
      tot += wt;
      return wt;
    });
    let r = Math.random() * tot;
    for (let i = 0; i < list.length; i++) { r -= ws[i]; if (r <= 0) return list[i]; }
    return list[list.length - 1];
  }
  // somewhere open inside an unlocked zone, away from players (bosses)
  groundSpawn() {
    const g = this.game, pts = g.targets().map((t) => t.pos);
    let best = null, bd = -1;
    for (const z of this.active) for (const [x, zz] of GROUND[z]) {
      let d = Infinity;
      for (const p of pts) d = Math.min(d, Math.hypot(p.x - x, p.z - zz));
      const score = d > 12 && d < 30 ? 100 - d : d > 30 ? 50 - d * 0.1 : d;
      if (score > bd) { bd = score; best = new THREE.Vector3(x, 0, zz); }
    }
    return best || new THREE.Vector3(7, 0, -7);
  }

  // indoor zones have a ceiling
  ceilingAt(x, z) {
    const k = zoneAt(x, z);
    return k && ZONES[k].indoor ? ZONES[k].ceil : Infinity;
  }

  // ------------------------------------------------------------ the Mystery Present
  useBox() {
    const g = this.game, B = this.box;
    if (B.state === 'offer' && B.mine) {
      g.arsenal.give(B.weapon);
      audio.play('pickup');
      g.hud.toast(`${WEAPONS[B.weapon].name}!`, 'ammo');
      this.closeBox();
      return;
    }
    if (B.state !== 'idle') return;
    if (g.cookies < BOX_COST) return this.deny();
    g.cookies -= BOX_COST;
    B.state = 'rolling'; B.t = 0; B.mine = true; B.uses++;
    // Krampus snatches the present now and then: refund, and it moves
    const moves = B.uses > 3 && Math.random() < 0.28;
    B.weapon = moves ? null : this.rollWeapon();
    audio.play('boxOpen', { pos: B.g.position });
  }
  rollWeapon() {
    const A = this.game.arsenal;
    const pool = Object.entries(BOX_WEIGHTS).filter(([id]) => !A.owned.has(id) || A.tempPistol);
    const list = pool.length ? pool : Object.entries(BOX_WEIGHTS);
    let r = Math.random() * list.reduce((s, [, w]) => s + w, 0);
    for (const [id, w] of list) { r -= w; if (r <= 0) return id; }
    return list[0][0];
  }
  closeBox() {
    const B = this.box;
    B.state = 'closing'; B.t = 0; B.mine = false; B.weapon = null;
  }
  // somebody else (or the host) moved the present while we were using it
  moveBox(i, instant = false) {
    const B = this.box, g = this.game;
    if (B.mine && B.state === 'rolling') { g.cookies += BOX_COST; g.hud.toast(`Refunded ${BOX_COST} cookies`, 'ammo'); }
    B.mine = false;
    if (instant) { this.placeBox(i); B.state = 'idle'; B.target = null; B.g.position.y = 0; B.g.visible = true; B.uses = 0; return; }
    B.target = i;
    if (B.state !== 'leaving') { B.state = 'leaving'; B.t = 0; }
  }
  // where the present is, or is about to be
  get boxDest() { const B = this.box; return B.state === 'leaving' && B.target != null ? B.target : B.spot; }
  pickBoxSpot() {
    const cur = this.box.spot;
    const open = BOX_SPOTS.map((s, i) => i).filter((i) => i !== cur && this.active.has(zoneAt(BOX_SPOTS[i].x + BOX_SPOTS[i].f[0], BOX_SPOTS[i].z + BOX_SPOTS[i].f[1])));
    const any = BOX_SPOTS.map((s, i) => i).filter((i) => i !== cur);
    // usually somewhere already open, sometimes behind a door you haven't bought yet
    const pool = open.length && Math.random() < 0.75 ? open : any;
    return pool[(Math.random() * pool.length) | 0];
  }
  updateBox(dt) {
    const g = this.game, B = this.box;
    B.t += dt;
    const ids = Object.keys(BOX_WEIGHTS);
    const showOnly = (id) => { for (const k in B.models) B.models[k].visible = k === id; B.coal.visible = id === 'coal'; };
    B.beam.material.opacity = 0.12 + Math.sin(g.time * 2) * 0.04;
    if (B.state === 'idle') { B.lid.rotation.x = Math.max(0, B.lid.rotation.x - dt * 4); showOnly(null); B.glow.material.opacity = 0; return; }
    if (B.state === 'rolling') {
      B.lid.rotation.x = Math.min(1.9, B.lid.rotation.x + dt * 5);
      B.glow.material.opacity = 0.5;
      // weapons flick past, slowing down
      const step = 0.06 + (B.t / 3.4) * 0.22;
      B.flick = (B.flick || 0) - dt;
      if (B.flick <= 0) { B.flick = step; B.cur = ids[((Math.random() * ids.length) | 0)]; this.boxModel(B.cur); showOnly(B.cur); }
      B.show.position.y = 0.4 + Math.min(1, B.t / 1.2) * 0.95;
      B.show.rotation.y = 0;
      if (B.t >= 3.4) {
        if (B.weapon) {
          this.boxModel(B.weapon); showOnly(B.weapon);
          B.state = 'offer'; B.t = 0;
          audio.play('boxDone', { pos: B.g.position });
        } else {
          showOnly('coal');
          audio.play('laugh', { pos: B.g.position, vol: 1.2 });
          g.hud.banner('Krampus took the present!', `Refunded ${BOX_COST} cookies. It's gone somewhere else…`, 3);
          g.cookies += BOX_COST;
          B.mine = false;
          if (g.isClient) { g.mp.event(['boxmove']); B.state = 'gone'; B.t = 0; }
          else { const i = this.pickBoxSpot(); B.target = i; B.state = 'leaving'; B.t = -1.2; if (g.isHost) g.mp.event(['boxat', i]); }
        }
      }
      return;
    }
    if (B.state === 'offer') {
      B.show.position.y = 1.35 + Math.sin(g.time * 3) * 0.06;
      B.show.position.z = 0;
      B.glow.material.opacity = 0.6;
      // the offer sinks back into the box when time runs out
      if (B.t > 6) B.show.position.y -= (B.t - 6) * 0.4;
      if (B.t > 8) this.closeBox();
      return;
    }
    if (B.state === 'closing') {
      showOnly(null);
      B.lid.rotation.x = Math.max(0, B.lid.rotation.x - dt * 4);
      B.glow.material.opacity = 0;
      if (B.lid.rotation.x <= 0) B.state = 'idle';
      return;
    }
    if (B.state === 'gone') { if (B.t > 6) { B.state = 'idle'; B.g.visible = true; } return; }
    if (B.state === 'leaving') {
      B.lid.rotation.x = Math.max(0, B.lid.rotation.x - dt * 4);
      if (B.t > 0) {
        B.g.position.y = B.t * B.t * 6;
        showOnly(null);
        if (B.t > 1.6) {
          this.placeBox(B.target ?? this.pickBoxSpot());
          B.g.position.y = 0; B.state = 'idle'; B.uses = 0; B.target = null;
          g.fx.puff(B.g.position.clone().setY(1), 0xffffff, 10, 1.2, 1);
          audio.play('teleport', { pos: B.g.position });
        }
      }
    }
  }

  // ------------------------------------------------------------ the Star Forge
  useForge() {
    const g = this.game, A = g.arsenal, id = A.cur, lvl = A.level[id];
    if (!this.powered || this.forge.busy > 0 || A.tempPistol || lvl >= MAX_WLEVEL) return;
    const cost = FORGE_COSTS[lvl - 1];
    if (g.cookies < cost) return this.deny();
    g.cookies -= cost;
    A.forge(id);
    this.forge.busy = 1.4;
    audio.play('forge', { pos: this.forge.star.getWorldPosition(new THREE.Vector3()) });
    const at = this.forge.star.getWorldPosition(new THREE.Vector3());
    g.fx.sparkle(at, 0xffd060, 30, 5, 0.35);
    g.fx.burst(at, { count: 30, color: 0xff8030, speed: 5, size: 0.12, life: 0.8, glow: true, gravity: 6 });
    g.hud.toast(`✦ ${WEAPONS[id].name} forged to Lv ${A.level[id]}!`, 'power', '#ffd060');
  }

  deny() { audio.play('deny'); this.game.hud.denyPrompt(); }

  // ------------------------------------------------------------ per frame
  update(dt) {
    const g = this.game, W = this.world;
    for (const d of W.doors) {
      if (d.pendingT > 0) d.pendingT -= dt;
      if (!d.open || d.t >= 10) continue;
      d.t += dt;
      const k = Math.min(1, d.t / 1.1), e = 1 - Math.pow(1 - k, 3);
      if (d.def.kind === 'drift') {
        for (const p of d.parts) { p.position.y = p.userData.base.y - e * 3; p.scale.copy(p.userData.baseS).multiplyScalar(1 - e * 0.7); }
        if (k >= 1) { d.g.visible = false; d.t = 10; }
      } else {
        for (const p of d.parts) if (p.userData.e) p.rotation.y = e * d.intoB * p.userData.e * Math.PI * 0.48;
        if (k >= 1) d.t = 10;
      }
    }
    for (let i = this.plankAnims.length - 1; i >= 0; i--) {
      const a = this.plankAnims[i];
      a.t += dt;
      a.vy -= 12 * dt;
      a.p.position.x += a.vx * dt; a.p.position.y += a.vy * dt; a.p.position.z += a.vz * dt;
      a.p.rotation.z += a.rz * dt;
      if (a.t > 0.9 || !a.p.userData.flying) { if (a.p.userData.flying) { a.p.visible = false; a.p.userData.flying = false; } this.plankAnims.splice(i, 1); }
    }
    this.updateBox(dt);
    g.quest?.update(dt);
    const F = this.forge;
    F.star.rotation.y += dt * (F.busy > 0 ? 9 : this.powered ? 1.2 : 0.2);
    F.star.position.y = FORGE_STAR_Y + Math.sin(g.time * 2) * 0.06 + (F.busy > 0 ? Math.sin(F.busy * Math.PI / 1.4) * 0.4 : 0);
    if (F.busy > 0) { F.busy -= dt; F.coalsM.emissiveIntensity = 2.5 + Math.random() * 2; } else if (this.powered) F.coalsM.emissiveIntensity = 2.2 + Math.sin(g.time * 3) * 0.3;
    if (g.state === 'playing') {
      this.interact(dt);
      this.trackZone();
    }
    if (g.isHost) {
      this.netT -= dt;
      if (this.netT <= 0) { this.netT = 0.5; g.mp.mapState = this.netState(); }
    }
  }

  trackZone() {
    const g = this.game, P = g.player;
    const z = zoneAt(P.pos.x, P.pos.z);
    if (z && z !== this.curZone) { this.curZone = z; g.hud.zoneTag(ZONES[z].name); }
  }

  // what the local player is looking at, and E to use it
  interact(dt) {
    const g = this.game, P = g.player, A = g.arsenal, input = g.input;
    let best = null, bd = Infinity;
    const consider = (o, d) => { if (d < bd) { bd = d; best = o; } };
    const can = P.alive && g.locked && !g.mp?.reviveNear;
    if (can) {
      for (const d of this.world.doors) {
        if (d.open) continue;
        const dist = Math.hypot(P.pos.x - d.def.x, P.pos.z - d.def.z);
        if (dist < 2.8) consider({ kind: 'door', d }, dist);
      }
      for (const w of this.world.windows) {
        if (w.boards >= 5) continue;
        const rx = P.pos.x - w.c.x, rz = P.pos.z - w.c.z, s = rx * w.n[0] + rz * w.n[1];
        if (s < 0.2 || s > 2.6 || Math.abs(rx * w.t[0] + rz * w.t[1]) > 1.6) continue;
        consider({ kind: 'win', w }, Math.hypot(rx, rz) + 0.4);
      }
      for (const s of this.stations) {
        if (s.kind === 'quest' && !s.active()) continue;
        const dist = s.dist ? s.dist(P) : Math.hypot(P.pos.x - s.use.x, P.pos.z - s.use.z);
        if (dist < (s.r ?? 1.6) && !(s.kind === 'box' && this.box.state !== 'idle' && !(this.box.state === 'offer' && this.box.mine))) consider({ kind: s.kind, s }, dist - (s.pri || 0));
      }
    }
    // describe it
    let text = null, sub = '', act = null, hold = false;
    if (best) {
      const k = best.kind, s = best.s;
      if (k === 'door') {
        const d = best.d;
        text = d.def.kind === 'drift' ? `Clear the snowdrift` : `Open the way to ${ZONES[this.active.has(d.def.b) ? d.def.a : d.def.b].name}`;
        sub = ck(d.def.cost);
        act = () => this.buyDoor(d);
      } else if (k === 'win') {
        text = 'Hold <kbd>E</kbd> to rebuild the barricade';
        sub = this.rebuiltThisWave < REBUILD_CAP ? `+${REBUILD_PAY} 🍪 a board` : 'No more pay this wave';
        hold = true;
        if (input.down.has('KeyE')) {
          this.rebuildT += dt;
          if (this.rebuildT >= REBUILD_TIME) { this.rebuildT = 0; this.fixBoard(best.w); }
        } else this.rebuildT = REBUILD_TIME * 0.6;
      } else if (k === 'perk') {
        const P2 = PERKS[s.perk], pk = g.perks;
        if (pk.has(s.perk)) text = `${P2.icon} ${P2.name}: you already have it`;
        else if (P2.power && !this.powered) { text = `${P2.icon} ${P2.name} needs power`; sub = 'Find the generator in the Toy Factory'; }
        else if (pk.soldOut(s.perk)) text = `${P2.icon} ${P2.name} is sold out`;
        else if (pk.full) { text = `You can only hold ${PERK_LIMIT} perks`; sub = 'Going down loses them all'; }
        else { text = `Drink ${P2.icon} ${P2.name}`; sub = `${pk.desc(s.perk)} · ${ck(pk.cost(s.perk))}`; act = () => { const c = pk.cost(s.perk); if (g.cookies < c) return this.deny(); g.cookies -= c; pk.give(s.perk); A.drinkAnim(); }; }
      } else if (k === 'wall') {
        const w = WEAPONS[s.weapon];
        if (!A.owned.has(s.weapon) || (A.tempPistol && s.weapon === 'pistol')) {
          const full = A.owned.size >= A.limit && !A.tempPistol;
          text = `Buy the ${w.name}`; sub = `${ck(s.price)}${full ? ` · replaces your ${WEAPONS[A.cur].name}` : ''}`;
          act = () => { if (g.cookies < s.price) return this.deny(); g.cookies -= s.price; A.give(s.weapon); audio.play('buy'); };
        } else {
          const cost = this.ammoCost(s.weapon, A.level[s.weapon], s.price);
          const full = A.ammo[s.weapon].reserve >= A.maxReserve(s.weapon) && A.ammo[s.weapon].mag >= A.magSize(s.weapon);
          if (full) text = `${w.name} ammo is full`;
          else { text = `Buy ${w.name} ammo`; sub = ck(cost); act = () => { if (g.cookies < cost) return this.deny(); g.cookies -= cost; A.refill(s.weapon, 1, true); audio.play('buy'); }; }
        }
      } else if (k === 'box') {
        const B = this.box;
        if (B.state === 'offer') { text = `Take the ${WEAPONS[B.weapon].name}`; sub = A.owned.size >= A.limit && !A.owned.has(B.weapon) ? `replaces your ${WEAPONS[A.cur].name}` : ''; act = () => this.useBox(); }
        else { text = 'Open the Mystery Present'; sub = `A random weapon · ${ck(BOX_COST)}`; act = () => this.useBox(); }
      } else if (k === 'forge') {
        const id = A.cur, lvl = A.level[id];
        if (!this.powered) { text = 'The Star Forge is cold'; sub = 'Turn on the power in the Toy Factory'; }
        else if (A.tempPistol) text = 'Get back on your feet first';
        else if (this.forge.busy > 0) text = 'Forging…';
        else if (lvl >= MAX_WLEVEL) text = `Your ${WEAPONS[id].name} is fully forged`;
        else { text = `Forge the ${WEAPONS[id].name} to Lv ${lvl + 1}`; sub = `${A.levelText(id)} · ${ck(FORGE_COSTS[lvl - 1])}`; act = () => this.useForge(); }
      } else if (k === 'power') {
        if (this.powered) text = 'The power is on';
        else { text = 'Turn on the power'; sub = 'Perks, the Star Forge and the factory lights'; act = () => this.usePower(); }
      } else if (k === 'sweater') {
        if (P.armor >= P.maxArmor) text = 'Your sweater is already toasty';
        else { text = 'Put on an Ugly Sweater'; sub = `+50 armour · ${ck(s.price)}`; act = () => { if (g.cookies < s.price) return this.deny(); g.cookies -= s.price; P.armor = Math.min(P.maxArmor, P.armor + 50); audio.play('buy'); }; }
      } else if (k === 'quest') {
        const d = s.describe(dt, input);
        if (d) { text = d.text; sub = d.sub || ''; act = d.act || null; hold = !!d.hold; }
      } else if (k === 'bombs') {
        if (A.grenades >= A.maxGrenades) text = 'Bauble bombs are full';
        else { text = 'Refill bauble bombs'; sub = ck(s.price); act = () => { if (g.cookies < s.price) return this.deny(); g.cookies -= s.price; A.grenades = A.maxGrenades; audio.play('buy'); }; }
      }
    }
    if (!best || !hold) this.rebuildT = 0;
    g.hud.setPrompt(text ? { text: hold || !act ? text : `Press <kbd>E</kbd> · ${text}`, sub, poor: !!act && /🍪/.test(sub) && this.priceOf(sub) > g.cookies } : null);
    if (act && can && input.pressed('KeyE')) act();
  }
  priceOf(sub) { const m = sub.match(/([\d,]+) 🍪/); return m ? +m[1].replace(/,/g, '') : 0; }

  // ------------------------------------------------------------ online
  netState() {
    let mask = 0;
    this.world.doors.forEach((d, i) => { if (d.open) mask |= 1 << i; });
    return [mask, this.powered ? 1 : 0, this.boxDest, this.world.windows.map((w) => w.boards).join(''), this.game.quest.netState()];
  }
  applyNet(m) {
    if (!m) return;
    const [mask, power, spot, boards, quest] = m;
    this.world.doors.forEach((d, i) => { if (mask & (1 << i) && !d.open) this.openDoor(d.def.id, null, this.game.time - (this.joinedAt ?? 0) < 1.5); });
    if (power && !this.powered) this.setPower(true, null, this.game.time - (this.joinedAt ?? 0) < 1.5);
    if (spot !== this.boxDest) this.moveBox(spot, this.game.time - (this.joinedAt ?? 0) < 1.5);
    if (typeof boards === 'string') this.world.windows.forEach((w, i) => { const n = +boards[i]; if (!Number.isNaN(n) && n !== w.boards) this.setBoards(w, n, true); });
    this.game.quest.applyNet(quest);
  }

  // ------------------------------------------------------------ minimap
  // base: area tint (closed areas dark); overlay: doors, windows and machines
  drawMinimap(c, k, base) {
    const W = this.world;
    if (base) {
      for (const key of ZONE_KEYS) {
        const [x0, x1, z0, z1] = ZONES[key].rect;
        c.fillStyle = this.active.has(key) ? (ZONES[key].indoor ? 'rgba(255,220,170,0.14)' : 'rgba(255,255,255,0.06)') : 'rgba(0,0,0,0.45)';
        c.fillRect(x0 * k, z0 * k, (x1 - x0) * k, (z1 - z0) * k);
      }
      return;
    }
    for (const d of W.doors) {
      if (d.open) continue;
      c.fillStyle = '#ffcf5a';
      c.fillRect(d.def.x * k - 4, d.def.z * k - 4, 8, 8);
    }
    for (const w of W.windows) {
      if (!this.active.has(w.zone)) continue;
      c.fillStyle = w.boards > 0 ? `rgba(200,150,90,${0.4 + w.boards * 0.12})` : '#ff4040';
      c.fillRect(w.c.x * k - 3, w.c.z * k - 3, 6, 6);
    }
    for (const s of this.stations) {
      if (s.kind === 'perk') { c.fillStyle = hex(PERKS[s.perk].color); c.beginPath(); c.arc(s.x * k, s.z * k, 3.5, 0, Math.PI * 2); c.fill(); }
      else if (s.kind === 'box') { c.fillStyle = '#ffe070'; c.font = 'bold 12px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('?', s.x * k, s.z * k); }
      else if (s.kind === 'forge') { c.fillStyle = this.powered ? '#ffd060' : '#806030'; c.fillText('✦', s.x * k, s.z * k); }
      else if (s.kind === 'power') { c.fillStyle = this.powered ? '#40ff80' : '#ff4040'; c.fillRect(s.x * k - 3, s.z * k - 3, 6, 6); }
    }
  }
}

export { WEAPON_ORDER };
