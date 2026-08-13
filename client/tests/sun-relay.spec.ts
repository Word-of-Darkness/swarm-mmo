import { test } from "./helpers/base-test";
import { enterGame, querySql, execSql, callAsPlayer } from "./helpers/test-utils";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SQL rows are dynamically shaped
const col = (row: any, i: number) => (Array.isArray(row) ? row[i] : row);

test("scratch: capture a sun quickly", async ({ page }) => {
  test.setTimeout(180000);
  await enterGame(page, { freshIdentity: true });
  const hex = await page.evaluate(() => (window as unknown as { __testIdentity?: string }).__testIdentity ?? "");
  console.log("IDENTITY", hex);

  const home = await querySql(
    `SELECT planet_id, position_x, position_y, galaxy_id FROM planet WHERE owner_key = x'${hex}'`,
  );
  console.log("HOME", JSON.stringify(home));
  const planetId = String(col(home[0], 0));
  const hx = Number(col(home[0], 1));
  const hy = Number(col(home[0], 2));
  const galaxyId = String(col(home[0], 3));

  const suns = await querySql(`SELECT sun_id, position_x, position_y, probe_count FROM sun WHERE galaxy_id = ${galaxyId}`);
  const near = suns
    .map((r) => ({ id: String(col(r, 0)), x: Number(col(r, 1)), y: Number(col(r, 2)), probes: Number(col(r, 3)) }))
    .sort((a, b) => Math.hypot(a.x - hx, a.y - hy) - Math.hypot(b.x - hx, b.y - hy));
  console.log("NEAREST SUNS", JSON.stringify(near.slice(0, 3)), "dist", Math.hypot(near[0].x - hx, near[0].y - hy));

  const bh = await querySql(`SELECT galaxy_id, position_x, position_y, probe_count FROM black_hole WHERE galaxy_id = ${galaxyId}`);
  console.log("BLACK HOLE", JSON.stringify(bh));

  const a = near[0];
  const b = near[1];
  console.log("move sun b:", await execSql(`UPDATE sun SET position_x = ${a.x + 3}, position_y = ${a.y} WHERE sun_id = ${b.id}`));
  console.log("move bh:", await execSql(`UPDATE black_hole SET position_x = ${a.x}, position_y = ${a.y + 3} WHERE galaxy_id = ${galaxyId}`));
  console.log("empty sun a:", await execSql(`UPDATE sun SET probe_count = 0 WHERE sun_id = ${a.id}`));
  console.log("move planet:", await execSql(`UPDATE planet SET position_x = ${a.x + 1}, position_y = ${a.y}, probe_count = 500 WHERE planet_id = ${planetId}`));

  const started = Date.now();
  console.log("launch:", JSON.stringify(await callAsPlayer(page, "launch_swarm_at_sun", [Number(a.id), 200])));
  console.log("launch2:", JSON.stringify(await callAsPlayer(page, "launch_swarm_at_sun", [Number(planetId), Number(a.id), 200])));

  for (let i = 0; i < 60; i++) {
    const row = await querySql(`SELECT sun_id, owner_key, probe_count FROM sun WHERE sun_id = ${a.id}`);
    const owner = String(col(row[0], 1));
    if (owner.includes(hex)) {
      console.log("CAPTURED after ms", Date.now() - started, JSON.stringify(row));
      break;
    }
    if (i % 5 === 0) console.log("waiting", i, JSON.stringify(row));
    await new Promise((r) => setTimeout(r, 1000));
  }
});
