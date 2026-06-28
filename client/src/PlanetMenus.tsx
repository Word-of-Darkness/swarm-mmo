import { DbConnection } from "./generated";
import RadialMenu from "./RadialMenu";
import type { RadialMenuItem } from "./RadialMenu";
import { upgradeCost, MAX_LEVEL, productionPerTick } from "./constants";
import { computeProbes, PRODUCTION_INTERVAL_MS } from "./gameLogic";

const SUN_RADIUS_GU = 8;

// Returns [effectiveIntervalMs, effectiveRate] for a planet, applying the friendly-sun
// Construction (faster interval) bonus when near one. The rate is always the base rate.
function getEffectiveStatsForPlanet(conn: DbConnection, planet: { positionX: number; positionY: number; level: number; ownerId: { toHexString(): string } | null | undefined }): [number, number] {
  const baseRate = productionPerTick(planet.level);
  if (!planet.ownerId) return [PRODUCTION_INTERVAL_MS, baseRate];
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
  if (!nearSun) return [PRODUCTION_INTERVAL_MS, baseRate];
  let conLevel = 0;
  for (const u of conn.db.player_upgrade.iter()) {
    if (u.playerId.toHexString() !== ownerHex) continue;
    if (u.upgradeType === 1) conLevel = u.level;
  }
  const interval = conLevel > 0 ? Math.floor(PRODUCTION_INTERVAL_MS / (1 + 0.01 * conLevel)) : PRODUCTION_INTERVAL_MS;
  return [interval, baseRate];
}

export function AttackRadialMenu({
  max,
  timeLabel,
  x,
  y,
  onSend,
  onCancel,
  onAutomate,
  isAutomated,
}: {
  max: number;
  timeLabel?: string;
  x: number;
  y: number;
  onSend: (percent: number) => void;
  onCancel: () => void;
  onAutomate: () => void;
  isAutomated: boolean;
}) {
  const autoLabel = isAutomated ? "Auto \u2713" : "Auto";
  // onSend reports the chosen percentage; the caller applies it to each selected
  // source individually. Every target is reachable now (no attrition), so buttons
  // are disabled only when there are no probes to send at all.
  const noProbes = max < 1;
  const items: RadialMenuItem[] = [
    { label: "\u2715", action: onCancel },
    { label: "25%", action: () => onSend(25), disabled: noProbes },
    { label: "50%", action: () => onSend(50), disabled: noProbes },
    { label: "75%", action: () => onSend(75), disabled: noProbes },
    { label: "100%", action: () => onSend(100), disabled: noProbes },
    { label: autoLabel, action: onAutomate, active: isAutomated },
  ];

  return <RadialMenu items={items} x={x} y={y} onClose={onCancel} centerLabel={timeLabel} />;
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

  // Upgrade / Auto act on the clicked planet only. (Group actions go through the
  // attack/send menu now; this management menu is per-planet.)
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const isMax = planet.level >= MAX_LEVEL;
  const cost = upgradeCost(planet.level);
  const elapsedMs = Math.max(0, now - Number(planet.lastUpdateTick.toMillis()));
  const [effInterval, effRate] = getEffectiveStatsForPlanet(conn, planet);
  const probes = computeProbes(planet.probeCount, planet.level, true, elapsedMs, effInterval, effRate);
  const canUpgrade = !isMax && probes >= cost;

  const isAutoUpgrade = !!conn.db.upgrade_automation.planetId.find(planetId);
  const isSelected = selectedPlanetIds.includes(planetId);

  const autoLabel = isAutoUpgrade ? "Auto \u2713" : "Auto";
  const items: RadialMenuItem[] = [
    { label: "\u2715", action: onClose },
    {
      label: "\u2B06",
      sublabel: isMax ? "MAX" : `${cost}`,
      action: canUpgrade ? () => onUpgrade([planetId]) : undefined,
      disabled: !canUpgrade,
    },
    {
      label: autoLabel,
      action: () => onAutoUpgrade([planetId]),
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

// Megaprobes the black hole's owner needs to collapse it (mirror of the server
// BLACK_HOLE_COLLAPSE_THRESHOLD).
const BLACK_HOLE_COLLAPSE_THRESHOLD = 1000;

export function BlackHoleRadialMenu({
  conn,
  galaxyId,
  screenX,
  screenY,
  myIdentity,
  onClose,
  onCollapse,
}: {
  conn: DbConnection;
  galaxyId: bigint;
  screenX: number;
  screenY: number;
  myIdentity: string;
  onClose: () => void;
  onCollapse: (galaxyId: bigint) => void;
}) {
  const bh = conn.db.black_hole.galaxyId.find(galaxyId);
  if (!bh) return null;

  // Only the owner can act on the black hole.
  if (bh.ownerId?.toHexString() !== myIdentity) return null;

  const megaprobes = bh.probeCount;
  const canCollapse = megaprobes >= BLACK_HOLE_COLLAPSE_THRESHOLD;

  const items: RadialMenuItem[] = [
    { label: "✕", action: onClose },
    {
      label: "✨", // collapse
      sublabel: `${megaprobes}/${BLACK_HOLE_COLLAPSE_THRESHOLD}`,
      action: canCollapse ? () => onCollapse(galaxyId) : undefined,
      disabled: !canCollapse,
    },
  ];

  return <RadialMenu items={items} x={screenX} y={screenY} onClose={onClose} centerLabel="Black Hole" />;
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

  const isSelected = selectedSunIds.includes(sunId);

  const items: RadialMenuItem[] = [
    { label: "\u2715", action: onClose },
    {
      label: "\u25EF",
      sublabel: isSelected ? "Sel \u2713" : "Select",
      action: () => onSelect(sunId),
      active: isSelected,
    },
  ];

  return <RadialMenu items={items} x={screenX} y={screenY} onClose={onClose} />;
}
