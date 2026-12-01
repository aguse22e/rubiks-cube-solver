// Cube model for the Rubik's Cube solver bounty.
// Cubie-level representation (Kociemba convention), written from the
// geometry of the cube: no code copied from any existing solver.
//
// Corners: 0=URF 1=UFL 2=ULB 3=UBR 4=DFR 5=DLF 6=DBL 7=DRB
// Edges:   0=UR 1=UF 2=UL 3=UB 4=DR 5=DF 6=DL 7=DB 8=FR 9=FL 10=BL 11=BR
// A move table m says: newCp[i] = cp[m.cp[i]],
// newCo[i] = (co[m.cp[i]] + m.co[i]) % 3 (same shape for edges, mod 2).

export type Cubie = {
  cp: number[]; // corner permutation, cp[i] = cubie at position i
  co: number[]; // corner orientation 0..2
  ep: number[]; // edge permutation
  eo: number[]; // edge orientation 0..1
};

export const SOLVED: Cubie = {
  cp: [0, 1, 2, 3, 4, 5, 6, 7],
  co: [0, 0, 0, 0, 0, 0, 0, 0],
  ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
};

// Six quarter-turn base moves. Derived from the cube geometry:
// a clockwise turn (looking straight at the face) cycles the four
// edge/corner positions of that face and twists the corners it moves.
type MoveTable = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

const BASE: Record<string, MoveTable> = {
  U: {
    cp: [3, 0, 1, 2, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  D: {
    cp: [0, 1, 2, 3, 5, 6, 7, 4],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  R: {
    cp: [4, 1, 2, 0, 7, 5, 6, 3],
    co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  L: {
    cp: [0, 2, 6, 3, 4, 1, 5, 7],
    co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  F: {
    cp: [1, 5, 2, 3, 0, 4, 6, 7],
    co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
    eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  },
  B: {
    cp: [0, 1, 3, 7, 4, 5, 2, 6],
    co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
    eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
  },
};

// Compose move a then move b (apply a first, then b).
function compose(a: MoveTable, b: MoveTable): MoveTable {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = a.cp[b.cp[i]];
    co[i] = (a.co[b.cp[i]] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = a.ep[b.ep[i]];
    eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}

// The 18 moves in the order used by the search:
// 0 U, 1 U2, 2 U', 3 D, 4 D2, 5 D', 6 R, 7 R2, 8 R', 9 L, 10 L2, 11 L',
// 12 F, 13 F2, 14 F', 15 B, 16 B2, 17 B'
export const MOVE_NAMES = [
  "U", "U2", "U'", "D", "D2", "D'",
  "R", "R2", "R'", "L", "L2", "L'",
  "F", "F2", "F'", "B", "B2", "B'",
];

export const MOVES: MoveTable[] = (() => {
  const out: MoveTable[] = [];
  for (const face of ["U", "D", "R", "L", "F", "B"]) {
    const q = BASE[face];
    const d = compose(q, q);
    const p = compose(d, q);
    out.push(q, d, p);
  }
  return out;
})();

// Inverse move index (U <-> U', U2 <-> U2).
export const MOVE_INV = [2, 1, 0, 5, 4, 3, 8, 7, 6, 11, 10, 9, 14, 13, 12, 17, 16, 15];
// Face of a move index (0=U,1=D,2=R,3=L,4=F,5=B).
export const MOVE_FACE = [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5];

export function clone(c: Cubie): Cubie {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}

export function applyMove(c: Cubie, m: number): Cubie {
  const t = MOVES[m];
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = c.cp[t.cp[i]];
    co[i] = (c.co[t.cp[i]] + t.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = c.ep[t.ep[i]];
    eo[i] = (c.eo[t.ep[i]] + t.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}

// Apply a move in place (avoids allocation in the hot search loop).
export function applyMoveInPlace(c: Cubie, m: number): void {
  const t = MOVES[m];
  const ocp = c.cp;
  const oco = c.co;
  const oep = c.ep;
  const oeo = c.eo;
  const ncp = new Array(8);
  const nco = new Array(8);
  const nep = new Array(12);
  const neo = new Array(12);
  for (let i = 0; i < 8; i++) {
    ncp[i] = ocp[t.cp[i]];
    nco[i] = (oco[t.cp[i]] + t.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    nep[i] = oep[t.ep[i]];
    neo[i] = (oeo[t.ep[i]] + t.eo[i]) % 2;
  }
  c.cp = ncp; c.co = nco; c.ep = nep; c.eo = neo;
}

export function isSolved(c: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

export function applyMoveString(c: Cubie, s: string): Cubie {
  let out = clone(c);
  for (const tok of s.trim().split(/\s+/)) {
    if (!tok) continue;
    const idx = MOVE_NAMES.indexOf(tok);
    if (idx < 0) throw new Error("bad move token: " + tok);
    out = applyMove(out, idx);
  }
  return out;
}

// ---- facelets (Kociemba order U1..U9 R1..R9 F1..F9 D1..D9 L1..L9 B1..B9) ----
// cornerFacelet[c][k]: facelet index of corner c's k-th sticker (k=0 is U/D).
const cornerFacelet = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
// edgeFacelet[e][k]: k=0 is the U/D facelet (or F/B for the middle slice).
// DF is [D2, F8] = [28, 25] and DB is [D8, B8] = [34, 52]: the D-facelet
// indices 28 and 34 must not be swapped between them.
const edgeFacelet = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];

const FACE_OF: string[] = [];
for (let i = 0; i < 9; i++) FACE_OF.push("U");
for (let i = 0; i < 9; i++) FACE_OF.push("R");
for (let i = 0; i < 9; i++) FACE_OF.push("F");
for (let i = 0; i < 9; i++) FACE_OF.push("D");
for (let i = 0; i < 9; i++) FACE_OF.push("L");
for (let i = 0; i < 9; i++) FACE_OF.push("B");

export function toFaceletString(c: Cubie): string {
  const f = new Array<string>(54);
  // Centres never move.
  f[4] = "U"; f[13] = "R"; f[22] = "F"; f[31] = "D"; f[40] = "L"; f[49] = "B";
  for (let i = 0; i < 8; i++) {
    const cubie = c.cp[i];
    const o = c.co[i];
    for (let k = 0; k < 3; k++) {
      f[cornerFacelet[i][(k + o) % 3]] = FACE_OF[cornerFacelet[cubie][k]];
    }
  }
  for (let i = 0; i < 12; i++) {
    const cubie = c.ep[i];
    const o = c.eo[i];
    for (let k = 0; k < 2; k++) {
      f[edgeFacelet[i][(k + o) % 2]] = FACE_OF[edgeFacelet[cubie][k]];
    }
  }
  return f.join("");
}

// Parse a 54-letter facelet string back into cubie state.
export function fromFaceletString(s: string): Cubie {
  if (s.length !== 54) throw new Error("facelet string must be 54 chars, got " + s.length);
  const f = s.split("");
  const cp = new Array(8).fill(-1);
  const co = new Array(8).fill(0);
  const ep = new Array(12).fill(-1);
  const eo = new Array(12).fill(0);
  // Corners: match the colour set, then find which sticker is the U/D one.
  for (let i = 0; i < 8; i++) {
    const cols = [f[cornerFacelet[i][0]], f[cornerFacelet[i][1]], f[cornerFacelet[i][2]]];
    let cubie = -1;
    for (let c = 0; c < 8; c++) {
      const home = [
        FACE_OF[cornerFacelet[c][0]],
        FACE_OF[cornerFacelet[c][1]],
        FACE_OF[cornerFacelet[c][2]],
      ];
      if (cols.slice().sort().join("") === home.slice().sort().join("")) { cubie = c; break; }
    }
    if (cubie < 0) throw new Error("no corner cubie matches position " + i);
    cp[i] = cubie;
    // Orientation: index of the U/D-coloured sticker among this position's facelets.
    const ud = FACE_OF[cornerFacelet[cubie][0]];
    co[i] = cols.indexOf(ud);
  }
  for (let i = 0; i < 12; i++) {
    const cols = [f[edgeFacelet[i][0]], f[edgeFacelet[i][1]]];
    let cubie = -1;
    for (let e = 0; e < 12; e++) {
      const home = [FACE_OF[edgeFacelet[e][0]], FACE_OF[edgeFacelet[e][1]]];
      if (cols.slice().sort().join("") === home.slice().sort().join("")) { cubie = e; break; }
    }
    if (cubie < 0) throw new Error("no edge cubie matches position " + i);
    ep[i] = cubie;
    const prim = FACE_OF[edgeFacelet[cubie][0]];
    eo[i] = cols.indexOf(prim) === 0 ? 0 : 1;
  }
  return { cp, co, ep, eo };
}
