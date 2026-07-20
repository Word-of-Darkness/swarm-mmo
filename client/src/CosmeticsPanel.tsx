import { useEffect, useRef, useState } from "react";
import { DbConnection } from "./generated";
import SidePanel from "./SidePanel";
import ConfirmDialog from "./ConfirmDialog";
import { FONT_FAMILY, CYAN, hueToColor } from "./constants";
import { ANIMATIONS, getAnimation, skinPrice } from "./animations";
import { useDbChange } from "./useDbChange";

// Credit packs offered for one-time purchase. Must mirror the server-side
// CREDIT_PACKS in client/server.ts (priced in CHF in the Stripe dashboard).
const CREDIT_PACKS = [
  { credits: 100 },
  { credits: 200 },
  { credits: 500 },
];

// Must mirror server SET_COLOR_COST_CREDITS.
const SET_COLOR_COST = 50;

type PendingSpend = { title: string; detail: string; run: () => void };

export default function CosmeticsPanel({
  conn,
  myIdentity,
  open,
  onClose,
}: {
  conn: DbConnection;
  myIdentity: string;
  open: boolean;
  onClose: () => void;
}) {
  useDbChange([conn.db.player, conn.db.player_private, conn.db.player_unlock]);

  const player = [...conn.db.player.iter()].find(
    (p) => p.identity.toHexString() === myIdentity
  );
  // credits live on the owner-only companion row.
  const priv = [...conn.db.player_private.iter()].find(
    (p) => p.identity.toHexString() === myIdentity
  );
  const credits = priv ? Number(priv.credits) : 0;
  // Premium content requires a verified account — guests cannot hold credits or
  // cosmetics (mirrors the server `require_verified_player` gate).
  const verified = player?.verified ?? false;

  const ownedSkins = new Set<number>([0]);
  for (const u of conn.db.player_unlock.iter()) {
    if (u.playerId.toHexString() === myIdentity && u.itemKind === 0) {
      ownedSkins.add(Number(u.itemId));
    }
  }

  // Preview state (not committed until Buy/Apply/Equip).
  const [previewHue, setPreviewHue] = useState<number>(player?.color ?? 200);
  const [previewSkin, setPreviewSkin] = useState<number>(player?.animation ?? 0);
  const [sending, setSending] = useState(false);
  const [pendingSpend, setPendingSpend] = useState<PendingSpend | null>(null);

  // Sync preview to the player's actual values when the panel (re)opens.
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open && player) {
      setPreviewHue(player.color);
      setPreviewSkin(player.animation);
    }
  }

  // --- Live preview canvas: reuse the exact game draw functions. ---
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.38;
    const cy = h * 0.5;
    const bodyR = 26;

    const render = () => {
      const now = performance.now();
      const color = hueToColor(previewHue);
      const anim = getAnimation(previewSkin);

      ctx.clearRect(0, 0, w, h);

      // Sample planet body.
      ctx.beginPath();
      ctx.arc(cx, cy, bodyR, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.9;
      ctx.fill();
      ctx.globalAlpha = 1;
      anim.drawBody?.(ctx, cx, cy, bodyR, 300, color, now);

      // Sample swarm head orbiting on the right.
      const ox = w * 0.78;
      const oy = h * 0.5;
      const orbit = 18;
      const hx = ox + Math.cos(now * 0.0015) * orbit;
      const hy = oy + Math.sin(now * 0.0015) * orbit;
      ctx.beginPath();
      ctx.arc(hx, hy, 4, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      // Travel direction = orbit tangent (heading counter-clockwise).
      const travelAngle = now * 0.0015 + Math.PI / 2;
      anim.drawTransit?.(ctx, hx, hy, 150, color, now, false, travelAngle);

      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [open, previewHue, previewSkin]);

  const buyPack = async (packCredits: number) => {
    setSending(true);
    const token = localStorage.getItem("spacetimedb_token");
    try {
      const res = await fetch("/api/create-checkout-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, pack: packCredits }),
      });
      const { url } = await res.json();
      if (url) window.location.href = url;
    } finally {
      setSending(false);
    }
  };

  const sectionLabel: React.CSSProperties = {
    color: "#99a",
    fontSize: "0.75rem",
    fontWeight: 600,
    marginTop: 4,
  };

  const colorChanged = player ? previewHue !== player.color : false;

  return (
    <SidePanel title="Customize" open={open} onClose={onClose}>
      {/* Live preview */}
      <canvas
        ref={canvasRef}
        width={360}
        height={180}
        style={{
          width: "100%",
          height: "auto",
          background: "radial-gradient(circle at 38% 50%, #0e0e1c, #07070f)",
          border: "1px solid #1a1a2e",
          borderRadius: 8,
        }}
      />

      {/* Credits balance + packs */}
      <div style={sectionLabel}>CREDITS — {credits.toLocaleString()}</div>
      {!verified && (
        <div
          style={{
            color: "#99a",
            fontSize: "0.75rem",
            padding: "8px 10px",
            background: "rgba(0,229,255,0.05)",
            border: "1px solid #1a1a2e",
            borderRadius: 6,
          }}
        >
          Verify your email to buy credits, cosmetics, and colors. Your progress
          stays on this account when you sign up.
        </div>
      )}
      <div style={{ display: "flex", gap: 8, opacity: verified ? 1 : 0.4, pointerEvents: verified ? "auto" : "none" }}>
        {CREDIT_PACKS.map((p) => (
          <button
            key={p.credits}
            onClick={() => buyPack(p.credits)}
            disabled={sending}
            style={{
              flex: 1,
              fontFamily: FONT_FAMILY,
              padding: "10px 4px",
              background: "rgba(0,229,255,0.06)",
              color: "#fff",
              border: `1px solid ${CYAN}`,
              borderRadius: 6,
              cursor: sending ? "default" : "pointer",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 2,
            }}
          >
            <span style={{ color: CYAN, fontWeight: 700, fontSize: "0.95rem" }}>+{p.credits}</span>
          </button>
        ))}
      </div>

      {/* Color */}
      <div style={sectionLabel}>Color</div>
      <input
        type="range"
        min={0}
        max={359}
        value={previewHue}
        onChange={(e) => setPreviewHue(parseInt(e.target.value, 10))}
        style={{
          width: "100%",
          borderRadius: 999,
          background:
            "linear-gradient(90deg, hsl(0, 100%, 50%) 0%, hsl(60, 100%, 50%) 16.6%, hsl(120, 100%, 50%) 33.3%, hsl(180, 100%, 50%) 50%, hsl(240, 100%, 50%) 66.6%, hsl(300, 100%, 50%) 83.3%, hsl(360, 100%, 50%) 100%)",
          WebkitAppearance: "none",
          appearance: "none",
          height: 12,
          cursor: "pointer",
        }}
        aria-label="Color hue"
      />
      <button
        disabled={!colorChanged || credits < SET_COLOR_COST}
        onClick={() =>
          setPendingSpend({
            title: "Apply color",
            detail: `Spend ${SET_COLOR_COST} credits — balance ${credits} → ${credits - SET_COLOR_COST}.`,
            run: () => conn.reducers.setColor({ hue: previewHue }),
          })
        }
        style={{
          fontFamily: FONT_FAMILY,
          fontSize: "0.78rem",
          padding: "7px 0",
          background: "transparent",
          color: colorChanged && credits >= SET_COLOR_COST ? CYAN : "#556",
          border: `1px solid ${colorChanged && credits >= SET_COLOR_COST ? CYAN : "#333"}`,
          borderRadius: 4,
          cursor: colorChanged && credits >= SET_COLOR_COST ? "pointer" : "default",
        }}
      >
        Apply color — {SET_COLOR_COST} credits
      </button>

      {/* Skins */}
      <div style={sectionLabel}>Skins</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {ANIMATIONS.map((a) => {
          const owned = ownedSkins.has(a.id);
          const equipped = player?.animation === a.id;
          const price = skinPrice(a.id);
          return (
            <div
              key={a.id}
              onClick={() => setPreviewSkin(a.id)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "8px 10px",
                background: previewSkin === a.id ? "rgba(0,229,255,0.10)" : "rgba(255,255,255,0.03)",
                border: `1px solid ${previewSkin === a.id ? CYAN : "#222"}`,
                borderRadius: 6,
                cursor: "pointer",
              }}
            >
              <div style={{ flex: 1, color: "#fff", fontSize: "0.82rem" }}>{a.label}</div>
              {owned ? (
                <button
                  disabled={equipped}
                  onClick={(e) => {
                    e.stopPropagation();
                    conn.reducers.setAnimation({ animation: a.id });
                  }}
                  style={{
                    fontFamily: FONT_FAMILY,
                    fontSize: "0.7rem",
                    padding: "4px 10px",
                    background: equipped ? "transparent" : "rgba(0,229,255,0.15)",
                    color: equipped ? "#667" : CYAN,
                    border: `1px solid ${equipped ? "#334" : CYAN}`,
                    borderRadius: 4,
                    cursor: equipped ? "default" : "pointer",
                  }}
                >
                  {equipped ? "Equipped" : "Equip"}
                </button>
              ) : (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setPendingSpend({
                      title: `Buy ${a.label}`,
                      detail: `Spend ${price} credits — balance ${credits} → ${credits - price}.`,
                      run: () => conn.reducers.buySkin({ itemId: a.id }),
                    });
                  }}
                  disabled={credits < price}
                  style={{
                    fontFamily: FONT_FAMILY,
                    fontSize: "0.7rem",
                    padding: "4px 10px",
                    background: credits >= price ? "rgba(255,215,0,0.12)" : "transparent",
                    color: credits >= price ? "#ffd700" : "#555",
                    border: `1px solid ${credits >= price ? "#ffd700" : "#333"}`,
                    borderRadius: 4,
                    cursor: credits >= price ? "pointer" : "default",
                    whiteSpace: "nowrap",
                  }}
                >
                  Buy — {price}
                </button>
              )}
            </div>
          );
        })}
      </div>

      <ConfirmDialog
        open={pendingSpend !== null}
        title={pendingSpend?.title ?? ""}
        detail={pendingSpend?.detail}
        onConfirm={() => {
          pendingSpend?.run();
          setPendingSpend(null);
        }}
        onCancel={() => setPendingSpend(null)}
      />
    </SidePanel>
  );
}
