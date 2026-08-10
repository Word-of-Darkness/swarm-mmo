// A fake locale that proves nothing is hardcoded.
//
// The extraction was several hundred hand edits, and its failure mode is silently missing
// one. While only English ships, a missed string is invisible: it renders in English
// beside strings that are also in English. This makes it visible now instead of months
// after a translation lands.
//
// Generated, not authored: every entry is the English one, accented and padded. The
// padding is the point as much as the accents - it is roughly the expansion German takes
// over English, so a label that overflows its space here would overflow there too. The
// brackets make a truncation obvious rather than merely ugly.
//
// Deliberately not a member of LOCALES: this is a test instrument, not a language, and
// the shipped list must stay honest.
import { en } from "./en.js";
import type { Fmt } from "./format.js";
import type { Catalog } from "./types.js";

/** en-XA is the conventional tag for a pseudo-locale, and is not a real language. */
export const PSEUDO_LOCALE = "en-XA";

const ACCENTS: Record<string, string> = {
  a: "á", e: "é", i: "í", o: "ó", u: "ú",
  A: "Á", E: "É", I: "Í", O: "Ó", U: "Ú",
  n: "ñ", s: "ŝ", c: "ç", y: "ý",
};

const accent = (text: string) => text.replace(/[aeiouAEIOUnscy]/g, (c) => ACCENTS[c] ?? c);

/**
 * Accent, pad by ~40%, and bracket.
 *
 * Digits and punctuation are left alone so a reader can still see the numbers a string
 * interpolated, which is what makes a leaked argument obvious.
 */
function expand(text: string): string {
  if (text.length === 0) return text;
  return `⟦${accent(text)}${"·".repeat(Math.ceil(text.length * 0.4))}⟧`;
}

/**
 * The pseudo catalogue. Function entries are wrapped so the *rendered* sentence is
 * expanded, arguments included - expanding the template alone would miss the case where a
 * value is interpolated in English.
 */
export const pseudo: Catalog = Object.fromEntries(
  Object.entries(en).map(([key, entry]) => [
    key,
    typeof entry === "string"
      ? expand(entry)
      : (f: Fmt, ...args: unknown[]) =>
          expand((entry as (f: Fmt, ...a: unknown[]) => string)(f, ...args)),
  ]),
) as Catalog;
