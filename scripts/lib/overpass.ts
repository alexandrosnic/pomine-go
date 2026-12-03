// Overpass: query, fetch and parse. Parsing is pure so it can be tested without network.

export const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
export const USER_AGENT = "location-stories-seed/0.1 (one-off landmark import)";

// The brief's centre was 35.1740, 33.3640. The OSM relation "Walls of Nicosia" is centred at
// 35.1757, 33.3639 and the Kyrenia Gate sat 874 m from the old centre, with monuments on the
// northern wall clipped by the 900 m circle, so the circle is centred on the walls instead.
export const CENTER = { lat: 35.1757, lng: 33.3639 };
export const RADIUS_M = 900;

export type ParsedPlace = {
  sourceRef: string;
  names: Record<string, string>;
  lat: number;
  lng: number;
  wikipedia?: { lang: string; title: string };
  wikidata?: string;
};

export function buildQuery(center = CENTER, radiusM = RADIUS_M): string {
  const around = `around:${radiusM},${center.lat},${center.lng}`;
  return `[out:json][timeout:60];
(
  nwr(${around})["name"]["historic"];
  nwr(${around})["name"]["tourism"~"^(attraction|museum|gallery|artwork)$"];
  nwr(${around})["name"]["amenity"="place_of_worship"];
);
out center tags;`;
}

// A busy public server answers 429/502/503/504: wait and try again, a few times.
export async function fetchOverpass(query = buildQuery()): Promise<unknown> {
  let status = "";
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch(OVERPASS_URL, {
      method: "POST",
      headers: { "User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ data: query }),
      signal: AbortSignal.timeout(90_000),
    });
    if (res.ok) return res.json();
    status = `${res.status} ${res.statusText}`;
    if (![429, 502, 503, 504].includes(res.status)) break;
    await new Promise((r) => setTimeout(r, 15_000 * attempt));
  }
  throw new Error(`Overpass answered ${status}`);
}

type Tags = Record<string, string>;

function parseWikipediaTag(tag: string | undefined): ParsedPlace["wikipedia"] {
  if (!tag) return undefined;
  const i = tag.indexOf(":");
  if (i < 1) return undefined;
  const lang = tag.slice(0, i).trim().toLowerCase();
  let title = tag.slice(i + 1).replace(/#.*$/, "").trim(); // drop a #section
  // a repeated language prefix: "en:En:Title"
  if (title.toLowerCase().startsWith(`${lang}:`)) title = title.slice(lang.length + 1).trim();
  if (!/^[a-z]{2,3}(-[a-z0-9]+)*$/.test(lang) || !title) return undefined;
  return { lang, title };
}

export function parseOverpass(json: unknown): ParsedPlace[] {
  const elements = (json as { elements?: unknown } | null)?.elements;
  if (!Array.isArray(elements)) return [];
  const out: ParsedPlace[] = [];
  for (const el of elements) {
    const e = el as {
      type?: string;
      id?: number;
      lat?: number;
      lon?: number;
      center?: { lat?: number; lon?: number };
      tags?: Tags;
    };
    const tags = e.tags ?? {};
    const lat = e.lat ?? e.center?.lat;
    const lng = e.lon ?? e.center?.lon;
    if (!e.type || typeof e.id !== "number" || typeof lat !== "number" || typeof lng !== "number") continue;
    const names: Record<string, string> = {};
    if (tags.name?.trim()) names.und = tags.name.trim();
    for (const l of ["el", "en", "tr"]) {
      const v = tags[`name:${l}`]?.trim();
      if (v) names[l] = v;
    }
    if (Object.keys(names).length === 0) continue;
    const place: ParsedPlace = { sourceRef: `${e.type}/${e.id}`, names, lat, lng };
    const wikipedia = parseWikipediaTag(tags.wikipedia);
    if (wikipedia) place.wikipedia = wikipedia;
    const wikidata = tags.wikidata?.trim();
    if (wikidata && /^Q\d+$/.test(wikidata)) place.wikidata = wikidata;
    out.push(place);
  }
  return out;
}

export function displayName(p: ParsedPlace): string {
  return p.names.en ?? p.names.und ?? Object.values(p.names)[0];
}

export function toGeoJSON(places: ParsedPlace[]) {
  return {
    type: "FeatureCollection" as const,
    features: places.map((p) => ({
      type: "Feature" as const,
      geometry: { type: "Point" as const, coordinates: [p.lng, p.lat] },
      properties: { sourceRef: p.sourceRef, name: displayName(p), names: p.names, wikipedia: p.wikipedia ?? null },
    })),
  };
}

export function describeExtent(places: ParsedPlace[], n = 5) {
  const lats = places.map((p) => p.lat);
  const lngs = places.map((p) => p.lng);
  const top = (key: "lat" | "lng", dir: 1 | -1) =>
    [...places].sort((a, b) => dir * (a[key] - b[key])).slice(0, n).map(displayName);
  return {
    bbox: { minLat: Math.min(...lats), maxLat: Math.max(...lats), minLng: Math.min(...lngs), maxLng: Math.max(...lngs) },
    northernmost: top("lat", -1),
    southernmost: top("lat", 1),
    easternmost: top("lng", -1),
    westernmost: top("lng", 1),
  };
}
