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
        Control suns to win. To take the round you need <b>50 or more suns</b> and over <b>50% sun dominance</b>, which is your suns divided by the suns of all verified players. Clan members pool their suns and win together, but a solo player can win alone too. Guests and unverified players don't count on either side. Once someone wins, the world resets and a fresh round begins.<br />
        Winning pays out <b>10,000 energy</b> as a prize. A solo winner takes it all; in a clan win every member gets the full 10,000. Energy carries over into the next round, so a win gives you a head start on tech upgrades.
      </Section>

      <Section title="Planets">
        Each planet you own makes <b>1 probe per minute</b> until it hits its capacity.<br />
        Capacity doubles every level: 10, 20, 40, 80, and so on up to 5120 at level 10.<br />
        Production stops at capacity, but probes that arrive on a swarm can <b>stack above</b> it and they stay there — nothing decays, so holding a stockpile is safe.<br />
        Click one of your planets to check its info or upgrade it. An upgrade costs probes equal to the planet's current max capacity. The max level is 10.
      </Section>

      <Section title="Attacking">
        Drag from your planet to a target, then release to pick how many probes to send. Every probe arrives — there is <b>no loss in transit</b>, and any target is reachable. While dragging, the cursor shows the <b>travel time</b>.<br />
        The cost of distance is <b>speed</b>, and speed depends on <b>where the swarm launches from</b> — not how big it is. Swarms from the galaxy rim move fast (up to <b>4×</b> the base speed), while swarms from the dense core crawl (down to <b>¼×</b>), scaling linearly with distance from the center. The baseline of <b>1 grid unit per minute</b> sits halfway out. So rim worlds strike quickly while core fleets are slow, giving defenders time to react.
      </Section>

      <Section title="Capture">
        When your swarm reaches an enemy or neutral planet, its probes fight the defenders. Have more probes left at the end and the planet is yours.<br />
        Probes sent to your own planets or an ally's reinforce them instead.
      </Section>

      <Section title="Multi-Select">
        You can command several of your planets at once.<br />
        <b>Building a selection:</b> Click one of your planets and pick the <b>◯ Select</b> action to add it; repeat on more planets to keep adding. You can also <b>Ctrl-drag</b> (or Cmd-drag) a box over the map to select every planet you own inside it. The top-center readout shows how many are selected, and the <b>✕</b> there clears it. Clicking empty space clears it too.<br />
        <b>Acting on the selection:</b> Click an enemy or neutral planet to attack it from <b>all</b> selected planets at once — the percentage you pick is sent from each one. Open the planet menu to <b>upgrade</b> the whole group (the cost shown is the total probes for one upgrade of every selected planet, and each planet that can afford it upgrades) or toggle <b>upgrade automation</b> for all of them.<br />
        Suns work the same way with their own selection (discharge or surge fires from every selected sun). Planets and suns can't be selected at the same time.
      </Section>

      <Section title="Clans">
        Start a clan from the clan panel, or accept an invite from another player. Clan members count as allies, so swarms sent to their planets reinforce them rather than attack. The clan leader handles invites and can kick members.
      </Section>

      <Section title="Suns">
        Suns are special objectives marked with a dashed circle for their radius.<br />
        <b>Claiming:</b> A sun goes to whoever (you or your clan) controls more than half of its radius. Control adds up the <b>planet levels</b> each side owns nearby together with the sun's stored <b>super-probes</b>, which always count for the current owner. A neutral sun falls to whoever holds more than half of the surrounding planet levels. To take an owned sun you have to out-weigh everyone else's planet levels and its super-probes on top. Sun swarms grind those super-probes down so a takeover gets easier, while reinforcing a sun with super-probes makes it harder to lose. If nobody is over half, the current owner keeps it.<br />
        <b>Super-probes:</b> Each owned sun makes <b>1 super-probe per minute</b> up to a capacity. That capacity is the sum of the planet levels your clan holds inside the sun's radius.<br />
        <b>Sun swarms:</b> You can send super-probes from one sun to another. They behave like normal swarms: all probes arrive (no loss), bigger swarms travel slower, and they fight on arrival. Drag from a sun you own to another sun to launch.<br />
        <b>Solar Discharge:</b> Click a sun you own and pick the <b>Discharge</b> action to spend <b>100 super-probes</b> and halve the probes of every enemy planet inside the sun's radius at once. Those planets keep their owner. Allied and neutral planets are left alone.<br />
        <b>Solar Surge:</b> Click a sun you own and pick the <b>Surge</b> action to spend <b>100 super-probes</b> and double the probes of every friendly planet inside the sun's radius at once, both yours and your allies'. Enemy and neutral planets are left alone.
      </Section>

      <Section title="The Void">
        To make sure every round ends, an endgame called the <b>void</b> kicks in once the world is <b>5 days old</b>.<br />
        A red dashed circle appears, centered on a random owned sun, and is previewed for <b>3 hours</b> before it snaps shut. When it snaps, everything <b>outside</b> the circle is wiped: your planets and suns out there go neutral and lose all their probes (planets keep their level as ordinary neutral planets).<br />
        After the first snap you can no longer attack into the dead zone outside the circle. The circle then keeps shrinking — <b>40 grid units smaller every 3 hours</b>, re-centering on a surviving sun each time — until it closes to a single point.<br />
        The countdown at the bottom of the screen shows when the void begins, and then when the next shrink happens. You win if a snap leaves you (or your clan) as the only side still inside the circle, or if it pushes you over the normal sun-dominance win. While the void is active, eliminated players can't respawn.
      </Section>

      <Section title="Energy">
        Energy is your personal research currency, and suns are the only source.<br />
        Every sun you own adds <b>1 energy per minute</b> to your balance, shown in the player panel.<br />
        Energy stays with you and is never shared inside a clan, so each player spends their own. The more suns you hold, the faster it builds up.
      </Section>

      <Section title="Tech Upgrades">
        Spend energy in the player panel on three upgrades, each going up to <b>level 100</b>. Every level adds <b>+1%</b>, so level 100 gives you +100%.<br />
        Upgrades only help your planets that sit near a friendly sun. Planets far from any of your suns get no bonus.<br />
        <b>Velocity:</b> Swarms launched from boosted planets travel faster.<br />
        <b>Construction:</b> Boosted planets produce probes faster.<br />
        <b>Capacity:</b> Boosted planets hold more probes.<br />
        Each level costs <b>100 × the next level</b> in energy, so 100 for level 1, 200 for level 2, 300 for level 3, and so on.
      </Section>

      <Section title="Controls">
        <KeyRow k="Drag planet" desc="Launch swarm" />
        <KeyRow k="Hold 1-9 + drag" desc="Quick-send 10%-90%" />
        <KeyRow k="Hold 0 + drag" desc="Quick-send 100%" />
        <KeyRow k="Hold SPACE + drag" desc="Set attack automation" />
        <KeyRow k="Click own planet" desc="Planet menu (upgrade/auto/select)" />
        <KeyRow k="◯ Select in menu" desc="Add planet/sun to selection" />
        <KeyRow k="Ctrl / Cmd + drag" desc="Box-select your planets" />
        <KeyRow k="Drag sun" desc="Launch sun swarm" />
        <KeyRow k="Click own sun" desc="Sun menu (discharge / surge)" />
        <KeyRow k="WASD / Arrows" desc="Pan camera" />
        <KeyRow k="Scroll / +/-" desc="Zoom in/out" />
        <KeyRow k="Drag empty space" desc="Pan camera" />
        <KeyRow k="Edge of screen" desc="Pan while dragging swarm" />
      </Section>

      <Section title="Automation">
        <b>Attack Automation:</b> One of your planets keeps sending probes to a target every time it fills to capacity. Set it up by holding SPACE while dragging, or from the radial menu.<br /><br />
        <b>Sun Attack Automation:</b> The same idea for suns. A source sun sends its super-probes to another sun whenever it reaches capacity.<br /><br />
        <b>Upgrade Automation:</b> A planet upgrades itself as soon as it has enough probes, so your empire keeps growing while you're away.
      </Section>

      <Section title="Premium Features">
        Premium players help cover the server costs and unlock the following:<br />
        <b>Strategic Map:</b> When zoomed out, it recolors entities by relation (blue for you, green for allies, red for enemies), draws attack lines, and blinks any planet or sun that is under attack so threats are easy to spot.<br />
        <b>Logistics Map:</b> When zoomed out, it draws your supply lines and blinks your planets that are missing automations, which helps you find gaps in your coverage.<br />
        <b>Cosmetic Animations:</b> Pick an entity animation in the user panel to give your planets, suns, and swarms a look that everyone can see.<br /><br />
        Switch between the Default, Strategic, and Logistics maps with the toggle in the bottom-left corner while zoomed out.
      </Section>
    </SidePanel>
  );
}
