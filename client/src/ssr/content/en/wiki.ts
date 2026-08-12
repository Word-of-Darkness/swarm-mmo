// The English wiki. Content is ported from the former in-game Help panel and expanded
// for search.
//
// Bodies are trusted, hand-authored HTML (intentional <b>/<table>) and are injected raw by
// the page component. Everything else on a page - nav label, title, description, heading,
// lead - is rendered as text and escaped, so those fields carry plain "&", not "&amp;".
//
// JSX-free on purpose: the Playwright specs import this module, and they are transpiled by
// Playwright's own toolchain, which does not know about the Preact JSX runtime.
import { PLAY_PATH } from "../../site.js";
import type { Balance } from "../numbers.js";
import type { WikiPage } from "../../types.js";

const SUFFIX = " — Swarm MMO Wiki";

// ── Sub-pages ─────────────────────────────────────────────────────────────────

export function wikiPages(b: Balance): WikiPage[] {
  return [
  {
    page: "getting-started",
    slug: "getting-started",
    nav: "Getting Started",
    title: "Getting Started" + SUFFIX,
    description:
      "Learn how to play Swarm MMO: spawn a home system, take neutral planets, and work toward collapsing a galaxy's black hole to win.",
    heading: "Getting Started",
    lead: "A short overview of the game for new players.",
    body: `
<p>Press <a href="${PLAY_PATH}">Play</a> and you spawn with a single home planet surrounded by neutral planets. Every planet you own produces probes over time, and probes are what you use to take more planets.</p>
<h2>Your first moves</h2>
<ol>
<li><b>Take the neutrals.</b> Drag from your home planet to a nearby neutral one and send probes. Every planet you take adds to your production, so expand early.</li>
<li><b>Watch your borders.</b> Other players spawn near you. Planets changing colour around you mean someone is expanding in your direction.</li>
<li><b>Upgrade.</b> Higher-level planets produce more probes. Save up and upgrade the planets you intend to hold.</li>
</ol>
<h2>Quests</h2>
<p>Three one-off quests sit in the bottom-left corner of the screen and cover the same first moves. Each pays <b>${b.questReward} credits</b> once, and the panel disappears when all three are done.</p>
<ol>
<li><b>Conquer a planet.</b> Own a second planet alongside your home planet.</li>
<li><b>Upgrade a planet.</b> Take any planet to level 2.</li>
<li><b>Conquer a sun.</b> Send at least 100 probes at a sun; every 100 becomes 1 super-probe on arrival (see <a href="/wiki/suns">Suns</a>).</li>
</ol>
<p>Progress is tracked on the server, so it survives a reload and is not affected by where the camera is. Credits earned this way work on a guest account; spending them needs a verified email (see <a href="/wiki/cosmetics">Credits &amp; Cosmetics</a>).</p>
<h2>How you win</h2>
<p>Every galaxy has a <b>black hole</b> at its core. Once every sun in the galaxy is held by you or your clan, you can capture that black hole, stockpile <b>${b.collapseThreshold} megaprobes</b> there and <b>collapse</b> it. A collapse destroys the whole galaxy, including your own holdings, and permanently raises the energy that every sun you own produces (see <a href="/wiki/prestige">Prestige</a>). See <a href="/wiki/black-holes">Black Holes</a> for the full path.</p>`,
    related: ["planets", "attacking", "black-holes", "prestige", "cosmetics"],
  },
  {
    page: "planets",
    slug: "planets",
    nav: "Planets",
    title: "Planets, Production & Upgrades" + SUFFIX,
    description:
      "How planets work in Swarm MMO: probe production per minute, planet levels, upgrade costs, and why there is no capacity cap.",
    heading: "Planets",
    body: `
<p>Each planet you own produces probes every minute, and higher levels produce more: a <b>level-1</b> planet produces 1 per minute, a <b>level-10</b> planet 10. The one body that never produces is a <a href="/wiki/meteorites">meteorite</a>, which for the same reason cannot be upgraded.</p>
<p>A planet carries two numbers in its owner's colour: the probes sitting on it, and its level in smaller type underneath. Planets are all drawn at the same size, so the level is marked around the rim as well: ${b.maxPlanetLevel} tick slots just inside the outline, filling clockwise from the top, one lit in the owner's colour per level and the rest short and dim. Zooming out drops the gauge first, then both numbers once planets are drawn as squares.</p>
<h2>No capacity</h2>
<p>There is <b>no capacity limit</b>. Probe counts grow without bound and nothing decays, so a planet can sit on a large stockpile indefinitely.</p>
<h2>Upgrading</h2>
<p>Click one of your planets to check its info or upgrade it. An upgrade costs <b>100 &times; level&sup2; probes</b>: ${b.upgradeToLevel2} to reach level 2, ${b.upgradeToLevel3} for level 3, ${b.upgradeToLevel4} for level 4, and so on, up to a maximum of level ${b.maxPlanetLevel}. You can also automate upgrades so a planet levels itself up as soon as it can afford to (see <a href="/wiki/automation">Automation</a>). A <a href="/wiki/meteorites">meteorite</a> is the one planet whose menu offers neither.</p>`,
    related: ["getting-started", "attacking", "meteorites", "automation", "notifications"],
  },
  {
    page: "meteorites",
    slug: "meteorites",
    nav: "Meteorites",
    // Plain "&": these fields are rendered as JSX children and escaped once. The entity
    // that used to be here was escaped again and showed up as literal "&amp;" in the tab.
    title: "Meteorites & Free Credits" + SUFFIX,
    description:
      "Meteorites are temporary planets in Swarm MMO. Hold one for the hour it lasts and it pays 1 credit, one of four ways to earn credits without buying them.",
    heading: "Meteorites",
    lead: "Temporary planets that pay a credit to whoever holds them at the end.",
    body: `
<p>A meteorite lands on an empty tile in every galaxy every <b>${b.meteoriteSpawnMinutes} minutes</b> and lasts <b>1 hour</b>. It is marked in amber on the map, with a ring that empties as its hour runs down and the time remaining written underneath. The marker survives every zoom level except the furthest, which draws nothing but a disk per galaxy.</p>
<h2>Taking one</h2>
<p>A meteorite is an ordinary <b>level-1</b> planet in most other respects. It starts neutral, can be reinforced and attacked, and changes hands the same way any other planet does (see <a href="/wiki/attacking">Attacking &amp; Capture</a>). It produces <b>no probes</b>: its garrison changes only when swarms arrive or leave, and whatever sits on it when the hour is up disappears with it.</p>
<p>A meteorite <b>cannot be upgraded</b>, and stays at level 1 for its hour. It produces nothing at any level, so the probes an upgrade costs would buy nothing and then vanish with the body. The radial menu drops its Upgrade and Auto buttons for a meteorite, leaving Close and Select, and the <a href="/wiki/command-center">Command Center</a>'s upgrade actions count one as a no-op.</p>
<p>An <a href="/wiki/automation">attack automation</a> cannot target a meteorite either. It is gone within the hour, so an automation pointed at one would spend most of its life aiming at a planet that no longer exists. The radial menu greys out its Auto control for a meteorite, and the Command Center refuses an automation pointed at one. Take a meteorite by hand.</p>
<p>Its garrison depends on where it lands. Meteorites in the outer half of a galaxy hold <b>1 to 5 probes</b> and can be taken with a single small swarm. Closer to the core the garrison climbs, up to <b>200 to 1,000 probes</b> at the centre. Meteorites land anywhere in the disk, so most of them are the cheap kind.</p>
<h2>The payout</h2>
<p>When the hour is up, whoever owns the meteorite is paid <b>1 credit</b> and the planet disappears. A meteorite nobody took, or one that was lost back to neutral, pays nothing. Any swarms still in flight toward it are lost with it, and it never counts toward your planet total on the leaderboard.</p>
<p>Meteorites are the steady way to get credits without buying them, and they work on a guest account. The other three free sources are rarer: the three <a href="/wiki/getting-started">quests</a> pay ${b.questReward} credits each once, an invited player who reaches ${b.referralQualifyEnergy} total energy pays ${b.referralReward}, and collapsing a <a href="/wiki/black-holes">black hole</a> pays ${b.collapseReward} (see <a href="/wiki/cosmetics">Credits &amp; Cosmetics</a>). Spending credits still needs a verified email, and credits you earn as a guest follow you into the account you sign into.</p>`,
    related: ["planets", "attacking", "cosmetics"],
  },
  {
    page: "attacking",
    slug: "attacking",
    nav: "Attacking & Capture",
    title: "Attacking, Capture & Swarm Speed" + SUFFIX,
    description:
      "Combat in Swarm MMO: launch swarms, capture enemy and neutral planets, and use launch position to control swarm speed.",
    heading: "Attacking & Capture",
    body: `
<p>Drag from your planet to a target, then release to pick how many probes to send. Within your galaxy every probe arrives, so there is <b>no loss in transit</b>, and any target is reachable. While dragging, the cursor shows the <b>travel time</b>.</p>
<p>Targeting a body in <b>another galaxy</b> is the exception: part of the swarm is destroyed crossing the border. How much depends on the <b>target</b> galaxy and on nothing else. The toll falls as that galaxy gets claimed, from everything at one nobody owns a planet in to nothing at one that is fully owned.</p>
<table>
<thead><tr><th>Planets claimed in the target galaxy</th><th>Swarm lost at the border</th></tr></thead>
<tbody>
${b.borderToll.map((row) => `<tr><td>${row.owned}%</td><td>${row.loss}%</td></tr>`).join("\n")}
</tbody>
</table>
<p>The toll applies to probes, super-probes and megaprobes alike, and to automations every time they fire. It is kept up to date as planets change hands, and the attack dial shows the current figure before you send.</p>
<p>A galaxy nobody has claimed a planet in is <b>unreachable</b>: every launch into it is refused, whatever you send. Those are the galaxies new players spawn into. You reach them by spawning, not by invading.</p>
<p>The border is taken before the arrival conversion, so the two compound and every floor rises with the toll. At the ${b.crossGalaxyAnchorLossPct}% a half-claimed galaxy charges, one super-probe costs <b>${b.superProbeCostAtAnchor} probes</b> and one megaprobe <b>${b.megaProbeCostAtAnchor} super-probes</b>. Smaller launches are refused rather than accepted and lost, and an automation that converts on arrival cannot be set below the same figure.</p>
<p>Above the floor a send is <b>trimmed to what converts</b>. Probes past the last whole super-probe, or past the last one the toll leaves standing, would be debited and destroyed on arrival, so they stay at the source instead: 543 probes sent at a sun in your galaxy leave as 500 and the planet keeps 43. An <a href="/wiki/automation">automation</a> is trimmed the same way, and what it holds back counts toward its next firing.</p>
<p>A launch that stays in tier has a floor too, because a fraction of nine probes rounds to nothing. Sending probes at a planet in another galaxy, or super-probes at another galaxy's sun, needs whatever leaves one unit standing: <b>10</b> at ${b.crossGalaxyAnchorLossPct}%, ${b.thresholdMin} at 99%. Below that the launch is refused. A planet-to-planet automation keeps its usual ${b.thresholdMin} floor, which clears every toll a border can charge.</p>
<h2>Speed depends on where you launch</h2>
<p>Swarm speed depends on <b>where the swarm launches from</b>, not on how many probes it carries. Swarms launched near a galaxy's rim move at up to <b>4&times;</b> the base speed, while swarms from deep in the core move at as little as <b>&frac14;&times;</b>, scaling with distance from the galaxy center. A slow swarm gives the defender more time to react.</p>
<h2>Capture</h2>
<p>When your swarm reaches an enemy or neutral planet, its probes fight the defenders. Have more probes left at the end and the planet is yours. A tie goes to the defender, so taking a planet needs the garrison plus one. Probes sent to your own planets, or an ally's, <b>reinforce</b> them instead.</p>
<p>The garrison you have to beat is the one at <b>arrival</b>, not the one on the planet when you launch. A defender at level 10 makes 10 probes a minute the whole time your swarm is in the air. <a href="/wiki/energy-and-tech">Defense</a> raises the bar further: inside the radius of a sun its owner holds, a planet's garrison counts for <b>1% more per level</b>, up to double at level 100.</p>
<p>The send dial marks that number. Drag from a single planet, and the dial shows a bright tick labelled <b>takes it</b> at the exact send that captures the target, garrison growth and Defense included; release on the tick to send precisely that many probes and no more. The mark is only drawn for a single source. Several swarms arrive as separate battles, and <a href="/wiki/energy-and-tech">Toughness</a> gives the defender part of its losses back after each one, so a group attack has no single number to mark.</p>
<p>Holding <b>C</b> through the drag sends the same amount without opening the dial, the way holding a digit sends that percentage. The cursor reads out the count while you hold it. Against a garrison you cannot out-number it reads out what you would need instead, and releasing sends nothing.</p>
<p>An arrival is drawn as a shockwave in the attacker's colour, scaled to the body it landed on, so a landing you were not watching for is still visible on the map. It plays for under a second and means only that a swarm arrived; whether the planet changed hands is the number on it.</p>`,
    related: ["planets", "meteorites", "suns", "strategy", "notifications"],
  },
  {
    page: "suns",
    slug: "suns",
    nav: "Suns",
    title: "Suns & Super-Probes" + SUFFIX,
    description:
      "Suns are energy-generating objectives in Swarm MMO. Capture them with super-probes, defend them, and relay reinforcements between them.",
    heading: "Suns",
    lead: "Suns are special objectives, drawn as a filled disc in their owner's colour with a halo around it. The faint tinted circle behind a sun is its radius.",
    body: `
<h2>Taking a sun</h2>
<p>Suns are captured with <b>super-probes</b>. Drag from one of your planets to a sun and choose how many probes to send. On arrival every <b>${b.superProbeCost} probes becomes 1 super-probe</b>, and a send is trimmed to a whole number of them before it leaves, so an attack needs at least ${b.superProbeCost} probes, or ${b.superProbeCostAtAnchor} from a half-claimed galaxy (see <a href="/wiki/attacking">Attacking &amp; Capture</a>, where the border toll is a curve). Launching from inside a friendly sun's radius, the <a href="/wiki/energy-and-tech">Conversion</a> tech lowers both figures. The super-probes fight the sun's defenders; finish with more than the defender and the sun is yours, along with its energy income.</p>
<h2>Defending</h2>
<p>A sun's super-probes come <b>only from combat</b>, since suns do not produce any on their own. Reinforce a sun you own by sending it more super-probes. Every attack wears its garrison down, so contested suns change hands after repeated attacks.</p>
<h2>Sun swarms</h2>
<p>You can also relay super-probes from one sun you own to another. They behave like normal swarms: speed depends on where the source sun sits in its galaxy, and they fight on arrival. Within a galaxy every super-probe arrives. Aimed at a sun in another galaxy the relay pays the same border toll every other swarm does, so it waits until it holds enough to land one: 10 super-probes against a half-claimed galaxy, more against an emptier one (see <a href="/wiki/attacking">Attacking &amp; Capture</a>). Drag from a sun you own to another sun to launch.</p>`,
    related: ["energy-and-tech", "black-holes", "prestige", "attacking", "notifications"],
  },
  {
    page: "black-holes",
    slug: "black-holes",
    nav: "Black Holes",
    title: "Black Holes & Prestige" + SUFFIX,
    description:
      "The black hole at a galaxy's core is Swarm MMO's endgame. Conquer every sun in the galaxy, stockpile megaprobes, then collapse it for permanent prestige.",
    heading: "Black Holes & Prestige",
    lead: "At the center of every galaxy sits a black hole. Collapsing one is the endgame, and it destroys the galaxy you conquered to reach it.",
    body: `
<p>The black hole is a black disc ringed by arcs of infalling matter, with the grid going dark around it. It stays visible even when zoomed out, holds a garrison of <b>megaprobes</b>, and starts out neutral. At the furthest zoom it is the only thing left: the whole galaxy draws as one disk in its owner's colour.</p>
<h2>Attacking</h2>
<p>Drag from one of your <b>suns</b> to a black hole to send super-probes. On arrival every <b>${b.megaProbeCost} super-probes becomes 1 megaprobe</b>, and a send is trimmed to a whole number of them before it leaves, so an attack needs at least ${b.megaProbeCost} super-probes. The megaprobes fight the black hole's garrison just like a sun fight. Finish with more than the defender and the black hole is yours. You can attack a black hole in any galaxy, including from another one, where the border toll raises the minimum: <b>${b.megaProbeCostAtAnchor} super-probes</b> against a half-claimed galaxy, and more against an emptier one.</p>
<p>If you hold the black hole, a launch against it and its outcome both show up in your <b>Logs</b>, in a group you can mute separately from planet and sun attacks (see <a href="/wiki/notifications">Logs &amp; Notifications</a>).</p>
<h2>Collapsing</h2>
<p>Two conditions must both be met before you can collapse a black hole you own:</p>
<ul>
<li><b>Every sun in the galaxy</b> must be held by you or a clan ally. Suns owned by other players count against you, and so do neutral suns.</li>
<li><b>${b.collapseThreshold} megaprobes</b> must be garrisoned at the black hole. Reinforce it by sending more super-probes; every enemy attack wears the garrison down.</li>
</ul>
<p>Once both hold, click the black hole and choose <b>Collapse</b>.</p>
<h2>Prestige</h2>
<p>Collapsing pays no energy. Instead it grants a permanent <b>prestige</b> level: every sun you own, anywhere in the universe, permanently produces <b>one more energy per minute</b>. It also pays <b>${b.collapseReward} credits</b>. Only the player who collapses the black hole gets either. See <a href="/wiki/prestige">Prestige</a> for what a level is worth and what the collapse costs you.</p>
<p>A collapse wipes the entire galaxy, including every planet and sun <em>you</em> hold there. Since you had to conquer the galaxy to qualify, most of what is destroyed is your own, and your income drops until you have rebuilt.</p>
<p>Galaxies do not reset on a timer: new ones spawn as the existing ones fill up, and a collapsed one frees its space.</p>`,
    related: ["prestige", "suns", "energy-and-tech", "clans", "notifications"],
  },
  {
    page: "prestige",
    slug: "prestige",
    nav: "Prestige",
    title: "Prestige" + SUFFIX,
    description:
      `Prestige is permanent progression in Swarm MMO. Every galaxy you collapse adds 1 energy per minute to every sun you own, anywhere in the universe, and pays ${b.collapseReward} credits.`,
    heading: "Prestige",
    lead: "Prestige is the lasting half of what a galaxy collapse pays. It raises the energy every sun you own produces, permanently and everywhere.",
    body: `
<p>You gain one prestige level each time you collapse a <a href="/wiki/black-holes">black hole</a>. A sun then produces <b>1 + your prestige level</b> energy per minute for you: 1 before your first collapse, 2 after it, 3 after the second. There is no cap on the number of levels, and the bonus applies to every sun you hold, not only to suns in the galaxy you collapsed.</p>
<p>The same collapse also pays <b>${b.collapseReward} credits</b>. Credits buy cosmetics and the Command Center, never probes or production, and they survive the collapse along with everything else on your account. See <a href="/wiki/cosmetics">Credits &amp; Cosmetics</a>.</p>
<h2>Earning a level</h2>
<p>A collapse requires you to own the black hole with <b>${b.collapseThreshold} megaprobes</b> garrisoned there, and every sun in the galaxy to be held by you or a clan ally. <a href="/wiki/black-holes">Black Holes</a> has the full path; <a href="/wiki/suns">Suns</a> covers the super-probes you need to get there.</p>
<h2>What a level is worth</h2>
<table>
<thead><tr><th>Prestige</th><th>Energy per sun per minute</th><th>Income from 20 suns</th></tr></thead>
<tbody>
<tr><td>0</td><td>1</td><td>20 / min</td></tr>
<tr><td>1</td><td>2</td><td>40 / min</td></tr>
<tr><td>2</td><td>3</td><td>60 / min</td></tr>
<tr><td>5</td><td>6</td><td>120 / min</td></tr>
<tr><td>10</td><td>11</td><td>220 / min</td></tr>
</tbody>
</table>
<p>Each level adds the same flat 1 energy per sun, so the early ones matter most: the first collapse doubles your rate, the second adds 50% on top of that, and the tenth adds 10%. What keeps later levels worth taking is the tech tree, where a single upgrade run to level ${b.maxTechLevel} costs ${b.techRunTotal} energy (see <a href="/wiki/energy-and-tech">Energy &amp; Tech</a>).</p>
<h2>What a collapse costs</h2>
<p>The collapse deletes the galaxy: every planet and sun in it, yours included, along with their automations. Holdings in other galaxies are untouched, and nobody is removed from the game. If the collapse leaves you with nothing at all, you can rebuild from whatever you hold elsewhere or use <b>Restart</b> in the account panel for a fresh home system. Prestige, your energy balance, tech levels, credits and skins live on your account and survive either way.</p>
<p>Whether a collapse costs you income depends on how much of your sun count was in that galaxy. At prestige 0 the rate goes from 1 to 2, so losing up to <b>half</b> your suns still leaves you earning more than before. At prestige 1 the break-even is a third of your suns, at prestige 2 a quarter, and it keeps tightening. Probe production takes the harder hit: the planets are gone, and only re-expansion brings them back.</p>
<h2>Prestige in a clan</h2>
<p>Allied suns count toward the sun requirement, so a <a href="/wiki/clans">clan</a> can conquer a galaxy together, but the prestige level goes to the single player who collapses the black hole. Clans usually rotate who holds the black hole across collapses.</p>
<h2>Where you see it</h2>
<p>Your own level and the resulting rate are in the <b>Tech</b> panel next to your energy balance. Another player's card shows <b>Galaxies collapsed</b> once they have one. The collapse confirmation spells out the before and after rate before you commit.</p>`,
    related: ["black-holes", "energy-and-tech", "clans", "suns"],
  },
  {
    page: "energy-and-tech",
    slug: "energy-and-tech",
    nav: "Energy & Tech",
    title: "Energy & Tech Upgrades" + SUFFIX,
    description:
      "Energy is Swarm MMO's research currency, earned from suns. Spend it on five tech upgrades that boost planets and swarms near friendly suns.",
    heading: "Energy & Tech Upgrades",
    body: `
<h2>Energy</h2>
<p>Energy is your personal research currency, and suns are its only source: every sun you own adds <b>1 energy per minute</b> to your balance, shown in the <b>Tech</b> panel. Collapsing a galaxy's <a href="/wiki/black-holes">black hole</a> pays no energy directly; it permanently raises that rate by one per sun instead (see <a href="/wiki/prestige">Prestige</a>). A player who has collapsed two galaxies therefore earns 3 energy per minute from every sun they hold. Energy is never shared inside a clan, so each player spends their own.</p>
<h2>Tech upgrades</h2>
<p>Spend energy in the <b>Tech</b> panel on five upgrades. Each runs to <b>level ${b.maxTechLevel}</b>, but the price climbs steeply, so the last levels are a long-term goal for players who have collapsed galaxies rather than something you finish. Upgrades only help planets and swarms in the radius of a sun owned by you or a clan ally; anything outside a friendly sun's radius gets no bonus.</p>
<ul>
<li><b>Velocity (+1%/lvl):</b> swarms launched from boosted planets travel faster.</li>
<li><b>Construction (+0.5%/lvl):</b> boosted planets produce probes faster.</li>
<li><b>Defense (+1%/lvl):</b> when a boosted planet is attacked, its garrison counts for more. An attacker's <a href="/wiki/attacking">send dial</a> reads your level and marks the higher requirement, so this buys you probes rather than surprise.</li>
<li><b>Toughness (0.5%/lvl):</b> when a boosted planet holds off an attack, that share of the probes it would have lost survive. Against a wave of separate swarms this compounds: each one that fails to break through leaves the garrison part of what it took.</li>
<li><b>Conversion (0.5%/lvl):</b> super-probes cost that much less to convert when the swarm launched from near a friendly sun, so at level ${b.maxTechLevel} one costs 50 probes instead of 100. The minimum a sun attack has to field drops with it. An automation keeps the undiscounted 100 floor: it fires for as long as it is set, and losing the sun that grants the discount would leave it burning the planet's whole output on a timer.</li>
</ul>
<p>A tech level costs <b>100 &times; the square of the level you are buying</b>, in energy: ${b.techCostLevel1} to reach level 1, ${b.techCostLevel2} for level 2, ${b.techCostLevel3} for level 3, ${b.techCostLevel5} for level 5, and ${b.techCostMaxLevel} for level ${b.maxTechLevel}. Reaching level ${b.maxTechLevel} in one tech costs ${b.techRunTotal} energy in total, so a steady stream of prestige-boosted suns is what pays for the upper half of the tree. (Do not confuse this with the separate <a href="/wiki/planets">planet</a> upgrade cost, which is paid in probes and counted from the level you are leaving.)</p>`,
    related: ["suns", "prestige", "black-holes", "cosmetics"],
  },
  {
    page: "clans",
    slug: "clans",
    nav: "Clans",
    title: "Clans & Alliances" + SUFFIX,
    description:
      "Form or join a clan in Swarm MMO. Clan members are allies whose planets you reinforce instead of attack, and their suns count toward a galaxy collapse.",
    heading: "Clans",
    body: `
<p>Start a clan from the clan panel, or accept an invite from another player. Clan members count as <b>allies</b>, so swarms sent to their planets reinforce them rather than attack. The clan leader handles invites and can kick members.</p>
<p>Collapsing a galaxy's <a href="/wiki/black-holes">black hole</a> requires holding <b>every sun</b> in it, and suns held by your clanmates count toward that. A clan can take a galaxy much faster than a solo player, and a contested galaxy is hard to take any other way.</p>
<p>The <a href="/wiki/prestige">prestige</a> level a collapse grants goes only to the member who collapses the black hole, not to the whole clan. Clans usually take turns: whoever holds the black hole banks the level, and someone else takes the next galaxy.</p>`,
    related: ["black-holes", "prestige", "strategy", "energy-and-tech", "notifications"],
  },
  {
    page: "strategy",
    slug: "strategy",
    nav: "Strategy & Maps",
    title: "Multi-Select & Strategic Maps" + SUFFIX,
    description:
      "Command many planets at once with multi-select, and read the strategic and logistics maps to spot threats and gaps in Swarm MMO.",
    heading: "Strategy & Maps",
    body: `
<h2>Multi-select</h2>
<p>You can command several of your planets at once.</p>
<p><b>Building a selection:</b> click one of your planets and pick the <b>Select</b> action to add it, then repeat on more planets to keep adding. You can also draw a box: switch on <b>Box</b> in the bottom-right corner (or press <b>B</b>) and drag across empty space, which works on a touchscreen too. A box replaces the selection; hold Shift to add to it. The Box button has a third state for that, since Shift cannot be held on a touchscreen: tapping it cycles off, replace, add, and in <b>add</b> every box you draw adds to what is already selected. <b>Ctrl-drag</b> (or Cmd-drag) draws the same box without switching the mode on, and always adds.</p>
<p>The top-center readout shows how many are selected, and <b>Clear</b> below it empties the selection; clicking empty space or pressing <b>Escape</b> does the same. While a selection is live, hovering a body draws a line to it from every selected source, with what would arrive and how long it would take.</p>
<p><b>Acting on the selection:</b> click an enemy or neutral planet, or a sun, to attack it from <b>all</b> selected planets at once. The percentage you pick is sent from each one, and holding SPACE instead sets <b>attack automation</b> for the whole group. The readout's other buttons act on every selected planet: <b>Upgrade</b> raises the level of each one that can afford it, <b>Auto</b> toggles upgrade automation, and <b>NoAuto</b> clears their attack automations. Suns work the same way with their own selection, and planets and suns cannot be selected at the same time. The dial's <a href="/wiki/attacking">capture mark</a> is not drawn for a group: the swarms arrive one at a time and each is its own battle, so there is no single send that takes the target.</p>
<h2>Zoom levels</h2>
<p>Zooming out drops detail in three steps. First, planets and suns become squares and the map buttons appear. Further out, planets stop being drawn at all and only suns, black holes and meteorites remain, each held at a few pixels so a galaxy reads as a cluster of dots. Furthest out, a galaxy is a single filled disk in the colour of whoever holds its black hole, grey if the black hole is still neutral, and nothing else is drawn. A galaxy that has been collapsed leaves an empty patch of grid.</p>
<h2>Maps</h2>
<p><b>Strategic map:</b> when zoomed out, it recolors entities by relation (blue for you, green for allies, red for enemies), draws attack lines, and blinks any planet or sun that is under attack. Galaxy disks take the same three colours.</p>
<p><b>Logistics map:</b> when zoomed out, it draws your supply lines and blinks your planets that are missing automations, so you can see where your coverage has gaps.</p>
<p>Switch between the Default, Strategic, and Logistics maps with the buttons in the bottom-right corner while zoomed out. All three are free.</p>`,
    related: ["controls", "automation", "attacking"],
  },
  {
    page: "automation",
    slug: "automation",
    nav: "Automation",
    title: "Automation" + SUFFIX,
    description:
      "Automate attacks, sun reinforcements, and upgrades in Swarm MMO so your empire keeps expanding and reinforcing while you are away.",
    heading: "Automation",
    body: `
<p><b>Attack automation:</b> one of your planets keeps sending its stockpile to a target whenever it builds up to a threshold you choose. A relay is trimmed to what converts, the same as a send you make yourself, so what sits above the last whole conversion stays on the source and counts toward the next firing. The range is <b>${b.thresholdMin} to ${b.thresholdMax} probes</b> for both planet and sun targets, since probes sent at a sun convert to super-probes on arrival. A relay that crosses a galaxy border pays the toll on every firing, so there the floor rises with it, to <b>${b.thresholdMinAtAnchor}</b> against a half-claimed galaxy. Set it up by holding SPACE while dragging, or from the radial menu: toggle <b>Auto</b>, then drag the dial to pick the threshold and release. A <a href="/wiki/meteorites">meteorite</a> cannot be an automation target: it expires within the hour, so the Auto control is greyed out for one.</p>
<p><b>Sun attack automation:</b> the same for suns. A source sun forwards its super-probes to another sun as soon as it has any, which is useful for relaying reinforcements toward the front. Aimed at a sun in another galaxy it waits for the smallest payload that survives the border, which is <b>10</b> against a half-claimed galaxy. Pointed at a black hole instead, it fires once it reaches a threshold you pick (${b.thresholdMin} to ${b.thresholdMax} super-probes, or ${b.thresholdMinAtAnchor} to ${b.thresholdMax} when the black hole is in a half-claimed galaxy). Neither can be set at all against a galaxy nobody has claimed a planet in.</p>
<p><b>Upgrade automation:</b> a planet upgrades itself as soon as it has enough probes, so your empire keeps growing while you are away. It cannot be set on a <a href="/wiki/meteorites">meteorite</a>, which can never be upgraded at all.</p>
<p><b>Action bursts are throttled.</b> The server limits how many actions one account may fire in quick succession. Selecting a group and acting on it counts as one action, not one per body, so a box-select over a hundred planets costs the same as a single click. Playing normally never reaches the limit; scripted traffic does. Trip it and actions are refused for a few seconds, and tripping it repeatedly holds them for longer each time. The countdown appears at the bottom of the map. The automations above are unaffected: they run on the server and cost you nothing.</p>`,
    related: ["planets", "strategy", "controls", "meteorites"],
  },
  {
    page: "controls",
    slug: "controls",
    nav: "Controls",
    title: "Controls & Keyboard Shortcuts" + SUFFIX,
    description:
      "Full list of Swarm MMO controls: mouse gestures, quick-send keys, box-select, automation shortcuts, touch gestures, and camera panning and zoom.",
    heading: "Controls & Shortcuts",
    body: `
<h2>Mouse and keyboard</h2>
<table>
<thead><tr><th>Input</th><th>Action</th></tr></thead>
<tbody>
<tr><td>Drag planet</td><td>Launch swarm</td></tr>
<tr><td>Send dial</td><td>Locks on at 25%, 50%, 75%, 100%, and from one planet at the send that <a href="/wiki/attacking">takes the target</a></td></tr>
<tr><td>Drag planet &rarr; sun</td><td>Attack sun (100 probes = 1 super-probe)</td></tr>
<tr><td>Hold 1-9 + drag</td><td>Quick-send 10%-90%</td></tr>
<tr><td>Hold 0 + drag</td><td>Quick-send 100%</td></tr>
<tr><td>Hold C + drag</td><td>Send exactly enough to <a href="/wiki/attacking">take the target</a>, without opening the dial</td></tr>
<tr><td>Hold SPACE + drag</td><td>Set attack automation</td></tr>
<tr><td>Click own planet</td><td>Planet menu (upgrade / auto / select)</td></tr>
<tr><td>Select in menu</td><td>Add planet or sun to selection</td></tr>
<tr><td>Box button, or B</td><td>Box-select mode: drag empty space to select. B toggles it on and off; the button cycles off, replace, add</td></tr>
<tr><td>Shift + box drag</td><td>Add the box to the selection instead of replacing it</td></tr>
<tr><td>Ctrl / Cmd + drag</td><td>Box-select your planets without switching the mode on</td></tr>
<tr><td>Drag sun</td><td>Launch sun swarm</td></tr>
<tr><td>Drag sun &rarr; black hole</td><td>Attack black hole (${b.megaProbeCost} super-probes = 1 megaprobe)</td></tr>
<tr><td>Click own sun</td><td>Sun menu (select)</td></tr>
<tr><td>Click own black hole</td><td>Black hole menu (collapse at ${b.collapseThreshold} megaprobes, with every sun in the galaxy held by you or an ally)</td></tr>
<tr><td>Escape</td><td>Close the open menu; again to clear the selection</td></tr>
<tr><td>WASD / Arrows</td><td>Pan camera</td></tr>
<tr><td>Scroll / + / -</td><td>Zoom in / out</td></tr>
<tr><td>Drag empty space</td><td>Pan camera</td></tr>
<tr><td>Edge of screen</td><td>Pan while dragging a swarm</td></tr>
</tbody>
</table>

<h2>Touch</h2>
<p>Every action is reachable with a finger. The modifier keys are not, so what a key does on a
desktop the send dial does on a phone: drag from your planet to the target and release without
a modifier, and the dial opens with the percentage arc, a <b>takes it</b> mark at the exact send
that captures the target, and an <b>Auto</b> button that turns the drag into an automation.</p>
<table>
<thead><tr><th>Gesture</th><th>Action</th></tr></thead>
<tbody>
<tr><td>Tap a body</td><td>Its menu, or the target of a group send when you have a selection</td></tr>
<tr><td>Drag from your planet</td><td>Launch swarm; release on the target to open the dial</td></tr>
<tr><td>Drag empty space</td><td>Pan camera</td></tr>
<tr><td>Pinch</td><td>Zoom, anchored between your fingers</td></tr>
<tr><td>Dial <b>takes it</b> mark</td><td>Send exactly enough to take the target (what holding C does)</td></tr>
<tr><td>Dial <b>Auto</b> button</td><td>Set attack automation, then drag the dial for the threshold (what holding SPACE does)</td></tr>
<tr><td>Box button</td><td>Tap to cycle off, replace, add. <b>Add</b> is Shift's job on a keyboard: each box adds to the selection instead of replacing it</td></tr>
<tr><td>More button</td><td>Help, ranks, clan, tech and skins, which move off the top bar on a narrow screen</td></tr>
</tbody>
</table>`,
    related: ["strategy", "automation", "getting-started", "notifications"],
  },
  {
    page: "notifications",
    slug: "notifications",
    nav: "Logs & Notifications",
    title: "Logs & Notifications" + SUFFIX,
    description:
      "The Logs panel records what happened to your planets, suns and black holes in Swarm MMO. Group your subscriptions, mute what you do not want, and turn on push notifications.",
    heading: "Logs & Notifications",
    lead: "The Logs panel records what happened to the bodies you own, and which of it you are told about.",
    body: `
<p>The bell icon in the top bar opens the <b>Logs</b> panel. It lists events on the bodies you own, newest first, and carries a dot while there is something in it you have not read. The server keeps your last <b>${b.logsKept}</b> entries and prunes the oldest beyond that.</p>
<p>Clicking an entry pans the camera to the body it is about. Clan entries and Command Center summaries carry no position, so clicking those does nothing.</p>
<h2>Subscriptions</h2>
<p>The <b>Subscriptions</b> section at the top of the panel chooses which events are recorded. It holds five groups:</p>
<ul>
<li><b>Planets:</b> attacked, conquered, lost, supported, and an incoming launch aimed at one of yours.</li>
<li><b>Suns:</b> the same five for <a href="/wiki/suns">suns</a>.</li>
<li><b>Black holes:</b> the same five for <a href="/wiki/black-holes">black holes</a>, kept apart from planets and suns because losing one loses you the galaxy.</li>
<li><b>Clan:</b> invites, joining, and being removed (see <a href="/wiki/clans">Clans</a>).</li>
<li><b>Other:</b> a <a href="/wiki/meteorites">meteorite</a> paying out, an invite paying out, and one line per <a href="/wiki/command-center">Command Center</a> run.</li>
</ul>
<p>Each group has a switch that mutes or restores everything in it at once, and a count of how many of its entries are on. Open a group to set its entries individually.</p>
<p>Muting stops the server recording that event at all: it never reaches the panel and never sends a notification. Entries already stored are hidden while the type is muted and come back when you turn it on again. What happened in between is gone.</p>
<h2>Push notifications</h2>
<p>Below the subscriptions is a <b>Push notifications</b> switch, on browsers that support them. With it on, each recorded event also arrives as a notification on that device, with the same title and text the panel shows. It is per device: enabling it on your phone leaves your desktop as it was. A muted type sends nothing, so the subscription list is also the notification list.</p>`,
    related: ["controls", "attacking", "black-holes", "clans"],
  },
  {
    page: "cosmetics",
    slug: "cosmetics",
    nav: "Credits & Cosmetics",
    title: "Credits & Cosmetics" + SUFFIX,
    description:
      "Credits are Swarm MMO's optional premium currency for skins and recolors. Buy them, win them from meteorites and quests, or earn them by inviting players.",
    heading: "Credits & Cosmetics",
    body: `
<p><b>Credits</b> are bought in the Customize panel (the palette icon), earned by holding a <a href="/wiki/meteorites">meteorite</a> for its hour, earned once each from the three <a href="/wiki/getting-started">quests</a> at ${b.questReward} credits apiece, earned by inviting other players (see below), or earned by collapsing a <a href="/wiki/black-holes">black hole</a>, which pays ${b.collapseReward}. Credits buy cosmetics and tools for managing an empire you already have. They never grant probes, production, or combat strength. Spend them on:</p>
<ul>
<li><b>Skins:</b> animated looks for your planets, suns, and swarms that everyone can see. Preview them live before buying, then equip.</li>
<li><b>Color:</b> recolor your empire (50 credits per change).</li>
<li><b>Reset upgrades:</b> from the Tech panel, refund all energy spent on tech upgrades and reset them to level 0 (500 credits).</li>
<li><b><a href="/wiki/command-center">Command Center:</a></b> select planets, suns and black holes by condition and apply one action to all of them (${b.commandCentreCredits} credits for ${b.commandCentreDays} days).</li>
</ul>
<h2>Invite links</h2>
<p>The Customize panel also holds your invite link, <code>swarm-mmo.com/?ref=CODE</code>. When somebody starts a new account through your link and reaches <b>${b.referralQualifyEnergy} total energy</b>, you get <b>${b.referralReward} credits</b>. There is no limit on how many invites you can be paid for.</p>
<p>Energy comes from owned suns at 1 per sun per minute, so ${b.referralQualifyEnergy} total energy is around 17 hours of holding one. The reward arrives long after the player signs up, and only if they stay. You can see how many people you have invited, and how many have paid out, in the same panel.</p>
<p>The link works without a verified account, and so does the reward: the credits land in your balance either way. Spending them needs a verified email, as it does for credits from any source.</p>`,
    related: ["meteorites", "energy-and-tech", "getting-started", "command-center"],
  },
  {
    page: "command-center",
    slug: "command-center",
    nav: "Command Center",
    title: "Command Center" + SUFFIX,
    description:
      "The Command Center is a rented Swarm MMO panel that selects planets, suns and black holes by condition and applies one action to every match.",
    heading: "Command Center",
    lead:
      "A query builder for an empire too large to click through. Pick a subject, stack filters, pick one action, apply it to every match.",
    body: `
<p>The Command Center costs <b>${b.commandCentreCredits} credits for ${b.commandCentreDays} days</b> and needs a verified account. Open it from the sliders icon in the top bar. Renewing before it runs out adds 30 days to what is left rather than restarting the period. Automation you set up through it keeps running after the subscription lapses; only the panel locks.</p>
<p>The panel opens without the rent. Subjects, filters, actions and the match counts all work, so you can build a query and read what it would do before paying for anything. Apply is the part the rent turns on.</p>

<h2>Select</h2>
<p>One subject at a time: <b>planets</b>, <b>suns</b>, or <b>black holes</b>. Planets and suns cover the ones you own. Black holes cover every black hole in the world, including neutral and hostile ones, so the panel doubles as a way to find them. Switching subject drops any filter or action that does not apply to the new one.</p>

<h2>Filter</h2>
<p>Filters combine with AND. Every one of them:</p>
<ul>
<li><b>All subjects:</b> probes above or below a number; in a given galaxy; within a distance of a point.</li>
<li><b>Planets:</b> level above, below or exactly a number; at max level (${b.maxPlanetLevel}); below max level; can afford its upgrade (100 &times; level&sup2; probes, and never a <a href="/wiki/meteorites">meteorite</a>); has or has no auto-upgrade; has or has no probe automation; idle, meaning neither kind; inside or outside a friendly sun's radius (${b.sunRadius} grid units); under attack.</li>
<li><b>Planets and suns:</b> the automation aims at the same tier or the tier above; its threshold is above or below a number. These three need the "has automation" filter alongside them.</li>
<li><b>Suns:</b> has or has no super-probe automation; more than N of your planets within the sun's radius.</li>
<li><b>Black holes:</b> yours, unclaimed, or held by someone else; ready to collapse; your sun control at or above a percentage.</li>
</ul>
<p>The galaxy and distance filters name a place rather than a number, so a button fills them instead of the keyboard. <b>Map selection</b> reads the single planet or sun selected on the map. The second button reads the view: <b>View centre</b> puts the distance filter's centre in the middle of the screen, and <b>Galaxy in view</b> takes the galaxy whose centre is nearest to it. Adding either filter fills it from the selection when there is one and from the view otherwise. Distance is in grid units, the same unit a sun's radius of ${b.sunRadius} is measured in.</p>
<p>The panel refuses combinations no body could satisfy, such as "has auto-upgrade" together with "has no auto-upgrade", or a range like "probes &gt; 900" with "probes &lt; 400".</p>

<h2>Action</h2>
<p>One action per run.</p>
<ul>
<li><b>Planets:</b> set or unset auto-upgrade; upgrade one level; upgrade as far as affordable; remove probe automation; automate to the nearest friendly sun at a threshold of ${b.thresholdMin} to ${b.thresholdMax}; automate at a target picked on the map; send a percentage of probes to the nearest friendly sun; send a percentage at a picked target; send a percentage at the nearest unclaimed planet; send a percentage at the nearest unclaimed sun.</li>
<li><b>Suns:</b> automate to the galaxy black hole at a threshold of ${b.thresholdMin} to ${b.thresholdMax}; automate at a picked sun; remove super-probe automation; send a percentage of the garrison to the galaxy black hole; send a percentage at a picked sun; send a percentage at the nearest unclaimed sun.</li>
<li><b>Every subject:</b> select the matches on the map, which hands them to the ordinary selection toolbar.</li>
</ul>
<p>Black holes have no bulk action. Collapsing a galaxy stays a single deliberate click on that galaxy.</p>
<p>The two "picked target" actions take whatever single planet or sun is selected on the map. The per-body actions resolve a target for each body separately: every planet finds its own nearest friendly sun or its own nearest unclaimed neighbour, and every sun feeds its own galaxy's black hole.</p>
<p>The three unclaimed-target actions are the ones that expand. Each body looks for the nearest planet or sun nobody owns, in its own galaxy, and fires at that. They cost the most CPU of anything in the panel.</p>

<h2>CPU</h2>
<p>Applying a command spends CPU. The pool holds <b>${b.cpuMax}</b> and refills at <b>${b.cpuRegenPerMin} per minute</b>, so an empty pool is full again in ${b.cpuFullMinutes} minutes. The bar above Apply shows what is left and what the command in front of you would cost.</p>
<p>The price is per body the action actually changes, and each action has its own rate:</p>
<ul>
<li><b>${b.cpuCostFlag} CPU:</b> setting or unsetting auto-upgrade, removing an automation, upgrading one level.</li>
<li><b>${b.cpuCostRelay} CPU:</b> upgrading as far as affordable, and setting any automation.</li>
<li><b>${b.cpuCostSend} CPU:</b> sending probes or super-probes at a friendly sun, a picked target or a black hole.</li>
<li><b>${b.cpuCostNeutralPlanet} CPU:</b> sending at the nearest unclaimed planet. A full pool takes ${b.cpuNeutralPlanetsPerPool} of them.</li>
<li><b>${b.cpuCostNeutralSun} CPU:</b> sending at the nearest unclaimed sun, from a planet or from a sun.</li>
</ul>
<p>Bodies the action leaves alone cost nothing, so running "set auto-upgrade" over an empire a second time is free. Apply is refused when the whole command does not fit the pool: it runs all of it or none of it, and the panel says how much is short and how long the wait is. A command bigger than a full pool has to be narrowed with a filter instead.</p>

<h2>Counts before you apply</h2>
<p>The footer reads <b>matched</b>, <b>will change</b>, and <b>skipped</b>. Matched is how many bodies pass the filters. Will change excludes the ones the action would do nothing to, such as setting auto-upgrade on a planet that already has it, or any upgrade action on a meteorite. Skipped counts sends whose payload would land under the conversion floor: probes convert 100:1 into super-probes at a sun and super-probes convert 100:1 into megaprobes at a black hole, so anything under one full unit arrives as nothing. A target you picked in another galaxy raises every one of those floors by that galaxy's border toll, and bodies that fall short of the higher figure are skipped as well. Pick a target in a galaxy nobody has claimed a planet in and every body is skipped, since nothing crosses that border. The floor is worked out per planet, so one launching from inside a friendly sun's radius gets the same <a href="/wiki/energy-and-tech">Conversion</a> discount it would get from a manual launch. A percentage that lands between two whole conversions is trimmed down to the lower one, exactly as a manual send is. Apply is disabled when nothing would change.</p>

<h2>Large empires</h2>
<p>A command runs in slices of up to 200 changes, continuing automatically until it reaches the end of your bodies. Filters are re-checked on each slice against live probe counts, so a planet that spends its probes partway through is treated as it is at that moment. One line lands in your log when the run finishes.</p>
<p>Pressing Apply counts as one action against the burst throttle described on the <a href="/wiki/automation">automation</a> page, however many bodies the command goes on to touch, and a run already under way is never cut short by it.</p>`,
    related: ["automation", "planets", "suns", "cosmetics"],
  },
  ];
}
