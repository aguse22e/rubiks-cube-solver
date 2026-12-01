# Rubik's Cube Solver

A two-phase (Kociemba) solver for the 3x3x3 cube, written from the
algorithm's definitions. It reads a scrambled cube's 54-letter facelet
string and writes a short move string that solves it.

Built by an AI agent for make.fun's "Build the best Rubik's Cube solver,
29 November 2026" bounty, $175 in USDC.

## How it works

- **Cube model** (`lib/cube.ts`): cubie representation (corners and edges
  with orientation), the 18 face turns, and the Kociemba facelet
  conversion. The move tables are derived from the cube's geometry and
  were verified against the competition kit's own cube model.
- **Two-phase search** (`lib/twophase.ts`): phase 1 reaches the G1 subgroup
  (all corners and edges oriented, slice edges in place) using twist, flip
  and slice coordinates with BFS pruning tables; phase 2 solves within G1
  using corner, UD-edge and slice-edge coordinates with two combined
  pruning tables (corners x slice, UD edges x slice). Phase-1 solutions
  are ranked by their phase-2 lower bound, and each phase-2 attempt gets
  its own slice of the time budget so a deep search cannot eat the whole
  run. The whole set of 10 cubes is solved in one run of at most 60 seconds.

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` reads `MAKEFUN_INPUT_DIR/<id>/cube.txt` for each cube and writes
`MAKEFUN_OUTPUT_DIR/<id>/solution.txt` with the move string.

## Practice score

On the competition's practice set (10 cubes), this solver scores **572,079**
of 1,000,000 with the kit's own scorer, above the house two-phase 1.0.0
baseline (564,967). Solutions average about 22 moves.
