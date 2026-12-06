// Rubik's Cube solver for make.fun rubiks-cube-solver-01-run-20261129.
//
// A from-scratch implementation of Herbert Kociemba's two-phase algorithm
// (a public algorithm): phase 1 drives the cube into the subgroup
// <U, D, R2, F2, L2, B2> (all corners/edges oriented, slice edges in the
// slice), phase 2 finishes inside that subgroup. Unlike a plain first-
// solution two-phase solver, this one keeps searching after its first
// solution and returns the shortest solution it finds within a fixed,
// deterministic node budget, so it lands well under the 21-22 move
// answers of a first-solution solver on 16-18 move scrambles.
//
// Determinism: the search counts nodes, never the clock, and uses no
// randomness, so two runs on the same set produce byte-identical output.
// Runs as: node /bot/main.ts  (Node 22, no dependencies, no network).
// Reads  /input/<id>/cube.txt  (MAKEFUN_INPUT_DIR overrides /input).
// Writes /output/<id>/solution.txt (MAKEFUN_OUTPUT_DIR overrides /output).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube model
// Corners URF UFL ULB UBR DFR DLF DBL DRB (0..7); edges UR UF UL UB DR DF
// DL DB FR FL BL BR (0..11). A cube is cp/co (corners) + ep/eo (edges).
// A quarter turn of face f is a permutation of the cubies plus an
// orientation delta; move m = face * 3 + power (0 quarter, 1 half, 2
// counter-quarter). newX[to] = oldX[CP[f][to]], orientation adds CO/EO.

const FACES = 'URFDLB';
const CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const CO = [
  [0, 0, 0, 0, 0, 0, 0, 0], // U
  [2, 0, 0, 1, 1, 0, 0, 2], // R
  [1, 2, 0, 0, 2, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 1, 2, 0, 0, 2, 1, 0], // L
  [0, 0, 1, 2, 0, 0, 2, 1], // B
];
const EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // U
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // R
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // L
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1], // B
];

// Facelet positions of each cubie in Kociemba's 54-letter string
// (faces U R F D L B, nine facelets each, row-major as seen from outside).
const fi = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fi('U', 9), fi('R', 1), fi('F', 3)],
  [fi('U', 7), fi('F', 1), fi('L', 3)],
  [fi('U', 1), fi('L', 1), fi('B', 3)],
  [fi('U', 3), fi('B', 1), fi('R', 3)],
  [fi('D', 3), fi('F', 9), fi('R', 7)],
  [fi('D', 1), fi('L', 9), fi('F', 7)],
  [fi('D', 7), fi('B', 9), fi('L', 7)],
  [fi('D', 9), fi('R', 9), fi('B', 7)],
];
const EDGE_FACELET = [
  [fi('U', 6), fi('R', 2)], [fi('U', 8), fi('F', 2)],
  [fi('U', 4), fi('L', 2)], [fi('U', 2), fi('B', 2)],
  [fi('D', 6), fi('R', 8)], [fi('D', 2), fi('F', 8)],
  [fi('D', 4), fi('L', 8)], [fi('D', 8), fi('B', 8)],
  [fi('F', 6), fi('R', 4)], [fi('F', 4), fi('L', 6)],
  [fi('B', 6), fi('L', 4)], [fi('B', 4), fi('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** Fresh solved cube state: {cp, co, ep, eo} as plain arrays. */
function identityState() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

/** Apply one quarter turn of face f to state s, in place. */
function quarterTurn(s, f) {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let to = 0; to < 8; to++) {
    const from = CP[f][to];
    cp[to] = s.cp[from];
    co[to] = (s.co[from] + CO[f][to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = EP[f][to];
    ep[to] = s.ep[from];
    eo[to] = (s.eo[from] + EO[f][to]) % 2;
  }
  s.cp = cp; s.co = co; s.ep = ep; s.eo = eo;
}

/** Apply move m (face*3+power) to state s, in place. */
function applyMove(s, m) {
  const f = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) quarterTurn(s, f);
}

/** The cube a 54-letter facelet string names, or null when it names none. */
function stateFromFacelets(str) {
  if (typeof str !== 'string' || !/^[URFDLB]{54}$/.test(str)) return null;
  for (let i = 0; i < 6; i++) if (str[9 * i + 4] !== FACES[i]) return null;
  const s = identityState();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && str[CORNER_FACELET[i][ori]] !== 'U' && str[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = str[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = str[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex(
      (cc) => cc[0] === str[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2,
    );
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    s.cp[i] = j;
    s.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = str[EDGE_FACELET[i][0]];
    const b = str[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    s.ep[i] = j;
    s.eo[i] = o;
  }
  return s;
}

const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---------------------------------------------------------------- combinatorics
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800, 479001600];
function cnk(n, k) {
  if (k < 0 || k > n || n < 0) return 0;
  if (k > n - k) k = n - k;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

/**
 * Combination index of a set of positions: positions sorted ascending
 * p[0] < ... < p[k-1] map to sum C(p[i], i+1). Inverse below.
 */
function combIndex(positions) {
  let v = 0;
  for (let i = 0; i < positions.length; i++) v += cnk(positions[i], i + 1);
  return v;
}

/** Positions (ascending) of combination index a among n slots, k chosen. */
function combUnrank(a, n, k) {
  const out = [];
  let t = k;
  for (let r = n - 1; r >= 0 && t > 0; r--) {
    const c = cnk(r, t);
    if (a >= c) {
      out.push(r);
      a -= c;
      t--;
    }
  }
  out.reverse();
  return out;
}

/** Lehmer code of values (a permutation of 0..k-1, in order). */
function permIndex(values) {
  let v = 0;
  const k = values.length;
  for (let i = 0; i < k; i++) {
    let smaller = 0;
    for (let j = i + 1; j < k; j++) if (values[j] < values[i]) smaller++;
    v += smaller * FACT[k - 1 - i];
  }
  return v;
}

/** Permutation of 0..k-1 from its Lehmer code. */
function permUnrank(code, k) {
  const pool = [];
  for (let i = 0; i < k; i++) pool.push(i);
  const out = [];
  for (let i = 0; i < k; i++) {
    const f = FACT[k - 1 - i];
    const idx = (code / f) | 0;
    code %= f;
    out.push(pool.splice(idx, 1)[0]);
  }
  return out;
}

// ---------------------------------------------------------------- coordinates
// twist: corner orientation, 3^7 = 2187. flip: edge orientation, 2^11 = 2048.
// frToBr: slice edges FR FL BL BR (8..11): combination of their 4 positions
//   counted from the B end (so index < 24 means "in the slice") times 24
//   for their order: 495 * 24 = 11880. slice = (frToBr / 24) | 0 (0..494).
// urfToDlf: corners URF..DLF (0..5): 28 * 720 = 20160.
// urToDf: edges UR..DF (0..5): 28 * 720 = 20160 (valid once phase 1 has
//   confined them to the 8 U/D slots). urToUl / ubToDf: edges 0..2 / 3..5:
//   220 * 6 = 1320 each (336 each once confined to the 8 U/D slots).

function twistGet(co) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + co[i];
  return v;
}
function twistSet(co, v) {
  let parity = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = v % 3;
    v = (v / 3) | 0;
    parity += co[i];
  }
  co[7] = (3 - (parity % 3)) % 3;
}

function flipGet(eo) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + eo[i];
  return v;
}
function flipSet(eo, v) {
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = v % 2;
    v = (v / 2) | 0;
    parity += eo[i];
  }
  eo[11] = (2 - (parity % 2)) % 2;
}

/**
 * Slice-edge coordinate. Scan positions from the B end (position 11 down
 * to 0); r = 11 - position is the scan index. Collect the slice edges
 * (8..11) in scan order: combination of their scan positions times 24
 * plus the Lehmer code of their values in scan order.
 */
function frToBrGet(ep) {
  const positions = [];
  const values = [];
  for (let pos = 11; pos >= 0; pos--) {
    if (ep[pos] >= 8) {
      positions.push(11 - pos);
      values.push(ep[pos] - 8);
    }
  }
  // The order is the edges' order in ascending position (the scan above
  // runs the other way, so reverse it before the Lehmer code).
  return combIndex(positions) * 24 + permIndex(values.reverse());
}
function frToBrSet(ep, v) {
  const perm = permUnrank(v % 24, 4);
  const positions = combUnrank((v / 24) | 0, 12, 4); // scan indices r, ascending
  for (let i = 0; i < 12; i++) ep[i] = -1;
  // positions ascend in r, i.e. descend in actual position; the k-th
  // permutation entry belongs to the k-th smallest actual position.
  for (let k = 0; k < 4; k++) ep[11 - positions[3 - k]] = 8 + perm[k];
}

/** Corners 0..5: combination of their positions (0..7) times 720 plus order. */
function urfToDlfGet(cp) {
  const positions = [];
  const values = [];
  for (let pos = 0; pos < 8; pos++) {
    if (cp[pos] >= 0 && cp[pos] <= 5) {
      positions.push(pos);
      values.push(cp[pos]);
    }
  }
  return combIndex(positions) * 720 + permIndex(values);
}
function urfToDlfSet(cp, v) {
  const perm = permUnrank(v % 720, 6);
  const positions = combUnrank((v / 720) | 0, 8, 6);
  for (let i = 0; i < 8; i++) cp[i] = -1;
  for (let k = 0; k < 6; k++) cp[positions[k]] = perm[k];
}

/** Edges 0..5: combination of their positions (0..11) times 720 plus order. */
function urToDfGet(ep) {
  const positions = [];
  const values = [];
  for (let pos = 0; pos < 12; pos++) {
    if (ep[pos] >= 0 && ep[pos] <= 5) {
      positions.push(pos);
      values.push(ep[pos]);
    }
  }
  return combIndex(positions) * 720 + permIndex(values);
}
function urToDfSet(ep, v) {
  const perm = permUnrank(v % 720, 6);
  const positions = combUnrank((v / 720) | 0, 12, 6);
  for (let i = 0; i < 12; i++) ep[i] = -1;
  for (let k = 0; k < 6; k++) ep[positions[k]] = perm[k];
}

/** Edges 0..2 (or 3..5): combination of their positions times 6 plus order. */
function edge3Get(ep, lo) {
  const positions = [];
  const values = [];
  for (let pos = 0; pos < 12; pos++) {
    if (ep[pos] >= lo && ep[pos] <= lo + 2) {
      positions.push(pos);
      values.push(ep[pos] - lo);
    }
  }
  return combIndex(positions) * 6 + permIndex(values);
}
function edge3Set(ep, lo, v) {
  const perm = permUnrank(v % 6, 3);
  const positions = combUnrank((v / 6) | 0, 12, 3);
  for (let i = 0; i < 12; i++) ep[i] = -1;
  for (let k = 0; k < 3; k++) ep[positions[k]] = lo + perm[k];
}

function cornerParity(cp) {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cp[j] > cp[i]) s++;
  return s % 2;
}

// ---------------------------------------------------------------- tables
const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRTOBR = 11880;
const N_SLICE = 495;
const N_SLICE2 = 24;
const N_URFTODLF = 20160;
const N_URTODF = 20160;
const N_EDGE3 = 1320;
const N_PARITY = 2;

/** Phase 2's moves: U U2 U' R2 F2 D D2 D' L2 B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

/**
 * Moves allowed after a move of face `last` (6 = none yet): no face twice
 * running, and opposite faces only in the order U D, R L, F B (UD and DU
 * commute, so one order suffices).
 */
function nextMoves(last, phase2) {
  const out = [];
  const pool = phase2 ? MOVES2 : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  for (const m of pool) {
    const f = (m / 3) | 0;
    if (last !== 6 && (f === last || f === last - 3)) continue;
    out.push(m);
  }
  return out;
}
const NEXT1 = [];
const NEXT2 = [];
for (let last = 0; last < 7; last++) {
  NEXT1.push(nextMoves(last, false));
  NEXT2.push(nextMoves(last, true));
}

const T = {};

/** Move table for one coordinate: table[coord * 18 + move]. */
function buildMoveTable(size, get, set) {
  const table = new Int32Array(size * 18);
  const s = identityState();
  for (let i = 0; i < size; i++) {
    set(s, i);
    for (let f = 0; f < 6; f++) {
      for (let p = 0; p < 3; p++) {
        quarterTurn(s, f);
        table[i * 18 + f * 3 + p] = get(s);
      }
      quarterTurn(s, f); // fourth turn restores the state
    }
  }
  return table;
}

/** Breadth-first pruning table: table[i] = moves to the solved coordinate. */
function buildPruningTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let done = 1;
  for (let depth = 0; done < size; depth++) {
    for (let i = 0; i < size; i++) {
      if (table[i] !== depth) continue;
      for (let k = 0; k < moves.length; k++) {
        const j = next(i, moves[k]);
        if (table[j] === 255) {
          table[j] = depth + 1;
          done++;
        }
      }
    }
  }
  return table;
}

/** Build every table once (about a second). */
function initTables() {
  if (T.ready) return;
  T.twist = buildMoveTable(N_TWIST, (s) => twistGet(s.co), (s, v) => twistSet(s.co, v));
  T.flip = buildMoveTable(N_FLIP, (s) => flipGet(s.eo), (s, v) => flipSet(s.eo, v));
  T.frToBr = buildMoveTable(N_FRTOBR, (s) => frToBrGet(s.ep), (s, v) => frToBrSet(s.ep, v));
  T.urfToDlf = buildMoveTable(N_URFTODLF, (s) => urfToDlfGet(s.cp), (s, v) => urfToDlfSet(s.cp, v));
  T.urToDf = buildMoveTable(N_URTODF, (s) => urToDfGet(s.ep), (s, v) => urToDfSet(s.ep, v));
  T.urToUl = buildMoveTable(N_EDGE3, (s) => edge3Get(s.ep, 0), (s, v) => edge3Set(s.ep, 0, v));
  T.ubToDf = buildMoveTable(N_EDGE3, (s) => edge3Get(s.ep, 3), (s, v) => edge3Set(s.ep, 3, v));

  // Merge (URtoUL, UBtoDF) -> URtoDF for phase-1 endpoints, where both
  // 3-edge coordinates are confined to the 8 U/D slots (< 336 each).
  T.merge = new Int32Array(336 * 336);
  const a = identityState();
  const b = identityState();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      edge3Set(a.ep, 0, x);
      edge3Set(b.ep, 3, y);
      let bad = false;
      for (let i = 0; i < 12; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) {
            bad = true;
            break;
          }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = bad ? -1 : urToDfGet(b.ep);
    }
  }

  const allMoves = NEXT1[6];
  // Phase-1 pruning: (flip, slice) and (twist, slice).
  T.sliceFlip = buildPruningTable(N_FLIP * N_SLICE, allMoves, (i, m) => {
    const slice = i % N_SLICE;
    const flip = (i / N_SLICE) | 0;
    const fr = T.frToBr[slice * 24 * 18 + m];
    return T.flip[flip * 18 + m] * N_SLICE + ((fr / 24) | 0);
  });
  T.sliceTwist = buildPruningTable(N_TWIST * N_SLICE, allMoves, (i, m) => {
    const slice = i % N_SLICE;
    const twist = (i / N_SLICE) | 0;
    const fr = T.frToBr[slice * 24 * 18 + m];
    return T.twist[twist * 18 + m] * N_SLICE + ((fr / 24) | 0);
  });
  // Phase-2 pruning: (URtoDF, slice24, parity) and (URFtoDLF, slice24, parity).
  // A quarter turn flips corner parity, a half turn does not.
  const parityAfter = (parity, m) => ((m % 3) === 1 ? parity : parity ^ 1);
  T.sliceUrToDfParity = buildPruningTable(N_URTODF * N_SLICE2 * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = (i / 2 / N_SLICE2) | 0;
    return (T.urToDf[c * 18 + m] * N_SLICE2 + T.frToBr[slice * 18 + m]) * 2 + parityAfter(parity, m);
  });
  T.sliceUrfToDlfParity = buildPruningTable(N_URFTODLF * N_SLICE2 * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = (i / 2 / N_SLICE2) | 0;
    return (T.urfToDlf[c * 18 + m] * N_SLICE2 + T.frToBr[slice * 18 + m]) * 2 + parityAfter(parity, m);
  });
  T.ready = true;
}

// ---------------------------------------------------------------- search
/**
 * Solve one cube. Returns the shortest solution found within `nodeBudget`
 * search nodes (or null when none fits 22 moves). First finds any
 * solution of at most 22 moves, then keeps searching for shorter ones
 * until the budget is spent. Node-counted, so fully deterministic.
 *
 * With `firstOnly`, the search stops at the first solution it finds
 * instead of looking for shorter ones: the same iterative deepening,
 * spending the same nodes, but it can afford to reach deeper d1 within
 * a small budget. The fallback uses it to answer a cube the normal path
 * left with no solution at all (firstOnly defaults to false).
 */
function solveCube(facelets, nodeBudget, firstOnly = false) {
  initTables();
  const s = stateFromFacelets(facelets);
  if (s === null) return null;
  const flip0 = flipGet(s.eo);
  const twist0 = twistGet(s.co);
  const frToBr0 = frToBrGet(s.ep);
  const slice0 = (frToBr0 / 24) | 0;
  const parity0 = cornerParity(s.cp);
  const urfToDlf0 = urfToDlfGet(s.cp);
  const urToUl0 = edge3Get(s.ep, 0);
  const ubToDf0 = edge3Get(s.ep, 3);

  const path = new Int8Array(32);
  let best = null;
  let bestLen = 23;
  let spent = 0;
  let stop = false;

  const dist1 = (flip, twist, slice) =>
    Math.max(T.sliceFlip[flip * N_SLICE + slice], T.sliceTwist[twist * N_SLICE + slice]);
  const dist2 = (urToDf, urfToDlf, slice24, parity) =>
    Math.max(
      T.sliceUrToDfParity[(urToDf * N_SLICE2 + slice24) * 2 + parity],
      T.sliceUrfToDlfParity[(urfToDlf * N_SLICE2 + slice24) * 2 + parity],
    );

  function phase2(depth, togo, urToDf, urfToDlf, slice24, parity, lastFace) {
    if (++spent > nodeBudget) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(urToDf, urfToDlf, slice24, parity) === 0;
    if (dist2(urToDf, urfToDlf, slice24, parity) > togo) return false;
    const next = NEXT2[lastFace];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      const par = (m % 3) === 1 ? parity : parity ^ 1;
      if (
        phase2(
          depth + 1,
          togo - 1,
          T.urToDf[urToDf * 18 + m],
          T.urfToDlf[urfToDlf * 18 + m],
          T.frToBr[slice24 * 18 + m],
          par,
          (m / 3) | 0,
        )
      ) {
        return true;
      }
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    if (firstOnly && best !== null) return; // already have the first solution
    let urfToDlf = urfToDlf0;
    let frToBr = frToBr0;
    let parity = parity0;
    let urToUl = urToUl0;
    let ubToDf = ubToDf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urfToDlf = T.urfToDlf[urfToDlf * 18 + m];
      frToBr = T.frToBr[frToBr * 18 + m];
      parity = (m % 3) === 1 ? parity : parity ^ 1;
      urToUl = T.urToUl[urToUl * 18 + m];
      ubToDf = T.ubToDf[ubToDf * 18 + m];
    }
    const urToDf = T.merge[urToUl * 336 + ubToDf];
    if (urToDf < 0) return;
    const slice24 = frToBr % 24;
    const lastFace = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urToDf, urfToDlf, slice24, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urToDf, urfToDlf, slice24, parity, lastFace)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (firstOnly) stop = true; // the first solution is the answer
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, lastFace) {
    if (++spent > nodeBudget) {
      stop = true;
      return;
    }
    if (togo === 0) {
      // Canonical split: phase 1 must not end on a phase-2 move, else the
      // same solution would be found again with a longer phase 1.
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) {
        startPhase2(depth);
      }
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[lastFace];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(
        depth + 1,
        togo - 1,
        T.flip[flip * 18 + m],
        T.twist[twist * 18 + m],
        (T.frToBr[slice * 24 * 18 + m] / 24) | 0,
        (m / 3) | 0,
      );
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) {
    phase1(0, d1, flip0, twist0, slice0, 6);
  }
  return best;
}

// ---------------------------------------------------------------- driver
// One fixed node budget per cube, split from a total that keeps ten cubes
// (plus table building) comfortably inside the 60-second wall on one CPU.
const NODES_PER_CUBE = 45000000;
// The fallback's budget, spent only when the normal path finds no solution
// for a cube: a first-solution-only search that narrow a budget can carry.
const FALLBACK_NODES = 20000000;

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

initTables();
for (const ent of readdirSync(INPUT_DIR, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
  // Only real directories hold an instance; a stray file, link or other
  // entry under the input dir is not one and is skipped. (Node's type
  // stripping drops the each-entry type, so isDirectory is called off
  // the entry, not from a stat.)
  if (!ent.isDirectory()) continue;
  const id = ent.name;
  let facelets;
  try {
    facelets = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
  } catch {
    // A missing or unreadable cube is answered empty, never crashed on.
    mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
    writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), '\n');
    continue;
  }
  let moves = solveCube(facelets, NODES_PER_CUBE);
  if (moves === null) moves = solveCube(facelets, FALLBACK_NODES, true);
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(
    join(OUTPUT_DIR, id, 'solution.txt'),
    (moves === null ? [] : moves.map(moveName)).join(' ') + '\n',
  );
}
