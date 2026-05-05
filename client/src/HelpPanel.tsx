import SidePanel from "./SidePanel";
import { CYAN } from "./constants";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ color: CYAN, fontSize: "0.8rem", fontWeight: 600, marginBottom: 4 }}>{title}</div>
      <div style={{ color: "#99a", fontSize: "0.78rem", lineHeight: 1.5 }}>{children}</div>
    </div>
  );
}

function KeyRow({ k, desc }: { k: string; desc: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "2px 0" }}>
      <span style={{ color: "#667", fontSize: "0.75rem", fontFamily: "monospace", whiteSpace: "nowrap" }}>{k}</span>
      <span style={{ color: "#99a", fontSize: "0.75rem", textAlign: "right" }}>{desc}</span>
    </div>
  );
}

export default function HelpPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <SidePanel title="How to Play" open={open} onClose={onClose}>
      <Section title="Goal">
        Conquer planets by sending probe swarms. Grow your empire and climb the leaderboard!
      </Section>

      <Section title="Planets">
        Each owned planet produces <b>1 probe per minute</b> up to its capacity.<br />
        Capacity = level x 10 (e.g. level 3 = 30 probes max).<br />
        Over capacity, probes decay faster the more you exceed it: -1/min up to 2x cap, -2/min up to 3x cap, etc.<br />
        Click your own planet to view info or upgrade it. Upgrading costs (next level x 10) probes. Max level is 100.
      </Section>

      <Section title="Attacking">
        Drag from your planet toward a target and release to open a probe slider. Choose how many probes to send.<br />
        Swarms lose <b>1 probe per grid unit</b> traveled — longer distances cost more probes. If a swarm reaches 0 probes en route, it is destroyed.
      </Section>

      <Section title="Capture">
        When your swarm arrives, enemy or neutral probes are subtracted from your swarm. If the planet's count drops below 0, you capture it with the remaining probes.
      </Section>

      <Section title="Controls">
        <KeyRow k="Drag planet" desc="Launch swarm" />
        <KeyRow k="Hold 1-9 + drag" desc="Quick-send 10%-90%" />
        <KeyRow k="Hold 0 + drag" desc="Quick-send 100%" />
        <KeyRow k="Click own planet" desc="Planet info / upgrade" />
        <KeyRow k="WASD / Arrows" desc="Pan camera" />
        <KeyRow k="Scroll / +/-" desc="Zoom in/out" />
        <KeyRow k="Drag empty space" desc="Pan camera" />
      </Section>

      <Section title="Premium Features">
        Subscribe to Premium to unlock powerful automations:<br /><br />
        <b>Attack Automation</b> — Automatically send probes from one of your planets to a target on a repeating schedule. Set it up via the radial menu on your planet.<br /><br />
        <b>Upgrade Automation</b> — Automatically upgrade a planet whenever it has enough probes. Your empire grows while you're away.<br /><br />
        Automations run every 10 seconds. Subscribe from the user menu (top-right).
      </Section>
    </SidePanel>
  );
}
