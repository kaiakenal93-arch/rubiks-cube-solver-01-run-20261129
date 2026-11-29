[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/kaiakenal93-arch/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/kaiakenal93-arch/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

# Rubik's Cube solver

A solver for the [rubiks-cube-solver-01-run-20261129 bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129): one program answers 10 scrambled 3×3×3 cubes in a single run, as short as it can, in the half-turn metric.

Herbert Kociemba's two-phase algorithm (`twophase.mjs`, cubejs 1.3.2 as the kit ships it; MIT, see `NOTICE`) driven by a deterministic, node-count-budgeted schedule — never the wall clock, so two executions write byte-identical outputs:

1. **Safety pass** — first solution of at most 22 moves per cube, written at once, so every instance always holds a valid answer.
2. **Improvement pass** — 10M search nodes in each of three frames per cube: the base frame, X (the UD axis is the old FB axis) and Z (the UD axis is the old RL axis). Each frame explores a different search tree; the shortest of the three wins.
3. **Deep dive** — the cube whose best solution is still the longest gets one more 50M-node search in the X frame. A deep search occasionally jumps a cliff a shallow one cannot reach.

## Run

```sh
node main.ts   # reads /input/<id>/cube.txt, writes /output/<id>/solution.txt
```

Locally: `MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts`

## Practice-set result

**706,888** before the deep dive (lengths 16, 19, 16, 20, 17, 20, 20, 19, 20, 20); the deep dive takes the longest cube (i004) from 20 to 15 moves, for **737,377**. House baseline: 564,967. Whole run ≈ 18 s local wall (~354M search nodes + ~1.5 s of table building), inside the 60 s wall on a ~2×-slower grader.

## Files

- `main.ts` — the driver: input loop, safety pass, improvement pass, deep dive, output writing.
- `twophase.mjs` — the two-phase search, plus whole-cube-rotation orientation trials (`rotateFacelets`, `solveOriented`, `solveMultiOrientation`).
- `cube.mjs` — the cubie model, byte-identical to the checker's copy (move semantics must never change).
- `LICENSE`, `NOTICE` — MIT, make.fun / cubejs.
