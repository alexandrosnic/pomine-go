const MAX = 1200;
const MIN = 80;
const SENTENCE_END = new Set([".", "!", "?", ";", ";"]); // ;: Greek question mark

// Starter text from a Wikipedia extract: whitespace normalised, cut at the last sentence end
// within 1200 characters (code points). No sentence end: whole text if it fits, else cut at a
// word boundary with an ellipsis. Under 80 characters: null.
export function starterText(extract: string): string | null {
  const cps = [...extract.replace(/\s+/g, " ").trim()];
  const limit = Math.min(cps.length, MAX);
  let end = -1;
  for (let i = 0; i < limit; i++) {
    if (SENTENCE_END.has(cps[i]) && (i + 1 === cps.length || cps[i + 1] === " ")) end = i;
  }
  let out: string;
  if (end >= 0) {
    out = cps.slice(0, end + 1).join("");
  } else if (cps.length <= MAX) {
    out = cps.join("");
  } else {
    const head = cps.slice(0, MAX - 1); // leave room for the ellipsis
    const space = head.lastIndexOf(" ");
    const kept = space > 0 ? head.slice(0, space) : head;
    out = kept.join("").replace(/[\s,;:]+$/, "") + "…";
  }
  return [...out].length < MIN ? null : out;
}
