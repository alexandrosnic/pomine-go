import type { Speaker, Translator } from "./types";

export const fakeTranslator: Translator = {
  async translate(text, to, from) {
    if (text.includes("FAIL_TRANSLATE")) throw new Error("fake translate failure");
    return { text: `[${to}] ${text}`, detectedFrom: from ?? "und" };
  },
};

export const fakeSpeaker: Speaker = {
  async speak(text) {
    if (text.includes("FAIL_SPEAK")) throw new Error("fake speak failure");
    return { bytes: new Uint8Array([0x49, 0x44, 0x33, 0x04]), mime: "audio/mpeg" };
  },
};
