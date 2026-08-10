// Captures the rendered HTML of every server-rendered page to a directory, so a
// refactor of the SSR layer can be checked by diffing before against after.
//
// The leaderboard is skipped: it queries SpacetimeDB over the network and its body
// changes with the live standings, so it is not byte-comparable across runs.
//
// Usage:  npx tsx scripts/snapshot-ssr.mjs <out-dir>
import express from "express";
import { mkdirSync, writeFileSync } from "fs";
import { join, resolve } from "path";

import { createLandingRouter } from "../src/ssr/landing.ts";
import { createWikiRouter, WIKI_PATHS } from "../src/ssr/wiki.ts";
import { render404 } from "../src/ssr/pages/NotFound.tsx";
import { LOCALES, mountPrefix } from "../src/ssr/i18n/locales.ts";

const outDir = resolve(process.argv[2] ?? "ssr-snapshot");

const app = express();
for (const locale of LOCALES) {
  app.use(mountPrefix(locale), createLandingRouter(locale));
  app.use(mountPrefix(locale), createWikiRouter(locale));
}
app.use((_req, res) => {
  res.status(404).type("html").send(render404());
});

const server = app.listen(0);
await new Promise((r) => server.once("listening", r));
const { port } = server.address();

// "/" and every wiki page, plus a referral variant (the one query the landing page
// varies on) and an unknown path for the 404.
const paths = ["/", ...WIKI_PATHS, "/?ref=K7QMX2", "/no-such-page",
  ...LOCALES.filter((l) => l !== "en").flatMap((l) => [`/${l}/`, ...WIKI_PATHS.map((w) => `/${l}${w}`)]),
];

mkdirSync(outDir, { recursive: true });
for (const p of paths) {
  const html = await (await fetch(`http://127.0.0.1:${port}${p}`)).text();
  const name = p === "/" ? "root" : p.replace(/^\//, "").replace(/[/?=]/g, "_");
  writeFileSync(join(outDir, `${name}.html`), html);
}
server.close();
console.log(`wrote ${paths.length} pages to ${outDir}`);
