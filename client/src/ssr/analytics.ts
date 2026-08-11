// The Google Analytics (GA4) tag, in one place for both halves of the site: the SSR
// document shell (components/Document.tsx) and the SPA shell (index.html, which gets it
// injected by the plugin in vite.config.ts).
//
// The snippet loads gtag.js only on the production hostnames. Everything else -- the Vite
// dev server, the Express server on localhost, the Playwright suite, a preview deploy on
// another domain -- defines `gtag` as a no-op that pushes to dataLayer and stops there. A
// full e2e run walks the whole site and would otherwise report a few hundred pageviews and
// several sessions into the live property, which is what made the numbers useless.
//
// The host check runs in the browser rather than at build time on purpose: Express serves
// the same production build locally and in CI, so a build-time flag would not tell the two
// apart.

export const GA_MEASUREMENT_ID = "G-7LT5628ZMH";

/** Apex plus any subdomain. Also matches www, which is where the canonical points. */
export const ANALYTICS_HOST_PATTERN = String.raw`/(^|\.)swarm-mmo\.com$/`;

/** Inline script, no <script> wrapper. Injected verbatim into both shells. */
export const ANALYTICS_INLINE = `
(function () {
  window.dataLayer = window.dataLayer || [];
  function gtag() { dataLayer.push(arguments); }
  window.gtag = gtag;
  if (!${ANALYTICS_HOST_PATTERN}.test(location.hostname)) return;
  gtag('js', new Date());
  gtag('config', '${GA_MEASUREMENT_ID}');
  var loader = document.createElement('script');
  loader.async = true;
  loader.src = 'https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}';
  document.head.appendChild(loader);
})();
`;
