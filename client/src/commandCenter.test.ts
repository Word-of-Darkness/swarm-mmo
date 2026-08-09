import { describe, it, expect } from "vitest";
import {
  FILTERS,
  ACTIONS,
  SUBJECTS,
  MAX_FILTERS,
  THRESHOLD_MIN,
  THRESHOLD_MAX,
  actionMinPayload,
  actionOutcome,
  actionsFor,
  allFiltersMatch,
  emptyQuery,
  encode,
  factNeeds,
  filterMatches,
  filtersFor,
  getAction,
  getFilter,
  payloadFor,
  retargetQuery,
  tally,
  validate,
  type ActiveFilter,
  type BodyFacts,
  type Query,
  type Subject,
} from "./commandCenter";
import { MAX_LEVEL, SUPERPROBE_COST, MEGAPROBE_COST, upgradeCost } from "./constants";

function facts(over: Partial<BodyFacts> = {}): BodyFacts {
  return {
    id: 7n,
    probes: 500,
    level: 3,
    galaxyId: 1n,
    x: 10,
    y: 20,
    upgradeCost: upgradeCost(3),
    hasUpgradeAuto: false,
    hasAttackAuto: false,
    autoTargetId: 0n,
    autoTargetsUpperTier: false,
    autoThreshold: 0,
    nearFriendlySun: false,
    underAttack: false,
    ownerRel: "mine",
    nearbyPlanets: 0,
    sunControlPct: 0,
    collapseReady: false,
    nearestTarget: 0n,
    targetCrossGalaxy: false,
    ...over,
  };
}

const flag = (id: string): ActiveFilter => ({ id, values: [] });
const cmp = (id: string, v: number): ActiveFilter => ({ id, values: [v] });

function query(over: Partial<Query> = {}): Query {
  return { ...emptyQuery("planet"), ...over };
}

describe("registry integrity", () => {
  it("has no duplicate filter or action ids", () => {
    expect(new Set(FILTERS.map((f) => f.id)).size).toBe(FILTERS.length);
    expect(new Set(ACTIONS.map((a) => a.id)).size).toBe(ACTIONS.length);
  });

  it("gives every subject at least one filter and one action", () => {
    for (const s of SUBJECTS) {
      expect(filtersFor(s.id).length).toBeGreaterThan(0);
      expect(actionsFor(s.id).length).toBeGreaterThan(0);
    }
  });

  it("only references filter ids that exist in conflicts and requires", () => {
    for (const f of FILTERS) {
      for (const c of f.conflicts ?? []) {
        expect(getFilter(c), `${f.id} conflicts with unknown ${c}`).toBeDefined();
      }
      if (f.requires) expect(getFilter(f.requires), `${f.id} requires unknown`).toBeDefined();
      if (f.rangePartner) expect(getFilter(f.rangePartner)).toBeDefined();
    }
  });

  it("keeps conflicts symmetric so order of adding cannot matter", () => {
    for (const f of FILTERS) {
      for (const c of f.conflicts ?? []) {
        const other = getFilter(c)!;
        const mutual = other.conflicts?.includes(f.id) ?? false;
        expect(mutual, `${c} does not list ${f.id} back`).toBe(true);
      }
    }
  });

  it("only conflicts filters that share a subject", () => {
    for (const f of FILTERS) {
      for (const c of f.conflicts ?? []) {
        const other = getFilter(c)!;
        const shared = f.subjects.some((s) => other.subjects.includes(s));
        expect(shared, `${f.id} and ${c} can never coexist anyway`).toBe(true);
      }
    }
  });

  it("gives every operand a default inside its own bounds", () => {
    for (const f of FILTERS) {
      for (const o of f.operands) {
        expect(o.default).toBeGreaterThanOrEqual(o.min);
        expect(o.default).toBeLessThanOrEqual(o.max);
      }
    }
    for (const a of ACTIONS) {
      if (!a.operand) continue;
      expect(a.operand.default).toBeGreaterThanOrEqual(a.operand.min);
      expect(a.operand.default).toBeLessThanOrEqual(a.operand.max);
    }
  });

  it("gives black holes no server-side action", () => {
    for (const a of actionsFor("blackhole")) {
      expect(a.clientOnly, `${a.id} would reach the server`).toBe(true);
    }
  });

  it("marks every probe-launching or automation-destroying action for confirmation", () => {
    const destructive = ["send_", "clear_", "unset_"];
    for (const a of ACTIONS) {
      if (destructive.some((p) => a.id.startsWith(p))) {
        expect(a.confirm, `${a.id} should be confirmed`).toBe(true);
      }
    }
  });
});

describe("filter evaluation", () => {
  it("compares probes strictly", () => {
    const b = facts({ probes: 500 });
    expect(filterMatches(cmp("probes_gt", 499), b)).toBe(true);
    expect(filterMatches(cmp("probes_gt", 500), b)).toBe(false);
    expect(filterMatches(cmp("probes_lt", 501), b)).toBe(true);
    expect(filterMatches(cmp("probes_lt", 500), b)).toBe(false);
  });

  it("tracks the real upgrade cost curve", () => {
    const b = facts({ level: 3, upgradeCost: upgradeCost(3), probes: 899 });
    expect(filterMatches(flag("can_upgrade"), b)).toBe(false);
    expect(filterMatches(flag("can_upgrade"), { ...b, probes: 900 })).toBe(true);
  });

  it("never lets a maxed planet count as upgradeable", () => {
    const b = facts({ level: MAX_LEVEL, upgradeCost: 0, probes: Number.MAX_SAFE_INTEGER });
    expect(filterMatches(flag("can_upgrade"), b)).toBe(false);
    expect(filterMatches(flag("max_level"), b)).toBe(true);
    expect(filterMatches(flag("not_max_level"), b)).toBe(false);
  });

  it("treats automation detail filters as false without automation", () => {
    const b = facts({ hasAttackAuto: false, autoTargetsUpperTier: true, autoThreshold: 5000 });
    expect(filterMatches(flag("auto_targets_upper_tier"), b)).toBe(false);
    expect(filterMatches(flag("auto_targets_same_tier"), b)).toBe(false);
    expect(filterMatches(cmp("auto_threshold_gt", 100), b)).toBe(false);
    expect(filterMatches(flag("auto_targets_upper_tier"), { ...b, hasAttackAuto: true })).toBe(true);
  });

  it("means neither kind by idle", () => {
    expect(filterMatches(flag("no_automation"), facts())).toBe(true);
    expect(filterMatches(flag("no_automation"), facts({ hasUpgradeAuto: true }))).toBe(false);
    expect(filterMatches(flag("no_automation"), facts({ hasAttackAuto: true }))).toBe(false);
  });

  it("uses circular distance, not a bounding box", () => {
    const b = facts({ x: 3, y: 4 });
    const within = (d: number): ActiveFilter => ({ id: "within_radius", values: [0, 0, d] });
    expect(filterMatches(within(5), b)).toBe(true);
    expect(filterMatches(within(4), b)).toBe(false);
  });

  it("requires every filter to hold", () => {
    const fs = [cmp("probes_gt", 100), cmp("probes_lt", 400)];
    expect(allFiltersMatch(fs, facts({ probes: 500 }))).toBe(false);
    expect(allFiltersMatch(fs, facts({ probes: 300 }))).toBe(true);
  });
});

describe("validation", () => {
  it("accepts a plain query", () => {
    expect(validate(query({ action: "set_upgrade_auto", filters: [cmp("probes_gt", 100)] }))).toBeNull();
  });

  it("rejects a filter that does not belong to the subject", () => {
    const q = query({ subject: "sun", action: "clear_relay", filters: [cmp("level_gt", 3)] });
    expect(validate(q)).not.toBeNull();
  });

  it("rejects an action that does not belong to the subject", () => {
    expect(validate(query({ subject: "sun", action: "set_upgrade_auto" }))).not.toBeNull();
  });

  it("rejects every conflicting pair regardless of order", () => {
    for (const f of FILTERS) {
      for (const c of f.conflicts ?? []) {
        const other = getFilter(c)!;
        const subject = f.subjects.find((s) => other.subjects.includes(s)) as Subject;
        const build = (a: string, b: string) =>
          query({
            subject,
            action: actionsFor(subject)[0].id,
            filters: [
              { id: a, values: getFilter(a)!.operands.map((o) => o.default) },
              { id: b, values: getFilter(b)!.operands.map((o) => o.default) },
            ],
          });
        expect(validate(build(f.id, c)), `${f.id} + ${c}`).not.toBeNull();
        expect(validate(build(c, f.id)), `${c} + ${f.id}`).not.toBeNull();
      }
    }
  });

  it("rejects a duplicate filter", () => {
    const q = query({ filters: [cmp("probes_gt", 100), cmp("probes_gt", 200)] });
    expect(validate(q)).not.toBeNull();
  });

  it("rejects a range with no integer inside it", () => {
    expect(validate(query({ filters: [cmp("probes_gt", 100), cmp("probes_lt", 101)] }))).not.toBeNull();
    expect(validate(query({ filters: [cmp("probes_gt", 900), cmp("probes_lt", 400)] }))).not.toBeNull();
    expect(validate(query({ filters: [cmp("probes_gt", 100), cmp("probes_lt", 102)] }))).toBeNull();
  });

  it("requires the automation filter before its detail filters", () => {
    expect(validate(query({ filters: [flag("auto_targets_upper_tier")] }))).not.toBeNull();
    const ok = query({ filters: [flag("has_attack_auto"), flag("auto_targets_upper_tier")] });
    expect(validate(ok)).toBeNull();
  });

  it("rejects an operand outside its bounds", () => {
    expect(validate(query({ filters: [cmp("level_gt", 0)] }))).not.toBeNull();
    expect(validate(query({ filters: [cmp("level_gt", MAX_LEVEL + 1)] }))).not.toBeNull();
    expect(validate(query({ filters: [cmp("level_gt", 5)] }))).toBeNull();
  });

  it("rejects a non-numeric operand", () => {
    expect(validate(query({ filters: [cmp("probes_gt", NaN)] }))).not.toBeNull();
  });

  it("clamps automation thresholds", () => {
    for (const v of [0, 99, THRESHOLD_MAX + 1]) {
      expect(validate(query({ action: "relay_nearest_sun", actionValue: v })), `${v}`).not.toBeNull();
    }
    for (const v of [THRESHOLD_MIN, 1000, THRESHOLD_MAX]) {
      expect(validate(query({ action: "relay_nearest_sun", actionValue: v })), `${v}`).toBeNull();
    }
  });

  it("clamps send percentages to 1..100", () => {
    for (const v of [0, 101]) {
      expect(validate(query({ action: "send_nearest_sun", actionValue: v }))).not.toBeNull();
    }
    for (const v of [1, 50, 100]) {
      expect(validate(query({ action: "send_nearest_sun", actionValue: v }))).toBeNull();
    }
  });

  it("demands a picked target for the picked-target actions", () => {
    const q = query({ action: "send_picked_target", actionValue: 50 });
    expect(validate(q)).not.toBeNull();
    expect(validate({ ...q, targetId: 42n })).toBeNull();
  });

  it("demands a sun, not a planet, for the sun-only picked actions", () => {
    const q = query({
      subject: "sun",
      action: "send_picked_sun",
      actionValue: 50,
      targetId: 42n,
      targetIsSun: false,
    });
    expect(validate(q)).not.toBeNull();
    expect(validate({ ...q, targetIsSun: true })).toBeNull();
  });

  it("rejects more filters than the server accepts", () => {
    const filters = Array.from({ length: MAX_FILTERS + 1 }, (_, i) => cmp("in_galaxy", i));
    expect(validate(query({ filters }))).not.toBeNull();
  });
});

describe("subject switching", () => {
  it("drops filters and the action that no longer apply", () => {
    const q = query({
      filters: [cmp("level_gt", 3), cmp("probes_gt", 100)],
      action: "set_upgrade_auto",
    });
    const moved = retargetQuery(q, "sun");
    expect(moved.filters.map((f) => f.id)).toEqual(["probes_gt"]);
    expect(getAction(moved.action)!.subjects).toContain("sun");
    expect(validate(moved)).toBeNull();
  });

  it("keeps an action that applies to both subjects", () => {
    const q = query({ action: "select_on_map", filters: [flag("under_attack")] });
    const moved = retargetQuery(q, "sun");
    expect(moved.action).toBe("select_on_map");
    expect(moved.filters.map((f) => f.id)).toEqual(["under_attack"]);
  });

  it("always leaves a valid query behind, for every subject pair", () => {
    for (const from of SUBJECTS) {
      for (const to of SUBJECTS) {
        const q: Query = {
          ...emptyQuery(from.id),
          // Skip range halves: two of them at their shared default would bound an
          // empty range, which validate rightly rejects. That is covered above.
          filters: filtersFor(from.id)
            .filter((f) => !f.requires && !f.conflicts?.length && !f.rangePartner)
            .slice(0, 2)
            .map((f) => ({ id: f.id, values: f.operands.map((o) => o.default) })),
        };
        const moved = retargetQuery(q, to.id);
        expect(validate(moved), `${from.id} -> ${to.id}`).toBeNull();
      }
    }
  });
});

describe("action outcomes", () => {
  it("reports setting auto-upgrade twice as a no-op", () => {
    const q = query({ action: "set_upgrade_auto" });
    expect(actionOutcome(q, facts())).toBe("change");
    expect(actionOutcome(q, facts({ hasUpgradeAuto: true }))).toBe("noop");
  });

  it("reports auto-upgrade on a maxed planet as a no-op", () => {
    const q = query({ action: "set_upgrade_auto" });
    expect(actionOutcome(q, facts({ level: MAX_LEVEL }))).toBe("noop");
  });

  it("needs the probes on hand to upgrade", () => {
    const q = query({ action: "upgrade_once" });
    const b = facts({ level: 3, upgradeCost: upgradeCost(3) });
    expect(actionOutcome(q, { ...b, probes: 899 })).toBe("noop");
    expect(actionOutcome(q, { ...b, probes: 900 })).toBe("change");
  });

  it("reports a payload under the conversion floor as skipped, not changed", () => {
    const b = facts({ probes: 500, nearestTarget: 3n });
    expect(actionOutcome(query({ action: "send_nearest_sun", actionValue: 10 }), b)).toBe("under-floor");
    expect(actionOutcome(query({ action: "send_nearest_sun", actionValue: 20 }), b)).toBe("change");
  });

  it("reports a send with no reachable target as a no-op, not a skip", () => {
    const b = facts({ nearestTarget: 0n });
    expect(actionOutcome(query({ action: "send_nearest_sun", actionValue: 100 }), b)).toBe("noop");
  });

  it("reports a relay that already points there as a no-op", () => {
    const b = facts({
      nearestTarget: 9n,
      hasAttackAuto: true,
      autoTargetId: 9n,
      autoTargetsUpperTier: true,
      autoThreshold: 1000,
    });
    expect(actionOutcome(query({ action: "relay_nearest_sun", actionValue: 1000 }), b)).toBe("noop");
    expect(actionOutcome(query({ action: "relay_nearest_sun", actionValue: 2000 }), b)).toBe("change");
    expect(
      actionOutcome(query({ action: "relay_nearest_sun", actionValue: 1000 }), { ...b, autoTargetId: 11n })
    ).toBe("change");
  });

  it("never sends a body at itself", () => {
    const b = facts({ id: 7n });
    const q = query({ action: "send_picked_target", actionValue: 100, targetId: 7n });
    expect(actionOutcome(q, b)).toBe("noop");
    // The same id as a sun is a different body entirely.
    expect(actionOutcome({ ...q, targetIsSun: true }, b)).toBe("change");
  });

  it("floors payloads rather than rounding them", () => {
    expect(payloadFor(50, 999)).toBe(499);
    expect(payloadFor(1, 99)).toBe(0);
    expect(payloadFor(100, 12345)).toBe(12345);
  });

  it("uses the tier costs as conversion floors", () => {
    expect(actionMinPayload(getAction("send_nearest_sun")!.op, true, false)).toBe(SUPERPROBE_COST);
    expect(actionMinPayload(getAction("send_black_hole")!.op, true, false)).toBe(MEGAPROBE_COST);
    expect(actionMinPayload(getAction("send_picked_target")!.op, false, false)).toBe(1);
    expect(actionMinPayload(getAction("send_picked_target")!.op, true, false)).toBe(SUPERPROBE_COST);
    expect(actionMinPayload(getAction("send_nearest_neutral_sun")!.op, false, false)).toBe(SUPERPROBE_COST);
    expect(actionMinPayload(getAction("send_nearest_neutral_planet")!.op, false, false)).toBe(1);
    expect(actionMinPayload(getAction("send_nearest_neutral_sun_from_sun")!.op, false, false)).toBe(1);
  });

  it("compounds the border toll into every floor for a picked target", () => {
    // The toll is taken before the conversion, so a picked target in another galaxy
    // needs ten times the payload — the same number the launch reducers gate on.
    expect(actionMinPayload(getAction("send_picked_target")!.op, true, true)).toBe(1000);
    expect(actionMinPayload(getAction("send_picked_target")!.op, false, true)).toBe(10);
    expect(actionMinPayload(getAction("send_picked_sun")!.op, false, true)).toBe(10);
  });

  it("reports a cross-border send the launcher would refuse as skipped", () => {
    const q = query({ action: "send_picked_target", actionValue: 100, targetId: 42n, targetIsSun: true });
    // In-galaxy 500 probes is five super-probes; across a border they arrive as 50.
    expect(actionOutcome(q, facts({ probes: 500 }))).toBe("change");
    expect(actionOutcome(q, facts({ probes: 500, targetCrossGalaxy: true }))).toBe("under-floor");
  });

  it("reports a cross-border relay under the threshold floor as skipped", () => {
    const q = query({ action: "relay_picked_target", actionValue: 100, targetId: 42n, targetIsSun: true });
    expect(actionOutcome(q, facts())).toBe("change");
    expect(actionOutcome(q, facts({ targetCrossGalaxy: true }))).toBe("under-floor");
    expect(actionOutcome({ ...q, actionValue: 1000 }, facts({ targetCrossGalaxy: true }))).toBe("change");
  });
});

describe("unclaimed-target actions", () => {
  const UNCLAIMED = [
    "send_nearest_neutral_planet",
    "send_nearest_neutral_sun",
    "send_nearest_neutral_sun_from_sun",
  ];

  it("hands the count to the server instead of guessing", () => {
    for (const id of UNCLAIMED) {
      expect(getAction(id)!.serverPreview, id).toBe(true);
    }
    // Everything the local evaluator can judge stays local.
    expect(getAction("send_nearest_sun")!.serverPreview).toBeUndefined();
  });

  it("still counts as a change without a locally known target", () => {
    // The client has no unclaimed bodies subscribed, so nearestTarget is always 0n.
    // Mirroring the server's zero-target no-op here would report a confident zero and
    // disable Apply, which is why these actions deliberately skip that guard.
    const b = facts({ probes: 50_000, nearestTarget: 0n });
    for (const id of UNCLAIMED) {
      expect(actionOutcome(query({ action: id, actionValue: 100 }), b), id).toBe("change");
    }
    // The friendly-sun send does mirror the server, because it can.
    expect(actionOutcome(query({ action: "send_nearest_sun", actionValue: 100 }), b)).toBe("noop");
  });

  it("applies the conversion floor of the tier it attacks", () => {
    const b = facts({ probes: 500 });
    // Planet→sun converts 100:1: 50 probes arrive as nothing.
    expect(actionOutcome(query({ action: "send_nearest_neutral_sun", actionValue: 10 }), b))
      .toBe("under-floor");
    expect(actionOutcome(query({ action: "send_nearest_neutral_sun", actionValue: 20 }), b))
      .toBe("change");
    // Planet→planet stays in tier, so 50 probes is a real attack.
    expect(actionOutcome(query({ action: "send_nearest_neutral_planet", actionValue: 10 }), b))
      .toBe("change");
  });

  it("needs no map pick and takes a percentage", () => {
    for (const id of UNCLAIMED) {
      const def = getAction(id)!;
      expect(def.target, id).toBeUndefined();
      expect(def.operand?.unit, id).toBe("%");
      expect(def.confirm, id).toBe(true);
    }
  });

  it("is turned off, so the panel never lists it and Apply refuses it", () => {
    for (const id of UNCLAIMED) {
      const def = getAction(id)!;
      expect(def.disabled, id).toBe(true);
      expect(actionsFor(def.subjects[0]).map((a) => a.id), id).not.toContain(id);
      expect(validate(query({ subject: def.subjects[0], action: id, actionValue: 50 })), id)
        .not.toBeNull();
    }
    // The rest of the registry is untouched.
    expect(getAction("send_nearest_sun")!.disabled).toBeUndefined();
  });

  it("costs no local spatial work", () => {
    // Unlike the friendly-sun actions, there is nothing in the cache to search.
    for (const id of UNCLAIMED) {
      expect(factNeeds(query({ action: id })).nearestTarget, id).toBe(false);
    }
    expect(factNeeds(query({ action: "send_nearest_sun" })).nearestTarget).toBe(true);
  });

  it("belongs to one subject each", () => {
    expect(getAction("send_nearest_neutral_planet")!.subjects).toEqual(["planet"]);
    expect(getAction("send_nearest_neutral_sun")!.subjects).toEqual(["planet"]);
    expect(getAction("send_nearest_neutral_sun_from_sun")!.subjects).toEqual(["sun"]);
  });
});

describe("tally", () => {
  it("separates matched, changed and skipped", () => {
    const bodies = [
      facts({ id: 1n, probes: 5000, hasUpgradeAuto: false }),
      facts({ id: 2n, probes: 5000, hasUpgradeAuto: true }), // matches, no-op
      facts({ id: 3n, probes: 10, hasUpgradeAuto: false }), // filtered out
    ];
    const q = query({ action: "set_upgrade_auto", filters: [cmp("probes_gt", 100)] });
    const { tally: counts, matches } = tally(q, bodies);
    expect(counts).toEqual({ matched: 2, changed: 1, skipped: 0 });
    expect(matches.map((m) => m.id)).toEqual([1n, 2n]);
  });

  it("counts below-floor sends separately from no-ops", () => {
    const bodies = [
      facts({ id: 1n, probes: 500, nearestTarget: 3n }), // 10% = 50, under floor
      facts({ id: 2n, probes: 5000, nearestTarget: 3n }), // 10% = 500, fine
      facts({ id: 3n, probes: 5000, nearestTarget: 0n }), // nowhere to send
    ];
    const q = query({ action: "send_nearest_sun", actionValue: 10 });
    expect(tally(q, bodies).tally).toEqual({ matched: 3, changed: 1, skipped: 1 });
  });
});

describe("encoding", () => {
  it("maps ids to the wire ops the server expects", () => {
    const q = query({
      subject: "planet",
      filters: [cmp("probes_gt", 100), flag("no_upgrade_auto")],
      action: "relay_nearest_sun",
      actionValue: 1000,
    });
    const wire = encode(q);
    expect(wire.subject).toBe(0);
    expect(wire.action).toBe(getAction("relay_nearest_sun")!.op);
    expect(wire.actionValue).toBe(1000);
    expect(wire.filters).toEqual([
      { op: getFilter("probes_gt")!.op, values: [100n] },
      { op: getFilter("no_upgrade_auto")!.op, values: [] },
    ]);
  });

  it("encodes the sun subject and its target", () => {
    const q = query({
      subject: "sun",
      action: "send_picked_sun",
      actionValue: 25,
      targetId: 88n,
      targetIsSun: true,
    });
    const wire = encode(q);
    expect(wire.subject).toBe(1);
    expect(wire.targetId).toBe(88n);
    expect(wire.targetIsSun).toBe(true);
  });

  it("truncates fractional operands rather than sending a float", () => {
    const wire = encode(query({ filters: [cmp("probes_gt", 100.9)] }));
    expect(wire.filters[0].values).toEqual([100n]);
  });
});
