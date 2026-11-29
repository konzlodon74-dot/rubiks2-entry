# Rubik's Cube Solver — rubiks-cube-solver-01-run-20261129

A Kociemba two-phase solver in a single `main.ts` (Node 22, no dependencies),
written for the make.fun bounty
[rubiks-cube-solver-01-run-20261129](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129).

![bounty](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)
![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/konzlodon74-dot/rubiks2-entry/rank.svg)
![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/konzlodon74-dot/rubiks2-entry/reward.svg)

## How it works

- Cubie model (corner/edge permutation + orientation) parsed from the 54-letter
  Kociemba facelet string in `/input/<id>/cube.txt`.
- Coordinates: twist (2187), flip (2048), UD-slice (495) for phase 1;
  corner permutation, UD-edge permutation and slice-edge permutation
  (Lehmer-coded) for phase 2. Move tables and BFS pruning tables are built
  at startup.
- Phase 1 IDA* drives the cube into the subgroup `<U, D, R2, F2, L2, B2>`;
  phase 2 IDA* finishes inside it. The search keeps going after the first
  solution (node-counted budget, never the clock) to find shorter ones,
  tries both the cube and its inverse, and simplifies the final move string.
- Two passes over the set: a quick pass guarantees every cube an answer,
  then a larger-budget pass improves each solution. Output is deterministic:
  two runs write identical bytes.

Practice set (kit): all 10 cubes solved, lengths 16–21 vs par 14–16,
score 671,393 (house baseline two-phase 1.0.0: 564,967), ~11 s wall.
