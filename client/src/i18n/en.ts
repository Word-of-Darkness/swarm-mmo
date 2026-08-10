// The English catalogue. This object is the schema: every other locale is typed against it
// (see types.ts), so a missing key is a compile error rather than an English word turning
// up in the middle of a translated panel.
//
// Deliberately not `as const`. TypeScript widens the property types to `string`, which
// makes Catalog a *shape*; with `as const` every entry would be a literal type and a
// German catalogue would be required to contain the English words.
//
// Entries are either a plain string or a function of (Fmt, ...args). Functions rather than
// "{name} sent {n} probes" templates: no interpolation syntax to parse or escape, the
// argument list is type-checked at every call site, and a translator can reorder a
// sentence freely because they are writing the whole sentence.
//
// No React import, no window access: client/server.ts loads this in Node to render push
// notifications, so it must stay free of both.
import type { Fmt } from "./format.js";

export const en = {
  // ── Nouns ──────────────────────────────────────────────────────────────────────
  // One entry per countable thing, replacing the plural ternaries that were spread
  // across GameCanvas, commandCenter and the Rust module.
  "noun.planet": (f: Fmt, n: number) => f.plural(n, "planet", "planets"),
  "noun.sun": (f: Fmt, n: number) => f.plural(n, "sun", "suns"),
  "noun.blackhole": (f: Fmt, n: number) => f.plural(n, "black hole", "black holes"),
  "noun.probe": (f: Fmt, n: number) => f.plural(n, "probe", "probes"),
  "noun.superProbe": (f: Fmt, n: number) => f.plural(n, "super-probe", "super-probes"),
  "noun.megaprobe": (f: Fmt, n: number) => f.plural(n, "megaprobe", "megaprobes"),
  "noun.credit": (f: Fmt, n: number) => f.plural(n, "credit", "credits"),
  "noun.member": (f: Fmt, n: number) => f.plural(n, "member", "members"),

  // ── Icon-button rim labels ─────────────────────────────────────────────────────
  // Length-constrained: these curve along the lower rim of a round button and neither
  // wrap nor clip. See limits.ts, which pairs this prefix with the budget and has a test
  // that enforces it across every locale and against the pseudo-locale.
  "rim.help": "Help",
  "rim.focus": "Focus",
  "rim.ranks": "Ranks",
  "rim.clan": "Clan",
  "rim.tech": "Tech",
  "rim.command": "Command",
  "rim.skins": "Skins",
  "rim.logs": "Logs",
  "rim.chat": "Chat",
  "rim.account": "Account",

  // ── Tooltips on the same buttons ───────────────────────────────────────────────
  // Not length-constrained, so they can say more than the rim label does.
  "topbar.help": "How to play",
  "topbar.focus": "Focus player",
  "topbar.ranks": "Leaderboard",
  "topbar.clan": "Clan",
  "topbar.tech": "Tech upgrades",
  "topbar.command": "Command Center",
  "topbar.skins": "Customize",
  "topbar.logs": "Logs",
  "topbar.chat": "Chat",
  "topbar.account": "User menu",

  // ── Panel titles ───────────────────────────────────────────────────────────────
  "panel.logs": "Logs",
  "panel.chat": "Chat",
  "logs.empty": "No logs yet",
  "logs.push": "Push notifications",
  "logs.subscriptions": "Subscriptions",

  // ── Relative time ──────────────────────────────────────────────────────────────
  // The thresholds live in makeFmt and are the same everywhere; only the wording is here.
  "time.justNow": "just now",
  "time.minutesAgo": (f: Fmt, n: number) => `${f.n(n)}m ago`,
  "time.hoursAgo": (f: Fmt, n: number) => `${f.n(n)}h ago`,
  "time.daysAgo": (f: Fmt, n: number) => `${f.n(n)}d ago`,

  // ── Event log: titles ──────────────────────────────────────────────────────────
  // Keyed by log_type. The panel and the push notification read the same entries, which
  // is how the two stopped being separate hand-maintained lists that had drifted apart.
  "log.title.attacked": "Planet Attacked",
  "log.title.conquered": "Planet Conquered",
  "log.title.lost": "Planet Lost",
  "log.title.supported": "Planet Supported",
  "log.title.incoming": "Incoming Attack",
  "log.title.sun_attacked": "Sun Attacked",
  "log.title.sun_conquered": "Sun Conquered",
  "log.title.sun_lost": "Sun Lost",
  "log.title.sun_supported": "Sun Supported",
  "log.title.sun_incoming": "Sun Incoming Attack",
  "log.title.bh_attacked": "Black Hole Attacked",
  "log.title.bh_conquered": "Black Hole Conquered",
  "log.title.bh_lost": "Black Hole Lost",
  "log.title.bh_supported": "Black Hole Supported",
  "log.title.bh_incoming": "Black Hole Incoming Attack",
  "log.title.clan_invite": "Clan Invite",
  "log.title.clan_joined": "Joined Clan",
  "log.title.clan_kicked": "Kicked from Clan",
  "log.title.meteorite": "Meteorite Claimed",
  "log.title.referral": "Invite Rewarded",
  "log.title.command": "Command Center",
  /** For a log_type this bundle does not know, which a newer server module can send. */
  "log.title.default": "Event",

  // ── Event log: bodies ──────────────────────────────────────────────────────────
  // Named by what happened, not by log_type: several types have two variants (taken from
  // a player versus captured neutral), so the key rides in the row's payload while
  // log_type keeps its other jobs - colour, icon, and the subscription filter.
  //
  // Counts arrive as strings, because the payload is text on the wire. Coercing here
  // keeps every call site from having to remember.
  "log.incoming": (f: Fmt, name: string, probes: string) =>
    `${name} launched ${f.n(+probes)} ${f.plural(+probes, "probe", "probes")}`,
  "log.sunIncoming": (f: Fmt, name: string, probes: string) =>
    `${name} launched ${f.n(+probes)} ${f.plural(+probes, "probe", "probes")} at your sun`,
  "log.bhIncoming": (f: Fmt, name: string, probes: string) =>
    `${name} launched ${f.n(+probes)} ${f.plural(+probes, "super-probe", "super-probes")} at the black hole`,

  "log.sentProbes": (f: Fmt, name: string, n: string) =>
    `${name} sent ${f.n(+n)} ${f.plural(+n, "probe", "probes")}`,
  "log.sentSuperProbes": (f: Fmt, name: string, n: string) =>
    `${name} sent ${f.n(+n)} ${f.plural(+n, "super-probe", "super-probes")}`,
  "log.sentMegaprobes": (f: Fmt, name: string, n: string) =>
    `${name} sent ${f.n(+n)} ${f.plural(+n, "megaprobe", "megaprobes")}`,

  "log.takenFrom": (_f: Fmt, name: string) => `Taken from ${name}`,
  "log.lostTo": (_f: Fmt, name: string) => `Lost to ${name}`,
  "log.capturedNeutralPlanet": "Captured neutral planet",
  "log.capturedNeutralSun": "Captured neutral sun with super-probes",
  "log.capturedNeutralBlackHole": "Captured neutral black hole",
  "log.sunConqueredFrom": (_f: Fmt, name: string) => `Conquered by super-probes from ${name}`,
  "log.sunLostTo": (_f: Fmt, name: string) => `Lost to super-probe attack from ${name}`,

  "log.meteorite": (f: Fmt, credits: string) =>
    `+${f.n(+credits)} ${f.plural(+credits, "credit", "credits")}`,
  "log.referral": (f: Fmt, name: string, energy: string, credits: string) =>
    `${name} reached ${f.n(+energy)} energy. +${f.n(+credits)} ${f.plural(+credits, "credit", "credits")}`,

  // Clan rows carried a "{a}|{b}" payload before there was a general mechanism, and the
  // panel rejoined it with an em dash. Same output, without the ad-hoc delimiter.
  "log.clanInvite": (_f: Fmt, clan: string, sender: string) => `${clan} — ${sender}`,
  "log.clanJoined": (_f: Fmt, joiner: string, clan: string) => `${joiner} — ${clan}`,
  "log.clanKicked": (_f: Fmt, clan: string, leader: string) => `${clan} — ${leader}`,

  // The Command Center summary. Pluralised here rather than in Rust, which had its own
  // English match arms for the noun.
  "log.command": (f: Fmt, subject: string, changed: string, matched: string) =>
    `${f.n(+changed)} ${subjectNoun(f, subject, +changed)} changed of ${f.n(+matched)} matched`,
  "log.commandSkipped": (
    f: Fmt,
    subject: string,
    changed: string,
    matched: string,
    skipped: string,
  ) =>
    `${en["log.command"](f, subject, changed, matched)}, ${f.n(+skipped)} skipped below the conversion floor`,
};

/** The noun the Command Center summary counts, for the subject it ran against. */
function subjectNoun(f: Fmt, subject: string, count: number): string {
  if (subject === "sun") return en["noun.sun"](f, count);
  if (subject === "blackhole") return en["noun.blackhole"](f, count);
  return en["noun.planet"](f, count);
}
