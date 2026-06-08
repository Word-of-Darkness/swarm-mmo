import { DbConnection } from "./generated";
import RadialMenu from "./RadialMenu";
import type { RadialMenuItem } from "./RadialMenu";
import { upgradeCost, MAX_LEVEL, capacityForLevel } from "./constants";
import { computeProbes, computeSendCount, PRODUCTION_INTERVAL_MS } from "./gameLogic";

const SUN_RADIUS_GU = 8;

function getEffectiveStatsForPlanet(conn: DbConnection, planet: { positionX: number; positionY: number; level: number; ownerId: { toHexString(): string } | null | undefined }): [number, number] {
  const baseCap = capacityForLevel(planet.level);
  if (!planet.ownerId) return [PRODUCTION_INTERVAL_MS, baseCap];
  const ownerHex = planet.ownerId.toHexString();
  // The owner's clan (if any). Clan members share suns; clan-less owners use
  // only their own suns.
  let ownerClan: number | undefined;
  for (const m of conn.db.clan_member.iter()) {
    if (m.playerId.toHexString() === ownerHex) { ownerClan = Number(m.clanId); break; }
  }
  let nearSun = false;
  for (const sun of conn.db.sun.iter()) {
    if (!sun.ownerId) continue;
    const sunOwnerHex = sun.ownerId.toHexString();
    let friendly = sunOwnerHex === ownerHex;
    if (!friendly && ownerClan !== undefined) {
      for (const m of conn.db.clan_member.iter()) {
        if (m.playerId.toHexString() === sunOwnerHex) { friendly = Number(m.clanId) === ownerClan; break; }
      }
    }
    if (!friendly) continue;
    const dx = planet.positionX - sun.positionX;
    const dy = planet.positionY - sun.positionY;
    if (Math.sqrt(dx * dx + dy * dy) <= SUN_RADIUS_GU) { nearSun = true; break; }
  }
  if (!nearSun) return [PRODUCTION_INTERVAL_MS, baseCap];
  let conLevel = 0, capLevel = 0;
  for (const u of conn.db.player_upgrade.iter()) {
    if (u.playerId.toHexString() !== ownerHex) continue;
    if (u.upgradeType === 1) conLevel = u.level;
    else if (u.upgradeType === 2) capLevel = u.level;
  }
  const interval = conLevel > 0 ? Math.floor(PRODUCTION_INTERVAL_MS / (1 + 0.01 * conLevel)) : PRODUCTION_INTERVAL_MS;
  const cap = capLevel > 0 ? Math.floor(baseCap * (1 + 0.01 * capLevel)) : baseCap;
  return [interval, cap];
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
}: {
  min: number;
  max: number;
  x: number;
  y: number;
  onSend: (n: number) => void;
  onCancel: () => void;
  onAutomate: () => void;
  isAutomated: boolean;
}) {
  const autoLabel = isAutomated ? "Auto \u2713" : "Auto";
  // Clamp each percentage up to the minimum survivable count (matching the
  // quick-send path's computeSendCount). For far targets `min` is large, so a
  // raw 25/50/75% would die to attrition \u2014 clamping lets the player still send
  // a viable swarm instead of leaving the button dead. Buttons are only
  // disabled when the source genuinely can't reach the target (max < min).
  const outOfRange = max < min;
  const items: RadialMenuItem[] = [
    { label: "\u2715", action: onCancel },
    { label: "25%", action: () => onSend(computeSendCount(max, 25, min)), disabled: outOfRange },
    { label: "50%", action: () => onSend(computeSendCount(max, 50, min)), disabled: outOfRange },
    { label: "75%", action: () => onSend(computeSendCount(max, 75, min)), disabled: outOfRange },
    { label: "100%", action: () => onSend(max), disabled: outOfRange },
    { label: autoLabel, action: onAutomate, active: isAutomated },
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
  onSelect,
  isSelected,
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
  onSelect: (planetId: bigint) => void;
  isSelected: boolean;
}) {
  const planet = conn.db.planet.planetId.find(planetId);
  if (!planet) return null;

  const isMine = planet.ownerId?.toHexString() === myIdentity;
  if (!isMine) return null;

  // Live sub-tick probe estimate; the menu re-renders frequently so reading the
  // clock here is intentional (same computation as estimateSunProbes below).
  // eslint-disable-next-line react-hooks/purity
  const elapsedMs = Math.max(0, Date.now() - Number(planet.lastUpdateTick.toMillis()));
  const [effInterval, effCap] = getEffectiveStatsForPlanet(conn, planet);
  const probes = computeProbes(planet.probeCount, planet.level, true, elapsedMs, effInterval, effCap);
  const isMaxLevel = planet.level >= MAX_LEVEL;
  const cost = upgradeCost(planet.level);
  const canUpgrade = !isMaxLevel && probes >= cost;

  const autoLabel = isAutoUpgrade ? "Auto \u2713" : "Auto";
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
    },
    {
      label: "\u25EF",
      sublabel: isSelected ? "Sel \u2713" : "Select",
      action: () => onSelect(planetId),
      active: isSelected,
    },
  ];

  return <RadialMenu items={items} x={screenX} y={screenY} onClose={onClose} />;
}

// Cost of a Solar Discharge in super-probes. Must match SOLAR_DISCHARGE_COST on the
// server (server/spacetimedb/src/lib.rs).
const SOLAR_DISCHARGE_COST = 100;
// Cost of a Solar Surge in super-probes. Must match SOLAR_SURGE_COST on the server.
const SOLAR_SURGE_COST = 100;

// Available super-probes on an owned sun, extrapolated the same way the canvas displays
// them: capacity = sum of planet levels held by the owner's clan group within the sun's
// radius, then production applied since the last update tick.
function availableSuperProbes(
  conn: DbConnection,
  sun: { sunId: bigint; positionX: number; positionY: number; probeCount: number; lastUpdateTick: { toMillis(): number | bigint }; ownerId: { toHexString(): string } | null | undefined },
): number {
  const ownerId = sun.ownerId;
  if (!ownerId) return sun.probeCount;
  const ownerHex = ownerId.toHexString();
  // The owner's clan group (owner + clan members), if any.
  let ownerClan: number | undefined;
  for (const m of conn.db.clan_member.iter()) {
    if (m.playerId.toHexString() === ownerHex) { ownerClan = Number(m.clanId); break; }
  }
  const groupSet = new Set<string>([ownerHex]);
  if (ownerClan !== undefined) {
    for (const m of conn.db.clan_member.iter()) {
      if (Number(m.clanId) === ownerClan) groupSet.add(m.playerId.toHexString());
    }
  }
  let cap = 0;
  for (const planet of conn.db.planet.iter()) {
    if (!planet.ownerId) continue;
    if (!groupSet.has(planet.ownerId.toHexString())) continue;
    const dx = planet.positionX - sun.positionX;
    const dy = planet.positionY - sun.positionY;
    if (Math.sqrt(dx * dx + dy * dy) <= SUN_RADIUS_GU) cap += planet.level;
  }
  if (cap <= 0) return sun.probeCount;
  const elapsedMs = Math.max(0, Date.now() - Number(sun.lastUpdateTick.toMillis()));
  return computeProbes(sun.probeCount, 1, true, elapsedMs, PRODUCTION_INTERVAL_MS, cap);
}

export function SunRadialMenu({
  conn,
  sunId,
  screenX,
  screenY,
  myIdentity,
  onClose,
  onSelect,
  isSelected,
}: {
  conn: DbConnection;
  sunId: bigint;
  screenX: number;
  screenY: number;
  myIdentity: string;
  onClose: () => void;
  onSelect: (sunId: bigint) => void;
  isSelected: boolean;
}) {
  const sun = conn.db.sun.sun_id.find(sunId);
  if (!sun) return null;

  const isMine = sun.ownerId?.toHexString() === myIdentity;
  if (!isMine) return null;

  const probes = availableSuperProbes(conn, sun);
  const canDischarge = probes >= SOLAR_DISCHARGE_COST;
  const canSurge = probes >= SOLAR_SURGE_COST;

  const items: RadialMenuItem[] = [
    { label: "\u2715", action: onClose },
    {
      label: "\u25EF",
      sublabel: isSelected ? "Sel \u2713" : "Select",
      action: () => onSelect(sunId),
      active: isSelected,
    },
    {
      // Solar Discharge: halve the probes of all enemy planets within the sun's radius.
      label: "\u26A1",
      sublabel: canDischarge ? "Discharge" : `${SOLAR_DISCHARGE_COST}\u26A1`,
      action: canDischarge
        ? () => { conn.reducers.solarDischarge({ sunId }); onClose(); }
        : undefined,
      disabled: !canDischarge,
    },
    {
      // Solar Surge: double the probes of all friendly planets within the sun's radius.
      label: "\u2726",
      sublabel: canSurge ? "Surge" : `${SOLAR_SURGE_COST}\u26A1`,
      action: canSurge
        ? () => { conn.reducers.solarSurge({ sunId }); onClose(); }
        : undefined,
      disabled: !canSurge,
    },
  ];

  return <RadialMenu items={items} x={screenX} y={screenY} onClose={onClose} />;
}
