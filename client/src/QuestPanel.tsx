import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, Circle } from "lucide-react";
import { DbConnection } from "./generated";
import IconButton from "./IconButton";
import OverlayChip from "./OverlayChip";
import { CYAN, SURFACE_TEXT, TEXT_COLOR } from "./constants";
import { useDbChange } from "./useDbChange";

const COLLAPSED_KEY = "questsCollapsed";

interface Quest {
  id: string;
  title: string;
  description: string;
  isComplete: (conn: DbConnection, myIdentity: string) => boolean;
}

const QUESTS: Quest[] = [
  {
    id: "attack_nearest",
    title: "Conquer a Planet",
    description: "Drag from your planet onto a target planet and release. A ring appears: drag it around to pick how many probes to send, then release to launch. (Shortcut: hold 0 while dragging to send everything.)",
    isComplete: (conn, myIdentity) => {
      const count = [...conn.db.planet.iter()].filter(
        (p) => p.ownerId && p.ownerId.toHexString() === myIdentity
      ).length;
      return count > 1;
    },
  },
  {
    id: "upgrade_planet",
    title: "Upgrade a Planet",
    description: "Build one planet up to 100 probes, then click it and pick the ⌃ 100 action in its menu to upgrade it",
    isComplete: (conn, myIdentity) => {
      return [...conn.db.planet.iter()].some(
        (p) => p.ownerId && p.ownerId.toHexString() === myIdentity && p.level > 1
      );
    },
  },
];

export default function QuestPanel({ conn, myIdentity }: { conn: DbConnection; myIdentity: string }) {
  useDbChange([conn.db.planet]);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === "1");

  const allComplete = QUESTS.every((q) => q.isComplete(conn, myIdentity));
  if (allComplete) return null;

  const toggle = () => {
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSED_KEY, c ? "0" : "1");
      return !c;
    });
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
        const complete = quest.isComplete(conn, myIdentity);
        return (
          <div
            key={quest.id}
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
              </div>
              <div style={{ color: TEXT_COLOR, marginTop: 2 }}>{quest.description}</div>
            </div>
          </div>
        );
      })}
    </OverlayChip>
  );
}
