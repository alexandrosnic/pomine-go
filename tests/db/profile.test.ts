import { beforeEach, describe, expect, it } from "vitest";
import { asAnon, asAdmin, asService, asUser, resetDb, userId } from "./helpers";

const svc = asService();

beforeEach(resetDb);

describe("handle rules", () => {
  it("accepts a null handle and valid handles", async () => {
    const alice = await asUser("alice");
    const id = await userId(alice);
    for (const ok of ["abc", "a_b_9", "a".repeat(20)]) {
      const { error } = await svc.from("profiles").update({ handle: ok }).eq("id", id);
      expect(error, ok).toBeNull();
    }
    const { error } = await svc.from("profiles").update({ handle: null }).eq("id", id);
    expect(error).toBeNull();
  });

  it("rejects short, long, upper-case and odd-character handles", async () => {
    const id = await userId(await asUser("alice"));
    for (const bad of ["ab", "a".repeat(21), "Alice", "al ice", "al-ice", "ålice", "", "admin"]) {
      const { error } = await svc.from("profiles").update({ handle: bad }).eq("id", id);
      expect(error?.code, JSON.stringify(bad)).toBe("23514");
    }
  });
});

describe("my_profile()", () => {
  it("returns the caller's own row including is_admin and accepted_terms_at", async () => {
    const alice = await asUser("alice");
    const id = await userId(alice);
    await svc.from("profiles").update({ accepted_terms_at: "2026-11-30T10:00:00Z" }).eq("id", id);
    const { data, error } = await alice.rpc("my_profile");
    expect(error).toBeNull();
    expect(data).toEqual([
      { id, handle: "alice", is_admin: false, accepted_terms_at: "2026-11-30T10:00:00+00:00" },
    ]);
  });

  it("reports is_admin for an admin", async () => {
    const admin = await asAdmin();
    const { data } = await admin.rpc("my_profile");
    expect(data?.[0]).toMatchObject({ handle: "site_admin", is_admin: true, accepted_terms_at: null });
  });

  it("is not callable by anon", async () => {
    const { error } = await asAnon().rpc("my_profile");
    expect(error).not.toBeNull();
  });
});

describe("direct writes and complete_profile()", () => {
  async function fresh() {
    const svcc = asService();
    const email = `fresh-${crypto.randomUUID().slice(0, 8)}@test.local`;
    const created = await svcc.auth.admin.createUser({ email, password: "test-password-123", email_confirm: true });
    if (created.error) throw created.error;
    const client = asAnon();
    const { error } = await client.auth.signInWithPassword({ email, password: "test-password-123" });
    if (error) throw error;
    return { client, id: created.data.user.id };
  }
  const row = async (id: string) =>
    (await svc.from("profiles").select("handle, accepted_terms_at").eq("id", id).single()).data;

  it("a direct update of handle or accepted_terms_at changes nothing", async () => {
    const { client, id } = await fresh();
    for (const patch of [{ handle: "admin" }, { handle: "sneaky" }, { accepted_terms_at: "2000-01-01T00:00:00Z" }]) {
      const r = await client.from("profiles").update(patch).eq("id", id).select();
      expect(r.error?.code ?? "denied").toMatch(/42501|denied/);
      expect(await row(id)).toEqual({ handle: null, accepted_terms_at: null });
    }
  });

  it("rejects reserved and invalid handles", async () => {
    const { client, id } = await fresh();
    expect((await client.rpc("complete_profile", { p_handle: "admin" })).error?.message).toContain("taken");
    expect((await client.rpc("complete_profile", { p_handle: "Guide" })).error?.message).toContain("taken");
    expect((await client.rpc("complete_profile", { p_handle: "ab" })).error?.message).toContain("invalid");
    expect(await row(id)).toEqual({ handle: null, accepted_terms_at: null });
  });

  it("rejects a handle another user holds", async () => {
    await asUser("alice");
    const { client } = await fresh();
    expect((await client.rpc("complete_profile", { p_handle: "ALICE" })).error?.message).toContain("taken");
  });

  it("sets a lower-cased handle and a recent timestamp once, then refuses a second call", async () => {
    const { client, id } = await fresh();
    const before = Date.now();
    expect((await client.rpc("complete_profile", { p_handle: "Walker_1" })).error).toBeNull();
    const r = await row(id);
    expect(r?.handle).toBe("walker_1");
    expect(Math.abs(new Date(r!.accepted_terms_at!).getTime() - before)).toBeLessThan(60_000);
    const again = await client.rpc("complete_profile", { p_handle: "other_name" });
    expect(again.error?.message).toContain("already_complete");
    expect(await row(id)).toEqual(r);
  });

  it("anon cannot execute it", async () => {
    const { error } = await asAnon().rpc("complete_profile", { p_handle: "someone" });
    expect(error?.code).toBe("42501");
  });
});
