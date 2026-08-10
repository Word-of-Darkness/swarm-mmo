import type { en } from "./en.js";

/**
 * The shape every locale's catalogue must have, taken from the English one.
 *
 * `const de: Catalog = { ... }` reports a missing key, an invented key, and a function
 * whose arity or argument types do not match, all at compile time. That is the whole
 * reason the catalogue is TypeScript rather than JSON: a runtime loader could not do it
 * without a codegen step.
 */
export type Catalog = { [K in keyof typeof en]: (typeof en)[K] };

/** A catalogue key. */
export type Key = keyof typeof en;
