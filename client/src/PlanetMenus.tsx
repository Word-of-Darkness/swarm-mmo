import { DbConnection } from "./generated";
import RadialMenu from "./RadialMenu";
import type { RadialMenuItem } from "./RadialMenu";
import { upgradeCost, MAX_LEVEL, capacityForLevel } from "./constants";
import { computeProbes, PRODUCTION_INTERVAL_MS } from "./gameLogic";

const SUN_RADIUS_GU = 8;

// Lucide icons (inlined to avoid adding a dependency, matching the SVG style used
// elsewhere in the app). "zap" for Solar Discharge, "sparkles" for Solar Surge.
function ZapIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: "block" }}>
      <path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z" />
    </svg>
  );
}
function SparklesIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: "block" }}>
      <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
      <path d="M20 3v4" />
      <path d="M22 5h-4" />
      <path d="M4 17v2" />
      <path d="M5 18H3" />
    </svg>
  );
}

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
  onSend: (percent: number) => void;
  onCancel: () => void;
  onAutomate: () => void;
  isAutomated: boolean;
}) {
  const autoLabel = isAutomated ? "Auto \u2713" : "Auto";
  // onSend reports the chosen percentage; the caller applies it to each selected
  // source individually (clamping to that source's own survivable minimum). For
  // far targets `min` is large, so the caller clamps up to the minimum survivable
  // count. Buttons are only disabled when no source can reach the target
  // (aggregate max < min).
  const outOfRange = max < min;
  const items: RadialMenuItem[] = [
    { label: "\u2715", action: onCancel },
    { label: "25%", action: () => onSend(25), disabled: outOfRange },
    { label: "50%", action: () => onSend(50), disabled: outOfRange },
    { label: "75%", action: () => onSend(75), disabled: outOfRange },
    { label: "100%", action: () => onSend(100), disabled: outOfRange },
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
  onSelect,
  selectedPlanetIds,
}: {
  conn: DbConnection;
  planetId: bigint;
  screenX: number;
  screenY: number;
  myIdentity: string;
  onUpgrade: (planetIds: bigint[]) => void;
  onClose: () => void;
  onAutoUpgrade: (planetIds: bigint[]) => void;
  onSelect: (planetId: bigint) => void;
  selectedPlanetIds: bigint[];
}) {
  const planet = conn.db.planet.planetId.find(planetId);
  if (!planet) return null;

  const isMine = planet.ownerId?.toHexString() === myIdentity;
  if (!isMine) return null;

  // The menu acts on the whole selection if there is one; otherwise on the
  // clicked planet alone. (The Select button always toggles the clicked planet.)
  const effectiveSet = selectedPlanetIds.length > 0 ? selectedPlanetIds : [planetId];

  // For each planet in the set, compute its live probe estimate, upgrade cost and
  // affordability. Sum the cost across all non-max planets; collect the subset
  // that can actually be upgraded now (non-max & affordable).
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  let totalCost = 0;
  let nonMaxCount = 0;
  const upgradeable: bigint[] = [];
  for (const id of effectiveSet) {
    const p = conn.db.planet.planetId.find(id);
    if (!p) continue;
    if (p.level >= MAX_LEVEL) continue;
    nonMaxCount++;
    const cost = upgradeCost(p.level);
    totalCost += cost;
    const elapsedMs = Math.max(0, now - Number(p.lastUpdateTick.toMillis()));
    const [effInterval, effCap] = getEffectiveStatsForPlanet(conn, p);
    const probes = computeProbes(p.probeCount, p.level, true, elapsedMs, effInterval, effCap);
    if (probes >= cost) upgradeable.push(id);
  }
  const allMax = nonMaxCount === 0;
  const canUpgrade = upgradeable.length > 0;

  // Auto highlight is on only when every planet in the set is automated.
  const isAutoUpgrade = effectiveSet.every((id) => !!conn.db.upgrade_automation.planetId.find(id));
  const isSelected = selectedPlanetIds.includes(planetId);

  const autoLabel = isAutoUpgrade ? "Auto \u2713" : "Auto";
  const items: RadialMenuItem[] = [
    { label: "\u2715", action: onClose },
    {
      label: "\u2B06",
      sublabel: allMax ? "MAX" : `${totalCost}`,
      action: canUpgrade ? () => onUpgrade(upgradeable) : undefined,
      disabled: !canUpgrade,
    },
    {
      label: autoLabel,
      action: () => onAutoUpgrade(effectiveSet),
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
  selectedSunIds,
}: {
  conn: DbConnection;
  sunId: bigint;
  screenX: number;
  screenY: number;
  myIdentity: string;
  onClose: () => void;
  onSelect: (sunId: bigint) => void;
  selectedSunIds: bigint[];
}) {
  const sun = conn.db.sun.sun_id.find(sunId);
  if (!sun) return null;

  const isMine = sun.ownerId?.toHexString() === myIdentity;
  if (!isMine) return null;

  // The menu acts on the whole selection if there is one; otherwise on the
  // clicked sun alone. (The Select button always toggles the clicked sun.)
  const effectiveSet = selectedSunIds.length > 0 ? selectedSunIds : [sunId];

  // Suns in the set that can afford each action right now.
  const dischargeable: bigint[] = [];
  const surgeable: bigint[] = [];
  for (const id of effectiveSet) {
    const s = conn.db.sun.sun_id.find(id);
    if (!s) continue;
    const probes = availableSuperProbes(conn, s);
    if (probes >= SOLAR_DISCHARGE_COST) dischargeable.push(id);
    if (probes >= SOLAR_SURGE_COST) surgeable.push(id);
  }
  const canDischarge = dischargeable.length > 0;
  const canSurge = surgeable.length > 0;
  const isSelected = selectedSunIds.includes(sunId);

  const items: RadialMenuItem[] = [
    { label: "\u2715", action: onClose },
    {
      label: "\u25EF",
      sublabel: isSelected ? "Sel \u2713" : "Select",
      action: () => onSelect(sunId),
      active: isSelected,
    },
    {
      // Solar Discharge: halve the probes of all enemy planets within each sun's radius.
      label: <ZapIcon />,
      sublabel: canDischarge ? "Discharge" : `${SOLAR_DISCHARGE_COST}`,
      action: canDischarge
        ? () => { for (const id of dischargeable) conn.reducers.solarDischarge({ sunId: id }); onClose(); }
        : undefined,
      disabled: !canDischarge,
    },
    {
      // Solar Surge: double the probes of all friendly planets within each sun's radius.
      label: <SparklesIcon />,
      sublabel: canSurge ? "Surge" : `${SOLAR_SURGE_COST}`,
      action: canSurge
        ? () => { for (const id of surgeable) conn.reducers.solarSurge({ sunId: id }); onClose(); }
        : undefined,
      disabled: !canSurge,
    },
  ];

  return <RadialMenu items={items} x={screenX} y={screenY} onClose={onClose} />;
}
