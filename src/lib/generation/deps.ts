import { createAdminClient } from "@/lib/supabase/admin";
import { fakeSpeaker, fakeTranslator } from "./fake";
import { googleSpeaker, googleTranslator } from "./google";
import type { GenerationDeps, RenditionStore } from "./types";

export function supabaseRenditionStore(): RenditionStore {
  return {
    async save(pieceId, lang, r) {
      const db = createAdminClient();
      let audioPath: string | null = null;
      if (r.audio) {
        const path = `gen/${pieceId}/${lang}.mp3`;
        const up = await db.storage.from("audio").upload(path, r.audio.bytes, {
          contentType: r.audio.mime,
          upsert: true,
        });
        if (up.error) throw new Error(`audio upload failed: ${up.error.message}`);
        audioPath = path;
      }
      const { error } = await db.from("piece_renditions").upsert({
        piece_id: pieceId,
        lang,
        text: r.text,
        audio_path: audioPath,
        is_translation: r.isTranslation,
      });
      if (error) throw new Error(`rendition save failed: ${error.message}`);
    },
  };
}

export function getGenerationDeps(): GenerationDeps {
  const provider =
    process.env.GENERATION_PROVIDER || (process.env.NODE_ENV === "production" ? "" : "fake");
  if (provider === "fake") {
    return { translator: fakeTranslator, speaker: fakeSpeaker, store: supabaseRenditionStore() };
  }
  if (provider === "google") {
    const key = process.env.GOOGLE_API_KEY;
    if (!key) throw new Error("GENERATION_PROVIDER=google but GOOGLE_API_KEY is not set");
    return { translator: googleTranslator(key), speaker: googleSpeaker(key), store: supabaseRenditionStore() };
  }
  throw new Error("GENERATION_PROVIDER must be 'google' or 'fake' (required in production)");
}
