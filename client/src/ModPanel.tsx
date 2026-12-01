import { useEffect } from "react";
import { DbConnection } from "./generated";
import { useFmt, useT } from "./i18n";
import SidePanel from "./SidePanel";
import { reportOutcome } from "./reportOutcome";
import { PanelBox, PanelEmpty, panelButtonStyle, SectionLabel, TEXT_GHOST, TEXT_MUTED } from "./PanelUI";
import { TEXT_COLOR } from "./constants";
import { useDbChange } from "./useDbChange";
import { findPlayerByHex } from "./dbHelpers";
import { hexOf } from "./identityHex";
import { setModerationSubscription } from "./db";
import { modKindKey, takesDuration } from "./moderation";
import { MOD_BAN, MOD_MUTE } from "./balance.generated";

/** How many log entries the panel lists, newest first. */
const LOG_ROWS = 100;

interface Props {
  conn: DbConnection;
  myIdentity: string;
  open: boolean;
  onClose: () => void;
  onViewPlayer: (identity: string) => void;
}

/**
 * The public moderation log, and for moderators the proposals waiting for a second
 * moderator.
 */
export default function ModPanel({ conn, myIdentity, open, onClose, onViewPlayer }: Props) {
  const t = useT();
  const fmt = useFmt();
  useDbChange([conn.db.mod_action, conn.db.mod_proposal, conn.db.moderator, conn.db.player]);

  useEffect(() => {
    setModerationSubscription(true);
    return () => setModerationSubscription(false);
  }, []);

  const isMod = [...conn.db.moderator.iter()].some((m) => hexOf(m.identity) === myIdentity);
  const nameOf = (hex: string) => findPlayerByHex(conn, hex)?.username || `${hex.slice(0, 8)}...`;
  // Moderators are players; an actor with no player row is the owner acting directly.
  const actorName = (hex: string) => findPlayerByHex(conn, hex)?.username || t("mod.owner");

  const proposals = [...conn.db.mod_proposal.iter()].sort(
    (a, b) => Number(a.proposalId) - Number(b.proposalId),
  );
  const log = [...conn.db.mod_action.iter()]
    .sort((a, b) => Number(b.actionId) - Number(a.actionId))
    .slice(0, LOG_ROWS);

  const PlayerLink = ({ hex }: { hex: string }) => (
    <button
      data-user-content
      className="inline-link"
      onClick={() => onViewPlayer(hex)}
      style={{ font: "inherit", color: TEXT_COLOR, background: "none", border: "none", padding: 0, cursor: "pointer" }}
    >{nameOf(hex)}</button>
  );

  const what = (kind: number, durationMs: bigint) =>
    takesDuration(kind) && durationMs > 0n
      ? `${t(modKindKey(kind))} (${fmt.duration(Number(durationMs))})`
      : t(modKindKey(kind));

  return (
    <SidePanel title={t("panel.moderation")} open={open} onClose={onClose}>
      {isMod && (
        <>
          <SectionLabel>{t("mod.proposals")}</SectionLabel>
          {proposals.length === 0 && <PanelEmpty>{t("mod.noProposals")}</PanelEmpty>}
          {proposals.map((p) => {
            const proposer = hexOf(p.proposer);
            const mine = proposer === myIdentity;
            return (
              <PanelBox key={Number(p.proposalId)} data-testid="mod-proposal" style={{ padding: "6px 10px", fontSize: "0.78rem" }}>
                <div style={{ color: TEXT_COLOR }}>
                  {what(p.kind, p.durationMs)}: <PlayerLink hex={hexOf(p.target)} />
                </div>
                <div data-user-content style={{ color: TEXT_MUTED, fontSize: "0.72rem" }}>{p.reason}</div>
                <div style={{ color: TEXT_GHOST, fontSize: "0.65rem", marginBottom: 4 }}>
                  {t("mod.proposedBy", actorName(proposer))} · {fmt.ago(Number(p.createdAt.toMillis()))}
                </div>
                {mine ? (
                  <button
                    data-testid="mod-withdraw"
                    onClick={() => void reportOutcome(conn.reducers.modWithdraw({ proposalId: p.proposalId }), { fail: t("mod.failed") })}
                    style={panelButtonStyle({ tone: "neutral", size: "sm" })}
                  >{t("mod.withdraw")}</button>
                ) : (
                  <button
                    data-testid="mod-approve"
                    onClick={() => void reportOutcome(conn.reducers.modApprove({ proposalId: p.proposalId }), {
                      ok: t("mod.done"),
                      fail: t("mod.failed"),
                      failFor: (err) => (err instanceof Error ? err.message : undefined),
                    })}
                    style={panelButtonStyle({ tone: p.kind === MOD_BAN || p.kind === MOD_MUTE ? "cyan" : "danger", size: "sm" })}
                  >{t("mod.approve")}</button>
                )}
              </PanelBox>
            );
          })}
          <div style={{ height: 12 }} />
        </>
      )}
      <SectionLabel>{t("mod.log")}</SectionLabel>
      {log.length === 0 && <PanelEmpty>{t("mod.noLog")}</PanelEmpty>}
      <div style={{ display: "flex", flexDirection: "column", gap: 4, overflowY: "auto" }}>
        {log.map((a) => {
          const cosigner = hexOf(a.cosigner);
          const solo = /^0+$/.test(cosigner);
          return (
            <PanelBox key={Number(a.actionId)} data-testid="mod-log-row" style={{ padding: "6px 10px", fontSize: "0.75rem" }}>
              <div style={{ color: TEXT_COLOR }}>
                {what(a.kind, a.durationMs)}: <PlayerLink hex={hexOf(a.target)} />
              </div>
              {a.reason && <div data-user-content style={{ color: TEXT_MUTED, fontSize: "0.72rem" }}>{a.reason}</div>}
              <div style={{ color: TEXT_GHOST, fontSize: "0.65rem" }}>
                {solo ? t("mod.by", actorName(hexOf(a.actor))) : t("mod.byTwo", actorName(hexOf(a.actor)), actorName(cosigner))}
                {" · "}{fmt.ago(Number(a.at.toMillis()))}
              </div>
            </PanelBox>
          );
        })}
      </div>
    </SidePanel>
  );
}
