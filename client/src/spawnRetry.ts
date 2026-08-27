/**
 * The one transient refusal a spawn or respawn can get, and how to wait it out.
 *
 * When the world is full the server provisions a fresh galaxy out of band (its maintenance
 * loop) and refuses the spawn with a "being generated" error until it is ready. That is
 * not a failure, so both places that ask for a home (entry in App.tsx, Restart in the
 * User panel) retry it on this cadence rather than showing an error.
 */

/** Substring of the server's transient "world is being generated" error. */
export const WORLD_GENERATING_MARKER = "being generated";
export const SPAWN_RETRY_MS = 2000;
/** ~80 s of retries: a fresh galaxy generates in a few seconds, this is generous headroom. */
export const SPAWN_MAX_RETRIES = 40;

export function isWorldGenerating(message: string): boolean {
  return message.includes(WORLD_GENERATING_MARKER);
}
