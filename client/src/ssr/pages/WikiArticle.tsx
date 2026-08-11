// A single wiki sub-page. The body is hand-authored HTML (intentional <b>/<table>) and is
// injected raw; everything around it is components.
//
// The <Raw> wrapper adds a <div class="prose"> the string version did not have. That is
// safe here: no stylesheet rule selects a direct child of <main>, the h1 and lead stay
// outside the wrapper so `h1+p.lead` still matches, and .siblings' top margin collapses
// through a wrapper that has no border or padding.
import { renderDocument } from "../components/Document.js";
import { ReadNext } from "../components/blocks.js";
import { Raw } from "../components/Raw.js";
import { useSite } from "../components/site-context.js";
import { pathFor } from "../routes.js";
import type { Locale } from "../i18n/locales.js";
import type { WikiPage } from "../types.js";

function Siblings({ pages }: { pages: WikiPage[] }) {
  const { locale, t } = useSite();
  return (
    <ReadNext
      label={t.wiki.readNext}
      links={[
        ...pages.map((p) => ({
          href: pathFor(locale, { kind: "wiki-article", page: p.page }),
          label: p.nav,
        })),
        { href: pathFor(locale, { kind: "wiki-hub" }), label: t.wiki.allTopics },
      ]}
    />
  );
}

export function renderWikiArticle(
  locale: Locale,
  page: WikiPage,
  related: WikiPage[],
): string {
  return renderDocument({
    locale,
    id: { kind: "wiki-article", page: page.page },
    title: page.title,
    description: page.description,
    children: (
      <>
        <h1>{page.heading}</h1>
        {page.lead ? <Raw as="p" class="lead" html={page.lead} /> : null}
        <Raw class="prose" html={page.body} />
        <Siblings pages={related} />
      </>
    ),
  });
}
