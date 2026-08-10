// The /leaderboard body. Ranking happens in ../../leaderboard (pure, shared with the
// in-game panel); this only renders the result.
import { renderDocument } from "../components/Document.js";
import { PlayLink } from "../components/blocks.js";

export interface LeaderboardPlayer {
  username: string;
  energy: number;
  clanName: string | null;
}

export interface LeaderboardClan {
  name: string;
  members: number;
  energy: number;
}

export function renderLeaderboard(
  players: LeaderboardPlayer[],
  clans: LeaderboardClan[],
  updating = false,
): string {
  return renderDocument({
    title: "Leaderboard — Swarm MMO",
    description:
      "Live Swarm MMO leaderboard: the top players and clans ranked by lifetime energy in this free browser-based space strategy MMO.",
    canonicalPath: "/leaderboard",
    children: (
      <>
        <h1>Swarm MMO Leaderboard</h1>
        <p class="lead">
          The top commanders and clans in Swarm MMO, ranked by lifetime energy earned.
        </p>
        <p>
          Rankings update continuously as players capture suns, win galaxies, and grow their
          empires. Think you can crack the top 100? <PlayLink label="Play now" variant="cta" />
        </p>
        {updating && (
          <p class="muted">Live standings are updating &mdash; check back in a moment.</p>
        )}
        <h2>Top Players</h2>
        <table>
          <thead>
            <tr>
              <th class="rank">#</th>
              <th>Player</th>
              <th class="num">Energy</th>
            </tr>
          </thead>
          <tbody>
            {players.length === 0 ? (
              <tr>
                <td colspan={3} class="muted">
                  No players yet.
                </td>
              </tr>
            ) : (
              players.map((p, i) => (
                <tr key={p.username}>
                  <td class="rank">{i + 1}</td>
                  <td>
                    {p.clanName ? <span class="muted">[{p.clanName}]</span> : null}
                    {p.clanName ? " " : null}
                    {p.username}
                  </td>
                  <td class="num">{p.energy.toLocaleString("en-US")}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <h2>Top Clans</h2>
        <table>
          <thead>
            <tr>
              <th class="rank">#</th>
              <th>Clan</th>
              <th class="num">Members</th>
              <th class="num">Energy</th>
            </tr>
          </thead>
          <tbody>
            {clans.length === 0 ? (
              <tr>
                <td colspan={4} class="muted">
                  No clans yet.
                </td>
              </tr>
            ) : (
              clans.map((c, i) => (
                <tr key={c.name}>
                  <td class="rank">{i + 1}</td>
                  <td>{c.name}</td>
                  <td class="num">{c.members.toLocaleString("en-US")}</td>
                  <td class="num">{c.energy.toLocaleString("en-US")}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <p class="muted">
          New here? Read the <a href="/wiki">Swarm MMO Wiki</a> to learn how energy, suns, and
          black holes work.
        </p>
      </>
    ),
  });
}
