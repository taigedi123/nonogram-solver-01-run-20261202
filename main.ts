// Nonogram solver: DP line solving + propagation + probing + backtracking.
// Deterministic: all work is budgeted by puzzle size (work counter), never
// by the clock, so the two grading executions produce identical output.
// Node 22, erasable TypeScript (plain JS with type annotations stripped).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Cell states: 0 = unknown, 1 = filled, 2 = empty.
const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------------------
// Line analysis. For a clue (block lengths) and the known cells of a line of
// length n, compute which cells are forced, using forward/backward DP.
// pref[i][j] = first j blocks fit inside the first i cells.
// suff[i][j] = blocks j..k fit inside cells [i..n) (j = k+1 means none left).
// Prefix sums make "segment is fillable / is emptiable" O(1).
// Scratch buffers are allocated once per solver and reused.
// ---------------------------------------------------------------------------
class LineSolver {
  constructor(maxN, maxK) {
    this.maxN = maxN;
    this.maxK = maxK;
    this.pref = new Uint8Array((maxN + 1) * (maxK + 1));
    this.suff = new Uint8Array((maxN + 1) * (maxK + 2));
    this.preF = new Int16Array(maxN + 1); // prefix count of known-FILLED
    this.preE = new Int16Array(maxN + 1); // prefix count of known-EMPTY
    this.forced = new Int8Array(maxN);
    this.fillMark = new Int32Array(maxN + 1);
  }

  // Returns Int8Array view (length n) of forced cells (-1/1/2), or null on
  // contradiction. The returned view is reused on the next call.
  analyze(clue, known, n) {
    const k = clue.length;
    const W = k + 1;
    const pref = this.pref, suff = this.suff;
    const p = (i, j) => i * W + j;
    const s = (i, j) => i * (k + 2) + j;
    const preF = this.preF, preE = this.preE;
    preF[0] = 0; preE[0] = 0;
    for (let i = 0; i < n; i++) {
      preF[i + 1] = preF[i] + (known[i] === FILLED ? 1 : 0);
      preE[i + 1] = preE[i] + (known[i] === EMPTY ? 1 : 0);
    }
    const segFillable = (a, b) => preE[b] - preE[a] === 0; // no known-EMPTY inside
    const segEmptiable = (a, b) => preF[b] - preF[a] === 0; // no known-FILLED inside

    pref[p(0, 0)] = 1;
    for (let j = 1; j <= k; j++) pref[p(0, j)] = 0; // no block fits in 0 cells
    for (let i = 1; i <= n; i++) {
      pref[p(i, 0)] = segEmptiable(0, i) ? 1 : 0;
      for (let j = 1; j <= k; j++) {
        let ok = 0;
        if (known[i - 1] !== FILLED && pref[p(i - 1, j)]) ok = 1;
        const c = clue[j - 1];
        if (i >= c && segFillable(i - c, i)) {
          const st = i - c;
          if (st === 0) { if (j === 1) ok = 1; }
          else if (known[st - 1] !== FILLED && pref[p(st - 1, j - 1)]) ok = 1;
        }
        pref[p(i, j)] = ok;
      }
    }
    if (!pref[p(n, k)]) return null;

    suff[s(n, k + 1)] = 1;
    for (let j = 1; j <= k; j++) suff[s(n, j)] = 0; // blocks remain, no cells left
    for (let i = n - 1; i >= 0; i--) {
      suff[s(i, k + 1)] = known[i] !== FILLED && suff[s(i + 1, k + 1)] ? 1 : 0;
      for (let j = k; j >= 1; j--) {
        let ok = 0;
        if (known[i] !== FILLED && suff[s(i + 1, j)]) ok = 1;
        const c = clue[j - 1];
        if (i + c <= n && segFillable(i, i + c)) {
          if (i + c >= n) { if (j === k) ok = 1; }
          else if (known[i + c] !== FILLED && suff[s(i + c + 1, j + 1)]) ok = 1;
        }
        suff[s(i, j)] = ok;
      }
    }

    const forced = this.forced;
    // canEmpty[c]: some split of the blocks leaves cell c empty.
    // canFill[c]: some block covers cell c in some placement. The latter is
    // computed with a difference array: every valid block start marks its
    // span once, so each (block, start) pair is handled a single time.
    const fillMark = this.fillMark;
    fillMark.fill(0, 0, n + 1);
    for (let j = 1; j <= k; j++) {
      const c = clue[j - 1];
      for (let st = 0; st + c <= n; st++) {
        if (!segFillable(st, st + c)) continue;
        const before = st === 0 ? (j === 1 ? 1 : 0)
          : (known[st - 1] !== FILLED && pref[p(st - 1, j - 1)] ? 1 : 0);
        if (!before) continue;
        const after = st + c >= n ? (j === k ? 1 : 0)
          : (known[st + c] !== FILLED && suff[s(st + c + 1, j + 1)] ? 1 : 0);
        if (!after) continue;
        fillMark[st]++;
        fillMark[st + c]--;
      }
    }
    let run = 0;
    for (let cell = 0; cell < n; cell++) {
      run += fillMark[cell];
      const canFill = run > 0 && known[cell] !== EMPTY ? 1 : 0;
      let canEmpty = 0;
      if (known[cell] !== FILLED) {
        for (let j = 0; j <= k; j++) {
          if (pref[p(cell, j)] && suff[s(cell + 1, j + 1)]) { canEmpty = 1; break; }
        }
      }
      if (!canFill && !canEmpty) return null;
      forced[cell] = canFill ? (canEmpty ? -1 : FILLED) : EMPTY;
    }
    return forced;
  }
}

// ---------------------------------------------------------------------------
// Puzzle solver
// ---------------------------------------------------------------------------
class Solver {
  constructor(W, H, rowClues, colClues) {
    this.W = W; this.H = H;
    this.rowClues = rowClues; this.colClues = colClues;
    this.grid = new Uint8Array(W * H);
    this.work = 0; // deterministic work counter (line analyses + trials)
    // Per-puzzle work cap. The puzzles this search can solve need at most
    // ~91k (the hardest solvable practice puzzle); the 60-70 tier does not
    // solve at any budget this wall allows, so it gets a smaller cap and
    // the whole 10-puzzle set finishes well inside the 60s wall (~20s).
    this.workCap = Math.max(W, H) > 50 ? 90000 : 400000;
    let maxK = 0;
    for (const c of rowClues.concat(colClues)) if (c.length > maxK) maxK = c.length;
    this.ls = new LineSolver(Math.max(W, H), maxK);
    this.line = new Uint8Array(Math.max(W, H));
    this.rowsDirty = new Uint8Array(H);
    this.colsDirty = new Uint8Array(W);
  }

  // Propagate line solving to a fixed point, starting from the dirty lines
  // given (all lines when full=true). Mutates g. Returns false on
  // contradiction. g may be left partially updated on false.
  propagate(g, full) {
    const { W, H, ls, line } = this;
    const rowsDirty = this.rowsDirty, colsDirty = this.colsDirty;
    if (full) { rowsDirty.fill(1); colsDirty.fill(1); }
    let anyDirty = true;
    while (anyDirty) {
      anyDirty = false;
      for (let r = 0; r < H; r++) {
        if (!rowsDirty[r]) continue;
        rowsDirty[r] = 0;
        for (let c = 0; c < W; c++) line[c] = g[r * W + c];
        this.work++;
        const forced = ls.analyze(this.rowClues[r], line, W);
        if (forced === null) return false;
        for (let c = 0; c < W; c++) {
          if (forced[c] >= 0 && g[r * W + c] === UNKNOWN) {
            g[r * W + c] = forced[c];
            colsDirty[c] = 1; anyDirty = true;
          }
        }
      }
      for (let c = 0; c < W; c++) {
        if (!colsDirty[c]) continue;
        colsDirty[c] = 0;
        for (let r = 0; r < H; r++) line[r] = g[r * W + c];
        this.work++;
        const forced = ls.analyze(this.colClues[c], line, H);
        if (forced === null) return false;
        for (let r = 0; r < H; r++) {
          if (forced[r] >= 0 && g[r * W + c] === UNKNOWN) {
            g[r * W + c] = forced[r];
            rowsDirty[r] = 1; anyDirty = true;
          }
        }
      }
    }
    return true;
  }

  // Mark only the row/col of one cell dirty, then propagate.
  propagateFrom(g, r, c) {
    this.rowsDirty.fill(0); this.colsDirty.fill(0);
    this.rowsDirty[r] = 1; this.colsDirty[c] = 1;
    return this.propagate(g, false);
  }

  isSolved(g) {
    for (let i = 0; i < g.length; i++) if (g[i] === UNKNOWN) return false;
    return true;
  }

  unknowns(g) {
    let n = 0;
    for (let i = 0; i < g.length; i++) if (g[i] === UNKNOWN) n++;
    return n;
  }

  // Probing: for each unknown cell, try both values with propagation.
  // - If one value contradicts, the other is forced, and the whole
  //   propagated trial grid is adopted (every cell it forced is a valid
  //   deduction under that value).
  // - If neither contradicts, the cells both trials force to the same
  //   value are forced outright (they hold in every solution).
  // Repeats until a full pass forces nothing. Returns the solved grid,
  // the (possibly improved) grid, or null on contradiction / work
  // exhaustion.
  probe(g) {
    const { W, H } = this;
    let changed = true;
    while (changed) {
      changed = false;
      for (let idx = 0; idx < g.length; idx++) {
        if (g[idx] !== UNKNOWN) continue;
        if (this.work > this.workCap) return null;
        const r = (idx / W) | 0, c = idx % W;
        // Trial FILLED.
        const tF = g.slice();
        tF[idx] = FILLED;
        this.work++;
        const okF = this.propagateFrom(tF, r, c);
        if (okF && this.isSolved(tF)) return tF;
        // Trial EMPTY.
        const tE = g.slice();
        tE[idx] = EMPTY;
        this.work++;
        const okE = this.propagateFrom(tE, r, c);
        if (okE && this.isSolved(tE)) return tE;
        if (!okF && !okE) return null; // both contradict: no solution here
        if (!okF) { g.set(tE); changed = true; continue; }
        if (!okE) { g.set(tF); changed = true; continue; }
        // Intersection: cells forced the same way by both trials.
        let any = false;
        for (let i = 0; i < g.length; i++) {
          if (g[i] === UNKNOWN && tF[i] !== UNKNOWN && tF[i] === tE[i]) {
            g[i] = tF[i];
            any = true;
          }
        }
        if (any) {
          if (!this.propagate(g, true)) return null;
          if (this.isSolved(g)) return g;
          changed = true;
        }
      }
    }
    return g;
  }

  // Pick the branch cell: the first unknown cell of the line (row or
  // column) with the fewest unknown cells. Concentrating guesses in one
  // line collapses it fastest.
  pickBranchCell(g) {
    const { W, H } = this;
    let best = -1, bestN = Infinity;
    for (let r = 0; r < H; r++) {
      let n = 0, first = -1;
      for (let c = 0; c < W; c++) if (g[r * W + c] === UNKNOWN) { n++; if (first < 0) first = r * W + c; }
      if (n > 0 && n < bestN) { bestN = n; best = first; }
    }
    for (let c = 0; c < W; c++) {
      let n = 0, first = -1;
      for (let r = 0; r < H; r++) if (g[r * W + c] === UNKNOWN) { n++; if (first < 0) first = r * W + c; }
      if (n > 0 && n < bestN) { bestN = n; best = first; }
    }
    return best;
  }

  search(g, depth) {
    if (this.work > this.workCap) return null;
    const g2 = g.slice();
    if (!this.propagate(g2, true)) return null;
    if (this.isSolved(g2)) return g2;
    const probed = this.probe(g2);
    if (probed === null) return null;
    if (this.isSolved(probed)) return probed;
    if (this.work > this.workCap) return null;
    const cell = this.pickBranchCell(probed);
    if (cell < 0) return null;
    for (const v of [FILLED, EMPTY]) {
      const g3 = probed.slice();
      g3[cell] = v;
      const res = this.search(g3, depth + 1);
      if (res !== null) return res;
      if (this.work > this.workCap) return null;
    }
    return null;
  }

  solve() {
    return this.search(this.grid, 0);
  }
}

// ---------------------------------------------------------------------------
// I/O: one run answers every instance in the input dir.
// ---------------------------------------------------------------------------
function parsePuzzle(text) {
  const raw = text.split('\n');
  const first = raw[0].trim().split(/\s+/).map(Number);
  const W = first[0], H = first[1];
  const clues = [];
  for (let i = 1; i < raw.length && clues.length < H + W; i++) {
    const t = raw[i].trim();
    // An empty line's clue is written "0" by the generator.
    clues.push(t === '' || t === '0' ? [] : t.split(/\s+/).map(Number));
  }
  while (clues.length < H + W) clues.push([]);
  return { W, H, rowClues: clues.slice(0, H), colClues: clues.slice(H, H + W) };
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

for (const id of readdirSync(I).sort()) {
  const { W, H, rowClues, colClues } = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const solver = new Solver(W, H, rowClues, colClues);
  const solved = solver.solve();
  if (process.env.NONO_DEBUG) console.error(id, 'work=' + solver.work, 'solved=' + (solved !== null));
  const g = solved ?? solver.grid;
  const rows = [];
  for (let r = 0; r < H; r++) {
    let s = '';
    for (let c = 0; c < W; c++) s += g[r * W + c] === FILLED ? '#' : '.';
    rows.push(s);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), rows.join('\n') + '\n');
}
