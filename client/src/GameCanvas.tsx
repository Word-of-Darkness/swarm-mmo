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
  const [sliderState, setSliderState] = useState<{
    visible: boolean;
    sourcePlanetId: bigint;
    targetPlanetId: bigint;
    maxProbes: number;
    minProbes: number;
    screenX: number;
    screenY: number;
  } | null>(null);

  // Convert screen coords to world coords
  const screenToWorld = useCallback(
    (sx: number, sy: number): [number, number] => {
      const cam = cameraRef.current;
      const canvas = canvasRef.current!;
      const wx = (sx - canvas.width / 2) / cam.zoom + cam.x;
      const wy = (sy - canvas.height / 2) / cam.zoom + cam.y;
      return [wx, wy];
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
        if (dist <= r * 1.5 && (!closest || dist < closest.dist)) {
          closest = { id: planet.planetId, dist };
        }
      }
      return closest?.id ?? null;
    },
    [conn]
  );

  // Center camera on home
  useEffect(() => {
    for (const player of conn.db.player.iter()) {
      if (player.identity.toHexString() === myIdentity) {
        cameraRef.current.x = player.homePosition.x * GRID_UNIT;
        cameraRef.current.y = player.homePosition.y * GRID_UNIT;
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
          cameraRef.current.x = player.homePosition.x * GRID_UNIT;
          cameraRef.current.y = player.homePosition.y * GRID_UNIT;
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
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener("resize", resize);

    const PAN_SPEED = 5;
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

      const cam = cameraRef.current;
      const w = canvas.width;
      const h = canvas.height;
      const now = Date.now();

      // Throttled chunk subscription update (~2/sec)
      if (!lastChunkUpdate || now - lastChunkUpdate > 500) {
        lastChunkUpdate = now;
        updateChunkSubscriptions(cam.x, cam.y, w, h, cam.zoom);
      }

      // Clear
      ctx.fillStyle = BG_COLOR;
      ctx.fillRect(0, 0, w, h);

      // Grid
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.scale(cam.zoom, cam.zoom);
      ctx.translate(-cam.x, -cam.y);

      // Draw grid lines
      const gridSize = GRID_UNIT;
      const left = cam.x - w / 2 / cam.zoom;
      const right = cam.x + w / 2 / cam.zoom;
      const top = cam.y - h / 2 / cam.zoom;
      const bottom = cam.y + h / 2 / cam.zoom;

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
            ctx.strokeStyle = "#ff444488";
            ctx.lineWidth = 2;
            ctx.lineCap = "round";
            ctx.stroke();
            ctx.lineCap = "butt";
          }
        }

        // Probe count text (use owner color)
        ctx.fillStyle = ringColor;
        ctx.font = `${Math.max(9, r * 0.55)}px ${FONT_FAMILY}`;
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

      }

      // Draw swarms (attack lines) — on top of planets
      for (const swarm of conn.db.swarm.iter()) {
        const target = conn.db.planet.planetId.find(swarm.targetPlanetId);
        if (!target) continue;

        const sx = swarm.sourcePosition.x * GRID_UNIT;
        const sy = swarm.sourcePosition.y * GRID_UNIT;
        const tx = target.positionX * GRID_UNIT;
        const ty = target.positionY * GRID_UNIT;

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
        ctx.font = `${Math.max(8, 9)}px ${FONT_FAMILY}`;
        ctx.textAlign = "center";
        ctx.fillText(
          String(remaining),
          headX,
          headY - 7
        );

        ctx.globalAlpha = 1;
      }

      // Draw drag line
      const drag = dragRef.current;
      if (drag && drag.type === "launch" && drag.sourceWorldX !== undefined) {
        const [mx, my] = screenToWorld(drag.currentScreenX, drag.currentScreenY);
        const dxDrag = mx - drag.sourceWorldX;
        const dyDrag = my - drag.sourceWorldY!;
        const distGU = Math.sqrt(dxDrag * dxDrag + dyDrag * dyDrag) / GRID_UNIT;
        const attrition = Math.floor(distGU);

        // Check if source has enough probes for at least 1 to arrive
        const sourcePlanet = drag.sourcePlanetId != null
          ? conn.db.planet.planetId.find(drag.sourcePlanetId)
          : null;
        const sourceProbes = sourcePlanet ? computeProbes(sourcePlanet, now) : 0;
        const wouldFail = sourceProbes <= attrition;

        ctx.strokeStyle = wouldFail ? "#ff6666" : myColor;
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.6;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(drag.sourceWorldX, drag.sourceWorldY!);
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
            (drag.sourceWorldX + mx) / 2,
            (drag.sourceWorldY! + my) / 2 - 12
          );
        }
      }

      ctx.restore();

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

    let lastDoubleClickTime = 0;

    const handleMouseDown = (e: MouseEvent) => {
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

      if (!drag || drag.type !== "launch" || drag.sourcePlanetId === undefined)
        return;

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

      if (maxProbes < minProbes) return; // not enough probes to reach

      if (quickPercent !== null) {
        const count = Math.max(minProbes, Math.floor((maxProbes * quickPercent) / 100));
        if (count <= maxProbes) {
          conn.reducers.launchSwarm({ sourcePlanetId: drag.sourcePlanetId, targetPlanetId: targetId, probeCount: count });
        }
      } else if (e.shiftKey) {
        // Show slider only when Shift is held
        setSliderState({
          visible: true,
          sourcePlanetId: drag.sourcePlanetId,
          targetPlanetId: targetId,
          maxProbes,
          minProbes,
          screenX: e.clientX,
          screenY: e.clientY,
        });
      } else {
        // Send all probes by default
        conn.reducers.launchSwarm({ sourcePlanetId: drag.sourcePlanetId, targetPlanetId: targetId, probeCount: maxProbes });
      }
    };

    const handleDoubleClick = (e: MouseEvent) => {
      const now = Date.now();
      if (now - lastDoubleClickTime < 300) return;
      lastDoubleClickTime = now;

      const [wx, wy] = screenToWorld(e.clientX, e.clientY);
      const planetId = findPlanetAt(wx, wy);
      if (planetId !== null) {
        conn.reducers.upgradePlanet({ planetId });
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
    canvas.addEventListener("dblclick", handleDoubleClick);
    canvas.addEventListener("wheel", handleWheel, { passive: false });
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);

    // Touch support
    let lastTouchDist = 0;
    let lastTouchCenter = { x: 0, y: 0 };
    let longPressTimer: ReturnType<typeof setTimeout> | null = null;
    let longPressFired = false;

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        const t = e.touches[0];
        longPressFired = false;
        // Start long-press timer for upgrade
        const touchX = t.clientX;
        const touchY = t.clientY;
        longPressTimer = setTimeout(() => {
          longPressFired = true;
          const [wx, wy] = screenToWorld(touchX, touchY);
          const planetId = findPlanetAt(wx, wy);
          if (planetId !== null) {
            conn.reducers.upgradePlanet({ planetId });
          }
          dragRef.current = null;
        }, 500);
        handleMouseDown({ clientX: t.clientX, clientY: t.clientY } as MouseEvent);
      } else if (e.touches.length === 2) {
        if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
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
      // Cancel long-press if finger moves
      if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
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
      if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
      if (e.changedTouches.length === 1 && e.touches.length === 0) {
        if (longPressFired) { longPressFired = false; return; }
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
      canvas.removeEventListener("dblclick", handleDoubleClick);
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

  return (
    <>
      <canvas
        ref={canvasRef}
        style={{ display: "block", width: "100%", height: "100%", cursor: dragRef.current ? "grabbing" : "default" }}
      />
      {sliderState && (
        <ProbeSlider
          min={sliderState.minProbes}
          max={sliderState.maxProbes}
          x={sliderState.screenX}
          y={sliderState.screenY}
          onSend={handleSliderSend}
          onCancel={() => setSliderState(null)}
        />
      )}
    </>
  );
});

export default GameCanvas;

function ProbeSlider({
  min,
  max,
  x,
  y,
  onSend,
  onCancel,
}: {
  min: number;
  max: number;
  x: number;
  y: number;
  onSend: (n: number) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(Math.max(min, Math.ceil(max / 2)));

  return (
    <div
      style={{
        position: "fixed",
        left: x - 80,
        top: y - 60,
        background: "rgba(8,8,15,0.95)",
        border: `1px solid ${CYAN}`,
        borderRadius: 8,
        padding: "8px 12px",
        display: "flex",
        flexDirection: "column",
        gap: 6,
        zIndex: 100,
        minWidth: 160,
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        style={{
          color: TEXT_COLOR,
          fontSize: 12,
          fontFamily: "'Helvetica Neue', sans-serif",
          textAlign: "center",
        }}
      >
        Send {value} / {max} probes (arrives: {value - min + 1})
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => setValue(Number(e.target.value))}
        style={{ width: "100%", accentColor: CYAN }}
        autoFocus
      />
      <div style={{ display: "flex", gap: 6, justifyContent: "center" }}>
        <button
          onClick={() => onSend(value)}
          style={{
            background: CYAN,
            color: "#000",
            border: "none",
            borderRadius: 4,
            padding: "4px 12px",
            fontFamily: "'Helvetica Neue', sans-serif",
            fontWeight: "bold",
            cursor: "pointer",
          }}
        >
          Send
        </button>
        <button
          onClick={onCancel}
          style={{
            background: "transparent",
            color: TEXT_COLOR,
            border: `1px solid ${TEXT_COLOR}`,
            borderRadius: 4,
            padding: "4px 12px",
            fontFamily: "'Helvetica Neue', sans-serif",
            cursor: "pointer",
          }}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
