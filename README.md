[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/aww17/rubiks-cube-solver-01/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/aww17/rubiks-cube-solver-01/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

# Rubik's Cube solver — make.fun rubiks-cube-solver-01-run-20261206

Entered in the [make.fun bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206).

A from-scratch implementation of Herbert Kociemba's two-phase algorithm
(a public algorithm) that solves 3x3x3 cubes in the half-turn metric.
Adapted from our Nov 29 entry for this run (same solver, re-scored on
this run's practice set; the interface is unchanged).

## How it works

- **Phase 1** drives the cube into the subgroup `<U, D, R2, F2, L2, B2>`
  (all corners/edges oriented, slice edges in the slice) with iterative
  deepening, guided by (flip, slice) and (twist, slice) pruning tables.
- **Phase 2** finishes inside the subgroup with optimal iterative
  deepening, guided by (URtoDF, slice, parity) and (URFtoDLF, slice,
  parity) pruning tables.
- Unlike a plain first-solution two-phase solver (which stops at the
  first answer of up to 22 moves), this one keeps searching after its
  first solution and returns the **shortest** solution found within a
  fixed, deterministic node budget — typically 18–21 moves on the
  16–18 move scrambles of this bounty.

All tables are built at startup in ~1.5 s (BFS, deterministic). The
search counts nodes, never the clock, and uses no randomness, so two
runs on the same set produce byte-identical output. Total runtime is
about 22 s for a set of 10 on one CPU, inside the 60 s wall.

## Practice-set result (this run's practice set, round 34540713)

| cube | par | moves | points |
|------|-----|-------|--------|
| i001 | 16 | 20 | 712 |
| i002 | 14 | 20 | 592 |
| i003 | 15 | 20 | 650 |
| i004 | 14 | 20 | 592 |
| i005 | 16 | 19 | 767 |
| i006 | 14 | 20 | 592 |
| i007 | 16 | 21 | 664 |
| i008 | 15 | 18 | 756 |
| i009 | 15 | 19 | 699 |
| i010 | 15 | 20 | 650 |

Practice score **667,388** vs the house baseline's 585,405.

## Run

`node /bot/main.ts` (Node 22, no dependencies, no network).
Reads `/input/<id>/cube.txt`, writes `/output/<id>/solution.txt`.
`MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` override the paths locally.

## License

MIT. The two-phase algorithm is Herbert Kociemba's public algorithm;
this implementation is written from scratch for this entry.
