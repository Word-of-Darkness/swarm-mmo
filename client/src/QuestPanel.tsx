import { useState } from "react";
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
  SURFACE_TEXT,
  TEXT_COLOR,
} from "./constants";
import { useDbChange } from "./useDbChange";
import { hexOf } from "./identityHex";

const COLLAPSED_KEY = "questsCollapsed";

interface Quest {
  /** Matches the server `quest_kind` column. */
  kind: number;
  title: string;
  description: string;
}

const QUESTS: Quest[] = [
  {
    kind: QUEST_CONQUER_PLANET,
    title: "Conquer a Planet",
    description: "Drag from your planet onto a target planet and release. A ring appears: drag it around to pick how many probes to send, then release to launch. (Shortcut: hold 0 while dragging to send everything.)",
  },
  {
    kind: QUEST_UPGRADE_PLANET,
    title: "Upgrade a Planet",
    description: "Build one planet up to 100 probes, then click it and pick Upgrade in its menu. The first level costs 100 probes.",
  },
  {
    kind: QUEST_CONQUER_SUN,
    title: "Conquer a Sun",
    description: "Drag from one of your planets onto a sun, the same way you attack a planet. On arrival every 100 probes becomes 1 super-probe and the rest is lost, so send at least 100. Beat the sun's defenders and it is yours.",
  },
];

export default function QuestPanel({ conn, myIdentity }: { conn: DbConnection; myIdentity: string }) {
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
        <span style={{ fontWeight: 600 }}>Quests</span>
        <IconButton
          size={28}
          icon={collapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          title={collapsed ? "Show quests" : "Hide quests"}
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
                {quest.title}
                <span style={{ color: TEXT_COLOR, fontWeight: 400, marginLeft: 6 }}>
                  +{QUEST_REWARD_CREDITS} credits
                </span>
              </div>
              {quest.kind === nextKind && (
                <div style={{ color: TEXT_COLOR, marginTop: 2 }}>{quest.description}</div>
              )}
            </div>
          </div>
        );
      })}
    </OverlayChip>
  );
}
