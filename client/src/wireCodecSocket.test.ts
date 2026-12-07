import { afterEach, describe, expect, it, vi } from "vitest";
import { gzipSync } from "zlib";
import { WireCodecAdapter } from "./wireCodecSocket";
import { SPACETIMEDB_V3_PROTOCOL, WIRE_CODEC_PROTOCOL, WireEncoder } from "./wireCodec";
import { otherMessage, payload, planetRow, transactionUpdate } from "./wireCodecTestData";
import { DbConnection } from "./generated";

afterEach(() => vi.restoreAllMocks());

function socket(protocol: string, report: (e: unknown) => void = () => {}) {
  const ws = {
    protocol,
    readyState: 1,
    onopen: null as (() => void) | null,
    onclose: null as ((ev: CloseEvent) => void) | null,
    onmessage: null as ((ev: MessageEvent<ArrayBuffer | string>) => void) | null,
    close: vi.fn(),
    send: vi.fn(),
  };
  ws.close.mockImplementation(() => { ws.readyState = 3; ws.onclose?.({} as CloseEvent); });
  const adapter = new WireCodecAdapter(ws as unknown as WebSocket, report);
  const encoder = new WireEncoder();
  const receive = (p: Uint8Array) => {
    const frame = protocol === WIRE_CODEC_PROTOCOL ? encoder.encode(p) : p;
    ws.onmessage!({ data: frame.slice().buffer } as MessageEvent<ArrayBuffer>);
  };
  const receiveRaw = (frame: Uint8Array) => ws.onmessage!({ data: frame.slice().buffer } as MessageEvent<ArrayBuffer>);
  return { ws, adapter, receive, receiveRaw };
}

describe.each([SPACETIMEDB_V3_PROTOCOL, WIRE_CODEC_PROTOCOL])("socket adapter (%s)", (protocol) => {
  it("keeps delivering frames after a callback throws, as the SDK's own adapter does", async () => {
    const report = vi.fn();
    const { ws, adapter, receive } = socket(protocol, report);
    const handler = vi.fn(() => { throw new Error("row callback failed"); });
    adapter.onmessage = handler;
    const p = payload(otherMessage(1, new Uint8Array([5])));
    receive(p);
    receive(p);
    receive(new Uint8Array([2, ...gzipSync(p.subarray(1))]));
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(3));
    expect(report).toHaveBeenCalledTimes(3);
    expect(ws.close).not.toHaveBeenCalled();
  });

  it("leaves the real SDK connected when a row callback throws", async () => {
    const report = vi.fn();
    const { ws, adapter, receive } = socket(protocol, report);
    const disconnected = vi.fn();
    const conn = DbConnection.builder().withUri("ws://127.0.0.1:1").withDatabaseName("test")
      .withWSFn(async () => adapter).onDisconnect(disconnected).build();
    await vi.waitFor(() => expect(ws.onopen).toBeTypeOf("function"));
    ws.onopen!();
    conn.db.planet.onInsert((_ctx, row) => {
      if (row.planetId === 1n) throw new Error("row callback failed");
    });
    const tx = (id: number) => {
      const base = planetRow(id, null, 100);
      // Complete the current generated Planet schema: galaxy_id, owner_key, probe_count_hi.
      const row = new Uint8Array(base.length + 8 + 32 + 4);
      row.set(base);
      return transactionUpdate([{ id: 1, tables: [{ table: "planet", inserts: [row] }] }]);
    };
    receive(payload(tx(1), tx(2)));
    receive(payload(tx(3)));
    await vi.waitFor(() => expect([...conn.db.planet.iter()].map((p) => p.planetId)).toContain(3n));
    expect(report).toHaveBeenCalledTimes(1);
    expect(ws.close).not.toHaveBeenCalled();
    expect(disconnected).not.toHaveBeenCalled();
    expect(conn.isActive).toBe(true);
  });

  it("keeps asynchronous gzip and following plain frames in order", async () => {
    const { ws, adapter, receive } = socket(protocol);
    const received: number[][] = [];
    adapter.onmessage = ({ data }) => { received.push([...data]); };
    const first = otherMessage(1, new Uint8Array([7]));
    const second = otherMessage(2, new Uint8Array([8]));
    receive(new Uint8Array([2, ...gzipSync(first)]));
    receive(payload(second));
    await vi.waitFor(() => expect(received).toEqual([[...first], [...second]]));
    expect(ws.close).not.toHaveBeenCalled();
  });

  it("closes on a frame that fails to inflate", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { ws, adapter, receive } = socket(protocol);
    const handler = vi.fn();
    adapter.onmessage = handler;
    // Not a gzip stream.
    receive(new Uint8Array([2, 1, 2, 3]));
    receive(payload(otherMessage(1, new Uint8Array([5]))));
    await vi.waitFor(() => expect(ws.close).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 10));
    expect(handler).not.toHaveBeenCalled();
  });

  it("delivers frames that arrived before a failing one, then closes", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { ws, adapter, receive, receiveRaw } = socket(protocol);
    const received: number[][] = [];
    adapter.onmessage = ({ data }) => { received.push([...data]); };
    const first = otherMessage(1, new Uint8Array([7]));
    // Still inflating when the next frame fails synchronously.
    receive(new Uint8Array([2, ...gzipSync(first)]));
    receiveRaw(new Uint8Array([9, 9, 9]));
    receive(payload(otherMessage(2, new Uint8Array([8]))));
    await vi.waitFor(() => expect(ws.close).toHaveBeenCalledTimes(1));
    expect(received).toEqual([[...first]]);
  });

  it("skips text frames instead of failing the socket", async () => {
    const { ws, adapter, receive } = socket(protocol);
    const received: number[][] = [];
    adapter.onmessage = ({ data }) => { received.push([...data]); };
    ws.onmessage!({ data: "hello" } as MessageEvent<string>);
    const m = otherMessage(1, new Uint8Array([5]));
    receive(payload(m));
    await vi.waitFor(() => expect(received).toEqual([[...m]]));
    expect(ws.close).not.toHaveBeenCalled();
  });
});
