import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { sitePath, useLocale, useT } from "./i18n";
import { PATCH_NOTES_SEEN_KEY } from "./constants";
import type { DbConnection } from "./generated";
import { findPlayerPrivateByHex } from "./dbHelpers";
import { useDbChange } from "./useDbChange";
import {
  modalActionButtonStyle,
  modalActionsRowStyle,
  ModalOverlay,
  TEXT_FAINT,
  TEXT_MUTED,
  TEXT_STRONG,
} from "./PanelUI";

interface PatchNoteGroup {
  date: string;
  label: string;
  entries: string[];
}

function readSeenKey(): string | null {
  try {
    return localStorage.getItem(PATCH_NOTES_SEEN_KEY);
  } catch {
    return null;
  }
}

function writeSeenKey(date: string): void {
  try {
    localStorage.setItem(PATCH_NOTES_SEEN_KEY, date);
  } catch {
    // Private browsing or a full storage quota. Worst case the modal shows again next
    // load, same as a first-time visitor.
  }
}

/**
 * The cutoff a browser with no local record falls back to: the day of the player's last
 * recorded activity. `last_active` is an activity stamp the server refreshes on gameplay
 * actions, not a per-note acknowledgement, so a player who dismisses the notes on one device
 * and opens a second device with no local record yet may see them once more there.
 */
function utcDateOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Patch notes the player has not seen yet, shown once at login.
 *
 * "Not seen yet" is decided client-side and recorded in localStorage, exactly like the tips
 * panel's dismissal - not on the server, so there is no new column and no reducer. A browser
 * with no record falls back to the player's last-active date, which means a brand-new
 * account (last_active = now) always starts clean, and so does every account in the
 * Playwright suite: every run spawns a fresh guest.
 *
 * Calls `onDone` exactly once, whether or not anything was shown, so the caller can hold
 * TipsPanel back until this has had its chance to be the first thing a returning player
 * reads.
 */
export default function PatchNotesPanel({
  conn,
  myIdentity,
  onDone,
}: {
  conn: DbConnection;
  myIdentity: string;
  onDone: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  useDbChange([conn.db.player_private]);
  const priv = findPlayerPrivateByHex(conn, myIdentity);

  const startedRef = useRef(false);
  const latestRef = useRef("");
  const [notes, setNotes] = useState<PatchNoteGroup[] | null>(null);

  useEffect(() => {
    if (startedRef.current) return;
    // `player_private` is subscribed by identity, but a brand-new guest's row is inserted by
    // the reducer just after the subscription applies. Waiting for the row, rather than
    // treating its absence as "nothing to show", is what keeps a returning player's own
    // window from being mistaken for a fresh account.
    if (!priv) return;
    startedRef.current = true;

    const since = readSeenKey() ?? utcDateOf(Number(priv.lastActive.toMillis()));
    (async () => {
      try {
        const res = await fetch(
          `/api/patch-notes?since=${encodeURIComponent(since)}&lang=${encodeURIComponent(locale)}`,
        );
        if (!res.ok) {
          onDone();
          return;
        }
        const data: { latest?: unknown; notes?: unknown } = await res.json();
        latestRef.current = typeof data.latest === "string" ? data.latest : "";
        const groups = Array.isArray(data.notes) ? (data.notes as PatchNoteGroup[]) : [];
        if (groups.length === 0) {
          if (latestRef.current) writeSeenKey(latestRef.current);
          onDone();
          return;
        }
        setNotes(groups);
      } catch {
        // A failed fetch shows nothing and writes nothing, so it is retried next login
        // rather than silently marked as seen.
        onDone();
      }
    })();
    // onDone is a state setter from the caller and stable across renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priv]);

  if (!notes || notes.length === 0) return null;

  const dismiss = () => {
    if (latestRef.current) writeSeenKey(latestRef.current);
    setNotes(null);
    onDone();
  };

  return createPortal(
    <ModalOverlay onDismiss={dismiss} zIndex={1950} width={420} testId="patch-notes-panel">
      <div
        style={{
          color: TEXT_FAINT,
          fontSize: "0.65rem",
          letterSpacing: "0.12em",
          textTransform: "uppercase",
        }}
      >
        {t("patchNotes.heading")}
      </div>
      {/* Fetched prose, never through the catalogue: data-user-content marks it the same
          way player-written chat and clan names are marked, so the pseudo-locale spec does
          not expect a marker here. */}
      <div
        data-user-content
        data-testid="patch-notes-body"
        style={{ maxHeight: "50vh", overflowY: "auto", fontSize: "0.82rem", lineHeight: 1.5 }}
      >
        {notes.map((group) => (
          <div key={group.date} style={{ marginBottom: 10 }}>
            <div style={{ color: TEXT_STRONG, fontWeight: 700, marginBottom: 4 }}>
              {group.label}
            </div>
            <ul style={{ margin: 0, paddingLeft: "1.1em", color: TEXT_MUTED }}>
              {group.entries.map((entry, i) => (
                <li key={i}>{entry}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <a
        href={sitePath(locale, "/patch-notes")}
        target="_blank"
        rel="noopener"
        style={{ color: TEXT_FAINT, fontSize: "0.75rem" }}
      >
        {t("patchNotes.readAll")}
      </a>
      <div style={modalActionsRowStyle}>
        <button
          onClick={dismiss}
          data-testid="patch-notes-close"
          style={modalActionButtonStyle({ tone: "neutral", size: "lg" })}
        >
          <X size={15} />
          {t("common.close")}
        </button>
      </div>
    </ModalOverlay>,
    document.body,
  );
}
