/**
 * A JSON-LD block for the document head.
 *
 * `</` is escaped because a string inside the JSON containing it would otherwise close the
 * script element early and spill the rest of the document into text. The JSON is injected
 * rather than passed as a child: as a child Preact would escape the quotes and the block
 * would stop parsing as JSON.
 */
export function JsonLd({ data }: { data: unknown }) {
  const json = JSON.stringify(data).replace(/<\//g, "<\\/");
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
