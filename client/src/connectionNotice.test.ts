import { describe, it, expect } from "vitest";
import { connectionNotice } from "./connectionNotice";

const DELAY = 2000;

describe("connectionNotice", () => {
  it("is ok while ready, regardless of how long that has been true", () => {
    expect(connectionNotice("ready", true, 999_999, DELAY)).toBe("ok");
    expect(connectionNotice("ready", false, 0, DELAY)).toBe("ok");
  });

  it("stays ok through a blip shorter than the delay", () => {
    expect(connectionNotice("offline", true, 300, DELAY)).toBe("ok");
    expect(connectionNotice("connecting", true, DELAY - 1, DELAY)).toBe("ok");
  });

  it("says reconnecting once the delay has passed and the browser is online", () => {
    expect(connectionNotice("offline", true, DELAY, DELAY)).toBe("reconnecting");
    expect(connectionNotice("offline", true, 2500, DELAY)).toBe("reconnecting");
    expect(connectionNotice("connecting", true, 2500, DELAY)).toBe("reconnecting");
  });

  it("says offline once the delay has passed and the browser itself is offline", () => {
    expect(connectionNotice("connecting", false, 2500, DELAY)).toBe("offline");
    expect(connectionNotice("offline", false, 2500, DELAY)).toBe("offline");
  });

  it("does not show offline copy during a short blip even with the browser offline", () => {
    expect(connectionNotice("offline", false, 300, DELAY)).toBe("ok");
  });
});
