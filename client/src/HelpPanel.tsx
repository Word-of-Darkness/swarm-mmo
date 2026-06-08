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
        Control suns to win. You win a round when you have <b>50+ suns</b> and more than <b>50% sun dominance</b> (your suns divided by all verified players' suns). If you are in a clan, all members' suns are combined and the whole clan wins together; solo players can win on their own. Guest and unverified players are not counted on either side. After a win, the world resets and a new round starts.
      </Section>

      <Section title="Planets">
        Each planet you own makes <b>1 probe per minute</b> until it reaches its capacity.<br />
        Capacity doubles per level: 10, 20, 40, 80, ... up to 5120 at level 10.<br />
        If probes go over capacity, they slowly decay. The more over capacity, the faster they decay.<br />
        Click your own planet to see its info or upgrade it. Upgrading costs probes equal to the next level's capacity. Max level is 10.
      </Section>

      <Section title="Attacking">
        Drag from your planet to a target, then release to choose how many probes to send.<br />
        Swarms lose <b>1 probe per grid unit</b> traveled. Longer distance means more probes lost on the way. If a swarm runs out of probes before arriving, it is destroyed.
      </Section>

      <Section title="Capture">
        When your swarm arrives at an enemy or neutral planet, its probes fight the defenders. If you have more probes left, you capture the planet.<br />
        Sending probes to your own or an ally's planet reinforces it instead.
      </Section>

      <Section title="Clans">
        Create a clan from the clan panel, or accept an invite from another player. Clan members are allies: swarms sent to ally planets reinforce them instead of attacking. The clan leader can invite and kick members.
      </Section>

      <Section title="Suns">
        Suns are special objectives shown with a dashed circle (radius).<br />
        <b>Claiming:</b> A sun goes to whoever (you or your clan) controls more than half of its radius. Control counts the <b>planet levels</b> each side owns nearby, plus the sun's stored <b>super-probes</b>, which count for its current owner. So a neutral sun falls to whoever holds more than half of the surrounding planet levels; to take an owned sun you must out-weigh everyone else's planet levels <i>plus</i> its super-probes. Sun swarms wear those super-probes down (making a planet takeover easier), and reinforcing a sun with super-probes makes it harder to lose. If nobody is over half, the current owner keeps the sun.<br />
        <b>Super-probes:</b> Each owned sun produces <b>1 super-probe per minute</b> up to a capacity. Capacity equals the sum of planet levels your clan has inside the sun's radius.<br />
        <b>Sun swarms:</b> You can send super-probes from one sun to another. They work like normal swarms (lose probes over distance, fight on arrival). Drag from a sun you own to another sun to launch.<br />
        <b>Solar Discharge:</b> Click a sun you own and choose the <b>⚡</b> action to spend <b>100 super-probes</b> and halve the probes of every enemy planet inside the sun's radius at once. The planets keep their owner. Allied and neutral planets are unaffected.<br />
        <b>Solar Surge:</b> Click a sun you own and choose the <b>✦</b> action to spend <b>100 super-probes</b> and double the probes of every friendly planet — your own and your allies' — inside the sun's radius at once. Enemy and neutral planets are unaffected.
      </Section>

      <Section title="Energy">
        Energy is your personal research currency, earned only from suns.<br />
        Each sun you own produces <b>1 energy per minute</b> (one per sun, every minute it is yours) and adds it to your personal balance, shown in the player panel.<br />
        Energy is not shared with your clan — every player spends their own. The more suns you hold, the faster your energy grows.
      </Section>

      <Section title="Tech Upgrades">
        Spend energy in the player panel on three upgrades, each up to <b>level 100</b>. Every level adds <b>+1%</b> (so level 100 = +100%).<br />
        Upgrades only boost your planets that sit near a friendly sun — planets far from any of your suns get no bonus.<br />
        <b>Velocity:</b> Swarms launched from boosted planets travel faster.<br />
        <b>Construction:</b> Boosted planets produce probes faster.<br />
        <b>Capacity:</b> Boosted planets hold more probes.<br />
        Each level costs <b>100 × the next level</b> in energy: 100 for level 1, 200 for level 2, 300 for level 3, and so on.
      </Section>

      <Section title="Controls">
        <KeyRow k="Drag planet" desc="Launch swarm" />
        <KeyRow k="Hold 1-9 + drag" desc="Quick-send 10%-90%" />
        <KeyRow k="Hold 0 + drag" desc="Quick-send 100%" />
        <KeyRow k="Hold SPACE + drag" desc="Set attack automation" />
        <KeyRow k="Click own planet" desc="Planet menu (upgrade/auto)" />
        <KeyRow k="Drag sun" desc="Launch sun swarm" />
        <KeyRow k="Click own sun" desc="Sun menu (⚡ discharge / ✦ surge)" />
        <KeyRow k="WASD / Arrows" desc="Pan camera" />
        <KeyRow k="Scroll / +/-" desc="Zoom in/out" />
        <KeyRow k="Drag empty space" desc="Pan camera" />
        <KeyRow k="Edge of screen" desc="Pan while dragging swarm" />
      </Section>

      <Section title="Automation">
        <b>Attack Automation:</b> Probes are sent automatically from one of your planets to a target whenever the source reaches capacity. Set it by holding SPACE while dragging, or use the radial menu.<br /><br />
        <b>Sun Attack Automation:</b> Same as above but for suns. Super-probes are sent automatically from one sun to another when the source sun reaches capacity.<br /><br />
        <b>Upgrade Automation:</b> A planet upgrades itself automatically when it has enough probes. Your empire keeps growing while you are away.
      </Section>

      <Section title="Premium Features">
        Premium players help cover the server costs and unlock:<br />
        <b>Strategic Map:</b> When zoomed out, recolors entities by relation (blue = you, green = ally, red = enemy), draws attack lines, and blinks any planet or sun under hostile attack so you can react to incoming threats at a glance.<br />
        <b>Logistics Map:</b> When zoomed out, draws your supply lines and blinks your planets that are missing automations, so you can spot gaps in your empire's coverage.<br />
        <b>Cosmetic Animations:</b> Pick an entity animation in the user panel to give your planets, suns, and swarms a unique look that everyone can see.<br /><br />
        Switch between the Default, Strategic, and Logistics maps using the toggle in the bottom-left corner while zoomed out.
      </Section>
    </SidePanel>
  );
}
