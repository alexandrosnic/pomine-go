import { beforeEach, describe, expect, it } from "vitest";
import { asAnon, asService, asUser, resetDb, userId } from "./helpers";

const svc = asService();
const TEXT = "a".repeat(100);

async function newPlace(over: Record<string, unknown> = {}) {
  const { data, error } = await svc
    .from("places")
    .insert({
      source: "osm",
      source_ref: crypto.randomUUID(),
      names: { en: "Test place" },
      location: "SRID=4326;POINT(33.364 35.174)",
      ...over,
    })
    .select()
    .single();
  if (error) throw error;
  return data as { id: string; radius_m: number; hidden: boolean };
}

beforeEach(resetDb);

describe("create_piece", () => {
  it("returns an id and stores the trimmed text with the caller as author", async () => {
    const alice = await asUser("alice");
    const place = await newPlace();
    const { data, error } = await alice.rpc("create_piece", {
      p_place_id: place.id,
      p_text: `  ${TEXT}\n`,
      p_lang: "en",
    });
    expect(error).toBeNull();
    const { data: row } = await svc.from("pieces").select("*").eq("id", data).single();
    expect(row).toMatchObject({
      author_id: await userId(alice),
      place_id: place.id,
      original_lang: "en",
      original_text: TEXT,
    });
  });

  it("raises rate_limited on the 11th piece inside 24 hours", async () => {
    const alice = await asUser("alice");
    const place = await newPlace();
    for (let i = 0; i < 10; i++) {
      const { error } = await alice.rpc("create_piece", { p_place_id: place.id, p_text: TEXT, p_lang: "en" });
      expect(error, `piece ${i + 1}`).toBeNull();
    }
    const { error } = await alice.rpc("create_piece", { p_place_id: place.id, p_text: TEXT, p_lang: "en" });
    expect(error?.message).toContain("rate_limited");
  });

  it("only counts pieces from the last 24 hours", async () => {
    const alice = await asUser("alice");
    const place = await newPlace();
    const id = await userId(alice);
    const old = new Date(Date.now() - 25 * 3600 * 1000).toISOString();
    const rows = Array.from({ length: 10 }, () => ({
      place_id: place.id, author_id: id, original_lang: "en", original_text: TEXT, created_at: old,
    }));
    expect((await svc.from("pieces").insert(rows)).error).toBeNull();
    const { error } = await alice.rpc("create_piece", { p_place_id: place.id, p_text: TEXT, p_lang: "en" });
    expect(error).toBeNull();
  });

  it("raises on 79 trimmed characters and on 1201", async () => {
    const alice = await asUser("alice");
    const place = await newPlace();
    const short = await alice.rpc("create_piece", { p_place_id: place.id, p_text: ` ${"a".repeat(79)} `, p_lang: "en" });
    expect(short.error?.message).toContain("too_short");
    const long = await alice.rpc("create_piece", { p_place_id: place.id, p_text: "a".repeat(1201), p_lang: "en" });
    expect(long.error?.message).toContain("too_long");
  });

  it("rejects unknown languages, missing and hidden places, anonymous callers and incomplete profiles", async () => {
    const alice = await asUser("alice");
    const place = await newPlace();
    const hidden = await newPlace({ hidden: true });
    const call = (c: typeof alice, placeId: string, lang = "en") =>
      c.rpc("create_piece", { p_place_id: placeId, p_text: TEXT, p_lang: lang });
    expect((await call(alice, place.id, "fr")).error?.message).toContain("invalid_lang");
    expect((await call(alice, place.id, "und")).error).toBeNull();
    expect((await call(alice, crypto.randomUUID())).error?.message).toContain("not_found");
    expect((await call(alice, hidden.id)).error?.message).toContain("not_found");
    // anon has no execute grant
    expect((await call(asAnon() as typeof alice, place.id)).error).not.toBeNull();
    // profile without a handle
    await svc.from("profiles").update({ handle: null }).eq("id", await userId(alice));
    expect((await call(alice, place.id)).error?.message).toContain("profile_incomplete");
  });
});

describe("update_piece", () => {
  async function setup() {
    const alice = await asUser("alice");
    const bob = await asUser("bob");
    const place = await newPlace();
    const { data: pieceId } = await alice.rpc("create_piece", { p_place_id: place.id, p_text: TEXT, p_lang: "en" });
    return { alice, bob, place, pieceId: pieceId as string };
  }

  it("raises not_author for someone else and leaves the text alone", async () => {
    const { bob, pieceId } = await setup();
    const { error } = await bob.rpc("update_piece", { p_piece_id: pieceId, p_text: "b".repeat(100), p_lang: "en" });
    expect(error?.message).toContain("not_author");
    const { data } = await svc.from("pieces").select("original_text").eq("id", pieceId).single();
    expect(data?.original_text).toBe(TEXT);
  });

  it("keeps the piece's ratings, bumps updated_at and ignores the rate limit", async () => {
    const { alice, bob, place, pieceId } = await setup();
    expect((await bob.rpc("rate_piece", { p_piece_id: pieceId, p_stars: 5 })).error).toBeNull();
    for (let i = 0; i < 9; i++) {
      await alice.rpc("create_piece", { p_place_id: place.id, p_text: TEXT, p_lang: "en" });
    }
    const before = (await svc.from("pieces").select("updated_at").eq("id", pieceId).single()).data!.updated_at;
    const { error } = await alice.rpc("update_piece", { p_piece_id: pieceId, p_text: "c".repeat(100), p_lang: "tr" });
    expect(error).toBeNull();
    const { data: row } = await svc.from("pieces").select("*").eq("id", pieceId).single();
    expect(row).toMatchObject({ original_text: "c".repeat(100), original_lang: "tr" });
    expect(new Date(row!.updated_at).getTime()).toBeGreaterThan(new Date(before).getTime());
    const { data: ratings } = await svc.from("ratings").select("stars").eq("piece_id", pieceId);
    expect(ratings).toEqual([{ stars: 5 }]);
  });

  it("raises on 79 characters and for a missing piece", async () => {
    const { alice, pieceId } = await setup();
    const short = await alice.rpc("update_piece", { p_piece_id: pieceId, p_text: "a".repeat(79), p_lang: "en" });
    expect(short.error?.message).toContain("too_short");
    const missing = await alice.rpc("update_piece", { p_piece_id: crypto.randomUUID(), p_text: TEXT, p_lang: "en" });
    expect(missing.error?.message).toContain("not_found");
  });
});

describe("places_within", () => {
  it("returns visible places inside the distance and hides hidden ones, for anon too", async () => {
    const near = await newPlace();
    await newPlace({ hidden: true });
    await newPlace({ location: "SRID=4326;POINT(33.4 35.2)" });
    const { data, error } = await asAnon().rpc("places_within", { p_lat: 35.17402, p_lng: 33.364, p_m: 30 });
    expect(error).toBeNull();
    expect((data as { id: string }[]).map((p) => p.id)).toEqual([near.id]);
  });
});

describe("user-created places", () => {
  it("always get the default radius whatever the client sends", async () => {
    const alice = await asUser("alice");
    const { data, error } = await alice
      .from("places")
      .insert({
        source: "user",
        created_by: await userId(alice),
        names: { und: "Mine" },
        location: "SRID=4326;POINT(33.364 35.174)",
        radius_m: 500,
      })
      .select("radius_m")
      .single();
    expect(error).toBeNull();
    expect(data?.radius_m).toBe(100);
  });

  it("radius and language values are constrained", async () => {
    const bad = await svc.from("places").insert({
      source: "osm", names: { en: "x" }, location: "SRID=4326;POINT(33.364 35.174)", radius_m: 10,
    });
    expect(bad.error?.code).toBe("23514");
    const place = await newPlace({ radius_m: 500 });
    const alice = await asUser("alice");
    const badLang = await svc.from("pieces").insert({
      place_id: place.id, author_id: await userId(alice), original_lang: "fr", original_text: TEXT,
    });
    expect(badLang.error?.code).toBe("23514");
  });
});
