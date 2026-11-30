import { LANGS, isLang, type Lang } from "@/lib/lang";
import type { GenerationDeps } from "./types";

function logFailure(step: string, lang: Lang, pieceId: string, e: unknown) {
  console.error(`generateRenditions: ${step} failed for ${lang}, piece ${pieceId}:`, e instanceof Error ? e.message : "error");
}

export async function generateRenditions(
  piece: { id: string; text: string; lang: string },
  deps: GenerationDeps,
  only?: Lang[],
): Promise<Array<{ lang: Lang; text: boolean; audio: boolean }>> {
  const source = isLang(piece.lang) ? piece.lang : undefined;

  async function one(lang: Lang) {
    const result = { lang, text: false, audio: false };
    try {
      const isTranslation = lang !== source;
      const text = isTranslation
        ? (await deps.translator.translate(piece.text, lang, source)).text
        : piece.text;

      let audio: { bytes: Uint8Array; mime: string } | undefined;
      try {
        audio = await deps.speaker.speak(text, lang);
      } catch (e) {
        logFailure("speech", lang, piece.id, e);
        audio = undefined; // text-only rendition
      }

      try {
        await deps.store.save(piece.id, lang, { text, isTranslation, audio });
        result.text = true;
        result.audio = !!audio;
      } catch (e) {
        if (!audio) throw e;
        logFailure("save with audio", lang, piece.id, e);
        // audio upload may be the cause: keep the text
        await deps.store.save(piece.id, lang, { text, isTranslation });
        result.text = true;
      }
    } catch (e) {
      logFailure("translate/save", lang, piece.id, e);
    }
    return result;
  }

  return Promise.all(LANGS.filter((l) => !only || only.includes(l)).map(one));
}
