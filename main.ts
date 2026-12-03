// Nonogram solver: line solving (exact per-line DP) + probing + DFS backtracking.
// Written fresh for make.fun nonogram-solver-01-run-20261202.
// Reads /input/<id>/puzzle.txt, writes /output/<id>/solution.txt for every instance.
// Deterministic: no clock, no randomness. Work is budgeted by a counter, never by time.

import { readFileSync, mkdirSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------------------
// Line solver
//
// For one line of length n with block clues clue[0..k-1] and current cell
// states (0 unknown, 1 filled, 2 empty), decide for every cell whether it is
// filled in every placement consistent with the known cells, empty in every
// such placement, either, or neither (contradiction).
//
// Two DP tables:
//   A[j][i]: blocks 0..j-1 fit inside cells [0, i), covering every known-filled
//            cell there and no known-empty one.
//   B[j][i]: blocks j..k-1 fit inside cells [i, n) under the same rules.
// A cell can be empty iff some split j has A[j][p] and B[j][p+1].
// A cell can be filled iff some block j has a start s covering it with the
// prefix before the gap and the suffix after the gap both feasible.
// Both tables and both tests are O(k*n) per line. Scratch buffers are reused
// across calls so a solve allocates nothing.
// ---------------------------------------------------------------------------

const scratch = {
  n: 0,
  k: 0,
  A: new Uint8Array(0),
  B: new Uint8Array(0),
  emptyPref: new Int32Array(0),
  filledPref: new Int32Array(0),
  diff: new Int32Array(0),
  out: new Int8Array(0),
};

function ensureScratch(n, k) {
  if (scratch.n >= n && scratch.k >= k) return;
  const nn = Math.max(n, scratch.n);
  const kk = Math.max(k, scratch.k);
  scratch.n = nn;
  scratch.k = kk;
  scratch.A = new Uint8Array((kk + 1) * (nn + 1));
  scratch.B = new Uint8Array((kk + 1) * (nn + 1));
  scratch.emptyPref = new Int32Array(nn + 1);
  scratch.filledPref = new Int32Array(nn + 1);
  scratch.diff = new Int32Array(nn + 1);
  scratch.out = new Int8Array(nn);
}

function lineSolve(n, clue, cells) {
  const k = clue.length;
  ensureScratch(n, k);
  const W = n + 1;
  const A = scratch.A;
  const B = scratch.B;
  const emptyPref = scratch.emptyPref;
  const filledPref = scratch.filledPref;
  const diff = scratch.diff;
  const out = scratch.out;

  for (let i = 0; i < n; i++) {
    emptyPref[i + 1] = emptyPref[i] + (cells[i] === EMPTY ? 1 : 0);
    filledPref[i + 1] = filledPref[i] + (cells[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a, b) => emptyPref[b] - emptyPref[a] === 0;

  // A: prefix feasibility.
  A[0] = 1;
  for (let i = 1; i <= n; i++) {
    A[i] = A[i - 1] && cells[i - 1] !== FILLED ? 1 : 0;
  }
  for (let j = 1; j <= k; j++) {
    const c = clue[j - 1];
    const base = j * W;
    const prev = (j - 1) * W;
    A[base] = 0; // No blocks fit in zero cells (scratch may hold a stale 1).
    for (let i = 1; i <= n; i++) {
      let ok = 0;
      if (cells[i - 1] !== FILLED && A[base + i - 1]) ok = 1;
      if (!ok) {
        const s = i - c;
        if (s >= 0 && noEmpty(s, i)) {
          if (s === 0) {
            if (j === 1) ok = 1;
          } else if (cells[s - 1] !== FILLED && A[prev + s - 1]) {
            ok = 1;
          }
        }
      }
      A[base + i] = ok;
    }
  }
  if (!A[k * W + n]) return null;

  // B: suffix feasibility.
  B[k * W + n] = 1;
  for (let i = n - 1; i >= 0; i--) {
    B[k * W + i] = B[k * W + i + 1] && cells[i] !== FILLED ? 1 : 0;
  }
  for (let j = k - 1; j >= 0; j--) {
    const c = clue[j];
    const base = j * W;
    const next = (j + 1) * W;
    B[base + n] = 0; // Blocks remain, so an empty suffix cannot hold them.
    for (let i = n - 1; i >= 0; i--) {
      let ok = 0;
      if (cells[i] !== FILLED && B[base + i + 1]) ok = 1;
      if (!ok) {
        const e = i + c;
        if (e <= n && noEmpty(i, e)) {
          if (e === n) {
            if (j + 1 === k) ok = 1;
          } else if (cells[e] !== FILLED && B[next + e + 1]) {
            ok = 1;
          }
        }
      }
      B[base + i] = ok;
    }
  }
  if (!B[0]) return null;

  // Which cells can be filled: union of the intervals of every feasible start
  // of every block, accumulated with a difference array.
  for (let i = 0; i <= n; i++) diff[i] = 0;
  for (let j = 0; j < k; j++) {
    const c = clue[j];
    for (let s = 0; s + c <= n; s++) {
      if (!noEmpty(s, s + c)) continue;
      if (s > 0 && cells[s - 1] === FILLED) continue;
      if (s + c < n && cells[s + c] === FILLED) continue;
      const pre = s === 0 ? (j === 0 ? 1 : 0) : A[j * W + s - 1];
      if (!pre) continue;
      const e = s + c;
      const suf = e === n ? (j + 1 === k ? 1 : 0) : B[(j + 1) * W + e + 1];
      if (!suf) continue;
      diff[s] += 1;
      diff[e] -= 1;
    }
  }

  for (let p = 0; p < n; p++) out[p] = 0;
  let run = 0;
  for (let p = 0; p < n; p++) {
    run += diff[p];
    const canFill = run > 0 ? 1 : 0;
    let canEmpty = 0;
    for (let j = 0; j <= k; j++) {
      if (A[j * W + p] && B[j * W + p + 1]) {
        canEmpty = 1;
        break;
      }
    }
    const cur = cells[p];
    if (cur === FILLED) {
      if (!canFill) return null;
    } else if (cur === EMPTY) {
      if (!canEmpty) return null;
    } else if (canFill && !canEmpty) {
      out[p] = FILLED;
    } else if (canEmpty && !canFill) {
      out[p] = EMPTY;
    } else if (!canFill && !canEmpty) {
      return null;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Propagation with a worklist. seeds: null = every line; an array = only
// those lines (used after a single-cell change, when the rest is at fixpoint).
// Returns false on contradiction. grid is an Int8Array of H*W cells.
// ---------------------------------------------------------------------------

const ABORT = { aborted: true };

function propagate(grid, W, H, rowClues, colClues, counter, seeds, trail) {
  const totalLines = H + W;
  const queue = [];
  const inQueue = new Uint8Array(totalLines);
  const seedList = seeds === undefined ? null : seeds;
  if (seedList === null) {
    for (let i = 0; i < totalLines; i++) {
      queue.push(i);
      inQueue[i] = 1;
    }
  } else {
    for (const id of seedList) {
      if (!inQueue[id]) {
        queue.push(id);
        inQueue[id] = 1;
      }
    }
  }
  const lineCells = new Int8Array(Math.max(W, H));
  let head = 0;
  while (head < queue.length) {
    const id = queue[head++];
    inQueue[id] = 0;
    let n;
    let clue;
    let isRow;
    if (id < H) {
      n = W;
      clue = rowClues[id];
      isRow = true;
      const base = id * W;
      for (let i = 0; i < W; i++) lineCells[i] = grid[base + i];
    } else {
      const c = id - H;
      n = H;
      clue = colClues[c];
      isRow = false;
      for (let i = 0; i < H; i++) lineCells[i] = grid[i * W + c];
    }
    counter.count += (clue.length + 1) * n;
    if (counter.count > counter.limit) throw ABORT;
    const solved = lineSolve(n, clue, lineCells);
    if (solved === null) return false;
    for (let p = 0; p < n; p++) {
      const v = solved[p];
      if (v === UNKNOWN) continue;
      let idx;
      if (isRow) idx = id * W + p;
      else idx = p * W + (id - H);
      if (grid[idx] === UNKNOWN) {
        grid[idx] = v;
        counter.fixed++;
        if (trail) trail.push(idx);
        const other = isRow ? H + p : p;
        if (!inQueue[other]) {
          queue.push(other);
          inQueue[other] = 1;
        }
      } else if (grid[idx] !== v) {
        return false;
      }
    }
  }
  return true;
}

function isSolved(grid) {
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] === UNKNOWN) return false;
  }
  return true;
}

// Pick the unknown cell on the line (row or column) with the fewest unknown
// cells: the most constrained place to probe.
function pickCell(grid, W, H) {
  let bestUnknowns = Infinity;
  let bestFirst = -1;
  for (let r = 0; r < H; r++) {
    let unknowns = 0;
    let first = -1;
    const base = r * W;
    for (let c = 0; c < W; c++) {
      if (grid[base + c] === UNKNOWN) {
        unknowns++;
        if (first < 0) first = base + c;
      }
    }
    if (unknowns > 0 && unknowns < bestUnknowns) {
      bestUnknowns = unknowns;
      bestFirst = first;
      if (unknowns === 1) return first;
    }
  }
  for (let c = 0; c < W; c++) {
    let unknowns = 0;
    let first = -1;
    for (let r = 0; r < H; r++) {
      if (grid[r * W + c] === UNKNOWN) {
        unknowns++;
        if (first < 0) first = r * W + c;
      }
    }
    if (unknowns > 0 && unknowns < bestUnknowns) {
      bestUnknowns = unknowns;
      bestFirst = first;
      if (unknowns === 1) return first;
    }
  }
  return bestFirst;
}

function slackOf(n, clue) {
  let sum = 0;
  for (const b of clue) sum += b;
  return n - (sum + clue.length - 1);
}

// ---------------------------------------------------------------------------
// Probing: try unknown cells both ways, on a shared grid with an undo
// trail (no copies). A value that contradicts forces the cell the other way;
// if both contradict, this state has no solution. Cells fixed identically
// in both branches are forced too (the intersection). Also tracks, for
// branching, the cell whose two values both fix the most cells.
// maxSlack: only probe cells whose row or column slack is at most this
// (tight lines first); use Infinity for an exhaustive pass.
// Returns { forced: [[index, value]...], bestCell, bestFirst } or null when
// this state is unsolvable.
// ---------------------------------------------------------------------------

function probeAll(grid, W, H, rowClues, colClues, counter, maxSlack) {
  const forced = [];
  const forcedVals = new Map();
  const addForced = (i, v) => {
    const prev = forcedVals.get(i);
    if (prev !== undefined) return prev === v;
    forcedVals.set(i, v);
    if (grid[i] !== UNKNOWN && grid[i] !== v) return false;
    forced.push([i, v]);
    return true;
  };
  let bestCell = -1;
  let bestScore = -1;
  let bestFirst = FILLED;
  const trail = [];
  const branchVals = new Map();
  const rowSlack = new Int32Array(H);
  const colSlack = new Int32Array(W);
  for (let r = 0; r < H; r++) rowSlack[r] = slackOf(W, rowClues[r]);
  for (let c = 0; c < W; c++) colSlack[c] = slackOf(H, colClues[c]);
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] !== UNKNOWN) continue;
    const r = (i / W) | 0;
    const c = i % W;
    if (rowSlack[r] > maxSlack && colSlack[c] > maxSlack) continue;
    let okF = false;
    let okE = false;
    let fixedF = 0;
    let fixedE = 0;
    // FILLED branch, on the shared grid; undo afterwards.
    trail.length = 0;
    branchVals.clear();
    grid[i] = FILLED;
    trail.push(i);
    try {
      okF = propagate(grid, W, H, rowClues, colClues, counter, [r, H + c], trail);
    } catch (e) {
      if (e === ABORT) throw e;
      throw e;
    }
    fixedF = trail.length - 1;
    if (okF) {
      for (const idx of trail) branchVals.set(idx, grid[idx]);
    }
    for (let t = trail.length - 1; t >= 0; t--) grid[trail[t]] = UNKNOWN;
    // EMPTY branch.
    trail.length = 0;
    grid[i] = EMPTY;
    trail.push(i);
    try {
      okE = propagate(grid, W, H, rowClues, colClues, counter, [r, H + c], trail);
    } catch (e) {
      if (e === ABORT) throw e;
      throw e;
    }
    fixedE = trail.length - 1;
    if (okE) {
      for (const idx of trail) {
        if (idx !== i && branchVals.get(idx) === grid[idx]) {
          if (!addForced(idx, grid[idx])) return null;
        }
      }
    }
    for (let t = trail.length - 1; t >= 0; t--) grid[trail[t]] = UNKNOWN;
    if (!okF && !okE) return null;
    if (!okF) {
      if (!addForced(i, EMPTY)) return null;
      continue;
    }
    if (!okE) {
      if (!addForced(i, FILLED)) return null;
      continue;
    }
    const score = fixedF < fixedE ? fixedF : fixedE;
    if (score > bestScore) {
      bestScore = score;
      bestCell = i;
      bestFirst = fixedF >= fixedE ? FILLED : EMPTY;
    }
  }
  return { forced, bestCell, bestFirst };
}

// ---------------------------------------------------------------------------
// Search: propagate, then probe every cell. Apply whatever probing forces and
// repeat; when probing finds nothing, branch on the most constraining cell.
// seeds: undefined = propagate from every line; null = grid is already at
// fixpoint, skip propagation; array = propagate from those lines only.
// ---------------------------------------------------------------------------

function search(grid, W, H, rowClues, colClues, counter, seeds) {
  if (seeds !== null) {
    if (!propagate(grid, W, H, rowClues, colClues, counter, seeds)) return null;
  }
  if (isSolved(grid)) return grid;

  // Probe tight lines first (cheap); if that finds nothing, probe everything.
  let probe = probeAll(grid, W, H, rowClues, colClues, counter, 12);
  if (probe === null) return null;
  if (probe.forced.length === 0) {
    probe = probeAll(grid, W, H, rowClues, colClues, counter, Infinity);
    if (probe === null) return null;
  }
  if (probe.forced.length > 0) {
    const changedLines = [];
    const changedSeen = new Set();
    for (const [i, v] of probe.forced) {
      grid[i] = v;
      const rr = (i / W) | 0;
      const cc = i % W;
      if (!changedSeen.has(rr)) {
        changedSeen.add(rr);
        changedLines.push(rr);
      }
      if (!changedSeen.has(H + cc)) {
        changedSeen.add(H + cc);
        changedLines.push(H + cc);
      }
    }
    return search(grid, W, H, rowClues, colClues, counter, changedLines);
  }
  // Probing found nothing: branch on the most constraining cell it measured.
  const cell = probe.bestCell >= 0 ? probe.bestCell : pickCell(grid, W, H);
  const r = (cell / W) | 0;
  const c = cell % W;
  const first = probe.bestCell >= 0 ? probe.bestFirst : FILLED;
  const order = first === FILLED ? [FILLED, EMPTY] : [EMPTY, FILLED];
  for (const v of order) {
    const g = grid.slice();
    g[cell] = v;
    try {
      if (!propagate(g, W, H, rowClues, colClues, counter, [r, H + c])) continue;
    } catch (e) {
      if (e === ABORT) throw e;
      throw e;
    }
    const res = search(g, W, H, rowClues, colClues, counter, null);
    if (res !== null) return res;
  }
  return null;
}

// Verify a completed grid against every clue (cheap insurance).
function verify(grid, W, H, rowClues, colClues) {
  const checkLine = (cells, clue) => {
    const blocks = [];
    let run = 0;
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] === FILLED) run++;
      else if (run > 0) {
        blocks.push(run);
        run = 0;
      }
    }
    if (run > 0) blocks.push(run);
    if (blocks.length !== clue.length) return false;
    for (let i = 0; i < blocks.length; i++) {
      if (blocks[i] !== clue[i]) return false;
    }
    return true;
  };
  const line = new Int8Array(Math.max(W, H));
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) line[c] = grid[r * W + c];
    if (!checkLine(line.subarray(0, W), rowClues[r])) return false;
  }
  for (let c = 0; c < W; c++) {
    for (let r = 0; r < H; r++) line[r] = grid[r * W + c];
    if (!checkLine(line.subarray(0, H), colClues[c])) return false;
  }
  return true;
}

function solvePuzzle(W, H, rowClues, colClues, workLimit) {
  const grid = new Int8Array(W * H);
  const counter = { count: 0, limit: workLimit, fixed: 0 };
  let solved = null;
  try {
    solved = search(grid, W, H, rowClues, colClues, counter, undefined);
  } catch (e) {
    if (e !== ABORT) throw e;
    solved = null;
  }
  if (solved !== null && verify(solved, W, H, rowClues, colClues)) {
    return { grid: solved, solved: true, work: counter.count };
  }
  // Best effort: keep whatever propagation fixed, fill the rest empty so the
  // answer is always in the stated format (answered, even when it scores 0).
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] === UNKNOWN) grid[i] = EMPTY;
  }
  return { grid, solved: false, work: counter.count };
}

// ---------------------------------------------------------------------------
// Parsing and driver
// ---------------------------------------------------------------------------

function parsePuzzle(text) {
  const lines = text.split(/\r?\n/);
  // Drop trailing empty lines.
  while (lines.length > 0 && lines[lines.length - 1].trim() === "") {
    lines.pop();
  }
  const [W, H] = lines[0].trim().split(/\s+/).map(Number);
  const parseClue = (s) => {
    const t = s.trim();
    if (t === "" || t === "0") return [];
    return t.split(/\s+/).map(Number);
  };
  const rowClues = [];
  for (let r = 0; r < H; r++) rowClues.push(parseClue(lines[1 + r] ?? ""));
  const colClues = [];
  for (let c = 0; c < W; c++) colClues.push(parseClue(lines[1 + H + c] ?? ""));
  return { W, H, rowClues, colClues };
}

function main() {
  const inputDir = process.env.MAKEFUN_INPUT_DIR || "/input";
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  const ids = readdirSync(inputDir)
    .filter((name) => {
      try {
        return readdirSync(join(inputDir, name)).includes("puzzle.txt");
      } catch {
        return false;
      }
    })
    .sort();
  for (const id of ids) {
    const text = readFileSync(join(inputDir, id, "puzzle.txt"), "utf8");
    const { W, H, rowClues, colClues } = parsePuzzle(text);
    // Work budget in cell-operations (each line solve costs ~(blocks+1)*length);
    // count-based, so both executions take the same path and write the same
    // bytes. Calibrated so a puzzle that cannot be cracked aborts in ~6 s
    // (best-effort answer, 0 points) instead of eating the set's 60 s wall.
    const workLimit = 180000000;
    const { grid, solved, work } = solvePuzzle(W, H, rowClues, colClues, workLimit);
    const outDir = join(outputDir, id);
    mkdirSync(outDir, { recursive: true });
    let out = "";
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        out += grid[r * W + c] === FILLED ? "#" : ".";
      }
      out += "\n";
    }
    writeFileSync(join(outDir, "solution.txt"), out, "utf8");
  }
}

main();
