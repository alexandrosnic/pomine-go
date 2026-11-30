// Usage: npx tsx --env-file=.env.local scripts/try-generation.ts "text"
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { googleSpeaker, googleTranslator } from "../src/lib/generation/google";
import { LANGS } from "../src/lib/lang";

const key = process.env.GOOGLE_API_KEY;
if (!key) throw new Error("GOOGLE_API_KEY is not set");
const text = process.argv[2] ?? "The Famagusta Gate was built in 1567.";
const dir = mkdtempSync(join(tmpdir(), "try-generation-"));
const translator = googleTranslator(key);
const speaker = googleSpeaker(key);
for (const lang of LANGS) {
  const t = lang === "en" ? text : (await translator.translate(text, lang, "en")).text;
  const a = await speaker.speak(t, lang);
  writeFileSync(join(dir, `${lang}.mp3`), a.bytes);
  console.log(`${lang}: ${t}`);
}
console.log(`MP3 files in ${dir}`);
