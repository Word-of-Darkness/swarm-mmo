// Strings with a layout budget.
//
// Some UI has no room to grow. An icon button curves its label along the lower rim, and a
// word that does not fit is not clipped or wrapped: it runs off the arc and the button
// looks broken. English happens to be short enough that the constraint has never bitten,
// which is exactly why it needs writing down before a translation exists.
//
// The budget is attached to a key prefix rather than to a call site, so a translator can
// see it from the key they are editing without reading IconButton.tsx. i18n.test.ts
// enforces it across every published locale, and against the pseudo-locale, whose ~40%
// expansion is what proves the budget is real rather than an accident of English.

/** Characters that read cleanly on an icon button's arc at the default size. */
export const RIM_MAX_CHARS = 9;

/** Key prefix -> maximum rendered length. */
export const LENGTH_LIMITS: Record<string, number> = {
  "rim.": RIM_MAX_CHARS,
};
