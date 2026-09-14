import { test, expect } from "./helpers/base-test";
import { enterGame, resetModuleState, querySql, callAsPlayer, spawnMeteorite } from "./helpers/test-utils";
import { col, identityOf } from "./helpers/db";
import { freeCellNear } from "./helpers/tech";

/**
 * The world-wide invariant every placement path is supposed to keep: a planet, a sun, a
 * base, a comet and a black hole never share a cell. `cell_occupied` is the single answer
 * every placement path (galaxy generation, the starter cluster, comet spawning, galaxy
 * centre selection, base raising) is supposed to consult; this spec is the check that they
 * actually agree with each other in a live world, not just that each one is internally
 * consistent.
 *
 * `z`-prefixed and resets the module: the suite shares one never-reset world and several
 * specs deliberately teleport bodies onto each other by raw SQL to set up a scenario
 * (`meteorites.spec.ts`, `z-launch-matrix.spec.ts`, `helpers/tech.ts`'s own park helpers).
 * Asserting this invariant against that residue would fail on purpose-built collisions that
 * have nothing to do with placement. A freshly reset world only ever holds what the server
 * itself placed.
 *
 * `suns.spec.ts`'s "no planet shares a sun's exact cell" is the planet/sun special case of
 * this; this is the general form across all five body kinds, including the two gaps that
 * motivated it (the starter cluster, and a comet forced in before a galaxy is ready).
 */

test.describe.serial("Placement invariant: no two bodies share a cell", () => {
  test.beforeAll(async () => {
    await resetModuleState();
  });

  test("a freshly generated world, several starter clusters, forced comets and a raised base all keep to their own cells", async ({ browser }) => {
    // Several players, so `establish_home`'s starter cluster runs more than once and against
    // whatever the first players' clusters already placed.
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const ctx3 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();
    const page3 = await ctx3.newPage();
    await enterGame(page1, { freshIdentity: true });
    await enterGame(page2, { freshIdentity: true });
    await enterGame(page3, { freshIdentity: true });

    const identity1 = await identityOf(page1);
    const homePlanets = await querySql(
      `SELECT position_x, position_y, galaxy_id FROM planet WHERE owner_key = x'${identity1}'`,
    );
    expect(homePlanets.length, "player 1 has no planets after joining").toBeGreaterThan(0);
    const home = homePlanets[0];
    const hx = Number(col(home, "position_x", 0));
    const hy = Number(col(home, "position_y", 1));
    const galaxyId = Number(col(home, "galaxy_id", 2));

    // Force a few comets into the same galaxy, exercising the path that can otherwise land
    // a comet in a band generation has not walked yet.
    for (let i = 0; i < 3; i++) {
      expect(await spawnMeteorite(galaxyId), `spawn_meteorite ${i} failed`).toBe(true);
    }

    // Raise a base near the home planet, exercising the raise-time guard directly.
    const baseX = await freeCellNear(hx, hy);
    expect(await callAsPlayer(page1, "raise_base", [baseX, hy])).toBe("");

    await ctx1.close();
    await ctx2.close();
    await ctx3.close();

    // Pull every body's cell and intersect client-side. Not a SQL join: a two-column
    // positional join across five tables is not a shape this suite has ever exercised, and
    // a query SpacetimeDB rejects comes back as `[]` from `querySql`, which reads exactly
    // like "no collisions" and would pass vacuously.
    const planets = await querySql("SELECT position_x, position_y FROM planet");
    const suns = await querySql("SELECT position_x, position_y FROM sun2");
    const bases = await querySql("SELECT position_x, position_y FROM base");
    const comets = await querySql("SELECT position_x, position_y FROM meteorite2");
    const blackHoles = await querySql("SELECT position_x, position_y FROM black_hole");

    expect(planets.length, "no planets after several joins").toBeGreaterThan(0);
    expect(bases.length, "the raised base is missing").toBeGreaterThan(0);
    expect(comets.length, "the forced comets are missing").toBeGreaterThan(0);
    expect(blackHoles.length, "no black holes in a generated world").toBeGreaterThan(0);

    type Cell = { x: number; y: number };
    const cellsOf = (rows: unknown[]): Cell[] =>
      rows.map((r) => ({ x: Number(col(r, "position_x", 0)), y: Number(col(r, "position_y", 1)) }));

    const groups: Record<string, Cell[]> = {
      planet: cellsOf(planets),
      sun: cellsOf(suns),
      base: cellsOf(bases),
      comet: cellsOf(comets),
      black_hole: cellsOf(blackHoles),
    };

    // Every cell, tagged by which body kind(s) hold it.
    const holders = new Map<string, string[]>();
    for (const [kind, cells] of Object.entries(groups)) {
      for (const { x, y } of cells) {
        const key = `${x},${y}`;
        const list = holders.get(key);
        if (list) list.push(kind);
        else holders.set(key, [kind]);
      }
    }

    const collisions = [...holders.entries()].filter(([, kinds]) => kinds.length > 1);
    expect(collisions, `cells holding more than one body: ${JSON.stringify(collisions)}`).toEqual([]);
  });

  test("raising a base is refused wherever the world already put something", async ({ page }) => {
    await enterGame(page, { freshIdentity: true });
    const [sun] = await querySql("SELECT position_x, position_y FROM sun2 LIMIT 1");
    const [galaxy] = await querySql("SELECT center_x, center_y FROM galaxy LIMIT 1");
    const [planet] = await querySql("SELECT position_x, position_y FROM planet LIMIT 1");
    const [comet] = await querySql("SELECT position_x, position_y FROM meteorite2 LIMIT 1");

    for (const [label, row, xName, yName] of [
      ["sun", sun, "position_x", "position_y"],
      ["black hole", galaxy, "center_x", "center_y"],
      ["planet", planet, "position_x", "position_y"],
      ["comet", comet, "position_x", "position_y"],
    ] as const) {
      if (!row) continue; // this run happened not to have one of these; the others still assert
      const x = Number(col(row, xName, 0));
      const y = Number(col(row, yName, 1));
      const err = await callAsPlayer(page, "raise_base", [x, y]);
      expect(err, `raising on a ${label}'s cell should be refused`).toContain("already on that cell");
    }
  });
});
