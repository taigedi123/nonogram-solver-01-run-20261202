# Nonogram solver

Solves a set of 10 nonograms in one run, inside a 60-second wall budget.

- **Line solving (exact, DP):** forward/backward DP over each row and
  column forces every cell all consistent placements agree on;
  propagation runs to a fixed point.
- **Probing:** each unknown cell is tried both ways; a contradicting
  value is ruled out (adopting the whole trial grid), and cells both
  trials agree on are forced. Repeats to a fixed point.
- **Backtracking search:** branches on the first unknown cell of the
  line with the fewest unknown cells, with propagation and probing
  after each guess. Work is budgeted by a deterministic counter, never
  by the clock, so both grading executions agree byte for byte.

Usage: `MAKEFUN_INPUT_DIR=<in> MAKEFUN_OUTPUT_DIR=<out> node main.ts`

Practice set: 6/10 solved (the 15–50 tier), whole set in ~11–18s.

MIT licence.
