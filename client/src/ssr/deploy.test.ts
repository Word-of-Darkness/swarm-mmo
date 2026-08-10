import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

/**
 * How the server reaches production, guarded at the two places it can silently break.
 *
 * This used to walk the server's import graph and check every module against the
 * Dockerfile's COPY lines, because the image ran server.ts through tsx and therefore needed
 * the TypeScript sources, copied across one by one. Forgetting a line failed nowhere
 * locally — `tsc -b`, `vite build` and the whole suite passed, the image built, and the
 * container died at boot with ERR_MODULE_NOT_FOUND.
 *
 * The server is bundled now, so that whole failure mode is gone: the bundler resolves the
 * graph, an unresolvable import fails the build, and the image copies one file. What is left
 * to protect is the wiring itself — that the runtime stage ships the bundle and runs it with
 * plain node. Putting tsx back would work, which is exactly why nothing else would catch it.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT_ROOT = resolve(HERE, "../..");
const REPO_ROOT = resolve(CLIENT_ROOT, "..");
const DOCKERFILE = readFileSync(resolve(REPO_ROOT, "Dockerfile"), "utf-8");
const ENTRYPOINT = readFileSync(resolve(REPO_ROOT, "entrypoint.sh"), "utf-8");
const PACKAGE_JSON = JSON.parse(readFileSync(resolve(CLIENT_ROOT, "package.json"), "utf-8"));

/**
 * The Dockerfile's final stage. Only the last one counts: the client build stage copies the
 * whole directory (`COPY client/ .`), which would make any path look covered.
 */
function runtimeStage(): string {
  const stages = DOCKERFILE.split(/^FROM /m);
  return stages[stages.length - 1];
}

describe("the runtime image ships a bundled server", () => {
  it("copies the bundle to the path the entrypoint runs", () => {
    expect(runtimeStage()).toMatch(/COPY --from=client-build \S*dist-server\/server\.js \.\/server\.js/);
    expect(ENTRYPOINT).toMatch(/exec node .*server\.js/);
  });

  it("does not run a TypeScript transpiler in production", () => {
    // Both halves matter: tsx absent from the image, and the entrypoint not reaching for it.
    expect(runtimeStage()).not.toMatch(/tsx/);
    expect(ENTRYPOINT).not.toMatch(/tsx/);
    // `npm ci --omit=dev` is what keeps it out, so tsx has to stay a dev dependency even
    // though `npm run dev` uses it.
    expect(Object.keys(PACKAGE_JSON.dependencies)).not.toContain("tsx");
    expect(Object.keys(PACKAGE_JSON.devDependencies)).toContain("tsx");
  });

  it("copies no TypeScript sources into the runtime image", () => {
    // The bundle is self-contained. A stray source copy means somebody is importing at
    // runtime again, which is the arrangement this replaced.
    const copies = runtimeStage().split("\n").filter((l) => /^COPY\s/.test(l));
    expect(copies.filter((l) => /\.ts(\s|$)/.test(l) || /\/src\//.test(l))).toEqual([]);
  });

  it("keeps the renderer's runtime dependencies out of devDependencies", () => {
    // The bundle leaves bare imports external (vite.config.server.ts) and the runtime stage
    // installs with `npm ci --omit=dev`, so a renderer dependency parked in devDependencies
    // builds, tests and ships perfectly well, then dies on the first page render. Same shape
    // of failure as tsx above, one layer further in.
    for (const dep of ["preact", "preact-render-to-string"]) {
      expect(Object.keys(PACKAGE_JSON.dependencies)).toContain(dep);
    }
  });

  it("builds the bundle as part of npm run build", () => {
    // Not a separate step somebody has to remember: `npm run build` is what CI and the
    // Dockerfile's build stage run, and the image copies out of its output.
    expect(PACKAGE_JSON.scripts.build).toContain("vite.config.server.ts");
    // And the server is type-checked, which nothing did while it was tsx's problem.
    expect(PACKAGE_JSON.scripts.build).toContain("tsconfig.server.json");
  });
});
