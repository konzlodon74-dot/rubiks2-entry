// Rubik's Cube solver for rubiks-cube-solver-01-run-20261129.
// Kociemba two-phase search written from scratch for this entry:
//   phase 1 drives twist/flip/UD-slice coordinates to the subgroup <U,D,R2,F2,L2,B2>,
//   phase 2 solves inside that subgroup with corner/UD-edge/slice permutation coordinates.
// Unlike a first-solution solver, it keeps searching (node-counted, deterministic) for
// shorter solutions, tries both the cube and its inverse, and simplifies the result.
// Reads /input/<id>/cube.txt (54-letter Kociemba facelet string), writes
// /output/<id>/solution.txt. Local runs may override dirs with
// MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const IN = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const FACES = 'URFDLB';

// ---------------------------------------------------------------- cubie model
// Corners: URF UFL ULB UBR DFR DLF DBL DRB (0..7). Edges: UR UF UL UB DR DF DL DB FR FL BL BR (0..11).
// Quarter turns U,R,F,D,L,B as cubie permutations + orientation deltas (the cube's definition).
const QT = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Facelet positions of each corner/edge cubie slot (Kociemba order U,R,F,D,L,B).
const CF = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const EF = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
const CCOL = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const ECOL = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function parseCube(s) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    let o = 0;
    while (o < 3 && s[CF[i][o]] !== 'U' && s[CF[i][o]] !== 'D') o++;
    const a = s[CF[i][o]], b = s[CF[i][(o + 1) % 3]], c = s[CF[i][(o + 2) % 3]];
    cp[i] = CCOL.findIndex((x) => x[0] === a && x[1] === b && x[2] === c);
    co[i] = o;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EF[i][0]], b = s[EF[i][1]];
    let j = ECOL.findIndex((x) => x[0] === a && x[1] === b);
    if (j >= 0) { ep[i] = j; eo[i] = 0; }
    else { ep[i] = ECOL.findIndex((x) => x[0] === b && x[1] === a); eo[i] = 1; }
  }
  return { cp, co, ep, eo };
}

function applyQT(c, q) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { const f = q.cp[i]; cp[i] = c.cp[f]; co[i] = (c.co[f] + q.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { const f = q.ep[i]; ep[i] = c.ep[f]; eo[i] = (c.eo[f] + q.eo[i]) % 2; }
  return { cp, co, ep, eo };
}
const ident = () => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] });

// ---------------------------------------------------------------- coordinates
const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495, N_PERM8 = 40320, N_SPERM = 24;
const SLICE_SOLVED = 494; // slice cubies in positions 8..11 under the combinadic below
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const CNK = [];
for (let n = 0; n < 13; n++) { CNK.push([]); for (let k = 0; k < 13; k++) CNK[n].push(k === 0 ? 1 : n === 0 ? 0 : (CNK[n - 1][k - 1] ?? 0) + (CNK[n - 1][k] ?? 0)); }

const getTwist = (c) => { let v = 0; for (let i = 0; i < 7; i++) v = v * 3 + c.co[i]; return v; };
const getFlip = (c) => { let v = 0; for (let i = 0; i < 11; i++) v = v * 2 + c.eo[i]; return v; };
function getSlice(c) {
  let v = 0, k = 0;
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) { k++; v += CNK[i][k]; }
  return v;
}
function permIndex(p) { // Lehmer code of a permutation of 0..n-1
  const n = p.length; let v = 0;
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i + 1; j < n; j++) if (p[j] < p[i]) s++; v += s * FACT[n - 1 - i]; }
  return v;
}
function permFromIndex(v, n) {
  const p = new Array(n), avail = Array.from({ length: n }, (_, i) => i);
  for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i]; const k = (v / f) | 0; v -= k * f; p[i] = avail.splice(k, 1)[0]; }
  return p;
}
const getCornerPerm = (c) => permIndex(c.cp);
const getUDEdgePerm = (c) => permIndex(c.ep.slice(0, 8));
const getSlicePerm = (c) => permIndex(c.ep.slice(8).map((x) => x - 8));

function setTwist(c, v) { let s = 0; for (let i = 6; i >= 0; i--) { c.co[i] = v % 3; v = (v / 3) | 0; s += c.co[i]; } c.co[7] = (3 - (s % 3)) % 3; }
function setFlip(c, v) { let s = 0; for (let i = 10; i >= 0; i--) { c.eo[i] = v % 2; v = (v / 2) | 0; s += c.eo[i]; } c.eo[11] = (2 - (s % 2)) % 2; }
function setSlice(c, v) {
  const pos = []; let k = 4;
  for (let i = 11; i >= 0 && k > 0; i--) if (CNK[i][k] <= v) { v -= CNK[i][k]; pos.push(i); k--; }
  pos.reverse();
  let a = 0, b = 8;
  for (let i = 0; i < 12; i++) c.ep[i] = pos.includes(i) ? b++ : a++;
}

// ---------------------------------------------------------------- tables
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN2 = new Uint8Array(18); for (const m of MOVES2) IN2[m] = 1;
const NEXT1 = [], NEXT2 = [];
for (let last = 0; last < 7; last++) {
  const a = [], b = [];
  for (let f = 0; f < 6; f++) if (last === 6 || (f !== last && f !== last - 3)) for (let p = 0; p < 3; p++) a.push(f * 3 + p);
  for (const m of MOVES2) { const f = (m / 3) | 0; if (last === 6 || (f !== last && f !== last - 3)) b.push(m); }
  NEXT1.push(Int8Array.from(a)); NEXT2.push(Int8Array.from(b));
}

let twistMove, flipMove, sliceMove, cornerMove, udEdgeMove, slicePermMove;
let pruneSliceTwist, pruneSliceFlip, pruneCornerSlice, pruneUDEdgeSlice;

function buildMoveTable(size, set, get, cornerSide) {
  const t = new Int32Array(size * 18);
  for (let i = 0; i < size; i++) {
    const base = ident(); set(base, i);
    for (let f = 0; f < 6; f++) { let c = base; for (let p = 0; p < 3; p++) { c = applyQT(c, QT[f]); t[i * 18 + f * 3 + p] = get(c); } }
  }
  return t;
}
function buildPrune(size, start, moves, next) {
  const t = new Uint8Array(size).fill(255);
  t[start] = 0;
  let frontier = [start], depth = 0;
  while (frontier.length) {
    const nf = [];
    for (const i of frontier) for (const m of moves) { const j = next(i, m); if (t[j] === 255) { t[j] = depth + 1; nf.push(j); } }
    frontier = nf; depth++;
  }
  return t;
}
function initTables() {
  twistMove = buildMoveTable(N_TWIST, setTwist, getTwist, true);
  flipMove = buildMoveTable(N_FLIP, setFlip, getFlip, false);
  sliceMove = buildMoveTable(N_SLICE, setSlice, getSlice, false);
  cornerMove = buildMoveTable(N_PERM8, (c, v) => { c.cp = permFromIndex(v, 8); }, getCornerPerm, true);
  udEdgeMove = buildMoveTable(N_PERM8, (c, v) => { const p = permFromIndex(v, 8); for (let i = 0; i < 8; i++) c.ep[i] = p[i]; }, getUDEdgePerm, false);
  slicePermMove = buildMoveTable(N_SPERM, (c, v) => { const p = permFromIndex(v, 4); for (let i = 0; i < 4; i++) c.ep[8 + i] = p[i] + 8; }, getSlicePerm, false);
  const ALL = Array.from({ length: 18 }, (_, i) => i);
  pruneSliceTwist = buildPrune(N_TWIST * N_SLICE, SLICE_SOLVED, ALL, (i, m) => twistMove[((i / N_SLICE) | 0) * 18 + m] * N_SLICE + sliceMove[(i % N_SLICE) * 18 + m]);
  pruneSliceFlip = buildPrune(N_FLIP * N_SLICE, SLICE_SOLVED, ALL, (i, m) => flipMove[((i / N_SLICE) | 0) * 18 + m] * N_SLICE + sliceMove[(i % N_SLICE) * 18 + m]);
  pruneCornerSlice = buildPrune(N_PERM8 * N_SPERM, 0, MOVES2, (i, m) => cornerMove[((i / N_SPERM) | 0) * 18 + m] * N_SPERM + slicePermMove[(i % N_SPERM) * 18 + m]);
  pruneUDEdgeSlice = buildPrune(N_PERM8 * N_SPERM, 0, MOVES2, (i, m) => udEdgeMove[((i / N_SPERM) | 0) * 18 + m] * N_SPERM + slicePermMove[(i % N_SPERM) * 18 + m]);
}

// ---------------------------------------------------------------- search
function solveCube(cube, nodeBudget, maxLen) {
  const twist0 = getTwist(cube), flip0 = getFlip(cube), slice0 = getSlice(cube);
  const corner0 = getCornerPerm(cube), ud0 = getUDEdgePerm(cube), sp0 = getSlicePerm(cube);
  const path = new Int8Array(64);
  let best = null, bestLen = maxLen + 1, spent = 0, stop = false;
  const d1 = (tw, fl, sl) => Math.max(pruneSliceTwist[tw * N_SLICE + sl], pruneSliceFlip[fl * N_SLICE + sl]);
  const d2 = (cp, ud, sp) => Math.max(pruneCornerSlice[cp * N_SPERM + sp], pruneUDEdgeSlice[ud * N_SPERM + sp]);

  function phase2(depth, togo, cp, ud, sp, last) {
    if (++spent > nodeBudget) { stop = true; return false; }
    if (togo === 0) return cp === 0 && ud === 0 && sp === 0;
    if (d2(cp, ud, sp) > togo) return false;
    const nx = NEXT2[last];
    for (let k = 0; k < nx.length; k++) {
      const m = nx[k]; path[depth] = m;
      if (phase2(depth + 1, togo - 1, cornerMove[cp * 18 + m], udEdgeMove[ud * 18 + m], slicePermMove[sp * 18 + m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }
  function startPhase2(len1) {
    // Phase-2 coordinates are not closed under phase-1 moves, so derive them from the cubie state.
    let c = cube;
    for (let i = 0; i < len1; i++) { const m = path[i]; for (let p = 0; p <= m % 3; p++) c = applyQT(c, QT[(m / 3) | 0]); }
    const cp = getCornerPerm(c), ud = getUDEdgePerm(c), sp = getSlicePerm(c);
    const last = len1 === 0 ? 6 : (path[len1 - 1] / 3) | 0;
    for (let len2 = d2(cp, ud, sp); len1 + len2 < bestLen; len2++) {
      if (phase2(len1, len2, cp, ud, sp, last)) { best = Array.from(path.subarray(0, len1 + len2)); bestLen = len1 + len2; return; }
      if (stop) return;
    }
  }
  function phase1(depth, togo, tw, fl, sl, last) {
    if (++spent > nodeBudget) { stop = true; return; }
    if (togo === 0) { if (tw === 0 && fl === 0 && sl === SLICE_SOLVED && (depth === 0 || !IN2[path[depth - 1]])) startPhase2(depth); return; }
    if (d1(tw, fl, sl) > togo) return;
    const nx = NEXT1[last];
    for (let k = 0; k < nx.length; k++) {
      const m = nx[k]; path[depth] = m;
      phase1(depth + 1, togo - 1, twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], (m / 3) | 0);
      if (stop) return;
    }
  }
  for (let len1 = d1(twist0, flip0, slice0); len1 < bestLen && !stop; len1++) phase1(0, len1, twist0, flip0, slice0, 6);
  return { moves: best, nodes: spent };
}

function invertCube(c) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[c.cp[i]] = i; co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c.ep[i]] = i; eo[c.ep[i]] = c.eo[i]; }
  return { cp, co, ep, eo };
}
const invertMove = (m) => ((m / 3) | 0) * 3 + (m % 3 === 1 ? 1 : 2 - (m % 3));

function simplify(moves) {
  const out = [];
  for (const m of moves) {
    const f = (m / 3) | 0, p = (m % 3) + 1; // quarter-turn units 1..3
    if (out.length && ((out[out.length - 1] / 3) | 0) === f) {
      const q = ((out[out.length - 1] % 3) + 1 + p) % 4;
      out.pop();
      if (q !== 0) out.push(f * 3 + (q - 1));
    } else out.push(m);
  }
  return out;
}

function solveBest(cube, budget) {
  const half = Math.floor(budget / 2);
  let r = solveCube(cube, half, 22);
  let best = r.moves;
  const inv = solveCube(invertCube(cube), budget - half, best ? best.length - 1 : 22);
  if (inv.moves) {
    const cand = inv.moves.slice().reverse().map(invertMove);
    if (!best || cand.length < best.length) best = cand;
  }
  if (!best) { // safety net: plain first-solution search with a fresh small budget
    const r2 = solveCube(cube, 2_000_000, 22);
    best = r2.moves ?? [];
  }
  return simplify(best);
}

const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---------------------------------------------------------------- driver
initTables();
const ids = readdirSync(IN).sort();
const cubes = ids.map((id) => parseCube(readFileSync(join(IN, id, 'cube.txt'), 'utf8').trim()));
// Pass 1: guarantee a solution for every cube. Pass 2: spend a bigger budget improving each.
const BUDGET1 = 300_000;
const BUDGET2 = 20_000_000;
const answers = cubes.map((c) => solveBest(c, BUDGET1));
for (let i = 0; i < cubes.length; i++) {
  const better = solveBest(cubes[i], BUDGET2);
  if (better.length && better.length < answers[i].length) answers[i] = better;
}
for (let i = 0; i < ids.length; i++) {
  mkdirSync(join(OUT, ids[i]), { recursive: true });
  writeFileSync(join(OUT, ids[i], 'solution.txt'), answers[i].map(moveName).join(' ') + '\n');
}
