import type { JSX } from "preact";

/**
 * The one sanctioned escape hatch for trusted HTML that is authored as markup rather than
 * as components: wiki bodies, FAQ answers carrying <a> tags, and inline <style>/<script>.
 *
 * Everything else goes through JSX and is escaped automatically. Keeping the raw path
 * explicit and named means the places that bypass escaping are greppable, which the
 * previous manual escapeHtml() could not offer (two call sites interpolated raw and there
 * was nothing to grep for).
 *
 * Preact has no wrapper-free innerHTML, so this always emits an element. `as` picks it.
 */
export function Raw({
  html,
  as: Tag = "div",
  class: className,
}: {
  html: string;
  as?: keyof JSX.IntrinsicElements;
  class?: string;
}) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const T = Tag as any;
  return <T class={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
