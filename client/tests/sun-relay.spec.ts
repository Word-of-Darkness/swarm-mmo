import { test } from "./helpers/base-test";
import { querySql } from "./helpers/test-utils";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SQL rows are dynamically shaped
const col = (row: any, i: number) => (Array.isArray(row) ? row[i] : row);

test("scratch: geometry", async () => {
  // Shielded, so the geometry printed here is the galaxy a player is actually in and not
  // the open galaxy the world keeps as an attack target.
  const gal = await querySql(
    "SELECT galaxy_id, center_x, center_y FROM galaxy WHERE cross_loss_pct = 100",
  );
  console.log("GALAXIES", JSON.stringify(gal));
  const gid = String(col(gal[0], 0));
  const cx = Number(col(gal[0], 1));
  const cy = Number(col(gal[0], 2));

  const suns = (await querySql(`SELECT sun_id, position_x, position_y FROM sun2 WHERE galaxy_id = ${gid}`)).map(
    (r) => ({ id: String(col(r, 0)), x: Number(col(r, 1)), y: Number(col(r, 2)) }),
  );
  const byCentre = [...suns].sort(
    (a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy),
  );
  console.log(
    "CLOSEST TO CENTRE",
    JSON.stringify(byCentre.slice(0, 5).map((s) => ({ ...s, d: Math.round(Math.hypot(s.x - cx, s.y - cy)) }))),
  );

  // The pair that needs the least zoom-out to sit on one 1280x720 screen together.
  let best: { a: typeof suns[0]; b: typeof suns[0]; zoom: number } | null = null;
  for (let i = 0; i < suns.length; i++) {
    for (let j = 0; j < suns.length; j++) {
      if (i === j) continue;
      const dx = Math.abs(suns[i].x - suns[j].x);
      const dy = Math.abs(suns[i].y - suns[j].y);
      // A is at the screen centre, so B has to fit within half the viewport.
      const zoom = Math.min(520 / (dx * 120 || 1), 260 / (dy * 120 || 1));
      if (!best || zoom > best.zoom) best = { a: suns[i], b: suns[j], zoom };
    }
  }
  console.log("BEST PAIR", JSON.stringify(best));
  // And the same for a sun paired with the black hole at the galaxy centre.
  const bhFit = byCentre
    .slice(0, 5)
    .map((s) => ({
      s,
      zoom: Math.min(520 / (Math.abs(s.x - cx) * 120 || 1), 260 / (Math.abs(s.y - cy) * 120 || 1)),
    }));
  console.log("BH FIT", JSON.stringify(bhFit));
});
