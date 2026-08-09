import { useState } from "react";
import { X, ChevronsUp, Repeat, Circle, CheckCircle2, Sparkles } from "lucide-react";
import { DbConnection } from "./generated";
import RadialMenu from "./RadialMenu";
import type { RadialMenuItem } from "./RadialMenu";
import RadialSlider from "./RadialSlider";
import IconButton from "./IconButton";
import { upgradeCost, MAX_LEVEL, productionPerTick, BLACK_HOLE_COLLAPSE_THRESHOLD, requiredFriendlySuns, CROSS_GALAXY_LOSS_PCT, PINK } from "./constants";
import { computeProbes, countGalaxySunControl, PRODUCTION_INTERVAL_MS } from "./gameLogic";
import { getAllianceHexes, isMeteorite } from "./dbHelpers";
import { useDbChange } from "./useDbChange";

const SUN_RADIUS_GU = 8;

// Returns [effectiveIntervalMs, effectiveRate] for a planet, applying the friendly-sun
// Construction (faster interval) bonus when near one. The rate is always the base rate,
// except on a meteorite, which produces nothing (mirror of the server's
// `effective_interval_and_rate`).
function getEffectiveStatsForPlanet(conn: DbConnection, planet: { planetId: bigint; positionX: number; positionY: number; level: number; ownerId: { toHexString(): string } | null | undefined }): [number, number] {
  if (isMeteorite(conn, planet.planetId)) return [PRODUCTION_INTERVAL_MS, 0];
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
  thresholdAuto = false,
  currentThreshold,
  thresholdMin = 10,
  thresholdMax = 1000,
  thresholdUnit = "probes",
  minPayload = 1,
  sendDisabled = false,
  automationDisabled = false,
  crossGalaxy = "none",
  arrivingAt,
}: {
  max: number;
  timeLabel?: string;
  x: number;
  y: number;
  onSend: (percent: number) => void;
  onCancel: () => void;
  /** Threshold is honored only when `thresholdAuto` is set (planet automation). */
  onAutomate: (threshold: number) => void;
  isAutomated: boolean;
  /** When true, the Auto toggle switches the slider into threshold-picking mode. */
  thresholdAuto?: boolean;
  /** Initial threshold for the slider when re-editing an existing automation. */
  currentThreshold?: number;
  /** Lower/upper bound of the threshold dial. */
  thresholdMin?: number;
  thresholdMax?: number;
  /** Unit shown under the threshold value (e.g. "probes", "super-probes"). */
  thresholdUnit?: string;
  /** Conversion floor: below this a per-source payload arrives as zero. For tiered
   *  targets (1000) the `~count` preview shows the arriving post-conversion units. */
  minPayload?: number;
  /** When true, no source can field one conversion unit — the percentage send is
   *  disabled (the Auto/threshold control stays reachable). */
  sendDisabled?: boolean;
  /** When true, the target cannot be automated at all and the Auto control is greyed
   *  out. Meteorites: they expire within the hour, so the server refuses them as an
   *  automation target. The percentage send stays available. */
  automationDisabled?: boolean;
  /** Whether the target lies in another galaxy than "all" / "some" / "none" of the
   *  selected sources. Anything but "none" raises the intergalactic loss warning. */
  crossGalaxy?: "none" | "some" | "all";
  /** Exact arriving unit count for a send percentage, summed over eligible sources and
   *  already accounting for the cross-galaxy loss and the `minPayload` conversion. Falls
   *  back to the aggregate estimate when omitted. */
  arrivingAt?: (percent: number) => number;
}) {
  // When `thresholdAuto`, the Auto toggle flips the dial into threshold-picking
  // mode; releasing then sets automation. Otherwise Auto is a one-tap toggle
  // (sun\u2192sun automation has no configurable probe threshold) and the slider only
  // ever picks a send percentage.
  const [auto, setAuto] = useState(false);
  const thresholdMode = thresholdAuto && auto;
  const mode = thresholdMode ? "threshold" : "percent";

  const centerLabel = (v: number) => {
    if (thresholdMode) {
      return (
        <>
          {v}
          <br />
          <span style={{ fontSize: 11, opacity: 0.8 }}>{thresholdUnit}</span>
        </>
      );
    }
    if (sendDisabled) {
      // No source can field one conversion unit \u2014 nothing to send. Auto stays reachable.
      return (
        <>
          {"\u2014"}
          <br />
          <span style={{ fontSize: 11, opacity: 0.8 }}>{`need \u2265${minPayload}`}</span>
        </>
      );
    }
    // For tiered targets the payload converts `minPayload`:1 on arrival, and an
    // intergalactic launch loses CROSS_GALAXY_LOSS_PCT% at the border — so preview what
    // actually lands, not the raw probes paid. `arrivingAt` does the exact per-source math
    // (the only way to be right for a selection that mixes galaxies); the aggregate
    // fallback covers callers that don't supply it.
    const count = v >= 100 ? max : Math.floor((max * v) / 100);
    const arriving = arrivingAt ? arrivingAt(v) : Math.floor(count / minPayload);
    return (
      <>
        {v}%
        <br />
        {/* Nothing would land at this percentage, so releasing here is refused (see
            `onCommit`). Say so in the readout rather than letting a release look like a
            launch that quietly did nothing. */}
        <span style={{ fontSize: 11, opacity: 0.8, color: arriving === 0 ? PINK : undefined }}>
          {arriving === 0 ? "nothing arrives" : `~${arriving}`}
          {timeLabel && arriving > 0 ? ` \u00b7 ${timeLabel}` : ""}
        </span>
      </>
    );
  };

  const handleAutoToggle = () => {
    if (!thresholdAuto) {
      // No threshold picking (sun\u2192sun) \u2014 toggle immediately like before.
      onAutomate(0);
      return;
    }
    if (isAutomated) {
      // Already automated \u2192 tapping Auto turns it off (the handler clears when
      // every source is already automated; the threshold arg is ignored).
      onAutomate(0);
      return;
    }
    // Not automated \u2192 reveal the threshold dial; releasing it sets automation.
    setAuto((a) => !a);
  };

  const onCommit = (v: number) => {
    if (thresholdMode) {
      onAutomate(v);
      return;
    }
    if (sendDisabled) return;
    // A percentage that lands nothing is refused rather than sent. The raw probes are
    // still debited server-side for a launch that converts to zero on arrival, so
    // releasing here would cost the player the swarm and change nothing on the map.
    if (arrivingAt && arrivingAt(v) === 0) return;
    onSend(v);
  };

  // Crossing a galaxy boundary destroys most of the swarm at launch. Warn before the player
  // commits — this is the single most expensive mistake available in the attack menu.
  // Shown in threshold mode too: an automated relay pays the toll on every firing.
  // Two lines rather than one: the single line ran off the side of a phone, and the
  // caption's height is fixed at two lines either way.
  const warning =
    crossGalaxy === "none" ? null : (
      <>
        <div style={{ color: PINK, fontWeight: 700 }}>
          {crossGalaxy === "all" ? "INTERGALACTIC" : "SOME SOURCES INTERGALACTIC"}
        </div>
        <div>{CROSS_GALAXY_LOSS_PCT}% lost in transit</div>
      </>
    );

  return (
    <RadialSlider
      // Key on mode so flipping percent → threshold remounts the dial, re-seeding it
      // from `currentThreshold` instead of carrying over the percent-mode position.
      key={mode}
      topLabel={warning}
      x={x}
      y={y}
      mode={mode}
      initialValue={thresholdMode ? currentThreshold ?? 1000 : 50}
      thresholdMin={thresholdMin}
      thresholdMax={thresholdMax}
      centerLabel={centerLabel}
      onCommit={onCommit}
      onCancel={onCancel}
      bottomControls={
        <>
          <IconButton icon={<X size={16} />} label="Cancel" size={44} onClick={onCancel} />
          <IconButton
            icon={<Repeat size={16} />}
            label={thresholdMode ? "Set" : "Auto"}
            size={44}
            active={isAutomated || thresholdMode}
            disabled={automationDisabled}
            title={automationDisabled ? "A meteorite expires within the hour and cannot be automated" : undefined}
            onClick={handleAutoToggle}
          />
        </>
      }
    />
  );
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

  const items: RadialMenuItem[] = [
    { icon: <X size={18} />, label: "Close", action: onClose },
    {
      icon: <ChevronsUp size={18} />,
      label: isMax ? "MAX" : "Upgrade",
      // The rim label fits one short word, so the probe cost goes in the caption
      // below the ring, same as the black hole's collapse gates.
      detail: isMax
        ? undefined
        : [`${Math.floor(probes).toLocaleString()} / ${cost.toLocaleString()} probes`],
      action: canUpgrade ? () => onUpgrade([planetId]) : undefined,
      disabled: !canUpgrade,
    },
    {
      icon: <Repeat size={18} />,
      label: "Auto",
      action: () => onAutoUpgrade([planetId]),
      active: isAutoUpgrade,
    },
    {
      icon: isSelected ? <CheckCircle2 size={18} /> : <Circle size={18} />,
      label: isSelected ? "Selected" : "Select",
      action: () => onSelect(planetId),
      active: isSelected,
    },
  ];

  return <RadialMenu items={items} x={screenX} y={screenY} onClose={onClose} />;
}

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
  // Suns and clan rosters both feed the collapse gate below, so re-render as they
  // stream in — the galaxy-wide sun subscription lands a moment after the menu opens.
  useDbChange([conn.db.black_hole, conn.db.sun, conn.db.clan_member]);

  const bh = conn.db.black_hole.galaxyId.find(galaxyId);
  if (!bh) return null;

  // Only the owner can act on the black hole.
  if (bh.ownerId?.toHexString() !== myIdentity) return null;

  // Two independent gates, mirroring the server's `collapse_eligibility`. Both must
  // pass. Both are reported as the Collapse button's `detail` rather than as its curved
  // rim label: the rim fits one short word, not "1,000/1,000 megaprobes".
  const megaprobes = bh.probeCount;
  const hasProbes = megaprobes >= BLACK_HOLE_COLLAPSE_THRESHOLD;

  const suns = [...conn.db.sun.iter()].map((s) => ({
    galaxyId: s.galaxyId,
    ownerHex: s.ownerId?.toHexString() ?? null,
  }));
  const { friendly, total } = countGalaxySunControl(
    suns,
    galaxyId,
    getAllianceHexes(conn, myIdentity),
  );
  const requiredSuns = requiredFriendlySuns(total);
  const hasSuns = friendly >= requiredSuns;

  const canCollapse = hasProbes && hasSuns;

  const items: RadialMenuItem[] = [
    { icon: <X size={18} />, label: "Close", action: onClose },
    {
      icon: <Sparkles size={18} />,
      label: "Collapse",
      detail: [
        `${megaprobes.toLocaleString()} / ${BLACK_HOLE_COLLAPSE_THRESHOLD.toLocaleString()} megaprobes`,
        `${friendly.toLocaleString()} / ${requiredSuns.toLocaleString()} suns`,
      ],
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
    { icon: <X size={18} />, label: "Close", action: onClose },
    {
      icon: isSelected ? <CheckCircle2 size={18} /> : <Circle size={18} />,
      label: isSelected ? "Selected" : "Select",
      action: () => onSelect(sunId),
      active: isSelected,
    },
  ];

  return <RadialMenu items={items} x={screenX} y={screenY} onClose={onClose} />;
}
