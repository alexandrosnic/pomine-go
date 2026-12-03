import { describe, expect, it } from "vitest";
import overpassSample from "../fixtures/overpass-sample.json";
import wikipediaSample from "../fixtures/wikipedia-summary-sample.json";
import { describeExtent, parseOverpass, toGeoJSON } from "../../scripts/lib/overpass";
import { parseSummary, wikipediaUrl } from "../../scripts/lib/wikipedia";
import { starterText } from "../../scripts/lib/starter";
import wikidataSample from "../fixtures/wikidata-sitelinks-sample.json";
import { parseSitelinks } from "../../scripts/lib/wikidata";

describe("parseOverpass", () => {
  const places = parseOverpass(overpassSample);
  const byRef = Object.fromEntries(places.map((p) => [p.sourceRef, p]));

  it("keeps the named elements and drops the unnamed one", () => {
    expect(places).toHaveLength(5);
    expect(byRef["node/1000000001"]).toBeUndefined();
  });

  it("uses the centre of a way and of a relation", () => {
    expect(byRef["way/28958071"]).toMatchObject({ lat: 35.1765153, lng: 33.3645461 });
    expect(byRef["relation/2580980"]).toBeDefined();
    expect(Number.isFinite(byRef["relation/2580980"].lat)).toBe(true);
  });

  it("puts name:tr in names.tr, name:en in names.en and name in und", () => {
    expect(byRef["node/8173344095"].names).toEqual({
      und: "Girne Kapısı",
      en: "Kyrenia Gate",
      tr: "Girne Kapısı",
    });
    expect(byRef["way/28958071"].names).toEqual({ und: "Selimiye Camii", en: "Selimiye Mosque" });
  });

  it("splits a wikipedia tag into language and title", () => {
    expect(byRef["way/28958071"].wikipedia).toEqual({ lang: "tr", title: "Selimiye Camii (Lefkoşa)" });
    expect(byRef["node/6549028486"].wikipedia).toEqual({ lang: "en", title: "Mevlevi Tekke Museum" });
  });

  it("accepts an element with only a wikidata tag, without a wikipedia entry", () => {
    const p = byRef["way/116919987"];
    expect(p).toBeDefined();
    expect(p.wikipedia).toBeUndefined();
  });

  it("returns the wikidata Q-id when the tag is present", () => {
    expect(byRef["way/116919987"].wikidata).toBe("Q5644014");
    expect(byRef["way/28958071"].wikidata).toBe("Q1476251");
    expect(byRef["node/8173344095"].wikidata).toBeUndefined();
  });

  it("strips a #fragment and a repeated language prefix from wikipedia tags", () => {
    const tag = (wikipedia: string) =>
      parseOverpass({ elements: [{ type: "node", id: 1, lat: 1, lon: 2, tags: { name: "A", wikipedia } }] })[0].wikipedia;
    expect(tag("en:Famagusta Gate#History")).toEqual({ lang: "en", title: "Famagusta Gate" });
    expect(tag("en:En:Laiki Geitonia")).toEqual({ lang: "en", title: "Laiki Geitonia" });
    expect(tag("tr:Selimiye Camii (Lefkoşa)")).toEqual({ lang: "tr", title: "Selimiye Camii (Lefkoşa)" });
    expect(tag("en:#only fragment")).toBeUndefined();
  });

  it("ignores malformed input and malformed wikipedia tags", () => {
    expect(parseOverpass(null)).toEqual([]);
    expect(parseOverpass({ elements: "x" })).toEqual([]);
    const [p] = parseOverpass({
      elements: [{ type: "node", id: 1, lat: 1, lon: 2, tags: { name: "A", wikipedia: "no-colon" } }],
    });
    expect(p.wikipedia).toBeUndefined();
  });

  it("builds GeoJSON and an extent summary", () => {
    const gj = toGeoJSON(places);
    expect(gj.features).toHaveLength(5);
    expect(gj.features[0].geometry.coordinates).toEqual([places[0].lng, places[0].lat]);
    const ext = describeExtent(places, 2);
    expect(ext.bbox.minLat).toBeLessThanOrEqual(ext.bbox.maxLat);
    expect(ext.northernmost).toHaveLength(2);
    expect(ext.northernmost[0]).toBe("Kyrenia Gate");
  });
});

describe("wikipedia", () => {
  it("reads the plain extract and the canonical page URL", () => {
    const s = parseSummary(wikipediaSample);
    expect(s?.type).toBe("standard");
    expect(s?.pageUrl).toBe("https://en.wikipedia.org/wiki/Famagusta_Gate");
    expect(s?.extract.startsWith("The Famagusta Gate")).toBe(true);
    expect(s?.lang).toBe("en");
  });

  it("returns null for a response without an extract", () => {
    expect(parseSummary({ type: "standard" })).toBeNull();
    expect(parseSummary(null)).toBeNull();
  });

  it("builds an encoded article URL with underscores", () => {
    expect(wikipediaUrl("tr", "Selimiye Camii (Lefkoşa)")).toBe(
      "https://tr.wikipedia.org/wiki/Selimiye_Camii_(Lefko%C5%9Fa)",
    );
    expect(wikipediaUrl("en", "AC/DC ?")).toBe("https://en.wikipedia.org/wiki/AC%2FDC_%3F");
  });
});

describe("starterText", () => {
  const sentence = "The old gate stands in the wall. ";

  it("cuts a 2000-character extract at a full stop, at most 1200 characters", () => {
    const extract = sentence.repeat(Math.ceil(2000 / sentence.length)).slice(0, 2000);
    const out = starterText(extract);
    expect(out).not.toBeNull();
    expect(out!.endsWith(".")).toBe(true);
    expect([...out!].length).toBeLessThanOrEqual(1200);
    expect([...out!].length).toBeGreaterThan(1100);
  });

  it("returns null for a 40-character extract", () => {
    expect(starterText("A short text of forty characters long.")).toBeNull();
  });

  it("keeps the real Famagusta Gate extract whole, ending at its last full stop", () => {
    const out = starterText(wikipediaSample.extract);
    expect(out).toBe(wikipediaSample.extract.trim());
  });

  it("normalises whitespace", () => {
    const text = "First sentence of the piece\n\nis here.   Second sentence follows\tright after it, long enough to count.";
    expect(starterText(text)).toBe(
      "First sentence of the piece is here. Second sentence follows right after it, long enough to count.",
    );
  });

  it("accepts ! ? and the Greek question mark as sentence ends", () => {
    const body = "λέξη ".repeat(30);
    expect(starterText(`${body}Τι είναι αυτό; Εδώ`)?.endsWith("αυτό;")).toBe(true);
    expect(starterText(`${body}Is it open? Come`)?.endsWith("open?")).toBe(true);
    expect(starterText(`${body}Look at it! Then`)?.endsWith("it!")).toBe(true);
  });

  it("does not cut at a full stop inside a number or abbreviation without a following space", () => {
    const text = `${"word ".repeat(30)}built in 1.5 years and more.`;
    expect(starterText(text)).toBe(text);
  });

  it("cuts at a word boundary with an ellipsis when no sentence ends within 1200 characters", () => {
    const text = "alpha beta gamma ".repeat(100) + "end.";
    const out = starterText(text)!;
    expect(out.endsWith("…")).toBe(true);
    expect([...out].length).toBeLessThanOrEqual(1200);
    expect(out.slice(0, -1).split(" ").every((w) => ["alpha", "beta", "gamma"].includes(w))).toBe(true);
  });

  it("counts code points, not UTF-16 units", () => {
    const text = "😀".repeat(1300);
    const out = starterText(text)!;
    expect([...out].length).toBeLessThanOrEqual(1200);
    expect(out.endsWith("…")).toBe(true);
  });

  it("returns null when the cut result is under 80 characters", () => {
    expect(starterText("Short first sentence. " + "x".repeat(1500))).toBeNull();
  });
});

describe("parseSitelinks", () => {
  const found = parseSitelinks(wikidataSample);

  it("prefers enwiki, then elwiki, then trwiki", () => {
    expect(found.get("Q6046232")).toEqual({ lang: "en", title: "Famagusta Gate" });
    expect(found.get("Q20949018")).toEqual({ lang: "en", title: "Akkavuk Mosque" });
    expect(found.get("Q20501264")).toEqual({ lang: "tr", title: "Faneromeni Kilisesi" });
  });

  it("leaves out items with no sitelink, missing items and malformed input", () => {
    expect(found.has("Q1000001")).toBe(false);
    expect(found.has("Q1000002")).toBe(false);
    expect(parseSitelinks(null).size).toBe(0);
    expect(parseSitelinks({ entities: 5 }).size).toBe(0);
  });
});
