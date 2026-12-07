/**
 * Builders for SpacetimeDB v3 server payloads, for the wire codec's tests
 * (`wireCodec.test.ts`, `tests/server/wire-codec-proxy.test.ts`). Not used by the game.
 *
 * Shapes follow the 2.8 websocket protocol: a payload is a compression tag byte (0 = none)
 * followed by one or more ServerMessages; a TransactionUpdate (tag 4) is a list of query sets,
 * each a list of tables, each a list of row-change entries (0 = persistent inserts/deletes,
 * 1 = event rows); a row list is a size hint (0 = fixed size, 1 = offsets) and the row data.
 */

class Bytes {
  parts: number[] = [];
  u8(v: number) { this.parts.push(v & 255); return this; }
  u16(v: number) { return this.u8(v).u8(v >>> 8); }
  u32(v: number) { return this.u8(v).u8(v >>> 8).u8(v >>> 16).u8(v >>> 24); }
  u64(v: number) { return this.u32(v >>> 0).u32(Math.floor(v / 4294967296)); }
  raw(b: Uint8Array | number[]) { for (const x of b) this.parts.push(x); return this; }
  str(s: string) { const b = new TextEncoder().encode(s); return this.u32(b.length).raw(b); }
  out() { return new Uint8Array(this.parts); }
}

export type RowList = { rows: Uint8Array[]; fixed?: boolean };
export type TableChange =
  | { table: string; inserts?: Uint8Array[]; deletes?: Uint8Array[]; fixed?: boolean }
  | { table: string; events: Uint8Array[]; fixed?: boolean };
export type QuerySetChange = { id: number; tables: TableChange[] };

function rowList(b: Bytes, rows: Uint8Array[], fixed: boolean) {
  if (fixed) {
    b.u8(0).u16(rows[0]?.length ?? 0);
  } else {
    b.u8(1).u32(rows.length);
    let o = 0;
    for (const r of rows) { b.u64(o); o += r.length; }
  }
  b.u32(rows.reduce((a, r) => a + r.length, 0));
  for (const r of rows) b.raw(r);
}

function querySets(b: Bytes, sets: QuerySetChange[]) {
  b.u32(sets.length);
  for (const q of sets) {
    b.u32(q.id).u32(q.tables.length);
    for (const t of q.tables) {
      b.str(t.table).u32(1);
      const fixed = t.fixed ?? true;
      if ("events" in t) { b.u8(1); rowList(b, t.events, fixed); }
      else {
        b.u8(0);
        rowList(b, t.inserts ?? [], fixed && (t.inserts?.length ?? 0) > 0);
        rowList(b, t.deletes ?? [], fixed && (t.deletes?.length ?? 0) > 0);
      }
    }
  }
}

/** ServerMessage::TransactionUpdate. */
export function transactionUpdate(sets: QuerySetChange[]): Uint8Array {
  const b = new Bytes().u8(4);
  querySets(b, sets);
  return b.out();
}

/** ServerMessage::ReducerResult with an Ok outcome carrying `returnValue` and a transaction. */
export function reducerResult(requestId: number, timestampMicros: number, returnValue: Uint8Array, sets: QuerySetChange[]): Uint8Array {
  const b = new Bytes().u8(6).u32(requestId).u64(timestampMicros).u8(0).u32(returnValue.length).raw(returnValue);
  querySets(b, sets);
  return b.out();
}

/** Any other ServerMessage, as opaque bytes (the codec carries these verbatim). */
export function otherMessage(tag: number, body: Uint8Array): Uint8Array {
  return new Bytes().u8(tag).raw(body).out();
}

/** A payload as SpacetimeDB puts it on the socket: compression tag 0, then the messages. */
export function payload(...messages: Uint8Array[]): Uint8Array {
  const b = new Bytes().u8(0);
  for (const m of messages) b.raw(m);
  return b.out();
}

/** A 112-byte swarm-shaped row: id first, the rest filled from the arguments. */
export function swarmRow(id: number, owner: number, target: number, probes: number, launchMs: number): Uint8Array {
  const b = new Bytes().u64(id);
  for (let i = 0; i < 32; i++) b.u8(owner + i);
  b.u32(100).u32(200).u32(300).u32(400).u64(target).u32(probes).u64(launchMs).u64(launchMs + 60_000);
  while (b.parts.length < 112) b.u8(0);
  return b.out();
}

/** A planet-shaped row: id, an owner option, position and a probe count. */
export function planetRow(id: number, owner: number | null, probes: number, level = 5): Uint8Array {
  const b = new Bytes().u64(id);
  if (owner === null) b.u8(1);
  else { b.u8(0); for (let i = 0; i < 32; i++) b.u8(owner + i); }
  b.u32(id * 7).u32(id * 13).u32(probes).u32(level).u64(1_700_000_000_000 + id);
  return b.out();
}
