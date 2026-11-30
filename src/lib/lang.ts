export type Lang = "el" | "en" | "tr";
export const LANGS: Lang[] = ["el", "en", "tr"];
export const LANG_COOKIE = "lang";

export function isLang(v: unknown): v is Lang {
  return typeof v === "string" && (LANGS as string[]).includes(v);
}

export function pickName(names: Record<string, string>, lang: Lang): string {
  return names[lang] ?? names.en ?? names.und ?? Object.values(names)[0] ?? "";
}

export function detectDefaultLang(navigatorLanguage: string): Lang {
  const l = navigatorLanguage.toLowerCase();
  if (l.startsWith("el")) return "el";
  if (l.startsWith("tr")) return "tr";
  return "en";
}
