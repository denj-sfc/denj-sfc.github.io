import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { $, makeSky, setupLights, Snowfall, makeTree, makePresent, makeCandyCane, starGeometry, Bursts, sfx, mat, showMessage } from './common.js';
import * as E from './chess-engine.js';

const BOARD_TOP = 0.25;
const sqPos = (sq, y = BOARD_TOP) => new THREE.Vector3((sq & 7) - 3.5, y, 3.5 - (sq >> 3));
const NAMES = { w: 'Frost', b: 'Holly' };
const AI_LEVELS = { ai1: { depth: 1, randomness: 160, name: 'Elf' }, ai2: { depth: 2, randomness: 25, name: 'Elf' }, ai3: { depth: 4, randomness: 0, name: 'Head Elf' } };

const PROFILES = {
  p: [[0, 0], [0.3, 0], [0.3, 0.07], [0.24, 0.11], [0.15, 0.18], [0.11, 0.38], [0.19, 0.42], [0.19, 0.46], [0.08, 0.5], [0, 0.5]],
  r: [[0, 0], [0.33, 0], [0.33, 0.08], [0.27, 0.12], [0.22, 0.2], [0.2, 0.6], [0.27, 0.64], [0.27, 0.8], [0.2, 0.8], [0.2, 0.74], [0, 0.74]],
  n: [[0, 0], [0.33, 0], [0.33, 0.08], [0.27, 0.12], [0.22, 0.22], [0.21, 0.3], [0, 0.3]],
  b: [[0, 0], [0.31, 0], [0.31, 0.08], [0.25, 0.12], [0.17, 0.2], [0.11, 0.52], [0.18, 0.55], [0.18, 0.59], [0.1, 0.61], [0.15, 0.7], [0.16, 0.78], [0.12, 0.88], [0.05, 0.94], [0, 0.95]],
  q: [[0, 0], [0.34, 0], [0.34, 0.08], [0.28, 0.12], [0.19, 0.22], [0.12, 0.64], [0.21, 0.68], [0.21, 0.72], [0.13, 0.74], [0.16, 0.92], [0.22, 1.02], [0.18, 1.04], [0.1, 1.0], [0, 1.03]],
  k: [[0, 0], [0.35, 0], [0.35, 0.08], [0.29, 0.12], [0.2, 0.22], [0.13, 0.7], [0.22, 0.74], [0.22, 0.78], [0.14, 0.8], [0.17, 1.0], [0.21, 1.06], [0, 1.08]],
};
const COLLAR = { p: 0.44, r: 0.64, n: 0.22, b: 0.57, q: 0.7, k: 0.76 };

export class NutcrackerChess {
  constructor(ctx) {
    this.ctx = ctx;
    this.tex = ctx.tex;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x2a4372, 25, 70);
    this.camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 500);
    this.camera.position.set(0, 9.5, 8.5);
    this.controls = new OrbitControls(this.camera, ctx.renderer.domElement);
    this.controls.target.set(0, 0, 0);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = 1.35;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 22;
    this.controls.enablePan = false;

    this.geoCache = {};
    this.pm = Array(64).fill(null);
    this.grave = { w: [], b: [] };
    this.anims = [];
    this.markers = [];
    this.selected = -1;
    this.targets = [];
    this.gameId = 0;
    this.thinking = false;
    this.over = true;
    this.lastMove = null;

    this.buildWorld();
    this.bursts = new Bursts(this.scene);
    this.snow = new Snowfall(this.scene, this.tex, { count: 2000, width: 40, depth: 40, height: 20 });
    this.setupUI();
    this.setupInput();
    $('chess-setup').classList.remove('hidden');
  }

  // ------------------------------------------------------------ world
  buildWorld() {
    const { scene, tex } = this;
    makeSky(scene);
    setupLights(scene, { size: 14, intensity: 1.4 });
    const warm = new THREE.PointLight(0xffc87a, 25, 30);
    warm.position.set(-6, 6, -6);
    scene.add(warm);

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(150, 150), new THREE.MeshStandardMaterial({ map: tex('snow', 25, 25), roughness: 0.9 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -3;
    ground.receiveShadow = true;
    scene.add(ground);

    const woodMat = mat('chess-wood', () => new THREE.MeshStandardMaterial({ map: tex('wood', 2, 2), roughness: 0.6 }));
    const table = new THREE.Mesh(new THREE.BoxGeometry(15, 0.5, 11.5), woodMat);
    table.position.y = -0.25;
    table.receiveShadow = true;
    scene.add(table);
    for (const [x, z] of [[-6.8, -5], [6.8, -5], [-6.8, 5], [6.8, 5]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.6, 0.5), woodMat);
      leg.position.set(x, -1.8, z);
      leg.castShadow = true;
      scene.add(leg);
    }
    // tablecloth runner
    const runner = new THREE.Mesh(new THREE.BoxGeometry(15.1, 0.02, 3), new THREE.MeshStandardMaterial({ map: tex('felt', 4, 1) }));
    runner.position.set(0, 0.005, 0);
    runner.rotation.y = Math.PI / 2;
    runner.receiveShadow = true;
    scene.add(runner);

    const frame = new THREE.Mesh(new THREE.BoxGeometry(9, 0.2, 9), mat('chess-frame', () => new THREE.MeshStandardMaterial({ map: tex('wood'), color: 0x8a5a30, roughness: 0.5 })));
    frame.position.y = 0.1;
    frame.castShadow = frame.receiveShadow = true;
    scene.add(frame);
    const goldMat = mat('chess-gold', () => new THREE.MeshStandardMaterial({ map: tex('gold'), metalness: 0.8, roughness: 0.3 }));
    const boardMat = new THREE.MeshStandardMaterial({ map: tex('board'), roughness: 0.45, metalness: 0.05 });
    this.board = new THREE.Mesh(new THREE.BoxGeometry(8, 0.06, 8), [goldMat, goldMat, boardMat, goldMat, goldMat, goldMat]);
    this.board.position.y = BOARD_TOP - 0.03;
    this.board.receiveShadow = true;
    scene.add(this.board);

    // coordinates on the frame
    for (let i = 0; i < 8; i++) {
      for (const side of [1, -1]) {
        const f = this.label('abcdefgh'[i]);
        f.position.set(i - 3.5, 0.205, side * 4.25);
        if (side < 0) f.rotation.z = Math.PI;
        scene.add(f);
        const r = this.label(String(i + 1));
        r.position.set(side * -4.25, 0.205, 3.5 - i);
        if (side < 0) r.rotation.z = Math.PI;
        scene.add(r);
      }
    }

    // square highlight overlays
    this.overlays = [];
    const og = new THREE.PlaneGeometry(0.98, 0.98);
    for (let sq = 0; sq < 64; sq++) {
      const o = new THREE.Mesh(og, new THREE.MeshBasicMaterial({ color: 0xffff00, transparent: true, opacity: 0.45, depthWrite: false }));
      o.rotation.x = -Math.PI / 2;
      o.position.copy(sqPos(sq, BOARD_TOP + 0.003));
      o.visible = false;
      scene.add(o);
      this.overlays.push(o);
    }

    // scenery
    const tree = makeTree(tex, 8);
    tree.position.set(-9, -3, -8);
    scene.add(tree);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + Math.random() * 0.2, r = 18 + Math.random() * 12;
      const t = makeTree(tex, 5 + Math.random() * 5, { ornaments: Math.random() < 0.25 });
      t.position.set(Math.cos(a) * r, -3, Math.sin(a) * r);
      scene.add(t);
    }
    for (let i = 0; i < 7; i++) {
      const s = 0.7 + Math.random() * 0.7;
      const p = makePresent(tex, s, s * 0.8, s, i);
      p.position.set(-8.5 + (Math.random() - 0.5) * 6, -3, -4 + Math.random() * 3);
      p.rotation.y = Math.random() * 3;
      scene.add(p);
    }
    const cane = makeCandyCane(tex, 1.2, 0.06);
    cane.position.set(6.6, 0, 4.6);
    cane.rotation.set(Math.PI / 2, 0, 0.5);
    cane.position.y = 0.06;
    scene.add(cane);

    this.piecesGroup = new THREE.Group();
    scene.add(this.piecesGroup);
    this.materials = {
      w: new THREE.MeshStandardMaterial({ map: tex('snow'), color: 0xf4f8ff, roughness: 0.35, metalness: 0.05, emissive: 0x1a2a3a, emissiveIntensity: 0.4 }),
      b: new THREE.MeshStandardMaterial({ map: tex('felt'), color: 0xd82030, roughness: 0.3, metalness: 0.3 }),
      gold: goldMat,
      star: new THREE.MeshStandardMaterial({ color: 0xffd34d, emissive: 0xffb300, emissiveIntensity: 1, metalness: 0.5, roughness: 0.3 }),
    };
  }

  label(text) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#ffe58a';
    g.font = 'bold 44px Trebuchet MS, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 32, 34);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.38), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    return m;
  }

  // ------------------------------------------------------------ pieces
  geo(key, make) {
    return this.geoCache[key] ??= make();
  }

  makePiece(p) {
    const t = p.toLowerCase(), side = p === t ? 'b' : 'w';
    const m = this.materials[side], gold = this.materials.gold;
    const g = new THREE.Group();
    const body = new THREE.Mesh(this.geo('lathe-' + t, () => new THREE.LatheGeometry(PROFILES[t].map(([x, y]) => new THREE.Vector2(x, y)), 28)), m);
    g.add(body);
    const band = new THREE.Mesh(this.geo('band-' + t, () => new THREE.TorusGeometry(PROFILES[t].find((v) => Math.abs(v[1] - COLLAR[t]) < 0.03)?.[0] ?? 0.2, 0.025, 8, 28)), gold);
    band.rotation.x = Math.PI / 2;
    band.position.y = COLLAR[t];
    g.add(band);
    if (t === 'p') {
      const head = new THREE.Mesh(this.geo('p-head', () => new THREE.SphereGeometry(0.14, 20, 14)), m);
      head.position.y = 0.6;
      g.add(head);
    } else if (t === 'r') {
      for (let i = 0; i < 4; i++) {
        const mer = new THREE.Mesh(this.geo('r-mer', () => new THREE.BoxGeometry(0.13, 0.12, 0.13)), m);
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        mer.position.set(Math.cos(a) * 0.2, 0.86, Math.sin(a) * 0.2);
        mer.rotation.y = -a;
        g.add(mer);
      }
    } else if (t === 'n') {
      const head = new THREE.Mesh(this.geo('n-head', () => {
        const s = new THREE.Shape();
        const pts = [[-0.2, 0], [0.2, 0], [0.18, 0.22], [0.12, 0.34], [0.28, 0.44], [0.34, 0.54], [0.31, 0.62], [0.12, 0.68], [0.03, 0.78], [-0.05, 0.74], [-0.15, 0.68], [-0.21, 0.54], [-0.23, 0.32]];
        pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
        s.closePath();
        const geo = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 3 });
        geo.translate(0, 0, -0.08);
        return geo;
      }), m);
      head.position.y = 0.28;
      g.add(head);
      const eye = new THREE.Mesh(this.geo('n-eye', () => new THREE.SphereGeometry(0.03, 8, 6)), gold);
      for (const z of [-0.125, 0.125]) {
        const e = eye.clone();
        e.position.set(0.12, 0.88, z);
        g.add(e);
      }
      const mane = new THREE.Mesh(this.geo('n-mane', () => new THREE.BoxGeometry(0.06, 0.4, 0.08)), gold);
      mane.position.set(-0.19, 0.82, 0);
      mane.rotation.z = -0.35;
      g.add(mane);
      g.rotation.y = side === 'w' ? Math.PI / 2 : -Math.PI / 2;
    } else if (t === 'b') {
      const top = new THREE.Mesh(this.geo('b-top', () => new THREE.SphereGeometry(0.055, 12, 8)), gold);
      top.position.y = 0.99;
      g.add(top);
    } else if (t === 'q') {
      for (let i = 0; i < 8; i++) {
        const ball = new THREE.Mesh(this.geo('q-ball', () => new THREE.SphereGeometry(0.04, 10, 8)), i % 2 ? gold : this.materials.star);
        const a = (i / 8) * Math.PI * 2;
        ball.position.set(Math.cos(a) * 0.2, 1.05, Math.sin(a) * 0.2);
        g.add(ball);
      }
      const top = new THREE.Mesh(this.geo('q-top', () => new THREE.SphereGeometry(0.075, 14, 10)), gold);
      top.position.y = 1.1;
      g.add(top);
    } else if (t === 'k') {
      const star = new THREE.Mesh(this.geo('k-star', () => starGeometry(0.17, 0.07, 0.06)), this.materials.star);
      star.position.y = 1.26;
      g.add(star);
      const stem = new THREE.Mesh(this.geo('k-stem', () => new THREE.CylinderGeometry(0.03, 0.04, 0.12, 8)), gold);
      stem.position.y = 1.12;
      g.add(stem);
      g.userData.star = star;
    }
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    g.userData.piece = p;
    return g;
  }

  rebuildAll() {
    for (const o of [...this.piecesGroup.children]) this.piecesGroup.remove(o);
    this.pm.fill(null);
    this.grave = { w: [], b: [] };
    for (let sq = 0; sq < 64; sq++) {
      const p = this.state.b[sq];
      if (!p) continue;
      const g = this.makePiece(p);
      g.position.copy(sqPos(sq));
      g.userData.sq = sq;
      this.piecesGroup.add(g);
      this.pm[sq] = g;
    }
    // graveyard from material difference
    const start = { p: 8, n: 2, b: 2, r: 2, q: 1 };
    for (const side of ['w', 'b']) {
      const left = { ...start };
      for (const p of this.state.b) if (p && E.colorOf(p) === side && p.toLowerCase() !== 'k') left[p.toLowerCase()]--;
      for (const t of ['q', 'r', 'b', 'n', 'p']) for (let i = 0; i < left[t]; i++) {
        const g = this.makePiece(side === 'w' ? t.toUpperCase() : t);
        this.toGrave(g, side, false);
      }
    }
  }

  gravePos(side, i) {
    const col = Math.floor(i / 8), row = i % 8;
    return side === 'w'
      ? new THREE.Vector3(-5.0 - col * 0.7, 0, 3.5 - row)
      : new THREE.Vector3(5.0 + col * 0.7, 0, -3.5 + row);
  }

  toGrave(g, side, animate = true) {
    const i = this.grave[side].length;
    this.grave[side].push(g);
    g.userData.sq = undefined;
    if (!g.parent) this.piecesGroup.add(g);
    const to = this.gravePos(side, i);
    if (animate) {
      this.animate(g, to, 0.6, 2.2, () => g.scale.setScalar(0.75));
    } else {
      g.position.copy(to);
      g.scale.setScalar(0.75);
    }
  }

  animate(obj, to, dur, arc, onDone) {
    this.anims.push({ obj, from: obj.position.clone(), to: to.clone(), t: 0, dur, arc, onDone });
  }

  // ------------------------------------------------------------ game flow
  newGame(opp) {
    this.opp = opp || this.opp;
    this.gameId++;
    this.state = E.newGame();
    this.sans = [];
    this.over = false;
    this.thinking = false;
    this.lastMove = null;
    this.anims = [];
    this.deselect();
    this.rebuildAll();
    this.refreshHighlights();
    this.updateStatus();
    this.renderMoves();
    $('chess-promo').classList.add('hidden');
    $('hud-chess').classList.remove('hidden');
    $('chess-setup').classList.add('hidden');
    sfx.jingle();
  }

  isHumanTurn() {
    return !this.over && !this.thinking && (this.opp === 'human' || this.state.turn === 'w');
  }

  commitMove(m) {
    const s = this.state;
    const san = E.toSAN(s, m);
    const me = s.turn;
    // visuals first (based on pre-move board)
    const mover = this.pm[m.from];
    const capSq = m.ep ? m.to + (me === 'w' ? -8 : 8) : m.to;
    const victim = m.captured ? this.pm[capSq] : null;
    this.pm[m.from] = null;
    if (victim) { this.pm[capSq] = null; this.toGrave(victim, E.colorOf(m.captured)); }
    this.pm[m.to] = mover;
    mover.userData.sq = m.to;
    const knight = m.piece.toLowerCase() === 'n';
    this.animate(mover, sqPos(m.to), 0.35, knight ? 0.9 : 0.25, () => {
      if (m.promo) {
        this.piecesGroup.remove(mover);
        const np = this.makePiece(me === 'w' ? m.promo.toUpperCase() : m.promo);
        np.position.copy(sqPos(m.to));
        np.userData.sq = m.to;
        this.piecesGroup.add(np);
        this.pm[m.to] = np;
        this.bursts.emit(sqPos(m.to, 0.8), 0xffd34d, 24, 4, 0.06);
      }
    });
    if (m.castle) {
      const home = me === 'w' ? 4 : 60;
      const [rf, rt] = m.castle === 'K' ? [home + 3, home + 1] : [home - 4, home - 1];
      const rook = this.pm[rf];
      this.pm[rf] = null; this.pm[rt] = rook;
      rook.userData.sq = rt;
      this.animate(rook, sqPos(rt), 0.45, 0.6);
    }
    E.play(s, m);
    this.sans.push(san);
    this.lastMove = m;
    if (victim) {
      sfx.capture();
      this.bursts.emit(sqPos(capSq, 0.5), m.captured === m.captured.toUpperCase() ? 0xffffff : 0xd82030, 18, 3, 0.07);
    } else sfx.move();
    this.deselect();
    this.renderMoves();
    this.afterMove();
  }

  afterMove() {
    const st = E.status(this.state);
    this.refreshHighlights();
    this.updateStatus(st);
    if (st !== 'play') {
      this.over = true;
      const winner = this.state.turn === 'w' ? 'b' : 'w';
      setTimeout(() => {
        if (st === 'checkmate') sfx.jingle(); else sfx.lose();
        const title = st === 'checkmate' ? `Checkmate! ${NAMES[winner]} wins 🎄` : 'Draw ☃️';
        const why = { checkmate: this.opp !== 'human' ? (winner === 'w' ? 'You out-thought the elves.' : 'The elves outfoxed you this time.') : 'A fine game by the fire.', stalemate: 'Stalemate: no legal moves, but no check.', fifty: 'Fifty moves without a capture or pawn move.', repetition: 'The same position came up three times.', material: 'Neither side has enough material to checkmate.' }[st];
        showMessage(title, why, [['Play Again', () => this.newGame(), 'go'], ['Change Opponent', () => this.showSetup()], ['Main Menu', () => this.ctx.exitToMenu()]]);
      }, 600);
      return;
    }
    if (this.opp !== 'human' && this.state.turn === 'b') this.aiMove();
  }

  aiMove() {
    this.thinking = true;
    this.updateStatus();
    const id = this.gameId;
    const lvl = AI_LEVELS[this.opp];
    setTimeout(() => {
      if (id !== this.gameId || this.disposed) return;
      const t0 = performance.now();
      const m = E.search(this.state, lvl.depth, { randomness: lvl.randomness, timeLimit: 3000 });
      const wait = Math.max(0, 500 - (performance.now() - t0));
      setTimeout(() => {
        if (id !== this.gameId || this.disposed) return;
        this.thinking = false;
        if (m) this.commitMove(m);
      }, wait);
    }, 450);
  }

  undo() {
    if (this.thinking || !this.state?.undos?.length) return;
    const plies = this.opp !== 'human' ? (this.state.turn === 'w' ? 2 : 1) : 1;
    for (let i = 0; i < plies && this.state.undos.length; i++) {
      E.takeBack(this.state);
      this.sans.pop();
    }
    this.over = false;
    this.gameId++;
    this.anims = [];
    this.lastMove = this.state.undos.length ? this.state.undos[this.state.undos.length - 1].m : null;
    this.deselect();
    this.rebuildAll();
    this.refreshHighlights();
    this.updateStatus();
    this.renderMoves();
    sfx.move();
  }

  // ------------------------------------------------------------ selection & highlights
  select(sq) {
    this.deselect();
    const moves = E.legalMoves(this.state).filter((m) => m.from === sq);
    this.selected = sq;
    this.targets = moves;
    const mesh = this.pm[sq];
    if (mesh) mesh.position.y = BOARD_TOP + 0.18;
    const seen = new Set();
    for (const m of moves) {
      if (seen.has(m.to)) continue;
      seen.add(m.to);
      const cap = !!m.captured;
      const marker = new THREE.Mesh(
        cap ? this.geo('mk-ring', () => new THREE.RingGeometry(0.36, 0.46, 32)) : this.geo('mk-dot', () => new THREE.CircleGeometry(0.14, 24)),
        mat(cap ? 'mk-cap' : 'mk-move', () => new THREE.MeshBasicMaterial({ color: cap ? 0xff3344 : 0x33ff77, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide })),
      );
      marker.rotation.x = -Math.PI / 2;
      marker.position.copy(sqPos(m.to, BOARD_TOP + 0.006));
      this.scene.add(marker);
      this.markers.push(marker);
    }
    this.refreshHighlights();
    sfx.move();
  }

  deselect() {
    if (this.selected >= 0 && this.pm[this.selected]) this.pm[this.selected].position.y = BOARD_TOP;
    this.selected = -1;
    this.targets = [];
    for (const m of this.markers) this.scene.remove(m);
    this.markers = [];
    if (this.state) this.refreshHighlights();
  }

  refreshHighlights() {
    for (const o of this.overlays) o.visible = false;
    const show = (sq, color, op = 0.45) => { const o = this.overlays[sq]; o.visible = true; o.material.color.setHex(color); o.material.opacity = op; };
    if (this.lastMove) { show(this.lastMove.from, 0x66aaff, 0.35); show(this.lastMove.to, 0x66aaff, 0.45); }
    if (this.selected >= 0) show(this.selected, 0xffe14d, 0.55);
    if (this.state && E.inCheck(this.state)) show(this.state.kings[this.state.turn], 0xff2233, 0.6);
  }

  updateStatus(st) {
    const s = this.state;
    if (!s) return;
    let txt;
    const who = NAMES[s.turn] + (s.turn === 'w' ? ' (white)' : ' (red)');
    if (st === 'checkmate') txt = `Checkmate! ${NAMES[s.turn === 'w' ? 'b' : 'w']} wins`;
    else if (st && st !== 'play') txt = 'Draw';
    else if (this.thinking) txt = `${AI_LEVELS[this.opp].name} is thinking… 🧝`;
    else txt = `${who} to move${E.inCheck(s) ? ' (check!)' : ''}`;
    $('chess-status').textContent = txt;
  }

  renderMoves() {
    const el = $('chess-moves');
    let html = '<h3>Moves</h3><ol>';
    for (let i = 0; i < this.sans.length; i += 2) html += `<li>${this.sans[i]} ${this.sans[i + 1] ?? ''}</li>`;
    html += '</ol>';
    el.innerHTML = html;
    el.scrollTop = el.scrollHeight;
  }

  // ------------------------------------------------------------ UI & input
  setupUI() {
    this.onSetup = (e) => {
      const b = e.target.closest('[data-opp]');
      if (b) this.newGame(b.dataset.opp);
    };
    $('chess-setup').addEventListener('click', this.onSetup);
    this.onUndo = () => this.undo();
    this.onFlip = () => this.flip();
    this.onNew = () => this.showSetup();
    $('chess-undo').addEventListener('click', this.onUndo);
    $('chess-flip').addEventListener('click', this.onFlip);
    $('chess-new').addEventListener('click', this.onNew);
    this.onPromo = (e) => {
      const b = e.target.closest('[data-p]');
      if (!b || !this.pendingPromo) return;
      const m = this.pendingPromo.find((x) => x.promo === b.dataset.p);
      this.pendingPromo = null;
      $('chess-promo').classList.add('hidden');
      if (m) this.commitMove(m);
    };
    $('chess-promo').addEventListener('click', this.onPromo);
  }

  showSetup() {
    this.gameId++;
    this.thinking = false;
    this.over = true;
    $('chess-setup').classList.remove('hidden');
  }

  flip() {
    const off = this.camera.position.clone().sub(this.controls.target);
    const sph = new THREE.Spherical().setFromVector3(off);
    this.flipAnim = { t: 0, from: sph.theta, to: sph.theta + Math.PI, sph };
  }

  setupInput() {
    const el = this.ctx.renderer.domElement;
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let down = null;
    this.onDown = (e) => { down = { x: e.clientX, y: e.clientY }; };
    this.onUp = (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6 || e.button !== 0) { down = null; return; }
      down = null;
      if (!this.isHumanTurn() || this.pendingPromo || this.anims.length) return;
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, this.camera);
      let sq = -1;
      const live = this.piecesGroup.children.filter((g) => g.userData.sq !== undefined);
      const hp = ray.intersectObjects(live, true)[0];
      if (hp) {
        let o = hp.object;
        while (o && o.userData.sq === undefined) o = o.parent;
        if (o) sq = o.userData.sq;
      }
      if (sq < 0) {
        const hb = ray.intersectObject(this.board)[0];
        if (hb) {
          const f = Math.floor(hb.point.x + 4), rr = Math.floor(4 - hb.point.z);
          if (f >= 0 && f < 8 && rr >= 0 && rr < 8) sq = rr * 8 + f;
        }
      }
      this.clickSquare(sq);
    };
    this.onKey = (e) => {
      if (e.key === 'Escape') this.deselect();
    };
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointerup', this.onUp);
    window.addEventListener('keydown', this.onKey);
  }

  clickSquare(sq) {
    if (sq < 0) { this.deselect(); return; }
    const p = this.state.b[sq];
    if (this.selected >= 0) {
      const moves = this.targets.filter((m) => m.to === sq);
      if (moves.length) {
        if (moves.length > 1 && moves[0].promo) {
          this.pendingPromo = moves;
          $('chess-promo').classList.remove('hidden');
          return;
        }
        this.commitMove(moves[0]);
        return;
      }
    }
    if (p && E.colorOf(p) === this.state.turn && sq !== this.selected) this.select(sq);
    else this.deselect();
  }

  // ------------------------------------------------------------ loop
  update(dt) {
    this.snow.update(dt);
    this.bursts.update(dt);
    if (this.flipAnim) {
      const f = this.flipAnim;
      f.t = Math.min(1, f.t + dt / 1.0);
      const k = f.t < 0.5 ? 2 * f.t * f.t : 1 - Math.pow(-2 * f.t + 2, 2) / 2;
      f.sph.theta = f.from + (f.to - f.from) * k;
      this.camera.position.setFromSpherical(f.sph).add(this.controls.target);
      this.camera.lookAt(this.controls.target);
      if (f.t >= 1) this.flipAnim = null;
    } else this.controls.update();

    for (let i = this.anims.length - 1; i >= 0; i--) {
      const a = this.anims[i];
      a.t = Math.min(1, a.t + dt / a.dur);
      const k = a.t < 0.5 ? 4 * a.t ** 3 : 1 - Math.pow(-2 * a.t + 2, 3) / 2;
      a.obj.position.lerpVectors(a.from, a.to, k);
      a.obj.position.y += Math.sin(a.t * Math.PI) * a.arc;
      if (a.t >= 1) {
        this.anims.splice(i, 1);
        a.onDone?.();
      }
    }
    // kings' stars twinkle
    for (const g of this.pm) if (g?.userData.star) g.userData.star.rotation.y += dt * 1.5;
  }

  render() { this.ctx.renderer.render(this.scene, this.camera); }
  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }

  dispose() {
    this.disposed = true;
    this.gameId++;
    const el = this.ctx.renderer.domElement;
    el.removeEventListener('pointerdown', this.onDown);
    el.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('keydown', this.onKey);
    $('chess-setup').removeEventListener('click', this.onSetup);
    $('chess-undo').removeEventListener('click', this.onUndo);
    $('chess-flip').removeEventListener('click', this.onFlip);
    $('chess-new').removeEventListener('click', this.onNew);
    $('chess-promo').removeEventListener('click', this.onPromo);
    $('chess-promo').classList.add('hidden');
    this.controls.dispose();
    $('hud-chess').classList.add('hidden');
    $('chess-setup').classList.add('hidden');
  }
}
