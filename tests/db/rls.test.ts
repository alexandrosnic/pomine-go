import { beforeEach, describe, expect, it } from "vitest";
import { asAdmin, asAnon, asService, asUser, resetDb, userId } from "./helpers";

const svc = asService();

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
  return data as { id: string };
}

async function newPiece(placeId: string, authorId: string, over: Record<string, unknown> = {}) {
  const { data, error } = await svc
    .from("pieces")
    .insert({ place_id: placeId, author_id: authorId, original_lang: "en", original_text: "Hello", ...over })
    .select()
    .single();
  if (error) throw error;
  return data as { id: string };
}

beforeEach(resetDb);

describe("seed", () => {
  it("has the nicosia city and the guide house profile", async () => {
    const city = await svc.from("cities").select("slug, boundary").eq("slug", "nicosia");
    expect(city.data).toHaveLength(1);
    const guide = await svc.from("profiles").select("handle, is_house").eq("handle", "guide");
    expect(guide.data).toEqual([{ handle: "guide", is_house: true }]);
    const bucket = await svc.storage.getBucket("audio");
    expect(bucket.data?.public).toBe(true);
  });
});

describe("places", () => {
  it("anon sees a visible place but not a hidden one", async () => {
    const visible = await newPlace();
    const hidden = await newPlace({ hidden: true });
    const anon = asAnon();
    expect((await anon.from("places").select("id").eq("id", visible.id)).data).toHaveLength(1);
    expect((await anon.from("places").select("id").eq("id", hidden.id)).data).toHaveLength(0);
  });

  it("admin sees hidden places", async () => {
    const hidden = await newPlace({ hidden: true });
    const admin = await asAdmin();
    expect((await admin.from("places").select("id").eq("id", hidden.id)).data).toHaveLength(1);
  });

  it("anon cannot insert a place", async () => {
    const { error } = await asAnon().from("places").insert({
      source: "user",
      names: { en: "x" },
      location: "SRID=4326;POINT(33 35)",
    });
    expect(error).not.toBeNull();
  });

  it("user cannot insert source osm but can insert source user", async () => {
    const user = await asUser("alice");
    const id = await userId(user);
    const row = { names: { en: "x" }, location: "SRID=4326;POINT(33 35)" };
    const bad = await user.from("places").insert({ ...row, source: "osm", created_by: id });
    expect(bad.error).not.toBeNull();
    const spoof = await user.from("places").insert({ ...row, source: "user", created_by: null });
    expect(spoof.error).not.toBeNull();
    const ok = await user.from("places").insert({ ...row, source: "user", created_by: id });
    expect(ok.error).toBeNull();
  });

  it("user cannot insert an already hidden place", async () => {
    const user = await asUser("alice");
    const { error } = await user.from("places").insert({
      source: "user",
      created_by: await userId(user),
      names: { en: "x" },
      location: "SRID=4326;POINT(33 35)",
      hidden: true,
    });
    expect(error).not.toBeNull();
  });

  it("user cannot set hidden on any place, even their own; admin can", async () => {
    const user = await asUser("alice");
    const other = await newPlace();
    const mine = await newPlace({ source: "user", source_ref: null, created_by: await userId(user) });
    for (const p of [other, mine]) {
      await user.from("places").update({ hidden: true }).eq("id", p.id);
      const check = await svc.from("places").select("hidden").eq("id", p.id).single();
      expect(check.data?.hidden).toBe(false);
    }
    const admin = await asAdmin();
    const r = await admin.from("places").update({ hidden: true }).eq("id", other.id).select();
    expect(r.data).toHaveLength(1);
  });

  it("rejects an unknown source and a duplicate (source, source_ref)", async () => {
    const bad = await svc.from("places").insert({ source: "web", names: {}, location: "SRID=4326;POINT(33 35)" });
    expect(bad.error).not.toBeNull();
    await newPlace({ source_ref: "n1" });
    const dup = await svc.from("places").insert({
      source: "osm", source_ref: "n1", names: {}, location: "SRID=4326;POINT(33 35)",
    });
    expect(dup.error).not.toBeNull();
  });
});

describe("pieces and renditions", () => {
  it("user cannot insert directly into pieces", async () => {
    const user = await asUser("alice");
    const place = await newPlace();
    const { error } = await user.from("pieces").insert({
      place_id: place.id, author_id: await userId(user), original_lang: "en", original_text: "x",
    });
    expect(error).not.toBeNull();
  });

  it("anon sees visible pieces and their renditions, not hidden ones", async () => {
    const author = await asUser("alice");
    const place = await newPlace();
    const shown = await newPiece(place.id, await userId(author));
    const hidden = await newPiece(place.id, await userId(author), { hidden: true });
    for (const p of [shown, hidden]) {
      await svc.from("piece_renditions").insert({ piece_id: p.id, lang: "en", text: "t", is_translation: false });
    }
    const anon = asAnon();
    expect((await anon.from("pieces").select("id")).data).toEqual([{ id: shown.id }]);
    expect((await anon.from("piece_renditions").select("piece_id")).data).toEqual([{ piece_id: shown.id }]);
    const admin = await asAdmin();
    expect((await admin.from("pieces").select("id")).data).toHaveLength(2);
    expect((await admin.from("piece_renditions").select("piece_id")).data).toHaveLength(2);
  });

  it("author cannot hide their piece; admin can", async () => {
    const author = await asUser("alice");
    const place = await newPlace();
    const piece = await newPiece(place.id, await userId(author));
    await author.from("pieces").update({ hidden: true }).eq("id", piece.id);
    const check = await svc.from("pieces").select("hidden").eq("id", piece.id).single();
    expect(check.data?.hidden).toBe(false);
    const admin = await asAdmin();
    const a = await admin.from("pieces").update({ hidden: true }).eq("id", piece.id).select();
    expect(a.data).toHaveLength(1);
  });

  it("authors can delete only their own pieces", async () => {
    const alice = await asUser("alice");
    const bob = await asUser("bob");
    const place = await newPlace();
    const piece = await newPiece(place.id, await userId(alice));
    expect((await bob.from("pieces").delete().eq("id", piece.id).select()).data ?? []).toHaveLength(0);
    expect((await alice.from("pieces").delete().eq("id", piece.id).select()).data).toHaveLength(1);
  });

  it("rejects a rendition language outside el, en, tr", async () => {
    const author = await asUser("alice");
    const piece = await newPiece((await newPlace()).id, await userId(author));
    const { error } = await svc.from("piece_renditions").insert({ piece_id: piece.id, lang: "fr", text: "t", is_translation: true });
    expect(error).not.toBeNull();
  });
});

describe("profiles", () => {
  it("user A cannot update user B's handle", async () => {
    const a = await asUser("alice");
    const b = await asUser("bob");
    const r = await a.from("profiles").update({ handle: "hacked" }).eq("id", await userId(b)).select();
    expect(r.data ?? []).toHaveLength(0);
    const check = await svc.from("profiles").select("handle").eq("id", await userId(b)).single();
    expect(check.data?.handle).toBe("bob");
  });

  it("user can update their own handle and accepted_terms_at", async () => {
    const a = await asUser("alice");
    const r = await a
      .from("profiles")
      .update({ handle: "alice2", accepted_terms_at: new Date().toISOString() })
      .eq("id", await userId(a))
      .select("handle");
    expect(r.data).toEqual([{ handle: "alice2" }]);
  });

  it("user cannot make themselves admin or house", async () => {
    const a = await asUser("alice");
    const id = await userId(a);
    expect((await a.from("profiles").update({ is_admin: true }).eq("id", id)).error).not.toBeNull();
    expect((await a.from("profiles").update({ is_house: true }).eq("id", id)).error).not.toBeNull();
    const check = await svc.from("profiles").select("is_admin, is_house").eq("id", id).single();
    expect(check.data).toEqual({ is_admin: false, is_house: false });
  });

  it("anon can read id, handle, is_house but not is_admin", async () => {
    await asUser("alice");
    const anon = asAnon();
    const ok = await anon.from("profiles").select("id, handle, is_house").eq("handle", "alice");
    expect(ok.data).toHaveLength(1);
    expect((await anon.from("profiles").select("is_admin")).error).not.toBeNull();
  });
});

describe("reports", () => {
  it("anon sees no reports; admin sees all", async () => {
    const user = await asUser("alice");
    const place = await newPlace();
    await svc.from("reports").insert({ reporter_id: await userId(user), target_type: "place", target_id: place.id, reason: "spam" });
    expect((await asAnon().from("reports").select("id")).data).toHaveLength(0);
    expect((await user.from("reports").select("id")).data).toHaveLength(0);
    expect((await (await asAdmin()).from("reports").select("id")).data).toHaveLength(1);
  });

  it("signed-in user inserts their own report only; anon cannot", async () => {
    const user = await asUser("alice");
    const bob = await asUser("bob");
    const place = await newPlace();
    const row = { target_type: "place", target_id: place.id, reason: "wrong" };
    expect((await user.from("reports").insert({ ...row, reporter_id: await userId(user) })).error).toBeNull();
    expect((await user.from("reports").insert({ ...row, reporter_id: await userId(bob) })).error).not.toBeNull();
    expect((await asAnon().from("reports").insert({ ...row, reporter_id: await userId(user) })).error).not.toBeNull();
  });

  it("only admins can update reports", async () => {
    const user = await asUser("alice");
    const place = await newPlace();
    const { data } = await svc.from("reports")
      .insert({ reporter_id: await userId(user), target_type: "place", target_id: place.id, reason: "x" })
      .select().single();
    const now = new Date().toISOString();
    await user.from("reports").update({ resolved_at: now }).eq("id", data!.id);
    const check = await svc.from("reports").select("resolved_at").eq("id", data!.id).single();
    expect(check.data?.resolved_at).toBeNull();
    const a = await (await asAdmin()).from("reports").update({ resolved_at: now }).eq("id", data!.id).select();
    expect(a.data).toHaveLength(1);
  });
});

describe("ratings and visits", () => {
  it("users read only their own and cannot write directly", async () => {
    const alice = await asUser("alice");
    const bob = await asUser("bob");
    const aid = await userId(alice);
    const place = await newPlace();
    const piece = await newPiece(place.id, aid);
    await svc.from("ratings").insert([
      { piece_id: piece.id, user_id: aid, stars: 5 },
      { piece_id: piece.id, user_id: await userId(bob), stars: 3 },
    ]);
    await svc.from("visits").insert({ user_id: aid, place_id: place.id });
    expect((await alice.from("ratings").select("user_id")).data).toEqual([{ user_id: aid }]);
    expect((await alice.from("visits").select("user_id")).data).toHaveLength(1);
    expect((await bob.from("visits").select("user_id")).data).toHaveLength(0);
    expect((await asAnon().from("ratings").select("user_id")).data).toHaveLength(0);
    expect((await bob.from("ratings").insert({ piece_id: piece.id, user_id: await userId(bob), stars: 1 })).error).not.toBeNull();
    expect((await bob.from("visits").insert({ user_id: await userId(bob), place_id: place.id })).error).not.toBeNull();
    expect((await alice.from("ratings").update({ stars: 1 }).eq("piece_id", piece.id)).error).not.toBeNull();
  });

  it("rejects stars outside 1..5", async () => {
    const alice = await asUser("alice");
    const piece = await newPiece((await newPlace()).id, await userId(alice));
    const { error } = await svc.from("ratings").insert({ piece_id: piece.id, user_id: await userId(alice), stars: 6 });
    expect(error).not.toBeNull();
  });
});

describe("cascades", () => {
  it("deleting a user removes their pieces and ratings", async () => {
    const user = await asUser("alice");
    const id = await userId(user);
    const place = await newPlace();
    const piece = await newPiece(place.id, id);
    await svc.from("ratings").insert({ piece_id: piece.id, user_id: id, stars: 4 });
    const del = await svc.auth.admin.deleteUser(id);
    expect(del.error).toBeNull();
    expect((await svc.from("pieces").select("id").eq("id", piece.id)).data).toHaveLength(0);
    expect((await svc.from("ratings").select("user_id").eq("user_id", id)).data).toHaveLength(0);
  });

  it("deleting a user keeps places they created (created_by set null)", async () => {
    const user = await asUser("alice");
    const place = await newPlace({ source: "user", source_ref: null, created_by: await userId(user) });
    await svc.auth.admin.deleteUser(await userId(user));
    const r = await svc.from("places").select("created_by").eq("id", place.id).single();
    expect(r.data?.created_by).toBeNull();
  });
});
