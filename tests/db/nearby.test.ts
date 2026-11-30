import { beforeEach, describe, expect, it } from "vitest";
import { asAnon, asService, asUser, resetDb, userId } from "./helpers";

const svc = asService();
const LNG = 33.364;
const LAT = 35.174;

function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = 6371008.8;
  const rad = (d: number) => (d * Math.PI) / 180;
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(a));
}

// a place `metres` due north of the test point
async function placeNorth(metres: number, over: Record<string, unknown> = {}) {
  const lat = LAT + metres / 111195;
  const { data, error } = await svc
    .from("places")
    .insert({
      source: "osm",
      source_ref: crypto.randomUUID(),
      names: { en: `Place ${metres}` },
      location: `SRID=4326;POINT(${LNG} ${lat})`,
      ...over,
    })
    .select()
    .single();
  if (error) throw error;
  return { id: data.id as string, lat };
}

async function piece(placeId: string, authorId: string, over: Record<string, unknown> = {}) {
  const { data, error } = await svc
    .from("pieces")
    .insert({ place_id: placeId, author_id: authorId, original_lang: "en", original_text: "Hi", ...over })
    .select()
    .single();
  if (error) throw error;
  return data.id as string;
}

beforeEach(resetDb);

describe("places_nearby", () => {
  it("returns places within 300 m ordered by distance, with true distances", async () => {
    const far = await placeNorth(500);
    const mid = await placeNorth(210);
    const near = await placeNorth(40);
    const { data, error } = await asAnon().rpc("places_nearby", { p_lat: LAT, p_lng: LNG });
    expect(error).toBeNull();
    expect(data.map((p: { id: string }) => p.id)).toEqual([near.id, mid.id]);
    expect(data.map((p: { id: string }) => p.id)).not.toContain(far.id);
    for (const [row, p] of [[data[0], near], [data[1], mid]] as const) {
      expect(Math.abs(row.distance_m - haversine(LAT, LNG, p.lat, LNG))).toBeLessThan(2);
      expect(row.lat).toBeCloseTo(p.lat, 6);
      expect(row.lng).toBeCloseTo(LNG, 6);
      expect(row.radius_m).toBe(100);
      expect(row.source).toBe("osm");
    }
  });

  it("honours a custom radius", async () => {
    await placeNorth(40);
    const mid = await placeNorth(210);
    const { data } = await asAnon().rpc("places_nearby", { p_lat: LAT, p_lng: LNG, p_radius_m: 1000 });
    expect(data).toHaveLength(2);
    expect(data[1].id).toBe(mid.id);
  });

  it("omits a hidden place", async () => {
    const shown = await placeNorth(40);
    await placeNorth(60, { hidden: true });
    const { data } = await asAnon().rpc("places_nearby", { p_lat: LAT, p_lng: LNG });
    expect(data.map((p: { id: string }) => p.id)).toEqual([shown.id]);
  });

  it("piece_count counts visible pieces only", async () => {
    const author = await userId(await asUser("alice"));
    const p = await placeNorth(40);
    await piece(p.id, author);
    await piece(p.id, author);
    await piece(p.id, author, { hidden: true });
    const { data } = await asAnon().rpc("places_nearby", { p_lat: LAT, p_lng: LNG });
    expect(data[0].piece_count).toBe(2);
  });
});

describe("places_in_bounds", () => {
  it("returns visible places inside the box only, with piece counts", async () => {
    const author = await userId(await asUser("alice"));
    const inside = await placeNorth(40);
    await placeNorth(60, { hidden: true });
    await placeNorth(5000);
    await piece(inside.id, author);
    await piece(inside.id, author, { hidden: true });
    const { data, error } = await asAnon().rpc("places_in_bounds", {
      p_west: LNG - 0.01,
      p_south: LAT - 0.01,
      p_east: LNG + 0.01,
      p_north: LAT + 0.01,
    });
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(data[0].id).toBe(inside.id);
    expect(data[0].piece_count).toBe(1);
  });
});
