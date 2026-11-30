import type { Lang } from "@/lib/lang";

export interface Translator {
  translate(text: string, to: Lang, from?: string): Promise<{ text: string; detectedFrom: string }>;
}

export interface Speaker {
  speak(text: string, lang: Lang): Promise<{ bytes: Uint8Array; mime: "audio/mpeg" }>;
}

export interface RenditionStore {
  save(
    pieceId: string,
    lang: Lang,
    r: { text: string; isTranslation: boolean; audio?: { bytes: Uint8Array; mime: string } },
  ): Promise<void>;
}

export interface GenerationDeps {
  translator: Translator;
  speaker: Speaker;
  store: RenditionStore;
}
