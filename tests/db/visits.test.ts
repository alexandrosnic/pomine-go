import { beforeEach, describe, expect, it } from "vitest";
import { asAnon, asService, asUser, resetDb } from "./helpers";

const svc = asService();

async function newPlace() {
  const { data, error } = await svc
    .from("places")
    .insert({ source: "osm", source_ref: crypto.randomUUID(), names: { en: "P" }, location: "SRID=4326;POINT(33.364 35.174)" })
    .select()
    .single();
  if (error) throw error;
  return data.id as string;
}

beforeEach(resetDb);

describe("my_visited", () => {
  it("returns only the caller's visited places among those asked about", async () => {
    const [p1, p2, p3] = [await newPlace(), await newPlace(), await newPlace()];
    const alice = await asUser("alice");
    const bob = await asUser("bob");
    expect((await alice.rpc("record_visit", { p_place_id: p1, p_lat: 35.174, p_lng: 33.364, p_accuracy_m: 10 })).data).toBe(true);
    expect((await bob.rpc("record_visit", { p_place_id: p2, p_lat: 35.174, p_lng: 33.364, p_accuracy_m: 10 })).data).toBe(true);
    const { data, error } = await alice.rpc("my_visited", { p_place_ids: [p1, p2, p3] });
    expect(error).toBeNull();
    expect(data).toEqual([p1]);
  });
  it("returns nothing for an empty list", async () => {
    const alice = await asUser("alice");
    const { data, error } = await alice.rpc("my_visited", { p_place_ids: [] });
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });
  it("is not callable by anon", async () => {
    const { error } = await asAnon().rpc("my_visited", { p_place_ids: [] });
    expect(error).not.toBeNull();
  });
});
