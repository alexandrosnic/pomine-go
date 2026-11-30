export const PIECE_MIN = 80;
export const PIECE_MAX = 1200;

// Counts characters (code points), like the database's char_length.
export function countChars(s: string): number {
  return [...s].length;
}

export function validatePieceText(
  raw: string,
): { ok: true; text: string } | { ok: false; error: "too_short" | "too_long" } {
  const text = (typeof raw === "string" ? raw : "").replace(/\r\n?/g, "\n").replace(/\n[^\S\n]*(?:\n[^\S\n]*){2,}/g, "\n\n").trim();
  const n = countChars(text);
  if (n < PIECE_MIN) return { ok: false, error: "too_short" };
  if (n > PIECE_MAX) return { ok: false, error: "too_long" };
  return { ok: true, text };
}

export function validatePlaceName(raw: string): { ok: true; name: string } | { ok: false; error: "invalid" } {
  const name = (typeof raw === "string" ? raw : "").trim();
  const n = countChars(name);
  return n >= 2 && n <= 80 ? { ok: true, name } : { ok: false, error: "invalid" };
}
