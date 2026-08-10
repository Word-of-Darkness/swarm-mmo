import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { DEFAULT_LOCALE, LOCALES } from './src/ssr/i18n/locales'

const expressPort = process.env.VITE_TEST_EXPRESS_PORT || '8080';
const spacetimePort = process.env.VITE_SPACETIMEDB_URL
  ? new URL(process.env.VITE_SPACETIMEDB_URL.replace('ws://', 'http://')).port || '3000'
  : '3000';

// Every non-default locale serves its pages under its own prefix, and those pages are
// rendered by Express. Built from LOCALES rather than listed, so publishing a language
// does not leave `npm run dev` 404ing on it.
//
// A regex key, so /de matches /de and /de/... but not a path that merely starts with
// those two letters.
const localeProxies = Object.fromEntries(
  LOCALES.filter((locale) => locale !== DEFAULT_LOCALE).map((locale) => [
    `^/${locale}(/|$)`,
    { target: `http://localhost:${expressPort}`, changeOrigin: true },
  ]),
);

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  test: {
    include: ['src/**/*.test.ts'],
  },
  server: {
    proxy: {
      '/api': {
        target: `http://localhost:${expressPort}`,
        changeOrigin: true,
      },
      // Server-rendered crawlable pages live on the Express server. Proxy them in
      // dev so the Help button (opens /wiki) and these URLs work with `npm run dev`.
      '/wiki': {
        target: `http://localhost:${expressPort}`,
        changeOrigin: true,
      },
      '/leaderboard': {
        target: `http://localhost:${expressPort}`,
        changeOrigin: true,
      },
      '/sitemap.xml': {
        target: `http://localhost:${expressPort}`,
        changeOrigin: true,
      },
      '/v1': {
        target: `http://localhost:${spacetimePort}`,
        changeOrigin: true,
        ws: true,
      },
      ...localeProxies,
    },
  },
})
