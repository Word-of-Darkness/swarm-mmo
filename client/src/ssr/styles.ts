// The stylesheet for every server-rendered page, kept as one module so the three blocks
// that used to live next to the code they styled (layout.ts, components.ts, landing.ts)
// are in one place.
//
// Inlined into a single <style> in the document head rather than served as a file: the
// whole thing is a few kilobytes, and these are crawlable marketing pages where the first
// visit is the one that matters, so a render-blocking round trip costs more than the bytes.
// A file under public/ would also not be content-hashed, inheriting the same manual ?v=
// cache-busting chore that OG_IMAGE already carries.
//
// These are emitted with dangerouslySetInnerHTML, never as JSX text children: as a child,
// Preact escapes quotes, and `content:" \2212"` in the FAQ marker would silently turn into
// `content:&quot; \2212&quot;` and stop applying.

/** Document chrome: typography, header, footer, tables, cards. */
export const SITE_STYLE = `
  *{margin:0;padding:0;box-sizing:border-box}
  html{color-scheme:dark}
  body{background:#08080f;color:#c0c0d0;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;line-height:1.6;-webkit-font-smoothing:antialiased}
  a{color:#00e5ff;text-decoration:none}
  a:hover{text-decoration:underline}
  header.site{position:sticky;top:0;z-index:10;display:flex;gap:20px;align-items:center;padding:14px 20px;background:rgba(8,8,15,.9);backdrop-filter:blur(6px);border-bottom:1px solid #1a1a30;font-size:.9rem}
  header.site .brand{font-weight:700;letter-spacing:.08em;color:#fff}
  header.site nav{display:flex;gap:18px;margin-left:auto}
  header.site .lang{margin-left:18px;padding-left:18px;border-left:1px solid #1a1a30;display:flex;align-items:center;gap:10px}
  header.site .lang select{background:transparent;color:#00e5ff;border:1px solid #1a1a30;border-radius:4px;padding:4px 6px;font:inherit;font-size:.85rem;cursor:pointer}
  header.site .lang select:hover,header.site .lang select:focus-visible{border-color:#00e5ff}
  /* The picker sits on a dark surface, so its own popup has to be told the same, or the
     options render as black text on black in a dark-scheme browser. */
  header.site .lang option{background:#08080f;color:#c0c0d0}
  header.site .lang noscript{display:flex;gap:10px}
  /* Visible to a screen reader, not on screen: the select has a visible label only in the
     sense that its current value names the language. */
  .sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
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
  @media(max-width:600px){header.site{gap:12px;padding:12px 14px}header.site nav{gap:12px}header.site .lang{margin-left:12px;padding-left:12px}main{padding:24px 16px 48px}}
`;

/** The shared blocks: play buttons, fact strip, scene tiles, FAQ rows. */
export const COMPONENT_STYLE = `
  /* Play buttons. .cta is the outlined one that already existed; .play is the
     filled, oversized one the landing page leads with. Same cyan, same radius. */
  .play{display:inline-flex;align-items:center;gap:14px;margin:8px 0 4px;padding:1.1rem 3.4rem;border:1px solid #00e5ff;border-radius:4px;background:#00e5ff;color:#04040a;font-size:clamp(1.3rem,3.4vw,1.8rem);font-weight:900;letter-spacing:.2em;box-shadow:0 12px 44px -14px rgba(0,229,255,.85)}
  .play:hover,.play:focus-visible{background:#5cf0ff;text-decoration:none}
  .play .tri{width:0;height:0;border-left:16px solid #04040a;border-top:10px solid transparent;border-bottom:10px solid transparent}
  /* Facts row under a hero. Same 1px rules as the tables. */
  .facts{display:grid;grid-template-columns:repeat(4,1fr);border-top:1px solid #1a1a30;border-bottom:1px solid #1a1a30;background:rgba(10,10,20,.85)}
  .facts>div{padding:14px 20px;border-left:1px solid #1a1a30}
  .facts>div:first-child{border-left:0}
  .facts dt{color:#667;font-size:.72rem;text-transform:uppercase;letter-spacing:.06em}
  .facts dd{color:#dfe;font-weight:600;margin-top:2px;font-size:.95rem}
  /* Live scene tiles, framed like .card. */
  .tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:16px 0 24px}
  .tile{border:1px solid #1a1a30;border-radius:6px;overflow:hidden}
  .tile canvas{display:block;width:100%;height:150px;border-bottom:1px solid #1a1a30}
  .tile .t{color:#fff;font-weight:600;padding:12px 14px 0}
  .tile .d{color:#778;font-size:.85rem;padding:2px 14px 14px}
  /* FAQ rows. */
  details{border-bottom:1px solid #1a1a30;padding:12px 0}
  summary{cursor:pointer;color:#dfe;font-weight:600;list-style:none}
  summary::-webkit-details-marker{display:none}
  summary::after{content:" +";color:#00e5ff}
  details[open] summary::after{content:" \\2212"}
  details p{margin:8px 0 0;color:#99a}
  @media(max-width:640px){
    .facts{grid-template-columns:1fr 1fr}
    .facts>div:nth-child(3){border-left:0}
    .facts>div:nth-child(n+3){border-top:1px solid #1a1a30}
    .tiles{grid-template-columns:1fr}
    .tile canvas{height:190px}
  }
`;

/** Hero band above the prose column: the live battle, a wordmark, the play button. */
export const LANDING_STYLE = `
  .hero{position:relative;overflow:hidden;border-bottom:1px solid #1a1a30}
  .hero canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
  .hero .vignette,.hero .scrim{position:absolute;inset:0;pointer-events:none}
  .hero .vignette{background:radial-gradient(ellipse at 50% 45%,rgba(8,8,15,0) 32%,rgba(8,8,15,.66) 100%)}
  .hero .scrim{background:linear-gradient(to top,rgba(8,8,15,.97) 0%,rgba(8,8,15,.88) 24%,rgba(8,8,15,.52) 56%,rgba(8,8,15,.08) 84%)}
  .hero .inner{position:relative;z-index:2;max-width:760px;margin:0 auto;padding:clamp(56px,11vh,104px) 20px clamp(30px,6vh,46px);text-align:center}
  .hero h1{font-size:clamp(2.6rem,9vw,4.6rem);font-weight:900;letter-spacing:.18em;text-indent:.18em;color:#00e5ff;margin-bottom:10px;text-shadow:0 0 .3em rgba(0,229,255,.45),0 0 .9em rgba(0,229,255,.2)}
  .hero h1 .sub{display:block;margin-top:.34em;font-size:clamp(.95rem,2.4vw,1.15rem);font-weight:500;letter-spacing:.02em;text-indent:0;color:#c0c0d0;text-shadow:none}
  .hero h1 .sub b{color:#fff;font-weight:600}
  .play-note{color:#889;font-size:.85rem}
  .play-note a{color:#778}
  .closer{text-align:center;margin-top:40px;padding-top:28px;border-top:1px solid #1a1a30}
  .closer h2{margin-top:0}
`;
