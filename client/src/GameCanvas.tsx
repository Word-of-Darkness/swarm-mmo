import { useEffect, useRef, useCallback, useState, forwardRef, useImperativeHandle } from "react";
import { X } from "lucide-react";
import { DbConnection } from "./generated";
import type { Meteorite } from "./generated/types";
import { updateChunkSubscriptions, updatePinnedSubscriptions, updateGalaxySunSubscription } from "./db";
import { AttackRadialMenu, PlanetRadialMenu, SunRadialMenu } from "./PlanetMenus";
import {
  GRID_UNIT,
  BG_COLOR,
  GRID_COLOR,
  CYAN,
  PINK,
  NEUTRAL_COLOR,
  NEUTRAL_RING,
  NEUTRAL_TEXT,
  FONT_FAMILY,
  MAX_LEVEL,
  SUPERPROBE_COST,
  MEGAPROBE_COST,
  radiusForLevel,
  productionPerTick,
  upgradeCost,
  hueToColor,
  strategicColor,
  GALAXY_VIEW_ZOOM,
  sunEnergyPerTick,
  METEORITE_COLOR,
  METEORITE_LIFETIME_MS,
  type StrategicRelation,
} from "./constants";
import {
  computeProbes,
  computeSwarmProgress,
  computeSwarmHeadPosition,
  computeProductionFraction,
  computeSendCount,
  computeTravelTimeMs,
  formatTravelTime,
  galaxyCenterFor,
  applyCrossGalaxyLoss,
  PRODUCTION_INTERVAL_MS,
} from "./gameLogic";
import { getAnimation } from "./animations";
import ConfirmDialog from "./ConfirmDialog";
import { BlackHoleRadialMenu } from "./PlanetMenus";
import { ATTACK, type AttackDescriptor } from "./attackControls";

// Build the travel-time label for an attack menu: the spread across non-empty
// sources. Speed depends on each source's distance from the galaxy center (not on
// send count), so the spread reflects differing source distances. `velMult` is the
// per-source Velocity bonus (1 for sun swarms). Returns a single value when all
// sources match, else "min–max".
function travelTimeRangeLabel(
  sources: Array<{ max: number; distGU: number; velMult: number; sourceX: number; sourceY: number; cx?: number; cy?: number }>,
  minPayload = 1,
): string {
  const times = sources
    .filter((s) => s.max >= minPayload)
    .map((s) => computeTravelTimeMs(s.distGU, s.sourceX, s.sourceY, s.cx ?? 0, s.cy ?? 0) / s.velMult);
  if (times.length === 0) return "";
  const lo = Math.min(...times);
  const hi = Math.max(...times);
  const loStr = formatTravelTime(lo);
  const hiStr = formatTravelTime(hi);
  return loStr === hiStr ? loStr : `${loStr}–${hiStr}`;
}

const SUN_RADIUS_GU = 8; // Sun influence radius in grid units
const SUN_BODY_RADIUS_PX = Math.min(GRID_UNIT * 0.95, radiusForLevel(MAX_LEVEL) + 8);
const MIN_ZOOM = 0.001; // low enough to fit many galaxies on screen at once
const MAX_ZOOM = 5;
const ZOOMED_OUT_GRID_THRESHOLD = 0.12;
// In the galaxy-cluster view, suns/black holes are floored to this many *screen* pixels
// (dividing by zoom) so each galaxy still reads as a cluster of dots when zoomed far out.
const GALAXY_ENTITY_MIN_PX = 3;

// Precomputed canvas fonts. A planet's radius is a pure function of its level and
// a sun's radius is constant, so these label fonts never change — building the
// template string (and forcing the canvas to reparse the font) for every entity
// on every frame was pure overhead. Indexed by level for planets.
// Shared label scaling so planets and suns look identical at a given body radius.
// Only the primary number (probe / super-probe count, drawn at the body centre) is
// rendered now; it uses ONE size formula for both entity types — the only difference
// between a planet and a sun label is the body radius fed in. The size has a floor so it
// stays legible on the smallest planets, even when zoomed out (the scene scales uniformly).
const PROBE_PX = (r: number) => Math.max(12, r * 0.55);
const PROBE_FONT = (r: number) => `${PROBE_PX(r)}px ${FONT_FAMILY}`;
const PLANET_PROBE_FONT_BY_LEVEL: string[] = [];
for (let lvl = 0; lvl <= MAX_LEVEL; lvl++) {
  PLANET_PROBE_FONT_BY_LEVEL[lvl] = PROBE_FONT(radiusForLevel(lvl));
}
const SUN_PROBE_FONT = PROBE_FONT(SUN_BODY_RADIUS_PX);

/**
 * Aggregates derived from the clan/sun/planet tables that are expensive to
 * recompute. Cached per-frame behind a dirty flag and rebuilt only when the
 * underlying tables change, instead of every animation frame.
 */
interface DerivedData {
  /** player identity hex -> clan id */
  playerClanMap: Map<string, number>;
  /** player identity hex -> { velocity, construction } upgrade levels */
  playerUpgrades: Map<string, { velocity: number; construction: number }>;
  /** clan id -> positions of suns owned by that clan */
  clanSuns: Map<number, Array<{ x: number; y: number }>>;
  /** owner hex -> positions of suns owned by clan-less ("solo") players */
  soloSuns: Map<string, Array<{ x: number; y: number }>>;
  /** clan id -> set of member identity hexes */
  clanMemberSets: Map<number, Set<string>>;
  /** my identity + clanmates (for sun control indicator) */
  myGroup: Set<string>;
  /** sun id -> aggregated planet levels within its radius */
  sunStats: Map<bigint, { total: number; controlled: number; ownerGroup: number }>;
  /** "posX,posY" -> planet owner hex (null if unowned). For zoomed-out maps. */
  planetOwnerHexByPos: Map<string, string | null>;
  /** planet id -> grid position. For zoomed-out logistics automation lines. */
  planetPosById: Map<bigint, { x: number; y: number }>;
  /** "posX,posY" -> sun owner hex (null if unowned). For zoomed-out maps. */
  sunOwnerHexByPos: Map<string, string | null>;
  /** sun id -> grid position. For zoomed-out logistics automation lines. */
  sunPosById: Map<bigint, { x: number; y: number }>;
  /** planet id -> its meteorite row, for the planets that are meteorites. */
  meteoriteByPlanetId: Map<bigint, Meteorite>;
}

function buildDerivedData(conn: DbConnection, myIdentity: string): DerivedData {
  // Per-player upgrade levels: owner hex -> { velocity, construction }
  const playerUpgrades = new Map<string, { velocity: number; construction: number }>();
  for (const u of conn.db.player_upgrade.iter()) {
    const hex = u.playerId.toHexString();
    const entry = playerUpgrades.get(hex) || { velocity: 0, construction: 0 };
    if (u.upgradeType === 0) entry.velocity = u.level;
    else if (u.upgradeType === 1) entry.construction = u.level;
    playerUpgrades.set(hex, entry);
  }

  // Player -> clan id, and clan id -> member set
  const playerClanMap = new Map<string, number>();
  const clanMemberSets = new Map<number, Set<string>>();
  for (const m of conn.db.clan_member.iter()) {
    const hex = m.playerId.toHexString();
    const cid = Number(m.clanId);
    playerClanMap.set(hex, cid);
    let s = clanMemberSets.get(cid);
    if (!s) { s = new Set(); clanMemberSets.set(cid, s); }
    s.add(hex);
  }

  // Friendly suns: grouped per clan for clan members, and per owner for
  // clan-less players (so soloists still benefit from their own suns).
  const clanSuns = new Map<number, Array<{ x: number; y: number }>>();
  const soloSuns = new Map<string, Array<{ x: number; y: number }>>();
  for (const sun of conn.db.sun.iter()) {
    if (!sun.ownerId) continue;
    const ownerHex = sun.ownerId.toHexString();
    const sunOwnerClan = playerClanMap.get(ownerHex);
    if (sunOwnerClan !== undefined) {
      const arr = clanSuns.get(sunOwnerClan) || [];
      arr.push({ x: sun.positionX, y: sun.positionY });
      clanSuns.set(sunOwnerClan, arr);
    } else {
      const arr = soloSuns.get(ownerHex) || [];
      arr.push({ x: sun.positionX, y: sun.positionY });
      soloSuns.set(ownerHex, arr);
    }
  }

  // My group (me + clanmates)
  const myGroup = new Set<string>([myIdentity]);
  const myClanId = playerClanMap.get(myIdentity);
  if (myClanId !== undefined) {
    const s = clanMemberSets.get(myClanId);
    if (s) for (const h of s) myGroup.add(h);
  }

  // Position/owner lookup maps used by the zoomed-out strategic/logistics views.
  // Previously rebuilt from scratch every animation frame; cached here behind the
  // same dirty flag (invalidated on planet/sun changes) so they rebuild only when
  // the underlying tables actually change.
  const planetOwnerHexByPos = new Map<string, string | null>();
  const planetPosById = new Map<bigint, { x: number; y: number }>();
  for (const p of conn.db.planet.iter()) {
    planetOwnerHexByPos.set(`${p.positionX},${p.positionY}`, p.ownerId ? p.ownerId.toHexString() : null);
    planetPosById.set(p.planetId, { x: p.positionX, y: p.positionY });
  }
  const sunOwnerHexByPos = new Map<string, string | null>();
  const sunPosById = new Map<bigint, { x: number; y: number }>();

  // Meteorites are subscribed whole, so this map is complete even for planets
  // outside the current chunk subscription.
  const meteoriteByPlanetId = new Map<bigint, Meteorite>();
  for (const m of conn.db.meteorite.iter()) {
    meteoriteByPlanetId.set(m.planetId, m);
  }

  // Per-sun planet stats (total / controlled-by-my-group / owner-group levels).
  const sunStats = new Map<bigint, { total: number; controlled: number; ownerGroup: number }>();
  for (const sun of conn.db.sun.iter()) {
    sunOwnerHexByPos.set(`${sun.positionX},${sun.positionY}`, sun.ownerId ? sun.ownerId.toHexString() : null);
    sunPosById.set(sun.sunId, { x: sun.positionX, y: sun.positionY });
    let total = 0, controlled = 0, ownerGroup = 0;
    let ownerGroupSet: Set<string> | undefined;
    if (sun.ownerId) {
      const ownerHex = sun.ownerId.toHexString();
      const ownerClan = playerClanMap.get(ownerHex);
      if (ownerClan !== undefined) ownerGroupSet = clanMemberSets.get(ownerClan);
      if (!ownerGroupSet) ownerGroupSet = new Set([ownerHex]);
    }
    for (const planet of conn.db.planet.iter()) {
      const dx = planet.positionX - sun.positionX;
      const dy = planet.positionY - sun.positionY;
      if (Math.abs(dx) > SUN_RADIUS_GU || Math.abs(dy) > SUN_RADIUS_GU) continue;
      if (Math.sqrt(dx * dx + dy * dy) > SUN_RADIUS_GU) continue;
      total += planet.level;
      if (planet.ownerId) {
        const pHex = planet.ownerId.toHexString();
        if (myGroup.has(pHex)) controlled += planet.level;
        if (ownerGroupSet && ownerGroupSet.has(pHex)) ownerGroup += planet.level;
      }
    }
    sunStats.set(sun.sunId, { total, controlled, ownerGroup });
  }

  return {
    playerClanMap, playerUpgrades, clanSuns, soloSuns, clanMemberSets, myGroup, sunStats,
    planetOwnerHexByPos, planetPosById, sunOwnerHexByPos, sunPosById, meteoriteByPlanetId,
  };
}

/**
 * Friendly suns whose radius confers a tech bonus to a planet owned by `ownerHex`.
 * Clan members share their clan's suns; clan-less players use their own suns.
 */
function friendlySunsForOwner(
  derived: DerivedData,
  ownerHex: string,
): Array<{ x: number; y: number }> | undefined {
  const clanId = derived.playerClanMap.get(ownerHex);
  if (clanId !== undefined) return derived.clanSuns.get(clanId);
  return derived.soloSuns.get(ownerHex);
}

/**
 * Effective production interval and rate for a planet, derived from cached
 * upgrade/sun aggregates. Returns [interval, rate]; base values for unowned
 * planets or owners not near a friendly sun. The rate is always the base rate;
 * only the Construction upgrade (interval) varies near a friendly sun.
 */
function effectiveStats(
  derived: DerivedData,
  planet: { positionX: number; positionY: number; level: number; ownerId: { toHexString(): string } | null | undefined },
): [number, number] {
  const base = productionPerTick(planet.level);
  if (!planet.ownerId) return [PRODUCTION_INTERVAL_MS, base];
  const ownerHex = planet.ownerId.toHexString();
  const suns = friendlySunsForOwner(derived, ownerHex);
  if (!suns) return [PRODUCTION_INTERVAL_MS, base];
  let nearSun = false;
  for (const s of suns) {
    const dx = planet.positionX - s.x;
    const dy = planet.positionY - s.y;
    if (Math.sqrt(dx * dx + dy * dy) <= SUN_RADIUS_GU) { nearSun = true; break; }
  }
  if (!nearSun) return [PRODUCTION_INTERVAL_MS, base];
  const up = derived.playerUpgrades.get(ownerHex);
  const interval = up && up.construction > 0
    ? Math.floor(PRODUCTION_INTERVAL_MS / (1 + 0.005 * up.construction))
    : PRODUCTION_INTERVAL_MS;
  return [interval, base];
}

/**
 * Velocity travel-time multiplier for a planet, mirroring the server: the Velocity
 * upgrade (`1 + 0.01·level`) only applies when the planet is near a friendly sun.
 * Returns 1 otherwise. Sun swarms get no velocity bonus (server matches).
 */
function velocityMultiplier(
  derived: DerivedData,
  planet: { positionX: number; positionY: number; ownerId: { toHexString(): string } | null | undefined },
): number {
  if (!planet.ownerId) return 1;
  const ownerHex = planet.ownerId.toHexString();
  const suns = friendlySunsForOwner(derived, ownerHex);
  if (!suns) return 1;
  let nearSun = false;
  for (const s of suns) {
    const dx = planet.positionX - s.x;
    const dy = planet.positionY - s.y;
    if (Math.sqrt(dx * dx + dy * dy) <= SUN_RADIUS_GU) { nearSun = true; break; }
  }
  if (!nearSun) return 1;
  const vel = derived.playerUpgrades.get(ownerHex)?.velocity ?? 0;
  return 1 + 0.01 * vel;
}

interface Camera {
  x: number;
  y: number;
  zoom: number;
}

interface DragState {
  type: "pan" | "launch" | "selectRect";
  startScreenX: number;
  startScreenY: number;
  sourcePlanetId?: bigint;
  sourceSunId?: bigint;
  // The galaxy whose black hole was clicked (for opening its collapse menu).
  sourceBlackHoleGalaxyId?: bigint;
  sourceWorldX?: number;
  sourceWorldY?: number;
  currentScreenX: number;
  currentScreenY: number;
}

/** A body picked on the map, used as the target of a Command Center action. */
export interface PickedBody {
  id: bigint;
  isSun: boolean;
  x: number;
  y: number;
}

export interface GameCanvasHandle {
  focusPlayer: () => void;
  focusIdentity: (identity: string) => void;
  focusPlanet: (x: number, y: number) => void;
  /** Replace the map selection with these ids, pinning them so off-screen ones stay
   *  subscribed. This is how a Command Center query result reaches the existing
   *  selection toolbar. */
  selectBodies: (kind: "planet" | "sun", ids: bigint[]) => void;
  /** The single body currently selected on the map, or null when the selection is
   *  empty or holds more than one. Reading the selection is what lets the panel take
   *  a target without a separate picking mode. */
  getPickedBody: () => PickedBody | null;
}

interface Props {
  conn: DbConnection;
  myIdentity: string;
  onPlayerSelect?: (identity: string) => void;
  onZoomStateChange?: (isZoomedOut: boolean) => void;
}

const GameCanvas = forwardRef<GameCanvasHandle, Props>(function GameCanvas({ conn, myIdentity, onPlayerSelect, onZoomStateChange }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cameraRef = useRef<Camera>({ x: 0, y: 0, zoom: 1 });
  const dragRef = useRef<DragState | null>(null);
  // Source of an in-progress drag-launch, pinned alongside the selection so it
  // stays subscribed if the camera pans/zooms out mid-drag (see refreshPins).
  const dragPinRef = useRef<{ planetId?: bigint; sunId?: bigint }>({});
  const keysRef = useRef<Set<string>>(new Set());
  const animFrameRef = useRef<number>(0);
  const playerColorsRef = useRef<Map<string, { color: string; username: string; animation: number }>>(new Map());
  const myPlayerRef = useRef<object | null>(null);
  // Spatial grid index for fast planet lookup by world position
  const planetGridRef = useRef<Map<string, { id: bigint; x: number; y: number; level: number }>>(new Map());
  // Cached set of active swarm paths (source→target) for render loop
  const activeSwarmPathsRef = useRef<Set<string>>(new Set());
  // Same, for sun swarms — lets the sun-automation indicator skip its dashed line
  // when a swarm is already in flight, without an O(automations*sun_swarms) scan.
  const activeSunSwarmPathsRef = useRef<Set<string>>(new Set());
  // Cached automation maps to avoid per-planet DB lookups in render loop
  const attackAutoRef = useRef<Set<bigint>>(new Set());
  const attackAutoTargetRef = useRef<Map<bigint, bigint>>(new Map());
  // source planet id -> target sun id, for planet→sun attack automation
  const attackAutoSunTargetRef = useRef<Map<bigint, bigint>>(new Map());
  const upgradeAutoRef = useRef<Set<bigint>>(new Set());
  // Cached sun automation maps
  const sunAttackAutoRef = useRef<Set<bigint>>(new Set());
  const sunAttackAutoTargetRef = useRef<Map<bigint, bigint>>(new Map());
  // Cached clan/sun/planet aggregates, rebuilt only when those tables change.
  const derivedRef = useRef<DerivedData | null>(null);
  const derivedDirtyRef = useRef(true);
  // Black-hole collapse animation (client-only): we don't get a "collapsed"
  // event, so we diff the black_hole table each frame — a black hole that was
  // present last frame and is now gone triggers an implosion at its last spot.
  const blackHolesSeenRef = useRef<Map<bigint, { x: number; y: number; r: number; color: string }>>(new Map());
  const collapseAnimsRef = useRef<Array<{ x: number; y: number; r: number; color: string; start: number }>>([]);
  // Track whether tab is visible for pausing RAF
  const tabVisibleRef = useRef(!document.hidden);

  const [, forceUpdate] = useState(0); // trigger re-render when automation subscriptions change (for menu highlight)
  // Mirror of the selection set sizes for the top-center header. The selection
  // itself lives in refs (read imperatively by the canvas loop); this state is
  // updated alongside every selection mutation so the header re-renders reactively.
  const [selCounts, setSelCounts] = useState<{ planets: number; suns: number }>({ planets: 0, suns: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [mapMode, setMapMode] = useState<"default" | "strategic" | "logistics">(() => {
    const saved = localStorage.getItem("mapMode");
    if (saved === "strategic" || saved === "logistics") return saved;
    return "default";
  });
  const mapModeRef = useRef(mapMode);
  useEffect(() => { mapModeRef.current = mapMode; localStorage.setItem("mapMode", mapMode); }, [mapMode]);
  const [isZoomedOutState, setIsZoomedOutState] = useState(false);
  useEffect(() => { onZoomStateChange?.(isZoomedOutState); }, [isZoomedOutState, onZoomStateChange]);
  const isZoomedOutRef = useRef(false);
  // Attack/reinforce menu state. `sources` is the list of selected source planets
  // (a single-element list for drag-to-launch); the chosen percentage is applied
  // to each source individually. `aggMax`/`outOfRange` drive the menu's display +
  // enable state (outOfRange = every source empty). `distGU` per source drives the
  // travel-time range shown on the menu. `timeLabel` is the formatted min–max time.
  // One unified attack slider for all source→target combinations (planet→planet,
  // planet→sun, sun→sun, sun→black-hole). The `descriptor` (from attackControls)
  // carries the launch/automation reducers, conversion floor (`minPayload`), and
  // threshold-dial config, so a single open/send/auto/render path serves all four.
  // `outOfRange` per source = `max < descriptor.minPayload` (below one conversion unit);
  // `aggMax` sums only eligible sources so the preview never counts sources that would
  // be dropped on send. `distGU` per source drives the travel-time range.
  // `crossGalaxy` per source: the target sits in a different galaxy than that source, so
  // the server halves the payload at launch (CROSS_GALAXY_LOSS_PCT). Per-source because a
  // multi-selection can mix galaxies.
  const [attackSlider, setAttackSlider] = useState<{
    descriptor: AttackDescriptor;
    sources: Array<{ id: bigint; max: number; distGU: number; velMult: number; outOfRange: boolean; crossGalaxy: boolean }>;
    targetId: bigint;
    aggMax: number;
    timeLabel: string;
    screenX: number;
    screenY: number;
  } | null>(null);

  const [planetPopup, setPlanetPopup] = useState<{
    planetId: bigint;
    screenX: number;
    screenY: number;
  } | null>(null);

  const [sunPopup, setSunPopup] = useState<{
    sunId: bigint;
    screenX: number;
    screenY: number;
  } | null>(null);

  const [blackHolePopup, setBlackHolePopup] = useState<{
    galaxyId: bigint;
    screenX: number;
    screenY: number;
  } | null>(null);

  // Galaxy awaiting collapse confirmation. Held here rather than in the radial menu
  // because that menu unmounts as soon as the click lands outside it.
  const [confirmCollapse, setConfirmCollapse] = useState<bigint | null>(null);

  // While a black-hole menu is open, subscribe to every sun in that galaxy. The
  // collapse gate counts galaxy-wide sun control, but the viewport chunk subscription
  // only caches on-screen suns — without this the count under-reports and the button
  // would light up when the server would still reject the collapse.
  useEffect(() => {
    updateGalaxySunSubscription(blackHolePopup?.galaxyId ?? null);
    return () => updateGalaxySunSubscription(null);
  }, [blackHolePopup?.galaxyId]);

  // Selected sources (alternative to drag-and-drop), chosen via the explicit
  // Select button in a planet/sun radial menu or via Ctrl+drag marquee. Kept in
  // refs so the render loop can draw selection rings without re-subscribing.
  // Planets and suns are mutually exclusive: selecting one kind clears the other.
  const selectedPlanetIdsRef = useRef<Set<bigint>>(new Set());
  const selectedSunIdsRef = useRef<Set<bigint>>(new Set());

  const hasCenteredRef = useRef(false);

  // Convert screen coords (CSS pixels) to world coords
  const screenToWorld = useCallback(
    (sx: number, sy: number): [number, number] => {
      const cam = cameraRef.current;
      const lw = window.innerWidth;
      const lh = window.innerHeight;
      const wx = (sx - lw / 2) / cam.zoom + cam.x;
      const wy = (sy - lh / 2) / cam.zoom + cam.y;
      return [wx, wy];
    },
    []
  );

  // Convert world coords to screen coords (CSS pixels)
  const worldToScreen = useCallback(
    (wx: number, wy: number): [number, number] => {
      const cam = cameraRef.current;
      const lw = window.innerWidth;
      const lh = window.innerHeight;
      const sx = (wx - cam.x) * cam.zoom + lw / 2;
      const sy = (wy - cam.y) * cam.zoom + lh / 2;
      return [sx, sy];
    },
    []
  );

  // Find planet under cursor using spatial grid index
  const findPlanetAt = useCallback(
    (wx: number, wy: number) => {
      // Convert world coords to grid coords and check nearby cells
      const gx = wx / GRID_UNIT;
      const gy = wy / GRID_UNIT;
      const searchRadius = 2; // check nearby grid cells
      let closest: { id: bigint; dist: number } | null = null;
      const grid = planetGridRef.current;
      for (let dx = -searchRadius; dx <= searchRadius; dx++) {
        for (let dy = -searchRadius; dy <= searchRadius; dy++) {
          const key = `${Math.round(gx) + dx},${Math.round(gy) + dy}`;
          const entry = grid.get(key);
          if (!entry) continue;
          const px = entry.x * GRID_UNIT;
          const py = entry.y * GRID_UNIT;
          const ddx = px - wx;
          const ddy = py - wy;
          const dist = Math.sqrt(ddx * ddx + ddy * ddy);
          const r = radiusForLevel(entry.level);
          if (dist <= r && (!closest || dist < closest.dist)) {
            closest = { id: entry.id, dist };
          }
        }
      }
      return closest?.id ?? null;
    },
    []
  );

  // Find planet in grid cell (for zoomed-out view hit testing)
  const findPlanetInGridCell = useCallback(
    (wx: number, wy: number): bigint | null => {
      const gx = Math.round(wx / GRID_UNIT);
      const gy = Math.round(wy / GRID_UNIT);
      const key = `${gx},${gy}`;
      const entry = planetGridRef.current.get(key);
      return entry?.id ?? null;
    },
    []
  );

  // Find the black hole (by galaxy id) under the cursor.
  const findBlackHoleAt = useCallback(
    (wx: number, wy: number): bigint | null => {
      let closest: { id: bigint; dist: number } | null = null;
      const r = SUN_BODY_RADIUS_PX * 1.4;
      for (const bh of conn.db.black_hole.iter()) {
        const bx = bh.positionX * GRID_UNIT;
        const by = bh.positionY * GRID_UNIT;
        const dx = bx - wx;
        const dy = by - wy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist <= r && (!closest || dist < closest.dist)) {
          closest = { id: bh.galaxyId, dist };
        }
      }
      return closest?.id ?? null;
    },
    [conn]
  );

  // Find sun under cursor
  const findSunAt = useCallback(
    (wx: number, wy: number): bigint | null => {
      let closest: { id: bigint; dist: number } | null = null;
      for (const sun of conn.db.sun.iter()) {
        const sx = sun.positionX * GRID_UNIT;
        const sy = sun.positionY * GRID_UNIT;
        const dx = sx - wx;
        const dy = sy - wy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const r = SUN_BODY_RADIUS_PX;
        if (dist <= r && (!closest || dist < closest.dist)) {
          closest = { id: sun.sunId, dist };
        }
      }
      return closest?.id ?? null;
    },
    [conn]
  );

  // Open the unified attack/reinforce radial menu for one or more sources → a target,
  // driven by an attack descriptor (source/target kind, conversion floor, reducers).
  // Shared by drag-to-launch (single source) and click-to-attack with a multi-selection.
  // Opens even when every source is below the conversion floor so the Auto button stays
  // reachable; the percentage send is then disabled (see AttackRadialMenu `sendDisabled`).
  const openAttackMenu = useCallback(
    (sourceIds: bigint[], descriptor: AttackDescriptor, targetId: bigint) => {
      // Resolve the target's world position and galaxy by kind. Planets, suns and black
      // holes all carry `galaxyId`, so the cross-galaxy check is a direct id comparison
      // against each source — no need to infer the galaxy from position.
      let tx: number;
      let ty: number;
      let targetGalaxyId: bigint;
      if (descriptor.targetKind === "planet") {
        const t = conn.db.planet.planetId.find(targetId);
        if (!t) return;
        [tx, ty, targetGalaxyId] = [t.positionX, t.positionY, t.galaxyId];
      } else if (descriptor.targetKind === "sun") {
        const t = conn.db.sun.sun_id.find(targetId);
        if (!t) return;
        [tx, ty, targetGalaxyId] = [t.positionX, t.positionY, t.galaxyId];
      } else {
        const t = conn.db.black_hole.galaxyId.find(targetId);
        if (!t) return;
        [tx, ty, targetGalaxyId] = [t.positionX, t.positionY, t.galaxyId];
      }

      if (descriptor.sourceKind === "planet" && (derivedDirtyRef.current || !derivedRef.current)) {
        derivedRef.current = buildDerivedData(conn, myIdentity);
        derivedDirtyRef.current = false;
      }
      // Skip self-targeting only when source and target are the same kind (a body can't
      // attack itself); planet→sun / sun→black-hole use disjoint id spaces.
      const selfTargetable = descriptor.sourceKind === descriptor.targetKind;

      const full: Array<{ id: bigint; max: number; distGU: number; velMult: number; sourceX: number; sourceY: number; cx: number; cy: number; outOfRange: boolean; crossGalaxy: boolean }> = [];
      for (const id of sourceIds) {
        if (selfTargetable && id === targetId) continue;
        let max: number;
        let sourceX: number;
        let sourceY: number;
        let velMult: number;
        let sourceGalaxyId: bigint;
        if (descriptor.sourceKind === "planet") {
          const source = conn.db.planet.planetId.find(id);
          if (!source) continue;
          const [srcInterval, srcRate] = effectiveStats(derivedRef.current!, source);
          max = computeProbes(
            source.probeCount,
            source.level,
            source.ownerId != null,
            Math.max(0, Date.now() - Number(source.lastUpdateTick.toMillis())),
            srcInterval,
            srcRate,
          );
          sourceX = source.positionX;
          sourceY = source.positionY;
          velMult = velocityMultiplier(derivedRef.current!, source);
          sourceGalaxyId = source.galaxyId;
        } else {
          const source = conn.db.sun.sun_id.find(id);
          if (!source) continue;
          // The sun garrison is authoritative (fed only by combat); no materialization.
          // Sun swarms get no Velocity bonus (server matches).
          max = source.probeCount;
          sourceX = source.positionX;
          sourceY = source.positionY;
          velMult = 1;
          sourceGalaxyId = source.galaxyId;
        }
        const dx = tx - sourceX;
        const dy = ty - sourceY;
        const distGU = Math.sqrt(dx * dx + dy * dy);
        full.push({
          id, max, distGU, velMult, sourceX, sourceY,
          ...galaxyCenterFor(conn.db.galaxy.iter(), sourceX, sourceY),
          outOfRange: max < descriptor.minPayload,
          crossGalaxy: sourceGalaxyId !== targetGalaxyId,
        });
      }
      if (full.length === 0) return;
      // Preview and send only count sources that can actually field one conversion unit.
      const aggMax = full.reduce((s, x) => s + (x.outOfRange ? 0 : x.max), 0);
      const [tsx, tsy] = worldToScreen(tx * GRID_UNIT, ty * GRID_UNIT);
      setAttackSlider({
        descriptor,
        sources: full.map(({ id, max, distGU, velMult, outOfRange, crossGalaxy }) => ({ id, max, distGU, velMult, outOfRange, crossGalaxy })),
        targetId,
        aggMax,
        timeLabel: travelTimeRangeLabel(full, descriptor.minPayload),
        screenX: tsx,
        screenY: tsy,
      });
    },
    [conn, myIdentity, worldToScreen],
  );

  // Push the current selection sizes into state so the header re-renders. Safe to
  // read the refs here — this only runs from event handlers, never during render.
  // Keep every attack source subscribed even after the camera pans/zooms away
  // from it, so an attack can be launched from an off-screen source. Sources are
  // the multi-selection plus any in-progress drag-launch source. Call whenever
  // either changes; updatePinnedSubscriptions early-outs on an unchanged id set.
  const refreshPins = useCallback(() => {
    const planets = new Set(selectedPlanetIdsRef.current);
    const suns = new Set(selectedSunIdsRef.current);
    if (dragPinRef.current.planetId != null) planets.add(dragPinRef.current.planetId);
    if (dragPinRef.current.sunId != null) suns.add(dragPinRef.current.sunId);
    updatePinnedSubscriptions([...planets], [...suns]);
  }, []);

  const syncSelCounts = useCallback(() => {
    setSelCounts({ planets: selectedPlanetIdsRef.current.size, suns: selectedSunIdsRef.current.size });
    refreshPins();
  }, [refreshPins]);

  // Toggle membership of an own planet in the multi-selection via the explicit
  // Select button. Selecting a planet clears any selected suns, and closes the
  // popup. forceUpdate so the header and any open menu re-render.
  const handlePlanetSelectToggle = useCallback((planetId: bigint) => {
    const s = selectedPlanetIdsRef.current;
    if (s.has(planetId)) {
      s.delete(planetId);
    } else {
      s.add(planetId);
      selectedSunIdsRef.current.clear();
    }
    setPlanetPopup(null);
    syncSelCounts();
  }, [syncSelCounts]);

  // Toggle membership of an own sun in the multi-selection via the explicit
  // Select button. Selecting a sun clears any selected planets, and closes the
  // popup.
  const handleSunSelectToggle = useCallback((sunId: bigint) => {
    const s = selectedSunIdsRef.current;
    if (s.has(sunId)) {
      s.delete(sunId);
    } else {
      s.add(sunId);
      selectedPlanetIdsRef.current.clear();
    }
    setSunPopup(null);
    syncSelCounts();
  }, [syncSelCounts]);

  // Center camera on home (only on first load)
  useEffect(() => {
    if (hasCenteredRef.current) return;
    for (const player of conn.db.player.iter()) {
      if (player.identity.toHexString() === myIdentity) {
        cameraRef.current.x = player.homeX * GRID_UNIT;
        cameraRef.current.y = player.homeY * GRID_UNIT;
        hasCenteredRef.current = true;
        break;
      }
    }
  }, [conn, myIdentity]);

  // Keep player info map and myPlayer ref in sync with DB
  useEffect(() => {
    const rebuild = () => {
      const map = new Map<string, { color: string; username: string; animation: number }>();
      let foundMyPlayer: object | null = null;
      for (const p of conn.db.player.iter()) {
        const hex = p.identity.toHexString();
        map.set(hex, { color: hueToColor(p.color), username: p.username, animation: p.animation });
        if (hex === myIdentity) {
          foundMyPlayer = {};
        }
      }
      playerColorsRef.current = map;
      myPlayerRef.current = foundMyPlayer;
    };
    rebuild();
    conn.db.player.onInsert(rebuild);
    conn.db.player.onUpdate(rebuild);
    conn.db.player.onDelete(rebuild);
    return () => {
      conn.db.player.removeOnInsert(rebuild);
      conn.db.player.removeOnUpdate(rebuild);
      conn.db.player.removeOnDelete(rebuild);
    };
  }, [conn, myIdentity]);

  // Maintain spatial grid index for planets incrementally
  useEffect(() => {
    const grid = new Map<string, { id: bigint; x: number; y: number; level: number }>();
    for (const p of conn.db.planet.iter()) {
      const key = `${p.positionX},${p.positionY}`;
      grid.set(key, { id: p.planetId, x: p.positionX, y: p.positionY, level: p.level });
    }
    planetGridRef.current = grid;

    const onInsert = (_ctx: unknown, p: { planetId: bigint; positionX: number; positionY: number; level: number }) => {
      const key = `${p.positionX},${p.positionY}`;
      planetGridRef.current.set(key, { id: p.planetId, x: p.positionX, y: p.positionY, level: p.level });
    };
    const onUpdate = (_ctx: unknown, old: { positionX: number; positionY: number }, p: { planetId: bigint; positionX: number; positionY: number; level: number }) => {
      const oldKey = `${old.positionX},${old.positionY}`;
      const newKey = `${p.positionX},${p.positionY}`;
      if (oldKey !== newKey) planetGridRef.current.delete(oldKey);
      planetGridRef.current.set(newKey, { id: p.planetId, x: p.positionX, y: p.positionY, level: p.level });
    };
    const onDelete = (_ctx: unknown, p: { positionX: number; positionY: number }) => {
      planetGridRef.current.delete(`${p.positionX},${p.positionY}`);
    };
    conn.db.planet.onInsert(onInsert);
    conn.db.planet.onUpdate(onUpdate);
    conn.db.planet.onDelete(onDelete);
    return () => {
      conn.db.planet.removeOnInsert(onInsert);
      conn.db.planet.removeOnUpdate(onUpdate);
      conn.db.planet.removeOnDelete(onDelete);
    };
  }, [conn]);

  // Maintain cached set of active swarm paths incrementally
  useEffect(() => {
    const paths = new Set<string>();
    for (const s of conn.db.swarm.iter()) {
      paths.add(`${s.sourceX},${s.sourceY}->${s.targetX},${s.targetY}`);
    }
    activeSwarmPathsRef.current = paths;

    const onInsert = (_ctx: unknown, s: { sourceX: number; sourceY: number; targetX: number; targetY: number }) => {
      activeSwarmPathsRef.current.add(`${s.sourceX},${s.sourceY}->${s.targetX},${s.targetY}`);
    };
    const onDelete = (_ctx: unknown, s: { sourceX: number; sourceY: number; targetX: number; targetY: number }) => {
      activeSwarmPathsRef.current.delete(`${s.sourceX},${s.sourceY}->${s.targetX},${s.targetY}`);
    };
    conn.db.swarm.onInsert(onInsert);
    conn.db.swarm.onDelete(onDelete);
    return () => {
      conn.db.swarm.removeOnInsert(onInsert);
      conn.db.swarm.removeOnDelete(onDelete);
    };
  }, [conn]);

  // Maintain cached set of active sun-swarm paths incrementally (mirrors the
  // planet swarm-paths index above).
  useEffect(() => {
    const paths = new Set<string>();
    for (const s of conn.db.sun_swarm.iter()) {
      paths.add(`${s.sourceX},${s.sourceY}->${s.targetX},${s.targetY}`);
    }
    activeSunSwarmPathsRef.current = paths;

    const onInsert = (_ctx: unknown, s: { sourceX: number; sourceY: number; targetX: number; targetY: number }) => {
      activeSunSwarmPathsRef.current.add(`${s.sourceX},${s.sourceY}->${s.targetX},${s.targetY}`);
    };
    const onDelete = (_ctx: unknown, s: { sourceX: number; sourceY: number; targetX: number; targetY: number }) => {
      activeSunSwarmPathsRef.current.delete(`${s.sourceX},${s.sourceY}->${s.targetX},${s.targetY}`);
    };
    conn.db.sun_swarm.onInsert(onInsert);
    conn.db.sun_swarm.onDelete(onDelete);
    return () => {
      conn.db.sun_swarm.removeOnInsert(onInsert);
      conn.db.sun_swarm.removeOnDelete(onDelete);
    };
  }, [conn]);

  // Cache automation states to avoid per-planet DB lookups in render loop
  useEffect(() => {
    const rebuildAttack = () => {
      const ids = new Set<bigint>();
      const targets = new Map<bigint, bigint>();
      const sunTargets = new Map<bigint, bigint>();
      for (const a of conn.db.attack_automation.iter()) {
        ids.add(a.sourcePlanetId);
        if (a.targetSunId !== 0n) {
          sunTargets.set(a.sourcePlanetId, a.targetSunId);
        } else {
          targets.set(a.sourcePlanetId, a.targetPlanetId);
        }
      }
      attackAutoRef.current = ids;
      attackAutoTargetRef.current = targets;
      attackAutoSunTargetRef.current = sunTargets;
    };
    const rebuildUpgrade = () => {
      const ids = new Set<bigint>();
      for (const a of conn.db.upgrade_automation.iter()) {
        ids.add(a.planetId);
      }
      upgradeAutoRef.current = ids;
    };
    rebuildAttack();
    rebuildUpgrade();
    conn.db.attack_automation.onInsert(rebuildAttack);
    conn.db.attack_automation.onDelete(rebuildAttack);
    // Re-pointing an existing automation to a new target is an UPDATE (the row's
    // source id is the primary key), not insert/delete — common with multi-select
    // Auto where some selected planets already auto-attack elsewhere. Without this
    // the rendered line keeps pointing at the stale old target.
    conn.db.attack_automation.onUpdate?.(rebuildAttack);
    conn.db.upgrade_automation.onInsert(rebuildUpgrade);
    conn.db.upgrade_automation.onDelete(rebuildUpgrade);
    conn.db.upgrade_automation.onUpdate?.(rebuildUpgrade);

    const rebuildSunAttack = () => {
      const ids = new Set<bigint>();
      const targets = new Map<bigint, bigint>();
      for (const a of conn.db.sun_attack_automation.iter()) {
        ids.add(a.sourceSunId);
        targets.set(a.sourceSunId, a.targetSunId);
      }
      sunAttackAutoRef.current = ids;
      sunAttackAutoTargetRef.current = targets;
    };
    rebuildSunAttack();
    conn.db.sun_attack_automation.onInsert(rebuildSunAttack);
    conn.db.sun_attack_automation.onDelete(rebuildSunAttack);
    conn.db.sun_attack_automation.onUpdate?.(rebuildSunAttack);

    return () => {
      conn.db.attack_automation.removeOnInsert(rebuildAttack);
      conn.db.attack_automation.removeOnDelete(rebuildAttack);
      conn.db.attack_automation.removeOnUpdate?.(rebuildAttack);
      conn.db.upgrade_automation.removeOnInsert(rebuildUpgrade);
      conn.db.upgrade_automation.removeOnDelete(rebuildUpgrade);
      conn.db.upgrade_automation.removeOnUpdate?.(rebuildUpgrade);
      conn.db.sun_attack_automation.removeOnInsert(rebuildSunAttack);
      conn.db.sun_attack_automation.removeOnDelete(rebuildSunAttack);
      conn.db.sun_attack_automation.removeOnUpdate?.(rebuildSunAttack);
    };
  }, [conn]);

  // Invalidate the cached clan/sun/planet aggregates whenever any of the source
  // tables change, so the render loop rebuilds them at most once per frame
  // (and never while nothing has changed) instead of every animation frame.
  useEffect(() => {
    derivedDirtyRef.current = true;
    const markDirty = () => { derivedDirtyRef.current = true; };
    conn.db.planet.onInsert(markDirty);
    conn.db.planet.onUpdate(markDirty);
    conn.db.planet.onDelete(markDirty);
    conn.db.sun.onInsert(markDirty);
    conn.db.sun.onUpdate(markDirty);
    conn.db.sun.onDelete(markDirty);
    conn.db.clan_member.onInsert(markDirty);
    conn.db.clan_member.onUpdate(markDirty);
    conn.db.clan_member.onDelete(markDirty);
    conn.db.player_upgrade.onInsert(markDirty);
    conn.db.player_upgrade.onUpdate(markDirty);
    conn.db.player_upgrade.onDelete(markDirty);
    conn.db.meteorite.onInsert(markDirty);
    conn.db.meteorite.onUpdate(markDirty);
    conn.db.meteorite.onDelete(markDirty);
    return () => {
      conn.db.planet.removeOnInsert(markDirty);
      conn.db.planet.removeOnUpdate(markDirty);
      conn.db.planet.removeOnDelete(markDirty);
      conn.db.sun.removeOnInsert(markDirty);
      conn.db.sun.removeOnUpdate(markDirty);
      conn.db.sun.removeOnDelete(markDirty);
      conn.db.clan_member.removeOnInsert(markDirty);
      conn.db.clan_member.removeOnUpdate(markDirty);
      conn.db.clan_member.removeOnDelete(markDirty);
      conn.db.player_upgrade.removeOnInsert(markDirty);
      conn.db.player_upgrade.removeOnUpdate(markDirty);
      conn.db.player_upgrade.removeOnDelete(markDirty);
      conn.db.meteorite.removeOnInsert(markDirty);
      conn.db.meteorite.removeOnUpdate(markDirty);
      conn.db.meteorite.removeOnDelete(markDirty);
    };
  }, [conn]);

  // Track tab visibility to pause rendering when hidden
  useEffect(() => {
    const handler = () => { tabVisibleRef.current = !document.hidden; };
    document.addEventListener("visibilitychange", handler);
    return () => document.removeEventListener("visibilitychange", handler);
  }, []);

  // Expose focusPlayer to parent via ref
  useImperativeHandle(ref, () => ({
    focusPlayer() {
      this.focusIdentity(myIdentity);
    },
    focusIdentity(identity: string) {
      // Find a sun owned by this player to center on (suns are higher value)
      for (const sun of conn.db.sun.iter()) {
        if (sun.ownerId?.toHexString() === identity) {
          cameraRef.current.x = sun.positionX * GRID_UNIT;
          cameraRef.current.y = sun.positionY * GRID_UNIT;
          cameraRef.current.zoom = 1;
          return;
        }
      }
      // Find a planet owned by this player to center on
      for (const planet of conn.db.planet.iter()) {
        if (planet.ownerId?.toHexString() === identity) {
          cameraRef.current.x = planet.positionX * GRID_UNIT;
          cameraRef.current.y = planet.positionY * GRID_UNIT;
          cameraRef.current.zoom = 1;
          return;
        }
      }
      // Fallback to home position
      for (const player of conn.db.player.iter()) {
        if (player.identity.toHexString() === identity) {
          cameraRef.current.x = player.homeX * GRID_UNIT;
          cameraRef.current.y = player.homeY * GRID_UNIT;
          cameraRef.current.zoom = 1;
          break;
        }
      }
    },
    focusPlanet(x: number, y: number) {
      cameraRef.current.x = x * GRID_UNIT;
      cameraRef.current.y = y * GRID_UNIT;
      cameraRef.current.zoom = 1;
    },
    selectBodies(kind: "planet" | "sun", ids: bigint[]) {
      // Planets and suns are mutually exclusive selections, so setting one clears
      // the other — same rule the click and marquee paths follow.
      selectedPlanetIdsRef.current = new Set(kind === "planet" ? ids : []);
      selectedSunIdsRef.current = new Set(kind === "sun" ? ids : []);
      setPlanetPopup(null);
      setSunPopup(null);
      syncSelCounts();
    },
    getPickedBody() {
      const planets = selectedPlanetIdsRef.current;
      const suns = selectedSunIdsRef.current;
      if (planets.size === 1 && suns.size === 0) {
        const id = [...planets][0];
        const p = conn.db.planet.planetId.find(id);
        return p ? { id, isSun: false, x: p.positionX, y: p.positionY } : null;
      }
      if (suns.size === 1 && planets.size === 0) {
        const id = [...suns][0];
        const s = conn.db.sun.sunId.find(id);
        return s ? { id, isSun: true, x: s.positionX, y: s.positionY } : null;
      }
      return null;
    },
  }), [conn, myIdentity, syncSelCounts]);

  // Render loop
  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;

    // Cap DPR on mobile to reduce fill-rate cost (3x DPR phones create huge backing buffers)
    const isMobile = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    const maxDpr = isMobile ? 2 : Infinity;
    const getClampedDpr = () => Math.min(window.devicePixelRatio || 1, maxDpr);

    const resize = () => {
      const dpr = getClampedDpr();
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      canvas.style.width = window.innerWidth + "px";
      canvas.style.height = window.innerHeight + "px";
    };
    resize();
    window.addEventListener("resize", resize);

    const PAN_SPEED = 5;
    const EDGE_PAN_ZONE = 50;
    const EDGE_PAN_SPEED = 8;
    let lastChunkUpdate = 0;
    // Throttle to ~30 FPS on mobile to save battery/CPU
    const MIN_FRAME_MS = isMobile ? 33 : 0;
    let lastFrameTime = 0;

    const render = () => {
      // Skip rendering when tab is hidden
      if (tabVisibleRef.current === false) {
        animFrameRef.current = requestAnimationFrame(render);
        return;
      }
      // Mobile FPS cap
      if (MIN_FRAME_MS > 0) {
        const now_ = performance.now();
        if (now_ - lastFrameTime < MIN_FRAME_MS) {
          animFrameRef.current = requestAnimationFrame(render);
          return;
        }
        lastFrameTime = now_;
      }
      // Handle keyboard pan
      const keys = keysRef.current;
      if (keys.has("ArrowLeft") || keys.has("a"))
        cameraRef.current.x -= PAN_SPEED / cameraRef.current.zoom;
      if (keys.has("ArrowRight") || keys.has("d"))
        cameraRef.current.x += PAN_SPEED / cameraRef.current.zoom;
      if (keys.has("ArrowUp") || keys.has("w"))
        cameraRef.current.y -= PAN_SPEED / cameraRef.current.zoom;
      if (keys.has("ArrowDown") || keys.has("s"))
        cameraRef.current.y += PAN_SPEED / cameraRef.current.zoom;

      // Edge-of-screen auto-pan during launch drag
      const drag = dragRef.current;
      if (drag && drag.type === "launch") {
        const ex = drag.currentScreenX;
        const ey = drag.currentScreenY;
        const w0 = window.innerWidth;
        const h0 = window.innerHeight;
        let edgeDx = 0;
        let edgeDy = 0;
        if (ex < EDGE_PAN_ZONE) edgeDx = -(1 - ex / EDGE_PAN_ZONE);
        else if (ex > w0 - EDGE_PAN_ZONE) edgeDx = (ex - (w0 - EDGE_PAN_ZONE)) / EDGE_PAN_ZONE;
        if (ey < EDGE_PAN_ZONE) edgeDy = -(1 - ey / EDGE_PAN_ZONE);
        else if (ey > h0 - EDGE_PAN_ZONE) edgeDy = (ey - (h0 - EDGE_PAN_ZONE)) / EDGE_PAN_ZONE;
        if (edgeDx !== 0 || edgeDy !== 0) {
          cameraRef.current.x += (edgeDx * EDGE_PAN_SPEED) / cameraRef.current.zoom;
          cameraRef.current.y += (edgeDy * EDGE_PAN_SPEED) / cameraRef.current.zoom;
        }
      }

      const cam = cameraRef.current;
      const dpr = getClampedDpr();
      const w = canvas.width;
      const h = canvas.height;
      // Logical (CSS pixel) dimensions for coordinate math
      const lw = w / dpr;
      const lh = h / dpr;
      const now = Date.now();

      // Throttled chunk subscription update (~2/sec)
      if (!lastChunkUpdate || now - lastChunkUpdate > 500) {
        lastChunkUpdate = now;
        updateChunkSubscriptions(cam.x, cam.y, lw, lh, cam.zoom);
      }

      // Clear
      ctx.fillStyle = BG_COLOR;
      ctx.fillRect(0, 0, w, h);

      // Apply DPR scale so all drawing is in CSS pixel coordinates
      ctx.save();
      ctx.scale(dpr, dpr);

      // Grid
      ctx.save();
      ctx.translate(lw / 2, lh / 2);
      ctx.scale(cam.zoom, cam.zoom);
      ctx.translate(-cam.x, -cam.y);

      // Draw grid lines
      // Adaptive grid spacing: grow by powers of two until lines are at least a few
      // screen pixels apart. Without this, zooming far out draws thousands of sub-pixel
      // lines (a solid grey wash and a per-frame cost) instead of a readable grid.
      let gridSize = GRID_UNIT;
      while (gridSize * cam.zoom < 6) gridSize *= 2;
      const left = cam.x - lw / 2 / cam.zoom;
      const right = cam.x + lw / 2 / cam.zoom;
      const top = cam.y - lh / 2 / cam.zoom;
      const bottom = cam.y + lh / 2 / cam.zoom;

      ctx.strokeStyle = GRID_COLOR;
      ctx.lineWidth = 1;

      const startX = Math.floor(left / gridSize) * gridSize;
      const startY = Math.floor(top / gridSize) * gridSize;
      ctx.beginPath();
      for (let x = startX; x <= right; x += gridSize) {
        ctx.moveTo(x, top);
        ctx.lineTo(x, bottom);
      }
      for (let y = startY; y <= bottom; y += gridSize) {
        ctx.moveTo(left, y);
        ctx.lineTo(right, y);
      }
      ctx.stroke();

      // Build player color map (cached in ref, rebuilt only when player table changes)
      const playerColors = playerColorsRef.current;
      const myColor = playerColors.get(myIdentity)?.color || CYAN;
      const isZoomedOut = cam.zoom < ZOOMED_OUT_GRID_THRESHOLD;
      // Galaxy-cluster view: planets are neither streamed (see updateChunkSubscriptions)
      // nor drawn — only suns and black holes. Implies isZoomedOut (threshold is lower).
      const isGalaxyView = cam.zoom < GALAXY_VIEW_ZOOM;
      if (isZoomedOut !== isZoomedOutRef.current) {
        isZoomedOutRef.current = isZoomedOut;
        setIsZoomedOutState(isZoomedOut);
      }
      const currentMapMode = mapModeRef.current;

      // Rebuild the cached clan/sun/planet aggregates only when a source table
      // has changed since the last frame (see the dirty-flag effect above).
      if (derivedDirtyRef.current || !derivedRef.current) {
        derivedRef.current = buildDerivedData(conn, myIdentity);
        derivedDirtyRef.current = false;
      }
      const derived = derivedRef.current;

      // Draw sun background layer: single semi-transparent filled circle showing influence radius.
      if (!isZoomedOut) {
        for (const sun of conn.db.sun.iter()) {
          const px = sun.positionX * GRID_UNIT;
          const py = sun.positionY * GRID_UNIT;
          const radiusPx = SUN_RADIUS_GU * GRID_UNIT;

          // Viewport culling (include radius circle in check)
          if (px - radiusPx > right || px + radiusPx < left || py - radiusPx > bottom || py + radiusPx < top) continue;

          const isOwned = sun.ownerId != null;
          const ownerHex = isOwned ? sun.ownerId!.toHexString() : "";
          const isMine = isOwned && ownerHex === myIdentity;
          const sunColor = isMine ? myColor : isOwned ? (playerColors.get(ownerHex)?.color || PINK) : "#b0b0c0";

          ctx.save();
          ctx.globalAlpha = 0.11;
          ctx.fillStyle = sunColor;
          ctx.beginPath();
          ctx.arc(px, py, radiusPx, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // Square size for suns (and black holes) in the zoomed-out map. In cluster view,
      // floor to a minimum screen size so each galaxy still reads as a cluster of dots.
      // Declared here because the black-hole pass below matches it.
      const sunSquareSize = isGalaxyView
        ? Math.max(GRID_UNIT * 0.92, GALAXY_ENTITY_MIN_PX / cam.zoom)
        : GRID_UNIT * 0.92;

      // Black holes: one at each galaxy center — the contested top-tier garrison and
      // the win objective (collapse at BLACK_HOLE_COLLAPSE_THRESHOLD megaprobes).
      // Always subscribed, so they
      // render even when zoomed out.
      const seen = blackHolesSeenRef.current;
      const stillPresent = new Set<bigint>();
      // In strategic mode the zoomed-out map recolors owners by relation (self/ally/
      // enemy) rather than by player color. This pass runs before that branch, so it
      // classifies owners itself from the same cached clan map.
      const bhStrategic = isZoomedOut && currentMapMode === "strategic";
      const bhClanMap = derived.playerClanMap;
      const bhMyClanId = bhClanMap.get(myIdentity);
      const bhRelationOf = (ownerHex: string): StrategicRelation => {
        if (ownerHex === myIdentity) return "self";
        const ownerClan = bhClanMap.get(ownerHex);
        return (bhMyClanId !== undefined && ownerClan === bhMyClanId) ? "ally" : "enemy";
      };
      for (const bh of conn.db.black_hole.iter()) {
        const px = bh.positionX * GRID_UNIT;
        const py = bh.positionY * GRID_UNIT;
        // Floor to a minimum screen size in cluster view so galaxy centers stay visible.
        const r = isGalaxyView
          ? Math.max(SUN_BODY_RADIUS_PX, (GALAXY_ENTITY_MIN_PX * 1.8) / cam.zoom)
          : SUN_BODY_RADIUS_PX;

        const isOwned = bh.ownerId != null;
        const ownerHex = isOwned ? bh.ownerId!.toHexString() : "";
        const isMine = isOwned && ownerHex === myIdentity;
        const ringColor = bhStrategic
          ? (isOwned ? strategicColor(bhRelationOf(ownerHex)) : NEUTRAL_RING)
          : isMine ? myColor : isOwned ? (playerColors.get(ownerHex)?.color || PINK) : NEUTRAL_RING;

        // Remember it (last known position/color) so we can animate its collapse
        // once it vanishes from the table.
        stillPresent.add(bh.galaxyId);
        seen.set(bh.galaxyId, { x: px, y: py, r, color: ringColor });

        if (px - r * 1.3 > right || px + r * 1.3 < left || py - r * 1.3 > bottom || py + r * 1.3 < top) continue;

        ctx.save();
        if (isZoomedOut) {
          // Minimap: a black square with an owner-colored border, sized like a sun square
          // so galaxy centers read consistently with the rest of the zoomed-out map.
          const s = sunSquareSize;
          ctx.fillStyle = "#000000";
          ctx.fillRect(px - s / 2, py - s / 2, s, s);
          ctx.strokeStyle = ringColor;
          // Keep the border a constant ~2 screen px at any zoom.
          ctx.lineWidth = 2 / cam.zoom;
          ctx.strokeRect(px - s / 2, py - s / 2, s, s);
        } else {
          // Event horizon (black disk) with owner-colored rim.
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fillStyle = "#000000";
          ctx.fill();
          ctx.strokeStyle = ringColor;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.restore();

        // Megaprobe garrison count (illegible and pointless at cluster scale — skip it).
        if (!isZoomedOut) {
          ctx.fillStyle = isOwned ? ringColor : NEUTRAL_TEXT;
          ctx.font = SUN_PROBE_FONT;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(bh.probeCount), px, py);
        }
      }

      // A black hole that was here last frame and is gone now → it collapsed.
      // Spawn an implosion animation at its last known spot.
      for (const [galaxyId, info] of seen) {
        if (!stillPresent.has(galaxyId)) {
          collapseAnimsRef.current.push({ ...info, start: now });
          seen.delete(galaxyId);
        }
      }

      // Render active collapse implosions. Two stages: the event horizon and an
      // accretion ring rush inward, then a bright white shockwave bursts outward.
      const COLLAPSE_MS = 1100;
      if (collapseAnimsRef.current.length > 0) {
        const anims = collapseAnimsRef.current;
        for (let i = anims.length - 1; i >= 0; i--) {
          const a = anims[i];
          const t = (now - a.start) / COLLAPSE_MS;
          if (t >= 1) { anims.splice(i, 1); continue; }
          // Cull off-screen animations (but keep them ticking so they expire).
          const reach = a.r * 5;
          if (a.x - reach > right || a.x + reach < left || a.y - reach > bottom || a.y + reach < top) continue;

          ctx.save();
          if (t < 0.5) {
            // Implosion: ring collapses inward, black core shrinks to a point.
            const k = t / 0.5; // 0 → 1
            const ease = k * k;
            const ringR = a.r * (2.4 - 2.4 * ease);
            ctx.globalAlpha = 0.85;
            ctx.beginPath();
            ctx.arc(a.x, a.y, ringR, 0, Math.PI * 2);
            ctx.strokeStyle = a.color;
            ctx.lineWidth = (2 + 6 * ease) / cam.zoom;
            ctx.stroke();
            // Shrinking black core.
            ctx.globalAlpha = 1;
            ctx.beginPath();
            ctx.arc(a.x, a.y, a.r * (1 - ease), 0, Math.PI * 2);
            ctx.fillStyle = "#000000";
            ctx.fill();
          } else {
            // Shockwave: white burst expands outward and fades.
            const k = (t - 0.5) / 0.5; // 0 → 1
            const ease = 1 - (1 - k) * (1 - k);
            const waveR = a.r * 4 * ease;
            ctx.globalAlpha = 1 - k;
            // Bright central flash, fading fast.
            ctx.beginPath();
            ctx.arc(a.x, a.y, a.r * (1 - k) * 0.8, 0, Math.PI * 2);
            ctx.fillStyle = "#ffffff";
            ctx.fill();
            // Expanding shockwave ring.
            ctx.beginPath();
            ctx.arc(a.x, a.y, waveR, 0, Math.PI * 2);
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = (5 * (1 - k)) / cam.zoom;
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      if (!isZoomedOut) {
      // playerUpgrades and friendly suns come from the cached `derived`
      // aggregates built once per change above (not rebuilt every frame).

      // Helper: get effective production interval for a planet
      const getEffectiveInterval = (ownerId: string, planetX: number, planetY: number): number => {
        const suns = friendlySunsForOwner(derived, ownerId);
        if (!suns) return PRODUCTION_INTERVAL_MS;
        for (const s of suns) {
          const dx = planetX - s.x;
          const dy = planetY - s.y;
          if (Math.sqrt(dx * dx + dy * dy) <= SUN_RADIUS_GU) {
            const level = derived.playerUpgrades.get(ownerId)?.construction ?? 0;
            if (level === 0) return PRODUCTION_INTERVAL_MS;
            return Math.floor(PRODUCTION_INTERVAL_MS / (1 + 0.01 * level));
          }
        }
        return PRODUCTION_INTERVAL_MS;
      };


      // Draw planets
      for (const planet of conn.db.planet.iter()) {
        const px = planet.positionX * GRID_UNIT;
        const py = planet.positionY * GRID_UNIT;
        const r = radiusForLevel(planet.level);

        // Viewport culling: skip planets entirely off-screen
        if (px + r < left || px - r > right || py + r < top || py - r > bottom) continue;

        // Determine color
        let ringColor: string;
        let fillColor: string;
        const isOwned = planet.ownerId != null;
        // Resolve the owner hex once and reuse it for the mine-check, color
        // lookup, and lazy-production owner key below (toHexString allocates).
        const ownerHex = isOwned ? planet.ownerId!.toHexString() : "";
        const isMine = isOwned && ownerHex === myIdentity;

        if (isMine) {
          ringColor = myColor;
          fillColor = "#0a1a2a";
        } else if (isOwned) {
          ringColor =
            playerColors.get(ownerHex)?.color || PINK;
          fillColor = "#1a0a1a";
        } else {
          ringColor = NEUTRAL_RING;
          fillColor = NEUTRAL_COLOR;
        }

        // Planet body
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fillStyle = fillColor;
        ctx.fill();

        // Ring
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Compute client-side lazy production (ownerHex resolved once above)
        const interval = isOwned ? getEffectiveInterval(ownerHex, planet.positionX, planet.positionY) : PRODUCTION_INTERVAL_MS;
        const rate = productionPerTick(planet.level);
        const lastTickMs = Number(planet.lastUpdateTick.toMillis());
        const elapsedMs = Math.max(0, now - lastTickMs);
        const displayProbes = computeProbes(planet.probeCount, planet.level, isOwned, elapsedMs, interval, rate);

        // Production clock arc (owned planets always produce now — no capacity).
        if (isOwned) {
          const fraction = computeProductionFraction(elapsedMs, interval);
          ctx.beginPath();
          ctx.arc(
            px,
            py,
            r + 4,
            -Math.PI / 2,
            -Math.PI / 2 + fraction * Math.PI * 2
          );
          ctx.strokeStyle = ringColor;
          ctx.lineWidth = 2;
          ctx.lineCap = "round";
          ctx.stroke();
          ctx.lineCap = "butt";
        }

        // Probe count text (use owner color, brighter for neutrals)
        ctx.fillStyle = (!isMine && !isOwned) ? NEUTRAL_TEXT : ringColor;
        ctx.font = PLANET_PROBE_FONT_BY_LEVEL[planet.level];
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(displayProbes), px, py);

        // Pulsating ring when upgrade is affordable
        if (isMine && planet.level < MAX_LEVEL) {
          const cost = upgradeCost(planet.level);
          if (displayProbes >= cost) {
            const pulse = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(now * 0.005));
            const pulseRadius = r + 4 + 3 * (0.5 + 0.5 * Math.sin(now * 0.004));
            ctx.beginPath();
            ctx.arc(px, py, pulseRadius, 0, Math.PI * 2);
            ctx.strokeStyle = myColor;
            ctx.globalAlpha = pulse;
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.globalAlpha = 1;
          }
        }

        // Automation indicators (using cached sets instead of per-planet DB lookups)
        if (isMine) {
          // Attack automation indicator: animated dotted line from source to target
          if (attackAutoRef.current.has(planet.planetId)) {
            const sunTargetId = attackAutoSunTargetRef.current.get(planet.planetId);
            const targetId = attackAutoTargetRef.current.get(planet.planetId);
            const target = sunTargetId != null
              ? conn.db.sun.sun_id.find(sunTargetId)
              : (targetId != null ? conn.db.planet.planetId.find(targetId) : undefined);
            if (target) {
              const swarmKey = `${planet.positionX},${planet.positionY}->${target.positionX},${target.positionY}`;
              const hasActiveSwarm = activeSwarmPathsRef.current.has(swarmKey);
              if (!hasActiveSwarm) {
                const tx = target.positionX * GRID_UNIT;
                const ty = target.positionY * GRID_UNIT;
                ctx.save();
                ctx.globalAlpha = 0.25;
                ctx.strokeStyle = myColor;
                ctx.lineWidth = 1.5;
                ctx.setLineDash([6, 4]);
                ctx.lineDashOffset = -(now * 0.002) % 10;
                ctx.beginPath();
                ctx.moveTo(px, py);
                ctx.lineTo(tx, ty);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.restore();
              }
            }
          }

          // Upgrade automation indicator: animated rotating dotted circle around planet
          if (upgradeAutoRef.current.has(planet.planetId)) {
            ctx.save();
            ctx.globalAlpha = 0.25;
            ctx.strokeStyle = myColor;
            ctx.lineWidth = 2;
            ctx.setLineDash([4, 3]);
            ctx.lineDashOffset = -(now * 0.002) % 7;
            ctx.beginPath();
            ctx.arc(px, py, r + 4, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
          }
        }

        // Owner's cosmetic animation (owned skin; rendered for all viewers)
        if (isOwned) {
          getAnimation(playerColors.get(ownerHex)?.animation ?? 0).drawBody?.(
            ctx, px, py, r, displayProbes, ringColor, now,
          );
        }

        // Meteorite: an amber ring that empties as the hour runs out, plus the time
        // left. Drawn outside the production clock so the two never overlap — one says
        // how close the next probe is, the other how long the credit is still winnable.
        const meteorite = derived.meteoriteByPlanetId.get(planet.planetId);
        if (meteorite) {
          const remainingMs = Math.max(0, Number(meteorite.expiresAt.toMillis()) - now);
          const remainingFrac = Math.min(1, remainingMs / METEORITE_LIFETIME_MS);
          ctx.save();
          ctx.beginPath();
          ctx.arc(px, py, r + 8, -Math.PI / 2, -Math.PI / 2 + remainingFrac * Math.PI * 2);
          ctx.strokeStyle = METEORITE_COLOR;
          ctx.lineWidth = 2.5;
          ctx.lineCap = "round";
          ctx.stroke();
          ctx.lineCap = "butt";
          ctx.fillStyle = METEORITE_COLOR;
          ctx.font = `11px ${FONT_FAMILY}`;
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          ctx.fillText(formatTravelTime(remainingMs), px, py + r + 12);
          ctx.restore();
        }

      }

      // Shared swarm rendering helper
      const drawSwarm = (
        sourceX: number, sourceY: number, targetX: number, targetY: number,
        launchTime: bigint, arrivalTime: bigint, probeCount: number, ownerId: string,
        isSuper = false,
      ) => {
        const sx = sourceX * GRID_UNIT;
        const sy = sourceY * GRID_UNIT;
        const tx = targetX * GRID_UNIT;
        const ty = targetY * GRID_UNIT;

        // Viewport culling
        const swMinX = Math.min(sx, tx);
        const swMaxX = Math.max(sx, tx);
        const swMinY = Math.min(sy, ty);
        const swMaxY = Math.max(sy, ty);
        if (swMaxX < left || swMinX > right || swMaxY < top || swMinY > bottom) return;

        const launchMs = Number(launchTime);
        const arrivalMs = Number(arrivalTime);
        const progress = computeSwarmProgress(launchMs, arrivalMs, now);

        const color =
          ownerId === myIdentity
            ? myColor
            : playerColors.get(ownerId)?.color || PINK;

        const pathWidth = isSuper ? 3 : 1.75;
        const brightWidth = isSuper ? 4.5 : 2.75;
        const dotRadius = isSuper ? 4.5 : 2.5;

        // Dim full path
        ctx.globalAlpha = 0.2;
        ctx.strokeStyle = color;
        ctx.lineWidth = pathWidth;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(tx, ty);
        ctx.stroke();

        // Bright segment: source to swarm position
        const head = computeSwarmHeadPosition(sx, sy, tx, ty, progress);
        const headX = head.x;
        const headY = head.y;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = brightWidth;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(headX, headY);
        ctx.stroke();

        // Probe count is constant in flight (no attrition). The intergalactic 50% loss is
        // applied server-side at launch, so this is already the count that will arrive.
        const remaining = probeCount;

        // Dot at swarm position
        ctx.globalAlpha = 1;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(headX, headY, dotRadius, 0, Math.PI * 2);
        ctx.fill();

        // Remaining probe count label
        ctx.globalAlpha = 0.6;
        ctx.fillStyle = color;
        ctx.font = `${Math.max(10, isSuper ? 13 : 11)}px ${FONT_FAMILY}`;
        ctx.textAlign = "center";
        ctx.fillText(String(remaining), headX, headY - (isSuper ? 9 : 7));

        ctx.globalAlpha = 1;

        // Owner's cosmetic animation (owned skin; rendered for all viewers)
        const travelAngle = Math.atan2(ty - sy, tx - sx);
        getAnimation(playerColors.get(ownerId)?.animation ?? 0).drawTransit?.(
          ctx, headX, headY, remaining, color, now, isSuper, travelAngle,
        );
      };

      // Draw swarms (attack lines) — on top of planets (hidden when zoomed out)
      if (!isZoomedOut)
      for (const swarm of conn.db.swarm.iter()) {
        drawSwarm(
          swarm.sourceX, swarm.sourceY, swarm.targetX, swarm.targetY,
          swarm.launchTime.toMillis(), swarm.arrivalTime.toMillis(),
          swarm.probeCount, swarm.ownerId.toHexString(),
        );
      }

      // myGroup and the per-sun planet stats (sunStats) come from the cached
      // `derived` aggregates built once per change, avoiding an O(suns*planets)
      // recomputation on every animation frame.

      // Draw suns (same as planets but with glow + radius indicator)
      for (const sun of conn.db.sun.iter()) {
        const px = sun.positionX * GRID_UNIT;
        const py = sun.positionY * GRID_UNIT;
        const r = SUN_BODY_RADIUS_PX;

        // Viewport culling (include radius circle in check)
        const radiusPx = SUN_RADIUS_GU * GRID_UNIT;
        if (px - radiusPx > right || px + radiusPx < left || py - radiusPx > bottom || py + radiusPx < top) continue;

        const isOwned = sun.ownerId != null;
        // Resolve owner hex once; reused for the mine-check, ring color, and the
        // cosmetic-animation lookup below (toHexString allocates a new string).
        const ownerHex = isOwned ? sun.ownerId!.toHexString() : "";
        const isMine = isOwned && ownerHex === myIdentity;

        let ringColor: string;
        let fillColor: string;
        if (isMine) {
          ringColor = myColor;
          fillColor = "#0a1a2a";
        } else if (isOwned) {
          ringColor = playerColors.get(ownerHex)?.color || PINK;
          fillColor = "#1a0a1a";
        } else {
          ringColor = NEUTRAL_RING;
          fillColor = NEUTRAL_COLOR;
        }

        ctx.save();

        // Sun body (same as planet)
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fillStyle = fillColor;
        ctx.fill();
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.restore(); // remove shadow for subsequent draws

        // Super-probe garrison count (combat-fed; no auto-production, so no interpolation).
        const displayProbes = sun.probeCount;

        // Probe count text
        ctx.fillStyle = (!isMine && !isOwned) ? NEUTRAL_TEXT : ringColor;
        ctx.font = SUN_PROBE_FONT;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(displayProbes), px, py);

        // Owner's cosmetic animation (owned skin; rendered for all viewers)
        if (isOwned) {
          getAnimation(playerColors.get(ownerHex)?.animation ?? 0).drawBody?.(
            ctx, px, py, r, displayProbes, ringColor, now,
          );
        }

      }

      // Draw sun automation indicators (dashed lines between suns)
      for (const [sourceSunId, targetSunId] of sunAttackAutoTargetRef.current) {
        const sourceSun = conn.db.sun.sun_id.find(sourceSunId);
        const targetSun = conn.db.sun.sun_id.find(targetSunId);
        if (!sourceSun || !targetSun) continue;
        if (sourceSun.ownerId?.toHexString() !== myIdentity) continue;
        const sx = sourceSun.positionX * GRID_UNIT;
        const sy = sourceSun.positionY * GRID_UNIT;
        const tx = targetSun.positionX * GRID_UNIT;
        const ty = targetSun.positionY * GRID_UNIT;
        // Skip if there's an active swarm on this path (O(1) cached-set lookup
        // instead of a full sun_swarm scan per automation).
        const swarmKey = `${sourceSun.positionX},${sourceSun.positionY}->${targetSun.positionX},${targetSun.positionY}`;
        if (activeSunSwarmPathsRef.current.has(swarmKey)) continue;
        ctx.save();
        ctx.globalAlpha = 0.25;
        ctx.strokeStyle = myColor;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 4]);
        ctx.lineDashOffset = -(now * 0.002) % 10;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // Draw sun swarms
      for (const swarm of conn.db.sun_swarm.iter()) {
        drawSwarm(
          swarm.sourceX, swarm.sourceY, swarm.targetX, swarm.targetY,
          swarm.launchTime.toMillis(), swarm.arrivalTime.toMillis(),
          swarm.probeCount, swarm.ownerId.toHexString(), true,
        );
      }

      } else {
      // Zoomed-out simplified grid view: colored squares per planet
      const squareSize = GRID_UNIT * 0.6;

      // Clan membership + position/owner lookups for strategic/logistics modes.
      // These are read from the cached `derived` aggregates (rebuilt only when the
      // planet/sun/clan_member tables change) instead of being recomputed from
      // scratch every animation frame — the SpacetimeDB `.find()` accessor is an
      // O(n) scan, so resolving owners per-swarm with it would be O(swarms*planets).
      const zoomedPlayerClanMap = derived.playerClanMap;
      const myClanId: number | undefined = zoomedPlayerClanMap.get(myIdentity);
      const { planetOwnerHexByPos, planetPosById, sunOwnerHexByPos, sunPosById } = derived;

      // Build set of planets/suns under hostile attack for strategic mode (blink
      // targets). A swarm only counts as a hostile attack — and so only blinks its
      // target — when a friendly (self/ally) and an enemy sit on opposite ends of
      // it: either our/allied target is attacked by an enemy, or we/an ally attack
      // an enemy ("the other way around"). Same-side swarms never blink, which
      // excludes reinforcement within a group (self/ally -> self/ally, including a
      // clanless player reinforcing their own planets) and enemy-vs-enemy fights.
      const attackedPlanets = new Set<string>(); // posX,posY keys
      const attackedSuns = new Set<string>();
      if (currentMapMode === "strategic") {
        // Is this owner hex friendly to me (myself or a clanmate)? Unowned/unknown
        // owners count as enemy. Mirrors isFriendly(strategicRelationOf(hex)).
        const isFriendlyOwner = (hex: string | null): boolean => {
          if (!hex) return false;
          if (hex === myIdentity) return true;
          const clan = zoomedPlayerClanMap.get(hex);
          return myClanId !== undefined && clan === myClanId;
        };
        for (const swarm of conn.db.swarm.iter()) {
          const targetKey = `${swarm.targetX},${swarm.targetY}`;
          const targetOwnerHex = planetOwnerHexByPos.get(targetKey);
          if (!targetOwnerHex) continue; // unowned planets are not attack targets here
          if (isFriendlyOwner(swarm.ownerId.toHexString()) !== isFriendlyOwner(targetOwnerHex)) {
            attackedPlanets.add(targetKey);
          }
        }
        for (const swarm of conn.db.sun_swarm.iter()) {
          const targetKey = `${swarm.targetX},${swarm.targetY}`;
          const targetOwnerHex = sunOwnerHexByPos.get(targetKey);
          if (!targetOwnerHex) continue;
          if (isFriendlyOwner(swarm.ownerId.toHexString()) !== isFriendlyOwner(targetOwnerHex)) {
            attackedSuns.add(targetKey);
          }
        }
      }

      // Build automation lookup sets for logistics mode
      const autoAttackPlanets = new Set<bigint>();
      const autoUpgradePlanets = new Set<bigint>();
      if (currentMapMode === "logistics") {
        for (const a of conn.db.attack_automation.iter()) {
          autoAttackPlanets.add(a.sourcePlanetId);
        }
        for (const u of conn.db.upgrade_automation.iter()) {
          autoUpgradePlanets.add(u.planetId);
        }
      }

      // Strong, fast pulse for strategic/logistics blink targets.
      // blinkAlpha swings the full 0.15..1.0 range; blinkGlow (0..1) drives a pulsing halo.
      const blinkPhase = Math.sin(now / 180);
      const blinkAlpha = blinkPhase * 0.425 + 0.575; // ~0.15 .. 1.0
      const blinkGlow = blinkPhase * 0.5 + 0.5; // 0 .. 1

      // Draw a pulsing glow halo behind a blinking square to make it pop.
      const drawBlinkHalo = (px: number, py: number, size: number, color: string) => {
        const grow = size * (0.5 + blinkGlow * 0.9);
        ctx.save();
        ctx.fillStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = 12 + blinkGlow * 18;
        ctx.globalAlpha = 0.25 + blinkGlow * 0.45;
        ctx.fillRect(px - (size + grow) / 2, py - (size + grow) / 2, size + grow, size + grow);
        ctx.restore();
      };

      // Shared relation helper: classify an owner (by identity hex) relative to me.
      // Anything not me and not in my clan — including unowned/unknown — is "enemy".
      const strategicRelationOf = (ownerHex: string | null): StrategicRelation => {
        if (!ownerHex) return "enemy";
        if (ownerHex === myIdentity) return "self";
        const ownerClan = zoomedPlayerClanMap.get(ownerHex);
        return (myClanId !== undefined && ownerClan === myClanId) ? "ally" : "enemy";
      };

      // Shared helper: resolve color for a zoomed-out entity based on map mode
      const resolveEntityColor = (
        isMine: boolean, isOwned: boolean, ownerHex: string, neutralColor: string
      ): string => {
        if (currentMapMode === "strategic") {
          if (isMine) return strategicColor("self");
          if (isOwned) return strategicColor(strategicRelationOf(ownerHex));
          return neutralColor;
        }
        // default and logistics use the same color scheme
        if (isMine) return myColor;
        if (isOwned) return playerColors.get(ownerHex)?.color || PINK;
        return neutralColor;
      };

      // Planets are omitted entirely in the galaxy-cluster view (not streamed at that
      // zoom, and would be sub-pixel noise anyway) — only suns and black holes remain.
      if (!isGalaxyView)
      for (const planet of conn.db.planet.iter()) {
        const px = planet.positionX * GRID_UNIT;
        const py = planet.positionY * GRID_UNIT;

        // Viewport culling
        if (px + GRID_UNIT / 2 < left || px - GRID_UNIT / 2 > right ||
            py + GRID_UNIT / 2 < top || py - GRID_UNIT / 2 > bottom) continue;

        const isOwned = planet.ownerId != null;
        const isMine = isOwned && planet.ownerId!.toHexString() === myIdentity;
        const ownerHex = isOwned ? planet.ownerId!.toHexString() : "";

        const color = resolveEntityColor(isMine, isOwned, ownerHex, NEUTRAL_RING);
        let alpha: number;
        let shouldBlink = false;

        if (currentMapMode === "strategic") {
          // No capacity any more — scale brightness by progress toward the next
          // upgrade cost so a fuller stockpile still reads brighter.
          const norm = upgradeCost(planet.level) || 1;
          // Neutral grey planets render at the same brightness as the default minimap (0.6).
          alpha = isOwned ? Math.max(0.2, Math.min(1.0, planet.probeCount / norm)) : 0.6;
          if (isOwned && attackedPlanets.has(`${planet.positionX},${planet.positionY}`)) {
            shouldBlink = true;
          }
        } else if (currentMapMode === "logistics") {
          // Scale brightness by progress toward the next upgrade cost (there is no
          // capacity). `effectiveStats` returns the per-tick production rate, not a
          // capacity, so dividing by it pinned every owned planet to full brightness.
          const norm = upgradeCost(planet.level) || 1;
          // Neutral grey planets render at the same brightness as the default minimap (0.6).
          alpha = isOwned ? Math.max(0.2, Math.min(1.0, planet.probeCount / norm)) : 0.6;
          if (isMine) {
            const hasAttackAuto = autoAttackPlanets.has(planet.planetId);
            const hasUpgradeAuto = autoUpgradePlanets.has(planet.planetId);
            if (!hasAttackAuto && !hasUpgradeAuto) {
              shouldBlink = true;
            } else if (hasUpgradeAuto && planet.level >= MAX_LEVEL) {
              shouldBlink = true;
            }
          }
        } else {
          // Neutral rects render at NEUTRAL_RING; bump alpha so they read as brightly as
          // the grey neutral planets do in the normal view (was 0.15 — nearly invisible).
          alpha = isOwned ? 0.7 : 0.6;
        }

        if (shouldBlink) drawBlinkHalo(px, py, squareSize, color);
        ctx.fillStyle = color;
        ctx.globalAlpha = shouldBlink ? alpha * blinkAlpha : alpha;
        ctx.fillRect(px - squareSize / 2, py - squareSize / 2, squareSize, squareSize);
        ctx.globalAlpha = 1;
      }

      // Meteorite markers. Drawn from the meteorite table's own coordinates rather than
      // from planet rows, and outside the `!isGalaxyView` guard above, so they show up at
      // every zoom — including the galaxy-cluster view, where planets are not streamed at
      // all. Finding one is the whole game here; a meteorite you cannot see is nothing.
      // The size floor keeps the diamond legible when a galaxy is a few pixels wide.
      for (const meteorite of conn.db.meteorite.iter()) {
        const px = meteorite.positionX * GRID_UNIT;
        const py = meteorite.positionY * GRID_UNIT;
        const size = Math.max(GRID_UNIT * 0.9, 9 / cam.zoom);
        if (px + size < left || px - size > right || py + size < top || py - size > bottom) continue;

        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(Math.PI / 4);
        ctx.strokeStyle = METEORITE_COLOR;
        ctx.fillStyle = METEORITE_COLOR;
        ctx.lineWidth = 2 / cam.zoom;
        ctx.globalAlpha = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(now * 0.004));
        ctx.fillRect(-size / 2, -size / 2, size, size);
        ctx.globalAlpha = 1;
        ctx.strokeRect(-size / 2, -size / 2, size, size);
        ctx.restore();
      }

      // Draw suns as larger squares in zoomed-out view (sunSquareSize is computed up in
      // the black-hole pass, which matches it).
      for (const sun of conn.db.sun.iter()) {
        const px = sun.positionX * GRID_UNIT;
        const py = sun.positionY * GRID_UNIT;

        if (px + GRID_UNIT < left || px - GRID_UNIT > right ||
            py + GRID_UNIT < top || py - GRID_UNIT > bottom) continue;

        const isOwned = sun.ownerId != null;
        const isMine = isOwned && sun.ownerId!.toHexString() === myIdentity;
        const ownerHex = isOwned ? sun.ownerId!.toHexString() : "";

        const color = resolveEntityColor(isMine, isOwned, ownerHex, NEUTRAL_RING);
        const alpha = isOwned ? 0.9 : 0.4;
        let shouldBlink = false;

        if (currentMapMode === "strategic" && isOwned && attackedSuns.has(`${sun.positionX},${sun.positionY}`)) {
          shouldBlink = true;
        }

        if (shouldBlink) drawBlinkHalo(px, py, sunSquareSize, color);
        ctx.fillStyle = color;
        ctx.globalAlpha = shouldBlink ? alpha * blinkAlpha : alpha;
        ctx.fillRect(px - sunSquareSize / 2, py - sunSquareSize / 2, sunSquareSize, sunSquareSize);
        ctx.globalAlpha = 1;
      }

      // --- Movement lines: attack lines (strategic) / supply lines (logistics) ---
      if (currentMapMode === "strategic" || currentMapMode === "logistics") {
        const isFriendly = (rel: StrategicRelation): boolean => rel === "self" || rel === "ally";
        const senderColor = (hex: string): string =>
          hex === myIdentity ? myColor : (playerColors.get(hex)?.color || PINK);

        // Probe-count -> line opacity, mirroring the planet-square intensity (0.2 .. 1.0).
        const planetLineIntensity = (probeCount: number, srcX: number, srcY: number): number => {
          const lvl = planetGridRef.current.get(`${srcX},${srcY}`)?.level ?? MAX_LEVEL;
          const norm = upgradeCost(lvl) || 1;
          return Math.max(0.2, Math.min(1.0, probeCount / norm));
        };
        // Suns have no static capacity; normalize against the largest in-flight sun swarm.
        let maxSunSwarmProbes = 1;
        for (const sw of conn.db.sun_swarm.iter()) {
          if (sw.probeCount > maxSunSwarmProbes) maxSunSwarmProbes = sw.probeCount;
        }
        const sunLineIntensity = (probeCount: number): number =>
          Math.max(0.2, Math.min(1.0, probeCount / maxSunSwarmProbes));

        const drawMapLine = (
          gx1: number, gy1: number, gx2: number, gy2: number,
          color: string, dashed: boolean, blink: boolean, intensity: number,
        ) => {
          const x1 = gx1 * GRID_UNIT, y1 = gy1 * GRID_UNIT;
          const x2 = gx2 * GRID_UNIT, y2 = gy2 * GRID_UNIT;
          // Cull lines whose bounding box is fully off-screen
          if (Math.max(x1, x2) < left || Math.min(x1, x2) > right ||
              Math.max(y1, y2) < top || Math.min(y1, y2) > bottom) return;
          ctx.save();
          ctx.strokeStyle = color;
          if (dashed) {
            ctx.setLineDash([8, 6]);
            ctx.lineDashOffset = -(now * 0.004) % 14;
          }
          if (blink) {
            ctx.shadowColor = color;
            ctx.shadowBlur = 6 + blinkGlow * 16;
            ctx.globalAlpha = blinkAlpha * intensity;
            ctx.lineWidth = 2 + blinkGlow * 2.5;
          } else {
            ctx.globalAlpha = dashed ? 0.7 : intensity;
            ctx.lineWidth = dashed ? 1.5 : 2;
          }
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          ctx.restore();
        };

        if (currentMapMode === "strategic") {
          // Every in-flight swarm is an attack line, colored by sender relation.
          // Blink lines that are a hostile strike against you or an ally.
          for (const swarm of conn.db.swarm.iter()) {
            const senderRel = strategicRelationOf(swarm.ownerId.toHexString());
            const targetRel = strategicRelationOf(planetOwnerHexByPos.get(`${swarm.targetX},${swarm.targetY}`) ?? null);
            const blink = senderRel === "enemy" && isFriendly(targetRel);
            drawMapLine(swarm.sourceX, swarm.sourceY, swarm.targetX, swarm.targetY,
              strategicColor(senderRel), false, blink,
              planetLineIntensity(swarm.probeCount, swarm.sourceX, swarm.sourceY));
          }
          for (const swarm of conn.db.sun_swarm.iter()) {
            const senderRel = strategicRelationOf(swarm.ownerId.toHexString());
            const targetRel = strategicRelationOf(sunOwnerHexByPos.get(`${swarm.targetX},${swarm.targetY}`) ?? null);
            const blink = senderRel === "enemy" && isFriendly(targetRel);
            drawMapLine(swarm.sourceX, swarm.sourceY, swarm.targetX, swarm.targetY,
              strategicColor(senderRel), false, blink,
              sunLineIntensity(swarm.probeCount));
          }
        } else {
          // Logistics: supply lines = friendly sender -> friendly target, in the sender's color.
          for (const swarm of conn.db.swarm.iter()) {
            if (!isFriendly(strategicRelationOf(swarm.ownerId.toHexString()))) continue;
            if (!isFriendly(strategicRelationOf(planetOwnerHexByPos.get(`${swarm.targetX},${swarm.targetY}`) ?? null))) continue;
            drawMapLine(swarm.sourceX, swarm.sourceY, swarm.targetX, swarm.targetY,
              senderColor(swarm.ownerId.toHexString()), false, false,
              planetLineIntensity(swarm.probeCount, swarm.sourceX, swarm.sourceY));
          }
          for (const swarm of conn.db.sun_swarm.iter()) {
            if (!isFriendly(strategicRelationOf(swarm.ownerId.toHexString()))) continue;
            if (!isFriendly(strategicRelationOf(sunOwnerHexByPos.get(`${swarm.targetX},${swarm.targetY}`) ?? null))) continue;
            drawMapLine(swarm.sourceX, swarm.sourceY, swarm.targetX, swarm.targetY,
              senderColor(swarm.ownerId.toHexString()), false, false,
              sunLineIntensity(swarm.probeCount));
          }
          // Existing automations as dashed lines (friendly-owned, source -> target).
          for (const a of conn.db.attack_automation.iter()) {
            const ownerHex = a.ownerId.toHexString();
            if (!isFriendly(strategicRelationOf(ownerHex))) continue;
            const src = planetPosById.get(a.sourcePlanetId);
            const tgt = planetPosById.get(a.targetPlanetId);
            if (!src || !tgt) continue;
            drawMapLine(src.x, src.y, tgt.x, tgt.y, senderColor(ownerHex), true, false, 1);
          }
          for (const a of conn.db.sun_attack_automation.iter()) {
            const ownerHex = a.ownerId.toHexString();
            if (!isFriendly(strategicRelationOf(ownerHex))) continue;
            const src = sunPosById.get(a.sourceSunId);
            const tgt = sunPosById.get(a.targetSunId);
            if (!src || !tgt) continue;
            drawMapLine(src.x, src.y, tgt.x, tgt.y, senderColor(ownerHex), true, false, 1);
          }
        }
      }
      }

      // Draw selection rings (click-to-select sources, alternative to drag).
      // One ring per selected planet/sun; prune ids whose entity is gone.
      {
        ctx.strokeStyle = myColor;
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.9;
        const stalePlanets: bigint[] = [];
        for (const selPlanetId of selectedPlanetIdsRef.current) {
          const sp = conn.db.planet.planetId.find(selPlanetId);
          if (sp) {
            const ringR = radiusForLevel(sp.level) + 7;
            ctx.beginPath();
            ctx.arc(sp.positionX * GRID_UNIT, sp.positionY * GRID_UNIT, ringR, 0, Math.PI * 2);
            ctx.stroke();
          } else {
            stalePlanets.push(selPlanetId);
          }
        }
        for (const id of stalePlanets) selectedPlanetIdsRef.current.delete(id);
        // A pruned (genuinely-gone) selection also drops from the pin; without
        // this the pin would keep referencing a deleted id. No-op when nothing
        // was pruned (updatePinnedSubscriptions early-outs on an unchanged set).
        if (stalePlanets.length > 0) syncSelCounts();
        const staleSuns: bigint[] = [];
        for (const selSunId of selectedSunIdsRef.current) {
          const ss = conn.db.sun.sun_id.find(selSunId);
          if (ss) {
            const ringR = SUN_BODY_RADIUS_PX + 9;
            ctx.beginPath();
            ctx.arc(ss.positionX * GRID_UNIT, ss.positionY * GRID_UNIT, ringR, 0, Math.PI * 2);
            ctx.stroke();
          } else {
            staleSuns.push(selSunId);
          }
        }
        for (const id of staleSuns) selectedSunIdsRef.current.delete(id);
        ctx.globalAlpha = 1;
      }

      // Draw marquee (rectangle) selection box
      const marquee = dragRef.current;
      if (marquee && marquee.type === "selectRect") {
        const [ax, ay] = screenToWorld(marquee.startScreenX, marquee.startScreenY);
        const [bx, by] = screenToWorld(marquee.currentScreenX, marquee.currentScreenY);
        const rx = Math.min(ax, bx), ry = Math.min(ay, by);
        const rw = Math.abs(bx - ax), rh = Math.abs(by - ay);
        ctx.fillStyle = myColor;
        ctx.globalAlpha = 0.1;
        ctx.fillRect(rx, ry, rw, rh);
        ctx.globalAlpha = 0.8;
        ctx.strokeStyle = myColor;
        ctx.lineWidth = 1;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }

      // Draw drag line
      const activeDrag = dragRef.current;
      if (activeDrag && activeDrag.type === "launch" && activeDrag.sourceWorldX !== undefined) {
        const [mx, my] = screenToWorld(activeDrag.currentScreenX, activeDrag.currentScreenY);
        const dxDrag = mx - activeDrag.sourceWorldX;
        const dyDrag = my - activeDrag.sourceWorldY!;
        const distGU = Math.sqrt(dxDrag * dxDrag + dyDrag * dyDrag) / GRID_UNIT;

        // Check if source has enough probes for at least 1 to arrive. `velMult` is
        // the Velocity travel bonus (planets near a friendly sun; 1 for sun swarms).
        // `srcX`/`srcY` (grid units) drive the distance-from-center travel speed.
        let sourceProbes = 0;
        let velMult = 1;
        let srcX = 0;
        let srcY = 0;
        if (activeDrag.sourceSunId != null) {
          const sourceSun = conn.db.sun.sun_id.find(activeDrag.sourceSunId);
          sourceProbes = sourceSun ? sourceSun.probeCount : 0;
          if (sourceSun) { srcX = sourceSun.positionX; srcY = sourceSun.positionY; }
        } else if (activeDrag.sourcePlanetId != null) {
          const sourcePlanet = conn.db.planet.planetId.find(activeDrag.sourcePlanetId);
          if (sourcePlanet) {
            const [spInterval, spCap] = effectiveStats(derived, sourcePlanet);
            const spElapsed = Math.max(0, now - Number(sourcePlanet.lastUpdateTick.toMillis()));
            sourceProbes = computeProbes(sourcePlanet.probeCount, sourcePlanet.level, sourcePlanet.ownerId != null, spElapsed, spInterval, spCap);
            velMult = velocityMultiplier(derived, sourcePlanet);
            srcX = sourcePlanet.positionX; srcY = sourcePlanet.positionY;
          }
        }

        // Preview the number of probes that would actually be sent: a held number
        // key picks a percentage (matching launch-on-release), otherwise the whole
        // swarm. Travel time depends on the source's distance from center, not count.
        const dragKeys = keysRef.current;
        let dragQuickPercent: number | null = null;
        for (let d = 0; d <= 9; d++) {
          if (dragKeys.has(String(d))) {
            dragQuickPercent = d === 0 ? 100 : d * 10;
            break;
          }
        }
        const sendCount = dragQuickPercent !== null
          ? computeSendCount(sourceProbes, dragQuickPercent, 1)
          : sourceProbes;

        ctx.strokeStyle = myColor;
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.6;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(activeDrag.sourceWorldX, activeDrag.sourceWorldY!);
        ctx.lineTo(mx, my);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;

        // Show the travel time at the cursor so the cost of distance (now speed,
        // not probe loss) is always visible.
        if (sendCount > 0) {
          ctx.fillStyle = myColor;
          ctx.font = `12px ${FONT_FAMILY}`;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          const srcCenter = galaxyCenterFor(conn.db.galaxy.iter(), srcX, srcY);
          const label = formatTravelTime(computeTravelTimeMs(distGU, srcX, srcY, srcCenter.cx, srcCenter.cy) / velMult);
          ctx.fillText(label, mx + 12 / cam.zoom, my - 12 / cam.zoom);
          ctx.textBaseline = "alphabetic";
          ctx.textAlign = "center";
        }
      }

      ctx.restore(); // world transform
      ctx.restore(); // DPR scale

      animFrameRef.current = requestAnimationFrame(render);
    };

    animFrameRef.current = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animFrameRef.current);
      window.removeEventListener("resize", resize);
    };
  }, [conn, myIdentity, screenToWorld]);

  // Input handlers
  useEffect(() => {
    const canvas = canvasRef.current!;

    const CLICK_THRESHOLD = 8; // pixels — if drag distance is less, treat as click

    const handleMouseDown = (e: MouseEvent) => {
      // Dismiss any open radial menu on a new click (not just the planet one).
      setPlanetPopup(null);
      setSunPopup(null);
      setBlackHolePopup(null);
      setIsDragging(true);

      // Ctrl/Cmd + drag starts a rectangle (marquee) selection of own planets.
      if (e.ctrlKey || e.metaKey) {
        dragRef.current = {
          type: "selectRect",
          startScreenX: e.clientX,
          startScreenY: e.clientY,
          currentScreenX: e.clientX,
          currentScreenY: e.clientY,
        };
        return;
      }

      const [wx, wy] = screenToWorld(e.clientX, e.clientY);
      const isZoomedOut = cameraRef.current.zoom < ZOOMED_OUT_GRID_THRESHOLD;

      // Black hole click → record it so mouseup can open its collapse menu (it sits
      // at a galaxy center where no sun/planet is, so it can be tested first).
      if (!isZoomedOut) {
        const bhGalaxyId = findBlackHoleAt(wx, wy);
        if (bhGalaxyId !== null) {
          dragRef.current = {
            type: "pan",
            startScreenX: e.clientX,
            startScreenY: e.clientY,
            sourceBlackHoleGalaxyId: bhGalaxyId,
            currentScreenX: e.clientX,
            currentScreenY: e.clientY,
          };
          return;
        }
      }

      // Check if clicking on an owned sun first (suns take priority)
      if (!isZoomedOut) {
        const sunId = findSunAt(wx, wy);
        if (sunId !== null) {
          const sun = conn.db.sun.sun_id.find(sunId);
          if (sun && sun.ownerId?.toHexString() === myIdentity) {
            dragRef.current = {
              type: "launch",
              startScreenX: e.clientX,
              startScreenY: e.clientY,
              sourceSunId: sunId,
              sourceWorldX: sun.positionX * GRID_UNIT,
              sourceWorldY: sun.positionY * GRID_UNIT,
              currentScreenX: e.clientX,
              currentScreenY: e.clientY,
            };
            dragPinRef.current = { sunId };
            refreshPins();
            return;
          }
          // Non-owned sun: treat as pan but record sun for click detection
          if (sun && sun.ownerId) {
            dragRef.current = {
              type: "pan",
              startScreenX: e.clientX,
              startScreenY: e.clientY,
              sourceSunId: sunId,
              currentScreenX: e.clientX,
              currentScreenY: e.clientY,
            };
            return;
          }
        }
      }

      const planetId = isZoomedOut ? findPlanetInGridCell(wx, wy) : findPlanetAt(wx, wy);

      if (planetId !== null && !isZoomedOut) {
        // Check if we own it
        const planet = conn.db.planet.planetId.find(planetId);
        if (planet && planet.ownerId?.toHexString() === myIdentity) {
          dragRef.current = {
            type: "launch",
            startScreenX: e.clientX,
            startScreenY: e.clientY,
            sourcePlanetId: planetId,
            sourceWorldX: planet.positionX * GRID_UNIT,
            sourceWorldY: planet.positionY * GRID_UNIT,
            currentScreenX: e.clientX,
            currentScreenY: e.clientY,
          };
          dragPinRef.current = { planetId };
          refreshPins();
          return;
        }
      }

      // Pan (also stores planet under cursor for click detection)
      dragRef.current = {
        type: "pan",
        startScreenX: e.clientX,
        startScreenY: e.clientY,
        sourcePlanetId: planetId ?? undefined,
        currentScreenX: e.clientX,
        currentScreenY: e.clientY,
      };
    };

    const handleMouseMove = (e: MouseEvent) => {
      const drag = dragRef.current;
      if (!drag) return;

      if (drag.type === "pan") {
        const dx = e.clientX - drag.currentScreenX;
        const dy = e.clientY - drag.currentScreenY;
        cameraRef.current.x -= dx / cameraRef.current.zoom;
        cameraRef.current.y -= dy / cameraRef.current.zoom;
      }

      drag.currentScreenX = e.clientX;
      drag.currentScreenY = e.clientY;
    };

    const handleMouseUp = (e: MouseEvent) => {
      const drag = dragRef.current;
      dragRef.current = null;
      setIsDragging(false);

      // Drop the drag-launch pin. The release logic below reads the source
      // synchronously (openAttackMenu materializes it into the slider) before the
      // swapped-out subscription is torn down, so this never evicts it too early.
      if (dragPinRef.current.planetId != null || dragPinRef.current.sunId != null) {
        dragPinRef.current = {};
        refreshPins();
      }

      if (!drag) return;

      // Rectangle (marquee) selection: add every owned planet whose center falls
      // inside the dragged box to the planet selection.
      if (drag.type === "selectRect") {
        const movedDist = Math.hypot(
          e.clientX - drag.startScreenX,
          e.clientY - drag.startScreenY
        );
        // Ctrl/Cmd + click (no drag) on an owned entity toggles its selection.
        if (movedDist < CLICK_THRESHOLD) {
          const [cx, cy] = screenToWorld(e.clientX, e.clientY);
          const isZoomedOut = cameraRef.current.zoom < ZOOMED_OUT_GRID_THRESHOLD;
          if (!isZoomedOut) {
            const sunId = findSunAt(cx, cy);
            if (sunId !== null) {
              const sun = conn.db.sun.sun_id.find(sunId);
              if (sun && sun.ownerId?.toHexString() === myIdentity) {
                handleSunSelectToggle(sunId);
              }
              return;
            }
          }
          const planetId = isZoomedOut ? findPlanetInGridCell(cx, cy) : findPlanetAt(cx, cy);
          if (planetId !== null) {
            const planet = conn.db.planet.planetId.find(planetId);
            if (planet && planet.ownerId?.toHexString() === myIdentity) {
              handlePlanetSelectToggle(planetId);
            }
          }
          return;
        }
        const [ax, ay] = screenToWorld(drag.startScreenX, drag.startScreenY);
        const [bx, by] = screenToWorld(e.clientX, e.clientY);
        const minX = Math.min(ax, bx), maxX = Math.max(ax, bx);
        const minY = Math.min(ay, by), maxY = Math.max(ay, by);
        let added = false;
        for (const planet of conn.db.planet.iter()) {
          if (planet.ownerId?.toHexString() !== myIdentity) continue;
          const px = planet.positionX * GRID_UNIT;
          const py = planet.positionY * GRID_UNIT;
          if (px >= minX && px <= maxX && py >= minY && py <= maxY) {
            selectedPlanetIdsRef.current.add(planet.planetId);
            added = true;
          }
        }
        if (added) selectedSunIdsRef.current.clear();
        syncSelCounts();
        return;
      }

      // Click on a black hole → open its radial (collapse) menu.
      if (drag.type === "pan" && drag.sourceBlackHoleGalaxyId !== undefined) {
        const movedDist = Math.hypot(
          e.clientX - drag.startScreenX,
          e.clientY - drag.startScreenY
        );
        if (movedDist < CLICK_THRESHOLD) {
          // If suns are selected, this click is the group sun→black-hole attack target
          // (mirrors group sun→sun / planet→sun); otherwise open the collapse menu.
          if (selectedSunIdsRef.current.size > 0) {
            openAttackMenu([...selectedSunIdsRef.current], ATTACK.sunBlackHole, drag.sourceBlackHoleGalaxyId);
            return;
          }
          const bh = conn.db.black_hole.galaxyId.find(drag.sourceBlackHoleGalaxyId);
          if (bh) {
            const [sx, sy] = worldToScreen(bh.positionX * GRID_UNIT, bh.positionY * GRID_UNIT);
            setPlanetPopup(null);
            setSunPopup(null);
            setBlackHolePopup({ galaxyId: drag.sourceBlackHoleGalaxyId, screenX: sx, screenY: sy });
          }
        }
        return;
      }

      // Click on empty space (no entity under cursor) clears any selection.
      if (drag.type === "pan" && drag.sourceSunId === undefined && drag.sourcePlanetId === undefined) {
        const movedDist = Math.hypot(
          e.clientX - drag.startScreenX,
          e.clientY - drag.startScreenY
        );
        if (movedDist < CLICK_THRESHOLD) {
          selectedPlanetIdsRef.current.clear();
          selectedSunIdsRef.current.clear();
          setPlanetPopup(null);
          setSunPopup(null);
          syncSelCounts();
        }
        return;
      }

      // Detect click on non-owned sun (pan with no movement)
      if (drag.type === "pan" && drag.sourceSunId !== undefined) {
        const movedDist = Math.hypot(
          e.clientX - drag.startScreenX,
          e.clientY - drag.startScreenY
        );
        if (movedDist < CLICK_THRESHOLD) {
          // If suns are selected, this click is the sun→sun attack target for all.
          if (selectedSunIdsRef.current.size > 0) {
            openAttackMenu([...selectedSunIdsRef.current], ATTACK.sunSun, drag.sourceSunId);
            return;
          }
          // If planets are selected, this click is the planet→sun attack target for all.
          if (selectedPlanetIdsRef.current.size > 0) {
            openAttackMenu([...selectedPlanetIdsRef.current], ATTACK.planetSun, drag.sourceSunId);
            return;
          }
          const sun = conn.db.sun.sun_id.find(drag.sourceSunId);
          if (sun?.ownerId && onPlayerSelect) {
            onPlayerSelect(sun.ownerId.toHexString());
          }
        }
        return;
      }

      // Detect click on non-owned planet (pan with no movement)
      if (drag.type === "pan" && drag.sourcePlanetId !== undefined) {
        const movedDist = Math.hypot(
          e.clientX - drag.startScreenX,
          e.clientY - drag.startScreenY
        );
        if (movedDist < CLICK_THRESHOLD) {
          // If planets are selected, this click is the attack target for all.
          if (selectedPlanetIdsRef.current.size > 0) {
            openAttackMenu([...selectedPlanetIdsRef.current], ATTACK.planetPlanet, drag.sourcePlanetId);
            setPlanetPopup(null);
            return;
          }
          const planet = conn.db.planet.planetId.find(drag.sourcePlanetId);
          if (planet?.ownerId && onPlayerSelect) {
            onPlayerSelect(planet.ownerId.toHexString());
          }
        }
        return;
      }

      // Sun-to-sun launch
      if (drag.type === "launch" && drag.sourceSunId !== undefined) {
        const movedDist = Math.hypot(
          e.clientX - drag.startScreenX,
          e.clientY - drag.startScreenY
        );
        if (movedDist < CLICK_THRESHOLD) {
          // Always open this sun's radial menu (Select happens via its button).
          const sun = conn.db.sun.sun_id.find(drag.sourceSunId);
          if (sun) {
            const [sx, sy] = worldToScreen(sun.positionX * GRID_UNIT, sun.positionY * GRID_UNIT);
            setPlanetPopup(null);
            setSunPopup({ sunId: drag.sourceSunId, screenX: sx, screenY: sy });
          }
          return;
        }

        const [wx, wy] = screenToWorld(e.clientX, e.clientY);
        const keys = keysRef.current;

        // Dropped on a black hole → sun attacks it (super-probes convert
        // MEGAPROBE_COST:1 into megaprobes on arrival).
        const targetBhGalaxyId = findBlackHoleAt(wx, wy);
        if (targetBhGalaxyId !== null) {
          if (keys.has(" ")) {
            // Quick SPACE-drag uses the default (one megaprobe) threshold; use the
            // radial menu's Auto dial to pick a custom one.
            conn.reducers.setSunBlackHoleAttackAutomation({ sourceSunId: drag.sourceSunId, targetGalaxyId: targetBhGalaxyId, threshold: 1000 });
            forceUpdate((n) => n + 1);
            return;
          }
          const source = conn.db.sun.sun_id.find(drag.sourceSunId);
          const maxProbes = source?.probeCount ?? 0;
          let quickPercent: number | null = null;
          for (let d = 0; d <= 9; d++) {
            if (keys.has(String(d))) { quickPercent = d === 0 ? 100 : d * 10; break; }
          }
          if (maxProbes >= MEGAPROBE_COST && quickPercent !== null) {
            const count = computeSendCount(maxProbes, quickPercent, 1);
            if (count >= MEGAPROBE_COST && count <= maxProbes) {
              conn.reducers.launchSunSwarmAtBlackHole({ sourceSunId: drag.sourceSunId, targetGalaxyId: targetBhGalaxyId, probeCount: count });
            }
          } else {
            openAttackMenu([drag.sourceSunId], ATTACK.sunBlackHole, targetBhGalaxyId);
          }
          return;
        }

        const targetSunId = findSunAt(wx, wy);
        if (targetSunId === null || targetSunId === drag.sourceSunId) return;

        // If SPACE is held, set sun attack automation — allowed even when the
        // source has 0 super-probes (the automation fires once probes build up).
        if (keys.has(" ")) {
          conn.reducers.setSunAttackAutomation({ sourceSunId: drag.sourceSunId, targetSunId });
          forceUpdate((n) => n + 1);
          return;
        }

        const source = conn.db.sun.sun_id.find(drag.sourceSunId);
        if (!source) return;
        const target = conn.db.sun.sun_id.find(targetSunId);
        if (!target) return;

        const maxProbes = source.probeCount;

        // Check for quick % send via held number key
        let quickPercent: number | null = null;
        for (let d = 0; d <= 9; d++) {
          if (keys.has(String(d))) {
            quickPercent = d === 0 ? 100 : d * 10;
            break;
          }
        }

        if (maxProbes >= 1 && quickPercent !== null) {
          // Quick send when number key held — skip slider
          const count = computeSendCount(maxProbes, quickPercent, 1);
          if (count <= maxProbes) {
            conn.reducers.launchSunSwarm({ sourceSunId: drag.sourceSunId, targetSunId, probeCount: count });
          }
        } else {
          openAttackMenu([drag.sourceSunId], ATTACK.sunSun, targetSunId);
        }
        return;
      }

      // If it was a launch drag, check if it was actually a click (no movement)
      if (drag.type === "launch" && drag.sourcePlanetId !== undefined) {
        const movedDist = Math.hypot(
          e.clientX - drag.startScreenX,
          e.clientY - drag.startScreenY
        );

        if (movedDist < CLICK_THRESHOLD) {
          // With a multi-selection active, a click designates this planet as the
          // send target (reinforce, since it's your own) — same as clicking any
          // other planet. Otherwise open its management radial menu (the Select
          // button there starts/extends a selection).
          if (selectedPlanetIdsRef.current.size > 0) {
            openAttackMenu([...selectedPlanetIdsRef.current], ATTACK.planetPlanet, drag.sourcePlanetId);
            return;
          }
          const sourcePlanet = conn.db.planet.planetId.find(drag.sourcePlanetId);
          if (sourcePlanet) {
            const [sx, sy] = worldToScreen(sourcePlanet.positionX * GRID_UNIT, sourcePlanet.positionY * GRID_UNIT);
            setSunPopup(null);
            setPlanetPopup({
              planetId: drag.sourcePlanetId,
              screenX: sx,
              screenY: sy,
            });
          }
          return;
        }

        // A drag-and-drop is a single-source action: drop any active multi-selection
        // and do the usual one-planet attack/reinforce.
        if (selectedPlanetIdsRef.current.size > 0 || selectedSunIdsRef.current.size > 0) {
          selectedPlanetIdsRef.current.clear();
          selectedSunIdsRef.current.clear();
          syncSelCounts();
        }

        const [wx, wy] = screenToWorld(e.clientX, e.clientY);
        const targetId = findPlanetAt(wx, wy);

        // Check for quick % send via held number key
        const keys = keysRef.current;
        let quickPercent: number | null = null;
        for (let d = 0; d <= 9; d++) {
          if (keys.has(String(d))) {
            quickPercent = d === 0 ? 100 : d * 10;
            break;
          }
        }

        // Dropped on a planet target.
        if (targetId !== null && targetId !== drag.sourcePlanetId) {
          // If SPACE is held, set attack automation instead of launching
          if (keys.has(" ")) {
            // Quick SPACE-drag setup uses the default threshold; use the radial
            // menu's Auto dial to pick a custom one.
            conn.reducers.setAttackAutomation({ sourcePlanetId: drag.sourcePlanetId, targetPlanetId: targetId, threshold: 1000 });
            forceUpdate((n) => n + 1);
            return;
          }

          const source = conn.db.planet.planetId.find(drag.sourcePlanetId);
          if (!source) return;
          const target = conn.db.planet.planetId.find(targetId);
          if (!target) return;
          if (derivedDirtyRef.current || !derivedRef.current) {
            derivedRef.current = buildDerivedData(conn, myIdentity);
            derivedDirtyRef.current = false;
          }
          const [srcInterval, srcRate] = effectiveStats(derivedRef.current, source);
          const maxProbes = computeProbes(source.probeCount, source.level, source.ownerId != null, Math.max(0, Date.now() - Number(source.lastUpdateTick.toMillis())), srcInterval, srcRate);

          if (maxProbes >= 1 && quickPercent !== null) {
            // Quick send when number key held — skip slider
            const count = computeSendCount(maxProbes, quickPercent, 1);
            if (count <= maxProbes) {
              conn.reducers.launchSwarm({ sourcePlanetId: drag.sourcePlanetId, targetPlanetId: targetId, probeCount: count });
            }
          } else {
            // Show the attack/reinforce radial menu (single source from this drag)
            openAttackMenu([drag.sourcePlanetId], ATTACK.planetPlanet, targetId);
          }
          return;
        }

        // Planets cannot attack a black hole directly — only suns can (super-probes
        // convert into megaprobes there). Dropping a planet swarm on a black hole is
        // an explicit no-op so it can never fall through to an attack.
        if (findBlackHoleAt(wx, wy) !== null) return;

        // Otherwise: dropped on a sun → planet attacks the sun (probes convert
        // 1000:1 into super-probes on arrival). Same flow as a planet attack, no warning.
        const targetSunId = findSunAt(wx, wy);
        if (targetSunId !== null) {
          // If SPACE is held, set planet→sun attack automation instead of launching.
          if (keys.has(" ")) {
            // Quick SPACE-drag setup uses the default threshold; use the radial
            // menu's Auto dial to pick a custom one.
            conn.reducers.setPlanetSunAttackAutomation({ sourcePlanetId: drag.sourcePlanetId, targetSunId, threshold: 1000 });
            forceUpdate((n) => n + 1);
            return;
          }
          const source = conn.db.planet.planetId.find(drag.sourcePlanetId);
          if (!source) return;
          if (derivedDirtyRef.current || !derivedRef.current) {
            derivedRef.current = buildDerivedData(conn, myIdentity);
            derivedDirtyRef.current = false;
          }
          const [srcInterval, srcRate] = effectiveStats(derivedRef.current, source);
          const maxProbes = computeProbes(source.probeCount, source.level, source.ownerId != null, Math.max(0, Date.now() - Number(source.lastUpdateTick.toMillis())), srcInterval, srcRate);
          if (maxProbes >= SUPERPROBE_COST && quickPercent !== null) {
            const count = computeSendCount(maxProbes, quickPercent, 1);
            // A sun attack needs at least one whole super-probe; skip otherwise.
            if (count >= SUPERPROBE_COST && count <= maxProbes) {
              conn.reducers.launchSwarmAtSun({ sourcePlanetId: drag.sourcePlanetId, targetSunId, probeCount: count });
            }
          } else {
            openAttackMenu([drag.sourcePlanetId], ATTACK.planetSun, targetSunId);
          }
        }
      }
    };

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();

      const cam = cameraRef.current;
      // Keep the world point under the cursor fixed while zooming.
      const [wx, wy] = screenToWorld(e.clientX, e.clientY);

      const factor = e.ctrlKey
        ? 1 - e.deltaY * 0.01 // Pinch-to-zoom
        : e.deltaY > 0
          ? 0.9
          : 1.1;
      cam.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.zoom * factor));

      // Re-anchor: shift the camera so (wx, wy) maps back to the cursor.
      const lw = window.innerWidth;
      const lh = window.innerHeight;
      cam.x = wx - (e.clientX - lw / 2) / cam.zoom;
      cam.y = wy - (e.clientY - lh / 2) / cam.zoom;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      keysRef.current.add(e.key);
      if (e.key === "=" || e.key === "+") {
        cameraRef.current.zoom = Math.min(MAX_ZOOM, cameraRef.current.zoom * 1.1);
      } else if (e.key === "-") {
        cameraRef.current.zoom = Math.max(MIN_ZOOM, cameraRef.current.zoom * 0.9);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      // Always clear the key, even if released while a form field is focused —
      // otherwise a key pressed on the canvas and released over an input stays
      // "held" and silently forces automation/quick-% on the next drag.
      keysRef.current.delete(e.key);
    };

    // Losing focus (Alt-Tab, clicking away) never fires keyup for held keys, so
    // clear everything to avoid a stuck modifier changing the next interaction.
    const handleWindowBlur = () => keysRef.current.clear();

    // Suppress the native context menu during Ctrl+drag marquee selection
    // (Ctrl+click otherwise opens it, especially on macOS).
    const handleContextMenu = (e: MouseEvent) => {
      if (e.ctrlKey || e.metaKey || dragRef.current?.type === "selectRect") {
        e.preventDefault();
      }
    };

    canvas.addEventListener("mousedown", handleMouseDown);
    canvas.addEventListener("mousemove", handleMouseMove);
    canvas.addEventListener("mouseup", handleMouseUp);
    canvas.addEventListener("contextmenu", handleContextMenu);
    canvas.addEventListener("wheel", handleWheel, { passive: false });
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleWindowBlur);

    // Touch support
    let lastTouchDist = 0;
    let lastTouchCenter = { x: 0, y: 0 };

    const handleTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      if (e.touches.length === 1) {
        const t = e.touches[0];
        handleMouseDown({ clientX: t.clientX, clientY: t.clientY } as MouseEvent);
      } else if (e.touches.length === 2) {
        dragRef.current = null;
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        lastTouchDist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
        lastTouchCenter = {
          x: (t1.clientX + t2.clientX) / 2,
          y: (t1.clientY + t2.clientY) / 2,
        };
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      e.preventDefault();
      if (e.touches.length === 1) {
        const t = e.touches[0];
        handleMouseMove({ clientX: t.clientX, clientY: t.clientY } as MouseEvent);
      } else if (e.touches.length === 2) {
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
        const center = {
          x: (t1.clientX + t2.clientX) / 2,
          y: (t1.clientY + t2.clientY) / 2,
        };
        if (lastTouchDist > 0) {
          const scale = dist / lastTouchDist;
          cameraRef.current.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cameraRef.current.zoom * scale));
        }
        const dx = center.x - lastTouchCenter.x;
        const dy = center.y - lastTouchCenter.y;
        cameraRef.current.x -= dx / cameraRef.current.zoom;
        cameraRef.current.y -= dy / cameraRef.current.zoom;
        lastTouchDist = dist;
        lastTouchCenter = center;
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      e.preventDefault();
      if (e.changedTouches.length === 1 && e.touches.length === 0) {
        const t = e.changedTouches[0];
        handleMouseUp({ clientX: t.clientX, clientY: t.clientY } as MouseEvent);
      }
    };

    canvas.addEventListener("touchstart", handleTouchStart, { passive: false });
    canvas.addEventListener("touchmove", handleTouchMove, { passive: false });
    canvas.addEventListener("touchend", handleTouchEnd);

    return () => {
      canvas.removeEventListener("mousedown", handleMouseDown);
      canvas.removeEventListener("mousemove", handleMouseMove);
      canvas.removeEventListener("mouseup", handleMouseUp);
      canvas.removeEventListener("contextmenu", handleContextMenu);
      canvas.removeEventListener("wheel", handleWheel);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleWindowBlur);
      canvas.removeEventListener("touchstart", handleTouchStart);
      canvas.removeEventListener("touchmove", handleTouchMove);
      canvas.removeEventListener("touchend", handleTouchEnd);
    };
  }, [conn, myIdentity, screenToWorld, worldToScreen, findPlanetAt, findPlanetInGridCell, findSunAt, openAttackMenu, onPlayerSelect, syncSelCounts, refreshPins, handlePlanetSelectToggle, handleSunSelectToggle]);

  // Apply the chosen percentage to each source individually and launch via the
  // descriptor. Sources below the conversion floor (`outOfRange`) are skipped, as is any
  // per-source count that would round below the floor — those would arrive as zero.
  const handleAttackSend = (percent: number) => {
    if (attackSlider) {
      const { descriptor, targetId } = attackSlider;
      for (const s of attackSlider.sources) {
        if (s.outOfRange) continue;
        const count = percent >= 100 ? s.max : computeSendCount(s.max, percent, 1);
        if (count < descriptor.minPayload || count > s.max) continue;
        descriptor.launch(conn, { sourceId: s.id, targetId, count });
      }
    }
    setAttackSlider(null);
    selectedPlanetIdsRef.current.clear();
    selectedSunIdsRef.current.clear();
    syncSelCounts();
  };

  // Exact arriving-unit preview for a send percentage: mirrors `handleAttackSend`'s
  // per-source loop, then applies the server's cross-galaxy loss and the minPayload
  // conversion. Per-source because a selection can straddle a galaxy boundary.
  const attackArrivingAt = (percent: number): number => {
    if (!attackSlider) return 0;
    const { descriptor, sources } = attackSlider;
    let total = 0;
    for (const s of sources) {
      if (s.outOfRange) continue;
      const count = percent >= 100 ? s.max : computeSendCount(s.max, percent, 1);
      if (count < descriptor.minPayload || count > s.max) continue;
      total += Math.floor(applyCrossGalaxyLoss(count, s.crossGalaxy) / descriptor.minPayload);
    }
    return total;
  };

  // Upgrade each given planet (the menu passes only the affordable, non-max ones).
  const handleUpgrade = (planetIds: bigint[]) => {
    for (const planetId of planetIds) conn.reducers.upgradePlanet({ planetId });
    setPlanetPopup(null);
  };

  // All-or-nothing toggle: if every source already has an attack automation pointed at
  // THIS target, clear it for all; otherwise (re)target it for all. Target-aware for
  // every kind, so pressing Set on a source already relaying elsewhere retargets it
  // rather than clearing. Automation is allowed even on sources below the conversion
  // floor — it fires only once the source accumulates ≥ its threshold (always ≥1000
  // for tiered relays), so it never wastes. `threshold` is ignored by sun→sun relays.
  const handleAttackAuto = (threshold: number) => {
    if (!attackSlider) return;
    const { descriptor, targetId, sources } = attackSlider;
    const allAuto = sources.every((s) => descriptor.matchAutomation(conn, s.id, targetId) !== undefined);
    for (const s of sources) {
      if (allAuto) {
        descriptor.clearAutomation(conn, s.id);
      } else {
        descriptor.setAutomation(conn, { sourceId: s.id, targetId, threshold });
      }
    }
    setAttackSlider(null);
    forceUpdate((n) => n + 1);
  };

  // Collapse a galaxy's black hole. Confirmed first, never fired straight from the
  // menu: this destroys every planet and sun the collapser holds in that galaxy, and
  // it is irreversible. The reducer only runs from the dialog's onConfirm.
  const handleCollapseBlackHole = (galaxyId: bigint) => {
    setBlackHolePopup(null);
    setConfirmCollapse(galaxyId);
  };

  // All-or-nothing toggle: if every given planet already has upgrade automation,
  // clear it for all; otherwise set it for all.
  const handleAutoUpgrade = (planetIds: bigint[]) => {
    if (planetIds.length === 0) return;
    const allAuto = planetIds.every((id) => !!conn.db.upgrade_automation.planetId.find(id));
    for (const planetId of planetIds) {
      if (allAuto) {
        conn.reducers.clearUpgradeAutomation({ planetId });
      } else {
        conn.reducers.setUpgradeAutomation({ planetId });
      }
    }
    setPlanetPopup(null);
    forceUpdate((n) => n + 1);
  };

  // Clear any attack automation on the given planets (no-op for planets without it).
  const handleRemoveAutoAttacks = (planetIds: bigint[]) => {
    if (planetIds.length === 0) return;
    for (const planetId of planetIds) {
      if (conn.db.attack_automation.sourcePlanetId.find(planetId)) {
        conn.reducers.clearAttackAutomation({ sourcePlanetId: planetId });
      }
    }
    forceUpdate((n) => n + 1);
  };

  // Multi-selection counts for the top-center header come from mirrored state
  // (selCounts) so we never read the selection refs during render. Only one kind
  // is ever non-zero (planets and suns are mutually exclusive).
  const { planets: selectedPlanetCount, suns: selectedSunCount } = selCounts;
  // Snapshot the live selection for the header action buttons. Reading the ref here
  // is safe: this block only renders when selCounts (state) says planets are selected,
  // and our own actions call forceUpdate so the toggle states stay fresh.
  const selectedPlanetIds = selectedPlanetCount > 0 ? Array.from(selectedPlanetIdsRef.current) : [];
  const allSelectedAutoUpgrade =
    selectedPlanetIds.length > 0 && selectedPlanetIds.every((id) => upgradeAutoRef.current.has(id));
  const anySelectedAutoAttack = selectedPlanetIds.some((id) => attackAutoRef.current.has(id));
  const clearSelection = () => {
    selectedPlanetIdsRef.current.clear();
    selectedSunIdsRef.current.clear();
    setPlanetPopup(null);
    setSunPopup(null);
    syncSelCounts();
  };

  return (
    <>
      <canvas
        ref={canvasRef}
        style={{ display: "block", width: "100%", height: "100%", cursor: isDragging ? "grabbing" : "default" }}
      />
      {(selectedPlanetCount > 0 || selectedSunCount > 0) && (
        <div style={{
          position: "absolute",
          top: 68,
          left: "50%",
          transform: "translateX(-50%)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 6,
          fontFamily: FONT_FAMILY,
          fontSize: "0.8rem",
          color: "#fff",
          zIndex: 20,
        }}>
          <div style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            background: "rgba(8, 8, 15, 0.85)",
            borderRadius: 6,
            padding: "6px 10px",
            border: "1px solid #222",
          }}>
            <span>
              {selectedPlanetCount > 0
                ? `${selectedPlanetCount} ${selectedPlanetCount === 1 ? "planet" : "planets"} selected`
                : `${selectedSunCount} ${selectedSunCount === 1 ? "sun" : "suns"} selected`}
            </span>
            <button
              onClick={clearSelection}
              title="Clear selection"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 20,
                height: 20,
                borderRadius: "50%",
                border: "1px solid rgba(255,255,255,0.2)",
                background: "rgba(255,255,255,0.08)",
                color: "#fff",
                cursor: "pointer",
                padding: 0,
                lineHeight: 1,
                fontSize: "0.8rem",
              }}
            >
              <X size={14} />
            </button>
          </div>
          {selectedPlanetCount > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <button
                onClick={() => handleAutoUpgrade(selectedPlanetIds)}
                title={allSelectedAutoUpgrade ? "Disable auto-upgrade on selected planets" : "Enable auto-upgrade on selected planets"}
                style={{
                  fontFamily: FONT_FAMILY,
                  fontSize: "0.75rem",
                  color: "#fff",
                  cursor: "pointer",
                  borderRadius: 6,
                  padding: "5px 9px",
                  border: allSelectedAutoUpgrade ? `1px solid ${CYAN}` : "1px solid #222",
                  background: allSelectedAutoUpgrade ? "rgba(0, 200, 255, 0.18)" : "rgba(8, 8, 15, 0.85)",
                }}
              >
                Auto-upgrade{allSelectedAutoUpgrade ? " ✓" : ""}
              </button>
              <button
                onClick={() => handleUpgrade(selectedPlanetIds)}
                title="Upgrade level of selected planets (only those that can afford it)"
                style={{
                  fontFamily: FONT_FAMILY,
                  fontSize: "0.75rem",
                  color: "#fff",
                  cursor: "pointer",
                  borderRadius: 6,
                  padding: "5px 9px",
                  border: "1px solid #222",
                  background: "rgba(8, 8, 15, 0.85)",
                }}
              >
                Upgrade level
              </button>
              <button
                onClick={() => handleRemoveAutoAttacks(selectedPlanetIds)}
                disabled={!anySelectedAutoAttack}
                title="Remove auto attacks from selected planets"
                style={{
                  fontFamily: FONT_FAMILY,
                  fontSize: "0.75rem",
                  color: anySelectedAutoAttack ? "#fff" : "#667",
                  cursor: anySelectedAutoAttack ? "pointer" : "default",
                  borderRadius: 6,
                  padding: "5px 9px",
                  border: "1px solid #222",
                  background: "rgba(8, 8, 15, 0.85)",
                  opacity: anySelectedAutoAttack ? 1 : 0.5,
                }}
              >
                Remove auto attacks
              </button>
            </div>
          )}
        </div>
      )}
      {isZoomedOutState && (
        <div style={{
          position: "absolute",
          bottom: 16,
          left: 16,
          display: "flex",
          flexDirection: "column",
          gap: 4,
          fontFamily: FONT_FAMILY,
          fontSize: "0.72rem",
          zIndex: 10,
          background: "rgba(8, 8, 15, 0.85)",
          borderRadius: 6,
          padding: "8px 10px",
          border: "1px solid #222",
        }}>
          {(["default", "strategic", "logistics"] as const).map((mode) => (
            <label key={mode} style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", color: mapMode === mode ? "#fff" : "#667" }}>
              <input
                type="radio"
                name="mapMode"
                value={mode}
                checked={mapMode === mode}
                onChange={() => setMapMode(mode)}
                style={{ accentColor: CYAN, margin: 0 }}
              />
              {mode === "default" ? "Default" : mode === "strategic" ? "Strategic" : "Logistics"}
            </label>
          ))}
        </div>
      )}
      {attackSlider && (
        <AttackRadialMenu
          max={attackSlider.aggMax}
          timeLabel={attackSlider.timeLabel}
          x={attackSlider.screenX}
          y={attackSlider.screenY}
          onSend={handleAttackSend}
          onCancel={() => setAttackSlider(null)}
          onAutomate={handleAttackAuto}
          // Automated when every source already relays to THIS target (target-aware).
          isAutomated={attackSlider.sources.every((s) => attackSlider.descriptor.matchAutomation(conn, s.id, attackSlider.targetId) !== undefined)}
          thresholdAuto={attackSlider.descriptor.threshold.configurable}
          thresholdMin={attackSlider.descriptor.threshold.min}
          thresholdMax={attackSlider.descriptor.threshold.max}
          thresholdUnit={attackSlider.descriptor.threshold.unit}
          // No eligible source (all below the conversion floor) → disable the % send,
          // but keep Auto reachable (automation waits for the source to grow).
          minPayload={attackSlider.descriptor.minPayload}
          sendDisabled={attackSlider.aggMax === 0}
          // Warn before committing: crossing a galaxy boundary halves the swarm at launch.
          crossGalaxy={
            attackSlider.sources.every((s) => s.crossGalaxy)
              ? "all"
              : attackSlider.sources.some((s) => s.crossGalaxy)
                ? "some"
                : "none"
          }
          arrivingAt={attackArrivingAt}
          currentThreshold={(() => {
            for (const s of attackSlider.sources) {
              const m = attackSlider.descriptor.matchAutomation(conn, s.id, attackSlider.targetId);
              if (m) return m.threshold;
            }
            return undefined;
          })()}
        />
      )}
      {planetPopup && (
        <PlanetRadialMenu
          conn={conn}
          planetId={planetPopup.planetId}
          screenX={planetPopup.screenX}
          screenY={planetPopup.screenY}
          myIdentity={myIdentity}
          onUpgrade={handleUpgrade}
          onClose={() => setPlanetPopup(null)}
          onAutoUpgrade={handleAutoUpgrade}
          onSelect={handlePlanetSelectToggle}
          // Selection is held in a ref (not state) because the canvas loop reads
          // it imperatively; the menu acts on the whole selection set. Reading the
          // ref at open time is correct (forceUpdate re-renders on changes).
          // eslint-disable-next-line react-hooks/refs
          selectedPlanetIds={[...selectedPlanetIdsRef.current]}
        />
      )}
      {sunPopup && (
        <SunRadialMenu
          conn={conn}
          sunId={sunPopup.sunId}
          screenX={sunPopup.screenX}
          screenY={sunPopup.screenY}
          myIdentity={myIdentity}
          onClose={() => setSunPopup(null)}
          onSelect={handleSunSelectToggle}
          // See note above: selection lives in a ref read by the canvas loop.
          // eslint-disable-next-line react-hooks/refs
          selectedSunIds={[...selectedSunIdsRef.current]}
        />
      )}
      {blackHolePopup && (
        <BlackHoleRadialMenu
          conn={conn}
          galaxyId={blackHolePopup.galaxyId}
          screenX={blackHolePopup.screenX}
          screenY={blackHolePopup.screenY}
          myIdentity={myIdentity}
          onClose={() => setBlackHolePopup(null)}
          onCollapse={handleCollapseBlackHole}
        />
      )}
      {(() => {
        if (confirmCollapse === null) return null;
        // Spell out both halves of the trade. The collapse is an immediate net loss —
        // it destroys the empire that qualified you for it — and the prestige only pays
        // back over the rebuild, so the player needs the numbers before committing.
        // Look up by the resolved `myIdentity`, not `conn.identity`: on a linked
        // secondary device those differ, and the account row lives under the primary.
        const me = [...conn.db.player.iter()].find(
          (p) => p.identity.toHexString() === myIdentity,
        );
        const prestige = me?.collapseCount ?? 0;
        const before = sunEnergyPerTick(prestige);
        const after = sunEnergyPerTick(prestige + 1);
        return (
          <ConfirmDialog
            open
            title="Collapse black hole"
            detail={
              `This destroys the entire galaxy — every planet and sun in it, including your own. ` +
              `You gain a prestige level: each sun you own will earn ${after} energy per minute ` +
              `instead of ${before}, permanently and everywhere. This cannot be undone.`
            }
            confirmLabel="Collapse"
            onConfirm={() => {
              conn.reducers.collapseBlackHole({ galaxyId: confirmCollapse });
              setConfirmCollapse(null);
            }}
            onCancel={() => setConfirmCollapse(null)}
          />
        );
      })()}
    </>
  );
});

export default GameCanvas;

