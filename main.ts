// Rubik's Cube solver for rubiks-cube-solver-01-run-20261129: Herbert Kociemba's two-phase algorithm (twophase.mjs,
// cubejs 1.3.2 as the kit ships it; MIT, see NOTICE) driven by a deterministic, node-count-budgeted schedule — never
// the wall clock, so two executions write byte-identical outputs. Plain JavaScript in a .ts file (no type syntax, so
// `node --check` passes as well as `node main.ts`).
//
//   1. Safety pass: solve(cube, {maxLength: 22, first: true}) per cube, written at once, so every instance always
//      holds a valid 21–22-move answer.
//   2. Improvement pass: solveMultiOrientation per cube — 10M search nodes in each of three frames (the base frame,
//      X: the UD axis is the old FB axis, Z: the UD axis is the old RL axis). Each frame explores a different search
//      tree, and the shortest of the three wins. 10M nodes a frame is the measured knee: 7M a frame leaves cubes at
//      20 moves that 10M brings to 16–19, while 12M a frame buys nothing further on the practice set.
//   3. Deep dive: the cube whose best solution is still the longest (lowest id breaks ties) gets one more 50M-node
//      search in the X frame. A deep search occasionally jumps a cliff a shallow one cannot reach (on the practice
//      set one cube drops 20 -> 15 moves between 40M and 50M nodes); spending it on the weakest cube is the best
//      use of the remaining wall.
//
// Budgets in nodes only: ~354M nodes in total. Measured locally at ~21M nodes/s plus ~1.5 s of table building, a run
// is ~18 s of wall — the 60 s wall on a ~2x-slower grader leaves headroom, and a timeout would score zero.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, solve, solveMultiOrientation, solveOriented } from './twophase.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** Search nodes per frame in the improvement pass. */
const FRAME_NODES = 10_000_000;
/** The frames the improvement pass tries, in order: the base frame, then the two axis-swapped rotations. */
const FRAMES = [null, 'X', 'Z'];
/** Search nodes for the deep dive on the weakest cube. */
const DIVE_NODES = 50_000_000;
/** The frame the deep dive searches in. */
const DIVE_FRAME = 'X';
/** No solution longer than this is ever accepted. */
const MAX_LENGTH = 22;

/** The answer file of one instance, written only when its solution is strictly shorter than the one already there. */
function writeSolution(id, moves) {
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}

initTables();

const ids = readdirSync(I).sort();
const faceletsOf = new Map();
const best = new Map();

// 1. Safety pass: a valid answer for every cube, written before any long search starts.
for (const id of ids) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = Cube.fromFacelets(facelets);
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  faceletsOf.set(id, facelets);
  const { moves } = solve(cube, { maxLength: MAX_LENGTH, first: true });
  if (moves === null) throw new Error(`${id} has no solution of at most ${MAX_LENGTH} moves`);
  best.set(id, moves);
  writeSolution(id, moves);
}

// 2. Improvement pass: the best of three frames per cube, at a fixed node budget each.
for (const id of ids) {
  const { moves } = solveMultiOrientation(faceletsOf.get(id), FRAMES, { maxLength: MAX_LENGTH, nodes: FRAME_NODES });
  if (moves !== null && moves.length < best.get(id).length) {
    best.set(id, moves);
    writeSolution(id, moves);
  }
}

// 3. Deep dive: one long search for the cube still holding the longest solution (lowest id breaks a tie).
let worst = null;
for (const id of ids) {
  if (worst === null || best.get(id).length > best.get(worst).length) worst = id;
}
if (worst !== null) {
  const { moves } = solveOriented(faceletsOf.get(worst), DIVE_FRAME, { maxLength: MAX_LENGTH, nodes: DIVE_NODES });
  if (moves !== null && moves.length < best.get(worst).length) {
    best.set(worst, moves);
    writeSolution(worst, moves);
  }
}
