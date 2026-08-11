// Keeps hand-typed balance figures out of the prose.
//
// The primary guard is in ssr-metadata.spec.ts, which fetches every locale's pages and
// asserts they contain the formatted constants. This one catches the same mistake earlier
// and states it as a rule about the source rather than the output.
//
// Deliberately narrow. A scan for every balance value would flag legitimate prose - the
// upgrade formula is literally "100 × level²", and 100 is also a balance constant - and a
// test that cries wolf gets deleted. What is scanned for instead is the one pattern that
// is never anything but a formatted balance figure, and that is actively wrong to write by
// hand once a second locale exists.
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";

import { LOCALES, bcp47 } from "../i18n/locales.js";
import { balance } from "./numbers.js";

const HERE = dirname(fileURLToPath(import.meta.url));

/** Every content module, for every locale. */
function contentSources(): Array<{ path: string; source: string }> {
  return LOCALES.flatMap((locale) => {
    const dir = resolve(HERE, locale);
    return readdirSync(dir)
      .filter((f) => f.endsWith(".ts"))
      .map((f) => ({ path: `${locale}/${f}`, source: readFileSync(join(dir, f), "utf-8") }));
  });
}

/** Source with every `${...}` interpolation removed, so only hand-typed text is left. */
function withoutInterpolations(source: string): string {
  return source.replace(/\$\{[^}]*\}/g, "");
}

/**
 * Figures that are genuinely not the client's to know.
 *
 * The neutral garrison at a galaxy core comes from NEUTRAL_PROBE_CORE_MIN/MAX in
 * server/spacetimedb/src/lib.rs, which the client does not mirror and has no reason to:
 * nothing in the UI computes with it. Mirroring two constants so a test can stay silent
 * would be the tail wagging the dog, so the exemption is written down instead.
 *
 * Anything added here needs that kind of reason. "It was awkward to interpolate" is not
 * one - that is the case the rule exists for.
 *
 * Whole phrases, not bare numbers: exempting "1,000" would exempt every 1,000 in the wiki
 * and quietly turn this test off.
 */
const NOT_COMPILED_BY_THE_CLIENT = [
  "200 to 1,000 probes",
  // Same sentence in German. One entry per language on purpose: an exemption is a
  // decision about a specific sentence, and a translator should have to make it rather
  // than inherit it.
  "200 bis 1.000 Sonden",
  "200 a 1.000 sondas",
  "200 ila 1.000 sonda",
  "200 到 1,000 个探针",
];

describe("prose does not hard-code balance figures", () => {
  it.each(contentSources())("$path types no grouped numbers by hand", ({ source }) => {
    // A digit group with a separator - "1,000", "10'000", "1.000" - is always a number
    // that was formatted for one language. Written by hand it is wrong in every locale
    // that groups differently, and it is invisible: the page still renders.
    //
    // Numbers reach prose through balance(), which formats them for the page's locale.
    let text = withoutInterpolations(source);
    for (const phrase of NOT_COMPILED_BY_THE_CLIENT) text = text.split(phrase).join("");
    const grouped = text.match(/\b\d{1,3}(?:[,'’.]\d{3})+\b/g) ?? [];
    expect(
      grouped,
      "write these through balance() in content/numbers.ts instead, so they group correctly " +
        "in every locale",
    ).toEqual([]);
  });

  it.each(LOCALES)("%s formats its numbers with its own separator", (locale) => {
    // The formatter is really the locale's. If bcp47() were ever wired to a constant, this
    // is what would notice; a page-level assertion would not, because English is correct
    // for English.
    const b = balance(locale);
    expect(b.collapseThreshold).toBe((1000).toLocaleString(bcp47(locale)));
    expect(b.thresholdMax).toBe((10000).toLocaleString(bcp47(locale)));
  });
});
