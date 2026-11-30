import { describe, expect, it } from "vitest";
import { validatePieceText, validatePlaceName } from "@/lib/pieces/validate";

describe("validatePieceText", () => {
  it("counts trimmed characters", () => {
    expect(validatePieceText("  " + "a".repeat(79) + "  ")).toEqual({ ok: false, error: "too_short" });
    expect(validatePieceText("a".repeat(80)).ok).toBe(true);
    expect(validatePieceText("  " + "a".repeat(80) + "\n")).toEqual({ ok: true, text: "a".repeat(80) });
    expect(validatePieceText("a".repeat(1200)).ok).toBe(true);
    expect(validatePieceText("a".repeat(1201))).toEqual({ ok: false, error: "too_long" });
  });

  it("collapses runs of blank lines to one", () => {
    const r = validatePieceText("a".repeat(50) + "\n\n\n\n" + "b".repeat(50));
    expect(r).toEqual({ ok: true, text: "a".repeat(50) + "\n\n" + "b".repeat(50) });
  });

  it("counts characters, not UTF-16 units", () => {
    expect(validatePieceText("😀".repeat(80)).ok).toBe(true);
    expect(validatePieceText("😀".repeat(1201))).toEqual({ ok: false, error: "too_long" });
  });
});

describe("validatePlaceName", () => {
  it("accepts 2 to 80 characters after trimming", () => {
    expect(validatePlaceName(" x ")).toEqual({ ok: false, error: "invalid" });
    expect(validatePlaceName(" Ab ")).toEqual({ ok: true, name: "Ab" });
    expect(validatePlaceName("a".repeat(80)).ok).toBe(true);
    expect(validatePlaceName("a".repeat(81))).toEqual({ ok: false, error: "invalid" });
  });
});
