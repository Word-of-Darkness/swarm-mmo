import { describe, it, expect, vi } from "vitest";
import { gzipSync } from "zlib";
import { WireDecoder, WireEncoder, WireCodecError, crc32, type WireMessage } from "./wireCodec";
import {
  otherMessage, payload, planetRow, reducerResult, swarmRow, transactionUpdate,
  type QuerySetChange,
} from "./wireCodecTestData";

/** Push payloads through a fresh encoder/decoder pair; return what the browser would hand the SDK. */
function roundTrip(payloads: Uint8Array[], opts: { maxMirrorRows?: number } = {}) {
  const enc = new WireEncoder(opts);
  const dec = new WireDecoder();
  return payloads.map((p) => {
    const frame = enc.encode(p);
    const d = dec.decode(frame);
    return { frame, out: d.encoded ? d.data : d.payload.subarray(1), encoded: d.encoded, verbatim: d.encoded ? null : d.payload };
  });
}

/** What the SDK expects to receive: the payload without its compression tag. */
const sdkBytes = (p: Uint8Array) => p.subarray(1);

describe("wire codec", () => {
  it("keeps distinct rows sharing a cache key exact across duplicates and later updates", () => {
    const rows = Array.from({ length: 20 }, (_, i) => {
      const row = new Uint8Array(24);
      row[8] = i;
      return row;
    });
    const p = payload(transactionUpdate([1, 2, 3].map((id) => ({
      id, tables: [{ table: "other", inserts: rows }],
    }))));
    const update = payload(transactionUpdate([{ id: 1, tables: [{
      table: "other", inserts: [rows[0]], deletes: [rows[19]],
    }] }]));
    roundTrip([p, update]).forEach((r, i) => {
      expect(Buffer.from(r.out)).toEqual(Buffer.from(sdkBytes([p, update][i])));
    });
  });

  it("owns cached row bytes after encode, including Buffer inputs", () => {
    for (const asBuffer of [false, true]) {
      const original = payload(transactionUpdate([{ id: 1, tables: [{
        table: "planet", inserts: [planetRow(1, 1, 500)],
      }] }]));
      const p = asBuffer ? Buffer.from(original) : original.slice();
      const enc = new WireEncoder();
      const dec = new WireDecoder();
      dec.decode(enc.encode(p));
      p.fill(0);
      const d = dec.decode(enc.encode(original));
      expect(d.encoded && Buffer.from(d.data)).toEqual(Buffer.from(sdkBytes(original)));
    }
  });

  it("keeps decoder cache rows independent of the bytes delivered to the SDK", () => {
    const p = payload(transactionUpdate([{ id: 1, tables: [{
      table: "planet", inserts: [planetRow(1, 1, 500)],
    }] }]));
    const enc = new WireEncoder();
    const dec = new WireDecoder();
    const first = dec.decode(enc.encode(p));
    if (!first.encoded) throw new Error("expected encoded frame");
    first.data.fill(0);
    const second = dec.decode(enc.encode(p));
    expect(second.encoded && Buffer.from(second.data)).toEqual(Buffer.from(sdkBytes(p)));
  });

  it("rebuilds a swarm launch, a planet update and the arrival exactly", () => {
    const owner = 7;
    const swarms = Array.from({ length: 50 }, (_, i) => swarmRow(1000 + i, owner, 42, 300 + i, 5_000_000));
    const set = (id: number, tables: QuerySetChange["tables"]): QuerySetChange => ({ id, tables });
    const payloads = [
      // Planets arrive, then the launch: 50 swarm inserts in two query sets (source and
      // target tiles), and the source planets' probe counts change.
      payload(transactionUpdate([set(1, [{ table: "planet", inserts: [planetRow(1, owner, 5000), planetRow(42, 9, 800)] }])])),
      payload(transactionUpdate([
        set(2, [{ table: "swarm", inserts: swarms }]),
        set(3, [{ table: "swarm", inserts: swarms }, { table: "planet", inserts: [planetRow(1, owner, 4700)], deletes: [planetRow(1, owner, 5000)] }]),
      ])),
      // Arrivals: swarms deleted, target planet updated.
      payload(transactionUpdate([
        set(2, [{ table: "swarm", deletes: swarms.slice(0, 25) }]),
        set(3, [{ table: "swarm", deletes: swarms.slice(0, 25) }, { table: "planet", inserts: [planetRow(42, 9, 100)], deletes: [planetRow(42, 9, 800)] }]),
      ])),
    ];
    const out = roundTrip(payloads);
    out.forEach((r, i) => {
      expect(r.encoded).toBe(true);
      expect(Buffer.from(r.out)).toEqual(Buffer.from(sdkBytes(payloads[i])));
    });
    // Repeats across query sets and rows the browser already holds are what it removes.
    expect(out[1].frame.length).toBeLessThan(payloads[1].length * 0.6);
    expect(out[2].frame.length).toBeLessThan(payloads[2].length * 0.2);
  });

  it("carries reducer results, event rows, variable-size rows and several messages per frame", () => {
    const sets: QuerySetChange[] = [{ id: 4, tables: [
      { table: "game_log2", events: [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5, 6, 7, 8])], fixed: false },
      { table: "player", inserts: [new Uint8Array(70).fill(3)], deletes: [new Uint8Array(66).fill(2)], fixed: false },
    ] }];
    const p = payload(
      reducerResult(17, 1_733_000_000_123_456, new Uint8Array([9, 9]), sets),
      transactionUpdate([{ id: 5, tables: [{ table: "planet", inserts: [planetRow(3, null, 10)] }] }]),
    );
    const [r] = roundTrip([p]);
    expect(r.encoded).toBe(true);
    expect(Buffer.from(r.out)).toEqual(Buffer.from(sdkBytes(p)));
  });

  it("passes messages it does not model through verbatim, inside and outside a frame", () => {
    const tail = otherMessage(1, new Uint8Array([0, 1, 2, 3, 250, 251]));
    const mixed = payload(transactionUpdate([{ id: 1, tables: [{ table: "planet", inserts: [planetRow(5, 1, 1)] }] }]), tail);
    const gz = new Uint8Array([2, ...gzipSync(Buffer.from(sdkBytes(mixed)))]);
    const garbage = new Uint8Array([0, 4, 1, 2]);
    const out = roundTrip([mixed, gz, garbage]);
    expect(Buffer.from(out[0].out)).toEqual(Buffer.from(sdkBytes(mixed)));
    // A gzip payload, and one that does not parse, go through as SpacetimeDB sent them.
    expect(out[1].encoded).toBe(false);
    expect(Buffer.from(out[1].verbatim!)).toEqual(Buffer.from(gz));
    expect(out[2].encoded).toBe(false);
    expect(Buffer.from(out[2].verbatim!)).toEqual(Buffer.from(garbage));
  });

  it("stays exact when the mirror is cleared on every frame", () => {
    const payloads = Array.from({ length: 30 }, (_, i) => payload(transactionUpdate([{ id: 1, tables: [
      { table: "planet", inserts: [planetRow(i % 5, 1, 1000 + i)], deletes: i >= 5 ? [planetRow(i % 5, 1, 1000 + i - 5)] : [] },
    ] }])));
    roundTrip(payloads, { maxMirrorRows: 1 }).forEach((r, i) => {
      expect(Buffer.from(r.out)).toEqual(Buffer.from(sdkBytes(payloads[i])));
    });
  });

  it("sends a frame verbatim when it does not parse back to the same bytes", () => {
    // A transaction whose insert list says zero offsets but carries three bytes of rows.
    const le32 = (v: number) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    const name = [..."planet"].map((c) => c.charCodeAt(0));
    const p = new Uint8Array([
      0, 4, ...le32(1), ...le32(1), ...le32(1), ...le32(name.length), ...name, ...le32(1),
      0, 1, ...le32(0), ...le32(3), 1, 2, 3, 0, 0, 0, ...le32(0),
    ]);
    const [r] = roundTrip([p]);
    expect(r.encoded).toBe(false);
    expect(Buffer.from(r.verbatim!)).toEqual(Buffer.from(p));
  });

  it("stops encoding a socket whose parsed frames do not rebuild to the original bytes", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // Stands in for a protocol change the parser accepts but cannot write back exactly.
    class Drifting extends WireEncoder {
      protected override rebuild(msgs: WireMessage[]) {
        const b = super.rebuild(msgs);
        return new Uint8Array([...b, 0]);
      }
    }
    const enc = new Drifting();
    const dec = new WireDecoder();
    const p = payload(transactionUpdate([{ id: 1, tables: [{ table: "planet", inserts: [planetRow(1, 1, 5)] }] }]));
    for (let i = 0; i < 3; i++) {
      const d = dec.decode(enc.encode(p));
      expect(d.encoded).toBe(false);
      if (!d.encoded) expect(Buffer.from(d.payload)).toEqual(Buffer.from(p));
    }
    expect(enc.isDisabled).toBe(true);
    expect(enc.mirrorRows).toBe(0);
  });

  it("checks a table it meets for the first time, even after the first frames", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // Only frames with the "late" table rebuild wrongly.
    class LateDrift extends WireEncoder {
      protected override rebuild(msgs: WireMessage[]) {
        const b = super.rebuild(msgs);
        const late = msgs.some((m) => m.kind === "tx" && m.sets.some((q) => q.tables.some((t) => t.name === "late")));
        return late ? b.subarray(1) : b;
      }
    }
    const enc = new LateDrift();
    const dec = new WireDecoder();
    for (let i = 0; i < 40; i++) {
      const p = payload(transactionUpdate([{ id: 1, tables: [{ table: "planet", inserts: [planetRow(i, 1, i)] }] }]));
      expect(dec.decode(enc.encode(p)).encoded).toBe(true);
    }
    const late = payload(transactionUpdate([{ id: 1, tables: [{ table: "late", inserts: [planetRow(1, 1, 1)] }] }]));
    expect(dec.decode(enc.encode(late)).encoded).toBe(false);
    expect(enc.isDisabled).toBe(true);
  });

  it("reads a shared mirror limit on every frame", () => {
    let limit = 1 << 30;
    const enc = new WireEncoder({ maxMirrorBytes: () => limit });
    const dec = new WireDecoder();
    for (let i = 0; i < 20; i++) {
      dec.decode(enc.encode(payload(transactionUpdate([{ id: 1, tables: [{ table: "planet", inserts: [planetRow(i, 1, i)] }] }]))));
    }
    expect(enc.mirrorRows).toBe(20);
    limit = enc.mirrorBytes / 2;
    const f = enc.encode(payload(transactionUpdate([{ id: 1, tables: [{ table: "planet", inserts: [planetRow(99, 1, 1)] }] }])));
    expect(enc.mirrorRows).toBe(1);
    expect(dec.decode(f).encoded).toBe(true);
    expect(dec.mirrorRows).toBe(1);
  });

  it("preserves UTF-8 table names including a leading BOM", () => {
    const p = payload(transactionUpdate([{ id: 1, tables: [{
      table: "\ufeffplan\u00e8te", inserts: [planetRow(1, null, 100)],
    }] }]));
    const [r] = roundTrip([p]);
    expect(r.encoded).toBe(true);
    expect(Buffer.from(r.out)).toEqual(Buffer.from(sdkBytes(p)));
  });

  it("passes invalid UTF-8 table names through without poisoning later frames", () => {
    const valid = payload(transactionUpdate([{ id: 1, tables: [{
      table: "planet", inserts: [planetRow(1, null, 100)],
    }] }]));
    const invalid = valid.slice();
    const nameAt = Buffer.from(valid).indexOf("planet");
    invalid[nameAt] = 0xff;
    const results = roundTrip([valid, invalid, valid]);
    expect(results[1].encoded).toBe(false);
    expect(Buffer.from(results[1].verbatim!)).toEqual(Buffer.from(invalid));
    expect(Buffer.from(results[2].out)).toEqual(Buffer.from(sdkBytes(valid)));
  });

  it("tells the decoder about a mirror reset made by a frame that went out verbatim", () => {
    let limit = Infinity;
    const enc = new WireEncoder({ maxMirrorBytes: () => limit });
    const dec = new WireDecoder();
    const rows = (from: number) => payload(transactionUpdate([{ id: 1, tables: [
      { table: "planet", inserts: [0, 1, 2].map((i) => planetRow(from + i, 1, 100)) },
    ] }]));
    dec.decode(enc.encode(rows(0)));
    expect(dec.mirrorRows).toBe(3);
    // The next frame clears the mirror, then fails to encode and goes out verbatim.
    limit = 0;
    const spy = vi.spyOn(enc as unknown as { encodeBody: () => Uint8Array }, "encodeBody")
      .mockImplementationOnce(() => { throw new Error("encode failed"); });
    expect(dec.decode(enc.encode(rows(10))).encoded).toBe(false);
    spy.mockRestore();
    expect(enc.mirrorRows).toBe(0);
    limit = Infinity;
    const third = rows(20);
    const d = dec.decode(enc.encode(third));
    expect(d.encoded && Buffer.from(d.data)).toEqual(Buffer.from(sdkBytes(third)));
    expect(dec.mirrorRows).toBe(3);
  });

  it("counts the mirror's size and clears it on both ends past the byte budget", () => {
    const rows = (from: number) => [0, 1, 2].map((i) => planetRow(from + i, 1, 100));
    const insert = (r: Uint8Array[]) => payload(transactionUpdate([{ id: 1, tables: [{ table: "planet", inserts: r }] }]));
    const remove = (r: Uint8Array[]) => payload(transactionUpdate([{ id: 1, tables: [{ table: "planet", deletes: r }] }]));

    const counted = new WireEncoder();
    counted.encode(insert(rows(0)));
    const three = counted.mirrorBytes;
    expect(three).toBeGreaterThan(3 * rows(0)[0].length);
    counted.encode(remove(rows(0)));
    expect(counted.mirrorBytes).toBe(0);

    const enc = new WireEncoder({ maxMirrorBytes: three - 1 });
    const dec = new WireDecoder();
    dec.decode(enc.encode(insert(rows(100).slice(0, 1))));
    const oversized = insert(rows(0));
    const fallback = dec.decode(enc.encode(oversized));
    expect(!fallback.encoded && Buffer.from(fallback.payload)).toEqual(Buffer.from(oversized));
    expect(enc.mirrorBytes).toBe(0);
    expect(dec.mirrorRows).toBe(1);
    const next = insert(rows(10).slice(0, 1));
    const d = dec.decode(enc.encode(next));
    expect(d.encoded && Buffer.from(d.data)).toEqual(Buffer.from(sdkBytes(next)));
    expect(enc.mirrorRows).toBe(1);
    expect(dec.mirrorRows).toBe(1);

    // A first frame that exceeds the budget must also roll back its new table name.
    const freshEnc = new WireEncoder({ maxMirrorBytes: three - 1 });
    const freshDec = new WireDecoder();
    expect(freshDec.decode(freshEnc.encode(oversized)).encoded).toBe(false);
    const fresh = freshDec.decode(freshEnc.encode(next));
    expect(fresh.encoded && Buffer.from(fresh.data)).toEqual(Buffer.from(sdkBytes(next)));
  });

  it("reclaims an idle mirror immediately and resets the decoder before reusing rows", () => {
    let limit = 4096;
    const enc = new WireEncoder({ maxMirrorBytes: () => limit });
    const dec = new WireDecoder();
    const insert = (ids: number[]) => payload(transactionUpdate([{ id: 1, tables: [{
      table: "swarm", inserts: ids.map((id) => swarmRow(id, 1, 2, 3, 4)),
    }] }]));
    dec.decode(enc.encode(insert(Array.from({ length: 15 }, (_, i) => i))));
    expect(enc.mirrorBytes).toBe(4080);
    limit = 2048;
    expect(enc.enforceMirrorLimit()).toBe(true);
    expect(enc.mirrorBytes).toBe(0);
    expect(enc.enforceMirrorLimit()).toBe(false);
    const next = insert([0]);
    const d = dec.decode(enc.encode(next));
    expect(d.encoded && Buffer.from(d.data)).toEqual(Buffer.from(sdkBytes(next)));
    expect(enc.mirrorRows).toBe(1);
    expect(dec.mirrorRows).toBe(1);
  });

  it("refuses a corrupted frame instead of handing on wrong bytes", () => {
    const p = payload(transactionUpdate([{ id: 1, tables: [{ table: "planet", inserts: [planetRow(1, 1, 5)] }] }]));
    const frame = new WireEncoder().encode(p);
    for (let i = 6; i < frame.length; i++) {
      const bad = frame.slice();
      bad[i] ^= 0x10;
      expect(() => new WireDecoder().decode(bad), `byte ${i}`).toThrow(WireCodecError);
    }
  });

  it("matches zlib's CRC-32", async () => {
    const { crc32: zlibCrc } = await import("zlib");
    const data = new Uint8Array(Array.from({ length: 5000 }, (_, i) => (i * 31 + 7) & 255));
    expect(crc32(data)).toBe(zlibCrc(data));
  });

  it("round-trips a long random fight byte for byte", () => {
    // A seeded random walk over launches, merges, arrivals and planet changes in three
    // overlapping query sets, the shape the real stream has.
    let seed = 99;
    const rand = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed / 4294967296; };
    const planets = new Map<number, Uint8Array>();
    const swarms = new Map<number, Uint8Array>();
    let nextSwarm = 1;
    const payloads: Uint8Array[] = [];
    for (let f = 0; f < 400; f++) {
      const sets: QuerySetChange[] = [];
      const ins: Uint8Array[] = [], del: Uint8Array[] = [], pIns: Uint8Array[] = [], pDel: Uint8Array[] = [];
      const n = Math.floor(rand() * 40);
      for (let k = 0; k < n; k++) {
        if (rand() < 0.5 || swarms.size === 0) {
          const row = swarmRow(nextSwarm, Math.floor(rand() * 4), Math.floor(rand() * 200), Math.floor(rand() * 9000), 1000 * f);
          swarms.set(nextSwarm++, row);
          ins.push(row);
        } else {
          const [id, row] = [...swarms][Math.floor(rand() * swarms.size)];
          swarms.delete(id);
          del.push(row);
        }
      }
      for (let k = 0; k < 5; k++) {
        const id = Math.floor(rand() * 60);
        if (pIns.some((r) => r[0] === id)) continue;
        const row = planetRow(id, rand() < 0.2 ? null : Math.floor(rand() * 4), Math.floor(rand() * 20000));
        const old = planets.get(id);
        if (old) pDel.push(old);
        planets.set(id, row);
        pIns.push(row);
      }
      for (const id of [1, 2, 3]) {
        if (rand() < 0.3) continue;
        sets.push({ id, tables: [{ table: "swarm", inserts: ins, deletes: del }, { table: "planet", inserts: pIns, deletes: pDel }] });
      }
      payloads.push(payload(transactionUpdate(sets)));
    }
    const out = roundTrip(payloads);
    // Exactness only: the rows here are random, unlike a real bulk send, whose swarms share
    // owner, target and times. What the codec saves is measured on recorded traffic.
    out.forEach((r, i) => expect(Buffer.from(r.out), `frame ${i}`).toEqual(Buffer.from(sdkBytes(payloads[i]))));
  });
});
