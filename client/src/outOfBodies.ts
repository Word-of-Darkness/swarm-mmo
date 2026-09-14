/**
 * Whether the local player holds nothing at all: no planets, no suns, no black hole, no
 * base and no comet. Losing your last planet is not an end state (see `restart_player`'s
 * doc comment server-side and the note above `resolve_galaxy_collapse`'s recount loop) —
 * a player in this state can still rebuild from a sun or simply restart, but nothing tells
 * them that unless something asks this question and shows them the door.
 *
 * `planetCount` and `sunCount` come from the player row (server-maintained by
 * `recount_planets`/`recount_suns`, never a live scan), and are what `holdsNothing` should
 * read rather than the viewport-scoped `planet`/`sun2` caches — see `useOutOfBodies.ts` for
 * why. Black holes, bases and comets have no counter on the player row, so those three are
 * booleans, resolved by scanning the whole-table subscriptions the client already holds.
 */
export type Holdings = {
  planetCount: number;
  sunCount: number;
  ownsBlackHole: boolean;
  ownsBase: boolean;
  ownsComet: boolean;
};

/**
 * `null` means the player's row (or the tables `Holdings` is built from) has not arrived
 * yet, which is not the same as holding nothing — the same "absent means wait" guard
 * `PatchNotesPanel` uses for `player_private`. Only a `Holdings` actually observed to be
 * all-empty says "nothing".
 */
export function holdsNothing(holdings: Holdings | null): boolean {
  if (holdings === null) return false;
  return (
    holdings.planetCount === 0 &&
    holdings.sunCount === 0 &&
    !holdings.ownsBlackHole &&
    !holdings.ownsBase &&
    !holdings.ownsComet
  );
}
