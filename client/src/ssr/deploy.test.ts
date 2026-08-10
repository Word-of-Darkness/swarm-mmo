import { describe, expect, it } from "vitest";
import { readFileSync, existsSync, statSync } from "fs";
import { dirname, relative, resolve } from "path";
import { fileURLToPath } from "url";

/**
 * The runtime image runs server.ts through tsx, so it needs the TypeScript sources of
 * everything server.ts imports, and the Dockerfile copies that set file by file. Adding
 * an import to a server-rendered page therefore has a deploy step attached to it, and
 * forgetting the step fails nowhere locally: `tsc -b`, `vite build` and the whole test
 * suite pass, the image builds, and the container then dies at boot with
 * ERR_MODULE_NOT_FOUND.
 *
 * This walks the real import graph from server.ts and checks every local module it
 * reaches against the COPY lines of the Dockerfile's final stage.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT_ROOT = resolve(HERE, "../..");
const REPO_ROOT = resolve(CLIENT_ROOT, "..");
const DOCKERFILE = resolve(REPO_ROOT, "Dockerfile");

/** Every relative import in `source`, as written. */
function relativeSpecifiers(source: string): string[] {
  const specs: string[] = [];
  // Covers `from "x"`, `import "x"` and `import("x")`, which is all this codebase uses.
  for (const match of source.matchAll(/(?:from|import)\s*\(?\s*["'](\.[^"']*)["']/g)) {
    specs.push(match[1]);
  }
  return specs;
}

/** Resolve an ESM specifier written with a .js extension back to its source file. */
function resolveSource(fromFile: string, spec: string): string | null {
  const base = resolve(dirname(fromFile), spec);
  const candidates = spec.endsWith(".js")
    ? [base.replace(/\.js$/, ".ts"), base.replace(/\.js$/, ".tsx"), base]
    : [`${base}.ts`, `${base}.tsx`, base];
  // isFile, because a bare directory specifier exists on disk without being a module,
  // and reading it below would throw EISDIR instead of failing the assertion.
  const file = candidates.find((c) => existsSync(c) && statSync(c).isFile());
  if (file) return file;
  return [resolve(base, "index.ts"), resolve(base, "index.tsx")].find((c) => existsSync(c)) ?? null;
}

/** Transitive closure of local modules reachable from `entry`, as client-relative paths. */
function importGraph(entry: string): { reached: Set<string>; unresolved: string[] } {
  const reached = new Set<string>();
  const unresolved: string[] = [];
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop() as string;
    const rel = relative(CLIENT_ROOT, file);
    if (reached.has(rel)) continue;
    reached.add(rel);
    for (const spec of relativeSpecifiers(readFileSync(file, "utf-8"))) {
      const target = resolveSource(file, spec);
      if (!target) {
        unresolved.push(`${rel} -> ${spec}`);
        continue;
      }
      queue.push(target);
    }
  }
  reached.delete(relative(CLIENT_ROOT, entry));
  return { reached, unresolved };
}

/**
 * What the final stage puts under /app, as client-relative prefixes.
 *
 * Only the last stage counts: the client build stage copies the whole directory
 * (`COPY client/ .`), which would make every path look covered.
 */
function runtimePaths(): string[] {
  const stages = readFileSync(DOCKERFILE, "utf-8").split(/^FROM /m);
  const runtime = stages[stages.length - 1];
  const paths: string[] = [];
  for (const line of runtime.split("\n")) {
    const copy = line.match(/^COPY\s+(.*)$/);
    if (!copy) continue;
    const parts = copy[1].trim().split(/\s+/);
    const from = parts[0].startsWith("--from=");
    const sources = parts.slice(from ? 1 : 0, -1);
    const dest = parts[parts.length - 1];
    if (from) {
      // Built inside the image rather than copied from the host, so the destination is
      // what tells us which paths exist (e.g. /generated -> ./src/generated).
      paths.push(dest.replace(/^\.\//, "").replace(/\/$/, ""));
      continue;
    }
    for (const src of sources) {
      if (!src.startsWith("client/")) continue;
      paths.push(src.slice("client/".length).replace(/\/$/, ""));
    }
  }
  return paths;
}

describe("the runtime image ships what the server imports", () => {
  it("copies every module reachable from server.ts", () => {
    const { reached, unresolved } = importGraph(resolve(CLIENT_ROOT, "server.ts"));
    expect(unresolved, "an import in the server graph points at a file that is not there").toEqual([]);
    // A sanity floor: if the walk stops finding anything, the check below passes for the
    // wrong reason.
    expect(reached.size).toBeGreaterThan(5);

    const shipped = runtimePaths();
    const missing = [...reached].filter(
      (path) => !shipped.some((p) => path === p || path.startsWith(`${p}/`)),
    );

    expect(
      missing,
      `server.ts imports these, and the Dockerfile's runtime stage does not copy them:\n  ${missing.join("\n  ")}\nAdd a COPY line for each, or drop the import.`,
    ).toEqual([]);
  });

  it("copies server.ts itself", () => {
    expect(runtimePaths()).toContain("server.ts");
  });
});
