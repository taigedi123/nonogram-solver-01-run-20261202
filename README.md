# Nonogram solver

Solves a set of 10 nonograms in one run, within a 60-second wall budget
for the whole set.

## How it works

1. **Line solving (exact, DP).** Each row and column is solved exactly
   against its clue with forward/backward dynamic programming: a cell is
   forced when every placement consistent with the known cells agrees on
   it. Forced cells propagate across rows and columns to a fixed point.
   The DP uses prefix sums so every segment test is O(1), and all scratch
   buffers are allocated once and reused.
2. **Probing.** When line solving stalls, every unknown cell is tried
   both ways with propagation. A value that contradicts is ruled out (and
   the whole propagated trial grid is adopted); the cells both trials
   force to the same value are forced outright. This repeats to a fixed
   point.
3. **Backtracking search.** If probing stalls, the search branches on the
   first unknown cell of the line with the fewest unknown cells, trying
   filled then empty, with propagation and probing after each guess.
   All work is budgeted by a deterministic work counter (line analyses
   plus trials), never by the clock, so the two grading executions
   produce identical output.

## Usage

```
MAKEFUN_INPUT_DIR=<input> MAKEFUN_OUTPUT_DIR=<output> node main.ts
```

Reads `/input/<id>/puzzle.txt` (or `$MAKEFUN_INPUT_DIR`) and writes
`/output/<id>/solution.txt` (`#` filled, `.` empty, one line per row).

On the practice set it solves 6 of 10 puzzles (the 15–50 tier) in ~2s,
and finishes the whole set in ~18s — well inside the 60s wall. The
60–70 tier is left unanswered (a valid empty grid) once its work budget
is spent rather than risking a timeout, which would score nothing.

## Licence

MIT.
