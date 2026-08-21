// The invariants patchNotesSince() and patchNoteLabel() assume but that the type system
// cannot state: dates are ISO, unique, and strictly descending (a duplicate date would
// silently hide the earlier group under it), and every bullet is translated into every
// locale with no empty strings.
import { describe, expect, it } from "vitest";

import { LOCALES } from "../i18n/locales.js";
import { PATCH_NOTES, patchNoteLabel, patchNotesBody, patchNotesSince } from "./patchNotes.js";

describe("the patch note history is well-formed", () => {
  it("has at least one entry", () => {
    expect(PATCH_NOTES.length).toBeGreaterThan(0);
  });

  it("dates every group as YYYY-MM-DD", () => {
    for (const group of PATCH_NOTES) {
      expect(group.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("orders groups strictly newest first, with no duplicate date", () => {
    for (let i = 1; i < PATCH_NOTES.length; i++) {
      expect(
        PATCH_NOTES[i].date < PATCH_NOTES[i - 1].date,
        `${PATCH_NOTES[i - 1].date} is not strictly after ${PATCH_NOTES[i].date}`,
      ).toBe(true);
    }
  });

  it("has at least one bullet per group", () => {
    for (const group of PATCH_NOTES) {
      expect(group.entries.length, group.date).toBeGreaterThan(0);
    }
  });

  it("translates every bullet into every locale, with no empty string", () => {
    for (const group of PATCH_NOTES) {
      for (const entry of group.entries) {
        for (const locale of LOCALES) {
          expect(entry[locale], `${group.date} is missing ${locale}`).toBeTruthy();
        }
      }
    }
  });
});

describe("patchNotesSince", () => {
  it("returns nothing when since is at or after the latest date", () => {
    expect(patchNotesSince(PATCH_NOTES[0].date, 10)).toEqual([]);
    expect(patchNotesSince("9999-12-31", 10)).toEqual([]);
  });

  it("returns every group when since predates all of them", () => {
    expect(patchNotesSince("2000-01-01", 1000)).toEqual(PATCH_NOTES);
  });

  it("returns only groups strictly newer than since", () => {
    const cut = PATCH_NOTES[Math.floor(PATCH_NOTES.length / 2)].date;
    const result = patchNotesSince(cut, 1000);
    expect(result.every((g) => g.date > cut)).toBe(true);
    expect(result.length).toBe(PATCH_NOTES.filter((g) => g.date > cut).length);
  });

  it("caps at the given limit", () => {
    expect(patchNotesSince("2000-01-01", 2).length).toBe(2);
  });
});

describe("patchNoteLabel", () => {
  it("formats a date without throwing, in every locale", () => {
    for (const locale of LOCALES) {
      expect(() => patchNoteLabel(PATCH_NOTES[0].date, locale)).not.toThrow();
      expect(patchNoteLabel(PATCH_NOTES[0].date, locale)).toBeTruthy();
    }
  });
});

describe("patchNotesBody", () => {
  it("emits one <h2> per group and no <h1>, for every locale", () => {
    for (const locale of LOCALES) {
      const body = patchNotesBody(locale);
      expect(body.match(/<h2>/g)?.length ?? 0).toBe(PATCH_NOTES.length);
      expect(body).not.toContain("<h1>");
    }
  });

  it("escapes HTML-significant characters in a bullet", () => {
    const html = patchNotesBody("en");
    // Every English bullet with an ampersand should have been escaped, not passed through
    // raw - a raw "&" before a word character would otherwise silently swallow it as an
    // unterminated entity in some parsers.
    for (const group of PATCH_NOTES) {
      for (const entry of group.entries) {
        if (entry.en.includes("&")) {
          expect(html).toContain(entry.en.replace(/&/g, "&amp;"));
        }
      }
    }
  });
});
