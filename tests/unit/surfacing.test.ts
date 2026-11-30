import { describe, expect, it } from "vitest";
import { chooseSurfaced } from "@/lib/surfacing";

const M = 111195; // metres per degree of latitude (sphere used by distanceM)
const ORIGIN = { lat: 35.174, lng: 33.364 };
const at = (northM: number, id: string, radius_m = 100) => ({ id, lat: ORIGIN.lat + northM / M, lng: ORIGIN.lng, radius_m });
const fix = (accuracyM = 10) => ({ ...ORIGIN, accuracyM });
const none = new Set<string>();

describe("chooseSurfaced", () => {
  it("accuracy 120 m keeps current", () => {
    expect(chooseSurfaced({ fix: fix(120), places: [at(10, "A")], current: "B", alreadySurfaced: none })).toBe("B");
    expect(chooseSurfaced({ fix: fix(120), places: [at(10, "A")], current: null, alreadySurfaced: none })).toBeNull();
  });
  it("inside A only: returns A", () => {
    expect(chooseSurfaced({ fix: fix(), places: [at(40, "A"), at(250, "B")], current: null, alreadySurfaced: none })).toBe("A");
  });
  it("inside A and B, B nearer by 5 m, current A: stays A", () => {
    const places = [at(40, "A"), at(35, "B")];
    expect(chooseSurfaced({ fix: fix(), places, current: "A", alreadySurfaced: none })).toBe("A");
  });
  it("inside A and B, B nearer by 30 m, current A: switches to B", () => {
    const places = [at(60, "A"), at(30, "B")];
    expect(chooseSurfaced({ fix: fix(), places, current: "A", alreadySurfaced: none })).toBe("B");
  });
  it("A already surfaced and not current: returns null", () => {
    expect(chooseSurfaced({ fix: fix(), places: [at(40, "A")], current: null, alreadySurfaced: new Set(["A"]) })).toBeNull();
  });
  it("an already surfaced place stays when it is current", () => {
    expect(chooseSurfaced({ fix: fix(), places: [at(40, "A")], current: "A", alreadySurfaced: new Set(["A"]) })).toBe("A");
  });
  it("outside every radius: returns null", () => {
    expect(chooseSurfaced({ fix: fix(), places: [at(150, "A"), at(200, "B", 50)], current: "A", alreadySurfaced: none })).toBeNull();
  });
  it("uses each place's own radius", () => {
    expect(chooseSurfaced({ fix: fix(), places: [at(150, "A", 200)], current: null, alreadySurfaced: none })).toBe("A");
  });
});
