/**
 * Lossless transport codec for the game socket, between the Express proxy and the browser.
 *
 * SpacetimeDB sends every row change as whole rows: an update is the full old row and the
 * full new row, a row in two of a client's subscriptions is sent twice, and a swarm row is
 * 112 bytes of which a bulk send repeats most from one swarm to the next. The proxy knows the
 * rows the browser already holds, so it can send far less and let the browser rebuild the
 * exact bytes SpacetimeDB sent. The SDK then receives those bytes unchanged.
 *
 * Both ends keep the same mirror of rows, keyed by table and the first 8 bytes of the row
 * (the primary key for planets and swarms; for any other table the key is only a hint, and
 * the codec stays exact whatever rows share it, because both ends update the mirror the same
 * way). Each row in a message is sent as one of:
 *
 *   full    the row's bytes (collected at the end of the frame, column by column, each row
 *           XORed with the one before it, which deflate compresses well)
 *   copy    the same bytes as an earlier row in this frame
 *   same    the mirror's row for this key, unchanged (8 bytes)
 *   patch   the mirror's row for this key with some bytes changed (bitmask + changed bytes)
 *
 * Every encoded frame carries a CRC-32 of the bytes it decodes to. A decoder that produces
 * anything else throws, and the caller drops the socket, so a bug here costs a reconnect and
 * never a wrong game state. Anything the encoder does not recognise is sent verbatim.
 *
 * Framing of one WebSocket message from the proxy:
 *   0x00 <SpacetimeDB payload, compression tag byte included>             verbatim
 *   0x01 <flags u8> <crc32 u32 LE> <body>                                 encoded
 * flags bit 0: clear the mirror before decoding this frame (it outgrew `maxMirrorRows`).
 *
 * Pure and dependency-free: the proxy (server.ts) and the browser (wireCodecSocket.ts) both
 * import it.
 */

/** Subprotocol a client offers to say it can decode this codec. */
export const WIRE_CODEC_PROTOCOL = "v3.bsatn.spacetimedb.swarmcodec1";
/** The SpacetimeDB protocol the codec carries. */
export const SPACETIMEDB_V3_PROTOCOL = "v3.bsatn.spacetimedb";

const FRAME_VERBATIM = 0;
const FRAME_ENCODED = 1;
const FLAG_RESET = 1;

const OP_FULL = 0;
const OP_COPY = 1;
const OP_SAME = 2;
const OP_PATCH = 3;

// ServerMessage tags (SpacetimeDB 2.8 websocket protocol v3).
const MSG_TRANSACTION_UPDATE = 4;
const MSG_REDUCER_RESULT = 6;
// Message-level marker in the body: the rest of the frame, verbatim.
const MSG_REST = 255;

const DEFAULT_MAX_MIRROR_ROWS = 300_000;
// The proxy keeps one encoder per socket, and some rows never leave its mirror (a delete it
// did not see, such as an unsubscribe), so its memory is bounded by size as well as rows.
// Counted as row bytes plus MIRROR_ROW_OVERHEAD per row: about 60k swarm rows.
export const DEFAULT_MAX_MIRROR_BYTES = 16 * 1024 * 1024;
// Rough heap cost of one mirror entry beyond its bytes: Map slot, key string, entry object
// and Uint8Array header.
const MIRROR_ROW_OVERHEAD = 160;

export class WireCodecError extends Error {}

// ── CRC-32 (IEEE), table-driven ─────────────────────────────────────────────────────────
let crcTable: Int32Array | null = null;
export function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c;
    }
  }
  let c = -1;
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

// ── Byte I/O ────────────────────────────────────────────────────────────────────────────
class Writer {
  buf: Uint8Array;
  n = 0;
  constructor(size = 4096) { this.buf = new Uint8Array(size); }
  private grow(k: number) {
    if (this.n + k <= this.buf.length) return;
    const next = new Uint8Array(Math.max(this.buf.length * 2, this.n + k));
    next.set(this.buf.subarray(0, this.n));
    this.buf = next;
  }
  u8(v: number) { this.grow(1); this.buf[this.n++] = v; }
  u16(v: number) { this.grow(2); this.buf[this.n++] = v & 255; this.buf[this.n++] = (v >>> 8) & 255; }
  u32(v: number) {
    this.grow(4);
    this.buf[this.n++] = v & 255; this.buf[this.n++] = (v >>> 8) & 255;
    this.buf[this.n++] = (v >>> 16) & 255; this.buf[this.n++] = (v >>> 24) & 255;
  }
  /** A u64 that fits in a double (offsets and lengths within one message). */
  u64(v: number) { this.u32(v >>> 0); this.u32(Math.floor(v / 4294967296)); }
  varint(v: number) {
    while (v >= 128) { this.u8((v & 127) | 128); v = Math.floor(v / 128); }
    this.u8(v);
  }
  bytes(b: Uint8Array) { this.grow(b.length); this.buf.set(b, this.n); this.n += b.length; }
  out(): Uint8Array { return this.buf.slice(0, this.n); }
}

class Reader {
  o = 0;
  b: Uint8Array;
  constructor(b: Uint8Array, start = 0) { this.b = b; this.o = start; }
  private need(k: number) { if (this.o + k > this.b.length) throw new WireCodecError("truncated"); }
  u8() { this.need(1); return this.b[this.o++]; }
  u16() { this.need(2); const v = this.b[this.o] | (this.b[this.o + 1] << 8); this.o += 2; return v; }
  u32() {
    this.need(4);
    const b = this.b, o = this.o;
    this.o += 4;
    return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  }
  u64() {
    const lo = this.u32(), hi = this.u32();
    if (hi >= 0x200000) throw new WireCodecError("u64 out of range");
    return hi * 4294967296 + lo;
  }
  varint() {
    let n = 0, m = 1;
    for (;;) {
      const b = this.u8();
      n += (b & 127) * m;
      if (b < 128) return n;
      m *= 128;
      if (m > 2 ** 49) throw new WireCodecError("varint too long");
    }
  }
  take(k: number) { this.need(k); const s = this.b.subarray(this.o, this.o + k); this.o += k; return s; }
}

// ── ServerMessage v3 model (just enough to rebuild the bytes exactly) ───────────────────
type Rows = { hint: number; fixed: number; rows: Uint8Array[] };
type Entry = { persistent: true; ins: Rows; del: Rows } | { persistent: false; ev: Rows };
type Table = { name: string; nameBytes: Uint8Array; entries: Entry[] };
type QuerySet = { id: number; tables: Table[] };
/** One ServerMessage: a transaction we understand, or the rest of the frame verbatim. */
type Msg =
  | { kind: "tx"; tag: number; pre: Uint8Array | null; sets: QuerySet[] }
  | { kind: "rest"; bytes: Uint8Array };
/** A parsed ServerMessage, for tests that override `WireEncoder.rebuild`. */
export type WireMessage = Msg;

// Re-encoding a table name must preserve its bytes, including a leading BOM. Invalid
// UTF-8 goes through the verbatim fallback instead of becoming replacement characters.
const textDecoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function readRows(r: Reader): Rows {
  const hint = r.u8();
  let fixed = 0;
  let offsets: number[] | null = null;
  if (hint === 0) fixed = r.u16();
  else if (hint === 1) {
    const n = r.u32();
    if (n > Math.floor((r.b.length - r.o) / 8)) throw new WireCodecError("truncated row offsets");
    offsets = new Array(n);
    for (let i = 0; i < n; i++) offsets[i] = r.u64();
  } else throw new WireCodecError(`row list hint ${hint}`);
  const data = r.take(r.u32());
  const rows: Uint8Array[] = [];
  if (hint === 0) {
    if (fixed > 0) {
      if (data.length % fixed !== 0) throw new WireCodecError("ragged fixed rows");
      for (let i = 0; i < data.length; i += fixed) rows.push(data.subarray(i, i + fixed));
    } else if (data.length) throw new WireCodecError("zero-size rows with data");
  } else {
    if (offsets!.length === 0 && data.length !== 0) throw new WireCodecError("row data without offsets");
    for (let i = 0; i < offsets!.length; i++) {
      const a = offsets![i], b = i + 1 < offsets!.length ? offsets![i + 1] : data.length;
      // Offsets must be the plain running sum the encoder below writes back, or the rebuild
      // would differ; refuse anything else and let the frame go verbatim.
      if (a !== (i === 0 ? 0 : offsets![i - 1] + rows[i - 1].length) || b < a || b > data.length) {
        throw new WireCodecError("unexpected row offsets");
      }
      rows.push(data.subarray(a, b));
    }
  }
  return { hint, fixed, rows };
}

function writeRows(w: Writer, l: Rows) {
  w.u8(l.hint);
  if (l.hint === 0) w.u16(l.fixed);
  else {
    w.u32(l.rows.length);
    let o = 0;
    for (const x of l.rows) { w.u64(o); o += x.length; }
  }
  let total = 0;
  for (const x of l.rows) total += x.length;
  w.u32(total);
  for (const x of l.rows) w.bytes(x);
}

function readSets(r: Reader): QuerySet[] {
  const n = r.u32();
  const sets: QuerySet[] = [];
  for (let i = 0; i < n; i++) {
    const id = r.u32();
    const tn = r.u32();
    const tables: Table[] = [];
    for (let t = 0; t < tn; t++) {
      const nameBytes = r.take(r.u32());
      const en = r.u32();
      const entries: Entry[] = [];
      for (let e = 0; e < en; e++) {
        const k = r.u8();
        if (k === 0) entries.push({ persistent: true, ins: readRows(r), del: readRows(r) });
        else if (k === 1) entries.push({ persistent: false, ev: readRows(r) });
        else throw new WireCodecError(`table rows kind ${k}`);
      }
      tables.push({ name: textDecoder.decode(nameBytes), nameBytes, entries });
    }
    sets.push({ id, tables });
  }
  return sets;
}

function writeSets(w: Writer, sets: QuerySet[]) {
  w.u32(sets.length);
  for (const q of sets) {
    w.u32(q.id);
    w.u32(q.tables.length);
    for (const t of q.tables) {
      w.u32(t.nameBytes.length);
      w.bytes(t.nameBytes);
      w.u32(t.entries.length);
      for (const e of t.entries) {
        if (e.persistent) { w.u8(0); writeRows(w, e.ins); writeRows(w, e.del); }
        else { w.u8(1); writeRows(w, e.ev); }
      }
    }
  }
}

/** Split an uncompressed v3 payload into its ServerMessages. */
function parseMessages(raw: Uint8Array): Msg[] {
  const r = new Reader(raw);
  const out: Msg[] = [];
  while (r.o < raw.length) {
    const start = r.o;
    const tag = r.u8();
    if (tag === MSG_TRANSACTION_UPDATE) {
      out.push({ kind: "tx", tag, pre: null, sets: readSets(r) });
      continue;
    }
    if (tag === MSG_REDUCER_RESULT) {
      const p = r.o;
      r.u32(); r.u64();
      const outcome = r.u8();
      if (outcome === 0) {
        r.take(r.u32());
        out.push({ kind: "tx", tag, pre: raw.subarray(p, r.o), sets: readSets(r) });
        continue;
      }
    }
    // Anything else ends the parse: its length is not known without decoding it, so it and
    // everything after it in this frame travel verbatim.
    out.push({ kind: "rest", bytes: raw.subarray(start) });
    break;
  }
  return out;
}

function serializeMessages(msgs: Msg[]): Uint8Array {
  const w = new Writer(1024);
  for (const m of msgs) {
    if (m.kind === "rest") { w.bytes(m.bytes); continue; }
    w.u8(m.tag);
    if (m.pre) w.bytes(m.pre);
    writeSets(w, m.sets);
  }
  return w.out();
}

// ── Mirror ──────────────────────────────────────────────────────────────────────────────
type MirrorRow = { b: Uint8Array; c: number };
type Mirror = Map<string, MirrorRow>;

/** Mirror key: table, row length, and the row's first 8 bytes (`row` may be just those). */
function rowKey(table: number, row: Uint8Array, len: number = row.length): string {
  const n = Math.min(8, len, row.length);
  let k = String.fromCharCode(table & 0xffff, len & 0xffff, Math.floor(len / 65536) & 0xffff);
  for (let i = 0; i < n; i++) k += String.fromCharCode(row[i]);
  return k;
}
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
/**
 * Apply one frame's row changes, deletes before inserts, exactly as the client cache does.
 * Returns how much the mirror's size grew, in the units of `DEFAULT_MAX_MIRROR_BYTES`.
 */
function applyToMirror(m: Mirror, msgs: Msg[], tableIndex: (name: string) => number, copyRows = true): number {
  let grew = 0;
  // A row can appear in several query sets in one frame. Keep the final reference while
  // applying the frame, then take one owned copy per surviving changed entry. Holding a
  // subarray beyond this call would otherwise retain the entire input frame in the cache.
  // The decoder already allocates each full/patched row separately; its SAME/COPY rows
  // refer to those owned arrays. It can retain them directly, without copying again.
  const changed = copyRows ? new Set<MirrorRow>() : null;
  for (const msg of msgs) {
    if (msg.kind !== "tx") continue;
    for (const q of msg.sets) for (const t of q.tables) {
      const ti = tableIndex(t.name);
      for (const e of t.entries) {
        if (!e.persistent) continue;
        for (const x of e.del.rows) {
          const k = rowKey(ti, x);
          const cur = m.get(k);
          if (cur && --cur.c <= 0) { m.delete(k); changed?.delete(cur); grew -= cur.b.length + MIRROR_ROW_OVERHEAD; }
        }
        for (const x of e.ins.rows) {
          const k = rowKey(ti, x);
          const cur = m.get(k);
          if (cur) { grew += x.length - cur.b.length; cur.b = x; cur.c++; changed?.add(cur); }
          else {
            grew += x.length + MIRROR_ROW_OVERHEAD;
            const row = { b: x, c: 1 };
            m.set(k, row);
            changed?.add(row);
          }
        }
      }
    }
  }
  if (changed) for (const row of changed) row.b = new Uint8Array(row.b);
  return grew;
}

// ── Encoder (proxy side) ────────────────────────────────────────────────────────────────
export interface WireEncoderOptions {
  /** Faster CRC-32 where one exists (node's `zlib.crc32`); must be the standard IEEE CRC. */
  crc32?: (data: Uint8Array) => number;
  /** Clear the mirror on both ends once it holds more rows than this. */
  maxMirrorRows?: number;
  /**
   * Clear the mirror on both ends once its rows take more than about this many bytes. A
   * function is read on every frame, so a limit shared between sockets can shrink as more
   * of them open.
   */
  maxMirrorBytes?: number | (() => number);
}

// How many of a socket's first frames are re-serialized and compared with what SpacetimeDB
// sent, besides every frame that brings a table or message kind this encoder has not checked.
const VERIFY_FIRST_FRAMES = 16;

export class WireEncoder {
  private mirror: Mirror = new Map();
  private names = new Map<string, number>();
  private crc: (d: Uint8Array) => number;
  private maxRows: number;
  private maxBytes: () => number;
  private bytes = 0;
  private verifiedFrames = 0;
  // Message tags and table names whose rebuild has been checked against the original bytes.
  private verifiedShapes = new Set<string>();
  // Set once a rebuild differed from the original: this socket's frames all go verbatim.
  private disabled = false;
  // A reset this end has made that the other end has not been told about yet: set when a
  // frame clears the mirror and then goes out verbatim, carried by the next encoded frame.
  private pendingReset = false;
  constructor(opts: WireEncoderOptions = {}) {
    this.crc = opts.crc32 ?? crc32;
    this.maxRows = opts.maxMirrorRows ?? DEFAULT_MAX_MIRROR_ROWS;
    const maxBytes = opts.maxMirrorBytes ?? DEFAULT_MAX_MIRROR_BYTES;
    this.maxBytes = typeof maxBytes === "function" ? maxBytes : () => maxBytes;
  }
  get mirrorRows() { return this.mirror.size; }
  /** The mirror's size as counted against `maxMirrorBytes`. */
  get mirrorBytes() { return this.bytes; }
  /** Whether a rebuild mismatch switched this encoder to verbatim for good. */
  get isDisabled() { return this.disabled; }

  /** Reclaim an idle socket's mirror when its shared allowance shrinks. */
  enforceMirrorLimit(): boolean {
    if (this.mirror.size <= this.maxRows && this.bytes <= this.maxBytes()) return false;
    this.mirror.clear();
    this.bytes = 0;
    this.pendingReset = true;
    return true;
  }

  /** Encode one SpacetimeDB WebSocket message (its compression tag byte included). */
  encode(payload: Uint8Array): Uint8Array {
    if (this.disabled || payload.length === 0 || payload[0] !== 0) return verbatim(payload);
    const raw = payload.subarray(1);
    let msgs: Msg[];
    try {
      msgs = parseMessages(raw);
    } catch {
      return verbatim(payload);
    }
    // The decoder rebuilds the original bytes from the parsed model, so a parse that does
    // not serialize back exactly would fail every frame's CRC in the browser. Check a
    // socket's first frames and anything of a shape not checked yet; on a mismatch, stop
    // encoding for this socket rather than send frames the browser cannot rebuild.
    const shapes = this.uncheckedShapes(msgs);
    if (this.verifiedFrames < VERIFY_FIRST_FRAMES || shapes.length) {
      if (!sameBytes(this.rebuild(msgs), raw)) {
        console.error("[wire codec] parsed frame does not rebuild to the original bytes; sending this socket verbatim");
        this.disabled = true;
        this.mirror.clear();
        this.bytes = 0;
        return verbatim(payload);
      }
      this.verifiedFrames++;
      for (const s of shapes) this.verifiedShapes.add(s);
    }
    this.enforceMirrorLimit();
    const added: string[] = [];
    const index = (name: string): number => {
      let i = this.names.get(name);
      if (i === undefined) { i = this.names.size; this.names.set(name, i); added.push(name); }
      return i;
    };
    let body: Uint8Array;
    try {
      body = this.encodeBody(msgs, index);
    } catch {
      // Nothing of this frame reached the other end: undo the names it introduced. A reset
      // it made stays pending for the next encoded frame.
      for (const n of added) this.names.delete(n);
      return verbatim(payload);
    }
    this.bytes += applyToMirror(this.mirror, msgs, index);
    if (this.enforceMirrorLimit()) {
      // Do not make either end retain an oversized frame. The verbatim frame introduces
      // no table names or mirror changes at the decoder; its next encoded frame resets it.
      for (const n of added) this.names.delete(n);
      return verbatim(payload);
    }
    const w = new Writer(body.length + 6);
    w.u8(FRAME_ENCODED);
    w.u8(this.pendingReset ? FLAG_RESET : 0);
    this.pendingReset = false;
    w.u32(this.crc(raw));
    w.bytes(body);
    return w.out();
  }

  /** The bytes the decoder will rebuild from a parsed frame. Tests override it. */
  protected rebuild(msgs: Msg[]): Uint8Array { return serializeMessages(msgs); }

  private uncheckedShapes(msgs: Msg[]): string[] {
    const out: string[] = [];
    const note = (s: string) => { if (!this.verifiedShapes.has(s) && !out.includes(s)) out.push(s); };
    for (const m of msgs) {
      if (m.kind === "rest") continue;
      note(`m${m.tag}`);
      for (const q of m.sets) for (const t of q.tables) note(`t${t.name}`);
    }
    return out;
  }

  private encodeBody(msgs: Msg[], index: (name: string) => number): Uint8Array {
    const w = new Writer(4096);
    const full: { ti: number; b: Uint8Array }[] = [];
    // Bucket by the cache key, then compare bytes. Usually a key has only the old and new
    // version; avoid allocating a string containing every byte of every repeated row.
    type Version = { bytes: Uint8Array; index: number };
    const seen = new Map<string, Version[] | Map<string, number>>();
    let rowIdx = 0;
    w.varint(msgs.length);
    for (const m of msgs) {
      if (m.kind === "rest") {
        w.u8(MSG_REST);
        w.varint(m.bytes.length);
        w.bytes(m.bytes);
        continue;
      }
      w.u8(m.tag);
      if (m.pre) { w.varint(m.pre.length); w.bytes(m.pre); }
      w.varint(m.sets.length);
      for (const q of m.sets) {
        w.varint(q.id);
        w.varint(q.tables.length);
        for (const t of q.tables) {
          const known = this.names.has(t.name);
          const ti = index(t.name);
          w.varint(ti);
          if (!known) { w.varint(t.nameBytes.length); w.bytes(t.nameBytes); }
          w.varint(t.entries.length);
          for (const e of t.entries) {
            w.u8(e.persistent ? 0 : 1);
            const lists = e.persistent ? [e.ins, e.del] : [e.ev];
            for (const l of lists) {
              w.u8(l.hint);
              if (l.hint === 0) w.varint(l.fixed);
              w.varint(l.rows.length);
              for (const x of l.rows) {
                const k = rowKey(ti, x);
                let versions = seen.get(k);
                // Other tables need not have an eight-byte primary key. Bound comparisons
                // when many distinct rows share this prefix, falling back to content keys.
                if (Array.isArray(versions) && versions.length >= 8) {
                  versions = new Map(versions.map((v) => [latin1(v.bytes), v.index]));
                  seen.set(k, versions);
                }
                const content = versions instanceof Map ? latin1(x) : null;
                const prev = versions instanceof Map
                  ? versions.get(content!)
                  : versions?.find((v) => sameBytes(v.bytes, x))?.index;
                const base = this.mirror.get(k);
                if (prev !== undefined) {
                  w.u8(OP_COPY);
                  w.varint(rowIdx - prev);
                } else if (base && sameBytes(base.b, x)) {
                  w.u8(OP_SAME);
                  w.varint(x.length);
                  w.bytes(x.subarray(0, Math.min(8, x.length)));
                } else if (base && x.length >= 8) {
                  // The key includes the length, so `base` is the same length as `x`.
                  w.u8(OP_PATCH);
                  w.varint(x.length);
                  w.bytes(x.subarray(0, 8));
                  const maskAt = w.n;
                  const maskLen = (x.length + 7) >> 3;
                  for (let i = 0; i < maskLen; i++) w.u8(0);
                  for (let i = 0; i < x.length; i++) {
                    if (x[i] !== base.b[i]) { w.buf[maskAt + (i >> 3)] |= 1 << (i & 7); w.u8(x[i]); }
                  }
                } else {
                  w.u8(OP_FULL);
                  w.varint(x.length);
                  full.push({ ti, b: x });
                }
                if (prev === undefined) {
                  const version = { bytes: x, index: rowIdx };
                  if (versions instanceof Map) versions.set(content!, rowIdx);
                  else if (versions) versions.push(version);
                  else seen.set(k, [version]);
                }
                rowIdx++;
              }
            }
          }
        }
      }
    }
    writeFullRows(w, full);
    return w.out();
  }
}

function verbatim(payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(payload.length + 1);
  out[0] = FRAME_VERBATIM;
  out.set(payload, 1);
  return out;
}

function latin1(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 4096) {
    s += String.fromCharCode.apply(null, b.subarray(i, i + 4096) as unknown as number[]);
  }
  return s;
}

/** Full rows grouped by (table, length) in first-seen order, column-wise, XOR-chained. */
function groupFull<T extends { ti: number; len: number }>(items: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const it of items) {
    const k = `${it.ti}:${it.len}`;
    let g = groups.get(k);
    if (!g) { g = []; groups.set(k, g); }
    g.push(it);
  }
  return [...groups.values()];
}
function writeFullRows(w: Writer, full: { ti: number; b: Uint8Array }[]) {
  for (const g of groupFull(full.map((f) => ({ ti: f.ti, len: f.b.length, b: f.b })))) {
    const L = g[0].len;
    for (let i = 0; i < L; i++) {
      let prev = 0;
      for (let k = 0; k < g.length; k++) {
        const v = g[k].b[i];
        w.u8(v ^ prev);
        prev = v;
      }
    }
  }
}

// ── Decoder (browser side) ──────────────────────────────────────────────────────────────
export type DecodedFrame =
  /** Uncompressed v3 payload, ready for the SDK (no compression tag byte). */
  | { encoded: true; data: Uint8Array }
  /** A SpacetimeDB payload as SpacetimeDB sent it, compression tag byte first. */
  | { encoded: false; payload: Uint8Array };

export class WireDecoder {
  private mirror: Mirror = new Map();
  private names: string[] = [];
  private nameIndex = new Map<string, number>();
  private crc: (d: Uint8Array) => number;
  constructor(crcFn: (d: Uint8Array) => number = crc32) { this.crc = crcFn; }
  get mirrorRows() { return this.mirror.size; }

  decode(frame: Uint8Array): DecodedFrame {
    if (frame.length === 0) throw new WireCodecError("empty frame");
    if (frame[0] === FRAME_VERBATIM) return { encoded: false, payload: frame.subarray(1) };
    if (frame[0] !== FRAME_ENCODED) throw new WireCodecError(`frame kind ${frame[0]}`);
    const r = new Reader(frame, 1);
    const flags = r.u8();
    const expected = r.u32();
    if (flags & FLAG_RESET) this.mirror.clear();
    const namesBefore = this.names.length;
    let msgs: Msg[];
    try {
      msgs = this.decodeBody(r);
    } catch (e) {
      this.rollbackNames(namesBefore);
      throw e instanceof WireCodecError ? e : new WireCodecError(String(e));
    }
    const data = serializeMessages(msgs);
    if (this.crc(data) !== expected) {
      this.rollbackNames(namesBefore);
      throw new WireCodecError("checksum mismatch");
    }
    applyToMirror(this.mirror, msgs, (n) => this.nameIndex.get(n)!, false);
    return { encoded: true, data };
  }

  private rollbackNames(to: number) {
    while (this.names.length > to) this.nameIndex.delete(this.names.pop()!);
  }

  private decodeBody(r: Reader): Msg[] {
    type Slot = { ti: number; len: number; list: Uint8Array[]; at: number; idx: number };
    const all: (Uint8Array | null)[] = [];
    const copies: { list: Uint8Array[]; at: number; idx: number; from: number }[] = [];
    const fullSlots: Slot[] = [];
    const msgs: Msg[] = [];
    const n = r.varint();
    for (let k = 0; k < n; k++) {
      const tag = r.u8();
      if (tag === MSG_REST) { msgs.push({ kind: "rest", bytes: r.take(r.varint()) }); continue; }
      if (tag !== MSG_TRANSACTION_UPDATE && tag !== MSG_REDUCER_RESULT) throw new WireCodecError(`message tag ${tag}`);
      const pre = tag === MSG_REDUCER_RESULT ? r.take(r.varint()) : null;
      const sets: QuerySet[] = [];
      const qn = r.varint();
      for (let i = 0; i < qn; i++) {
        const id = r.varint();
        const tn = r.varint();
        const tables: Table[] = [];
        for (let j = 0; j < tn; j++) {
          const ti = r.varint();
          if (ti === this.names.length) {
            const name = textDecoder.decode(r.take(r.varint()));
            this.names.push(name);
            this.nameIndex.set(name, ti);
          } else if (ti > this.names.length) throw new WireCodecError("table index ahead");
          const name = this.names[ti];
          const en = r.varint();
          const entries: Entry[] = [];
          for (let e = 0; e < en; e++) {
            const persistent = r.u8() === 0;
            const lists: Rows[] = [];
            for (let li = 0; li < (persistent ? 2 : 1); li++) {
              const hint = r.u8();
              const fixed = hint === 0 ? r.varint() : 0;
              const cnt = r.varint();
              const rows: Uint8Array[] = new Array(cnt);
              for (let c = 0; c < cnt; c++) {
                const op = r.u8();
                const idx = all.length;
                if (op === OP_COPY) {
                  const from = idx - r.varint();
                  if (from < 0) throw new WireCodecError("copy out of range");
                  all.push(all[from]);
                  rows[c] = all[from]!;
                  if (!all[from]) copies.push({ list: rows, at: c, idx, from });
                } else if (op === OP_SAME || op === OP_PATCH) {
                  const len = r.varint();
                  const head = r.take(op === OP_SAME ? Math.min(8, len) : 8);
                  const base = this.mirror.get(rowKey(ti, head, len));
                  if (!base) throw new WireCodecError("row not in mirror");
                  let row = base.b;
                  if (op === OP_PATCH) {
                    row = base.b.slice();
                    const mask = r.take((len + 7) >> 3);
                    for (let i = 0; i < len; i++) if (mask[i >> 3] & (1 << (i & 7))) row[i] = r.u8();
                  }
                  all.push(row);
                  rows[c] = row;
                } else if (op === OP_FULL) {
                  const len = r.varint();
                  all.push(null);
                  rows[c] = undefined as unknown as Uint8Array;
                  fullSlots.push({ ti, len, list: rows, at: c, idx });
                } else throw new WireCodecError(`row op ${op}`);
              }
              lists.push({ hint, fixed, rows });
            }
            entries.push(persistent ? { persistent: true, ins: lists[0], del: lists[1] } : { persistent: false, ev: lists[0] });
          }
          tables.push({ name, nameBytes: new TextEncoder().encode(name), entries });
        }
        sets.push({ id, tables });
      }
      msgs.push({ kind: "tx", tag, pre, sets });
    }
    // Full rows: column-wise, XOR-chained, grouped as the encoder grouped them.
    for (const g of groupFull(fullSlots)) {
      const L = g[0].len;
      const bufs = g.map(() => new Uint8Array(L));
      for (let i = 0; i < L; i++) {
        let prev = 0;
        for (let k = 0; k < g.length; k++) { prev ^= r.u8(); bufs[k][i] = prev; }
      }
      g.forEach((s, k) => { s.list[s.at] = bufs[k]; all[s.idx] = bufs[k]; });
    }
    for (const c of copies) { const b = all[c.from]; if (!b) throw new WireCodecError("copy of nothing"); c.list[c.at] = b; all[c.idx] = b; }
    if (r.o !== r.b.length) throw new WireCodecError("trailing bytes");
    return msgs;
  }
}
