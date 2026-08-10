// The HTML document every server-rendered page is wrapped in. One shell keeps the look
// consistent and the SEO tags correct in a single place.
//
// Attribute order in the head is deliberate and matches what the string templates emitted
// before the port: Preact serialises attributes in JSX source order, and a couple of the
// SEO tests assert on rendered substrings.
import { render } from "preact-render-to-string";
import type { ComponentChildren } from "preact";

import { COMPONENT_STYLE, SITE_STYLE } from "../styles.js";
import { CANONICAL_ORIGIN, DISCORD_URL, OG_IMAGE, OG_IMAGE_ALT, PLAY_PATH } from "../site.js";

/** Google Analytics (GA4). Kept identical to the tag in index.html so the
 *  server-rendered pages report into the same property. */
const ANALYTICS_INLINE = `
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());

  gtag('config', 'G-7LT5628ZMH');
`;

export interface DocumentProps {
  title: string;
  description: string;
  /** Path beginning with "/", used for the canonical URL and og:url. */
  canonicalPath: string;
  /** When false, emit noindex (used for the 404 page). Defaults to true. */
  index?: boolean;
  /** Extra head content, e.g. JSON-LD blocks. */
  head?: ComponentChildren;
  /** Extra CSS, appended after the shared stylesheet. */
  style?: string;
  /** Full-width content between the site header and <main>, e.g. a hero. */
  aboveMain?: ComponentChildren;
  /** Content before </body>, e.g. a deferred script tag. */
  bodyEnd?: ComponentChildren;
  /** The <main> body. */
  children?: ComponentChildren;
}

function Document({
  title,
  description,
  canonicalPath,
  index = true,
  head,
  style = "",
  aboveMain,
  bodyEnd,
  children,
}: DocumentProps) {
  const url = `${CANONICAL_ORIGIN}${canonicalPath}`;
  const robots = index ? "index, follow" : "noindex, follow";
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title}</title>
        <meta name="description" content={description} />
        <meta name="robots" content={robots} />
        <meta name="theme-color" content="#08080f" />
        <link rel="canonical" href={url} />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <meta property="og:type" content="website" />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={description} />
        <meta property="og:url" content={url} />
        <meta property="og:image" content={OG_IMAGE} />
        <meta property="og:image:secure_url" content={OG_IMAGE} />
        <meta property="og:image:type" content="image/png" />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta property="og:image:alt" content={OG_IMAGE_ALT} />
        <meta property="og:site_name" content="Swarm MMO" />
        <meta property="og:locale" content="en_US" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={title} />
        <meta name="twitter:description" content={description} />
        <meta name="twitter:image" content={OG_IMAGE} />
        <meta name="twitter:image:alt" content={OG_IMAGE_ALT} />
        {/* Not a text child: Preact escapes quotes in children, which would turn
            `content:" \2212"` into `content:&quot; \2212&quot;` and silently drop it. */}
        <style dangerouslySetInnerHTML={{ __html: SITE_STYLE + COMPONENT_STYLE + style }} />
        {head}
        <script async src="https://www.googletagmanager.com/gtag/js?id=G-7LT5628ZMH"></script>
        <script dangerouslySetInnerHTML={{ __html: ANALYTICS_INLINE }} />
      </head>
      <body>
        <header class="site">
          <a class="brand" href="/">
            SWARM MMO
          </a>
          <nav>
            <a href={PLAY_PATH}>Play</a>
            <a href="/wiki">Wiki</a>
            <a href="/leaderboard">Leaderboard</a>
          </nav>
        </header>
        {aboveMain}
        <main>{children}</main>
        <footer class="site">
          <a href={PLAY_PATH}>Play Swarm MMO</a> &middot; <a href="/wiki">Wiki</a> &middot;{" "}
          <a href="/leaderboard">Leaderboard</a> &middot;{" "}
          <a href={DISCORD_URL} rel="noopener">
            Discord
          </a>
        </footer>
        {bodyEnd}
      </body>
    </html>
  );
}

/** Render a full HTML document. The doctype is prepended; Preact renders from <html> down. */
export function renderDocument(props: DocumentProps): string {
  return `<!doctype html>${render(<Document {...props} />)}`;
}
