import { describe, expect, it } from "vitest";
import { classifyPortHolders, OWN_PROCESS, type PortHolder } from "./port-owner";

// The real-world collision this module exists to prevent: Docker Desktop's backend and the
// e2e Express server both listening on 8081. See `port-owner.ts` for the story.
const DOCKER_BACKEND: PortHolder = {
  pid: 75521,
  command: "/Applications/Docker.app/Contents/MacOS/com.docker.backend services",
};
const E2E_EXPRESS: PortHolder = { pid: 72804, command: "node dist-server/server.js" };
const E2E_VITE: PortHolder = {
  pid: 12345,
  command: "node /repo/client/node_modules/.bin/vite --port 5174 --strictPort",
};
const E2E_SPACETIMEDB: PortHolder = {
  pid: 72703,
  command: "/Users/x/.local/share/spacetime/bin/current/spacetimedb-standalone start",
};

const SELF = { pid: 999, ppid: 998 };

describe("classifyPortHolders", () => {
  it("kills a holder matching the expected command and leaves a foreign one alone", () => {
    const verdict = classifyPortHolders([E2E_EXPRESS, DOCKER_BACKEND], OWN_PROCESS.express, SELF);
    expect(verdict.kill).toEqual([E2E_EXPRESS.pid]);
    expect(verdict.foreign).toEqual([DOCKER_BACKEND]);
  });

  it("never kills a port whose only holder is foreign", () => {
    const verdict = classifyPortHolders([DOCKER_BACKEND], OWN_PROCESS.express, SELF);
    expect(verdict.kill).toEqual([]);
    expect(verdict.foreign).toEqual([DOCKER_BACKEND]);
  });

  it("matches the vite and spacetimedb patterns against their own processes", () => {
    expect(classifyPortHolders([E2E_VITE], OWN_PROCESS.vite, SELF)).toEqual({
      kill: [E2E_VITE.pid],
      foreign: [],
    });
    expect(classifyPortHolders([E2E_SPACETIMEDB], OWN_PROCESS.spacetimedb, SELF)).toEqual({
      kill: [E2E_SPACETIMEDB.pid],
      foreign: [],
    });
  });

  it("excludes the caller's own pid and parent pid instead of classifying them", () => {
    const self: PortHolder = { pid: SELF.pid, command: "node playwright-worker" };
    const parent: PortHolder = { pid: SELF.ppid, command: "node playwright" };
    const verdict = classifyPortHolders([self, parent], OWN_PROCESS.express, SELF);
    expect(verdict.kill).toEqual([]);
    expect(verdict.foreign).toEqual([]);
  });

  it("returns an empty verdict for an empty holder list", () => {
    expect(classifyPortHolders([], OWN_PROCESS.express, SELF)).toEqual({ kill: [], foreign: [] });
  });
});
