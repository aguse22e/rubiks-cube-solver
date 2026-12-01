// Entry point for the Rubik's Cube solver bounty.
// Reads MAKEFUN_INPUT_DIR/<id>/cube.txt (54-letter facelet strings) and
// writes MAKEFUN_OUTPUT_DIR/<id>/solution.txt (a move string) for each cube.
// One run covers the whole set (10 cubes) in at most 60 seconds; the time
// budget is shared across cubes so fast cubes leave more time for hard ones.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fromFaceletString } from "./lib/cube.ts";
import { solveCube, movesToString } from "./lib/twophase.ts";

const I = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const O = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
// Total wall budget for the set (the grader allows 60 s); keep a margin.
const TOTAL_BUDGET_MS = 58_000;

const start = Date.now();
const ids = readdirSync(I).sort();
for (let k = 0; k < ids.length; k++) {
  const id = ids[k];
  const t0 = Date.now();
  const facelets = readFileSync(join(I, id, "cube.txt"), "utf8").trim();
  const cube = fromFaceletString(facelets);
  const remaining = TOTAL_BUDGET_MS - (Date.now() - start);
  const left = ids.length - k;
  // Share the remaining time evenly over the cubes still to solve.
  const budget = Math.max(500, Math.floor(remaining / left));
  const res = solveCube(cube, budget);
  console.error(`${id}: ${res.length} moves (p1 ${res.phase1Depth}) in ${Date.now() - t0} ms`);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, "solution.txt"), movesToString(res.moves) + "\n");
}
