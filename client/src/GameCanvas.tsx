import { useEffect, useRef, useCallback, useState, forwardRef, useImperativeHandle } from "react";
import { DbConnection } from "./generated";
import { updateChunkSubscriptions } from "./db";
import RadialMenu from "./RadialMenu";
import type { RadialMenuItem } from "./RadialMenu";
import {
  GRID_UNIT,
  BG_COLOR,
  GRID_COLOR,
  CYAN,
  PINK,
  NEUTRAL_COLOR,
  NEUTRAL_RING,
  radiusForLevel,
  capacityForLevel,
  upgradeCost,
} from "./constants";

const FONT_FAMILY = "'Helvetica Neue', sans-serif";
const PRODUCTION_INTERVAL_MS = 60000;

/** Client-side mirror of server apply_production logic */
function computeProbes(planet: { probeCount: number; level: number; ownerId: unknown; lastUpdateTick: { toMillis(): bigint } }, now: number): number {
  const cap = capacityForLevel(planet.level);
  let count = planet.probeCount;
  const lastTickMs = Number(planet.lastUpdateTick.toMillis());
  const elapsedMs = Math.max(0, now - lastTickMs);
  const fullTicks = Math.floor(elapsedMs / PRODUCTION_INTERVAL_MS);
  if (fullTicks > 0 && planet.ownerId != null) {
    if (count > cap) {
      count = Math.max(cap, count - fullTicks);
    } else {
      count = Math.min(cap, count + fullTicks);
    }
  }
  return count;
}

interface Camera {
  x: number;
  y: number;
  zoom: number;
}

interface DragState {
  type: "pan" | "launch";
  startScreenX: number;
  startScreenY: number;
  sourcePlanetId?: bigint;
  sourceWorldX?: number;
  sourceWorldY?: number;
  currentScreenX: number;
  currentScreenY: number;
}

export interface GameCanvasHandle {
  focusPlayer: () => void;
  focusIdentity: (identity: string) => void;
  focusPlanet: (x: number, y: number) => void;
}

interface Props {
  conn: DbConnection;
  myIdentity: string;
}

const GameCanvas = forwardRef<GameCanvasHandle, Props>(function GameCanvas({ conn, myIdentity }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cameraRef = useRef<Camera>({ x: 0, y: 0, zoom: 1 });
  const dragRef = useRef<DragState | null>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const animFrameRef = useRef<number>(0);
  const playerColorsRef = useRef<Map<string, { color: string; username: string }>>(new Map());
  const myPlayerRef = useRef<{ premium: boolean } | null>(null);

  const [, forceUpdate] = useState(0); // trigger re-render when automation subscriptions change (for menu highlight)
  const [sliderState, setSliderState] = useState<{
    visible: boolean;
    sourcePlanetId: bigint;
    targetPlanetId: bigint;
    maxProbes: number;
    minProbes: number;
    outOfRange: boolean;
    screenX: number;
    screenY: number;
  } | null>(null);

  const [planetPopup, setPlanetPopup] = useState<{
    planetId: bigint;
    screenX: number;
    screenY: number;
  } | null>(null);

  const [selectedPlanetId, setSelectedPlanetId] = useState<bigint | null>(null);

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

  // Find planet under cursor
  const findPlanetAt = useCallback(
    (wx: number, wy: number) => {
      let closest: { id: bigint; dist: number } | null = null;
      for (const planet of conn.db.planet.iter()) {
        const dx = planet.positionX * GRID_UNIT - wx;
        const dy = planet.positionY * GRID_UNIT - wy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const r = radiusForLevel(planet.level);
        if (dist <= r * 2.0 && (!closest || dist < closest.dist)) {
          closest = { id: planet.planetId, dist };
        }
      }
      return closest?.id ?? null;
    },
    [conn]
  );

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
      const map = new Map<string, { color: string; username: string }>();
      let foundMyPlayer: { premium: boolean } | null = null;
      for (const p of conn.db.player.iter()) {
        const hex = p.identity.toHexString();
        map.set(hex, { color: p.color, username: p.username });
        if (hex === myIdentity) {
          foundMyPlayer = { premium: p.premium };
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

  // Expose focusPlayer to parent via ref
  useImperativeHandle(ref, () => ({
    focusPlayer() {
      this.focusIdentity(myIdentity);
    },
    focusIdentity(identity: string) {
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
  }), [conn, myIdentity]);

  // Render loop
  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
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

    const render = () => {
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
      const dpr = window.devicePixelRatio || 1;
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
      const gridSize = GRID_UNIT;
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
        const isMine =
          isOwned &&
          planet.ownerId!.toHexString() === myIdentity;

        if (isMine) {
          ringColor = myColor;
          fillColor = "#0a1a2a";
        } else if (isOwned) {
          ringColor =
            playerColors.get(planet.ownerId!.toHexString())?.color || PINK;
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

        // Compute client-side lazy production
        const cap = capacityForLevel(planet.level);
        let displayProbes = computeProbes(planet, now);
        let fraction = 0;
        if (isOwned) {
          const lastTickMs = Number(planet.lastUpdateTick.toMillis());
          const elapsedMs = now - lastTickMs;
          // Fractional progress toward next tick (for arc animation)
          fraction = Math.min(1, (elapsedMs % PRODUCTION_INTERVAL_MS) / PRODUCTION_INTERVAL_MS);
        }

        // Production clock arc (for owned planets)
        if (isOwned) {
          if (displayProbes < cap) {
            ctx.beginPath();
            ctx.arc(
              px,
              py,
              r + 4,
              -Math.PI / 2,
              -Math.PI / 2 + fraction * Math.PI * 2
            );
            ctx.strokeStyle = (isMine ? myColor : ringColor) + "88";
            ctx.lineWidth = 2;
            ctx.lineCap = "round";
            ctx.stroke();
            ctx.lineCap = "butt";
          } else if (displayProbes > cap) {
            ctx.beginPath();
            ctx.arc(
              px,
              py,
              r + 4,
              -Math.PI / 2 + Math.PI * 2 - fraction * Math.PI * 2,
              -Math.PI / 2 + Math.PI * 2
            );
            ctx.strokeStyle = (isMine ? myColor : ringColor) + "88";
            ctx.lineWidth = 2;
            ctx.lineCap = "round";
            ctx.stroke();
            ctx.lineCap = "butt";
          }
        }

        // Probe count text (use owner color)
        ctx.fillStyle = ringColor;
        ctx.font = `${Math.max(12, r * 0.55)}px ${FONT_FAMILY}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(displayProbes), px, py);

        // Pulsating ring when upgrade is affordable
        if (isMine && planet.level < 10) {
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

        // Automation indicators
        if (isMine) {
          // Attack automation indicator: animated dotted line from source to target
          // Skip if there's already a swarm in transit on the same path
          const attackAuto = conn.db.attack_automation.sourcePlanetId.find(planet.planetId);
          if (attackAuto) {
            const target = conn.db.planet.planetId.find(attackAuto.targetPlanetId);
            if (target) {
              const hasActiveSwarm = Array.from(conn.db.swarm.iter()).some(
                s => s.sourceX === planet.positionX && s.sourceY === planet.positionY
                  && s.targetX === target.positionX && s.targetY === target.positionY
              );
              if (!hasActiveSwarm) {
                const tx = target.positionX * GRID_UNIT;
                const ty = target.positionY * GRID_UNIT;
                ctx.save();
                ctx.globalAlpha = 0.1;
                ctx.strokeStyle = myColor;
                ctx.lineWidth = 1.5;
                ctx.setLineDash([6, 4]);
                // Animate dash offset to show direction (source → target)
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
          const upgradeAuto = conn.db.upgrade_automation.planetId.find(planet.planetId);
          if (upgradeAuto) {
            ctx.save();
            ctx.globalAlpha = 0.1;
            ctx.strokeStyle = myColor;
            ctx.lineWidth = 1.5;
            ctx.setLineDash([4, 3]);
            // Animate dash offset to rotate clockwise
            ctx.lineDashOffset = -(now * 0.002) % 7;
            ctx.beginPath();
            ctx.arc(px, py, r + 6, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
          }
        }

      }

      // Draw swarms (attack lines) — on top of planets
      for (const swarm of conn.db.swarm.iter()) {
        const sx = swarm.sourceX * GRID_UNIT;
        const sy = swarm.sourceY * GRID_UNIT;
        const tx = swarm.targetX * GRID_UNIT;
        const ty = swarm.targetY * GRID_UNIT;

        // Viewport culling: skip if both endpoints are off-screen
        const swMinX = Math.min(sx, tx);
        const swMaxX = Math.max(sx, tx);
        const swMinY = Math.min(sy, ty);
        const swMaxY = Math.max(sy, ty);
        if (swMaxX < left || swMinX > right || swMaxY < top || swMinY > bottom) continue;

        const launchMs = Number(swarm.launchTime.toMillis());
        const arrivalMs = Number(swarm.arrivalTime.toMillis());
        const totalMs = arrivalMs - launchMs;
        const progress = totalMs > 0 ? Math.min(1, (now - launchMs) / totalMs) : 1;

        const ownerHex = swarm.ownerId.toHexString();
        const color =
          ownerHex === myIdentity
            ? myColor
            : playerColors.get(ownerHex)?.color || PINK;

        // Dim full path
        ctx.globalAlpha = 0.1;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(tx, ty);
        ctx.stroke();

        // Bright segment: source to swarm position
        const headX = sx + (tx - sx) * progress;
        const headY = sy + (ty - sy) * progress;

        ctx.globalAlpha = 0.27;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(headX, headY);
        ctx.stroke();

        // Compute remaining probes after partial attrition
        const totalDistGU = Math.sqrt(
          ((tx - sx) * (tx - sx) + (ty - sy) * (ty - sy))
        ) / GRID_UNIT;
        const traveledGU = totalDistGU * progress;
        const remaining = Math.max(1, swarm.probeCount - Math.floor(traveledGU));

        // Single dot at swarm position
        ctx.globalAlpha = 1;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(headX, headY, 2.5, 0, Math.PI * 2);
        ctx.fill();

        // Remaining probe count label
        ctx.globalAlpha = 0.6;
        ctx.fillStyle = color;
        ctx.font = `${Math.max(10, 11)}px ${FONT_FAMILY}`;
        ctx.textAlign = "center";
        ctx.fillText(
          String(remaining),
          headX,
          headY - 7
        );

        ctx.globalAlpha = 1;
      }

      // Draw drag line
      const activeDrag = dragRef.current;
      if (activeDrag && activeDrag.type === "launch" && activeDrag.sourceWorldX !== undefined) {
        const [mx, my] = screenToWorld(activeDrag.currentScreenX, activeDrag.currentScreenY);
        const dxDrag = mx - activeDrag.sourceWorldX;
        const dyDrag = my - activeDrag.sourceWorldY!;
        const distGU = Math.sqrt(dxDrag * dxDrag + dyDrag * dyDrag) / GRID_UNIT;
        const attrition = Math.floor(distGU);

        // Check if source has enough probes for at least 1 to arrive
        const sourcePlanet = activeDrag.sourcePlanetId != null
          ? conn.db.planet.planetId.find(activeDrag.sourcePlanetId)
          : null;
        const sourceProbes = sourcePlanet ? computeProbes(sourcePlanet, now) : 0;
        const wouldFail = sourceProbes <= attrition;

        ctx.strokeStyle = wouldFail ? "#ff6666" : myColor;
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.6;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(activeDrag.sourceWorldX, activeDrag.sourceWorldY!);
        ctx.lineTo(mx, my);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;

        // Show attrition preview
        if (attrition > 0) {
          ctx.fillStyle = wouldFail ? "#ff6666" : "#ffaa44";
          ctx.font = `12px ${FONT_FAMILY}`;
          ctx.textAlign = "center";
          const label = `-${attrition}`;
          ctx.fillText(
            label,
            (activeDrag.sourceWorldX + mx) / 2,
            (activeDrag.sourceWorldY! + my) / 2 - 12
          );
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
      // Dismiss popups on any new click
      setPlanetPopup(null);
      setSelectedPlanetId(null);

      const [wx, wy] = screenToWorld(e.clientX, e.clientY);
      const planetId = findPlanetAt(wx, wy);

      if (planetId !== null) {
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

      if (!drag) return;

      // Detect click on non-owned planet (pan with no movement)
      if (drag.type === "pan" && drag.sourcePlanetId !== undefined) {
        const movedDist = Math.hypot(
          e.clientX - drag.startScreenX,
          e.clientY - drag.startScreenY
        );
        if (movedDist < CLICK_THRESHOLD) {
          setSelectedPlanetId(drag.sourcePlanetId);
        }
      }

      // If it was a launch drag, check if it was actually a click (no movement)
      if (drag.type === "launch" && drag.sourcePlanetId !== undefined) {
        const movedDist = Math.hypot(
          e.clientX - drag.startScreenX,
          e.clientY - drag.startScreenY
        );

        // Treat as single click on planet — show planet info popup
        if (movedDist < CLICK_THRESHOLD) {
          const sourcePlanet = conn.db.planet.planetId.find(drag.sourcePlanetId);
          if (sourcePlanet) {
            const [sx, sy] = worldToScreen(sourcePlanet.positionX * GRID_UNIT, sourcePlanet.positionY * GRID_UNIT);
            setPlanetPopup({
              planetId: drag.sourcePlanetId,
              screenX: sx,
              screenY: sy,
            });
            setSelectedPlanetId(drag.sourcePlanetId);
          }
          return;
        }

        const [wx, wy] = screenToWorld(e.clientX, e.clientY);
        const targetId = findPlanetAt(wx, wy);

        if (targetId === null || targetId === drag.sourcePlanetId) return;

        // Check for quick % send via held number key
        const keys = keysRef.current;
        let quickPercent: number | null = null;
        for (let d = 0; d <= 9; d++) {
          if (keys.has(String(d))) {
            quickPercent = d === 0 ? 100 : d * 10;
            break;
          }
        }

        const source = conn.db.planet.planetId.find(drag.sourcePlanetId);
        if (!source) return;
        const target = conn.db.planet.planetId.find(targetId);
        if (!target) return;
        const maxProbes = computeProbes(source, Date.now());
        const dx = target.positionX - source.positionX;
        const dy = target.positionY - source.positionY;
        const distGU = Math.sqrt(dx * dx + dy * dy);
        const attrition = Math.floor(distGU);
        const minProbes = attrition + 1;

        const outOfRange = maxProbes < minProbes;

        if (!outOfRange && quickPercent !== null) {
          // Quick send when number key held — skip slider
          const count = Math.max(minProbes, Math.floor((maxProbes * quickPercent) / 100));
          if (count <= maxProbes) {
            conn.reducers.launchSwarm({ sourcePlanetId: drag.sourcePlanetId, targetPlanetId: targetId, probeCount: count });
          }
        } else {
          // Show slider by default (no Shift required)
          const [tsx, tsy] = worldToScreen(target.positionX * GRID_UNIT, target.positionY * GRID_UNIT);
          setSliderState({
            visible: true,
            sourcePlanetId: drag.sourcePlanetId,
            targetPlanetId: targetId,
            maxProbes,
            minProbes,
            outOfRange,
            screenX: tsx,
            screenY: tsy,
          });
        }
      }
    };

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();

      if (e.ctrlKey) {
        // Pinch-to-zoom
        const factor = 1 - e.deltaY * 0.01;
        cameraRef.current.zoom = Math.max(
          0.1,
          Math.min(5, cameraRef.current.zoom * factor)
        );
      } else {
        const factor = e.deltaY > 0 ? 0.9 : 1.1;
        cameraRef.current.zoom = Math.max(
          0.1,
          Math.min(5, cameraRef.current.zoom * factor)
        );
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      keysRef.current.add(e.key);
      if (e.key === "=" || e.key === "+") {
        cameraRef.current.zoom = Math.min(5, cameraRef.current.zoom * 1.1);
      } else if (e.key === "-") {
        cameraRef.current.zoom = Math.max(0.1, cameraRef.current.zoom * 0.9);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      keysRef.current.delete(e.key);
    };

    canvas.addEventListener("mousedown", handleMouseDown);
    canvas.addEventListener("mousemove", handleMouseMove);
    canvas.addEventListener("mouseup", handleMouseUp);
    canvas.addEventListener("wheel", handleWheel, { passive: false });
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);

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
          cameraRef.current.zoom = Math.max(0.1, Math.min(5, cameraRef.current.zoom * scale));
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
      canvas.removeEventListener("wheel", handleWheel);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      canvas.removeEventListener("touchstart", handleTouchStart);
      canvas.removeEventListener("touchmove", handleTouchMove);
      canvas.removeEventListener("touchend", handleTouchEnd);
    };
  }, [conn, myIdentity, screenToWorld, findPlanetAt]);

  const handleSliderSend = (count: number) => {
    if (sliderState && count > 0) {
      conn.reducers.launchSwarm({
        sourcePlanetId: sliderState.sourcePlanetId,
        targetPlanetId: sliderState.targetPlanetId,
        probeCount: count,
      });
    }
    setSliderState(null);
  };

  const handleUpgrade = (planetId: bigint) => {
    conn.reducers.upgradePlanet({ planetId });
    setPlanetPopup(null);
  };

  const handleAutoAttack = () => {
    if (!sliderState) return;
    const existing = conn.db.attack_automation.sourcePlanetId.find(sliderState.sourcePlanetId);
    if (existing) {
      conn.reducers.clearAttackAutomation({ sourcePlanetId: sliderState.sourcePlanetId });
    } else {
      if (!myPlayerRef.current?.premium) {
        alert("Premium subscription required for automation");
        return;
      }
      conn.reducers.setAttackAutomation({ sourcePlanetId: sliderState.sourcePlanetId, targetPlanetId: sliderState.targetPlanetId });
    }
    setSliderState(null);
    forceUpdate((n) => n + 1);
  };

  const handleAutoUpgrade = (planetId: bigint) => {
    const existing = conn.db.upgrade_automation.planetId.find(planetId);
    if (existing) {
      conn.reducers.clearUpgradeAutomation({ planetId });
    } else {
      if (!myPlayerRef.current?.premium) {
        alert("Premium subscription required for automation");
        return;
      }
      conn.reducers.setUpgradeAutomation({ planetId });
    }
    setPlanetPopup(null);
    forceUpdate((n) => n + 1);
  };

  const isPremium = myPlayerRef.current?.premium ?? false;

  return (
    <>
      <canvas
        ref={canvasRef}
        style={{ display: "block", width: "100%", height: "100%", cursor: dragRef.current ? "grabbing" : "default" }}
      />
      {sliderState && (
        <AttackRadialMenu
          min={sliderState.minProbes}
          max={sliderState.maxProbes}
          x={sliderState.screenX}
          y={sliderState.screenY}
          onSend={handleSliderSend}
          onCancel={() => setSliderState(null)}
          onAutomate={handleAutoAttack}
          isAutomated={!!conn.db.attack_automation.sourcePlanetId.find(sliderState.sourcePlanetId)}
          isPremium={isPremium}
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
          isAutoUpgrade={!!conn.db.upgrade_automation.planetId.find(planetPopup.planetId)}
          isPremium={isPremium}
        />
      )}
      {selectedPlanetId != null && (
        <SelectedPlanetInfo conn={conn} planetId={selectedPlanetId} playerInfoMap={playerColorsRef.current} />
      )}
    </>
  );
});

export default GameCanvas;

function AttackRadialMenu({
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
  const autoLabel = isAutomated ? "Auto ✓" : isPremium ? "Auto" : "Auto ★";
  const send25 = Math.floor(max * 0.25);
  const send50 = Math.floor(max * 0.5);
  const send75 = Math.floor(max * 0.75);
  const items: RadialMenuItem[] = [
    { label: "✕", action: onCancel },
    { label: "25%", action: () => onSend(send25), disabled: send25 < min },
    { label: "50%", action: () => onSend(send50), disabled: send50 < min },
    { label: "75%", action: () => onSend(send75), disabled: send75 < min },
    { label: "100%", action: () => onSend(max), disabled: max < min },
    { label: autoLabel, action: onAutomate, active: isAutomated, disabled: !isPremium },
  ];

  return <RadialMenu items={items} x={x} y={y} onClose={onCancel} />;
}

function PlanetRadialMenu({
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
  const cost = upgradeCost(planet.level);
  const canUpgrade = planet.level < 10 && probes >= cost;

  const autoLabel = isAutoUpgrade ? "Auto ✓" : isPremium ? "Auto" : "Auto ★";
  const items: RadialMenuItem[] = [
    { label: "✕", action: onClose },
    {
      label: "⬆",
      sublabel: `${cost}`,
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

function SelectedPlanetInfo({ conn, planetId, playerInfoMap }: { conn: DbConnection; planetId: bigint; playerInfoMap: Map<string, { color: string; username: string }> }) {
  const planet = conn.db.planet.planetId.find(planetId);
  if (!planet || !planet.ownerId) return null;

  const ownerHex = planet.ownerId.toHexString();
  const info = playerInfoMap.get(ownerHex);

  if (!info) return null;

  const name = info.username || "Anonymous";

  return (
    <div
      style={{
        position: "absolute",
        bottom: 24,
        left: "50%",
        transform: "translateX(-50%)",
        pointerEvents: "none",
        color: info.color,
        fontWeight: 600,
        fontSize: 14,
        fontFamily: "'Helvetica Neue', sans-serif",
      }}
    >
      {name}
    </div>
  );
}
