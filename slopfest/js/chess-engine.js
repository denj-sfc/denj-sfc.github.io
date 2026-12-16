// A small, complete chess engine: legal move generation (castling, en passant, promotion),
// check/mate/stalemate/draw detection, SAN, and an alpha-beta search for the AI.
// Squares are 0..63 with sq = rank * 8 + file; rank 0 is White's back rank.
// Pieces are characters: uppercase = White (Frost), lowercase = Black (Holly).

export const VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const FILES = 'abcdefgh';
export const sqName = (s) => FILES[s & 7] + ((s >> 3) + 1);
export const colorOf = (p) => (p === p.toUpperCase() ? 'w' : 'b');
const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const KING = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function newGame() {
  return fromFEN('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
}

export function fromFEN(fen) {
  const [placement, turn, castling, ep, half, full] = fen.split(' ');
  const b = Array(64).fill(null);
  const rows = placement.split('/');
  for (let i = 0; i < 8; i++) {
    let f = 0;
    for (const ch of rows[i]) {
      if (/\d/.test(ch)) f += +ch;
      else { b[(7 - i) * 8 + f] = ch; f++; }
    }
  }
  const s = {
    b, turn, castle: { K: castling.includes('K'), Q: castling.includes('Q'), k: castling.includes('k'), q: castling.includes('q') },
    ep: ep === '-' ? -1 : FILES.indexOf(ep[0]) + (+ep[1] - 1) * 8,
    half: +half || 0, full: +full || 1, kings: { w: b.indexOf('K'), b: b.indexOf('k') }, history: [],
  };
  s.history.push(positionKey(s));
  return s;
}

export function positionKey(s) {
  return s.b.map((p) => p || '.').join('') + s.turn + (s.castle.K ? 'K' : '') + (s.castle.Q ? 'Q' : '') + (s.castle.k ? 'k' : '') + (s.castle.q ? 'q' : '') + s.ep;
}

export function isAttacked(s, sq, by) {
  const b = s.b, f = sq & 7, r = sq >> 3;
  const up = by === 'w';
  // pawns
  const pr = r + (up ? -1 : 1);
  if (pr >= 0 && pr < 8) for (const df of [-1, 1]) {
    const pf = f + df;
    if (pf >= 0 && pf < 8 && b[pr * 8 + pf] === (up ? 'P' : 'p')) return true;
  }
  const N = up ? 'N' : 'n', K = up ? 'K' : 'k', B = up ? 'B' : 'b', R = up ? 'R' : 'r', Q = up ? 'Q' : 'q';
  for (const [df, dr] of KNIGHT) {
    const nf = f + df, nr = r + dr;
    if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8 && b[nr * 8 + nf] === N) return true;
  }
  for (const [df, dr] of KING) {
    const nf = f + df, nr = r + dr;
    if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8 && b[nr * 8 + nf] === K) return true;
  }
  for (const [df, dr] of DIAG) {
    let nf = f + df, nr = r + dr;
    while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
      const p = b[nr * 8 + nf];
      if (p) { if (p === B || p === Q) return true; break; }
      nf += df; nr += dr;
    }
  }
  for (const [df, dr] of ORTH) {
    let nf = f + df, nr = r + dr;
    while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
      const p = b[nr * 8 + nf];
      if (p) { if (p === R || p === Q) return true; break; }
      nf += df; nr += dr;
    }
  }
  return false;
}

export const inCheck = (s, color = s.turn) => isAttacked(s, s.kings[color], color === 'w' ? 'b' : 'w');

export function pseudoMoves(s, capturesOnly = false) {
  const moves = [], b = s.b, me = s.turn, them = me === 'w' ? 'b' : 'w';
  const add = (from, to, extra) => {
    const captured = b[to];
    if (capturesOnly && !captured && !extra?.ep && !extra?.promo) return;
    moves.push({ from, to, piece: b[from], captured, ...extra });
  };
  for (let sq = 0; sq < 64; sq++) {
    const p = b[sq];
    if (!p || colorOf(p) !== me) continue;
    const t = p.toLowerCase(), f = sq & 7, r = sq >> 3;
    if (t === 'p') {
      const dir = me === 'w' ? 1 : -1, start = me === 'w' ? 1 : 6, last = me === 'w' ? 7 : 0;
      const r1 = r + dir;
      const pushPromo = (to, cap) => {
        if ((to >> 3) === last) for (const pr of ['q', 'r', 'b', 'n']) moves.push({ from: sq, to, piece: p, captured: cap, promo: pr });
        else if (!capturesOnly || cap) moves.push({ from: sq, to, piece: p, captured: cap });
      };
      if (r1 >= 0 && r1 < 8 && !b[r1 * 8 + f]) {
        pushPromo(r1 * 8 + f, null);
        if (r === start && !b[(r + 2 * dir) * 8 + f] && !capturesOnly) moves.push({ from: sq, to: (r + 2 * dir) * 8 + f, piece: p, captured: null, double: true });
      }
      for (const df of [-1, 1]) {
        const nf = f + df;
        if (nf < 0 || nf > 7 || r1 < 0 || r1 > 7) continue;
        const to = r1 * 8 + nf;
        if (b[to] && colorOf(b[to]) === them) pushPromo(to, b[to]);
        else if (to === s.ep) moves.push({ from: sq, to, piece: p, captured: me === 'w' ? 'p' : 'P', ep: true });
      }
    } else if (t === 'n' || t === 'k') {
      for (const [df, dr] of t === 'n' ? KNIGHT : KING) {
        const nf = f + df, nr = r + dr;
        if (nf < 0 || nf > 7 || nr < 0 || nr > 7) continue;
        const to = nr * 8 + nf;
        if (!b[to] || colorOf(b[to]) === them) add(sq, to);
      }
      if (t === 'k' && !capturesOnly) {
        const home = me === 'w' ? 4 : 60;
        if (sq === home && !isAttacked(s, home, them)) {
          const [kc, qc] = me === 'w' ? ['K', 'Q'] : ['k', 'q'];
          const rook = me === 'w' ? 'R' : 'r';
          if (s.castle[kc] && b[home + 3] === rook && !b[home + 1] && !b[home + 2] && !isAttacked(s, home + 1, them) && !isAttacked(s, home + 2, them))
            moves.push({ from: sq, to: home + 2, piece: p, captured: null, castle: 'K' });
          if (s.castle[qc] && b[home - 4] === rook && !b[home - 1] && !b[home - 2] && !b[home - 3] && !isAttacked(s, home - 1, them) && !isAttacked(s, home - 2, them))
            moves.push({ from: sq, to: home - 2, piece: p, captured: null, castle: 'Q' });
        }
      }
    } else {
      const dirs = t === 'b' ? DIAG : t === 'r' ? ORTH : [...DIAG, ...ORTH];
      for (const [df, dr] of dirs) {
        let nf = f + df, nr = r + dr;
        while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
          const to = nr * 8 + nf;
          if (b[to]) { if (colorOf(b[to]) === them) add(sq, to); break; }
          add(sq, to);
          nf += df; nr += dr;
        }
      }
    }
  }
  return moves;
}

export function makeMove(s, m) {
  const b = s.b, me = s.turn;
  const undo = { m, castle: { ...s.castle }, ep: s.ep, half: s.half, kings: { ...s.kings } };
  b[m.from] = null;
  if (m.ep) b[m.to + (me === 'w' ? -8 : 8)] = null;
  b[m.to] = m.promo ? (me === 'w' ? m.promo.toUpperCase() : m.promo) : m.piece;
  if (m.castle) {
    const home = me === 'w' ? 4 : 60;
    if (m.castle === 'K') { b[home + 1] = b[home + 3]; b[home + 3] = null; }
    else { b[home - 1] = b[home - 4]; b[home - 4] = null; }
  }
  const t = m.piece.toLowerCase();
  if (t === 'k') {
    s.kings[me] = m.to;
    if (me === 'w') s.castle.K = s.castle.Q = false; else s.castle.k = s.castle.q = false;
  }
  for (const sq of [m.from, m.to]) {
    if (sq === 0) s.castle.Q = false;
    if (sq === 7) s.castle.K = false;
    if (sq === 56) s.castle.q = false;
    if (sq === 63) s.castle.k = false;
  }
  s.ep = m.double ? (m.from + m.to) / 2 : -1;
  s.half = t === 'p' || m.captured ? 0 : s.half + 1;
  if (me === 'b') s.full++;
  s.turn = me === 'w' ? 'b' : 'w';
  return undo;
}

export function undoMove(s, u) {
  const m = u.m, b = s.b;
  s.turn = s.turn === 'w' ? 'b' : 'w';
  const me = s.turn;
  if (me === 'b') s.full--;
  b[m.from] = m.piece;
  b[m.to] = null;
  if (m.ep) b[m.to + (me === 'w' ? -8 : 8)] = m.captured;
  else b[m.to] = m.captured;
  if (m.castle) {
    const home = me === 'w' ? 4 : 60;
    if (m.castle === 'K') { b[home + 3] = b[home + 1]; b[home + 1] = null; }
    else { b[home - 4] = b[home - 1]; b[home - 1] = null; }
  }
  s.castle = u.castle; s.ep = u.ep; s.half = u.half; s.kings = u.kings;
}

export function legalMoves(s) {
  const me = s.turn, out = [];
  for (const m of pseudoMoves(s)) {
    const u = makeMove(s, m);
    if (!inCheck(s, me)) out.push(m);
    undoMove(s, u);
  }
  return out;
}

// Play a move in the real game (keeps history for repetition and undo).
export function play(s, m) {
  const u = makeMove(s, m);
  s.history.push(positionKey(s));
  (s.undos ??= []).push(u);
  return u;
}
export function takeBack(s) {
  if (!s.undos?.length) return null;
  const u = s.undos.pop();
  undoMove(s, u);
  s.history.pop();
  return u.m;
}

function insufficient(s) {
  const pieces = s.b.filter((p) => p && p.toLowerCase() !== 'k');
  if (pieces.length === 0) return true;
  if (pieces.length === 1 && 'nb'.includes(pieces[0].toLowerCase())) return true;
  return false;
}

// 'play' | 'checkmate' | 'stalemate' | 'fifty' | 'repetition' | 'material'
export function status(s) {
  const moves = legalMoves(s);
  if (!moves.length) return inCheck(s) ? 'checkmate' : 'stalemate';
  if (s.half >= 100) return 'fifty';
  if (insufficient(s)) return 'material';
  const key = s.history[s.history.length - 1];
  if (s.history.filter((k) => k === key).length >= 3) return 'repetition';
  return 'play';
}

export function toSAN(s, m) {
  let san;
  const t = m.piece.toLowerCase();
  if (m.castle) san = m.castle === 'K' ? 'O-O' : 'O-O-O';
  else {
    san = t === 'p' ? '' : t.toUpperCase();
    if (t !== 'p') {
      const others = legalMoves(s).filter((o) => o.to === m.to && o.piece === m.piece && o.from !== m.from);
      if (others.length) {
        const sameFile = others.some((o) => (o.from & 7) === (m.from & 7));
        const sameRank = others.some((o) => o.from >> 3 === m.from >> 3);
        if (!sameFile) san += FILES[m.from & 7];
        else if (!sameRank) san += (m.from >> 3) + 1;
        else san += sqName(m.from);
      }
    }
    if (m.captured) san += (t === 'p' ? FILES[m.from & 7] : '') + 'x';
    san += sqName(m.to);
    if (m.promo) san += '=' + m.promo.toUpperCase();
  }
  const u = makeMove(s, m);
  if (inCheck(s)) san += legalMoves(s).length ? '+' : '#';
  undoMove(s, u);
  return san;
}

// ---------------------------------------------------------------- AI
const PST = {
  p: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  n: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  b: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  r: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  q: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  k: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
  ke: [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50],
};

// Static evaluation from the side-to-move's point of view.
export function evaluate(s) {
  let score = 0, nonPawn = 0;
  for (const p of s.b) if (p && !'pPkK'.includes(p)) nonPawn += VALUE[p.toLowerCase()];
  const endgame = nonPawn <= 2600;
  for (let sq = 0; sq < 64; sq++) {
    const p = s.b[sq];
    if (!p) continue;
    const t = p.toLowerCase(), w = p !== t, f = sq & 7, r = sq >> 3;
    const idx = w ? (7 - r) * 8 + f : r * 8 + f;
    const table = t === 'k' && endgame ? PST.ke : PST[t];
    const v = VALUE[t] + table[idx];
    score += w ? v : -v;
  }
  return s.turn === 'w' ? score : -score;
}

const MATE = 100000;
function orderMoves(moves) {
  for (const m of moves) {
    m._o = (m.captured ? 10 * VALUE[m.captured.toLowerCase()] - VALUE[m.piece.toLowerCase()] + 1000 : 0) + (m.promo === 'q' ? 900 : 0);
  }
  return moves.sort((a, b) => b._o - a._o);
}

export function search(s, depth, { randomness = 0, timeLimit = 4000 } = {}) {
  let nodes = 0;
  const deadline = performance.now() + timeLimit;
  let outOfTime = false;

  function quiesce(alpha, beta, qd) {
    nodes++;
    const stand = evaluate(s);
    if (stand >= beta) return beta;
    if (alpha < stand) alpha = stand;
    if (qd <= 0) return alpha;
    const me = s.turn;
    for (const m of orderMoves(pseudoMoves(s, true))) {
      const u = makeMove(s, m);
      if (inCheck(s, me)) { undoMove(s, u); continue; }
      const score = -quiesce(-beta, -alpha, qd - 1);
      undoMove(s, u);
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  function negamax(d, alpha, beta, ply) {
    nodes++;
    if ((nodes & 1023) === 0 && performance.now() > deadline) outOfTime = true;
    if (d <= 0 || outOfTime) return quiesce(alpha, beta, 4);
    const me = s.turn;
    let legal = 0;
    for (const m of orderMoves(pseudoMoves(s))) {
      const u = makeMove(s, m);
      if (inCheck(s, me)) { undoMove(s, u); continue; }
      legal++;
      const score = -negamax(d - 1, -beta, -alpha, ply + 1);
      undoMove(s, u);
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    if (!legal) return inCheck(s, me) ? -MATE + ply : 0;
    return alpha;
  }

  const root = orderMoves(legalMoves(s));
  if (!root.length) return null;
  let best = root[0], bestScore = -Infinity;
  for (const m of root) {
    const u = makeMove(s, m);
    // With randomness we need exact scores, so search with a full window.
    const alpha = randomness ? -MATE - 1 : Math.max(-MATE - 1, bestScore);
    const score = -negamax(depth - 1, -MATE - 1, -alpha, 1) + (randomness ? (Math.random() - 0.5) * randomness : 0);
    undoMove(s, u);
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return best;
}
