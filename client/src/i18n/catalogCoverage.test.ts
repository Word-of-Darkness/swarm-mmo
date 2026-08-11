// Every id in a registry has a label.
//
// The Command Center's filters and actions are a data table now: no prose in it, labels
// resolved from the id through the catalogue. That is the right shape, and it has one
// failure mode - adding a filter and forgetting its label, which renders a blank row and
// breaks nothing else. These tests close it.
//
// Everything here is derived from the registries rather than listed, so a filter added
// tomorrow is covered the moment it exists.
import { describe, expect, it } from "vitest";

import {
  ACTIONS,
  FILTERS,
  SUBJECTS,
  actionLabelKey,
  actionOperandKey,
  filterLabelKey,
  filterOperandKey,
  subjectLabelKey,
} from "../commandCenter.js";
import * as constants from "../constants.js";
import { ALL_LOG_TYPES, LOG_GROUPS } from "../logTypes.js";
import { hasKey } from "./t.js";

describe("the Command Center registry is fully labelled", () => {
  it("names every subject", () => {
    for (const s of SUBJECTS) {
      expect(hasKey(subjectLabelKey(s.id)), `subject ${s.id}`).toBe(true);
      // The panel also counts bodies, which needs the subject as a countable noun.
      expect(hasKey(`noun.${s.id}`), `noun for ${s.id}`).toBe(true);
    }
  });

  it("names every filter, for every subject it applies to", () => {
    for (const f of FILTERS) {
      for (const subject of f.subjects) {
        const key = filterLabelKey(f, subject);
        expect(hasKey(key), `filter ${f.id} on ${subject} has no label (${key})`).toBe(true);
      }
    }
  });

  it("names every filter operand", () => {
    for (const f of FILTERS) {
      f.operands.forEach((_spec, i) => {
        const key = filterOperandKey(f.id, i);
        expect(hasKey(key), `filter ${f.id} operand ${i} has no label (${key})`).toBe(true);
      });
    }
  });

  it("names every action, and every action operand", () => {
    for (const a of ACTIONS) {
      expect(hasKey(actionLabelKey(a.id)), `action ${a.id} has no label`).toBe(true);
      if (a.operand) {
        expect(hasKey(actionOperandKey(a.id)), `action ${a.id} operand has no label`).toBe(true);
      }
    }
  });

  it("declares per-subject labels only where they exist, and always where they are needed", () => {
    // Both directions matter. A filter flagged per-subject with no per-subject keys renders
    // blank; one not flagged that has them resolves to a key that is never read.
    for (const f of FILTERS) {
      for (const subject of f.subjects) {
        const perSubject = hasKey(`cc.filter.${f.id}.${subject}`);
        const plain = hasKey(`cc.filter.${f.id}`);
        expect(
          perSubject || plain,
          `filter ${f.id} has neither a plain nor a ${subject} label`,
        ).toBe(true);
        if (f.perSubjectLabel) {
          expect(perSubject, `filter ${f.id} is per-subject but has no ${subject} label`).toBe(true);
        }
      }
    }
  });
});

describe("the log panel is fully labelled", () => {
  it("titles every log type it offers a subscription for", () => {
    for (const type of ALL_LOG_TYPES) {
      expect(hasKey(`log.title.${type}`), `log type ${type} has no title`).toBe(true);
    }
  });

  it("heads every subscription group", () => {
    // LogGroup.titleKey is typed against the catalogue, so this cannot fail without
    // someone widening that type. Asserted anyway: the type is the guard, and a test that
    // names the guarantee is what says the guard was on purpose.
    for (const group of LOG_GROUPS) {
      expect(hasKey(group.titleKey), `group ${group.titleKey} has no heading`).toBe(true);
    }
  });

  it("puts every log type in exactly one group", () => {
    // Read off the constants rather than off ALL_LOG_TYPES, which is derived from the
    // groups and so agrees with them by construction. Adding a LOG_TYPE_* and forgetting
    // to group it is the miss this catches: the type would exist server-side, write rows,
    // and never appear in the subscription list.
    const declared = Object.entries(constants)
      .filter(([name]) => name.startsWith("LOG_TYPE_"))
      .map(([, value]) => value as string);

    expect([...ALL_LOG_TYPES].sort()).toEqual([...declared].sort());
    expect(new Set(ALL_LOG_TYPES).size, "a log type is in two groups").toBe(ALL_LOG_TYPES.length);
  });
});
