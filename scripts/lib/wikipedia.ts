import { USER_AGENT } from "./overpass";

export type Summary = { extract: string; type: string; pageUrl: string | null; lang: string };

export type SummaryResult =
  | { status: "ok"; summary: Summary }
  | { status: "disambiguation" }
  | { status: "not-found" }
  | { status: "error"; message: string };

export function wikipediaUrl(lang: string, title: string): string {
  return `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;
}

export function parseSummary(json: unknown): Summary | null {
  const j = json as {
    extract?: unknown;
    type?: unknown;
    lang?: unknown;
    content_urls?: { desktop?: { page?: unknown } };
  } | null;
  if (!j || typeof j.extract !== "string" || !j.extract.trim()) return null;
  const page = j.content_urls?.desktop?.page;
  return {
    extract: j.extract,
    type: typeof j.type === "string" ? j.type : "standard",
    pageUrl: typeof page === "string" ? page : null,
    lang: typeof j.lang === "string" ? j.lang : "",
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// One article. A busy server (429, 5xx) is retried a few times, honouring Retry-After.
// Never throws: a failure for one place must not stop the run.
export async function fetchSummary(lang: string, title: string): Promise<SummaryResult> {
  const url = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`;
  let last: SummaryResult = { status: "error", message: "no attempt" };
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(20_000),
      });
      if (res.status === 404) return { status: "not-found" };
      if (res.status === 429 || res.status >= 500) {
        last = { status: "error", message: `HTTP ${res.status}` };
        const retryAfter = Number(res.headers.get("retry-after"));
        await sleep(Math.min(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 5000 * attempt, 60_000));
        continue;
      }
      if (!res.ok) return { status: "error", message: `HTTP ${res.status}` };
      const summary = parseSummary(await res.json());
      if (!summary) return { status: "not-found" };
      if (summary.type === "disambiguation") return { status: "disambiguation" };
      return { status: "ok", summary: { ...summary, lang: summary.lang || lang } };
    } catch (e) {
      return { status: "error", message: e instanceof Error ? e.message : "request failed" };
    }
  }
  return last;
}
