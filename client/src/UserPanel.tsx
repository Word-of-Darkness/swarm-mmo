import { useEffect, useRef, useState } from "react";
import { sitePath, useLocale, useT } from "./i18n";
import { DbConnection } from "./generated";
import ConfirmDialog from "./ConfirmDialog";
import SidePanel from "./SidePanel";
import VerificationForm from "./VerificationForm";
import { CYAN, FONT_FAMILY } from "./constants";
import {
  PanelBox,
  panelButtonStyle,
  panelInputStyle,
  TEXT_FAINT,
  TEXT_MUTED,
  TEXT_STRONG,
  TONE_DANGER,
} from "./PanelUI";
import { useDbChange } from "./useDbChange";
import { hexOf } from "./identityHex";
import { setTipsEnabled, tipsEnabled } from "./tips";
import { isWorldGenerating, SPAWN_MAX_RETRIES, SPAWN_RETRY_MS } from "./spawnRetry";

export default function UserPanel({ conn, myIdentity, open, onClose, onRestart }: { conn: DbConnection; myIdentity: string; open: boolean; onClose: () => void; onRestart: () => void }) {
  const t = useT();
  const locale = useLocale();
  const [step, setStep] = useState<"idle" | "verify">("idle");
  // The username edit's own error. The email form keeps its errors to itself; this used to
  // be one slot shared with it, which is why it was passed in and cleared from there.
  const [nameError, setNameError] = useState("");
  const [sending, setSending] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [restartConfirm, setRestartConfirm] = useState(false);
  // The restart in flight: null when none is, otherwise how many "being generated" refusals
  // it has waited out. The dialog stays open and busy for the whole of it.
  const [restarting, setRestarting] = useState<number | null>(null);
  const [restartError, setRestartError] = useState("");
  const [logOutConfirm, setLogOutConfirm] = useState(false);
  // A browser preference rather than account state: it is stored in localStorage, so it does
  // not follow the player to another device and there is no reducer behind it.
  const [showTips, setShowTips] = useState(() => tipsEnabled());

  useDbChange([conn.db.player, conn.db.player_private]);

  const player = [...conn.db.player.iter()].find(
    (p) => hexOf(p.identity) === myIdentity
  );
  // emailUnsubscribed lives on the owner-only companion row.
  const priv = [...conn.db.player_private.iter()].find(
    (p) => hexOf(p.identity) === myIdentity
  );
  const playerEmail = player?.verified ?? false;
  const username = player?.username || "Guest";
  const displayName = username;

  // Adjust state during render when the verified-email status changes — the
  // documented alternative to syncing derived state in an effect.
  const [prevPlayerEmail, setPrevPlayerEmail] = useState(playerEmail);
  if (playerEmail !== prevPlayerEmail) {
    setPrevPlayerEmail(playerEmail);
    if (playerEmail && step === "verify") setStep("idle");
  }

  // Whether this panel is still mounted. A "being generated" retry is a timer, and a player
  // who closes the panel while it waits has gone back to playing on the home the rolled-back
  // restart left them; a retry landing after that would move them without warning.
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  // Restart respawns in place: one reducer releases everything and puts the player on a
  // fresh home, so the game screen stays up and only the camera moves (`onRestart`). The
  // one refusal worth waiting out is a world still being generated, retried on the same
  // cadence as entry; anything else is shown under the button.
  const restart = async (attempt = 0) => {
    setRestarting(attempt);
    setRestartError("");
    try {
      await conn.reducers.restartPlayer({});
      setRestarting(null);
      setRestartConfirm(false);
      onRestart();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (isWorldGenerating(msg) && attempt < SPAWN_MAX_RETRIES) {
        window.setTimeout(() => { if (mounted.current) void restart(attempt + 1); }, SPAWN_RETRY_MS);
        return;
      }
      setRestarting(null);
      setRestartConfirm(false);
      setRestartError(isWorldGenerating(msg) ? t("landing.worldGenerating") : msg || t("user.restartFailed"));
    }
  };

  const logOut = () => {
    localStorage.removeItem("spacetimedb_token");
    // Navigate to the landing page rather than reloading: a reload at /play would
    // re-run the entry flow and spawn a fresh guest account on the way out.
    window.location.assign(sitePath(locale, "/"));
  };

  const handleSaveName = () => {
    const trimmed = nameInput.trim();
    if (!trimmed || trimmed.length > 24) {
      setNameError(t("user.error.usernameLength"));
      return;
    }
    setSending(true);
    setNameError("");
    conn.reducers.setUsername({ username: trimmed });
    setTimeout(() => {
      setSending(false);
      setEditingName(false);
      setNameError("");
    }, 500);
  };

  const inputStyle: React.CSSProperties = { ...panelInputStyle, fontSize: "0.8rem", padding: "8px 10px" };

  // Log out and Restart are borderless on purpose: they sit below the panel's real
  // actions and should not compete with them until the pointer is on one.
  const textButtonStyle: React.CSSProperties = {
    fontSize: "0.75rem",
    fontFamily: FONT_FAMILY,
    padding: "6px 0",
    background: "none",
    color: TEXT_FAINT,
    border: "none",
    cursor: "pointer",
    textAlign: "center",
    marginTop: 4,
  };
  const textButtonHover = {
    onMouseOver: (e: React.MouseEvent<HTMLButtonElement>) => (e.currentTarget.style.color = TONE_DANGER),
    onMouseOut: (e: React.MouseEvent<HTMLButtonElement>) => (e.currentTarget.style.color = TEXT_FAINT),
  };

  return (
    <SidePanel title={playerEmail ? t("panel.account") : "Guest"} open={open} onClose={onClose}>
      {/* Username display with inline edit (registered only) */}
      {playerEmail && editingName ? (
        <div style={{ display: "flex", gap: 6 }}>
          <input
            type="text"
            placeholder={t("user.usernamePlaceholder")}
            maxLength={24}
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSaveName();
              if (e.key === "Escape") { setEditingName(false); setNameError(""); }
            }}
            style={inputStyle}
            autoFocus
          />
          <button
            onClick={handleSaveName}
            disabled={sending}
            style={{ ...panelButtonStyle({ size: "lg" }), flexShrink: 0 }}
          >
            {sending ? "..." : "OK"}
          </button>
        </div>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <div style={{ color: TEXT_STRONG, fontSize: "0.9rem", fontWeight: 600 }}>{displayName}</div>
          {playerEmail && (
            <button
              onClick={() => { setNameInput(username); setEditingName(true); setNameError(""); }}
              style={{
                background: "none",
                border: "none",
                cursor: "pointer",
                padding: 2,
                display: "flex",
                alignItems: "center",
              }}
              title={t("user.editUsername")}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={TEXT_FAINT} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                <path d="m15 5 4 4" />
              </svg>
            </button>
          )}
        </div>
      )}

      {playerEmail && step === "idle" && (
        <>
          <div style={{ color: TEXT_FAINT, fontSize: "0.8rem" }}>{t("user.verified")}</div>
          <button
            onClick={() => setStep("verify")}
            style={panelButtonStyle({ tone: "neutral", size: "lg", block: true })}
          >
            {playerEmail ? t("user.changeEmail") : t("user.linkEmail")}
          </button>
        </>
      )}

      {!playerEmail && step === "idle" && (
        <>
          <PanelBox style={{
            background: "rgba(255, 153, 0, 0.1)",
            borderColor: "rgba(255, 153, 0, 0.3)",
            padding: "10px 12px",
            fontSize: "0.78rem",
            color: "#cc8800",
            lineHeight: 1.4,
          }}>
            {t("user.guestWarning")}
          </PanelBox>
          <button
            onClick={() => setStep("verify")}
            style={panelButtonStyle({ size: "lg", block: true })}
          >
            {t("user.linkEmail")}
          </button>
        </>
      )}

      {step === "verify" && (
        <VerificationForm
          variant="panel"
          emailPlaceholder={playerEmail ? t("verify.newEmailPlaceholder") : t("verify.emailPlaceholder")}
          onVerified={() => setStep("idle")}
          onCancel={playerEmail ? () => setStep("idle") : undefined}
        />
      )}

      {nameError && <div style={{ color: TONE_DANGER, fontSize: "0.75rem" }}>{nameError}</div>}

      {playerEmail && (
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.78rem", color: TEXT_MUTED, cursor: "pointer", marginTop: 8 }}>
          <input
            type="checkbox"
            checked={!priv?.emailUnsubscribed}
            onChange={(e) => {
              conn.reducers.setEmailUnsubscribed({ identityHex: myIdentity, unsubscribed: !e.target.checked });
            }}
            style={{ accentColor: CYAN }}
          />
          {t("user.mailOnNewGalaxy")}
        </label>
      )}

      {/* Ungated, unlike the mail checkbox above: a guest sees the tip too, so a guest can
          turn it off and back on. Takes effect on the next load, so unchecking it here does
          not have to reach the modal that is no longer on screen. */}
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.78rem", color: TEXT_MUTED, cursor: "pointer", marginTop: playerEmail ? 0 : 8 }}>
        <input
          type="checkbox"
          checked={showTips}
          onChange={(e) => {
            setShowTips(e.target.checked);
            setTipsEnabled(e.target.checked);
          }}
          data-testid="toggle-tips"
          style={{ accentColor: CYAN }}
        />
        {t("user.showTips")}
      </label>

      {/* Logging out of a guest is one-way. The token is the only thing that reaches the
          account: the device fingerprint caps guest creation and grants no access, so
          nothing brings it back, and the device cannot make a second guest either. A
          verified account logs straight back in with its address, so it is not asked. */}
      {!playerEmail && logOutConfirm ? (
        <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ color: TONE_DANGER, fontSize: "0.75rem" }}>{t("user.logOutGuestWarning")}</div>
          <div style={{ display: "flex", gap: 6 }}>
            <button onClick={logOut} style={panelButtonStyle({ tone: "danger" })}>
              {t("common.confirm")}
            </button>
            <button
              onClick={() => setLogOutConfirm(false)}
              style={panelButtonStyle({ tone: "neutral" })}
            >
              {t("common.cancel")}
            </button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => (playerEmail ? logOut() : setLogOutConfirm(true))}
          style={textButtonStyle}
          {...textButtonHover}
        >
          {t("user.logOut")}
        </button>
      )}

      <button
        onClick={() => { setRestartError(""); setRestartConfirm(true); }}
        style={textButtonStyle}
        {...textButtonHover}
      >
        {t("user.restart")}
      </button>
      {restartError && (
        <div style={{ color: TONE_DANGER, fontSize: "0.75rem", textAlign: "center" }} data-testid="restart-error">
          {restartError}
        </div>
      )}
      <ConfirmDialog
        open={restartConfirm}
        title={t("user.restart")}
        detail={t("user.restartWarning")}
        confirmLabel={
          restarting === null
            ? t("user.confirmRestart")
            : restarting > 0 ? t("landing.generatingWorld") : t("user.restarting")
        }
        checkboxLabel={t("user.restartCheckboxLabel")}
        busy={restarting !== null}
        onConfirm={() => void restart()}
        onCancel={() => setRestartConfirm(false)}
      />
    </SidePanel>
  );
}
