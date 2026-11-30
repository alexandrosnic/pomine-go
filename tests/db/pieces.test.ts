import { beforeEach, describe, expect, it } from "vitest";
import { asAdmin, asAnon, asService, asUser, resetDb, userId } from "./helpers";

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

  it("only counts posts from the last 24 hours", async () => {
    const alice = await asUser("alice");
    const place = await newPlace();
    const id = await userId(alice);
    const old = new Date(Date.now() - 25 * 3600 * 1000).toISOString();
    const rows = Array.from({ length: 10 }, () => ({ author_id: id, kind: "post", created_at: old }));
    expect((await svc.from("piece_events").insert(rows)).error).toBeNull();
    const { error } = await alice.rpc("create_piece", { p_place_id: place.id, p_text: TEXT, p_lang: "en" });
    expect(error).toBeNull();
  });

  it("deleting a piece does not give the post back", async () => {
    const alice = await asUser("alice");
    const place = await newPlace();
    const ids: string[] = [];
    for (let i = 0; i < 10; i++) {
      const { data, error } = await alice.rpc("create_piece", { p_place_id: place.id, p_text: TEXT, p_lang: "en" });
      expect(error).toBeNull();
      ids.push(data as string);
    }
    const del = await alice.from("pieces").delete().eq("id", ids[0]).select("id");
    expect(del.error).toBeNull();
    expect(del.data).toHaveLength(1);
    const { error } = await alice.rpc("create_piece", { p_place_id: place.id, p_text: TEXT, p_lang: "en" });
    expect(error?.message).toContain("rate_limited");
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
    expect((await svc.from("pieces").update({ own_audio_path: `own/${pieceId}` }).eq("id", pieceId)).error).toBeNull();
    const before = (await svc.from("pieces").select("updated_at").eq("id", pieceId).single()).data!.updated_at;
    const { error } = await alice.rpc("update_piece", { p_piece_id: pieceId, p_text: "c".repeat(100), p_lang: "tr" });
    expect(error).toBeNull();
    const { data: row } = await svc.from("pieces").select("*").eq("id", pieceId).single();
    expect(row).toMatchObject({ original_text: "c".repeat(100), original_lang: "tr", own_audio_path: null });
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

describe("create_place", () => {
  it("creates a user place with names { und }, the default radius and the caller as creator", async () => {
    const alice = await asUser("alice");
    const { data, error } = await alice.rpc("create_place", { p_name: "  Mine  ", p_lat: 35.174, p_lng: 33.364 });
    expect(error).toBeNull();
    const { data: row } = await svc.from("places").select("*").eq("id", data).single();
    expect(row).toMatchObject({
      source: "user",
      source_ref: null,
      wikipedia_url: null,
      names: { und: "Mine" },
      radius_m: 100,
      created_by: await userId(alice),
    });
  });

  it("raises invalid for bad names and coordinates", async () => {
    const alice = await asUser("alice");
    for (const args of [
      { p_name: "x", p_lat: 35, p_lng: 33 },
      { p_name: " x ", p_lat: 35, p_lng: 33 },
      { p_name: "a".repeat(81), p_lat: 35, p_lng: 33 },
      { p_name: "Fine", p_lat: 91, p_lng: 33 },
      { p_name: "Fine", p_lat: 35, p_lng: 181 },
    ]) {
      const { error } = await alice.rpc("create_place", args);
      expect(error?.message, JSON.stringify(args)).toContain("invalid");
    }
    expect((await svc.from("places").select("id")).data).toEqual([]);
  });

  it("anon cannot execute it, and a profile without a handle is refused", async () => {
    const anon = await asAnon().rpc("create_place", { p_name: "Mine", p_lat: 35, p_lng: 33 });
    expect(anon.error?.code).toBe("42501");
    const alice = await asUser("alice");
    expect((await svc.from("profiles").update({ handle: null }).eq("id", await userId(alice))).error).toBeNull();
    const { error } = await alice.rpc("create_place", { p_name: "Mine", p_lat: 35, p_lng: 33 });
    expect(error?.message).toContain("profile_incomplete");
  });

  it("clients cannot insert places directly", async () => {
    const alice = await asUser("alice");
    const { error } = await alice.from("places").insert({
      source: "user",
      created_by: await userId(alice),
      names: { und: "Direct" },
      location: "SRID=4326;POINT(33.364 35.174)",
    });
    expect(error).not.toBeNull();
    expect((await svc.from("places").select("id").eq("names->>und", "Direct")).data).toEqual([]);
  });
});

describe("edit and retry limits", () => {
  async function setup() {
    const alice = await asUser("alice");
    const place = await newPlace();
    const { data, error } = await alice.rpc("create_piece", { p_place_id: place.id, p_text: TEXT, p_lang: "en" });
    expect(error).toBeNull();
    return { alice, place, pieceId: data as string };
  }
  const events = async (kind: string) =>
    ((await svc.from("piece_events").select("id").eq("kind", kind)).data ?? []).length;

  it("allows 30 edits and retries in 24 hours, then raises rate_limited; posting is unaffected", async () => {
    const { alice, place, pieceId } = await setup();
    for (let i = 0; i < 15; i++) {
      const e = await alice.rpc("update_piece", { p_piece_id: pieceId, p_text: TEXT, p_lang: "en" });
      expect(e.error, `edit ${i + 1}`).toBeNull();
      const r = await alice.rpc("claim_retry", { p_piece_id: pieceId });
      expect(r.error, `retry ${i + 1}`).toBeNull();
    }
    expect(await events("edit")).toBe(15);
    expect(await events("retry")).toBe(15);
    const edit = await alice.rpc("update_piece", { p_piece_id: pieceId, p_text: TEXT, p_lang: "en" });
    expect(edit.error?.message).toContain("rate_limited");
    const retry = await alice.rpc("claim_retry", { p_piece_id: pieceId });
    expect(retry.error?.message).toContain("rate_limited");
    const post = await alice.rpc("create_piece", { p_place_id: place.id, p_text: TEXT, p_lang: "en" });
    expect(post.error).toBeNull();
  });

  it("edits do not use up posts", async () => {
    const { alice, place, pieceId } = await setup();
    for (let i = 0; i < 5; i++) {
      expect((await alice.rpc("update_piece", { p_piece_id: pieceId, p_text: TEXT, p_lang: "en" })).error).toBeNull();
    }
    for (let i = 0; i < 9; i++) {
      const { error } = await alice.rpc("create_piece", { p_place_id: place.id, p_text: TEXT, p_lang: "en" });
      expect(error, `post ${i + 2}`).toBeNull();
    }
    const { error } = await alice.rpc("create_piece", { p_place_id: place.id, p_text: TEXT, p_lang: "en" });
    expect(error?.message).toContain("rate_limited");
  });

  it("claim_retry: author and admin succeed, others get not_author, missing piece not_found, anon denied", async () => {
    const { alice, pieceId } = await setup();
    const bob = await asUser("bob");
    const admin = await asAdmin();
    expect((await alice.rpc("claim_retry", { p_piece_id: pieceId })).error).toBeNull();
    expect((await bob.rpc("claim_retry", { p_piece_id: pieceId })).error?.message).toContain("not_author");
    expect((await admin.rpc("claim_retry", { p_piece_id: pieceId })).error).toBeNull();
    expect((await alice.rpc("claim_retry", { p_piece_id: crypto.randomUUID() })).error?.message).toContain("not_found");
    expect((await asAnon().rpc("claim_retry", { p_piece_id: pieceId })).error?.code).toBe("42501");
    // the admin's retry is counted against the admin, not the author
    const { data } = await svc.from("piece_events").select("author_id").eq("kind", "retry");
    expect(data).toHaveLength(2);
  });

  it("clients cannot read or write piece_events", async () => {
    const { alice, pieceId } = await setup();
    const sel = await alice.from("piece_events").select("id");
    expect(sel.error).not.toBeNull();
    const ins = await alice
      .from("piece_events")
      .insert({ author_id: await userId(alice), piece_id: pieceId, kind: "retry" });
    expect(ins.error).not.toBeNull();
    const anon = await asAnon().from("piece_events").select("id");
    expect(anon.error).not.toBeNull();
  });
});

describe("constraints", () => {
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
