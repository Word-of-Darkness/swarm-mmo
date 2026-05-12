import SidePanel from "./SidePanel";
import { CYAN } from "./constants";

const DISCORD_URL = "https://discord.gg/82mEuFVGdN";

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
      <div style={{ paddingBottom: 4 }}>
        <a
          href={DISCORD_URL}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "8px 12px",
            background: "#5865F2",
            borderRadius: 6,
            color: "#fff",
            fontSize: "0.8rem",
            fontWeight: 600,
            textDecoration: "none",
          }}
        >
          <svg width="18" height="18" viewBox="0 0 127.14 96.36" fill="none" aria-hidden="true">
            <path
              fill="#fff"
              d="M107.7 8.07A105.15 105.15 0 0 0 81.47 0a72.06 72.06 0 0 0-3.36 6.83 97.68 97.68 0 0 0-29.11 0A72.37 72.37 0 0 0 45.64 0 105.89 105.89 0 0 0 19.39 8.09C2.79 32.65-1.7 56.61.55 80.24A105.73 105.73 0 0 0 32.71 96a77.7 77.7 0 0 0 6.89-11.25 68.42 68.42 0 0 1-10.84-5.18c.91-.66 1.79-1.35 2.64-2.08a75.57 75.57 0 0 0 64.32 0c.85.73 1.73 1.42 2.64 2.08a68.68 68.68 0 0 1-10.86 5.19A77.15 77.15 0 0 0 94.39 96a105.25 105.25 0 0 0 32.19-15.73c2.64-27.36-4.5-51.1-18.88-72.2ZM42.45 65.69c-6.28 0-11.45-5.76-11.45-12.85S36.06 40 42.45 40c6.43 0 11.57 5.81 11.45 12.85 0 7.09-5.14 12.85-11.45 12.85Zm42.24 0c-6.28 0-11.45-5.76-11.45-12.85S78.3 40 84.69 40c6.43 0 11.57 5.81 11.45 12.85 0 7.09-5.12 12.85-11.45 12.85Z"
            />
          </svg>
          Join our Discord
        </a>
      </div>

      <Section title="Goal">
        Conquer planets by sending probe swarms. Own <b>100+ planets</b> and more than <b>50%</b> of total dominance to win the round. Dominance is weighted by planet level (a level 1 planet counts as 1, level 2 as 2, etc.). The world then resets and a new round begins.
      </Section>

      <Section title="Planets">
        Each owned planet produces <b>1 probe per minute</b> up to its capacity.<br />
        Capacity doubles with each level (10, 20, 40, 80, ... up to 5120 at level 10).<br />
        Over capacity, probes decay faster the more you exceed it: -1/min up to 2x cap, -2/min up to 3x cap, etc.<br />
        Click your own planet to view info or upgrade it. Upgrading costs the next level's capacity in probes. Max level is 10.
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
        Send your swarm into hibernation from the account panel. While hibernating:
        <ul style={{ margin: "8px 0", paddingLeft: 20 }}>
          <li>You cannot attack or upgrade</li>
          <li>All automations are paused</li>
          <li>Planets stop producing probes</li>
          <li>Your planets are shielded from incoming attacks</li>
        </ul>
        Hibernation drains from a 12-hour energy pool. Energy recharges 1:1 while you are active. You need at least 6 hours of energy to enter, and must wait 6 hours between toggles. Hibernation ends automatically when energy runs out.
      </Section>
    </SidePanel>
  );
}
