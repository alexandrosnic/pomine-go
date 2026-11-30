import type { Lang } from "@/lib/lang";
import type { Speaker, Translator } from "./types";

const TRANSLATE_URL = "https://translation.googleapis.com/language/translate/v2";
const TTS_URL = "https://texttospeech.googleapis.com/v1/text:synthesize";

const VOICE_CODE: Record<Lang, string> = { el: "el-GR", en: "en-GB", tr: "tr-TR" };

async function post(url: string, apiKey: string, body: unknown): Promise<unknown> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    // never include the key (or the request) in the error
    throw new Error(`Google API ${new URL(url).hostname} failed with status ${res.status}`);
  }
  return res.json();
}

export function googleTranslator(apiKey: string): Translator {
  return {
    async translate(text, to, from) {
      const json = (await post(TRANSLATE_URL, apiKey, {
        q: text,
        target: to,
        format: "text",
        ...(from && from !== "und" ? { source: from } : {}),
      })) as { data?: { translations?: { translatedText: string; detectedSourceLanguage?: string }[] } };
      const t = json.data?.translations?.[0];
      if (!t) throw new Error("Google translate returned no translation");
      return { text: t.translatedText, detectedFrom: t.detectedSourceLanguage ?? from ?? "und" };
    },
  };
}

export function googleSpeaker(apiKey: string): Speaker {
  return {
    async speak(text, lang) {
      const json = (await post(TTS_URL, apiKey, {
        input: { text },
        voice: { languageCode: VOICE_CODE[lang] },
        audioConfig: { audioEncoding: "MP3" },
      })) as { audioContent?: string };
      if (!json.audioContent) throw new Error("Google TTS returned no audio");
      return { bytes: new Uint8Array(Buffer.from(json.audioContent, "base64")), mime: "audio/mpeg" };
    },
  };
}
