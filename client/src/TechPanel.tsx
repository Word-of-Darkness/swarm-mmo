import { useState } from "react";
import { DbConnection } from "./generated";
import SidePanel from "./SidePanel";
import ConfirmDialog from "./ConfirmDialog";
import {
  FONT_FAMILY,
  CYAN,
  sunEnergyPerTick,
  techStepCost,
  techCumulativeCost,
  MAX_UPGRADE_LEVEL,
} from "./constants";
import { useDbChange } from "./useDbChange";

// Must mirror server UPGRADE_RESET_COST_CREDITS.
const UPGRADE_RESET_COST = 500;

export default function TechPanel({ conn, myIdentity, open, onClose }: { conn: DbConnection; myIdentity: string; open: boolean; onClose: () => void }) {
  const [confirmReset, setConfirmReset] = useState(false);

  useDbChange([conn.db.player, conn.db.player_private, conn.db.player_upgrade]);

  const player = [...conn.db.player.iter()].find(
    (p) => p.identity.toHexString() === myIdentity
  );
  // energy/credits live on the owner-only companion row.
  const priv = [...conn.db.player_private.iter()].find(
    (p) => p.identity.toHexString() === myIdentity
  );
  const energy = priv?.energy ?? 0n;
  const credits = priv?.credits ?? 0n;

  return (
    <SidePanel title="Tech Upgrades" open={open} onClose={onClose}>
      {player && (() => {
        const upgrades = [...conn.db.player_upgrade.iter()].filter(
          (u) => u.playerId.toHexString() === myIdentity
        );
        const getLevel = (type: number) =>
          upgrades.find((u) => u.upgradeType === type)?.level ?? 0;
        const velLevel = getLevel(0);
        const conLevel = getLevel(1);
        const defLevel = getLevel(2);
        const toughLevel = getLevel(3);
        const convLevel = getLevel(4);
        const upgradeDefs = [
          { type: 0, name: "Velocity", level: velLevel, desc: `${(1 + 0.01 * velLevel).toFixed(2)}x swarm speed`, next: `${(1 + 0.01 * (velLevel + 1)).toFixed(2)}x` },
          { type: 1, name: "Construction", level: conLevel, desc: `${(1 + 0.005 * conLevel).toFixed(3)}x production rate`, next: `${(1 + 0.005 * (conLevel + 1)).toFixed(3)}x` },
          { type: 2, name: "Defense", level: defLevel, desc: `${(1 + 0.01 * defLevel).toFixed(2)}x defense near suns`, next: `${(1 + 0.01 * (defLevel + 1)).toFixed(2)}x` },
          { type: 3, name: "Toughness", level: toughLevel, desc: `recover ${(0.5 * toughLevel).toFixed(1)}% of losses`, next: `${(0.5 * (toughLevel + 1)).toFixed(1)}%` },
          { type: 4, name: "Conversion", level: convLevel, desc: `super-probes ${(0.5 * convLevel).toFixed(1)}% cheaper`, next: `${(0.5 * (convLevel + 1)).toFixed(1)}%` },
        ];
        // Energy a full re-spec returns. Computed once and used by both the button
        // tooltip and the confirmation dialog, which previously derived it separately.
        const resetRefund = upgradeDefs.reduce(
          (sum, u) => sum + techCumulativeCost(u.level),
          0
        );
        return (
          <div>
            <div style={{ color: "#99a", fontSize: "0.75rem", fontWeight: 600, marginBottom: 6 }}>
              Energy: {Number(energy).toLocaleString()}
              {player.sunCount > 0 && (
                <span style={{ color: "#556", fontWeight: 400 }}>
                  {" "}(+{(player.sunCount * sunEnergyPerTick(player.collapseCount)).toLocaleString()}/min)
                </span>
              )}
            </div>
            {player.collapseCount > 0 && (
              <div style={{ color: "#556", fontSize: "0.7rem", marginBottom: 6 }}>
                {player.collapseCount} {player.collapseCount === 1 ? "collapse" : "collapses"} —
                each sun earns {sunEnergyPerTick(player.collapseCount)} instead of 1
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {upgradeDefs.map((u) => {
                const cost = techStepCost(u.level);
                const canAfford = Number(energy) >= cost;
                const atMax = u.level >= MAX_UPGRADE_LEVEL;
                return (
                  <div
                    key={u.type}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "6px 8px",
                      background: "rgba(0,229,255,0.04)",
                      borderRadius: 4,
                    }}
                  >
                    <div style={{ flex: 1 }}>
                      <div style={{ color: "#fff", fontSize: "0.8rem", fontWeight: 600 }}>
                        {u.name} <span style={{ color: "#99a", fontWeight: 400 }}>Lv {u.level}</span>
                      </div>
                      <div style={{ color: "#77a", fontSize: "0.7rem" }}>
                        {u.desc}
                        {!atMax && <span style={{ color: "#556" }}>{" -> "}{u.next}</span>}
                      </div>
                    </div>
                    {!atMax && (
                      <button
                        onClick={() => conn.reducers.upgradePlayerTech({ upgradeType: u.type })}
                        disabled={!canAfford}
                        style={{
                          fontSize: "0.65rem",
                          fontFamily: FONT_FAMILY,
                          padding: "3px 8px",
                          background: canAfford ? "rgba(0,229,255,0.15)" : "transparent",
                          color: canAfford ? CYAN : "#555",
                          border: `1px solid ${canAfford ? CYAN : "#333"}`,
                          borderRadius: 3,
                          cursor: canAfford ? "pointer" : "default",
                          whiteSpace: "nowrap",
                        }}
                        title={`${Number(energy).toLocaleString()} / ${cost.toLocaleString()} energy`}
                      >
                        Upgrade
                        {/* The cost is what decides the click, so it stays on the button
                            rather than moving to the tooltip. */}
                        <span style={{ display: "block", fontSize: "0.6rem", opacity: 0.8 }}>
                          {cost.toLocaleString()} energy
                        </span>
                      </button>
                    )}
                    {atMax && (
                      <span style={{ color: "#ffd700", fontSize: "0.65rem" }}>MAX</span>
                    )}
                  </div>
                );
              })}
            </div>
            <div style={{ color: "#556", fontSize: "0.65rem", marginTop: 8 }}>
              Earn energy from suns. Upgrades only apply within the radius of a
              sun owned by you or a clan ally.
            </div>
            {(() => {
              const anyLevel = upgradeDefs.some((u) => u.level > 0);
              if (!anyLevel) return null;
              const canAfford = Number(credits) >= UPGRADE_RESET_COST;
              return (
                <button
                  onClick={() => { if (canAfford) setConfirmReset(true); }}
                  disabled={!canAfford}
                  style={{
                    marginTop: 8,
                    width: "100%",
                    fontSize: "0.72rem",
                    fontFamily: FONT_FAMILY,
                    padding: "6px 0",
                    background: "transparent",
                    color: canAfford ? "#ffd700" : "#556",
                    border: `1px solid ${canAfford ? "#ffd700" : "#333"}`,
                    borderRadius: 4,
                    cursor: canAfford ? "pointer" : "default",
                  }}
                  title={`Refunds ${resetRefund.toLocaleString()} energy`}
                >
                  Reset all upgrades — {UPGRADE_RESET_COST} credits
                </button>
              );
            })()}
            <ConfirmDialog
              open={confirmReset}
              title="Reset all upgrades"
              detail={`Spend ${UPGRADE_RESET_COST} credits to reset every upgrade to level 0 and refund ${resetRefund.toLocaleString()} energy.`}
              onConfirm={() => { conn.reducers.resetPlayerTech({}); setConfirmReset(false); }}
              onCancel={() => setConfirmReset(false)}
            />
          </div>
        );
      })()}
    </SidePanel>
  );
}
