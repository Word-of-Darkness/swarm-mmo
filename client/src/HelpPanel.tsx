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
        Conquer planets by sending probe swarms. Own <b>100+ planets</b> and more than <b>50%</b> of all planets held by active players to win the round. The world then resets and a new round begins.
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
        When your swarm arrives, enemy or neutral probes are subtracted from your swarm. If the planet's count drops below 0, you capture it with the remaining probes.<br />
        Sending probes to your own planet or an allied planet reinforces it instead.
      </Section>

      <Section title="Alliances">
        Request an alliance with another player from the player panel. If they accept, you become allies — your swarms reinforce each other's planets instead of attacking them.
      </Section>

      <Section title="Controls">
        <KeyRow k="Drag planet" desc="Launch swarm" />
        <KeyRow k="Hold 1-9 + drag" desc="Quick-send 10%-90%" />
        <KeyRow k="Hold 0 + drag" desc="Quick-send 100%" />
        <KeyRow k="Hold SPACE + drag" desc="Set attack automation" />
        <KeyRow k="Click own planet" desc="Planet menu (upgrade/auto)" />
        <KeyRow k="WASD / Arrows" desc="Pan camera" />
        <KeyRow k="Scroll / +/-" desc="Zoom in/out" />
        <KeyRow k="Drag empty space" desc="Pan camera" />
        <KeyRow k="Edge of screen" desc="Pan while dragging swarm" />
      </Section>

      <Section title="Premium Features">
        Subscribe to Premium to unlock powerful automations:<br /><br />
        <b>Attack Automation</b> — Automatically send probes from one of your planets to a target whenever the source planet reaches capacity. Set it up by holding A while dragging, or via the radial menu.<br /><br />
        <b>Upgrade Automation</b> — Automatically upgrade a planet whenever it has enough probes. Your empire grows while you're away.<br /><br />
      </Section>

      <Section title="Hibernation">
        Send your swarm into hibernation from the account panel. While hibernating:<br /><br />
        - You cannot attack or upgrade<br />
        - All automations are paused<br />
        - Planets stop producing probes<br />
        - Your planets are shielded from incoming attacks<br /><br />
        Hibernation drains from a 12-hour energy pool. Energy recharges 1:1 while you are active. You need at least 6 hours of energy to enter, and must wait 6 hours between toggles. Hibernation ends automatically when energy runs out.
      </Section>
    </SidePanel>
  );
}
