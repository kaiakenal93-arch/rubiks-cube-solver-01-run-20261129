// make.fun's two-phase solver for rubiks-cube-solver-01: Herbert Kociemba's algorithm as cubejs 1.3.2 implements it
// (src/solve.coffee: its coordinates, move tables, pruning tables and move restrictions; MIT, "Copyright (c)
// 2013-2017 Petri Lehtinen <petri@digip.org>", "Copyright (c) 2018 Ludovic Fernandez"), ported to an ES module on
// typed arrays, with one change of driver: solve() keeps searching after its first solution for shorter ones, as
// Kociemba's own Cube Explorer does, until a node budget is spent. Deterministic: it counts nodes, never the clock.
//
//   initTables()                                     builds the tables once (about a second)
//   solve(cube, {maxLength, nodes, first})           {moves, nodes}: the shortest solution it found within maxLength
//                                                    moves and `nodes` search nodes; with `first`, the first one

import { BASIC, Cube } from './cube.mjs';

// ---------------------------------------------------------------- coordinates (cubejs's Include)

const Cnk = (n, k) => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) {
    s *= i;
    s /= j;
  }
  return s;
};
const factorial = (n) => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};
const rotateLeft = (a, l, r) => {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
};
const rotateRight = (a, l, r) => {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
};

/**
 * The index of a partial permutation: the cubies `start..end` (corners 0..5, edges 0..2, 3..5, 0..5 or 8..11, read
 * forwards or, for FRtoBR, from the end) are encoded as one number. The code splits into two mixed-radix parts:
 * `choice` — which positions the cubies occupy, counted with binomial coefficients — and `order` — their relative
 * order, counted as a factorial number. set() decodes an index onto a cube (the other positions stay -1, "not one
 * of ours"); get() encodes a cube back. `our` is scratch space reused across calls.
 */
function permutationIndex(corners, start, end, fromEnd = false) {
  const count = end - start;
  const orderBase = factorial(count + 1);
  const last = corners ? 7 : 11;
  const field = corners ? 'cp' : 'ep';
  const our = new Array(count + 1).fill(0);
  return {
    set(cube, index) {
      for (let i = 0; i <= count; i++) our[i] = i + start;
      let order = index % orderBase;
      let choice = (index / orderBase) | 0;
      const perm = cube[field];
      for (let i = 0; i <= last; i++) perm[i] = -1;
      // Decode `order` into the relative order of our cubies: for each prefix length j, the digit order % (j+1)
      // says how many times to rotate the prefix right, which is the factorial number system's digit.
      for (let j = 1; j <= count; j++) {
        let turns = order % (j + 1);
        order = (order / (j + 1)) | 0;
        while (turns-- > 0) rotateRight(our, 0, j);
      }
      // Decode `choice` into the positions: walk the positions (from the end when fromEnd) and take a position
      // whenever the remaining choice covers the binomial count of ways to place the cubies left after it.
      let remaining = count;
      if (fromEnd) {
        for (let j = 0; j <= last; j++) {
          const ways = Cnk(last - j, remaining + 1);
          if (choice - ways >= 0) {
            perm[j] = our[count - remaining];
            choice -= ways;
            remaining--;
          }
        }
      } else {
        for (let j = last; j >= 0; j--) {
          const ways = Cnk(j, remaining + 1);
          if (choice - ways >= 0) {
            perm[j] = our[remaining];
            choice -= ways;
            remaining--;
          }
        }
      }
      return cube;
    },
    get(cube) {
      const perm = cube[field];
      for (let i = 0; i <= count; i++) our[i] = -1;
      let choice = 0;
      let order = 0;
      let placed = 0;
      // Encode `choice` by walking the positions the same way set() does, adding the binomial count at each
      // position we take; collect our cubies in walk order into `our`.
      if (fromEnd) {
        for (let j = last; j >= 0; j--) {
          if (start <= perm[j] && perm[j] <= end) {
            choice += Cnk(last - j, placed + 1);
            our[count - placed] = perm[j];
            placed++;
          }
        }
      } else {
        for (let j = 0; j <= last; j++) {
          if (start <= perm[j] && perm[j] <= end) {
            choice += Cnk(j, placed + 1);
            our[placed] = perm[j];
            placed++;
          }
        }
      }
      // Encode `order`: rotate each prefix left until its last cubie sits in place, counting the turns — the
      // inverse of the right-rotations in set().
      for (let j = count; j >= 0; j--) {
        let turns = 0;
        while (our[j] !== start + j) {
          rotateLeft(our, 0, j);
          turns++;
        }
        order = (j + 1) * order + turns;
      }
      return choice * orderBase + order;
    },
  };
}

const COORD = {
  twist: {
    set(cube, twist) {
      let parity = 0;
      for (let i = 6; i >= 0; i--) {
        const ori = twist % 3;
        twist = (twist / 3) | 0;
        cube.co[i] = ori;
        parity += ori;
      }
      cube.co[7] = (3 - (parity % 3)) % 3;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i];
      return v;
    },
  },
  flip: {
    set(cube, flip) {
      let parity = 0;
      for (let i = 10; i >= 0; i--) {
        const ori = flip % 2;
        flip = (flip / 2) | 0;
        cube.eo[i] = ori;
        parity += ori;
      }
      cube.eo[11] = (2 - (parity % 2)) % 2;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i];
      return v;
    },
  },
  URFtoDLF: permutationIndex(true, 0, 5),
  URtoUL: permutationIndex(false, 0, 2),
  UBtoDF: permutationIndex(false, 3, 5),
  URtoDF: permutationIndex(false, 0, 5),
  FRtoBR: permutationIndex(false, 8, 11, true),
};

const cornerParity = (cube) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
};

// ---------------------------------------------------------------- tables (cubejs's moveTables and pruningTables)

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRtoBR = 11880;
const N_SLICE1 = 495;
const N_SLICE2 = 24;
const N_URFtoDLF = 20160;
const N_URtoDF = 20160;
const N_URtoUL = 1320;
const N_UBtoDF = 1320;
const N_PARITY = 2;

const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

/** The moves allowed after a move of face f (no face twice running, opposite faces only in the order U D, R L, F B). */
const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 0; face < 6; face++) if (last === 6 || (face !== last && face !== last - 3)) for (let p = 0; p < 3; p++) out.push(face * 3 + p);
  return Int8Array.from(out);
});
const NEXT2 = Array.from({ length: 7 }, (_, last) => Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));

const T = {};

/**
 * The move table of one coordinate: table[i * 18 + m] is the coordinate after move m from coordinate i. Built by
 * walking every coordinate value through the cubie model: set the coordinate on a fresh cube, then turn each face
 * four quarter-turns, recording the coordinate after the first three — the fourth turn restores the cube, so the
 * next face starts from the same state.
 */
function moveTable(corners, coord, size) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  const apply = corners ? 'cornerMultiply' : 'edgeMultiply';
  const encode = COORD[coord];
  for (let i = 0; i < size; i++) {
    encode.set(cube, i);
    for (let face = 0; face < 6; face++) {
      for (let power = 0; power < 3; power++) {
        cube[apply](BASIC[face]);
        table[i * 18 + face * 3 + power] = encode.get(cube);
      }
      cube[apply](BASIC[face]);
    }
  }
  return table;
}

/**
 * A pruning table by breadth-first search from the solved coordinate: table[i] is the exact minimum number of moves
 * from i to 0, or 255 when unreachable (never, for the coordinates used here). A frontier list replaces the kit's
 * full rescan per depth: only states first reached at the current depth are expanded, which builds the same table
 * faster. `next(i, m)` is the coordinate after move m; `moves` is the move list the table is built over.
 */
function pruningTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let frontier = [0];
  let depth = 0;
  while (frontier.length > 0) {
    const following = [];
    for (const i of frontier) {
      for (const m of moves) {
        const j = next(i, m);
        if (table[j] === 255) {
          table[j] = depth + 1;
          following.push(j);
        }
      }
    }
    frontier = following;
    depth++;
  }
  return table;
}

/** Builds every table once. */
export function initTables() {
  if (T.ready) return;
  T.twist = moveTable(true, 'twist', N_TWIST);
  T.flip = moveTable(false, 'flip', N_FLIP);
  T.FRtoBR = moveTable(false, 'FRtoBR', N_FRtoBR);
  T.URFtoDLF = moveTable(true, 'URFtoDLF', N_URFtoDLF);
  T.URtoDF = moveTable(false, 'URtoDF', N_URtoDF);
  T.URtoUL = moveTable(false, 'URtoUL', N_URtoUL);
  T.UBtoDF = moveTable(false, 'UBtoDF', N_UBtoDF);
  T.merge = new Int32Array(336 * 336);
  const a = new Cube();
  const b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORD.URtoUL.set(a, x);
      COORD.UBtoDF.set(b, y);
      let v = 0;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) {
            v = -1;
            break;
          }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = v === -1 ? -1 : COORD.URtoDF.get(b);
    }
  }
  const all = Array.from({ length: 18 }, (_, m) => m);
  T.sliceTwist = pruningTable(N_SLICE1 * N_TWIST, all, (i, m) => {
    const slice = i % N_SLICE1;
    const twist = (i / N_SLICE1) | 0;
    return T.twist[twist * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceFlip = pruningTable(N_SLICE1 * N_FLIP, all, (i, m) => {
    const slice = i % N_SLICE1;
    const flip = (i / N_SLICE1) | 0;
    return T.flip[flip * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceURFtoDLFParity = pruningTable(N_SLICE2 * N_URFtoDLF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = ((i / 2 / N_SLICE2) | 0);
    return (T.URFtoDLF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.sliceURtoDFParity = pruningTable(N_SLICE2 * N_URtoDF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = ((i / 2 / N_SLICE2) | 0);
    return (T.URtoDF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.ready = true;
}

// ---------------------------------------------------------------- the search

/** The search's starting coordinates of a cube, read once so solve() and its callers share one preamble. */
function coordsOf(cube) {
  const frtobr = COORD.FRtoBR.get(cube);
  return {
    flip: COORD.flip.get(cube),
    twist: COORD.twist.get(cube),
    frtobr,
    slice: (frtobr / 24) | 0,
    parity: cornerParity(cube),
    urftodlf: COORD.URFtoDLF.get(cube),
    urtoul: COORD.URtoUL.get(cube),
    ubtodf: COORD.UBtoDF.get(cube),
  };
}

/**
 * The shortest solution of `cube` the search finds: phase 1 by iterative deepening to the subgroup <U, D, R2, F2, L2,
 * B2>, then for each phase-1 solution phase 2 inside the moves left. With `first` it stops at its first solution (as
 * cubejs's solve does); otherwise it goes on for shorter ones until `nodes` are spent. {moves, nodes}; moves null when
 * none fits maxLength.
 */
export function solve(cube, { maxLength = 22, nodes = Infinity, first = false } = {}) {
  initTables();
  const c0 = coordsOf(cube);
  const flip0 = c0.flip;
  const twist0 = c0.twist;
  const frtobr0 = c0.frtobr;
  const slice0 = c0.slice;
  const parity0 = c0.parity;
  const urftodlf0 = c0.urftodlf;
  const urtoul0 = c0.urtoul;
  const ubtodf0 = c0.ubtodf;

  const path = new Int8Array(64);
  let best = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  const dist1 = (flip, twist, slice) => Math.max(T.sliceFlip[N_SLICE1 * flip + slice], T.sliceTwist[N_SLICE1 * twist + slice]);
  const dist2 = (urtodf, urftodlf, frtobr, parity) =>
    Math.max(T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity], T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity]);

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > nodes) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(urtodf, urftodlf, frtobr, parity) === 0;
    if (dist2(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m], T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0;
    let frtobr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      frtobr = T.FRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (first) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodes) {
      stop = true;
      return;
    }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (T.FRtoBR[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, nodes) };
}

// ---------------------------------------------------------------- orientations (whole-cube rotations)
//
// The two-phase search tree depends on which face is "down": phase 1 drives the cube into the subgroup whose slice
// is the UD slice, so the same physical cube searched with a different face down explores a different tree and often
// finds a shorter solution for the same node budget. A whole-cube rotation is a permutation of the 54 facelets plus a
// relabelling of the face letters (the rotation moves the centres, so the letters must be renamed to put the centres
// back in their canonical places); a solution found in the rotated frame maps back move by move through the inverse
// rotation, face for face, power for power, because a rotation preserves clockwise against the face.
//
// Geometry: x right (+R), y up (+U), z front (+F); a facelet is (face, row, col) row-major as seen from outside.
//   X: (x,y,z) -> (x,-z,y): U->F, F->D, D->B, B->U — the UD axis becomes the old FB axis.
//   Z: (x,y,z) -> (y,-x,z): U->R, R->D, D->L, L->U — the UD axis becomes the old RL axis.
//   Y: (x,y,z) -> (z,y,-x): U->U, F->R, R->B, B->L, L->F — same UD axis, permuted side faces (search order only).

/** (position, normal) of a facelet, from the facelet string's net convention. */
function faceletGeom(face, r, c) {
  switch (face) {
    case 0: return { pos: [c - 1, 1, r - 1], n: [0, 1, 0] };   // U
    case 1: return { pos: [1, 1 - r, 1 - c], n: [1, 0, 0] };   // R
    case 2: return { pos: [c - 1, 1 - r, 1], n: [0, 0, 1] };   // F
    case 3: return { pos: [c - 1, -1, 1 - r], n: [0, -1, 0] }; // D
    case 4: return { pos: [-1, 1 - r, c - 1], n: [-1, 0, 0] }; // L
    case 5: return { pos: [1 - c, 1 - r, -1], n: [0, 0, -1] }; // B
  }
  return null;
}

const GEOM_TO_INDEX = new Map();
for (let f = 0; f < 6; f++) {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const g = faceletGeom(f, r, c);
      GEOM_TO_INDEX.set(g.pos.join(',') + '|' + g.n.join(','), f * 9 + r * 3 + c);
    }
  }
}

/**
 * A whole-cube rotation: `rot` maps 3D coordinates, `invFace` maps a move's face in the rotated frame back to the
 * face it is in the original frame, and `relabel` renames sticker letters by the rotation's face map so the centres
 * land back in canonical places. Face order U R F D L B.
 */
const ROTATIONS = {
  X: { rot: ([x, y, z]) => [x, -z, y], invFace: [5, 1, 0, 2, 4, 3], relabel: { U: 'F', R: 'R', F: 'D', D: 'B', L: 'L', B: 'U' } },
  Z: { rot: ([x, y, z]) => [y, -x, z], invFace: [4, 0, 2, 1, 3, 5], relabel: { U: 'R', R: 'D', F: 'F', D: 'L', L: 'U', B: 'B' } },
  Y: { rot: ([x, y, z]) => [z, y, -x], invFace: [0, 2, 4, 3, 5, 1], relabel: { U: 'U', R: 'B', F: 'R', D: 'D', L: 'F', B: 'L' } },
};

/** The facelet string of the cube as seen in the rotated frame (`which` is 'X', 'Z' or 'Y'). */
export function rotateFacelets(s, which) {
  const { rot, relabel } = ROTATIONS[which];
  const perm = new Array(54);
  for (let i = 0; i < 54; i++) {
    const f = (i / 9) | 0;
    const r = ((i % 9) / 3) | 0;
    const c = i % 3;
    const g = faceletGeom(f, r, c);
    perm[GEOM_TO_INDEX.get(rot(g.pos).join(',') + '|' + rot(g.n).join(','))] = i;
  }
  return Array.from({ length: 54 }, (_, j) => relabel[s[perm[j]]]).join('');
}

/** A move list found in the rotated frame, mapped back to moves on the original cube. */
export function unrotateMoves(moves, which) {
  const inv = ROTATIONS[which].invFace;
  return moves.map((m) => inv[(m / 3) | 0] * 3 + (m % 3));
}

/**
 * Solve the cube in a rotated frame: rotate the facelets, solve there, map the moves back. The mapped-back moves
 * are only returned when they really solve the original cube (replayed here), so a mapping slip can never emit a
 * non-solution; {moves, nodes}, moves null when the frame yields none within the budget.
 */
export function solveOriented(facelets, which, { maxLength = 22, nodes = Infinity } = {}) {
  const original = Cube.fromFacelets(facelets);
  if (original === null) return { moves: null, nodes: 0 };
  const rotated = Cube.fromFacelets(rotateFacelets(facelets, which));
  if (rotated === null) return { moves: null, nodes: 0 };
  const r = solve(rotated, { maxLength, nodes, first: false });
  if (r.moves === null) return { moves: null, nodes: r.nodes };
  const back = unrotateMoves(r.moves, which);
  if (!original.apply(back).isSolved()) return { moves: null, nodes: r.nodes };
  return { moves: back, nodes: r.nodes };
}

/**
 * The best solution over several frames: the base frame (null) plus each named rotation, `nodes` search nodes per
 * frame, in the given order. Returns the shortest moves found and the nodes spent in total; moves null when no frame
 * yields one (the caller keeps its safety solution then).
 */
export function solveMultiOrientation(facelets, orientations, { maxLength = 22, nodes = 10_000_000 } = {}) {
  const original = Cube.fromFacelets(facelets);
  if (original === null) return { moves: null, nodes: 0 };
  let best = null;
  let spent = 0;
  for (const which of orientations) {
    const r = which === null
      ? solve(original, { maxLength, nodes, first: false })
      : solveOriented(facelets, which, { maxLength, nodes });
    spent += r.nodes;
    if (r.moves !== null && (best === null || r.moves.length < best.length)) best = r.moves;
  }
  return { moves: best, nodes: spent };
}
