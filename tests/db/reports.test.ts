import { beforeEach, describe, expect, it } from "vitest";
import { asAdmin, asAnon, asService, asUser, resetDb, userId } from "./helpers";

const svc = asService();

beforeEach(resetDb);

async function setup() {
  const author = await asUser("rp_author");
  const reporter = await asUser("rp_reporter");
  const pl = await svc
    .from("places")
    .insert({ source: "osm", source_ref: crypto.randomUUID(), names: { en: "P" }, location: "SRID=4326;POINT(33.364 35.174)" })
    .select()
    .single();
  if (pl.error) throw pl.error;
  const pc = await svc
    .from("pieces")
    .insert({ place_id: pl.data.id, author_id: await userId(author), original_lang: "en", original_text: "Hi" })
    .select()
    .single();
  if (pc.error) throw pc.error;
  return { reporter, reporterId: await userId(reporter), placeId: pl.data.id as string, pieceId: pc.data.id as string };
}

async function rows(reporterId: string) {
  const { data, error } = await svc.from("reports").select("*").eq("reporter_id", reporterId);
  expect(error).toBeNull();
  return data!;
}

describe("reports", () => {
  it("rejects a direct insert and creates no row", async () => {
    const { reporter, reporterId, pieceId } = await setup();
    const { error } = await reporter
      .from("reports")
      .insert({ reporter_id: reporterId, target_type: "piece", target_id: pieceId, reason: "spam" });
    expect(error).not.toBeNull();
    expect(await rows(reporterId)).toHaveLength(0);
  });

  it("report_content creates a row with the trimmed reason", async () => {
    const { reporter, reporterId, pieceId, placeId } = await setup();
    const a = await reporter.rpc("report_content", { p_target_type: "piece", p_target_id: pieceId, p_reason: "  spam  " });
    expect(a.error).toBeNull();
    const b = await reporter.rpc("report_content", { p_target_type: "place", p_target_id: placeId, p_reason: "wrong" });
    expect(b.error).toBeNull();
    const r = await rows(reporterId);
    expect(r).toHaveLength(2);
    expect(r.find((x) => x.target_type === "piece")).toMatchObject({ target_id: pieceId, reason: "spam", resolved_at: null });
  });

  it("a second report of the same target while unresolved creates no second row; after resolving it does", async () => {
    const { reporter, reporterId, pieceId } = await setup();
    const call = () => reporter.rpc("report_content", { p_target_type: "piece", p_target_id: pieceId, p_reason: "spam" });
    expect((await call()).error).toBeNull();
    expect((await call()).error).toBeNull();
    expect(await rows(reporterId)).toHaveLength(1);
    const up = await svc.from("reports").update({ resolved_at: new Date().toISOString() }).eq("reporter_id", reporterId);
    expect(up.error).toBeNull();
    expect((await call()).error).toBeNull();
    expect(await rows(reporterId)).toHaveLength(2);
  });

  it("raises invalid for a 301 character reason, an empty reason and an unknown type", async () => {
    const { reporter, reporterId, pieceId } = await setup();
    const bad = [
      { p_target_type: "piece", p_target_id: pieceId, p_reason: "x".repeat(301) },
      { p_target_type: "piece", p_target_id: pieceId, p_reason: "   " },
      { p_target_type: "user", p_target_id: pieceId, p_reason: "spam" },
    ];
    for (const args of bad) {
      const { error } = await reporter.rpc("report_content", args);
      expect(error?.message).toContain("invalid");
    }
    const ok = await reporter.rpc("report_content", { p_target_type: "piece", p_target_id: pieceId, p_reason: "x".repeat(300) });
    expect(ok.error).toBeNull();
    expect(await rows(reporterId)).toHaveLength(1);
  });

  it("raises not_found for a hidden piece, a hidden place and a missing target, but lets an admin report them", async () => {
    const { reporter, pieceId, placeId } = await setup();
    const hide = await svc.from("pieces").update({ hidden: true }).eq("id", pieceId);
    expect(hide.error).toBeNull();
    const piece = await reporter.rpc("report_content", { p_target_type: "piece", p_target_id: pieceId, p_reason: "spam" });
    expect(piece.error?.message).toContain("not_found");
    const unhide = await svc.from("pieces").update({ hidden: false }).eq("id", pieceId);
    expect(unhide.error).toBeNull();
    const hidePlace = await svc.from("places").update({ hidden: true }).eq("id", placeId);
    expect(hidePlace.error).toBeNull();
    const place = await reporter.rpc("report_content", { p_target_type: "place", p_target_id: placeId, p_reason: "spam" });
    expect(place.error?.message).toContain("not_found");
    const underHidden = await reporter.rpc("report_content", { p_target_type: "piece", p_target_id: pieceId, p_reason: "spam" });
    expect(underHidden.error?.message).toContain("not_found");
    const missing = await reporter.rpc("report_content", { p_target_type: "piece", p_target_id: crypto.randomUUID(), p_reason: "spam" });
    expect(missing.error?.message).toContain("not_found");
    const admin = await asAdmin();
    const byAdmin = await admin.rpc("report_content", { p_target_type: "place", p_target_id: placeId, p_reason: "spam" });
    expect(byAdmin.error).toBeNull();
  });

  it("raises rate_limited on the 21st report in 24 hours", async () => {
    const { reporter, reporterId } = await setup();
    const places = Array.from({ length: 21 }, (_, i) => ({
      source: "osm",
      source_ref: crypto.randomUUID(),
      names: { en: `RL ${i}` },
      location: "SRID=4326;POINT(33.364 35.174)",
    }));
    const ins = await svc.from("places").insert(places).select("id");
    expect(ins.error).toBeNull();
    const ids = ins.data!.map((p) => p.id as string);
    for (const id of ids.slice(0, 20)) {
      const { error } = await reporter.rpc("report_content", { p_target_type: "place", p_target_id: id, p_reason: "spam" });
      expect(error).toBeNull();
    }
    const last = await reporter.rpc("report_content", { p_target_type: "place", p_target_id: ids[20], p_reason: "spam" });
    expect(last.error?.message).toContain("rate_limited");
    expect(await rows(reporterId)).toHaveLength(20);
  });

  it("raises profile_incomplete without a handle and not_authenticated has no path for anon (42501)", async () => {
    const { pieceId } = await setup();
    const svcUser = await svc.auth.admin.createUser({ email: "nohandle@test.local", password: "test-password-123", email_confirm: true });
    expect(svcUser.error).toBeNull();
    const nh = asAnon();
    const si = await nh.auth.signInWithPassword({ email: "nohandle@test.local", password: "test-password-123" });
    expect(si.error).toBeNull();
    const r = await nh.rpc("report_content", { p_target_type: "piece", p_target_id: pieceId, p_reason: "spam" });
    expect(r.error?.message).toContain("profile_incomplete");
    const { error } = await asAnon().rpc("report_content", { p_target_type: "piece", p_target_id: pieceId, p_reason: "spam" });
    expect(error?.code).toBe("42501");
  });

  it("lets only admins select reports", async () => {
    const { reporter, reporterId, pieceId } = await setup();
    const rep = await reporter.rpc("report_content", { p_target_type: "piece", p_target_id: pieceId, p_reason: "spam" });
    expect(rep.error).toBeNull();
    expect(await rows(reporterId)).toHaveLength(1);
    const own = await reporter.from("reports").select("id");
    expect(own.error).toBeNull();
    expect(own.data).toHaveLength(0);
    const anon = await asAnon().from("reports").select("id");
    expect(anon.data ?? []).toHaveLength(0);
    const admin = await asAdmin();
    const all = await admin.from("reports").select("id");
    expect(all.error).toBeNull();
    expect(all.data).toHaveLength(1);
  });
});
