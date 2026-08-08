import { useEffect, useRef, useState } from "react";
import { DbConnection } from "./generated";
import SidePanel from "./SidePanel";
import ConfirmDialog from "./ConfirmDialog";
import { FONT_FAMILY, CYAN, hueToColor, COMMAND_CENTER_COST_CREDITS, COMMAND_CENTER_PERIOD_DAYS, FEATURE_COMMAND_CENTER, REFERRAL_REWARD_CREDITS, REFERRAL_QUALIFY_TOTAL_ENERGY, referralLink } from "./constants";
import { ANIMATIONS, getAnimation, skinPrice } from "./animations";
import { referralCounts } from "./referral";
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
  useDbChange([conn.db.player, conn.db.player_private, conn.db.player_unlock, conn.db.feature_subscription, conn.db.referral, conn.db.referral_code]);

  const player = [...conn.db.player.iter()].find(
    (p) => p.identity.toHexString() === myIdentity
  );
  // credits live on the owner-only companion row.
  const priv = [...conn.db.player_private.iter()].find(
    (p) => p.identity.toHexString() === myIdentity
  );
  const credits = priv ? Number(priv.credits) : 0;
  // Buying and spending both require a verified account (mirrors the server
  // `require_verified_player` gate). A guest CAN hold credits — meteorites pay
  // regardless of verification — so the balance above may be non-zero here.
  const verified = player?.verified ?? false;

  const ownedSkins = new Set<number>([0]);
  for (const u of conn.db.player_unlock.iter()) {
    if (u.playerId.toHexString() === myIdentity && u.itemKind === 0) {
      ownedSkins.add(Number(u.itemId));
    }
  }

  // Rented features expire, so this is days remaining rather than owned/not. The
  // panel is mounted fresh each time it opens (App renders it conditionally), so
  // reading the clock once at mount is enough and keeps render pure.
  const [nowMs] = useState(() => Date.now());
  const commandCenterSub = [...conn.db.feature_subscription.iter()].find(
    (f) => f.playerId.toHexString() === myIdentity && f.featureId === FEATURE_COMMAND_CENTER
  );
  const commandCenterMsLeft = commandCenterSub
    ? Math.max(0, Number(commandCenterSub.expiresAt.toMillis()) - nowMs)
    : 0;
  // Rounded, not ceiled: ceil turns a freshly bought 30-day period into "31 days".
  // Floored at 1 so a subscription that still works never reads "0 days left".
  const commandCenterDaysLeft =
    commandCenterMsLeft > 0 ? Math.max(1, Math.round(commandCenterMsLeft / 86_400_000)) : 0;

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

  // --- Invite link ---
  // The code row is created lazily, so most players have none until this panel opens.
  const myCode = [...conn.db.referral_code.iter()].find(
    (r) => r.identity.toHexString() === myIdentity
  )?.code;
  const inviteLink = myCode ? referralLink(window.location.origin, myCode) : "";
  const inviteCounts = referralCounts(
    [...conn.db.referral.iter()].filter((r) => r.referrer.toHexString() === myIdentity)
  );
  const [copied, setCopied] = useState(false);

  // Ask for a code the first time the panel is opened without one. Guarded by a ref
  // rather than the row's absence: the insert arrives a round trip later, and this
  // effect re-runs on every subscription update in between.
  const requestedCodeRef = useRef(false);
  useEffect(() => {
    if (!open || myCode || requestedCodeRef.current) return;
    requestedCodeRef.current = true;
    conn.reducers.ensureReferralCode({});
  }, [open, myCode, conn]);

  const copyInviteLink = async () => {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard access can be refused (permission, or a non-secure context in local
      // dev over plain http). The input is readonly and selectable, so leave the link
      // on screen for a manual copy rather than reporting a failure.
    }
  };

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
          Verify your email to spend credits and buy more. Credits you win from
          meteorites and quests are kept, and your progress stays on this account
          when you sign up.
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

      {/* Invite friends. Sits directly above the packs on purpose: it is the earn path
          for the same currency. Not gated on `verified` — anybody may share a link and
          anybody may be paid for it (mirrors the server's `ensure_referral_code`). */}
      <div style={sectionLabel}>INVITE FRIENDS</div>
      <div style={{ color: "#889", fontSize: "0.7rem" }}>
        {REFERRAL_REWARD_CREDITS} credits when somebody who follows your link reaches{" "}
        {REFERRAL_QUALIFY_TOTAL_ENERGY.toLocaleString()} total energy.
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        <input
          readOnly
          value={inviteLink}
          onFocus={(e) => e.currentTarget.select()}
          placeholder="Generating your link..."
          style={{
            flex: 1,
            minWidth: 0,
            fontFamily: FONT_FAMILY,
            fontSize: "0.72rem",
            padding: "8px 10px",
            background: "rgba(255,255,255,0.03)",
            color: inviteLink ? "#fff" : "#667",
            border: "1px solid #1a1a2e",
            borderRadius: 6,
          }}
        />
        <button
          onClick={copyInviteLink}
          disabled={!inviteLink}
          style={{
            fontFamily: FONT_FAMILY,
            fontSize: "0.72rem",
            padding: "8px 12px",
            background: "rgba(0,229,255,0.06)",
            color: inviteLink ? CYAN : "#556",
            border: `1px solid ${inviteLink ? CYAN : "#333"}`,
            borderRadius: 6,
            cursor: inviteLink ? "pointer" : "default",
            whiteSpace: "nowrap",
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <div style={{ color: "#889", fontSize: "0.7rem" }}>
        {inviteCounts.invited === 0
          ? "No invites yet."
          : `Invited ${inviteCounts.invited} · Rewarded ${inviteCounts.rewarded} · Earned ${inviteCounts.creditsEarned} credits`}
      </div>

      {/* Features — rented rather than owned, so this section reads a subscription
          row rather than player_unlock. */}
      <div style={sectionLabel}>Features</div>
      <div
        style={{
          alignItems: "center",
          display: "flex",
          gap: 8,
          justifyContent: "space-between",
          opacity: verified ? 1 : 0.4,
          pointerEvents: verified ? "auto" : "none",
        }}
      >
        <div>
          <div style={{ color: "#fff", fontSize: "0.85rem" }}>Command Center</div>
          <div style={{ color: "#889", fontSize: "0.7rem" }}>
            {commandCenterDaysLeft > 0
              ? `${commandCenterDaysLeft} ${commandCenterDaysLeft === 1 ? "day" : "days"} left`
              : `Bulk-manage planets and suns by condition. ${COMMAND_CENTER_PERIOD_DAYS} days.`}
          </div>
        </div>
        <button
          disabled={credits < COMMAND_CENTER_COST_CREDITS}
          onClick={() =>
            setPendingSpend({
              title: commandCenterDaysLeft > 0 ? "Renew Command Center" : "Rent Command Center",
              detail:
                commandCenterDaysLeft > 0
                  ? `${COMMAND_CENTER_COST_CREDITS} credits adds ${COMMAND_CENTER_PERIOD_DAYS} days to the ${commandCenterDaysLeft} you have left.`
                  : `${COMMAND_CENTER_COST_CREDITS} credits for ${COMMAND_CENTER_PERIOD_DAYS} days.`,
              run: () => conn.reducers.buyCommandCenter({}),
            })
          }
          style={{
            background: "none",
            border: `1px solid ${credits >= COMMAND_CENTER_COST_CREDITS ? "#ffd700" : "#333"}`,
            borderRadius: 4,
            color: credits >= COMMAND_CENTER_COST_CREDITS ? "#ffd700" : "#555",
            cursor: credits >= COMMAND_CENTER_COST_CREDITS ? "pointer" : "default",
            fontFamily: FONT_FAMILY,
            fontSize: "0.75rem",
            padding: "6px 10px",
            whiteSpace: "nowrap",
          }}
        >
          {commandCenterDaysLeft > 0 ? "Renew" : "Rent"} · {COMMAND_CENTER_COST_CREDITS}
        </button>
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
