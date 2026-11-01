// Pure parts of the new-galaxy email announcement sent by server.ts.

import { DEFAULT_LOCALE, isLocale, type Locale } from "./i18n/locale.js";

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

