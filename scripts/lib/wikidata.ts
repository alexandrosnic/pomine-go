import { USER_AGENT } from "./overpass";

export type Sitelink = { lang: string; title: string };

const WIKIS = ["enwiki", "elwiki", "trwiki"]; // in order of preference

// Pure: reads a wbgetentities response into Q-id -> Wikipedia article (en, then el, then tr).
export function parseSitelinks(json: unknown): Map<string, Sitelink> {
  const out = new Map<string, Sitelink>();
  const entities = (json as { entities?: unknown } | null)?.entities;
  if (!entities || typeof entities !== "object") return out;
  for (const [id, entity] of Object.entries(entities)) {
    const links = (entity as { sitelinks?: Record<string, { title?: unknown }> } | null)?.sitelinks;
    if (!links || Array.isArray(links)) continue;
    for (const wiki of WIKIS) {
      const title = links[wiki]?.title;
      if (typeof title === "string" && title) {
        out.set(id, { lang: wiki.slice(0, 2), title });
        break;
      }
    }
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let lastRequest = 0;

// Looks up Wikipedia articles for Wikidata items, up to 50 ids per request, at most one request
// per second. Never throws; ids that could not be looked up are returned in `failed`.
export async function fetchSitelinks(ids: string[]): Promise<{ found: Map<string, Sitelink>; failed: string[] }> {
  const found = new Map<string, Sitelink>();
  const failed: string[] = [];
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 50) {
    let batch = unique.slice(i, i + 50);
    // one unknown id makes the whole request fail: drop it and ask again
    for (let attempt = 1; attempt <= 4 && batch.length > 0; attempt++) {
      await sleep(Math.max(0, 1000 - (Date.now() - lastRequest)));
      lastRequest = Date.now();
      const url =
        `https://www.wikidata.org/w/api.php?action=wbgetentities&props=sitelinks&format=json` +
        `&sitefilter=${WIKIS.join("|")}&ids=${batch.join("|")}`;
      try {
        const res = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(20_000) });
        if (res.status === 429 || res.status >= 500) {
          const retryAfter = Number(res.headers.get("retry-after"));
          await sleep(Math.min(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 5000 * attempt, 60_000));
          if (attempt === 4) failed.push(...batch);
          continue;
        }
        if (!res.ok) {
          failed.push(...batch);
          break;
        }
        const json = (await res.json()) as { error?: { id?: string } };
        if (json.error) {
          const bad = json.error.id;
          if (bad && batch.includes(bad)) {
            failed.push(bad);
            batch = batch.filter((x) => x !== bad);
            continue;
          }
          failed.push(...batch);
          break;
        }
        for (const [id, link] of parseSitelinks(json)) found.set(id, link);
        break;
      } catch {
        if (attempt === 4) failed.push(...batch);
      }
    }
  }
  return { found, failed };
}
