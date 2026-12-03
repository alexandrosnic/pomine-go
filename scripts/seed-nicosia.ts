// One-off import of walled-Nicosia landmarks from OpenStreetMap, with a Wikipedia starter piece
// under the house account "guide" for every landmark that has an article.
//
// Usage: npm run seed:nicosia -- [--dry-run] [--no-pieces] [--yes] [--geojson <file>] [--overpass-file <file>]
//   --dry-run              write nothing to the database, call no generation provider
//   --no-pieces            import places only
//   --yes                  required to write to a database that is not on localhost
//   --geojson <file>       also write the places as GeoJSON, to look at them on a map
//   --overpass-file <file> read a saved Overpass response instead of querying (development)
// The database comes from the environment (NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY).
import { readFileSync, writeFileSync } from "node:fs";
import { createAdminClient } from "../src/lib/supabase/admin";
import { getGenerationDeps } from "../src/lib/generation/deps";
import { generateRenditions } from "../src/lib/generation/renditions";
import { LANGS, isLang, type Lang } from "../src/lib/lang";
import {
  CENTER,
  RADIUS_M,
  describeExtent,
  displayName,
  fetchOverpass,
  parseOverpass,
  toGeoJSON,
  type ParsedPlace,
} from "./lib/overpass";
import { fetchSummary, wikipediaUrl } from "./lib/wikipedia";
import { fetchSitelinks } from "./lib/wikidata";
import { starterText } from "./lib/starter";

type Db = ReturnType<typeof createAdminClient>;

const HOUSE_HANDLE = "guide";
const HOUSE_EMAIL = "guide@house.invalid";

function parseArgs(argv: string[]) {
  const flags = new Set<string>();
  const values: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--geojson" || a === "--overpass-file") {
      const v = argv[++i];
      if (!v || v.startsWith("--")) throw new Error(`${a} needs a file path`);
      values[a] = v;
    } else if (["--dry-run", "--no-pieces", "--yes"].includes(a)) {
      flags.add(a);
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return {
    dryRun: flags.has("--dry-run"),
    noPieces: flags.has("--no-pieces"),
    yes: flags.has("--yes"),
    geojson: values["--geojson"],
    overpassFile: values["--overpass-file"],
  };
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// The city is defined in seed.sql: 8 km buffer around 35.1740 N, 33.3640 E (not the landmark circle).
const CITY_CENTER = { lat: 35.174, lng: 33.364 };

// Geography buffers use 8 segments per quarter, so 32 points.
function cityBoundaryEwkt(): string {
  const R = 6371008.8;
  const d = 8000 / R;
  const lat1 = (CITY_CENTER.lat * Math.PI) / 180;
  const lng1 = (CITY_CENTER.lng * Math.PI) / 180;
  const pts: string[] = [];
  for (let i = 0; i < 32; i++) {
    const brg = (2 * Math.PI * i) / 32;
    const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brg));
    const lng2 =
      lng1 + Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
    pts.push(`${((lng2 * 180) / Math.PI).toFixed(6)} ${((lat2 * 180) / Math.PI).toFixed(6)}`);
  }
  pts.push(pts[0]);
  return `SRID=4326;POLYGON((${pts.join(",")}))`;
}

async function ensureCity(db: Db, dryRun: boolean): Promise<string> {
  const { data, error } = await db.from("cities").select("id").eq("slug", "nicosia").maybeSingle();
  if (error) throw new Error(`reading cities failed: ${error.message}`);
  if (data) return "city nicosia: already present";
  if (dryRun) return "city nicosia: would be created";
  const { error: insErr } = await db.from("cities").insert({
    slug: "nicosia",
    name: { en: "Nicosia", el: "Λευκωσία", tr: "Lefkoşa" },
    boundary: cityBoundaryEwkt(),
  });
  if (insErr) throw new Error(`creating city failed: ${insErr.message}`);
  return "city nicosia: created";
}

// Returns the house profile id, or null when it does not exist yet (dry run only).
async function ensureHouse(db: Db, dryRun: boolean): Promise<{ id: string | null; note: string }> {
  const { data, error } = await db.from("profiles").select("id, is_house").eq("handle", HOUSE_HANDLE).maybeSingle();
  if (error) throw new Error(`reading profiles failed: ${error.message}`);
  if (data) {
    if (!data.is_house) throw new Error(`the handle '${HOUSE_HANDLE}' belongs to a profile that is not the house profile`);
    return { id: data.id, note: "house profile guide: already present" };
  }
  if (dryRun) return { id: null, note: "house profile guide: would be created" };

  // no password and an unconfirmed placeholder address: nobody can log in as the house profile
  let userId: string | undefined;
  const created = await db.auth.admin.createUser({ email: HOUSE_EMAIL, email_confirm: false });
  if (created.data?.user) {
    userId = created.data.user.id;
  } else {
    // a previous run may have stopped after creating the auth user
    for (let page = 1; page < 50 && !userId; page++) {
      const list = await db.auth.admin.listUsers({ page, perPage: 1000 });
      if (list.error || list.data.users.length === 0) break;
      userId = list.data.users.find((u) => u.email === HOUSE_EMAIL)?.id;
    }
  }
  if (!userId) throw new Error(`creating the house user failed: ${created.error?.message ?? "unknown error"}`);
  const { error: upErr } = await db.from("profiles").update({ handle: HOUSE_HANDLE, is_house: true }).eq("id", userId);
  if (upErr) throw new Error(`marking the house profile failed: ${upErr.message}`);
  return { id: userId, note: "house profile guide: created" };
}

type ExistingPlace = {
  id: string;
  source_ref: string;
  names: Record<string, string>;
  wikipedia_url: string | null;
  hidden: boolean;
};

async function readExistingPlaces(db: Db, refs: string[]): Promise<Map<string, ExistingPlace>> {
  const found = new Map<string, ExistingPlace>();
  for (const part of chunks(refs, 100)) {
    const { data, error } = await db
      .from("places")
      .select("id, source_ref, names, wikipedia_url, hidden")
      .eq("source", "osm")
      .in("source_ref", part);
    if (error) throw new Error(`reading places failed: ${error.message}`);
    for (const row of data ?? []) found.set(row.source_ref, row as ExistingPlace);
  }
  return found;
}

const wikiUrlOf = (p: ParsedPlace) => (p.wikipedia ? wikipediaUrl(p.wikipedia.lang, p.wikipedia.title) : null);

// Inserts the places that are missing. Existing rows are only ever filled in: name keys the row
// lacks are added and a missing article link is set; nothing is changed or removed, and `hidden`
// is never written, so a place an admin hid stays hidden.
async function syncPlaces(db: Db, places: ParsedPlace[], existing: Map<string, ExistingPlace>) {
  const missing = places.filter((p) => !existing.has(p.sourceRef));
  const ids = new Map<string, string>([...existing].map(([ref, row]) => [ref, row.id]));
  for (const part of chunks(missing, 100)) {
    const { data, error } = await db
      .from("places")
      .insert(
        part.map((p) => ({
          source: "osm",
          source_ref: p.sourceRef,
          names: p.names,
          location: `SRID=4326;POINT(${p.lng} ${p.lat})`,
          wikipedia_url: wikiUrlOf(p),
        })),
      )
      .select("id, source_ref");
    if (error) throw new Error(`inserting places failed: ${error.message}`);
    for (const row of data ?? []) ids.set(row.source_ref, row.id);
  }
  let updated = 0;
  for (const p of places) {
    const row = existing.get(p.sourceRef);
    if (!row) continue;
    const url = wikiUrlOf(p);
    const patch: { names?: Record<string, string>; wikipedia_url?: string } = {};
    const names = { ...p.names, ...row.names }; // existing keys win
    if (Object.keys(names).length > Object.keys(row.names).length) patch.names = names;
    if (url && !row.wikipedia_url) patch.wikipedia_url = url;
    if (Object.keys(patch).length === 0) continue;
    const { error } = await db.from("places").update(patch).eq("id", row.id);
    if (error) console.error(`could not update ${p.sourceRef}: ${error.message}`);
    else updated++;
  }
  return { ids, added: missing.length, present: places.length - missing.length, updated };
}

type HousePiece = { id: string; place_id: string; original_lang: string; original_text: string; hidden: boolean };

async function houseSeededPieces(db: Db, houseId: string, placeIds: string[]): Promise<HousePiece[]> {
  const out: HousePiece[] = [];
  for (const part of chunks(placeIds, 100)) {
    const { data, error } = await db
      .from("pieces")
      .select("id, place_id, original_lang, original_text, hidden")
      .eq("author_id", houseId)
      .in("place_id", part);
    if (error) throw new Error(`reading pieces failed: ${error.message}`);
    out.push(...((data ?? []) as HousePiece[]));
  }
  return out;
}

// Launch languages whose rendition is missing or has no audio, per piece id.
async function missingRenditions(db: Db, pieceIds: string[]): Promise<Map<string, Lang[]>> {
  const complete = new Map<string, Set<string>>();
  for (const part of chunks(pieceIds, 100)) {
    const { data, error } = await db.from("piece_renditions").select("piece_id, lang, audio_path").in("piece_id", part);
    if (error) throw new Error(`reading renditions failed: ${error.message}`);
    for (const r of data ?? []) {
      if (!r.audio_path) continue;
      if (!complete.has(r.piece_id)) complete.set(r.piece_id, new Set());
      complete.get(r.piece_id)!.add(r.lang);
    }
  }
  const missing = new Map<string, Lang[]>();
  for (const id of pieceIds) {
    const gaps = LANGS.filter((l) => !complete.get(id)?.has(l));
    if (gaps.length) missing.set(id, gaps);
  }
  return missing;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { dryRun } = args;

  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!rawUrl || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    fail("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (npm run seed:nicosia loads .env.local).");
  }
  const host = new URL(rawUrl).hostname;
  const isLocal = host === "127.0.0.1" || host === "localhost";
  console.log(`Database: ${host}${isLocal ? " (local)" : ""}${dryRun ? " [dry run: nothing will be written]" : ""}`);
  if (!dryRun && !isLocal && !args.yes) {
    fail(`This would write to ${host}. Re-run with --yes to confirm.`);
  }

  const provider = process.env.GENERATION_PROVIDER || (process.env.NODE_ENV === "production" ? "" : "fake");
  const keyMissing = provider === "google" && !process.env.GOOGLE_API_KEY;
  if (!args.noPieces && keyMissing) {
    const msg = "GENERATION_PROVIDER=google but GOOGLE_API_KEY is empty: starter pieces could not be generated.";
    if (!dryRun) fail(`${msg} Nothing was written. Set the key, use GENERATION_PROVIDER=fake, or pass --no-pieces.`);
    console.warn(`Warning: ${msg}`);
  }

  // 1. places from Overpass
  const json = args.overpassFile
    ? JSON.parse(readFileSync(args.overpassFile, "utf8"))
    : await fetchOverpass();
  const places = parseOverpass(json);
  if (places.length === 0) fail("Overpass returned no places; nothing to do.");
  console.log(`Overpass: ${places.length} named places within ${RADIUS_M} m of ${CENTER.lat}, ${CENTER.lng}`);
  if (args.geojson) {
    writeFileSync(args.geojson, JSON.stringify(toGeoJSON(places), null, 2));
    console.log(`GeoJSON written to ${args.geojson}`);
  }
  if (dryRun) {
    const e = describeExtent(places);
    console.log(
      `Bounding box: lat ${e.bbox.minLat.toFixed(5)} to ${e.bbox.maxLat.toFixed(5)}, lng ${e.bbox.minLng.toFixed(5)} to ${e.bbox.maxLng.toFixed(5)}`,
    );
    console.log(`Northernmost: ${e.northernmost.join("; ")}`);
    console.log(`Southernmost: ${e.southernmost.join("; ")}`);
    console.log(`Easternmost:  ${e.easternmost.join("; ")}`);
    console.log(`Westernmost:  ${e.westernmost.join("; ")}`);
  }

  // places with no usable wikipedia tag: look for a Wikipedia article through their Wikidata item
  const viaWikidata = new Set<string>();
  const lookup = places.filter((p) => !p.wikipedia && p.wikidata);
  if (lookup.length > 0) {
    const { found, failed } = await fetchSitelinks(lookup.map((p) => p.wikidata!));
    for (const p of lookup) {
      const link = found.get(p.wikidata!);
      if (link) {
        p.wikipedia = link;
        viaWikidata.add(p.sourceRef);
      }
    }
    console.log(
      `Wikidata: ${lookup.length} places without a wikipedia tag, ${viaWikidata.size} have an article` +
        (failed.length ? `, ${failed.length} could not be looked up` : ""),
    );
  }

  // 2. city, house profile and places in the database
  const db = createAdminClient();
  let house: { id: string | null; note: string };
  let existing = new Map<string, ExistingPlace>();
  try {
    console.log(await ensureCity(db, dryRun));
    house = await ensureHouse(db, dryRun);
    console.log(house.note);
    existing = await readExistingPlaces(db, places.map((p) => p.sourceRef));
  } catch (e) {
    if (!dryRun) throw e;
    console.warn(`Dry run could not read the database (${e instanceof Error ? e.message : "error"}); assuming it is empty.`);
    house = { id: null, note: "" };
  }

  let ids: Map<string, string>;
  let added: number, present: number;
  if (dryRun) {
    ids = new Map([...existing].map(([ref, row]) => [ref, row.id]));
    present = places.filter((p) => existing.has(p.sourceRef)).length;
    added = places.length - present;
  } else {
    const r = await syncPlaces(db, places, existing);
    ids = r.ids;
    added = r.added;
    present = r.present;
    if (r.updated) console.log(`Filled in missing names or article links on ${r.updated} existing places`);
  }

  // 3. starter pieces
  const noArticle = places.filter((p) => !p.wikipedia).length;
  const withArticle = places.filter((p) => p.wikipedia);
  const stats = { added: 0, repaired: 0, alreadyHave: 0, disambiguation: 0, tooShort: 0, notFound: 0, failed: 0, noRenditions: 0 };

  if (!args.noPieces) {
    const deps = dryRun ? null : getGenerationDeps();
    const seededIds = [...ids.values()];
    const housePieces = house.id && seededIds.length > 0 ? await houseSeededPieces(db, house.id, seededIds) : [];
    const haveHouse = new Set(housePieces.map((x) => x.place_id)); // hidden or not: never add a second
    const hiddenPlaceIds = new Set([...existing.values()].filter((x) => x.hidden).map((x) => x.id));

    // repair: visible house pieces whose renditions are missing or have no audio
    const visible = housePieces.filter((x) => !x.hidden && !hiddenPlaceIds.has(x.place_id));
    const missing = await missingRenditions(db, visible.map((x) => x.id));
    for (const piece of visible) {
      const gaps = missing.get(piece.id);
      if (!gaps) continue;
      if (dryRun) {
        stats.repaired++;
        console.log(`  would repair ${gaps.join(", ")} for piece ${piece.id}`);
        continue;
      }
      try {
        const results = await generateRenditions(
          { id: piece.id, text: piece.original_text, lang: piece.original_lang },
          deps!,
          gaps,
        );
        if (results.every((x) => x.text && x.audio)) {
          stats.repaired++;
          console.log(`  repaired ${gaps.join(", ")} for piece ${piece.id}`);
        } else {
          stats.failed++;
          console.log(`  repair incomplete for piece ${piece.id} (will be tried again next run)`);
        }
      } catch (e) {
        stats.failed++;
        console.log(`  could not repair piece ${piece.id} (${e instanceof Error ? e.message : "error"})`);
      }
    }

    let lastRequest = 0;
    for (const p of withArticle) {
      const placeId = ids.get(p.sourceRef);
      if (placeId && haveHouse.has(placeId)) {
        stats.alreadyHave++;
        continue;
      }
      let { lang, title } = p.wikipedia!;
      let label = `${p.sourceRef} ${displayName(p)} (${lang}:${title})`;
      await sleep(Math.max(0, 1000 - (Date.now() - lastRequest))); // one Wikipedia request per second
      lastRequest = Date.now();
      let r = await fetchSummary(lang, title);
      if (r.status === "not-found" && p.wikidata && !viaWikidata.has(p.sourceRef)) {
        // the tagged article does not exist: try the Wikipedia article of the Wikidata item
        const link = (await fetchSitelinks([p.wikidata])).found.get(p.wikidata);
        if (link && !(link.lang === lang && link.title === title)) {
          ({ lang, title } = link);
          label = `${p.sourceRef} ${displayName(p)} (${lang}:${title}, via Wikidata)`;
          await sleep(Math.max(0, 1000 - (Date.now() - lastRequest)));
          lastRequest = Date.now();
          r = await fetchSummary(lang, title);
          if (r.status === "ok") {
            viaWikidata.add(p.sourceRef);
            if (!dryRun && placeId) {
              await db.from("places").update({ wikipedia_url: wikipediaUrl(lang, title) }).eq("id", placeId).is("wikipedia_url", null);
            }
          }
        }
      }
      if (r.status === "not-found") {
        stats.notFound++;
        console.log(`  no article: ${label}`);
        continue;
      }
      if (r.status === "error") {
        stats.failed++;
        console.log(`  Wikipedia error (${r.message}): ${label}`);
        continue;
      }
      if (r.status === "disambiguation") {
        stats.disambiguation++;
        console.log(`  disambiguation page, skipped: ${label}`);
        continue;
      }
      const text = starterText(r.summary.extract);
      if (!text) {
        stats.tooShort++;
        console.log(`  extract too short, skipped: ${label}`);
        continue;
      }
      const originalLang = isLang(r.summary.lang) ? r.summary.lang : "und";
      const attributionUrl = r.summary.pageUrl ?? wikipediaUrl(lang, title);
      if (dryRun) {
        stats.added++;
        console.log(`  would add starter piece [${originalLang}, ${[...text].length} chars]: ${label}`);
        continue;
      }
      try {
        const { data, error } = await db
          .from("pieces")
          .insert({
            place_id: placeId,
            author_id: house.id,
            original_lang: originalLang,
            original_text: text,
            attribution_url: attributionUrl,
          })
          .select("id")
          .single();
        if (error) throw new Error(error.message);
        stats.added++;
        const results = await generateRenditions({ id: data.id, text, lang: originalLang }, deps!);
        const saved = results.filter((x) => x.text).length;
        if (saved < results.length) {
          stats.noRenditions++;
          console.log(`  piece added but ${results.length - saved} renditions failed (repaired on the next run): ${label}`);
        } else {
          console.log(`  starter piece added: ${label}`);
        }
      } catch (e) {
        stats.failed++;
        console.log(`  could not add starter piece (${e instanceof Error ? e.message : "error"}): ${label}`);
      }
    }
  }

  console.log("");
  console.log(dryRun ? "Dry run summary (nothing was written)" : "Summary");
  console.log(`  places ${dryRun ? "to add" : "added"}: ${added}`);
  console.log(`  places already present: ${present}`);
  console.log(`  starter pieces ${dryRun ? "to add" : "added"}: ${stats.added}`);
  console.log(`  starter pieces ${dryRun ? "to repair" : "repaired"}: ${stats.repaired}`);
  console.log(`  places without an article: ${noArticle}`);
  console.log(`  resolved via Wikidata: ${viaWikidata.size}`);
  if (!args.noPieces) {
    console.log(
      `  skipped: ${stats.alreadyHave} already have a house piece, ${stats.notFound} article not found, ` +
        `${stats.disambiguation} disambiguation, ${stats.tooShort} extract too short, ${stats.failed} errors` +
        (stats.noRenditions ? `, ${stats.noRenditions} pieces with failed renditions` : ""),
    );
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : "seed failed");
  process.exit(1);
});
