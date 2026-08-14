// balance.generated.ts and its Rust twin are generated from shared/balance.json, the one
// place a balance scalar is authored. Both are checked in, because shared/ is not part of
// either Docker build context — so a stale generated file has to fail a test rather than a
// build.
//
// Three things are checked here:
//   1. this file matches the JSON (someone edited the JSON and forgot `npm run generate:balance`),
//   2. server/spacetimedb/src/balance.rs matches the same JSON (they forgot `cargo test`,
//      which this catches in the faster suite),
//   3. nothing else under src/ declares a constant the JSON already owns, which is what
//      stops a hand-typed mirror growing back.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// A plain .mjs generator, imported at runtime for its renderer. It is not part of any
// tsconfig project, hence the ignore.
// @ts-expect-error - untyped generator script
import { renderBalanceTs } from "../scripts/generate-balance.mjs";

const spec = JSON.parse(
  readFileSync(new URL("../../shared/balance.json", import.meta.url), "utf-8"),
);

/** Every authored name, under the name the language in question exports it as. */
function names(side: "ts" | "rust"): string[] {
  const out: string[] = [];
  for (const group of Object.values(spec.groups) as { values: Record<string, Record<string, unknown>> }[]) {
    for (const [name, entry] of Object.entries(group.values)) {
      const sides = (entry.sides as string[] | undefined) ?? ["rust", "ts"];
      if (!sides.includes(side)) continue;
      out.push(side === "ts" && entry.type !== "named" ? ((entry.ts as string) ?? name) : name);
    }
  }
  for (const group of Object.values(spec.enums) as {
    prefix: string;
    members: Record<string, unknown>;
  }[]) {
    for (const key of Object.keys(group.members)) out.push(group.prefix + key.toUpperCase());
  }
  return out;
}

describe("shared/balance.json", () => {
  it("is what balance.generated.ts was generated from", () => {
    const onDisk = readFileSync(new URL("./balance.generated.ts", import.meta.url), "utf-8");
    expect(renderBalanceTs(spec), "run `npm run generate:balance`").toBe(onDisk);
  });

  it("is what the Rust mirror carries too", () => {
    const rust = readFileSync(
      new URL("../../server/spacetimedb/src/balance.rs", import.meta.url),
      "utf-8",
    );
    const declared = new Map<string, string>();
    for (const line of rust.split("\n")) {
      const m = /^pub const ([A-Z0-9_]+): [^=]+ = (.+);$/.exec(line);
      if (m) declared.set(m[1], m[2]);
    }
    // Only the plain scalars: an `f64` is written `4.0` there, a byte string `b"…"`, and a
    // map is a function, so those forms are covered by the Rust side's own test.
    for (const group of Object.values(spec.groups) as {
      values: Record<string, Record<string, unknown>>;
    }[]) {
      for (const [name, entry] of Object.entries(group.values)) {
        const sides = (entry.sides as string[] | undefined) ?? ["rust", "ts"];
        if (!sides.includes("rust")) continue;
        if (typeof entry.value !== "number" || entry.type === "f64" || entry.type === "named") continue;
        expect(declared.get(name), `${name} in balance.rs`).toBe(String(entry.value));
      }
    }
    for (const group of Object.values(spec.enums) as {
      type: string;
      prefix: string;
      members: Record<string, { value: number | string }>;
    }[]) {
      for (const [key, member] of Object.entries(group.members)) {
        const name = group.prefix + key.toUpperCase();
        const expected = group.type === "str" ? `"${member.value}"` : String(member.value);
        expect(declared.get(name), `${name} in balance.rs`).toBe(expected);
      }
    }
  });

  it("owns these names alone: nothing under src/ re-declares one", () => {
    const owned = new Set([...names("ts"), ...names("rust")]);
    const offenders: string[] = [];
    const walk = (dir: URL) => {
      for (const entry of readdirSync(dir)) {
        const child = new URL(`${entry}${statSync(fileURLToPath(new URL(entry, dir))).isDirectory() ? "/" : ""}`, dir);
        if (child.pathname.endsWith("/")) {
          if (entry !== "generated" && entry !== "node_modules") walk(child);
          continue;
        }
        if (!/\.tsx?$/.test(entry) || entry === "balance.generated.ts") continue;
        const text = readFileSync(child, "utf-8");
        for (const m of text.matchAll(/^(?:export )?const ([A-Z][A-Z0-9_]*) *(?::[^=]+)?=/gm)) {
          if (owned.has(m[1])) offenders.push(`${entry}: ${m[1]}`);
        }
      }
    };
    walk(new URL("./", import.meta.url));
    expect(offenders, "import these from balance.generated.ts instead of re-declaring them").toEqual(
      [],
    );
  });
});
