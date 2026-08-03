import { DbConnection } from "./generated";
import { FONT_FAMILY, CYAN } from "./constants";
import { useDbChange } from "./useDbChange";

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
    description: "Drag from your planet onto a target planet and release. A ring appears — drag it around to pick how many probes to send, then release to launch. (Shortcut: hold 0 while dragging to send everything.)",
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

  const allComplete = QUESTS.every((q) => q.isComplete(conn, myIdentity));
  if (allComplete) return null;

  return (
    <div
      style={{
        position: "absolute",
        bottom: 16,
        left: 16,
        zIndex: 1000,
        background: "rgba(10, 10, 20, 0.92)",
        border: "1px solid #1a1a2e",
        borderRadius: 10,
        padding: "12px 16px",
        fontFamily: FONT_FAMILY,
        minWidth: 220,
        maxWidth: 280,
      }}
    >
      <div style={{ color: CYAN, fontWeight: 700, fontSize: "0.85rem", marginBottom: 8 }}>
        Quests
      </div>
      {QUESTS.map((quest) => {
        const complete = quest.isComplete(conn, myIdentity);
        return (
          <div
            key={quest.id}
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 8,
              marginBottom: 8,
              opacity: complete ? 0.5 : 1,
            }}
          >
            <div
              style={{
                width: 16,
                height: 16,
                borderRadius: 3,
                border: `1.5px solid ${complete ? CYAN : "#555"}`,
                background: complete ? CYAN : "transparent",
                flexShrink: 0,
                marginTop: 2,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {complete && (
                <svg width="10" height="10" viewBox="0 0 10 10">
                  <polyline
                    points="2,5 4.5,7.5 8,3"
                    fill="none"
                    stroke="#000"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </div>
            <div>
              <div
                style={{
                  color: complete ? "#888" : "#ddd",
                  fontSize: "0.8rem",
                  fontWeight: 600,
                  textDecoration: complete ? "line-through" : "none",
                }}
              >
                {quest.title}
              </div>
              <div style={{ color: "#667", fontSize: "0.72rem", marginTop: 2 }}>
                {quest.description}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
