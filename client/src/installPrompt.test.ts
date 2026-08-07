import { describe, it, expect } from "vitest";
import { isIosDevice } from "./installPrompt";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const IPAD_IOS12 =
  "Mozilla/5.0 (iPad; CPU OS 12_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1 Mobile/15E148 Safari/604.1";
// iPadOS 13+ requests desktop sites by default and reports a Mac UA.
const IPAD_IOS17 =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";
const MAC_SAFARI = IPAD_IOS17;
const ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const WINDOWS_CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

describe("isIosDevice", () => {
  it("detects iPhone", () => {
    expect(isIosDevice(IPHONE, 5)).toBe(true);
  });

  it("detects iPad on iOS 12 from the UA alone", () => {
    expect(isIosDevice(IPAD_IOS12, 5)).toBe(true);
  });

  it("detects iPadOS 13+ behind the desktop Mac UA via touch points", () => {
    expect(isIosDevice(IPAD_IOS17, 5)).toBe(true);
  });

  it("does not flag a real Mac, which reports no touch points", () => {
    expect(isIosDevice(MAC_SAFARI, 0)).toBe(false);
  });

  it("does not flag Android", () => {
    expect(isIosDevice(ANDROID, 5)).toBe(false);
  });

  it("does not flag a Windows touch screen", () => {
    expect(isIosDevice(WINDOWS_CHROME, 10)).toBe(false);
  });
});
