/**
 * Reading and seeding the test world over SpacetimeDB's SQL endpoint.
 *
 * Every one of these grew independently inside a spec file and was then copied into the
 * next one that needed it. New specs import them from here instead. The existing specs
 * keep their local copies on purpose — consolidating them is a change of its own, and it
 * would touch a dozen files that this one has no other reason to open.
 */
import { expect, type Page } from "@playwright/test";
import { getServiceToken } from "./test-utils";

const TEST_SPACETIMEDB_PORT = 3001;
const TEST_DB_NAME = "swarm-mmo-test";
const SQL_URL = `http://127.0.0.1:${TEST_SPACETIMEDB_PORT}/v1/database/${TEST_DB_NAME}/sql`;

/** `owner_key` on an unowned planet or sun: 32 zero bytes, not a NULL. */
export const UNOWNED_KEY = "0".repeat(64);

/**
 * Read a column out of a SQL row.
 *
 * The endpoint returns rows as positional arrays, so a read has to know the column's index
 * in the SELECT that produced it. `name` is carried along for the object-shaped responses
 * older SpacetimeDB versions returned, and because `col(row, "probe_count", 3)` says what
 * index 3 is.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- SQL rows are dynamically shaped
export function col(row: any, name: string, index: number) {
  return Array.isArray(row) ? row[index] : row[name];
}

/**
 * Write through the SQL endpoint. The owner token is what authorizes it; unauthenticated
 * SQL is read-only.
 *
 * Throws rather than returning a status, because a seed is a precondition: an UPDATE that
 * silently fails leaves the test asserting against a world it never built, and those pass
 * for the wrong reason. Two rejections are worth knowing about before writing one —
 * a negative literal in a `SET` is refused outright (hence the positive parking
 * coordinates the meteorite spec uses), and so is a bare `-` anywhere in the expression.
 */
export async function execSql(sql: string): Promise<void> {
  const res = await fetch(SQL_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain", Authorization: `Bearer ${getServiceToken()}` },
    body: sql,
  });
  if (!res.ok) {
    throw new Error(`seed failed (${res.status}) for ${sql}\n${await res.text()}`);
  }
}

/**
 * Read through the SQL endpoint AS THE OWNER.
 *
 * `querySql` in test-utils.ts is unauthenticated, which is all a public table needs. A
 * private one (`planet_automation_schedule`, `player_private`) is invisible without the
 * owner token, and an unauthenticated read of it comes back as a rejection that
 * `querySql` flattens to `[]` — an empty result that reads exactly like "no rows".
 *
 * Rows come back positional, same as `querySql`; go through `col`.
 */
export async function querySqlAsOwner(sql: string): Promise<unknown[]> {
  const res = await fetch(SQL_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain", Authorization: `Bearer ${getServiceToken()}` },
    body: sql,
  });
  if (!res.ok) {
    throw new Error(`query failed (${res.status}) for ${sql}\n${await res.text()}`);
  }
  const json = (await res.json()) as { rows: unknown[] }[];
  return json.flatMap((r) => r.rows ?? []);
}

/**
 * A `ScheduleAt` column, in milliseconds.
 *
 * One level deeper than a bare `Timestamp`: the value arrives as `[variantTag, [micros]]`
 * because `ScheduleAt` is an enum of Interval and Time. Reading it with `timestampMs`
 * directly yields the variant tag, which is a small number that looks like a plausible
 * epoch offset right up until the assertion is written against it.
 */
export function scheduleAtMs(v: unknown): number {
  return timestampMs(Array.isArray(v) ? v[1] : v);
}

/** The identity the page resolved, asserted non-empty so a failure names its own cause. */
export async function identityOf(page: Page): Promise<string> {
  const hex = await page.evaluate(
    () => (window as unknown as { __testIdentity?: string }).__testIdentity || ""
  );
  expect(hex, "page never resolved an identity").toBeTruthy();
  return hex;
}

/**
 * Normalise an Identity to 64 bare lowercase hex characters.
 *
 * Three renderings have to meet here. The client hands one over bare and padded; the SQL
 * endpoint prefixes `0x`; and it prints the value, not the width, so the unowned identity
 * comes back as the single character `"0"` rather than 64 of them. Comparing any two of
 * those directly fails, and the last one fails in the direction that matters — a planet
 * that IS unowned reading as not equal to UNOWNED_KEY.
 */
export function hex(value: unknown): string {
  const raw = Array.isArray(value) ? String(value[0]) : String(value ?? "");
  return raw.replace(/^0x/i, "").toLowerCase().padStart(64, "0");
}

/** A SATS `Option` arrives as `[tag, value]`; tag 1 is `None` — and `[1, []]` is truthy. */
export function isNone(v: unknown): boolean {
  return Array.isArray(v) && v[0] === 1;
}

/** A SATS `Timestamp` arrives as a one-element array of microseconds. */
export function timestampMs(v: unknown): number {
  const micros = Array.isArray(v) ? Number(v[0]) : Number(v);
  return Math.floor(micros / 1000);
}
