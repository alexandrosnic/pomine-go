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
    for (const bad of ["ab", "a".repeat(21), "Alice", "al ice", "al-ice", "ålice", ""]) {
      const { error } = await svc.from("profiles").update({ handle: bad }).eq("id", id);
      expect(error?.code, JSON.stringify(bad)).toBe("23514");
    }
  });

  it("a user cannot set an invalid handle through their own session", async () => {
    const alice = await asUser("alice");
    const id = await userId(alice);
    const { error } = await alice.from("profiles").update({ handle: "AB" }).eq("id", id);
    expect(error?.code).toBe("23514");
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
    expect(data?.[0]).toMatchObject({ handle: "admin", is_admin: true, accepted_terms_at: null });
  });

  it("is not callable by anon", async () => {
    const { error } = await asAnon().rpc("my_profile");
    expect(error).not.toBeNull();
  });
});
