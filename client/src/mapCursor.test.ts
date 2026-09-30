import { describe, expect, it, vi } from "vitest";
import { fmtFor, makeT } from "./i18n";
import {
  bearing,
  cycleOwn,
  describeBody,
  describeRadar,
  describeStep,
  describeWhereabouts,
  radar,
  stepCursor,
  whereabouts,
  type MapBody,
} from "./mapCursor";
import { EMPTY_CURSOR, enterMap, handleMapCursorKey, reconcileCursor, type CursorState, type MapCursorDeps } from "./mapCursorKeys";

const t = makeT("en");
const fmt = fmtFor("en");

function body(id: number, x: number, y: number, relation: MapBody["relation"] = "neutral", extra: Partial<MapBody> = {}): MapBody {
  return {
    kind: "planet",
    id: BigInt(id),
    x,
    y,
    ownerHex: relation === "neutral" ? null : relation === "self" ? "me" : `p${id}`,
    relation,
    level: 1,
    probes: 10,
    ...extra,
  };
}

// A small hand-made neighbourhood round (0, 0). Screen y grows downwards.
const home = body(1, 0, 0, "self");
const north = body(2, 1, -10, "enemy");
const east = body(3, 10, 0, "neutral");
const eastFar = body(4, 30, 1, "enemy");
const nearDiagonal = body(5, 6, 5, "self"); // closer than `east`, but well off the axis
const layout = [home, north, east, eastFar, nearDiagonal];

describe("bearing", () => {
  it("treats up on the screen, negative y, as north", () => {
    expect(bearing(0, -1)).toBe("n");
    expect(bearing(0, 1)).toBe("s");
    expect(bearing(1, 0)).toBe("e");
    expect(bearing(-1, 0)).toBe("w");
    expect(bearing(1, -1)).toBe("ne");
    expect(bearing(-1, 1)).toBe("sw");
  });
});

describe("stepCursor", () => {
  it("picks the body straight ahead over a closer one off to the side", () => {
    expect(stepCursor(home, "right", layout)?.id).toBe(3n);
  });

  it("never returns the body it starts from, or anything behind it", () => {
    expect(stepCursor(home, "up", layout)?.id).toBe(2n);
    expect(stepCursor(home, "left", layout)).toBeNull();
  });

  it("can be limited to one relation, for Shift and an arrow key", () => {
    expect(stepCursor(home, "right", layout, (b) => b.relation === "enemy")?.id).toBe(4n);
  });

  it("breaks exact ties on id, so the same press always lands on the same body", () => {
    const a = body(9, 5, 0);
    const b = body(8, 5, 0);
    expect(stepCursor(home, "right", [home, a, b])?.id).toBe(8n);
  });
});

describe("cycleOwn", () => {
  it("laps round your own bodies in a fixed order and wraps", () => {
    expect(cycleOwn(null, layout, 1)?.id).toBe(1n);
    expect(cycleOwn(home, layout, 1)?.id).toBe(5n);
    expect(cycleOwn(nearDiagonal, layout, 1)?.id).toBe(1n);
    expect(cycleOwn(home, layout, -1)?.id).toBe(5n);
  });
});

describe("radar", () => {
  it("counts bodies by compass sector and relation, nearest first", () => {
    const sectors = radar(home, layout, 60);
    expect(sectors.map((s) => s.dir)).toEqual(["n", "e", "se"]);
    const e = sectors.find((s) => s.dir === "e")!;
    expect(e.counts).toEqual({ self: 0, ally: 0, enemy: 1, neutral: 1 });
    expect(e.nearest).toBe(10);
    expect(describeRadar(t, sectors, 60)).toBe(
      "Within 60 cells. north: 1 enemy, nearest 10 cells. east: 1 enemy, 1 neutral, nearest 10 cells. south-east: 1 yours, nearest 8 cells.",
    );
  });

  it("leaves out what is past the radius", () => {
    expect(radar(home, layout, 12).some((s) => s.counts.enemy > 0 && s.dir === "e")).toBe(false);
  });
});

describe("whereabouts", () => {
  const galaxies = [{ galaxyId: 3n, centerX: 100, centerY: 0 }];

  it("gives the offset from the centre and the distance to the edge inside a galaxy", () => {
    const w = whereabouts({ x: 38, y: 0 }, galaxies, 256);
    expect(w).toEqual({ inside: true, galaxyId: 3n, fromCenter: 62, dir: "w", toEdge: 194 });
    expect(describeWhereabouts(t, w)).toBe("Galaxy 3, 62 cells west of its centre, 194 cells inside its edge");
  });

  it("points back to the nearest galaxy from deep space", () => {
    const w = whereabouts({ x: -200, y: 0 }, galaxies, 256);
    expect(w).toEqual({ inside: false, galaxyId: 3n, toEdge: 44, dir: "e" });
  });
});

describe("sentences", () => {
  it("reads a body with its owner, and a step with its direction and distance", () => {
    const vega = body(7, 10, -10, "enemy", { level: 12, probes: 340.7, name: "Vega", ownerName: "Alice" });
    expect(describeBody(t, fmt, vega)).toBe("enemy planet Vega, level 12, 340 probes, owner Alice");
    expect(describeStep(t, fmt, home, vega)).toBe("north-east, 14 cells: enemy planet Vega, level 12, 340 probes, owner Alice");
  });

  it("uses the unit of the body's rung", () => {
    const sun = body(1, 0, 0, "self", { kind: "sun", probes: 1 });
    expect(describeBody(t, fmt, sun)).toBe("your sun, 1 super-probe");
  });
});

function deps(over: Partial<MapCursorDeps> = {}): MapCursorDeps & { said: string[] } {
  const said: string[] = [];
  return {
    t,
    fmt,
    now: 0,
    announce: (text) => said.push(text),
    bodies: layout,
    galaxies: [],
    incoming: [],
    viewCenter: { x: 0, y: 0 },
    centerOn: vi.fn(),
    panToward: vi.fn(),
    goHome: vi.fn(),
    openRing: vi.fn(() => true),
    openSend: vi.fn(() => true),
    sendSelectionAt: vi.fn(() => false),
    openOwnerCard: vi.fn(),
    toggleSelected: vi.fn(() => 1),
    quote: vi.fn(() => ({ travelMs: 65_000, outOfRange: false })),
    said,
    ...over,
  };
}

const key = (k: string, shiftKey = false) => ({ key: k, shiftKey });

describe("handleMapCursorKey", () => {
  it("starts on the body nearest the view and follows the arrows, moving the camera", () => {
    const d = deps();
    let s = enterMap(EMPTY_CURSOR, d);
    expect(s.cursor?.id).toBe(1n);
    s = handleMapCursorKey(key("ArrowRight"), s, d).state;
    expect(s.cursor?.id).toBe(3n);
    expect(d.centerOn).toHaveBeenLastCalledWith(10, 0);
    expect(d.said.at(-1)).toBe("east, 10 cells: neutral planet, level 1, 10 probes");
  });

  it("says when a direction is empty and moves the view that way", () => {
    const d = deps();
    const s = enterMap(EMPTY_CURSOR, d);
    const r = handleMapCursorKey(key("ArrowLeft"), s, d);
    expect(r.state).toEqual(s);
    expect(d.panToward).toHaveBeenCalledWith("left");
    expect(d.said.at(-1)).toContain("Nothing loaded to the west");
  });

  it("marks a source with S, then opens the send dial from it on Enter", () => {
    const d = deps();
    let s = enterMap(EMPTY_CURSOR, d);
    s = handleMapCursorKey(key("s"), s, d).state;
    expect(s.mark?.id).toBe(1n);
    s = handleMapCursorKey(key("ArrowUp"), s, d).state;
    expect(d.said.at(-1)).toContain("A send takes 1:05");
    handleMapCursorKey(key("Enter"), s, d);
    expect(d.openSend).toHaveBeenCalledWith({ kind: "planet", id: 1n }, north);
  });

  it("refuses to mark a body that is not yours", () => {
    const d = deps();
    let s: CursorState = { ...EMPTY_CURSOR, cursor: { kind: "planet", id: 2n } };
    s = handleMapCursorKey(key("s"), s, d).state;
    expect(s.mark).toBeNull();
    expect(d.said.at(-1)).toBe("Only your planets and suns can send.");
  });

  it("opens the ring on your own body and the owner card on someone else's", () => {
    const d = deps();
    handleMapCursorKey(key("Enter"), { ...EMPTY_CURSOR, cursor: { kind: "planet", id: 1n } }, d);
    expect(d.openRing).toHaveBeenCalledWith(home);
    handleMapCursorKey(key("Enter"), { ...EMPTY_CURSOR, cursor: { kind: "planet", id: 2n } }, d);
    expect(d.openOwnerCard).toHaveBeenCalledWith("p2");
  });

  it("clears the mark on Escape before letting Escape reach the map", () => {
    const d = deps();
    const marked = { cursor: { kind: "planet" as const, id: 1n }, mark: { kind: "planet" as const, id: 1n } };
    const r = handleMapCursorKey(key("Escape"), marked, d);
    expect(r).toEqual({ handled: true, state: { ...marked, mark: null } });
    expect(handleMapCursorKey(key("Escape"), r.state, d).handled).toBe(false);
  });

  it("leaves keys it does not own to the map", () => {
    expect(handleMapCursorKey(key("b"), EMPTY_CURSOR, deps()).handled).toBe(false);
    expect(handleMapCursorKey(key("5"), EMPTY_CURSOR, deps()).handled).toBe(false);
  });

  it("lists incoming swarms soonest first, from the direction they come", () => {
    const d = deps({
      now: 0,
      incoming: [
        { sourceX: 0, sourceY: -50, targetX: 0, targetY: 0, probes: 40, arrivalMs: 90_000 },
        { sourceX: 50, sourceY: 0, targetX: 0, targetY: 0, probes: 20, arrivalMs: 30_000 },
      ],
    });
    handleMapCursorKey(key("i"), { ...EMPTY_CURSOR, cursor: { kind: "planet", id: 1n } }, d);
    expect(d.said.at(-1)).toBe(
      "2 hostile swarms incoming. 20 from the east, arriving in 0:30 at your planet, level 1, 10 probes. 40 from the north, arriving in 1:30 at your planet, level 1, 10 probes",
    );
  });
});

describe("reconcileCursor", () => {
  it("drops a marked source that has changed hands, and says so", () => {
    const lost = [{ ...home, relation: "enemy" as const, ownerHex: "x" }];
    const r = reconcileCursor({ cursor: null, mark: { kind: "planet", id: 1n } }, lost, t, fmt);
    expect(r.state.mark).toBeNull();
    expect(r.notice).toContain("no longer yours");
  });

  it("says when the body under the cursor changes hands, once", () => {
    const s = { cursor: { kind: "planet" as const, id: 2n }, mark: null, cursorRelation: "neutral" as const };
    const r = reconcileCursor(s, layout, t, fmt);
    expect(r.notice).toBe("Changed hands: enemy planet, level 1, 10 probes");
    expect(reconcileCursor(r.state, layout, t, fmt).notice).toBeNull();
  });

  it("keeps a cursor whose body is only out of view", () => {
    const s = { cursor: { kind: "planet" as const, id: 99n }, mark: null };
    expect(reconcileCursor(s, layout, t, fmt)).toEqual({ state: s, notice: null });
  });
});
