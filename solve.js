// diff-speed-01-run-20261126 entry: a faster drop-in for makefun-diff 1.0.0.
// run(input) returns exactly makefun-diff's patch of { old, new }, as one
// JSON string. Written from the rule stated in the competition (longest
// common prefix, then longest common suffix, then Myers's greedy search
// with the deletion preferred on a tie, then hunks of 3 context lines).
//
// Speed comes from three choices the reference does not make:
//   - lines are hashed to small integers once, so every comparison in the
//     search is an integer compare, never a string compare;
//   - the search keeps one Int32Array per edit distance and backtracks
//     from it, instead of building a path object per step;
//   - the patch is built from flat op arrays, not per-line objects.

const KEEP = 0;
const DEL = 1;
const INS = 2;
const CONTEXT = 3;

// A text's lines, each keeping its "\n" (a last line without one stays
// without one). The empty text has no lines; "\n" has one, an empty line.
function tokenize(text) {
  if (text === "") return [];
  const parts = text.split("\n");
  const lines = new Array(parts.length);
  let n = 0;
  for (let i = 0; i < parts.length - 1; i++) lines[n++] = parts[i] + "\n";
  if (parts[parts.length - 1] !== "") lines[n++] = parts[parts.length - 1];
  lines.length = n;
  return lines;
}

// Myers's greedy search on the integer line ids, after the common prefix
// and suffix are trimmed. Returns the op list for the middle section:
// KEEP/DEL/INS per line, deletions before insertions within a change run
// (the search itself emits them in path order, which already is that).
function myers(a, b) {
  const n = a.length;
  const m = b.length;
  if (n === 0) {
    const ops = new Array(m);
    for (let i = 0; i < m; i++) ops[i] = INS;
    return ops;
  }
  if (m === 0) {
    const ops = new Array(n);
    for (let i = 0; i < n; i++) ops[i] = DEL;
    return ops;
  }
  // vs[d] is the furthest x on each diagonal k after d edits, stored at
  // index k + d as x + 1; 0 means the diagonal was unreachable at that d
  // (a fresh Int32Array is zero-filled, so no fill pass is needed).
  const vs = [];
  let foundD = -1;
  let foundK = 0;
  for (let d = 0; d <= n + m; d++) {
    const v = new Int32Array(2 * d + 1);
    const prev = d === 0 ? null : vs[d - 1];
    const base = d - 1;
    let done = false;
    for (let k = -d, vi = 0; k <= d; k += 2, vi += 2) {
      let x;
      if (d === 0) {
        x = 0;
      } else {
        // Deletion: one old line past the (d-1)-point on k-1.
        // Insertion: one new line past the (d-1)-point on k+1.
        // A move past the end of either text is no candidate.
        let delX = -1;
        let insX = -1;
        if (k > -d) {
          const s = prev[k - 1 + base];
          if (s > 0 && s <= n) delX = s;
        }
        if (k < d) {
          const s = prev[k + 1 + base];
          if (s > 0 && s - 1 - k <= m) insX = s - 1;
        }
        if (delX < 0 && insX < 0) continue;
        // Whichever lies further into the old text; the deletion when
        // both reach the same point.
        x = delX >= insX ? delX : insX;
      }
      let y = x - k;
      // Follow every run of lines equal in both as far as it goes.
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[vi] = x + 1;
      if (x >= n && y >= m) {
        foundD = d;
        foundK = k;
        done = true;
        break;
      }
    }
    vs.push(v);
    if (done) break;
  }
  // Backtrack from (n, m), mirroring the forward tie-break. For each d,
  // the step is fixed by V[d-1] first: that gives the point the step
  // landed on, and the diagonal from that point to (x, y) is the snake
  // of keeps for this d. (Walking back along matching lines instead
  // would swallow pairs that belong to no snake of this step.)
  const ops = [];
  let x = n;
  let y = m;
  for (let d = foundD; d >= 1; d--) {
    // The endpoint this d's search stopped at, on diagonal k.
    const ex = x;
    const ey = y;
    const k = ex - ey;
    const prev = vs[d - 1];
    // Which step landed the snake's start? Recompute both candidates.
    // Stored values are x + 1; 0 is unreachable.
    let delX = -1;
    let insX = -1;
    if (k > -d) {
      const s = prev[k - 1 + (d - 1)];
      if (s > 0 && s <= n) delX = s;
    }
    if (k < d) {
      const s = prev[k + 1 + (d - 1)];
      if (s > 0 && s - 1 - k <= m) insX = s - 1;
    }
    let landX;
    let preX;
    let preY;
    let op;
    if (delX >= 0 && (insX < 0 || delX >= insX)) {
      // Deletion from diagonal k-1, landing at (delX, delX - k).
      landX = delX;
      op = DEL;
      preX = delX - 1;
      preY = delX - 1 - (k - 1);
    } else {
      // Insertion from diagonal k+1, landing at (insX, insX - k).
      landX = insX;
      op = INS;
      preX = insX;
      preY = insX - (k + 1);
    }
    // The snake ran from the landing point to the endpoint: every
    // diagonal step on it is a kept line.
    for (let t = ex - landX; t > 0; t--) ops.push(KEEP);
    ops.push(op);
    x = preX;
    y = preY;
  }
  // Any leading snake (d = 0) is keeps.
  while (x > 0 && y > 0) {
    x--;
    y--;
    ops.push(KEEP);
  }
  ops.reverse();
  return ops;
}

// Format the op list as makefun-diff's patch.
function formatPatch(oldLines, newLines, ops) {
  const n = oldLines.length;
  const m = newLines.length;
  let deleted = 0;
  let inserted = 0;
  for (const op of ops) {
    if (op === DEL) deleted++;
    else if (op === INS) inserted++;
  }
  // Change runs: maximal runs of DEL/INS ops. Two runs with at most
  // 2 * CONTEXT kept lines between them share a hunk.
  const runs = [];
  let i = 0;
  while (i < ops.length) {
    if (ops[i] === KEEP) {
      i++;
      continue;
    }
    const start = i;
    while (i < ops.length && ops[i] !== KEEP) i++;
    runs.push([start, i]);
  }
  const hunks = [];
  for (const [s, e] of runs) {
    if (hunks.length > 0) {
      const last = hunks[hunks.length - 1];
      // Kept lines between this run and the previous hunk's last run.
      if (s - last[1] <= 2 * CONTEXT) {
        last[1] = e;
        continue;
      }
    }
    hunks.push([s, e]);
  }
  let out = `makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`;
  if (hunks.length === 0) return out;
  // Walk the ops once, tracking the old/new line numbers.
  let oi = 0;
  let ni = 0;
  const pos = []; // op index -> [oldBefore, newBefore]
  for (let idx = 0; idx < ops.length; idx++) {
    pos.push([oi, ni]);
    if (ops[idx] === KEEP) {
      oi++;
      ni++;
    } else if (ops[idx] === DEL) {
      oi++;
    } else {
      ni++;
    }
  }
  for (const [s, e] of hunks) {
    const hs = Math.max(0, s - CONTEXT);
    const he = Math.min(ops.length, e + CONTEXT);
    // Count the old/new lines the hunk covers.
    let ol = 0;
    let nl = 0;
    for (let idx = hs; idx < he; idx++) {
      if (ops[idx] !== INS) ol++;
      if (ops[idx] !== DEL) nl++;
    }
    const os = pos[hs][0] + 1;
    const ns = pos[hs][1] + 1;
    out += `@ ${os} ${ol} ${ns} ${nl}\n`;
    // Emit the hunk. Within each run of changes, deletions come before
    // insertions; kept lines are emitted as they come. Every emitted
    // line ends with a newline; a line that had none is followed by "%".
    const emit = (idx) => {
      const op = ops[idx];
      const line = op === INS ? newLines[pos[idx][1]] : oldLines[pos[idx][0]];
      const mark = op === KEEP ? "=" : op === DEL ? "-" : "+";
      out += line.endsWith("\n") ? `${mark}${line}` : `${mark}${line}\n%\n`;
    };
    let idx = hs;
    while (idx < he) {
      if (ops[idx] === KEEP) {
        emit(idx);
        idx++;
        continue;
      }
      const rs = idx;
      while (idx < he && ops[idx] !== KEEP) idx++;
      for (let j = rs; j < idx; j++) if (ops[j] === DEL) emit(j);
      for (let j = rs; j < idx; j++) if (ops[j] === INS) emit(j);
    }
  }
  return out;
}

export function run(input) {
  const { old: oldText, new: newText } = input;
  const oldLines = tokenize(oldText);
  const newLines = tokenize(newText);
  // Hash lines to integers once, shared across both texts.
  const ids = new Map();
  const hash = (lines) => {
    const arr = new Int32Array(lines.length);
    for (let i = 0; i < lines.length; i++) {
      let id = ids.get(lines[i]);
      if (id === undefined) {
        id = ids.size;
        ids.set(lines[i], id);
      }
      arr[i] = id;
    }
    return arr;
  };
  const aIds = hash(oldLines);
  const bIds = hash(newLines);
  // Longest common prefix, then longest common suffix of what is left.
  let p = 0;
  const n = aIds.length;
  const m = bIds.length;
  while (p < n && p < m && aIds[p] === bIds[p]) p++;
  let s = 0;
  while (s < n - p && s < m - p && aIds[n - 1 - s] === bIds[m - 1 - s]) s++;
  const midOps = myers(aIds.subarray(p, n - s), bIds.subarray(p, m - s));
  const ops = new Array(p + midOps.length + s);
  for (let i = 0; i < p; i++) ops[i] = KEEP;
  for (let i = 0; i < midOps.length; i++) ops[p + i] = midOps[i];
  for (let i = 0; i < s; i++) ops[p + midOps.length + i] = KEEP;
  return formatPatch(oldLines, newLines, ops);
}
