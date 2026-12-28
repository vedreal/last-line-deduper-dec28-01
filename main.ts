// Last-Line Deduper: keep each distinct line's last occurrence, in order.
//
// Strategy (least CPU): one backward pass over the raw bytes. Walking from
// the end, the first time a line is met is its last occurrence, so kept
// lines are compacted in place toward the end of the same buffer and the
// answer is a subarray — no decoding, no per-line string allocation, and
// output order falls out of the compaction.
//
// Lines are identified exactly, never by hash alone:
//  - length <= 8: the bytes pack into two uint32 words (a = last <=4 bytes
//    in scan order, b = the preceding <=4), stored in an open-addressing
//    table. No NUL bytes occur (per spec), so a != 0 marks an occupied
//    slot and the pair is unambiguous about length.
//  - length 9..24: a and b as above plus the remaining leading bytes
//    packed forward into four more words; interleaved 6-word slots in a
//    second table, allocated lazily on the first such line.
//  - length > 24: 32-bit polynomial hash + length in a third table, with
//    full byte comparison against the kept copy on a hash hit (the stored
//    offset points at the compacted copy, which later copies never
//    overwrite because they land at lower addresses).
// Tables are sized from the file size and grow (rehash, doubling) past 70%
// load (growAt thresholds, precomputed so inserts stay branch-cheap), so
// correctness never depends on the size guess.
//
// The input is read into a buffer with one sentinel LF byte in front, so
// the scan loop needs no end-of-buffer branch: the sentinel terminates the
// first line exactly like a real LF.
import { closeSync, fstatSync, openSync, readSync, readdirSync, writeFileSync } from 'node:fs';

const inName = readdirSync('/input')[0];
const fd = openSync('/input/' + inName, 'r');
const size = fstatSync(fd).size;
const buf = Buffer.allocUnsafe(size + 2);
buf[0] = 10; // sentinel LF before the first line
readSync(fd, buf, 1, size, 0);
closeSync(fd);
// Data occupies buf[1 .. end); spec guarantees a trailing LF, but tolerate
// a missing one by appending a virtual LF.
let end = size + 1;
if (size === 0 || buf[end - 1] !== 10) buf[end++] = 10;

function pow2AtLeast(x) {
  let cap = 1024, lg = 10;
  while (cap < x) { cap <<= 1; lg++; }
  return [cap, lg];
}

// Main table: exact keys for lines of length <= 8.
let [cap, lg] = pow2AtLeast(end / 6);
let A = new Uint32Array(cap), B = new Uint32Array(cap);
let mask = cap - 1, shift = 32 - lg, count = 0, growAt = cap * 0.7;

// Medium table: exact 6-word keys for lines of length 9..24 (lazy).
let T2 = null, cap2 = 0, mask2 = 0, shift2 = 0, count2 = 0, growAt2 = 0;
// Long table: hash + length + offset of kept copy, length > 24 (lazy).
let ls = null, lh = null, llen = null, lcap = 0, lmask = 0, lshift = 0, lcount = 0, lgrowAt = 0;

function growMain() {
  const oldA = A, oldB = B;
  cap <<= 1; lg++; mask = cap - 1; shift = 32 - lg; growAt = cap * 0.7;
  A = new Uint32Array(cap); B = new Uint32Array(cap);
  for (let i = 0; i < oldA.length; i++) {
    const av = oldA[i];
    if (av === 0) continue;
    const bv = oldB[i];
    let slot = Math.imul(av ^ bv, 2654435761) >>> shift;
    while (A[slot] !== 0) slot = (slot + 1) & mask;
    A[slot] = av; B[slot] = bv;
  }
}
function growMedium() {
  const old = T2;
  cap2 <<= 1; mask2 = cap2 - 1; shift2--; growAt2 = cap2 * 0.7;
  T2 = new Uint32Array(cap2 * 6);
  for (let i = 0; i < old.length; i += 6) {
    const av = old[i];
    if (av === 0) continue;
    let slot = Math.imul(av ^ old[i + 1] ^ old[i + 2] ^ old[i + 3] ^ old[i + 4] ^ old[i + 5], 2654435761) >>> shift2;
    while (T2[slot * 6] !== 0) slot = (slot + 1) & mask2;
    const o = slot * 6;
    T2[o] = av; T2[o + 1] = old[i + 1]; T2[o + 2] = old[i + 2];
    T2[o + 3] = old[i + 3]; T2[o + 4] = old[i + 4]; T2[o + 5] = old[i + 5];
  }
}
function growLong() {
  const os = ls, oh = lh, ol = llen;
  lcap <<= 1; lmask = lcap - 1; lshift--; lgrowAt = lcap * 0.7;
  ls = new Int32Array(lcap).fill(-1); lh = new Uint32Array(lcap); llen = new Int32Array(lcap);
  for (let i = 0; i < os.length; i++) {
    if (os[i] < 0) continue;
    let slot = Math.imul(oh[i] | 0, 2654435761) >>> lshift;
    while (ls[slot] >= 0) slot = (slot + 1) & lmask;
    ls[slot] = os[i]; lh[slot] = oh[i]; llen[slot] = ol[i];
  }
}

let write = end;      // kept bytes occupy buf[write .. end)
let lineEnd = end - 1; // index of the LF ending the current line
let len = 0, a = 0, b = 0;
let seenEmpty = false;

for (let i = end - 2; i >= 0; i--) {
  const byte = buf[i];
  if (byte !== 10) {
    len++;
    if (len <= 4) a = (a << 8) | byte;
    else if (len <= 8) b = (b << 8) | byte;
    continue;
  }
  // Line is buf[start .. lineEnd), length len, LF at lineEnd.
  const start = i + 1;
  let dup = false, slot = -1, hh = 0, long = false;
  if (len === 0) {
    dup = seenEmpty; seenEmpty = true;
  } else if (len <= 8) {
    slot = Math.imul(a ^ b, 2654435761) >>> shift;
    while (true) {
      const av = A[slot];
      if (av === 0) break;
      if (av === (a >>> 0) && B[slot] === (b >>> 0)) { dup = true; break; }
      slot = (slot + 1) & mask;
    }
    if (!dup) {
      A[slot] = a; B[slot] = b;
      if (++count > growAt) growMain();
    }
  } else if (len <= 24) {
    if (T2 === null) {
      const [c2, lg2] = pow2AtLeast(end / 64);
      cap2 = c2; mask2 = cap2 - 1; shift2 = 32 - lg2; growAt2 = cap2 * 0.7;
      T2 = new Uint32Array(cap2 * 6);
    }
    let c = 0, d = 0, e = 0, f = 0;
    const r = len - 8;
    for (let k = 0; k < r; k++) {
      const by = buf[start + k];
      if (k < 4) c = (c << 8) | by;
      else if (k < 8) d = (d << 8) | by;
      else if (k < 12) e = (e << 8) | by;
      else f = (f << 8) | by;
    }
    slot = Math.imul(a ^ b ^ c ^ d ^ e ^ f, 2654435761) >>> shift2;
    while (true) {
      const o = slot * 6, av = T2[o];
      if (av === 0) break;
      if (av === (a >>> 0) && T2[o + 1] === (b >>> 0) && T2[o + 2] === (c >>> 0) &&
          T2[o + 3] === (d >>> 0) && T2[o + 4] === (e >>> 0) && T2[o + 5] === (f >>> 0)) {
        dup = true; break;
      }
      slot = (slot + 1) & mask2;
    }
    if (!dup) {
      const o = slot * 6;
      T2[o] = a; T2[o + 1] = b; T2[o + 2] = c; T2[o + 3] = d; T2[o + 4] = e; T2[o + 5] = f;
      if (++count2 > growAt2) growMedium();
    }
  } else {
    long = true;
    if (ls === null) {
      const [lc, llg] = pow2AtLeast(end / 64);
      lcap = lc; lmask = lcap - 1; lshift = 32 - llg; lgrowAt = lcap * 0.7;
      ls = new Int32Array(lcap).fill(-1); lh = new Uint32Array(lcap); llen = new Int32Array(lcap);
    }
    let h = len;
    for (let k = start; k < lineEnd; k++) h = (Math.imul(h, 31) + buf[k]) | 0;
    hh = h;
    slot = Math.imul(hh, 2654435761) >>> lshift;
    while (true) {
      const s = ls[slot];
      if (s < 0) break;
      if (lh[slot] === (hh >>> 0) && llen[slot] === len) {
        let j = s, k = start;
        while (k < lineEnd && buf[j] === buf[k]) { j++; k++; }
        if (k === lineEnd) { dup = true; break; }
      }
      slot = (slot + 1) & lmask;
    }
  }
  if (!dup) {
    const total = len + 1, dest = write - total;
    if (long) {
      ls[slot] = dest; lh[slot] = hh; llen[slot] = len;
      if (++lcount > lgrowAt) growLong();
    }
    if (dest !== start) {
      for (let j = total - 1; j >= 0; j--) buf[dest + j] = buf[start + j];
    }
    write = dest;
  }
  lineEnd = i; len = 0; a = 0; b = 0;
}

const outName = inName.endsWith('.in') ? inName.slice(0, -3) + '.out' : inName + '.out';
writeFileSync('/output/' + outName, buf.subarray(write, end));
