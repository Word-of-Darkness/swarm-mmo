import { useState } from "react";
import { useT } from "./i18n";
import type { Key } from "./i18n";
import { CheckCircle2, ChevronDown, ChevronUp, Circle } from "lucide-react";
import { DbConnection } from "./generated";
import IconButton from "./IconButton";
import OverlayChip from "./OverlayChip";
import {
  CYAN,
  QUEST_CONQUER_PLANET,
  QUEST_CONQUER_SUN,
  QUEST_REWARD_CREDITS,
  QUEST_UPGRADE_PLANET,
  SUPERPROBE_COST,
  SURFACE_TEXT,
  TEXT_COLOR,
  upgradeCost,
} from "./constants";
import { useDbChange } from "./useDbChange";
import { hexOf } from "./identityHex";

const COLLAPSED_KEY = "questsCollapsed";

interface Quest {
  /** Matches the server `quest_kind` column. */
  kind: number;
  /** Catalogue key stem: `quest.<key>.title` and `quest.<key>.body`. */
  key: "conquerPlanet" | "upgradePlanet" | "conquerSun";
  /** The balance figure the body quotes, when it quotes one. */
  amount?: number;
}

/**
 * The three one-off quests, in the order they are shown.
 *
 * Kind and catalogue key only: the prose is a translation, and the two figures it quotes
 * are balance constants, so the entries take them rather than spelling them out. The
 * upgrade cost and the conversion cost were typed into the sentences before, which is the
 * kind of number that goes stale silently.
 */
const QUESTS: Quest[] = [
  { kind: QUEST_CONQUER_PLANET, key: "conquerPlanet" },
  { kind: QUEST_UPGRADE_PLANET, key: "upgradePlanet", amount: upgradeCost(1) },
  { kind: QUEST_CONQUER_SUN, key: "conquerSun", amount: SUPERPROBE_COST },
];

export default function QuestPanel({ conn, myIdentity }: { conn: DbConnection; myIdentity: string }) {
  const t = useT();
  useDbChange([conn.db.player_quest]);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === "1");

  // Completion is server state (`player_quest`), not something derived from the planet
  // cache: that cache only holds the current viewport, so a derived check flips back to
  // "not done" whenever the camera moves away from the player's own planets.
  const done = new Set(
    [...conn.db.player_quest.iter()]
      .filter((q) => hexOf(q.playerId) === myIdentity)
      .map((q) => q.questKind)
  );
  if (QUESTS.every((q) => done.has(q.kind))) return null;

  // Only the quest being worked on carries its instructions; the rest are one line each.
  const nextKind = QUESTS.find((q) => !done.has(q.kind))?.kind;

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem(COLLAPSED_KEY, next ? "1" : "0");
  };

  return (
    <OverlayChip
      style={{
        position: "absolute",
        bottom: 16,
        left: 16,
        zIndex: 1000,
        padding: "8px 10px",
        textAlign: "left",
        maxWidth: 280,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <span style={{ fontWeight: 600 }}>{t("quest.heading")}</span>
        <IconButton
          size={28}
          icon={collapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          title={collapsed ? t("quest.show") : t("quest.hide")}
          onClick={toggle}
        />
      </div>
      {!collapsed && QUESTS.map((quest) => {
        const complete = done.has(quest.kind);
        return (
          <div
            key={quest.kind}
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 8,
              marginTop: 8,
              opacity: complete ? 0.5 : 1,
            }}
          >
            <span style={{ color: complete ? CYAN : TEXT_COLOR, flexShrink: 0, marginTop: 1 }}>
              {complete ? <CheckCircle2 size={16} /> : <Circle size={16} />}
            </span>
            <div>
              <div
                style={{
                  color: SURFACE_TEXT,
                  fontSize: 12,
                  fontWeight: 600,
                  textDecoration: complete ? "line-through" : "none",
                }}
              >
                {t(`quest.${quest.key}.title` as Key)}
                <span style={{ color: TEXT_COLOR, fontWeight: 400, marginLeft: 6 }}>
                  +{QUEST_REWARD_CREDITS} {t("noun.credit", QUEST_REWARD_CREDITS)}
                </span>
              </div>
              {quest.kind === nextKind && (
                <div style={{ color: TEXT_COLOR, marginTop: 2 }}>
                  {(t as (k: Key, n?: number) => string)(
                    `quest.${quest.key}.body` as Key,
                    quest.amount,
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </OverlayChip>
  );
}
