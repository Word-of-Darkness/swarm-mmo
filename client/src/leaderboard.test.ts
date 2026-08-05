import { describe, it, expect } from "vitest";
import {
  rankPlayers,
  rankClans,
  type RankPlayerInput,
  type RankClanInput,
  type RankMemberInput,
} from "./leaderboard";

const players: RankPlayerInput[] = [
  { identity: "aaaa", username: "Alice", totalEnergy: 300, eliminated: false },
  { identity: "bbbb", username: "Bob", totalEnergy: 500, eliminated: false },
  { identity: "cccc", username: "Carol", totalEnergy: 900, eliminated: true },
  { identity: "dddd", username: "", totalEnergy: 100, eliminated: false },
];

const clans: RankClanInput[] = [
  { id: 1, name: "Reds" },
  { id: 2, name: "Blues" },
  { id: 3, name: "Empty" },
];

const members: RankMemberInput[] = [
  { clanId: 1, playerId: "aaaa" },
  { clanId: 1, playerId: "cccc" }, // eliminated: counts as a member, adds no energy
  { clanId: 2, playerId: "bbbb" },
];

describe("rankPlayers", () => {
  it("sorts non-eliminated players by lifetime energy, descending", () => {
    const ranked = rankPlayers(players);
    expect(ranked.map((p) => p.username)).toEqual(["Bob", "Alice", "Guest"]);
    expect(ranked.map((p) => p.energy)).toEqual([500, 300, 100]);
  });

  it("excludes eliminated players", () => {
    expect(rankPlayers(players).some((p) => p.identity === "cccc")).toBe(false);
  });

  it("falls back to 'Guest' for an empty username", () => {
    expect(rankPlayers(players).find((p) => p.identity === "dddd")?.username).toBe("Guest");
  });

  it("attaches clan name when the player belongs to a clan", () => {
    const ranked = rankPlayers(players, clans, members);
    expect(ranked.find((p) => p.identity === "aaaa")?.clanName).toBe("Reds");
    expect(ranked.find((p) => p.identity === "dddd")?.clanName).toBeNull();
  });

  it("returns an empty array for no players", () => {
    expect(rankPlayers([])).toEqual([]);
  });
});

describe("rankClans", () => {
  it("aggregates energy over non-eliminated members and ranks descending", () => {
    const ranked = rankClans(players, clans, members);
    // Reds: Alice(300) + Carol(eliminated, 0) = 300, 2 members.
    // Blues: Bob(500) = 500, 1 member.
    expect(ranked.map((c) => c.name)).toEqual(["Blues", "Reds"]);
    expect(ranked.find((c) => c.name === "Reds")).toMatchObject({ members: 2, energy: 300 });
    expect(ranked.find((c) => c.name === "Blues")).toMatchObject({ members: 1, energy: 500 });
  });

  it("drops clans with no members", () => {
    expect(rankClans(players, clans, members).some((c) => c.name === "Empty")).toBe(false);
  });

  it("returns an empty array when there are no clans", () => {
    expect(rankClans(players, [], [])).toEqual([]);
  });
});
