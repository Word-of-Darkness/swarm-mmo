import { defineConfig } from "vite";

/**
 * Bundles the Express server into a single ESM file for the runtime image, which runs it
 * with plain `node`.
 *
 * The image used to run `server.ts` through tsx instead, which meant a TypeScript
 * transpiler resident in the production process for the life of the container, and a
 * Dockerfile that copied the server's TypeScript sources across file by file — a list that
 * had to be kept in step with the import graph by hand.
 *
 * A bundler rather than `tsc`: `src/generated` is written by `spacetime generate` and uses
 * extensionless relative imports, which a bundler resolves and plain Node ESM does not.
 * Bundling also settles the packaging question, since the output is one file with no local
 * imports left to copy.
 *
 * Dependencies stay external — Vite's SSR build externalizes bare imports by default, and
 * the runtime stage installs them with `npm ci --omit=dev`. Only first-party code is
 * inlined.
 *
 * Types are not checked here (no bundler checks them); `tsc -p tsconfig.server.json` does
 * that, and `npm run build` runs both.
 */
export default defineConfig({
  // `public/` is the frontend's, and the browser build already copies it into dist. Left on,
  // this would duplicate every icon and the service worker into the server output too.
  publicDir: false,
  // The pages under src/ssr are Preact, not the React that runs the game. Oxc would otherwise
  // take the runtime from whichever tsconfig it resolves per file, so it is named here as well
  // as in src/ssr/tsconfig.json; neither is left load-bearing on its own.
  oxc: {
    jsx: { runtime: "automatic", importSource: "preact" },
  },
  build: {
    ssr: "server.ts",
    outDir: "dist-server",
    emptyOutDir: true,
    // Matches the runtime image's `node:22-slim`, so nothing is downlevelled needlessly.
    target: "node22",
    // Left readable: this is a server bundle nobody downloads, and a legible stack trace
    // is worth more here than a smaller file.
    minify: false,
    sourcemap: true,
    rollupOptions: {
      // `/app/server.js`, the same path the tsx entrypoint used, so `import.meta.url` still
      // resolves the .env file to `/app/../.env`.
      output: { entryFileNames: "server.js" },
    },
  },
});
