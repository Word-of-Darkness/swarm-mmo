import { DbConnection } from "./generated";
import RadialMenu from "./RadialMenu";
import type { RadialMenuItem } from "./RadialMenu";
import { upgradeCost, capacityForLevel, MAX_LEVEL } from "./constants";

const PRODUCTION_INTERVAL_MS = 60000;

/** Client-side mirror of server apply_production logic */
export function computeProbes(planet: { probeCount: number; level: number; ownerId: unknown; lastUpdateTick: { toMillis(): bigint } }, now: number, hibernating?: boolean): number {
  if (hibernating) return planet.probeCount;
  const cap = capacityForLevel(planet.level);
  let count = planet.probeCount;
  const lastTickMs = Number(planet.lastUpdateTick.toMillis());
  const elapsedMs = Math.max(0, now - lastTickMs);
  const fullTicks = Math.floor(elapsedMs / PRODUCTION_INTERVAL_MS);
  if (fullTicks > 0 && planet.ownerId != null) {
    if (count > cap) {
      // Adaptive decay: rate increases the further over capacity
      for (let i = 0; i < fullTicks; i++) {
        if (count <= cap) break;
        const rate = Math.floor((count - 1) / cap);
        count = Math.max(cap, count - rate);
      }
    } else {
      count = Math.min(cap, count + fullTicks);
    }
  }
  return count;
}

export function AttackRadialMenu({
  min,
  max,
  x,
  y,
  onSend,
  onCancel,
  onAutomate,
  isAutomated,
  isPremium,
}: {
  min: number;
  max: number;
  x: number;
  y: number;
  onSend: (n: number) => void;
  onCancel: () => void;
  onAutomate: () => void;
  isAutomated: boolean;
  isPremium: boolean;
}) {
  const autoLabel = isAutomated ? "Auto \u2713" : isPremium ? "Auto" : "Auto \u2605";
  const send25 = Math.floor(max * 0.25);
  const send50 = Math.floor(max * 0.5);
  const send75 = Math.floor(max * 0.75);
  const items: RadialMenuItem[] = [
    { label: "\u2715", action: onCancel },
    { label: "25%", action: () => onSend(send25), disabled: send25 < min },
    { label: "50%", action: () => onSend(send50), disabled: send50 < min },
    { label: "75%", action: () => onSend(send75), disabled: send75 < min },
    { label: "100%", action: () => onSend(max), disabled: max < min },
    { label: autoLabel, action: onAutomate, active: isAutomated, disabled: !isPremium },
  ];

  return <RadialMenu items={items} x={x} y={y} onClose={onCancel} />;
}

export function PlanetRadialMenu({
  conn,
  planetId,
  screenX,
  screenY,
  myIdentity,
  onUpgrade,
  onClose,
  onAutoUpgrade,
  isAutoUpgrade,
  isPremium,
}: {
  conn: DbConnection;
  planetId: bigint;
  screenX: number;
  screenY: number;
  myIdentity: string;
  onUpgrade: (planetId: bigint) => void;
  onClose: () => void;
  onAutoUpgrade: (planetId: bigint) => void;
  isAutoUpgrade: boolean;
  isPremium: boolean;
}) {
  const planet = conn.db.planet.planetId.find(planetId);
  if (!planet) return null;

  const isMine = planet.ownerId?.toHexString() === myIdentity;
  if (!isMine) return null;

  const probes = computeProbes(planet, Date.now());
  const isMaxLevel = planet.level >= MAX_LEVEL;
  const cost = upgradeCost(planet.level);
  const canUpgrade = !isMaxLevel && probes >= cost;

  const autoLabel = isAutoUpgrade ? "Auto \u2713" : isPremium ? "Auto" : "Auto \u2605";
  const items: RadialMenuItem[] = [
    { label: "\u2715", action: onClose },
    {
      label: "\u2B06",
      sublabel: isMaxLevel ? "MAX" : `${cost}`,
      action: canUpgrade ? () => onUpgrade(planetId) : undefined,
      disabled: !canUpgrade,
    },
    {
      label: autoLabel,
      action: () => onAutoUpgrade(planetId),
      active: isAutoUpgrade,
      disabled: !isPremium,
    },
  ];

  return <RadialMenu items={items} x={screenX} y={screenY} onClose={onClose} />;
}
