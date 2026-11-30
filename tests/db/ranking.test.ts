import { beforeEach, describe, expect, it } from "vitest";
import { asAnon, asService, asUser, resetDb, userId } from "./helpers";

const svc = asService();
const GUIDE = "00000000-0000-0000-0000-00000000a11d";
const LNG = 33.364;
const LAT = 35.174;

async function place(over: Record<string, unknown> = {}) {
  const { data, error } = await svc
    .from("places")
    .insert({
      source: "osm",
      source_ref: crypto.randomUUID(),
      names: { en: "P" },
      location: `SRID=4326;POINT(${LNG} ${LAT})`,
      ...over,
    })
    .select()
    .single();
  if (error) throw error;
  return data.id as string;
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

async function rating(pieceId: string, uid: string, stars: number, onSite = false) {
  const { error } = await svc.from("ratings").insert({ piece_id: pieceId, user_id: uid, stars, on_site: onSite });
  if (error) throw error;
}

async function quality(pieceId: string): Promise<number> {
  const { data, error } = await svc.from("piece_stats").select("quality").eq("piece_id", pieceId).single();
  if (error) throw error;
  return Number(data.quality);
}

async function scores(slug: string | null = null) {
  const args = slug ? { p_city_slug: slug } : {};
  const { data, error } = await asAnon().rpc("contributor_scores", args);
  if (error) throw error;
  return data as { user_id: string; handle: string; score: number; piece_count: number; places_covered: number }[];
}

async function setup() {
  const author = await userId(await asUser("alice"));
  const rater = await userId(await asUser("bob"));
  return { author, rater, p: await place() };
}

beforeEach(resetDb);

describe("quality", () => {
  it("one remote 5-star gives quality 3.333", async () => {
    const { author, rater, p } = await setup();
    const id = await piece(p, author);
    await rating(id, rater, 5);
    expect(await quality(id)).toBeCloseTo(3.333, 3);
  });

  it("one on-site 5-star gives quality 3.571", async () => {
    const { author, rater, p } = await setup();
    const id = await piece(p, author);
    await rating(id, rater, 5, true);
    expect(await quality(id)).toBeCloseTo(3.571, 3);
  });

  it("one remote 1-star gives quality 2.667", async () => {
    const { author, rater, p } = await setup();
    const id = await piece(p, author);
    await rating(id, rater, 1);
    expect(await quality(id)).toBeCloseTo(2.667, 3);
  });

  it("an unrated piece has quality 3.0 and rating_count 0", async () => {
    const { author, p } = await setup();
    const id = await piece(p, author);
    const { data } = await svc.from("piece_stats").select("quality, rating_count").eq("piece_id", id).single();
    expect(Number(data?.quality)).toBe(3);
    expect(data?.rating_count).toBe(0);
  });

  it("piece_stats exposes no individual ratings and anon reads no ratings rows", async () => {
    const { author, rater, p } = await setup();
    const id = await piece(p, author);
    await rating(id, rater, 5);
    const stats = await asAnon().from("piece_stats").select("*").eq("piece_id", id).single();
    expect(Object.keys(stats.data ?? {}).sort()).toEqual(["piece_id", "quality", "rating_count"]);
    expect(stats.data?.rating_count).toBe(1);
    expect((await asAnon().from("ratings").select("*")).data).toEqual([]);
  });
});

describe("pieces_for_place", () => {
  async function ordered(placeId: string, lang = "en") {
    const { data, error } = await asAnon().rpc("pieces_for_place", { p_place_id: placeId, p_lang: lang });
    if (error) throw error;
    return data as {
      id: string; author_handle: string; is_house: boolean; text: string; is_translation: boolean;
      audio_path: string | null; original_lang: string; quality: number; rating_count: number;
    }[];
  }

  it("order: user piece at 3.333, house piece, unrated user piece, user piece at 2.667", async () => {
    const { author, rater, p } = await setup();
    const low = await piece(p, author);
    const house = await piece(p, GUIDE);
    const good = await piece(p, author);
    const unrated = await piece(p, author);
    await rating(good, rater, 5);
    await rating(low, rater, 1);
    const rows = await ordered(p);
    expect(rows.map((r) => r.id)).toEqual([good, house, unrated, low]);
    expect(rows[1].is_house).toBe(true);
    expect(rows[0].author_handle).toBe("alice");
    expect(Number(rows[0].quality)).toBeCloseTo(3.333, 3);
    expect(rows[0].rating_count).toBe(1);
  });

  it("house piece stays at 3.0 after being rated 5", async () => {
    const { rater, p } = await setup();
    const house = await piece(p, GUIDE);
    await rating(house, rater, 5);
    expect(await quality(house)).toBe(3);
    const rows = await ordered(p);
    expect(Number(rows[0].quality)).toBe(3);
    expect(rows[0].rating_count).toBe(1);
  });

  it("returns the rendition, or the original with no audio when it is missing", async () => {
    const { author, p } = await setup();
    const id = await piece(p, author, { original_lang: "en", original_text: "Original", own_audio_path: "own.mp3" });
    await svc.from("piece_renditions").insert([
      { piece_id: id, lang: "en", text: "Original", audio_path: "en.mp3", is_translation: false },
      { piece_id: id, lang: "el", text: "Ellinika", audio_path: "el.mp3", is_translation: true },
    ]);
    const el = (await ordered(p, "el"))[0];
    expect([el.text, el.is_translation, el.audio_path]).toEqual(["Ellinika", true, "el.mp3"]);
    const en = (await ordered(p, "en"))[0];
    expect([en.text, en.is_translation, en.audio_path]).toEqual(["Original", false, "own.mp3"]);
    const tr = (await ordered(p, "tr"))[0];
    expect([tr.text, tr.is_translation, tr.audio_path]).toEqual(["Original", false, null]);
  });

  it("returns nothing for a hidden place and omits hidden pieces", async () => {
    const { author, p } = await setup();
    const shown = await piece(p, author);
    await piece(p, author, { hidden: true });
    expect((await ordered(p)).map((r) => r.id)).toEqual([shown]);
    const hiddenPlace = await place({ hidden: true });
    await piece(hiddenPlace, author);
    expect(await ordered(hiddenPlace)).toEqual([]);
  });
});

describe("contributor_scores", () => {
  it("score: author with one piece at 3.333 has score 33", async () => {
    const { author, rater, p } = await setup();
    await rating(await piece(p, author), rater, 5);
    const row = (await scores()).find((s) => s.user_id === author);
    expect(row).toMatchObject({ handle: "alice", score: 33, piece_count: 1, places_covered: 1 });
  });

  it("score unchanged at 33 after the author posts two more unrated pieces", async () => {
    const { author, rater, p } = await setup();
    await rating(await piece(p, author), rater, 5);
    await piece(p, author);
    await piece(p, author);
    const row = (await scores()).find((s) => s.user_id === author);
    expect(row?.score).toBe(33);
    expect(row?.piece_count).toBe(3);
  });

  it("a piece at 2.667 adds 0 to score", async () => {
    const { author, rater, p } = await setup();
    await rating(await piece(p, author), rater, 5);
    await rating(await piece(p, author), rater, 1);
    expect((await scores()).find((s) => s.user_id === author)?.score).toBe(33);
  });

  it("hidden pieces do not count", async () => {
    const { author, rater, p } = await setup();
    await rating(await piece(p, author), rater, 5);
    await rating(await piece(p, author, { hidden: true }), rater, 5);
    expect((await scores()).find((s) => s.user_id === author)?.score).toBe(33);
  });

  it("city score counts only pieces inside the city boundary", async () => {
    const { author, rater, p } = await setup();
    const outside = await place({ location: "SRID=4326;POINT(33.9 35.5)" });
    await rating(await piece(p, author), rater, 5);
    await rating(await piece(outside, author), rater, 5);
    expect((await scores()).find((s) => s.user_id === author)?.score).toBe(67);
    const city = (await scores("nicosia")).find((s) => s.user_id === author);
    expect(city).toMatchObject({ score: 33, piece_count: 1, places_covered: 1 });
  });

  it("ordered by score descending", async () => {
    const { author, rater, p } = await setup();
    const other = await userId(await asUser("carol"));
    await rating(await piece(p, author), rater, 1);
    await rating(await piece(p, other), rater, 5);
    const rows = await scores();
    expect(rows.map((r) => r.user_id)).toEqual([other, author]);
  });

  it("contributor_scores excludes the house account", async () => {
    const { author, rater, p } = await setup();
    await rating(await piece(p, GUIDE), rater, 5);
    await piece(p, author);
    const rows = await scores();
    expect(rows.map((r) => r.user_id)).not.toContain(GUIDE);
    expect(rows.map((r) => r.user_id)).toContain(author);
  });
});

describe("rate_piece", () => {
  it("author rating own piece raises own_piece", async () => {
    const { author, p } = await setup();
    const id = await piece(p, author);
    const alice = await asUser("alice");
    const { error } = await alice.rpc("rate_piece", { p_piece_id: id, p_stars: 5 });
    expect(error?.message).toBe("own_piece");
  });

  it("raises not_found for a missing or hidden piece and invalid_stars out of range", async () => {
    const { author, p } = await setup();
    const hidden = await piece(p, author, { hidden: true });
    const visible = await piece(p, author);
    const bob = await asUser("bob");
    expect((await bob.rpc("rate_piece", { p_piece_id: crypto.randomUUID(), p_stars: 3 })).error?.message).toBe("not_found");
    expect((await bob.rpc("rate_piece", { p_piece_id: hidden, p_stars: 3 })).error?.message).toBe("not_found");
    expect((await bob.rpc("rate_piece", { p_piece_id: visible, p_stars: 0 })).error?.message).toBe("invalid_stars");
    expect((await bob.rpc("rate_piece", { p_piece_id: visible, p_stars: 6 })).error?.message).toBe("invalid_stars");
  });

  it("second call by the same user replaces the first", async () => {
    const { author, p } = await setup();
    const id = await piece(p, author);
    const bob = await asUser("bob");
    const bobId = await userId(bob);
    expect((await bob.rpc("rate_piece", { p_piece_id: id, p_stars: 2 })).error).toBeNull();
    expect((await bob.rpc("rate_piece", { p_piece_id: id, p_stars: 5 })).error).toBeNull();
    const { data } = await svc.from("ratings").select("stars").eq("piece_id", id).eq("user_id", bobId);
    expect(data).toEqual([{ stars: 5 }]);
  });

  it("accuracy 120 m at the place stores on_site = false; 20 m stores true; far away is false", async () => {
    const { author, p } = await setup();
    const a = await piece(p, author);
    const b = await piece(p, author);
    const c = await piece(p, author);
    const bob = await asUser("bob");
    const bobId = await userId(bob);
    const at = { p_lat: LAT, p_lng: LNG };
    await bob.rpc("rate_piece", { p_piece_id: a, p_stars: 4, ...at, p_accuracy_m: 120 });
    await bob.rpc("rate_piece", { p_piece_id: b, p_stars: 4, ...at, p_accuracy_m: 20 });
    await bob.rpc("rate_piece", { p_piece_id: c, p_stars: 4, p_lat: LAT + 0.01, p_lng: LNG, p_accuracy_m: 20 });
    const onSite = async (id: string) =>
      (await svc.from("ratings").select("on_site").eq("piece_id", id).eq("user_id", bobId).single()).data?.on_site;
    expect(await onSite(a)).toBe(false);
    expect(await onSite(b)).toBe(true);
    expect(await onSite(c)).toBe(false);
  });

  it("anon calling rate_piece gets an error", async () => {
    const { author, p } = await setup();
    const id = await piece(p, author);
    const { error } = await asAnon().rpc("rate_piece", { p_piece_id: id, p_stars: 5 });
    expect(error).not.toBeNull();
    expect((await svc.from("ratings").select("*").eq("piece_id", id)).data).toHaveLength(0);
  });
});

describe("record_visit", () => {
  const visits = async (uid: string) => (await svc.from("visits").select("place_id").eq("user_id", uid)).data;
  // about 40 m north of the place
  const NEAR = LAT + 40 / 111195;

  it("40 m away, accuracy 20 m, radius 100 returns true and inserts once", async () => {
    const { p } = await setup();
    const bob = await asUser("bob");
    const bobId = await userId(bob);
    for (let i = 0; i < 2; i++) {
      const { data, error } = await bob.rpc("record_visit", { p_place_id: p, p_lat: NEAR, p_lng: LNG, p_accuracy_m: 20 });
      expect(error).toBeNull();
      expect(data).toBe(true);
    }
    expect(await visits(bobId)).toEqual([{ place_id: p }]);
  });

  it("accuracy 120 m returns false and inserts nothing", async () => {
    const { p } = await setup();
    const bob = await asUser("bob");
    const { data } = await bob.rpc("record_visit", { p_place_id: p, p_lat: NEAR, p_lng: LNG, p_accuracy_m: 120 });
    expect(data).toBe(false);
    expect(await visits(await userId(bob))).toEqual([]);
  });

  it("outside the radius returns false", async () => {
    const { p } = await setup();
    const bob = await asUser("bob");
    const { data } = await bob.rpc("record_visit", { p_place_id: p, p_lat: LAT + 0.01, p_lng: LNG, p_accuracy_m: 10 });
    expect(data).toBe(false);
    expect(await visits(await userId(bob))).toEqual([]);
  });

  it("hidden or missing place returns false and inserts nothing", async () => {
    const hidden = await place({ hidden: true });
    const bob = await asUser("bob");
    for (const id of [hidden, crypto.randomUUID()]) {
      const { data, error } = await bob.rpc("record_visit", { p_place_id: id, p_lat: LAT, p_lng: LNG, p_accuracy_m: 10 });
      expect(error).toBeNull();
      expect(data).toBe(false);
    }
    expect(await visits(await userId(bob))).toEqual([]);
  });

  it("anon calling record_visit gets an error", async () => {
    const { p } = await setup();
    const { error } = await asAnon().rpc("record_visit", { p_place_id: p, p_lat: LAT, p_lng: LNG, p_accuracy_m: 10 });
    expect(error).not.toBeNull();
  });
});
