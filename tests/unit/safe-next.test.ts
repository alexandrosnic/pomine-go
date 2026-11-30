import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/safe-next";

describe("safeNext", () => {
  it("keeps same-site relative paths", () => {
    expect(safeNext("/add/place")).toBe("/add/place");
    expect(safeNext("/place/1?x=2#y")).toBe("/place/1?x=2#y");
  });
  it("falls back to / for anything else", () => {
    for (const bad of [null, undefined, "", "add", "//evil.com", "/\\evil.com", "https://evil.com", "http://x", "javascript:alert(1)", "/a\nb", "/\\/evil.com"]) {
      expect(safeNext(bad as string | null | undefined), String(bad)).toBe("/");
    }
  });
});
