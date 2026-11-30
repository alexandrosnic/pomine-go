import { beforeEach, describe, expect, it, vi } from "vitest";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient }));

import { markVisited } from "@/app/actions/visits";

function client(user: { id: string } | null, rpcResult: { data: unknown; error: unknown } = { data: true, error: null }) {
  const rpc = vi.fn().mockResolvedValue(rpcResult);
  createClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user } }) }, rpc });
  return rpc;
}

beforeEach(() => createClient.mockReset());

describe("markVisited", () => {
  it("returns false without calling the database when signed out", async () => {
    const rpc = client(null);
    expect(await markVisited("p1", 35, 33, 10)).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("passes the fix to record_visit and returns its answer", async () => {
    const rpc = client({ id: "u1" });
    expect(await markVisited("p1", 35.1, 33.2, 12)).toBe(true);
    expect(rpc).toHaveBeenCalledWith("record_visit", { p_place_id: "p1", p_lat: 35.1, p_lng: 33.2, p_accuracy_m: 12 });
  });
  it("returns false when the database says no or errors", async () => {
    client({ id: "u1" }, { data: false, error: null });
    expect(await markVisited("p1", 35, 33, 10)).toBe(false);
    client({ id: "u1" }, { data: null, error: { message: "x" } });
    expect(await markVisited("p1", 35, 33, 10)).toBe(false);
  });
  it("rejects non-finite numbers before calling the database", async () => {
    const rpc = client({ id: "u1" });
    expect(await markVisited("p1", Number.NaN, 33, 10)).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });
});
