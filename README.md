# Diff Speed — a faster makefun-diff

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/cj473565/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/cj473565/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A drop-in replacement for `makefun-diff` 1.0.0 that returns the exact same
patch for every input — and gets there faster.

## How it wins

The reference spends its time comparing strings and building a path object
per step. This entry does three things differently:

- **Lines become integers.** Each distinct line is hashed to a small integer
  once, so every comparison inside the search is an integer compare, never
  a string compare.
- **One `Int32Array` per edit distance.** The search keeps the furthest
  point on each diagonal in a typed array (stored as `x + 1`, with `0`
  meaning unreachable, so no fill pass is needed) and backtracks from it —
  instead of allocating a path object per step.
- **Flat op arrays.** The patch is built from a flat list of keep / delete /
  insert ops, not per-line objects.

The search itself is the rule the competition states: longest common prefix,
then longest common suffix, then Myers's greedy search with the deletion
preferred on a tie, then hunks of 3 context lines, deletions before
insertions within a change run. Nothing about the script is approximated —
it is byte-identical to the reference on the practice set and on 11,000
random small cases fuzzed against it.

## Results

Practice set (4 cases, ~21k–31k lines each), local runs, same machine:

| | time |
|---|---|
| makefun-diff 1.0.0 | ~2.23 s |
| this entry | ~1.4 s |

All four practice answers match the reference byte for byte.

## Run it

The harness runs `node main.ts`. It reads `/input/cases.json` (or
`$MAKEFUN_INPUT_DIR/cases.json` outside a container), answers each case
with `run()` from `solve.js`, and writes `/output/answers.json`
(`$MAKEFUN_OUTPUT_DIR` outside a container).

## Referral

Built for the make.fun bounty — use referral code `t7rcrdnd` when you sign
up at https://make.fun.
