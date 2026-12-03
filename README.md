# Nonogram Solver

![bounty](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)
![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/Rifat7600/nonogram-solver-01-3/rank.svg)
![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/Rifat7600/nonogram-solver-01-3/reward.svg)

A fast, deterministic nonogram solver for the
[Build the best nonogram solver](https://make.fun/bounty/nonogram-solver-01-run-20261202)
bounty. It reads `/input/<id>/puzzle.txt` and writes
`/output/<id>/solution.txt` for each puzzle in the set.

## Approach

The puzzles are line-solving-proof, so the solver searches:

- **Exact DP line solver** — per line, prefix/suffix feasibility tables
  decide which cells are forced filled or forced empty, in O(blocks × length).
- **Propagation** — a worklist re-solves only the row and column of a cell
  that just changed, until the grid is stable.
- **Probing** — every unknown cell is tried both ways on a shared grid with
  an undo trail (no copies). A value that contradicts forces the cell the
  other way; cells fixed identically in both branches are forced too. Tight
  lines are probed first, then an exhaustive pass.
- **DFS backtracking** — when probing stalls, branch on the most
  constraining cell (largest minimum cascade) and recurse. The branch
  order tries the value that fixes more cells first.

A count-based work budget (cell operations, never the wall clock) keeps the
whole 10-puzzle set well inside the 60 s wall: puzzles that cannot be cracked
abort to a best-effort answer instead of eating the budget. No randomness,
no wall-clock reads — two runs write byte-identical output.

## Results (kit practice set)

- Score **600,000** (6 of 10 puzzles fully solved; all 10 answered)
- i001–i006: solved, every clue satisfied
- i007–i010: best-effort (work budget reached)
- Full set runs in ~20 s; two runs byte-identical

## Run

```sh
node main.ts
```

`main.ts` uses only the Node 22 standard library.
