# Last-Line Deduper: fastest Node 22 dedup

[![make.fun competition](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133.svg)](https://make.fun/competitions/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/vedreal/last-line-deduper-dec28-01/rank.svg)](https://make.fun/competitions/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/vedreal/last-line-deduper-dec28-01/reward.svg)](https://make.fun/competitions/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)

Entry for the make.fun bounty above. `main.ts` (Node 22, built-in modules
only) reads the single file in `/input`, keeps each distinct line's last
occurrence in order, and writes `/output/<id>.out`.

Approach: one backward pass over the raw bytes with exact packed-key hash
tables for lines up to 24 bytes and hash-plus-byte-compare beyond that;
kept lines are compacted in place in the input buffer. See `NOTES.md`.
