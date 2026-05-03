import { useEffect, useRef, useCallback, useState, forwardRef, useImperativeHandle } from "react";
import { DbConnection } from "./generated";
import { updateChunkSubscriptions } from "./db";
import {
  GRID_UNIT,
  BG_COLOR,
  GRID_COLOR,
  CYAN,
  PINK,
  NEUTRAL_COLOR,
  NEUTRAL_RING,
  TEXT_COLOR,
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

  // Automation state (refs to avoid re-renders from render loop reads)
  const attackAutomationsRef = useRef<Map<string, bigint>>(new Map()); // sourcePlanetId -> targetPlanetId
  const upgradeAutomationsRef = useRef<Set<string>>(new Set()); // planetId strings
  const automationCooldownRef = useRef<Map<string, number>>(new Map()); // key -> last fire timestamp
  const [, forceUpdate] = useState(0); // trigger re-render when automations change (for menu highlight)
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

  // Expose focusPlayer to parent via ref
  useImperativeHandle(ref, () => ({
    focusPlayer() {
      // Find a planet owned by this player to center on
      for (const planet of conn.db.planet.iter()) {
        if (planet.ownerId?.toHexString() === myIdentity) {
          cameraRef.current.x = planet.positionX * GRID_UNIT;
          cameraRef.current.y = planet.positionY * GRID_UNIT;
          cameraRef.current.zoom = 1;
          return;
        }
      }
      // Fallback to home position
      for (const player of conn.db.player.iter()) {
        if (player.identity.toHexString() === myIdentity) {
          cameraRef.current.x = player.homeX * GRID_UNIT;
          cameraRef.current.y = player.homeY * GRID_UNIT;
          cameraRef.current.zoom = 1;
          break;
        }
      }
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
      for (let x = startX; x <= right; x += gridSize) {
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.lineTo(x, bottom);
        ctx.stroke();
      }
      for (let y = startY; y <= bottom; y += gridSize) {
        ctx.beginPath();
        ctx.moveTo(left, y);
        ctx.lineTo(right, y);
        ctx.stroke();
      }

      // Build player color map
      const playerColors = new Map<string, string>();
      for (const p of conn.db.player.iter()) {
        playerColors.set(p.identity.toHexString(), p.color);
      }
      const myColor = playerColors.get(myIdentity) || CYAN;

      // Draw planets
      for (const planet of conn.db.planet.iter()) {
        const px = planet.positionX * GRID_UNIT;
        const py = planet.positionY * GRID_UNIT;
        const r = radiusForLevel(planet.level);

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
            playerColors.get(planet.ownerId!.toHexString()) || PINK;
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
          const planetKey = planet.planetId.toString();

          // Attack automation indicator: small "▶" arrow pointing toward target
          if (attackAutomationsRef.current.has(planetKey)) {
            const targetId = attackAutomationsRef.current.get(planetKey)!;
            const target = conn.db.planet.planetId.find(targetId);
            if (target) {
              const tx = target.positionX * GRID_UNIT;
              const ty = target.positionY * GRID_UNIT;
              const angle = Math.atan2(ty - py, tx - px);
              const indicatorDist = r + 10;
              const ix = px + Math.cos(angle) * indicatorDist;
              const iy = py + Math.sin(angle) * indicatorDist;
              ctx.save();
              ctx.translate(ix, iy);
              ctx.rotate(angle);
              ctx.globalAlpha = 0.7;
              ctx.fillStyle = myColor;
              ctx.beginPath();
              ctx.moveTo(5, 0);
              ctx.lineTo(-3, -3.5);
              ctx.lineTo(-3, 3.5);
              ctx.closePath();
              ctx.fill();
              ctx.restore();
            }
          }

          // Upgrade automation indicator: small "⬆" icon above planet
          if (upgradeAutomationsRef.current.has(planetKey)) {
            ctx.globalAlpha = 0.7;
            ctx.fillStyle = myColor;
            ctx.font = `9px ${FONT_FAMILY}`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("⬆", px, py - r - 8);
            ctx.globalAlpha = 1;
          }
        }

      }

      // Draw swarms (attack lines) — on top of planets
      for (const swarm of conn.db.swarm.iter()) {
        const sx = swarm.sourceX * GRID_UNIT;
        const sy = swarm.sourceY * GRID_UNIT;
        const tx = swarm.targetX * GRID_UNIT;
        const ty = swarm.targetY * GRID_UNIT;

        const launchMs = Number(swarm.launchTime.toMillis());
        const arrivalMs = Number(swarm.arrivalTime.toMillis());
        const totalMs = arrivalMs - launchMs;
        const progress = totalMs > 0 ? Math.min(1, (now - launchMs) / totalMs) : 1;

        const color =
          swarm.ownerId.toHexString() === myIdentity
            ? myColor
            : playerColors.get(swarm.ownerId.toHexString()) || PINK;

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
          ctx.fillStyle = wouldFail ? "#ff6666" : "#ff6666";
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

      // --- Automation execution (outside drawing transforms) ---
      const AUTOMATION_COOLDOWN_MS = 1000;
      const cooldowns = automationCooldownRef.current;

      // Attack automations: send 100% probes when source reaches capacity
      for (const [sourceKey, targetPlanetId] of attackAutomationsRef.current) {
        const sourcePlanetId = BigInt(sourceKey);
        const source = conn.db.planet.planetId.find(sourcePlanetId);
        if (!source || source.ownerId?.toHexString() !== myIdentity) {
          attackAutomationsRef.current.delete(sourceKey);
          continue;
        }
        const target = conn.db.planet.planetId.find(targetPlanetId);
        if (!target) {
          attackAutomationsRef.current.delete(sourceKey);
          continue;
        }
        const cap = capacityForLevel(source.level);
        const probes = computeProbes(source, now);
        if (probes < cap) continue;

        const cooldownKey = `atk_${sourceKey}`;
        const lastFire = cooldowns.get(cooldownKey) || 0;
        if (now - lastFire < AUTOMATION_COOLDOWN_MS) continue;

        const dx = target.positionX - source.positionX;
        const dy = target.positionY - source.positionY;
        const distGU = Math.sqrt(dx * dx + dy * dy);
        const attrition = Math.floor(distGU);
        if (probes <= attrition) continue;

        conn.reducers.launchSwarm({ sourcePlanetId, targetPlanetId, probeCount: probes });
        cooldowns.set(cooldownKey, now);
      }

      // Upgrade automations: upgrade when planet can afford it
      for (const planetKey of upgradeAutomationsRef.current) {
        const planetId = BigInt(planetKey);
        const planet = conn.db.planet.planetId.find(planetId);
        if (!planet || planet.ownerId?.toHexString() !== myIdentity) {
          upgradeAutomationsRef.current.delete(planetKey);
          continue;
        }
        if (planet.level >= 10) {
          upgradeAutomationsRef.current.delete(planetKey);
          continue;
        }
        const probes = computeProbes(planet, now);
        const cost = upgradeCost(planet.level);
        if (probes < cost) continue;

        const cooldownKey = `upg_${planetKey}`;
        const lastFire = cooldowns.get(cooldownKey) || 0;
        if (now - lastFire < AUTOMATION_COOLDOWN_MS) continue;

        conn.reducers.upgradePlanet({ planetId });
        cooldowns.set(cooldownKey, now);
      }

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

      // Pan
      dragRef.current = {
        type: "pan",
        startScreenX: e.clientX,
        startScreenY: e.clientY,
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
    const key = sliderState.sourcePlanetId.toString();
    if (attackAutomationsRef.current.has(key)) {
      attackAutomationsRef.current.delete(key);
    } else {
      attackAutomationsRef.current.set(key, sliderState.targetPlanetId);
    }
    setSliderState(null);
    forceUpdate((n) => n + 1);
  };

  const handleAutoUpgrade = (planetId: bigint) => {
    const key = planetId.toString();
    if (upgradeAutomationsRef.current.has(key)) {
      upgradeAutomationsRef.current.delete(key);
    } else {
      upgradeAutomationsRef.current.add(key);
    }
    setPlanetPopup(null);
    forceUpdate((n) => n + 1);
  };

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
          isAutomated={attackAutomationsRef.current.has(sliderState.sourcePlanetId.toString())}
          outOfRange={sliderState.outOfRange}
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
          isAutoUpgrade={upgradeAutomationsRef.current.has(planetPopup.planetId.toString())}
        />
      )}
    </>
  );
});

export default GameCanvas;

const radialBtnBase: React.CSSProperties = {
  width: 44,
  height: 44,
  borderRadius: "50%",
  background: "rgba(255,255,255,0.08)",
  border: "1px solid rgba(255,255,255,0.15)",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  transition: "background 0.15s, transform 0.15s",
  color: TEXT_COLOR,
  fontSize: 11,
  fontWeight: 600,
  fontFamily: "'Helvetica Neue', sans-serif",
  padding: 0,
};

function AttackRadialMenu({
  min,
  max,
  x,
  y,
  onSend,
  onCancel,
  onAutomate,
  isAutomated,
  outOfRange,
}: {
  min: number;
  max: number;
  x: number;
  y: number;
  onSend: (n: number) => void;
  onCancel: () => void;
  onAutomate: () => void;
  isAutomated: boolean;
  outOfRange: boolean;
}) {
  const RADIUS = 60;
  const items = [
    { label: "✕", action: onCancel },
    { label: "25%", action: () => onSend(Math.max(min, Math.floor(max * 0.25))), disabled: outOfRange },
    { label: "50%", action: () => onSend(Math.max(min, Math.floor(max * 0.5))), disabled: outOfRange },
    { label: "75%", action: () => onSend(Math.max(min, Math.floor(max * 0.75))), disabled: outOfRange },
    { label: "100%", action: () => onSend(max), disabled: outOfRange },
    { label: isAutomated ? "Auto ✓" : "Auto", action: onAutomate, active: isAutomated },
  ];

  return (
    <div
      style={{ position: "fixed", inset: 0, zIndex: 100 }}
      onClick={onCancel}
    >
      {items.map((item, i) => {
        const angle = (i / items.length) * Math.PI * 2 - Math.PI / 2;
        const bx = x + RADIUS * Math.cos(angle);
        const by = y + RADIUS * Math.sin(angle);
        return (
          <button
            key={i}
            onClick={(e) => { e.stopPropagation(); if (item.action) item.action(); }}
            disabled={item.disabled}
            style={{
              ...radialBtnBase,
              position: "absolute",
              left: bx - 22,
              top: by - 22,
              opacity: item.disabled ? 0.3 : 1,
              cursor: item.disabled ? "default" : "pointer",
              ...(item.active ? { background: "rgba(0,255,200,0.25)", border: "1px solid rgba(0,255,200,0.6)" } : {}),
            }}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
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
}) {
  const planet = conn.db.planet.planetId.find(planetId);
  if (!planet) return null;

  const isMine = planet.ownerId?.toHexString() === myIdentity;
  if (!isMine) return null;

  const probes = computeProbes(planet, Date.now());
  const cost = upgradeCost(planet.level);
  const canUpgrade = planet.level < 10 && probes >= cost;

  const RADIUS = 60;
  const items = [
    { label: "✕", action: onClose },
    {
      label: "⬆",
      sublabel: `${cost}`,
      action: canUpgrade ? () => onUpgrade(planetId) : undefined,
      disabled: !canUpgrade,
    },
    {
      label: isAutoUpgrade ? "Auto ✓" : "Auto",
      action: () => onAutoUpgrade(planetId),
      active: isAutoUpgrade,
    },
  ];

  return (
    <div
      style={{ position: "fixed", inset: 0, zIndex: 100 }}
      onClick={onClose}
    >
      {items.map((item, i) => {
        const angle = (i / items.length) * Math.PI * 2 - Math.PI / 2;
        const bx = screenX + RADIUS * Math.cos(angle);
        const by = screenY + RADIUS * Math.sin(angle);
        return (
          <button
            key={i}
            onClick={(e) => { e.stopPropagation(); if (item.action) item.action(); }}
            disabled={item.disabled}
            style={{
              ...radialBtnBase,
              position: "absolute",
              left: bx - 22,
              top: by - 22,
              opacity: item.disabled ? 0.3 : 1,
              cursor: item.disabled ? "default" : "pointer",
              ...(item.active ? { background: "rgba(0,255,200,0.25)", border: "1px solid rgba(0,255,200,0.6)" } : {}),
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", lineHeight: 1.1 }}>
              <span>{item.label}</span>
              {item.sublabel && <span style={{ fontSize: 9 }}>{item.sublabel}</span>}
            </div>
          </button>
        );
      })}
    </div>
  );
}
