import { describe, expect, it, vi } from "vitest";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { completeProfile } from "@/app/actions/profile";

describe("completeProfile validation (before any database call)", () => {
  it("needs both boxes, even when called directly", async () => {
    expect(await completeProfile("walker", false, true)).toEqual({ ok: false, error: "terms" });
    expect(await completeProfile("walker", true, false)).toEqual({ ok: false, error: "terms" });
    expect(createClient).not.toHaveBeenCalled();
  });
  it("rejects bad shapes and reserved handles", async () => {
    expect(await completeProfile("ab", true, true)).toEqual({ ok: false, error: "invalid" });
    expect(await completeProfile("a-b-c", true, true)).toEqual({ ok: false, error: "invalid" });
    expect(await completeProfile("Admin", true, true)).toEqual({ ok: false, error: "taken" });
    expect(await completeProfile("GUIDE", true, true)).toEqual({ ok: false, error: "taken" });
    expect(createClient).not.toHaveBeenCalled();
  });
});
