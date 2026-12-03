import { describe, expect, it, vi } from "vitest";

const { requireUser, createAdminClient, createClient } = vi.hoisted(() => ({
  requireUser: vi.fn(),
  createAdminClient: vi.fn(),
  createClient: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ requireUser }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient }));
vi.mock("@/lib/supabase/server", () => ({ createClient }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { deleteAccount } from "@/app/actions/account";

describe("deleteAccount guard (before any admin call)", () => {
  it("rejects a handle that is not the caller's and touches nothing", async () => {
    requireUser.mockResolvedValue({ id: "u1", handle: "walker", isAdmin: false });
    for (const wrong of ["someone_else", "", "walker2", undefined as unknown as string]) {
      expect(await deleteAccount(wrong)).toEqual({ ok: false, error: "confirm" });
    }
    expect(createAdminClient).not.toHaveBeenCalled();
    expect(createClient).not.toHaveBeenCalled();
  });
});
