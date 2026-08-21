// The invariants patchNotesSince() and groupedByDay() assume but that the type system
// cannot state: every `at` is a parseable ISO UTC timestamp, strictly descending (a tie
// could straddle a reader's marker), and every entry is translated into every locale with
// no empty strings.
import { describe, expect, it } from "vitest";

import { LOCALES } from "../i18n/locales.js";
import {
  PATCH_NOTES,
  groupedByDay,
  patchNoteLabel,
  patchNotesBody,
  patchNotesSince,
} from "./patchNotes.js";

describe("the patch note history is well-formed", () => {
  it("has at least one entry", () => {
    expect(PATCH_NOTES.length).toBeGreaterThan(0);
  });

  it("timestamps every entry as parseable ISO UTC", () => {
    for (const note of PATCH_NOTES) {
      expect(note.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/);
      expect(Number.isFinite(Date.parse(note.at)), note.at).toBe(true);
    }
  });

  it("orders entries strictly newest first", () => {
    for (let i = 1; i < PATCH_NOTES.length; i++) {
      expect(
        Date.parse(PATCH_NOTES[i].at) < Date.parse(PATCH_NOTES[i - 1].at),
        `${PATCH_NOTES[i - 1].at} is not strictly after ${PATCH_NOTES[i].at}`,
      ).toBe(true);
    }
  });

  it("translates every entry into every locale, with no empty string", () => {
    for (const note of PATCH_NOTES) {
      for (const locale of LOCALES) {
        expect(note.text[locale], `${note.at} is missing ${locale}`).toBeTruthy();
      }
    }
  });
});

describe("patchNotesSince", () => {
  it("returns nothing when since is at or after the latest note", () => {
    expect(patchNotesSince(PATCH_NOTES[0].at)).toEqual([]);
    expect(patchNotesSince("9999-12-31T00:00:00Z")).toEqual([]);
  });

  it("returns every entry when since predates all of them", () => {
    expect(patchNotesSince("2000-01-01T00:00:00Z")).toEqual(PATCH_NOTES);
  });

  it("returns only entries strictly newer than since", () => {
    const cut = PATCH_NOTES[Math.floor(PATCH_NOTES.length / 2)].at;
    const result = patchNotesSince(cut);
    expect(result.every((n) => Date.parse(n.at) > Date.parse(cut))).toBe(true);
    expect(result.length).toBe(
      PATCH_NOTES.filter((n) => Date.parse(n.at) > Date.parse(cut)).length,
    );
  });

  it("includes a note written moments after the cutoff", () => {
    // The fix for a note that ships while the reader's marker already sits on the same
    // day: cutoffs are moments, not days, so one second earlier is enough.
    const cutMs = Date.parse(PATCH_NOTES[0].at) - 1000;
    const result = patchNotesSince(new Date(cutMs).toISOString());
    expect(result[0]).toEqual(PATCH_NOTES[0]);
  });

  it("returns nothing for an unparseable since", () => {
    expect(patchNotesSince("not-a-date")).toEqual([]);
  });
});

describe("groupedByDay", () => {
  it("yields one group per distinct UTC day, in order", () => {
    const groups = groupedByDay(PATCH_NOTES);
    const days = new Set(PATCH_NOTES.map((n) => n.at.slice(0, 10)));
    expect(groups.length).toBe(days.size);
    expect(groups.map((g) => g.date)).toEqual([...new Set(groups.map((g) => g.date))]);
    expect(groups.reduce((sum, g) => sum + g.texts.length, 0)).toBe(PATCH_NOTES.length);
  });
});

describe("patchNoteLabel", () => {
  it("formats a day without throwing, in every locale", () => {
    const date = PATCH_NOTES[0].at.slice(0, 10);
    for (const locale of LOCALES) {
      expect(() => patchNoteLabel(date, locale)).not.toThrow();
      expect(patchNoteLabel(date, locale)).toBeTruthy();
    }
  });
});

describe("patchNotesBody", () => {
  it("emits one <h2> per day and no <h1>, for every locale", () => {
    const days = new Set(PATCH_NOTES.map((n) => n.at.slice(0, 10)));
    for (const locale of LOCALES) {
      const body = patchNotesBody(locale);
      expect(body.match(/<h2>/g)?.length ?? 0).toBe(days.size);
      expect(body).not.toContain("<h1>");
    }
  });

  it("escapes HTML-significant characters in an entry", () => {
    const html = patchNotesBody("en");
    for (const note of PATCH_NOTES) {
      if (note.text.en.includes("&")) {
        expect(html).toContain(note.text.en.replace(/&/g, "&amp;"));
      }
    }
  });
});
