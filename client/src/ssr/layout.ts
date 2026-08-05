// Shared server-rendered HTML shell for the crawlable pages (/wiki, /leaderboard,
// 404). One layout keeps the look consistent and the SEO tags correct in a single
// place. These modules are imported only by the Express server (never bundled into
// the client), and must avoid Node globals so they typecheck under the app tsconfig.

/** Canonical origin. The apex 301s here, so every canonical signal points at www. */
export const CANONICAL_ORIGIN = "https://www.swarm-mmo.com";

const DISCORD_URL = "https://discord.gg/82mEuFVGdN";

/**
 * Share card. The ?v= suffix is a cache-buster: link-preview platforms cache by
 * image URL, so new art at the same path would keep showing the old card. Bump it
 * whenever public/og-image.png is regenerated, and keep it in sync with the
 * og:image tags in index.html.
 */
const OG_IMAGE = `${CANONICAL_ORIGIN}/og-image.png?v=2`;
const OG_IMAGE_ALT =
  "Swarm MMO battle: probe swarms from three players converging on a defended sun.";

/** Escape untrusted text (e.g. player/clan names) for safe HTML interpolation. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface PageOptions {
  title: string;
  description: string;
  /** Path beginning with "/", used for the canonical URL and og:url. */
  canonicalPath: string;
  /** Trusted HTML for the <main> body. */
  bodyHtml: string;
  /** When false, emit noindex (used for the 404 page). Defaults to true. */
  index?: boolean;
}

/** Google Analytics (GA4). Kept identical to the tag in index.html so the
 *  server-rendered pages report into the same property. */
const ANALYTICS = `<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-7LT5628ZMH"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());

  gtag('config', 'G-7LT5628ZMH');
</script>`;

const STYLE = `
  *{margin:0;padding:0;box-sizing:border-box}
  html{color-scheme:dark}
  body{background:#08080f;color:#c0c0d0;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;line-height:1.6;-webkit-font-smoothing:antialiased}
  a{color:#00e5ff;text-decoration:none}
  a:hover{text-decoration:underline}
  header.site{position:sticky;top:0;z-index:10;display:flex;gap:20px;align-items:center;padding:14px 20px;background:rgba(8,8,15,.9);backdrop-filter:blur(6px);border-bottom:1px solid #1a1a30;font-size:.9rem}
  header.site .brand{font-weight:700;letter-spacing:.08em;color:#fff}
  header.site nav{display:flex;gap:18px;margin-left:auto}
  main{max-width:760px;margin:0 auto;padding:32px 20px 64px}
  h1{color:#fff;font-size:1.9rem;font-weight:600;letter-spacing:.02em;margin-bottom:8px}
  h2{color:#00e5ff;font-size:1.15rem;font-weight:600;margin:32px 0 10px}
  h1+p.lead{color:#99a;font-size:1.02rem;margin-bottom:8px}
  p{margin:0 0 14px}
  ul,ol{margin:0 0 14px 22px}
  li{margin:4px 0}
  b,strong{color:#dfe;font-weight:600}
  table{width:100%;border-collapse:collapse;margin:12px 0 24px;font-size:.92rem}
  th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #1a1a30}
  th{color:#667;font-weight:400;font-size:.78rem;text-transform:uppercase;letter-spacing:.04em}
  td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}
  td.rank{color:#556;text-align:right;width:44px}
  .cta{display:inline-block;margin:8px 0 4px;padding:.7rem 2.4rem;border:1px solid #00e5ff;border-radius:4px;color:#00e5ff;letter-spacing:.1em}
  .cta:hover{background:rgba(0,229,255,.12);text-decoration:none}
  .cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px;margin:16px 0 24px}
  .card{display:block;padding:14px 16px;border:1px solid #1a1a30;border-radius:6px}
  .card:hover{border-color:#00e5ff;text-decoration:none}
  .card .t{color:#fff;font-weight:600;margin-bottom:2px}
  .card .d{color:#778;font-size:.85rem}
  .muted{color:#667;font-size:.85rem}
  .siblings{margin-top:32px;padding-top:16px;border-top:1px solid #1a1a30;font-size:.9rem}
  footer.site{max-width:760px;margin:0 auto;padding:24px 20px 48px;border-top:1px solid #1a1a30;color:#556;font-size:.85rem}
  footer.site a{color:#778}
  @media(max-width:600px){header.site{gap:12px;padding:12px 14px}header.site nav{gap:12px}main{padding:24px 16px 48px}}
`;

/** Render a full HTML document around trusted body HTML. */
export function renderPage(opts: PageOptions): string {
  const { title, description, canonicalPath, bodyHtml, index = true } = opts;
  const url = `${CANONICAL_ORIGIN}${canonicalPath}`;
  const robots = index ? "index, follow" : "noindex, follow";
  const desc = escapeHtml(description);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<meta name="description" content="${desc}" />
<meta name="robots" content="${robots}" />
<meta name="theme-color" content="#08080f" />
<link rel="canonical" href="${url}" />
<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
<meta property="og:type" content="website" />
<meta property="og:title" content="${escapeHtml(title)}" />
<meta property="og:description" content="${desc}" />
<meta property="og:url" content="${url}" />
<meta property="og:image" content="${OG_IMAGE}" />
<meta property="og:image:secure_url" content="${OG_IMAGE}" />
<meta property="og:image:type" content="image/png" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="${OG_IMAGE_ALT}" />
<meta property="og:site_name" content="Swarm MMO" />
<meta property="og:locale" content="en_US" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${escapeHtml(title)}" />
<meta name="twitter:description" content="${desc}" />
<meta name="twitter:image" content="${OG_IMAGE}" />
<meta name="twitter:image:alt" content="${OG_IMAGE_ALT}" />
<style>${STYLE}</style>
${ANALYTICS}
</head>
<body>
<header class="site">
<a class="brand" href="/">SWARM MMO</a>
<nav>
<a href="/">Play</a>
<a href="/wiki">Wiki</a>
<a href="/leaderboard">Leaderboard</a>
</nav>
</header>
<main>
${bodyHtml}
</main>
<footer class="site">
<a href="/">Play Swarm MMO</a> &middot; <a href="/wiki">Wiki</a> &middot; <a href="/leaderboard">Leaderboard</a> &middot; <a href="${DISCORD_URL}" rel="noopener">Discord</a>
</footer>
</body>
</html>`;
}
