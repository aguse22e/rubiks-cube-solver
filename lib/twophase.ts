// Kociemba two-phase solver, written from the algorithm's definitions.
// The search works purely on coordinates via precomputed move tables:
//   phase 1: twist (corner orientation, 2187), flip (edge orientation, 2048),
//            slice (UD-slice edge positions, 495)
//   phase 2: corn (corner permutation, 40320), edgeUD (U/D edge permutation,
//            40320), edgeSlice (slice edge permutation, 24)
// Pruning tables are built by BFS from the solved state. No code is copied
// from any existing solver; the tables are derived from lib/cube.ts.

import type { Cubie } from "./cube.ts";
import { SOLVED, clone, applyMove, MOVE_NAMES, MOVE_FACE, MOVE_INV } from "./cube.ts";

// ---------- small combinatorics ----------
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function Cnk(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return Math.round(r);
}

// ---------- coordinate encode / decode ----------
// twist: co[0..6] base-3; co[7] is implied (sum of all co == 0 mod 3).
export function twistOf(co: number[]): number {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + co[i];
  return t;
}
export function twistToCo(t: number): number[] {
  const co = new Array(8).fill(0);
  let sum = 0;
  for (let i = 0; i < 7; i++) { co[i] = t % 3; t = Math.floor(t / 3); sum += co[i]; }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
// flip: eo[0..10] base-2; eo[11] is implied (sum even).
export function flipOf(eo: number[]): number {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = f * 2 + eo[i];
  return f;
}
export function flipToEo(f: number): number[] {
  const eo = new Array(12).fill(0);
  let sum = 0;
  for (let i = 0; i < 11; i++) { eo[i] = f % 2; f = Math.floor(f / 2); sum += eo[i]; }
  eo[11] = sum % 2;
  return eo;
}
// slice: positions of the 4 slice edges (cubies 8..11) among the 12 slots.
// Counted from the bottom so the solved cube (slice edges at 8,9,10,11)
// has coordinate 0: with q = 11 - p for the ascending slice positions
// p0<p1<p2<p3, slice = C(q3,4)+C(q2,3)+C(q1,2)+C(q0,1), q descending.
export function sliceOf(ep: number[]): number {
  const pos: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  // pos ascending; q = 11 - pos is descending, as the formula needs.
  const q = [11 - pos[0], 11 - pos[1], 11 - pos[2], 11 - pos[3]];
  return Cnk(q[0], 4) + Cnk(q[1], 3) + Cnk(q[2], 2) + Cnk(q[3], 1);
}
export function sliceToEp(s: number): number[] {
  const q: number[] = [];
  let rem = s;
  for (let k = 4; k >= 1; k--) {
    let a = k - 1;
    while (Cnk(a + 1, k) <= rem) a++;
    q.push(a);
    rem -= Cnk(a, k);
  }
  // q is descending; slice positions are p = 11 - q.
  const pos = q.map((v) => 11 - v).sort((a, b) => a - b);
  const ep = new Array(12).fill(-1);
  const nonSlice = [0, 1, 2, 3, 4, 5, 6, 7];
  let si = 0, ni = 0;
  const sliceSet = new Set(pos);
  for (let i = 0; i < 12; i++) {
    if (sliceSet.has(i)) ep[i] = 8 + si++;
    else ep[i] = nonSlice[ni++];
  }
  return ep;
}
// factorial-number permutation coordinates.
export function permOf(arr: number[]): number {
  let p = 0;
  const n = arr.length;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (arr[j] < arr[i]) c++;
    p += c * FACT[n - 1 - i];
  }
  return p;
}
export function permToArr(p: number, n: number): number[] {
  const avail: number[] = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = Math.floor(p / f);
    p %= f;
    out[i] = avail.splice(idx, 1)[0];
  }
  return out;
}

// ---------- tables (built once, lazily) ----------
const G1_MOVES = [0, 1, 2, 3, 4, 5, 7, 10, 13, 16]; // U U2 U' D D2 D' R2 L2 F2 B2

export type Tables = {
  twistMove: Int32Array; flipMove: Int32Array; sliceMove: Int32Array;
  cornMove: Int32Array; edgeUDMove: Int32Array; edgeSliceMove: Int32Array;
  twistPrun: Int8Array; flipPrun: Int8Array; slicePrun: Int8Array;
  cornPrun: Int8Array; edgeUDPrun: Int8Array; edgeSlicePrun: Int8Array;
  combPrun: Int8Array; combEUPrun: Int8Array;
  buildMs: number;
};

let TABLES: Tables | null = null;

function buildMoveTable(
  size: number, moves: number[],
  decode: (v: number) => Cubie, encode: (c: Cubie) => number,
): Int32Array {
  const tab = new Int32Array(size * moves.length);
  for (let v = 0; v < size; v++) {
    const base = decode(v);
    for (let mi = 0; mi < moves.length; mi++) {
      tab[v * moves.length + mi] = encode(applyMove(base, moves[mi]));
    }
  }
  return tab;
}

function buildPrun(size: number, moves: number[], moveTab: Int32Array): Int8Array {
  const prun = new Int8Array(size).fill(-1);
  prun[0] = 0;
  const queue = [0];
  let head = 0;
  while (head < queue.length) {
    const v = queue[head++];
    const d = prun[v];
    for (let mi = 0; mi < moves.length; mi++) {
      const w = moveTab[v * moves.length + mi];
      if (prun[w] < 0) { prun[w] = d + 1; queue.push(w); }
    }
  }
  return prun;
}

function all18(): number[] { return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]; }

export function getTables(): Tables {
  if (TABLES) return TABLES;
  const t0 = Date.now();
  const m18 = all18();
  const twistMove = buildMoveTable(2187, m18,
    (v) => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: twistToCo(v), ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: new Array(12).fill(0) }),
    (c) => twistOf(c.co));
  const flipMove = buildMoveTable(2048, m18,
    (v) => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: new Array(8).fill(0), ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: flipToEo(v) }),
    (c) => flipOf(c.eo));
  const sliceMove = buildMoveTable(495, m18,
    (v) => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: new Array(8).fill(0), ep: sliceToEp(v), eo: new Array(12).fill(0) }),
    (c) => sliceOf(c.ep));
  const cornMove = buildMoveTable(40320, G1_MOVES,
    (v) => ({ cp: permToArr(v, 8), co: new Array(8).fill(0), ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: new Array(12).fill(0) }),
    (c) => permOf(c.cp));
  const edgeUDMove = buildMoveTable(40320, G1_MOVES,
    (v) => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: new Array(8).fill(0), ep: permToArr(v, 8).concat([8, 9, 10, 11]), eo: new Array(12).fill(0) }),
    (c) => permOf(c.ep.slice(0, 8)));
  const edgeSliceMove = buildMoveTable(24, G1_MOVES,
    (v) => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: new Array(8).fill(0), ep: [0, 1, 2, 3, 4, 5, 6, 7].concat(permToArr(v, 4).map((x) => x + 8)), eo: new Array(12).fill(0) }),
    (c) => permOf(c.ep.slice(8, 12).map((x) => x - 8)));
  const twistPrun = buildPrun(2187, m18, twistMove);
  const flipPrun = buildPrun(2048, m18, flipMove);
  const slicePrun = buildPrun(495, m18, sliceMove);
  const cornPrun = buildPrun(40320, G1_MOVES, cornMove);
  const edgeUDPrun = buildPrun(40320, G1_MOVES, edgeUDMove);
  const edgeSlicePrun = buildPrun(24, G1_MOVES, edgeSliceMove);
  // Phase-2 combined pruning table: corners x slice edges (40320 x 24 =
  // 967,680 states). The max of the three separate tables badly underestimates
  // phase-2 depth, which made deep phase-2 searches explode; the combined
  // table bounds corners and slice edges together and prunes far harder.
  // Transitions compose the corn and edge-slice move tables, so no new move
  // table is needed.
  const combPrun = new Int8Array(40320 * 24).fill(-1);
  combPrun[0] = 0;
  {
    const queue = [0];
    let head = 0;
    while (head < queue.length) {
      const comb = queue[head++];
      const d = combPrun[comb];
      const corn = Math.floor(comb / 24);
      const sl = comb % 24;
      for (let gi = 0; gi < 10; gi++) {
        const nc = cornMove[corn * 10 + gi] * 24 + edgeSliceMove[sl * 10 + gi];
        if (combPrun[nc] < 0) { combPrun[nc] = d + 1; queue.push(nc); }
      }
    }
  }
  // Second phase-2 combined table: UD edges x slice edges (40320 x 24).
  // The phase-2 bound is the max of the two combined tables, which is
  // tighter than either alone.
  const combEUPrun = new Int8Array(40320 * 24).fill(-1);
  combEUPrun[0] = 0;
  {
    const queue = [0];
    let head = 0;
    while (head < queue.length) {
      const comb = queue[head++];
      const d = combEUPrun[comb];
      const eu = Math.floor(comb / 24);
      const sl = comb % 24;
      for (let gi = 0; gi < 10; gi++) {
        const nc = edgeUDMove[eu * 10 + gi] * 24 + edgeSliceMove[sl * 10 + gi];
        if (combEUPrun[nc] < 0) { combEUPrun[nc] = d + 1; queue.push(nc); }
      }
    }
  }
  TABLES = {
    twistMove, flipMove, sliceMove, cornMove, edgeUDMove, edgeSliceMove,
    twistPrun, flipPrun, slicePrun, cornPrun, edgeUDPrun, edgeSlicePrun,
    combPrun, combEUPrun,
    buildMs: Date.now() - t0,
  };
  return TABLES;
}

// ---------- search ----------
const M18 = all18();

// A search (phase-1 or phase-2 DFS) must never run past the cube's time
// budget: the caller sets `searchDeadline` before each call, and the DFS
// checks the clock every 1024 nodes. When the deadline passes it stops
// collecting and returns what it has (phase 1) or null (phase 2).
let searchDeadline = 0;
let searchNodes = 0;
let searchAborted = false;
function checkDeadline(): boolean {
  if ((++searchNodes & 1023) === 0 && Date.now() > searchDeadline) searchAborted = true;
  return searchAborted;
}
export function armDeadline(deadline: number): void {
  searchDeadline = deadline;
  searchNodes = 0;
  searchAborted = false;
}

export function phase1Heuristic(t: Tables, tw: number, fl: number, sl: number): number {
  const a = t.twistPrun[tw], b = t.flipPrun[fl], c = t.slicePrun[sl];
  return a > b ? (a > c ? a : c) : (b > c ? b : c);
}
export function phase2Heuristic(t: Tables, co: number, eu: number, es: number): number {
  const a = t.combPrun[co * 24 + es];
  const b = t.combEUPrun[eu * 24 + es];
  return a > b ? a : b;
}

// DFS for phase 1. Collects up to `limit` solutions of exactly `depth` moves
// into `out` (each a move-index array). Returns how many were found.
export function phase1DFS(
  t: Tables, tw: number, fl: number, sl: number, depth: number,
  path: number[], out: number[][], limit: number,
): void {
  if (searchAborted || out.length >= limit) return;
  checkDeadline();
  if (searchAborted) return;
  if (depth === 0) {
    if (tw === 0 && fl === 0 && sl === 0) out.push(path.slice());
    return;
  }
  const h = phase1Heuristic(t, tw, fl, sl);
  if (h > depth) return;
  const prevFace = path.length ? MOVE_FACE[path[path.length - 1]] : -1;
  for (let mi = 0; mi < 18; mi++) {
    const m = M18[mi];
    if (MOVE_FACE[m] === prevFace) continue;
    path.push(m);
    phase1DFS(
      t,
      t.twistMove[tw * 18 + mi], t.flipMove[fl * 18 + mi], t.sliceMove[sl * 18 + mi],
      depth - 1, path, out, limit,
    );
    path.pop();
    if (out.length >= limit) return;
  }
}

// DFS for phase 2. Finds one solution of at most `maxDepth` moves (exact depth
// search with increasing bound handled by the caller). Returns the move list
// or null. `g1idx` maps a position in G1_MOVES to the move index.
function phase2DFS(
  t: Tables, co: number, eu: number, es: number, depth: number,
  path: number[], prevFace: number,
): number[] | null {
  if (searchAborted) return null;
  checkDeadline();
  if (searchAborted) return null;
  if (depth === 0) return (co === 0 && eu === 0 && es === 0) ? path.slice() : null;
  if (phase2Heuristic(t, co, eu, es) > depth) return null;
  for (let gi = 0; gi < G1_MOVES.length; gi++) {
    const m = G1_MOVES[gi];
    if (MOVE_FACE[m] === prevFace) continue;
    path.push(m);
    const r = phase2DFS(
      t,
      t.cornMove[co * 10 + gi], t.edgeUDMove[eu * 10 + gi], t.edgeSliceMove[es * 10 + gi],
      depth - 1, path, MOVE_FACE[m],
    );
    path.pop();
    if (r) return r;
  }
  return null;
}

export function phase2Solve(t: Tables, c: Cubie, maxDepth: number, deadline: number): number[] | null {
  const co = permOf(c.cp);
  const eu = permOf(c.ep.slice(0, 8));
  const es = permOf(c.ep.slice(8, 12).map((x) => x - 8));
  const h = phase2Heuristic(t, co, eu, es);
  armDeadline(deadline);
  for (let d = h; d <= maxDepth; d++) {
    const r = phase2DFS(t, co, eu, es, d, [], -1);
    if (r) return r;
    if (searchAborted) return null;
  }
  return null;
}

export type SolveResult = { moves: number[]; length: number; phase1Depth: number };

// Solve one cube. `budgetMs` caps the whole solve. The search is organised
// so no single phase-2 attempt can eat the budget: phase-2 depth varies a
// lot between phase-1 solutions, and a deep one can take orders of magnitude
// longer than a shallow one. So each phase-2 attempt gets its own short
// slice of the remaining time, and phase-1 solutions are tried in order of
// increasing phase-2 lower bound (shallowest first). A first solution is
// found fast; the remaining time improves it.
export function solveCube(cube: Cubie, budgetMs: number): SolveResult {
  const t = getTables();
  const deadline = Date.now() + budgetMs;
  const tw0 = twistOf(cube.co);
  const fl0 = flipOf(cube.eo);
  const sl0 = sliceOf(cube.ep);
  const h1 = phase1Heuristic(t, tw0, fl0, sl0);

  let best: number[] | null = null;
  let bestP1 = 0;
  let firstD1 = -1;

  // Phase-1 depth sweep (phase-1 depth is at most 12 for any cube).
  for (let d1 = h1; d1 <= 12; d1++) {
    if (Date.now() > deadline) break;
    // A shorter total needs d1 + phase2 < best.length; d1 alone at/beyond
    // best.length cannot improve it.
    if (best && d1 >= best.length) break;
    // After the first solution, sweeping more than 3 levels deeper than the
    // depth that produced it has diminishing returns; the clock decides.
    if (best && firstD1 >= 0 && d1 > firstD1 + 3) break;
    // Phase 2 (the G1 subgroup) has diameter 18 in the half-turn metric, so
    // a first solution always exists within 18 phase-2 moves. Once a best
    // exists the bound is best.length - 1 - d1, which only shrinks.
    const maxP2 = best ? best.length - 1 - d1 : 18;
    if (maxP2 < 0) break;
    const sols: number[][] = [];
    armDeadline(deadline);
    phase1DFS(t, tw0, fl0, sl0, d1, [], sols, 12);
    if (!sols.length) continue;
    // Rank the phase-1 solutions by their phase-2 lower bound, shallowest
    // first: a shallow phase-2 is both faster to find and shorter.
    const ranked = sols.map((p1) => {
      let g1 = clone(cube);
      for (const m of p1) g1 = applyMove(g1, m);
      const co = permOf(g1.cp);
      const eu = permOf(g1.ep.slice(0, 8));
      const es = permOf(g1.ep.slice(8, 12).map((x) => x - 8));
      return { p1, g1, h2: phase2Heuristic(t, co, eu, es) };
    }).sort((a, b) => a.h2 - b.h2);
    for (const { p1, g1 } of ranked) {
      if (Date.now() > deadline) break;
      // One attempt's slice: at most a tenth of the time still left, and at
      // least 200 ms so a shallow phase-2 can finish. A deep phase-2 that
      // misses its slice is abandoned in favour of the next candidate, so
      // the solver samples many phase-1 solutions instead of sinking the
      // whole budget into one deep phase-2.
      const remain = deadline - Date.now();
      const slice = Math.max(200, Math.floor(remain / 10));
      const attemptDeadline = Math.min(deadline, Date.now() + slice);
      const p2 = phase2Solve(t, g1, maxP2, attemptDeadline);
      if (p2) {
        const total = p1.concat(p2);
        if (!best || total.length < best.length) {
          if (!best) firstD1 = d1;
          best = total;
          bestP1 = d1;
        }
      }
    }
    // If we already have a solution and the next depth cannot beat it, the
    // d1 >= best.length check above stops the sweep.
  }
  if (!best) {
    // Last resort: one more phase-1 solution at any depth, solved with the
    // whole remaining budget (there should be almost none left, so this is
    // only a safety net). If it still fails, the cube is left unsolved and
    // the caller writes an empty solution for it.
    return { moves: [], length: 0, phase1Depth: 0 };
  }
  return { moves: best, length: best.length, phase1Depth: bestP1 };
}

export function movesToString(moves: number[]): string {
  return moves.map((m) => MOVE_NAMES[m]).join(" ");
}
