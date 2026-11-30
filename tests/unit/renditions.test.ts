import { afterEach, describe, expect, it, vi } from "vitest";
import { generateRenditions } from "@/lib/generation/renditions";
import { fakeSpeaker, fakeTranslator } from "@/lib/generation/fake";
import type { RenditionStore, Translator } from "@/lib/generation/types";
import type { Lang } from "@/lib/lang";

type Saved = { text: string; isTranslation: boolean; hasAudio: boolean };

function memoryStore() {
  const rows = new Map<Lang, Saved>();
  const store: RenditionStore = {
    async save(_pieceId, lang, r) {
      rows.set(lang, { text: r.text, isTranslation: r.isTranslation, hasAudio: !!r.audio });
    },
  };
  return { rows, store };
}

describe("generateRenditions", () => {
  afterEach(() => vi.restoreAllMocks());

  it("en piece: saves en as original, el and tr as translations, all with audio", async () => {
    const { rows, store } = memoryStore();
    const res = await generateRenditions(
      { id: "p1", text: "Hello gate", lang: "en" },
      { translator: fakeTranslator, speaker: fakeSpeaker, store },
    );
    expect(rows.get("en")).toEqual({ text: "Hello gate", isTranslation: false, hasAudio: true });
    expect(rows.get("el")).toEqual({ text: "[el] Hello gate", isTranslation: true, hasAudio: true });
    expect(rows.get("tr")).toEqual({ text: "[tr] Hello gate", isTranslation: true, hasAudio: true });
    expect(res).toHaveLength(3);
    expect(res.every((r) => r.text && r.audio)).toBe(true);
  });

  it("only: generates just the listed languages", async () => {
    const { rows, store } = memoryStore();
    const res = await generateRenditions(
      { id: "p3", text: "Hello gate", lang: "en" },
      { translator: fakeTranslator, speaker: fakeSpeaker, store },
      ["tr"],
    );
    expect([...rows.keys()]).toEqual(["tr"]);
    expect(res).toEqual([{ lang: "tr", text: true, audio: true }]);
  });

  it('piece in "und": all three saved as translations', async () => {
    const { rows, store } = memoryStore();
    await generateRenditions(
      { id: "p2", text: "Merhaba", lang: "und" },
      { translator: fakeTranslator, speaker: fakeSpeaker, store },
    );
    expect([...rows.keys()].sort()).toEqual(["el", "en", "tr"]);
    expect([...rows.values()].every((r) => r.isTranslation)).toBe(true);
  });

  it("FAIL_SPEAK: three text renditions saved, none with audio, result audio:false", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { rows, store } = memoryStore();
    const res = await generateRenditions(
      { id: "p3", text: "FAIL_SPEAK gate", lang: "en" },
      { translator: fakeTranslator, speaker: fakeSpeaker, store },
    );
    expect(rows.size).toBe(3);
    expect([...rows.values()].some((r) => r.hasAudio)).toBe(false);
    expect(res.every((r) => r.text && !r.audio)).toBe(true);
    expect(errSpy).toHaveBeenCalled();
    for (const lang of ["el", "en", "tr"]) {
      expect(errSpy.mock.calls.some((c) => String(c[0]).includes("p3") && String(c[0]).includes(` ${lang},`))).toBe(true);
    }
  });

  it("translator throws for tr only: el and en saved, tr absent, no exception", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { rows, store } = memoryStore();
    const translator: Translator = {
      async translate(text, to, from) {
        if (to === "tr") throw new Error("boom");
        return fakeTranslator.translate(text, to, from);
      },
    };
    const res = await generateRenditions(
      { id: "p4", text: "Gate", lang: "en" },
      { translator, speaker: fakeSpeaker, store },
    );
    expect([...rows.keys()].sort()).toEqual(["el", "en"]);
    expect(res.find((r) => r.lang === "tr")).toEqual({ lang: "tr", text: false, audio: false });
  });
});
