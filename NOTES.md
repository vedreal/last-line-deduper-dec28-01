# NOTES — Last-Line Deduper (u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)

## Scoring map (from kit RULES.txt / competition.yaml)
- Deliverable: `main.ts` at repo root, run as `node main.ts` (Node 22,
  node:22-slim, built-ins only, no child processes, no network, 1 CPU,
  1024 MB, repo ≤ 1 MiB, OSI LICENSE required).
- I/O: no args; read the only file `/input/<id>.in`, write
  `/output/<id>.out`, exit 0. Byte-exact comparison.
- Task: keep one copy of each distinct line — the copy at its LAST
  occurrence — in order of last occurrences. Lines split on LF only;
  byte-exact identity (no trim/case-fold; BOM, U+2028/29, U+0085, VT, FF
  are ordinary bytes/chars); no empty lines, no CR, no NUL, file ends
  with one LF; output ends with one LF.
- Scoring: must pass all 10 hidden tests (9 × 3.8–5.9 MB, 474,780–910,000
  lines, max line 70,000 B; 1 single line 0.2 MB); among passers, least
  CPU time (user+system, whole runs incl. Node start, net of null-entry
  control) over repeated timed runs wins; top 8 by wall clock are timed.
  Per-test wall caps: 2.3 s (1.5 s single-line).
- Kit reference figures (their machine): null entry ~0.06 s CPU/test;
  reference (backward byte walk + table + full byte compare + in-place
  compaction) 0.65 s beyond null over the 10 hidden tests; split+Set
  1.79 s; Map variants 2.16–2.50 s. Hidden kinds: codes, identifiers
  with common prefix, log lines, long lines among short, numbers, other
  scripts/emoji, very short lines, words, mixture, single line. Tests
  deliberately include 32-bit-hash-colliding distinct lines and lines
  agreeing in length and both ends — hash-only identity is unsafe.

## Approach
One backward pass over raw bytes (first meeting from the end = last
occurrence); kept lines compacted in place toward the buffer end, answer
written as a subarray. No decoding or per-line allocation.
- Input read into a buffer with a sentinel LF prepended (open/fstat/read
  at offset 1), so the scan loop has no end-of-buffer branch.
- Length ≤ 8: bytes packed during the scan into two uint32 words; exact
  open-addressing table (linear probing, Fibonacci top-bits slot),
  cap = pow2 ≥ bytes/6, grows ×2 past 70% load. No NULs per spec, so
  word `a != 0` marks occupancy and length is unambiguous.
- Length 9–24: same two words plus leading bytes packed forward into 4
  more words; interleaved 6-word exact table, lazily allocated
  (cap = pow2 ≥ bytes/64, grows ×2 past 70%).
- Length > 24: polynomial hash + length table (lazy, same sizing),
  full byte comparison on hash hit against the kept compacted copy
  (stored offset = destination, never overwritten by later copies).
- Empty-line guard included although spec excludes empty lines; missing
  trailing LF tolerated via a virtual LF.

## Benchmarks (local VM, Node 24, shared/contended — relative only)
Core time excluding I/O/startup, min of interleaved reps, practice file
(4.10 MB, 739,500 lines, 340,489 distinct) unless noted:
- Naive split + Set + reverse + join: ~245–317 ms (quietest run).
- Hash-table-all-lines (FNV + byte compare): ~94–130 ms.
- Exact ≤8 packed table only: ~97–98 ms.
- Final hybrid (exact ≤8 / exact 9–24 / hash >24): ~99–102 ms on
  practice (its 23-byte lines already fit the medium table; allocation
  of that table offsets the gain there), but best total across a
  synthetic hidden-like suite (codes, identifiers, logs, words, numbers,
  unicode, very short, long-among-short, mixture, practice; ~4.5 MB
  each): sum of per-dataset mins exact8 560 ms, hybrid16 553 ms,
  hybrid24 546 ms, hybrid32 541 ms (medians noisier; 24 chosen as the
  balance — covers words/unicode/log-length lines exactly without the
  8-word slot footprint). Words dataset alone: exact8 65 ms vs
  hybrid24 59 ms; unicode 57 vs 50 ms; codes/short unchanged.
- Profile (practice): scan+pack ~25 ms, output copy ~3 ms, table
  allocation ~1 ms, remainder is hash-table probing (random access).
- Rejected after measuring: native TypedArray sort dedup (≥119 ms for
  the sort alone), Buffer.indexOf line splitting (~41 ms just to count
  LFs), chain-pack scan, split-by-length tables (no clear win),
  copyWithin per kept line (call overhead), Float64 pack-6 table.
- Final end-to-end wall on this contended VM: all 6 kit examples pass;
  practice run 888 ms wall including Node startup under heavy parallel
  load (not comparable to grader; core ~0.1 s locally).

## Correctness / self-score
- Kit examples: ex1-brief, ex2-brief, ex3-edges, ex4-all-differ,
  ex5-one-line, p1-practice — all byte-identical to reference, exit 0.
- Edge + fuzz vs a naive Python reference: 75/75 passed — single line,
  all-same, blanks-only lines, case sensitivity, composed vs decomposed
  accents, BOM line, U+2028 inside a line, lengths crossing the 8/24
  table boundaries, a 70,000-byte line, 60 randomized duplicate-heavy
  files (lengths 1–40), and table-growth cases (200k distinct short,
  100k distinct medium, 50k distinct long lines).
- Self-score estimate: passes all hidden tests with high confidence
  (exact identity everywhere; no hash-only shortcut). Speed should be
  at or better than the kit reference design (same backward-walk +
  in-place compaction skeleton, but exact packed keys avoid byte
  compares and stored-line cache misses for lines ≤ 24 bytes, which are
  the large majority in every hidden kind). Placement depends on how
  many entrants use the same skeleton; no win is claimed.
