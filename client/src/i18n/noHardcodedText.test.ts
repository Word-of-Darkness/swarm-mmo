// No component renders text it did not get from the catalogue.
//
// The pseudo-locale spec catches leaks too, but only on the surfaces it manages to open:
// a panel behind a subscription, a confirmation that needs two clicks, or a warning that
// only shows for a guest account is invisible to it. That is how 68 strings survived the
// first extraction pass and reached a reader.
//
// This reads the source instead, so state does not matter and a miss fails the build.
// It is a lint rule that happens to be written as a test.
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Text that is not translatable, with the reason.
 *
 * Short: everything here is a claim that a word means the same in every language, and
 * each one is a chance to be wrong.
 */
const NOT_TRANSLATABLE = new Set([
  "SWARM", // the wordmark
  "Discord", // a product name
  "MAX", // not translated on purpose: it is the same token in the tech table everywhere
]);

/** Reads like code rather than prose. */
const CODEY = /[=(){};|&]|=>|\breturn\b|\bconst\b|\.\w+\(/;

/**
 * A literal's fixed text, with its `${…}` holes blanked out.
 *
 * Every interpolated string contains `${`, which `CODEY` rejects, so a template literal has
 * to have its holes removed before it can be judged as prose. That is also the shape the
 * misses take in practice: the two that reached a reader were both
 * `` `Auto-attack set at ${n} probes.` ``.
 */
function fixedText(literal: string): string {
  return literal
    .replace(/\$\{[^}]*\}/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");
}

/** Whether a literal's fixed text is prose a reader would see. */
function isProse(text: string): boolean {
  if (text.length < 3) return false;
  if (!/[A-Za-z]{3}/.test(text)) return false;
  if (CODEY.test(text)) return false;
  return !NOT_TRANSLATABLE.has(text);
}

function componentFiles(): string[] {
  return readdirSync(SRC)
    .filter((f) => f.endsWith(".tsx"))
    .map((f) => join(SRC, f));
}

/** Source with comments removed, so their prose is not mistaken for UI text. */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

interface Finding {
  line: number;
  text: string;
}

/** Literal text a component renders, rather than resolving through `t`. */
function hardcoded(source: string): Finding[] {
  const src = withoutComments(source);
  const lineOf = (index: number) => src.slice(0, index).split("\n").length;
  const found: Finding[] = [];

  // JSX text nodes, across newlines: JSX collapses the whitespace, so the source may wrap.
  for (const m of src.matchAll(/>([^<>{}]+)</g)) {
    const text = m[1].split(/\s+/).filter(Boolean).join(" ");
    if (text.length < 3) continue;
    if (!/[A-Za-z]{3}/.test(text)) continue;
    if (CODEY.test(text)) continue;
    if (NOT_TRANSLATABLE.has(text)) continue;
    found.push({ line: lineOf(m.index), text });
  }

  // Attributes a reader sees or hears.
  for (const m of src.matchAll(/\b(title|placeholder|aria-label|alt|label)="([^"]{3,})"/g)) {
    if (NOT_TRANSLATABLE.has(m[2])) continue;
    found.push({ line: lineOf(m.index), text: `${m[1]}="${m[2]}"` });
  }

  // Text that never passes through JSX: the toast and flash sinks, and the `text` of a
  // canvas overlay line. The scans above cannot see any of it — a string handed to a draw
  // call has no angle brackets around it — which is how a raw INTERGALACTIC warning and two
  // raw "Auto-attack set at N probes." toasts sat in GameCanvas next to translated
  // neighbours that said the same thing.
  for (const m of src.matchAll(/\b(showToast|showFlash)\(\s*(["`])([^"`]{3,}?)\2/g)) {
    const text = fixedText(m[3]);
    if (!isProse(text)) continue;
    found.push({ line: lineOf(m.index), text: `${m[1]}(${text})` });
  }
  for (const m of src.matchAll(/\btext:\s*(["`])([^"`]{3,}?)\1/g)) {
    const text = fixedText(m[2]);
    if (!isProse(text)) continue;
    found.push({ line: lineOf(m.index), text: `text: ${text}` });
  }

  return found;
}

describe("components render no hardcoded text", () => {
  it.each(componentFiles().map((path) => [path.slice(SRC.length + 1), path]))(
    "%s",
    (_name, path) => {
      const findings = hardcoded(readFileSync(path, "utf-8"));
      const report = findings.map((f) => `  line ${f.line}: ${f.text}`).join("\n");
      expect(
        findings,
        `text that never went through the catalogue:\n${report}\n\n` +
          "Add a key to src/i18n/en.ts and de.ts and render it with t(). If it genuinely " +
          "is the same in every language, add it to NOT_TRANSLATABLE with the reason.",
      ).toEqual([]);
    },
  );
});

describe("the scan would catch a regression", () => {
  it("flags a literal JSX text node and a literal title", () => {
    // A test for the test: a scan that silently stopped matching would look exactly like
    // a clean codebase.
    const sample = `
      export function Panel() {
        return (
          <div title="Close the panel">
            Some untranslated words here
          </div>
        );
      }`;
    const found = hardcoded(sample).map((f) => f.text);
    expect(found).toContain("Some untranslated words here");
    expect(found).toContain('title="Close the panel"');
  });

  it("passes text that goes through the catalogue", () => {
    const sample = `<div title={t("common.close")}>{t("clan.create")}</div>`;
    expect(hardcoded(sample)).toEqual([]);
  });

  it("flags the canvas sinks, interpolation and all", () => {
    // The two real misses, in the shape they had. Both interpolate, so both would slip past
    // a check that judged the literal without blanking its holes first.
    const sample = [
      "showToast(`Auto-attack set at ${threshold.toLocaleString()} probes.`);",
      "showFlash(\"Sun swarms only reach suns.\", wx, wy);",
      "lines.push({ text: `INTERGALACTIC - ${PCT}% lost in transit`, color: PINK });",
    ].join("\n");
    const found = hardcoded(sample).map((f) => f.text);
    expect(found).toContain("showToast(Auto-attack set at probes.)");
    expect(found).toContain("showFlash(Sun swarms only reach suns.)");
    expect(found).toContain("text: INTERGALACTIC - % lost in transit");
  });

  it("passes the same sinks once they resolve through the catalogue", () => {
    const sample = [
      'showToast(t("toast.autoAttackAt", threshold));',
      'showFlash(t("flash.sunSwarmsTargets"), wx, wy);',
      'lines.push({ text: t("drag.intergalactic", PCT), color: PINK });',
      // A count with no words in it is not prose, so a bare interpolation stays quiet.
      "lines.push({ text: `${count}` });",
    ].join("\n");
    expect(hardcoded(sample)).toEqual([]);
  });
});
