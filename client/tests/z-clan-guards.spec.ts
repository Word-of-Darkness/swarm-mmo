import { test, expect, type Page } from "./helpers/base-test";
import { enterGameVerified, callAsPlayer, querySql, resetModuleState } from "./helpers/test-utils";
import { col, identityOf, querySqlAsOwner } from "./helpers/db";

/**
 * Who is allowed to do what inside a clan, and what a refusal leaves behind.
 *
 * `clan-roles.spec.ts` covers the paths that work: creating, promoting, inviting, and who
 * can see which invite. This file covers the refusals, which is where a role check either
 * exists or does not. Clan reducers carry three separate notions of authority — the owner
 * (`Clan.leader`), an elected leader (`role == CLAN_ROLE_LEADER`), and a plain member —
 * and different reducers accept different ones: invites and withdrawals go through
 * `is_clan_manager`, while kicking, role changes and disbanding are owner-only. Widening
 * one of those by a line is invisible until somebody's clan is disbanded under them.
 *
 * The last test is the one that matters most: disbanding has to take the member rows and
 * the pending invites with it. Orphaned rows outliving the thing that owned them are the
 * most-repeated bug in this codebase's history, and an invite pointing at a clan_id that
 * no longer exists is exactly that shape.
 *
 * `z-` prefixed and resetting: it creates clans, and a clan is global state that no other
 * spec can work around.
 */

const MAX_CLAN_NAME_LENGTH = 20;

/**
 * A fresh browser context already in the game, with its identity resolved.
 *
 * Verified rather than a guest: every actor here calls clan reducers, and clans now
 * refuse a guest outright (see CLAUDE.md's guest-account rules).
 */
async function joinAs(page: Page): Promise<string> {
  await enterGameVerified(page);
  return identityOf(page);
}

async function clanIdOf(name: string): Promise<number> {
  const rows = await querySql(`SELECT clan_id FROM clan2 WHERE name = '${name}'`);
  expect(rows.length, `clan ${name} does not exist`).toBe(1);
  return Number(col(rows[0], "clan_id", 0));
}

async function memberCount(clanId: number): Promise<number> {
  return (await querySql(`SELECT member_id FROM clan_member2 WHERE clan_id = ${clanId}`)).length;
}

async function inviteIds(clanId: number): Promise<number[]> {
  const rows = await querySqlAsOwner(`SELECT invite_id FROM clan_invite2 WHERE clan_id = ${clanId}`);
  return rows.map((r) => Number(col(r, "invite_id", 0)));
}

test.describe.serial("Clan guards", () => {
  let owner: Page;
  let member: Page;
  let outsider: Page;
  let ownerId: string;
  let memberId: string;
  let outsiderId: string;
  let clanId: number;

  const CLAN = "Vanguard";

  test.beforeAll(async ({ browser }) => {
    await resetModuleState();

    // Three contexts, because most of these guards need someone to refuse. `enterGame`
    // gives each one its own fingerprint; without that the server's one-guest-per-device
    // cap would turn the second and third joins into the first player again.
    owner = await (await browser.newContext()).newPage();
    member = await (await browser.newContext()).newPage();
    outsider = await (await browser.newContext()).newPage();

    ownerId = await joinAs(owner);
    memberId = await joinAs(member);
    outsiderId = await joinAs(outsider);

    expect(await callAsPlayer(owner, "create_clan", [CLAN])).toBe("");
    clanId = await clanIdOf(CLAN);

    expect(await callAsPlayer(owner, "invite_to_clan", [memberId])).toBe("");
    const [invite] = await inviteIds(clanId);
    expect(await callAsPlayer(member, "accept_clan_invite", [invite])).toBe("");
    await expect.poll(() => memberCount(clanId)).toBe(2);
  });

  test.afterAll(async () => {
    await owner?.context().close();
    await member?.context().close();
    await outsider?.context().close();
  });

  test("an empty name is refused, the limit is accepted, and one character more is not", async () => {
    expect(await callAsPlayer(outsider, "create_clan", [""])).toContain(
      "Clan name cannot be empty",
    );
    expect(await callAsPlayer(outsider, "create_clan", ["   "])).toContain(
      "Clan name cannot be empty",
    );
    expect(
      await callAsPlayer(outsider, "create_clan", ["a".repeat(MAX_CLAN_NAME_LENGTH + 1)]),
    ).toContain(`Clan name must be at most ${MAX_CLAN_NAME_LENGTH} characters`);

    // The boundary itself has to be on the accepting side, and the only way to know that
    // is to spend it. Disbanded immediately so the outsider is free for the tests below.
    const atLimit = "b".repeat(MAX_CLAN_NAME_LENGTH);
    expect(await callAsPlayer(outsider, "create_clan", [atLimit])).toBe("");
    expect(await callAsPlayer(outsider, "disband_clan", [])).toBe("");
  });

  test("a name that differs only in case is refused", async () => {
    // Uniqueness runs off a lowercased index, so this is the only assertion that the
    // index and the check agree about what "the same name" means.
    expect(await callAsPlayer(outsider, "create_clan", [CLAN.toLowerCase()])).toContain(
      "A clan with that name already exists",
    );
    expect(await callAsPlayer(outsider, "create_clan", [CLAN.toUpperCase()])).toContain(
      "A clan with that name already exists",
    );
  });

  test("a player already in a clan cannot create or join another", async () => {
    expect(await callAsPlayer(member, "create_clan", ["Second Clan"])).toContain(
      "You are already in a clan",
    );
    expect(await callAsPlayer(owner, "invite_to_clan", [memberId])).toContain(
      "Target player is already in a clan",
    );
  });

  test("you cannot invite yourself", async () => {
    expect(await callAsPlayer(owner, "invite_to_clan", [ownerId])).toContain(
      "Cannot invite yourself",
    );
  });

  test("a plain member can neither invite, kick, nor disband", async () => {
    const membersBefore = await memberCount(clanId);

    // Three reducers, three different authority checks. A member passes none of them.
    expect(await callAsPlayer(member, "invite_to_clan", [outsiderId])).toContain(
      "Only clan leaders can invite players",
    );
    expect(await callAsPlayer(member, "kick_from_clan", [ownerId])).toContain(
      "Only the clan leader can kick members",
    );
    expect(await callAsPlayer(member, "disband_clan", [])).toContain(
      "Only the clan leader can disband the clan",
    );
    expect(await callAsPlayer(member, "set_clan_member_role", [ownerId, 1])).toContain(
      "Only the clan owner can change member roles",
    );

    // A refusal that still wrote something is the failure mode worth catching.
    expect(await memberCount(clanId)).toBe(membersBefore);
    expect(await inviteIds(clanId)).toHaveLength(0);
  });

  test("the owner cannot leave, and cannot have their own role changed", async () => {
    expect(await callAsPlayer(owner, "leave_clan", [])).toContain(
      "The leader cannot leave the clan. Use disband instead.",
    );
    expect(await callAsPlayer(owner, "set_clan_member_role", [ownerId, 1])).toContain(
      "The owner role cannot be changed",
    );
    expect(await callAsPlayer(owner, "kick_from_clan", [ownerId])).toContain(
      "Cannot kick yourself",
    );

    // The clan still has its owner.
    const rows = await querySql(`SELECT leader FROM clan2 WHERE clan_id = ${clanId}`);
    expect(rows.length).toBe(1);
  });

  test("an invite addressed to somebody else can be neither accepted nor rejected", async () => {
    expect(await callAsPlayer(owner, "invite_to_clan", [outsiderId])).toBe("");
    const [invite] = await inviteIds(clanId);
    expect(invite, "the invite was not recorded").toBeDefined();

    expect(await callAsPlayer(member, "accept_clan_invite", [invite])).toContain(
      "Not your invite to accept",
    );
    expect(await callAsPlayer(member, "reject_clan_invite", [invite])).toContain(
      "Not your invite to reject",
    );

    // Refused, and still standing for the player it was actually addressed to.
    expect(await inviteIds(clanId)).toContain(invite);
  });

  test("a second invite to the same player is refused", async () => {
    expect(await callAsPlayer(owner, "invite_to_clan", [outsiderId])).toContain(
      "Invite already pending for this player",
    );
    expect(await inviteIds(clanId)).toHaveLength(1);
  });

  test("only a manager can withdraw an invite", async () => {
    const [invite] = await inviteIds(clanId);
    expect(await callAsPlayer(member, "withdraw_clan_invite", [invite])).toContain(
      "Only clan leaders can withdraw invites",
    );
    expect(await inviteIds(clanId)).toHaveLength(1);
  });

  test("disbanding takes the member rows and the pending invites with it", async () => {
    // One outstanding invite from the tests above, and two members.
    expect(await inviteIds(clanId)).toHaveLength(1);
    expect(await memberCount(clanId)).toBe(2);

    expect(await callAsPlayer(owner, "disband_clan", [])).toBe("");

    // The clan, its members and its invites go together. An invite surviving its clan
    // points at a clan_id nothing resolves, which is the shape of every orphaned-row bug
    // this codebase has had.
    expect(await querySql(`SELECT clan_id FROM clan2 WHERE clan_id = ${clanId}`)).toHaveLength(0);
    expect(await memberCount(clanId)).toBe(0);
    expect(await inviteIds(clanId)).toHaveLength(0);

    // And both former members are free again, which is the observable half of the same fact.
    expect(await callAsPlayer(member, "create_clan", ["After The Fall"])).toBe("");
    expect(await callAsPlayer(member, "disband_clan", [])).toBe("");
  });
});
