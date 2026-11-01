// Pure parts of the new-galaxy email announcement sent by server.ts: who it goes to and
// which deployment is allowed to send it at all.

import { DEFAULT_LOCALE, isLocale, type Locale } from "./i18n/locale.js";
import { isIndexableHost } from "./ssr/site.js";

export interface EmailRecipient {
  email: string;
  locale: Locale;
}

/**
 * The value inside a SpacetimeDB `Option` as the SQL endpoint encodes it: a sum of
 * `[0, value]` for `some` and `[1, []]` for `none`.
 */
function optionValue(raw: unknown): unknown {
  return Array.isArray(raw) && raw.length === 2 && raw[0] === 0 ? raw[1] : undefined;
}

/**
 * Rows of `SELECT pe.email, pp.locale ...` into recipients. An unset or unpublished locale
 * means English.
 */
export function parseEmailRecipients(data: unknown): EmailRecipient[] {
  if (!Array.isArray(data) || data.length === 0) return [];
  const rows = (data[0] as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows)) return [];
  const out: EmailRecipient[] = [];
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const email = typeof row[0] === "string" ? row[0] : "";
    const tag = optionValue(row[1]);
    if (email) out.push({ email, locale: isLocale(tag) ? tag : DEFAULT_LOCALE });
  }
  return out;
}

/**
 * Whether the deployment at `publicUrl` may mail players about its new galaxies.
 *
 * Only the live site may. Staging runs the same image against its own database, so its
 * galaxies are not in the live game, and the unsubscribe link in its mail clears the flag
 * in the staging database rather than the live one.
 */
export function announcesNewGalaxies(publicUrl: string | undefined): boolean {
  if (!publicUrl) return false;
  try {
    return isIndexableHost(new URL(publicUrl).host);
  } catch {
    return false;
  }
}
