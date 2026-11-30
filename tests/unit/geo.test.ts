import { describe, expect, it } from "vitest";
import { distanceM, isUsableFix } from "@/lib/geo";

describe("geo", () => {
  it("distanceM is about 100 m for 0.0009 degrees of latitude", () => {
    expect(distanceM({ lat: 35.174, lng: 33.364 }, { lat: 35.1749, lng: 33.364 })).toBeCloseTo(100, -1);
  });
  it("isUsableFix accepts accuracy up to 75 m", () => {
    expect(isUsableFix(75)).toBe(true);
    expect(isUsableFix(76)).toBe(false);
  });
});
