import { beforeEach, describe, expect, it } from "vitest";
import { asAdmin, asAnon, asService, asUser, resetDb, userId } from "./helpers";

const svc = asService();

beforeEach(resetDb);

async function setup() {
  const author = await asUser("hp_author");
  const rater = await asUser("hp_rater");
  const aid = await userId(author);
  const pl = await svc
    .from("places")
    .insert({ source: "osm", source_ref: crypto.randomUUID(), names: { en: "P" }, location: "SRID=4326;POINT(33.364 35.174)" })
    .select()
    .single();
  if (pl.error) throw pl.error;
  const pc = await svc
    .from("pieces")
    .insert({ place_id: pl.data.id, author_id: aid, original_lang: "en", original_text: "Hi" })
    .select()
    .single();
  if (pc.error) throw pc.error;
  const rt = await svc.from("ratings").insert({ piece_id: pc.data.id, user_id: await userId(rater), stars: 5, on_site: false });
  if (rt.error) throw rt.error;
  return { author, rater, placeId: pl.data.id as string, pieceId: pc.data.id as string };
}

async function setHidden(placeId: string, hidden: boolean) {
  const { error } = await svc.from("places").update({ hidden }).eq("id", placeId);
  if (error) throw error;
}

async function board() {
  const { data, error } = await asAnon().rpc("contributor_scores", { p_city_slug: "nicosia" });
  expect(error).toBeNull();
  return (data as { handle: string; score: number; piece_count: number; places_covered: number }[])
    .filter((r) => r.handle === "hp_author")
    .map(({ handle, score, piece_count, places_covered }) => ({ handle, score, piece_count, places_covered }));
}

async function visibleTo(client: ReturnType<typeof asAnon>, pieceId: string) {
  const { data, error } = await client.from("pieces").select("id").eq("id", pieceId);
  expect(error).toBeNull();
  return data!.length;
}

describe("a hidden place hides its pieces", () => {
  it("removes the piece from the board, piece_stats and pieces selects, and un-hiding restores it", async () => {
    const { author, rater, placeId, pieceId } = await setup();
    const stats = async () => {
      const { data, error } = await asAnon().from("piece_stats").select("piece_id").eq("piece_id", pieceId);
      expect(error).toBeNull();
      return data!.length;
    };
    const admin = await asAdmin();

    expect(await board()).toEqual([{ handle: "hp_author", score: 33, piece_count: 1, places_covered: 1 }]);
    expect(await stats()).toBe(1);
    expect(await visibleTo(asAnon(), pieceId)).toBe(1);
    expect(await visibleTo(author, pieceId)).toBe(1);

    await setHidden(placeId, true);
    expect(await board()).toEqual([]);
    expect(await stats()).toBe(0);
    expect(await visibleTo(asAnon(), pieceId)).toBe(0);
    expect(await visibleTo(author, pieceId)).toBe(0);
    expect(await visibleTo(admin, pieceId)).toBe(1);
    const rated = await rater.rpc("rate_piece", { p_piece_id: pieceId, p_stars: 4 });
    expect(rated.error?.message).toContain("not_found");
    const retry = await author.rpc("claim_retry", { p_piece_id: pieceId });
    expect(retry.error?.message).toContain("not_found");
    expect((await admin.rpc("claim_retry", { p_piece_id: pieceId })).error).toBeNull();

    await setHidden(placeId, false);
    expect(await board()).toEqual([{ handle: "hp_author", score: 33, piece_count: 1, places_covered: 1 }]);
    expect(await stats()).toBe(1);
    expect(await visibleTo(asAnon(), pieceId)).toBe(1);
    expect(await visibleTo(author, pieceId)).toBe(1);
    expect((await rater.rpc("rate_piece", { p_piece_id: pieceId, p_stars: 4 })).error).toBeNull();
    expect((await author.rpc("claim_retry", { p_piece_id: pieceId })).error).toBeNull();
  });

  it("still lets an author delete their own visible piece", async () => {
    const { author, pieceId } = await setup();
    const del = await author.from("pieces").delete().eq("id", pieceId).select();
    expect(del.error).toBeNull();
    expect(del.data).toHaveLength(1);
  });
});
