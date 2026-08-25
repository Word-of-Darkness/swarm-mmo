// The tech tree: which upgrades a player must already hold before a given one unlocks.
//
// Hand-written mirror of `tech_prerequisites` in server/spacetimedb/src/lib.rs, pinned
// against it by shared/fixtures/tech-tree.json (see techTree.parity.test.ts). The panel
// needs it to draw a locked row and say what would unlock it, which is a question the
// server only ever answers by refusing a purchase.
//
// Four branches, four roots, no shared trunk:
//
//   LOGISTICS      OFFENSE      DEFENSE       ECONOMY
//   Velocity       Assault      Defense       Construction
//     |              |             |            |
//   Navigation     Salvage      Toughness     Terraforming
//                                               |
//                                             Conversion
//
import { TECH_GATE_LEVELS } from "./balance.generated";

/** `upgrade_type` on the wire, as the panel and the server both index it. */
export const TECH_TYPE = {
  velocity: 0,
  construction: 1,
  defense: 2,
  toughness: 3,
  conversion: 4,
  assault: 5,
  salvage: 6,
  navigation: 7,
  terraforming: 8,
} as const;

/** What one upgrade needs before its first level can be bought. */
export interface TechRequirement {
  type: number;
  level: number;
}

const [FIRST, SECOND] = TECH_GATE_LEVELS;

const PREREQUISITES: Record<number, readonly TechRequirement[]> = {
  [TECH_TYPE.velocity]: [],
  [TECH_TYPE.construction]: [],
  [TECH_TYPE.defense]: [],
  [TECH_TYPE.assault]: [],
  [TECH_TYPE.navigation]: [{ type: TECH_TYPE.velocity, level: FIRST }],
  [TECH_TYPE.salvage]: [{ type: TECH_TYPE.assault, level: FIRST }],
  [TECH_TYPE.toughness]: [{ type: TECH_TYPE.defense, level: FIRST }],
  [TECH_TYPE.terraforming]: [{ type: TECH_TYPE.construction, level: FIRST }],
  [TECH_TYPE.conversion]: [{ type: TECH_TYPE.terraforming, level: SECOND }],
};

/** What `upgradeType` needs before its first level. Empty for the four branch roots. */
export function techPrerequisites(upgradeType: number): readonly TechRequirement[] {
  return PREREQUISITES[upgradeType] ?? [];
}

/**
 * The first prerequisite `levels` does not meet, or null.
 *
 * Mirrors the server's `unmet_tech_prerequisite`, including the part that decides when it is
 * asked: a prerequisite unlocks a tech rather than holding it open, so a player already
 * holding levels in one is never blocked, whatever the tree says today.
 */
export function unmetPrerequisite(
  upgradeType: number,
  currentLevel: number,
  levels: (type: number) => number,
): TechRequirement | null {
  if (currentLevel > 0) return null;
  return techPrerequisites(upgradeType).find((r) => levels(r.type) < r.level) ?? null;
}

/** The branch an upgrade belongs to, for grouping the panel. */
export const TECH_BRANCHES: ReadonlyArray<{ key: string; types: readonly number[] }> = [
  { key: "economy", types: [TECH_TYPE.construction, TECH_TYPE.terraforming, TECH_TYPE.conversion] },
  { key: "offense", types: [TECH_TYPE.assault, TECH_TYPE.salvage] },
  { key: "defense", types: [TECH_TYPE.defense, TECH_TYPE.toughness] },
  { key: "logistics", types: [TECH_TYPE.velocity, TECH_TYPE.navigation] },
];
