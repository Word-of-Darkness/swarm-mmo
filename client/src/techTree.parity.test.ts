// Pins the client's copy of the tech tree against the server's.
//
// The tree's edges are structure rather than a balance scalar, so `balance.json` cannot hold
// them and they exist twice: `tech_prerequisites` in server/spacetimedb/src/lib.rs and
// techTree.ts here. shared/fixtures/tech-tree.json is generated from the server's copy by
// `tech_tree_fixture_is_current`, so grafting a branch on one side fails this suite until
// the other follows.
import { readFileSync } from "fs";
import { describe, it, expect } from "vitest";
import { TECH_BRANCHES, techPrerequisites, unmetPrerequisite } from "./techTree";

interface TreeRow {
  type: number;
  name: string;
  requires: { type: number; level: number }[];
}

const rows: TreeRow[] = JSON.parse(
  readFileSync(new URL("../../shared/fixtures/tech-tree.json", import.meta.url), "utf-8")
);

describe("tech tree parity with the server", () => {
  it("requires exactly what the server requires, for every upgrade", () => {
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(techPrerequisites(row.type), `prerequisites for ${row.name}`).toEqual(row.requires);
    }
  });

  it("groups every upgrade into exactly one branch", () => {
    // A tech missing from the branch table would simply not be drawn, which is a worse
    // failure than a wrong one: the panel would look complete.
    const grouped = TECH_BRANCHES.flatMap((b) => b.types).sort((a, b) => a - b);
    expect(grouped).toEqual(rows.map((r) => r.type).sort((a, b) => a - b));
    expect(new Set(grouped).size, "an upgrade appears in two branches").toBe(grouped.length);
  });

  it("never blocks an upgrade the player already has levels in", () => {
    // The rule that makes the tree safe to ship over live accounts, mirrored from
    // `unmet_tech_prerequisite`. Asserted at zero levels of everything, which is the state
    // that would block every gated tech if the level check were dropped.
    for (const row of rows) {
      expect(unmetPrerequisite(row.type, 1, () => 0), `${row.name} at level 1`).toBeNull();
      const expected = row.requires.length > 0 ? row.requires[0] : null;
      expect(unmetPrerequisite(row.type, 0, () => 0), `${row.name} at level 0`).toEqual(expected);
    }
  });
});
