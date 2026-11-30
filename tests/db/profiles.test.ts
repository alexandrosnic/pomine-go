import { beforeEach, describe, expect, it } from "vitest";
import { asAnon, asService, asUser, resetDb, userId } from "./helpers";

const svc = asService();

async function place(over: Record<string, unknown> = {}) {
  const { data, error } = await svc
    .from("places")
    .insert({
      source: "osm",
      source_ref: crypto.randomUUID(),
      names: { en: "P" },
      location: "SRID=4326;POINT(33.364 35.174)",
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

async function rating(pieceId: string, uid: string, stars: number) {
  const { error } = await svc.from("ratings").insert({ piece_id: pieceId, user_id: uid, stars, on_site: false });
  if (error) throw error;
}

beforeEach(resetDb);

describe("profile_summary", () => {
  it("returns score, pieces, places covered and visits for an author", async () => {
    const author = await asUser("pro_author");
    const rater = await asUser("pro_rater");
    const aid = await userId(author);
    const p1 = await place();
    const p2 = await place();
    const pc = await piece(p1, aid);
    await piece(p1, aid); // unrated, same place
    await rating(pc, await userId(rater), 5);
    expect((await author.rpc("record_visit", { p_place_id: p1, p_lat: 35.174, p_lng: 33.364, p_accuracy_m: 10 })).data).toBe(true);
    expect((await author.rpc("record_visit", { p_place_id: p2, p_lat: 35.174, p_lng: 33.364, p_accuracy_m: 10 })).data).toBe(true);
    const { data, error } = await asAnon().rpc("profile_summary", { p_handle: "PRO_Author" });
    expect(error).toBeNull();
    expect(data).toEqual([{ handle: "pro_author", score: 33, piece_count: 2, places_covered: 1, places_visited: 2 }]);
  });

  it("returns no rows for an unknown handle and for a house account", async () => {
    expect((await asAnon().rpc("profile_summary", { p_handle: "nobody_here" })).data).toEqual([]);
    expect((await asAnon().rpc("profile_summary", { p_handle: "guide" })).data).toEqual([]);
  });

  it("excludes hidden pieces and pieces at hidden places from counts and score", async () => {
    const author = await asUser("pro_author");
    const rater = await asUser("pro_rater");
    const aid = await userId(author);
    const rid = await userId(rater);
    const p1 = await place();
    const hiddenPlace = await place({ hidden: true });
    const shown = await piece(p1, aid);
    const hiddenPiece = await piece(p1, aid, { hidden: true });
    const atHidden = await piece(hiddenPlace, aid);
    for (const id of [shown, hiddenPiece, atHidden]) await rating(id, rid, 5);
    const { data } = await asAnon().rpc("profile_summary", { p_handle: "pro_author" });
    expect(data).toEqual([{ handle: "pro_author", score: 33, piece_count: 1, places_covered: 1, places_visited: 0 }]);
    const pieces = await asAnon().rpc("profile_pieces", { p_handle: "pro_author", p_lang: "en" });
    expect(pieces.error).toBeNull();
    expect((pieces.data as { piece_id: string }[]).map((r) => r.piece_id)).toEqual([shown]);
  });
});

describe("profile_pieces", () => {
  it("lists the author's pieces newest first with the rendition for the language, falling back to the original", async () => {
    const author = await asUser("pro_author");
    const aid = await userId(author);
    const p1 = await place({ names: { en: "Square", el: "Plateia" } });
    const older = await piece(p1, aid, { original_text: "Older original", created_at: "2026-01-01T00:00:00Z" });
    const newer = await piece(p1, aid, { original_text: "Newer original", created_at: "2026-02-01T00:00:00Z" });
    await svc.from("piece_renditions").insert({ piece_id: older, lang: "el", text: "Palio", audio_path: null, is_translation: true });
    const el = await asAnon().rpc("profile_pieces", { p_handle: "pro_author", p_lang: "el" });
    expect(el.error).toBeNull();
    expect(el.data.map((r: { piece_id: string; text: string }) => [r.piece_id, r.text])).toEqual([
      [newer, "Newer original"],
      [older, "Palio"],
    ]);
    expect(el.data[0].place_names).toEqual({ en: "Square", el: "Plateia" });
    expect(el.data[0].rating_count).toBe(0);
    expect(Number(el.data[0].quality)).toBe(3);
    expect((await asAnon().rpc("profile_pieces", { p_handle: "guide", p_lang: "en" })).data).toEqual([]);
  });
});
