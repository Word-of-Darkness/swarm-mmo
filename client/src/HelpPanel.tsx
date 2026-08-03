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
        Every galaxy has a <b>black hole</b> at its core, and that is the win objective. Capture it and stockpile <b>megaprobes</b> there. Once you (or your clan) hold <b>10,000 megaprobes</b> in a black hole you own, you can <b>collapse</b> it to win that galaxy. The <b>Black Holes</b> section below covers how to build up and attack one.<br />
        Collapsing wipes the entire galaxy, including its planets, suns and everyone based there, and those players respawn in another galaxy. Galaxies don't reset on a timer. New ones spawn as the existing ones fill up, and a collapsed one frees its space.<br />
        Winning pays out <b>10,000 energy</b> as a prize. A solo winner takes it all, and in a clan win every member gets the full 10,000. Energy stays with you across the respawn, so a win gives you a head start on tech upgrades.
      </Section>

      <Section title="Planets">
        Each planet you own makes probes every minute, and higher levels make more. A <b>level-1</b> planet makes 1 per minute, a <b>level-10</b> planet makes 10. Higher levels also make the planet bigger.<br />
        There is <b>no capacity</b>. Probe counts grow without bound and nothing decays, so holding a big stockpile is safe.<br />
        Click one of your planets to check its info or upgrade it. An upgrade costs <b>100 × level² probes</b>: 100 to reach level 2, 400 for level 3, 900 for level 4, and so on. The max level is 10.
      </Section>

      <Section title="Attacking">
        Drag from your planet to a target, then release to pick how many probes to send. Every probe arrives, so there is <b>no loss in transit</b>, and any target is reachable. While dragging, the cursor shows the <b>travel time</b>.<br />
        The cost of distance is <b>speed</b>, and speed depends on <b>where the swarm launches from</b>, not on how big it is. Swarms launched near a galaxy's rim move fast, up to <b>4×</b> the base speed, while swarms from deep in that galaxy's core crawl at as little as <b>¼×</b>, scaling with distance from the galaxy center. Rim fleets strike quickly and core fleets are slow, which gives defenders time to react.
      </Section>

      <Section title="Capture">
        When your swarm reaches an enemy or neutral planet, its probes fight the defenders. Have more probes left at the end and the planet is yours.<br />
        Probes sent to your own planets or an ally's reinforce them instead.
      </Section>

      <Section title="Multi-Select">
        You can command several of your planets at once.<br />
        <b>Building a selection:</b> Click one of your planets and pick the <b>◯ Select</b> action to add it, then repeat on more planets to keep adding. You can also <b>Ctrl-drag</b> (or Cmd-drag) a box over the map to select every planet you own inside it. The top-center readout shows how many are selected, and the <b>✕</b> there clears it. Clicking empty space clears it too.<br />
        <b>Acting on the selection:</b> Click an enemy or neutral planet, or a sun, to attack it from <b>all</b> selected planets at once. The percentage you pick is sent from each one, and holding SPACE instead sets <b>attack automation</b> for the whole group. Upgrades and upgrade automation are <b>per-planet</b>, so open a single planet's menu for those.<br />
        Suns work the same way with their own selection: send super-probes from every selected sun to another sun, or set <b>sun attack automation</b> for all of them. Planets and suns can't be selected at the same time.
      </Section>

      <Section title="Clans">
        Start a clan from the clan panel, or accept an invite from another player. Clan members count as allies, so swarms sent to their planets reinforce them rather than attack. The clan leader handles invites and can kick members.
      </Section>

      <Section title="Suns">
        Suns are special objectives marked with a dashed circle for their radius.<br />
        <b>Taking a sun:</b> Suns are captured with <b>super-probes</b>. Drag from one of your planets to a sun and choose how many probes to send. On arrival every <b>100 probes becomes 1 super-probe</b> and any leftover is lost, so an attack needs at least 100 probes. The super-probes fight the sun's defenders. Finish with more than the defender and the sun is yours, along with its energy income.<br />
        <b>Defending:</b> A sun's super-probes come <b>only from combat</b>, since suns don't produce any on their own. Reinforce a sun you own by sending it more super-probes. Every attack wears its garrison down, so a contested sun changes hands through repeated assaults.<br />
        <b>Sun swarms:</b> You can also relay super-probes from one sun you own to another. They behave like normal swarms: all probes arrive (no loss), bigger swarms travel slower, and they fight on arrival. Drag from a sun you own to another sun to launch.
      </Section>

      <Section title="Black Holes">
        At the center of every galaxy sits a <b>black hole</b>, the top-tier objective. It stays visible even when zoomed out, holds a garrison of <b>megaprobes</b> and starts out neutral.<br />
        <b>Attacking:</b> Drag from one of your <b>suns</b> to a black hole to send super-probes. On arrival every <b>100 super-probes becomes 1 megaprobe</b> and any leftover is lost, so an attack needs at least 100 super-probes. The megaprobes fight the black hole's garrison just like a sun fight. Finish with more than the defender and the black hole is yours. You can attack a black hole in any galaxy, including from another one.<br />
        <b>Collapsing (the win):</b> Once you own a black hole and have built its garrison up to <b>10,000 megaprobes</b>, click it and choose <b>Collapse</b> to win the galaxy. Reinforce a black hole you own by sending it more super-probes. Every enemy attack wears its garrison down.
      </Section>

      <Section title="Energy">
        Energy is your personal research currency, and suns are the only source.<br />
        Every sun you own adds <b>1 energy per minute</b> to your balance, shown in the <b>Tech</b> panel.<br />
        Energy stays with you and is never shared inside a clan, so each player spends their own. The more suns you hold, the faster it builds up.
      </Section>

      <Section title="Tech Upgrades">
        Spend energy in the <b>Tech</b> panel on five upgrades, each going up to <b>level 100</b>.<br />
        Upgrades only help planets/swarms in the radius of a sun owned by you or a clan ally. Anything outside a friendly sun's radius gets no bonus.<br />
        <b>Velocity (+1%/lvl):</b> Swarms launched from boosted planets travel faster.<br />
        <b>Construction (+0.5%/lvl):</b> Boosted planets produce probes faster.<br />
        <b>Defense (+1%/lvl):</b> When a boosted planet is attacked, its garrison counts for more.<br />
        <b>Toughness (0.5%/lvl):</b> When a boosted planet holds off an attack, that share of the probes it would have lost survive.<br />
        <b>Conversion (0.5%/lvl):</b> Super-probes cost that much less to convert when the swarm launched from near a friendly sun.<br />
        Each level costs <b>100 × the next level</b> in energy, so 100 for level 1, 200 for level 2, 300 for level 3, and so on.
      </Section>

      <Section title="Controls">
        <KeyRow k="Drag planet" desc="Launch swarm" />
        <KeyRow k="Drag planet → sun" desc="Attack sun (100 probes = 1 super-probe)" />
        <KeyRow k="Hold 1-9 + drag" desc="Quick-send 10%-90%" />
        <KeyRow k="Hold 0 + drag" desc="Quick-send 100%" />
        <KeyRow k="Hold SPACE + drag" desc="Set attack automation" />
        <KeyRow k="Click own planet" desc="Planet menu (upgrade/auto/select)" />
        <KeyRow k="◯ Select in menu" desc="Add planet/sun to selection" />
        <KeyRow k="Ctrl / Cmd + drag" desc="Box-select your planets" />
        <KeyRow k="Drag sun" desc="Launch sun swarm" />
        <KeyRow k="Drag sun → black hole" desc="Attack black hole (100 super-probes = 1 megaprobe)" />
        <KeyRow k="Click own sun" desc="Sun menu (select)" />
        <KeyRow k="Click own black hole" desc="Black hole menu (collapse at 10,000 megaprobes)" />
        <KeyRow k="WASD / Arrows" desc="Pan camera" />
        <KeyRow k="Scroll / +/-" desc="Zoom in/out" />
        <KeyRow k="Drag empty space" desc="Pan camera" />
        <KeyRow k="Edge of screen" desc="Pan while dragging swarm" />
      </Section>

      <Section title="Automation">
        <b>Attack Automation:</b> One of your planets keeps sending its whole stockpile to a target whenever it builds up to a threshold you choose. The range is <b>100 to 10,000 probes</b> for both <b>planet</b> and <b>sun</b> targets, since probes sent at a sun convert to super-probes on arrival. Set it up by holding SPACE while dragging, or from the radial menu: toggle <b>Auto</b>, then drag the dial to pick the threshold and release.<br /><br />
        <b>Sun Attack Automation:</b> The same idea for suns. A source sun forwards its super-probes to another <b>sun</b> as soon as it has any, which is handy for relaying reinforcements toward the front. Pointed at a <b>black hole</b> instead, it fires once it reaches a threshold you pick (<b>100 to 10,000 super-probes</b>), which then convert to megaprobes on arrival.<br /><br />
        <b>Upgrade Automation:</b> A planet upgrades itself as soon as it has enough probes, so your empire keeps growing while you're away.
      </Section>

      <Section title="Maps">
        <b>Strategic Map:</b> When zoomed out, it recolors entities by relation (blue for you, green for allies, red for enemies), draws attack lines, and blinks any planet or sun that is under attack so threats are easy to spot.<br />
        <b>Logistics Map:</b> When zoomed out, it draws your supply lines and blinks your planets that are missing automations, which helps you find gaps in your coverage.<br /><br />
        Switch between the Default, Strategic, and Logistics maps with the toggle in the bottom-left corner while zoomed out. All three are free.
      </Section>

      <Section title="Credits &amp; Cosmetics">
        <b>Credits</b> are a premium currency bought in the Customize panel (the palette icon). Spend them on:<br />
        <b>Skins:</b> animated looks for your planets, suns, and swarms that everyone can see. Preview them live before buying, then equip.<br />
        <b>Color:</b> recolor your empire (50 credits per change).<br />
        <b>Reset upgrades:</b> from the Tech panel, refund all energy spent on tech upgrades and reset them to level 0 (500 credits).
      </Section>
    </SidePanel>
  );
}
