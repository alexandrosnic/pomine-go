# Location Stories App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A mobile web app where people read or listen to short user-written pieces about places around them, add their own, and earn a reputation from how those pieces are rated, launched with the whole walled city of Nicosia seeded.

**Architecture:** A Next.js (App Router, TypeScript) web app talks to Supabase. Postgres with PostGIS holds places, pieces, ratings and visits; all location and ranking logic lives in SQL functions called over RPC, protected by row-level security. Translation and audio are produced on the server when a piece is posted or edited and stored as per-language renditions.

**Tech Stack:** Next.js + React + TypeScript (latest stable from `create-next-app`), Supabase (`@supabase/supabase-js`, `@supabase/ssr`, Supabase CLI for local Postgres/PostGIS), MapLibre GL JS with OpenFreeMap tiles, Google Cloud Translation and Text-to-Speech (REST, one API key), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-30-location-stories-design.md`

## Global Constraints

- Launch languages are exactly `el`, `en`, `tr`. The type `Lang = 'el' | 'en' | 'tr'` is the only language type in app code.
- No account is needed to browse, read or listen. Sign-in is needed to add a place, add a piece, rate, or report.
- Translation and audio are generated only when a signed-in author posts or edits a piece. No anonymous request may call a paid service.
- A contributor's score must never rise merely from posting. An unrated piece contributes 0.
- A piece is 80 to 1200 characters of plain text. Text is always rendered as text, never as HTML.
- "Nearby" is 300 m. "At the place" is the place's own `radius_m` (default 100). A location fix with accuracy worse than 75 m never counts as being at a place.
- Posting limit: 10 pieces per account per rolling 24 hours.
- Every place records its `source`: `osm`, `wikidata` or `user`. The map shows OpenStreetMap attribution at all times.
- Starter pieces show "From Wikipedia, CC BY-SA" with a link to the article.
- The app must stay usable when location or microphone permission is refused.
- Secrets (`SUPABASE_SERVICE_ROLE_KEY`, `GOOGLE_API_KEY`) are read only in server code and never committed. `.env.local` is git-ignored; `.env.example` lists the names.
- Append a line to `CHANGELOG.md` at the project root in every task's commit.
- Not in this plan: native apps, background alerts, payments, following, messaging, comments, pre-approval of pieces.

## Review Focus

1. Location permission refused, or no fix arrives: the map still loads centred on old Nicosia and a place can be opened by tapping it. (Test in Task 4.)
2. Translation or speech service fails or times out while posting: the piece is still saved and readable in its original language, missing renditions show "Audio not ready", and the author can retry. (Test in Task 6 and Task 7.)
3. A jittery or coarse GPS fix in dense streets: no visit is recorded, no rating is marked on-site, and the surfaced place does not flip back and forth between neighbours. (Test in Task 8 and Task 9.)
4. Pasted markup, emoji-only or whitespace-padded text in a piece or place name: length is checked after trimming, and markup appears as literal characters. (Test in Task 7.)
5. A user drops a pin on a landmark that already exists: they are shown the existing places within 30 m and asked to pick one before a duplicate is created. (Test in Task 7.)

## File Structure

```
supabase/migrations/0001_schema.sql        tables, indexes, RLS
supabase/migrations/0002_functions.sql     RPC functions, ranking, scoring
supabase/seed.sql                          Nicosia city row, house account (local dev)
src/lib/lang.ts                            Lang type, name picking, default language
src/lib/geo.ts                             distance, fix quality, surfacing choice
src/lib/supabase/{client,server,admin}.ts  Supabase clients (browser, server, service role)
src/lib/generation/{types,google,fake,renditions}.ts   translate + speak + pipeline
src/lib/pieces/validate.ts                 piece and place-name validation
src/app/page.tsx                           walking screen (map + nearby + card)
src/app/place/[id]/page.tsx                place page: all pieces
src/app/add/piece/[placeId]/page.tsx       write or edit a piece
src/app/add/place/page.tsx                 drop a pin
src/app/u/[handle]/page.tsx                profile
src/app/leaderboard/[city]/page.tsx        city leaderboard
src/app/admin/page.tsx                     reports, hide/unhide
src/app/{terms,privacy}/page.tsx           legal text
src/app/auth/*                             sign-in, callback, first-run handle
src/app/actions/*.ts                       server actions (pieces, places, ratings, reports)
src/components/*                           Map, PlaceCard, PiecePlayer, LanguagePicker, Stars, DictateButton, Recorder
scripts/seed-nicosia.ts                    one-off import of places and starter pieces
tests/unit/*  tests/db/*  tests/e2e/*
```

---

### Task 1: Project skeleton

**Files:**
- Create: the Next.js app in the project root (keep the existing `docs/`), `vitest.config.ts`, `playwright.config.ts`, `supabase/config.toml`, `.env.example`, `CHANGELOG.md`, `public/manifest.webmanifest`, `tests/unit/smoke.test.ts`, `tests/e2e/smoke.spec.ts`

**Interfaces:**
- Produces: npm scripts `dev`, `build`, `test` (Vitest unit), `test:db` (Vitest against local Supabase), `test:e2e` (Playwright, mobile Chrome profile, `GENERATION_PROVIDER=fake`), `db:reset` (`supabase db reset`).

- [ ] **Step 1:** `git init`. Scaffold with `npx create-next-app@latest . --typescript --app --src-dir --eslint --tailwind --no-turbopack`. Install `@supabase/supabase-js @supabase/ssr maplibre-gl` and dev deps `vitest @playwright/test supabase`.
- [ ] **Step 2:** `npx supabase init`; enable the `postgis` extension in the first migration (Task 2). Confirm Docker is available with `docker info`; if it is not, stop and report, since `test:db` depends on it.
- [ ] **Step 3:** Add `manifest.webmanifest` (name "Location Stories", `display: standalone`, `start_url: /`) and link it from the root layout. No service worker.
- [ ] **Step 4:** Write `tests/e2e/smoke.spec.ts`: visiting `/` returns 200 and the page has a `<main>`. Write `tests/unit/smoke.test.ts`: `expect(1 + 1).toBe(2)`.
- [ ] **Step 5:** Run `npm test` and `npm run test:e2e`. Expected: both pass.
- [ ] **Step 6:** Commit: `chore: project skeleton`.

---

### Task 2: Schema and access rules

**Files:**
- Create: `supabase/migrations/0001_schema.sql`, `supabase/seed.sql`, `tests/db/helpers.ts`, `tests/db/rls.test.ts`

**Interfaces:**
- Produces these tables (all `id uuid default gen_random_uuid()` unless noted):
  - `profiles(id uuid pk references auth.users on delete cascade, handle text unique, is_admin bool default false, is_house bool default false, accepted_terms_at timestamptz, created_at)`
  - `cities(id, slug text unique, name jsonb, boundary geography(Polygon,4326))`
  - `places(id, source text check in ('osm','wikidata','user'), source_ref text, names jsonb, location geography(Point,4326), radius_m int default 100, wikipedia_url text, created_by uuid references profiles on delete set null, hidden bool default false, created_at)`; unique `(source, source_ref)` where `source_ref` is not null; GiST index on `location`
  - `pieces(id, place_id references places on delete cascade, author_id references profiles on delete cascade, original_lang text, original_text text, own_audio_path text, attribution_url text, hidden bool default false, created_at, updated_at)`
  - `piece_renditions(piece_id references pieces on delete cascade, lang text check in ('el','en','tr'), text text, audio_path text, is_translation bool, primary key (piece_id, lang))`
  - `ratings(piece_id references pieces on delete cascade, user_id references profiles on delete cascade, stars int check between 1 and 5, on_site bool default false, updated_at, primary key (piece_id, user_id))`
  - `visits(user_id references profiles on delete cascade, place_id references places on delete cascade, visited_at, primary key (user_id, place_id))`
  - `reports(id, reporter_id references profiles on delete cascade, target_type text check in ('piece','place'), target_id uuid, reason text, created_at, resolved_at)`
- Produces storage bucket `audio` (public read) with paths `gen/{piece_id}/{lang}.mp3` and `own/{piece_id}`.
- Produces `tests/db/helpers.ts`: `asAnon()`, `asUser(handle: string)`, `asAdmin()` returning Supabase clients against the local stack, and `resetDb()`.
- `seed.sql` inserts the city `nicosia` (boundary: 8 km buffer around 35.1740 N, 33.3640 E, as a polygon) and a house profile with handle `guide`, `is_house = true`.

Access rules (RLS):
- `places`, `pieces`, `piece_renditions`: anyone can select rows that are not hidden (renditions follow their piece); admins select all.
- `profiles`: anyone can select `id, handle, is_house`; a user can update only their own `handle` and `accepted_terms_at`.
- `places`: signed-in users insert with `source = 'user'` and `created_by = auth.uid()` only.
- `pieces`: insert and update go through the functions in Task 3 and Task 7 only (no direct insert policy); authors can delete their own.
- `ratings`, `visits`: no direct writes (functions only); a user can select their own.
- `reports`: signed-in users insert their own; only admins select or update.
- `hidden` on places and pieces: only admins can change it.

- [ ] **Step 1:** Write `tests/db/rls.test.ts` with these cases, each expecting the stated result:
  - anon selects a visible place: 1 row; a hidden place: 0 rows
  - anon inserts a place: error
  - user inserts a place with `source: 'osm'`: error; with `source: 'user'`: ok
  - user inserts directly into `pieces`: error
  - user A updates user B's profile handle: 0 rows changed
  - user sets `hidden = true` on a place: 0 rows changed; admin: 1 row
  - anon selects `reports`: 0 rows; admin: all rows
  - deleting a user in `auth.users` removes their pieces and ratings
- [ ] **Step 2:** Run `npm run test:db`. Expected: fail, relations do not exist.
- [ ] **Step 3:** Write `0001_schema.sql` and `seed.sql` to the interface above.
- [ ] **Step 4:** Run `npm run db:reset && npm run test:db`. Expected: pass.
- [ ] **Step 5:** Commit: `feat: schema and access rules`.

---

### Task 3: Nearby, ranking and scoring functions

**Files:**
- Create: `supabase/migrations/0002_functions.sql`, `tests/db/nearby.test.ts`, `tests/db/ranking.test.ts`

**Interfaces:**
- Consumes: Task 2 tables and test helpers.
- Produces (all callable over RPC; `security definer` only where noted):
  - `places_nearby(p_lat float8, p_lng float8, p_radius_m int default 300) returns table(id uuid, names jsonb, lat float8, lng float8, radius_m int, source text, distance_m float8, piece_count int)` ordered by `distance_m`
  - `places_in_bounds(p_west float8, p_south float8, p_east float8, p_north float8) returns table(id uuid, names jsonb, lat float8, lng float8, radius_m int, source text, piece_count int)`, limit 500
  - view `piece_stats(piece_id, quality numeric, rating_count int)`
  - `pieces_for_place(p_place_id uuid, p_lang text) returns table(id uuid, author_handle text, is_house bool, text text, is_translation bool, audio_path text, original_lang text, quality numeric, rating_count int, attribution_url text)` in display order
  - `contributor_scores(p_city_slug text default null) returns table(user_id uuid, handle text, score int, piece_count int, places_covered int)` ordered by `score desc`, house accounts excluded
  - `rate_piece(p_piece_id uuid, p_stars int, p_lat float8 default null, p_lng float8 default null, p_accuracy_m float8 default null) returns void` (security definer)
  - `record_visit(p_place_id uuid, p_lat float8, p_lng float8, p_accuracy_m float8) returns boolean` (security definer)

Rules the tests and signatures do not determine:

```
weight w   = 2 if rating.on_site else 1
quality q  = (5 * 3.0 + sum(w * stars)) / (5 + sum(w))      -- unrated piece: 3.0
             house-account pieces: q is fixed at 3.0 regardless of ratings
display order: q desc, then house piece first, then created_at desc
score      = round(100 * sum over the author's visible pieces of greatest(0, q - 3.0))
city score = same sum over pieces whose place lies inside the city boundary
on_site    = p_accuracy_m <= 75 and place within its radius_m of (p_lat, p_lng)
```

`pieces_for_place` returns the rendition for `p_lang`; if that rendition is missing it returns the original text with `is_translation = false` and `audio_path = null`. If the piece has `own_audio_path` and `p_lang = original_lang`, `audio_path` is the own recording.

- [ ] **Step 1:** Write `tests/db/nearby.test.ts`: with places at 40 m, 210 m and 500 m from a point, `places_nearby` returns the first two in that order with `distance_m` within 2 m of the truth; a hidden place is absent; `piece_count` counts visible pieces only.
- [ ] **Step 2:** Write `tests/db/ranking.test.ts`:

```ts
test('one remote 5-star gives quality 3.333', ...)   // (15+5)/6
test('one on-site 5-star gives quality 3.571', ...)  // (15+10)/7
test('one remote 1-star gives quality 2.667', ...)   // (15+1)/6
test('order: user piece at 3.333, house piece, unrated user piece, user piece at 2.667', ...)
test('house piece stays at 3.0 after being rated 5', ...)
test('score: author with one piece at 3.333 has score 33', ...)
test('score unchanged at 33 after the author posts two more unrated pieces', ...)
test('a piece at 2.667 adds 0 to score', ...)
test('city score counts only pieces inside the city boundary', ...)
test('rate_piece: author rating own piece raises an error', ...)
test('rate_piece: second call by the same user replaces the first', ...)
test('rate_piece: accuracy 120 m at the place stores on_site = false', ...)
test('record_visit: 40 m away, accuracy 20 m, radius 100 returns true and inserts once', ...)
test('record_visit: accuracy 120 m returns false and inserts nothing', ...)
test('contributor_scores excludes the house account', ...)
```

- [ ] **Step 3:** Run `npm run test:db`. Expected: fail, functions do not exist.
- [ ] **Step 4:** Write `0002_functions.sql`.
- [ ] **Step 5:** Run `npm run db:reset && npm run test:db`. Expected: pass.
- [ ] **Step 6:** Commit: `feat: nearby, ranking and scoring`.

---

### Task 4: Walking screen, read-only

**Files:**
- Create: `src/lib/lang.ts`, `src/lib/geo.ts`, `src/lib/supabase/client.ts`, `src/lib/supabase/server.ts`, `src/components/Map.tsx`, `src/components/PlaceCard.tsx`, `src/components/LanguagePicker.tsx`, `src/app/place/[id]/page.tsx`, `tests/unit/lang.test.ts`, `tests/unit/geo.test.ts`, `tests/e2e/walk.spec.ts`
- Modify: `src/app/page.tsx`, `src/app/layout.tsx`

**Interfaces:**
- Consumes: `places_nearby`, `places_in_bounds`, `pieces_for_place`.
- Produces:
  - `type Lang = 'el' | 'en' | 'tr'`; `const LANGS: Lang[]`
  - `pickName(names: Record<string, string>, lang: Lang): string` (order: `lang`, `en`, `und`, any value)
  - `detectDefaultLang(navigatorLanguage: string): Lang` (`el*` gives `el`, `tr*` gives `tr`, otherwise `en`)
  - `useLang(): [Lang, (l: Lang) => void]`, stored in a `lang` cookie
  - `distanceM(a: {lat: number, lng: number}, b: {lat: number, lng: number}): number`
  - `isUsableFix(accuracyM: number): boolean` (true when `<= 75`)
  - `usePosition(): { status: 'pending' | 'ok' | 'denied' | 'unavailable', lat?: number, lng?: number, accuracyM?: number }` built on `watchPosition` with `enableHighAccuracy: true`
  - `<Map center places onSelect />`, `<PlaceCard place pieces lang />`

Layout follows the sketch in the spec: map on top with the user's dot and place markers, a list of nearby places with distance, then the card for the selected place showing name, quality stars, the first lines of the top piece, the author handle, "Listen", "Read", "N more" (links to `/place/[id]`) and "Add your own piece". Map style URL: `https://tiles.openfreemap.org/styles/liberty`. Default centre when there is no fix: 35.1740, 33.3640, zoom 15. The MapLibre attribution control stays visible.

- [ ] **Step 1:** Write `tests/unit/lang.test.ts` and `tests/unit/geo.test.ts`:

```ts
expect(pickName({ el: 'Πύλη Αμμοχώστου', en: 'Famagusta Gate' }, 'tr')).toBe('Famagusta Gate')
expect(pickName({ und: 'Büyük Han' }, 'el')).toBe('Büyük Han')
expect(detectDefaultLang('el-CY')).toBe('el')
expect(detectDefaultLang('de-DE')).toBe('en')
expect(distanceM({ lat: 35.1740, lng: 33.3640 }, { lat: 35.1749, lng: 33.3640 })).toBeCloseTo(100, -1)
expect(isUsableFix(75)).toBe(true); expect(isUsableFix(76)).toBe(false)
```

- [ ] **Step 2:** Write `tests/e2e/walk.spec.ts` (seed two places with one piece each through the service-role client in `beforeAll`):
  - with geolocation granted at a point 40 m from place A: the nearby list shows A first with a distance between 30 and 50 m, and the card shows A's top piece text
  - switching language to `tr` shows A's Turkish name
  - with geolocation **denied**: the map renders, a notice says location is off, and tapping place B's marker opens B's card (Review Focus 1)
  - `/place/[id]` lists all pieces for the place in display order
- [ ] **Step 3:** Run both. Expected: fail.
- [ ] **Step 4:** Implement the files above.
- [ ] **Step 5:** Run `npm test && npm run test:e2e`. Expected: pass.
- [ ] **Step 6:** Commit: `feat: walking screen`.

---

### Task 5: Sign-in and profile handle

**Files:**
- Create: `src/app/auth/sign-in/page.tsx`, `src/app/auth/callback/route.ts`, `src/app/auth/welcome/page.tsx`, `src/app/actions/profile.ts`, `src/lib/auth.ts`, `tests/e2e/auth.spec.ts`
- Modify: `supabase/migrations/0002_functions.sql` (trigger creating a `profiles` row for each new `auth.users` row)

**Interfaces:**
- Produces:
  - `getUser(): Promise<{ id: string, handle: string | null, isAdmin: boolean } | null>` (server)
  - `requireUser(returnTo: string): Promise<{ id: string, handle: string, isAdmin: boolean }>`; redirects to `/auth/sign-in?next=...` when signed out and to `/auth/welcome?next=...` when `handle` or `accepted_terms_at` is missing
  - server action `completeProfile(handle: string, acceptedTerms: boolean, is16: boolean): Promise<{ ok: true } | { ok: false, error: 'taken' | 'invalid' | 'terms' }>`

Sign-in is by email magic link (Supabase OTP); no passwords. Handles are 3 to 20 characters of `a-z`, `0-9`, `_`, stored lower-case; `guide` and `admin` are reserved. The welcome page has two required checkboxes: "I am 16 or older" and "I accept the terms of use" (linking `/terms` and `/privacy`).

- [ ] **Step 1:** Write `tests/e2e/auth.spec.ts` (read the magic link from the local Supabase mail inbox):
  - a new user signing in lands on `/auth/welcome`; submitting without both boxes ticked shows an error; a valid handle with both ticked returns them to `next`
  - handle `Guide` is rejected as taken; `ab` is rejected as invalid
  - a signed-out visitor opening `/add/place` is sent to sign-in and returned there afterwards
- [ ] **Step 2:** Run. Expected: fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm run test:e2e`. Expected: pass.
- [ ] **Step 5:** Commit: `feat: sign-in and handles`.

---

### Task 6: Translation and audio pipeline

**Files:**
- Create: `src/lib/generation/types.ts`, `src/lib/generation/google.ts`, `src/lib/generation/fake.ts`, `src/lib/generation/renditions.ts`, `src/lib/supabase/admin.ts`, `tests/unit/renditions.test.ts`

**Interfaces:**
- Produces:
  - `interface Translator { translate(text: string, to: Lang, from?: string): Promise<{ text: string, detectedFrom: string }> }`
  - `interface Speaker { speak(text: string, lang: Lang): Promise<{ bytes: Uint8Array, mime: 'audio/mpeg' }> }`
  - `interface RenditionStore { save(pieceId: string, lang: Lang, r: { text: string, isTranslation: boolean, audio?: { bytes: Uint8Array, mime: string } }): Promise<void> }`
  - `generateRenditions(piece: { id: string, text: string, lang: string }, deps: { translator: Translator, speaker: Speaker, store: RenditionStore }): Promise<Array<{ lang: Lang, text: boolean, audio: boolean }>>`
  - `getGenerationDeps(): { translator, speaker, store }` choosing `google` or `fake` from `GENERATION_PROVIDER`
- `google.ts` calls `https://translation.googleapis.com/language/translate/v2` and `https://texttospeech.googleapis.com/v1/text:synthesize` with `GOOGLE_API_KEY`, MP3 output, language codes `el-GR`, `en-GB`, `tr-TR`, 15 s timeout per call.
- `fake.ts` returns `"[to] " + text` and a few fixed bytes; a text containing `FAIL_TRANSLATE` or `FAIL_SPEAK` makes the matching call throw.

Behaviour: for each of the three languages, the text is the original when `lang` equals the piece language, otherwise the translation. When the piece language is not one of the three (`und`), all three are translations with the source auto-detected. Each language is independent: a failure in one never prevents saving the others. If translation fails for a language nothing is saved for it; if only speech fails the text rendition is saved without audio.

- [ ] **Step 1:** Write `tests/unit/renditions.test.ts` with the fake providers and an in-memory store:

```ts
test('en piece: saves en as original, el and tr as translations, all with audio', ...)
test('piece in "und": all three saved as translations', ...)
test('FAIL_SPEAK: three text renditions saved, none with audio, result audio:false', ...)
test('translator throws for tr only: el and en saved, tr absent, no exception', ...)
```

- [ ] **Step 2:** Run `npm test`. Expected: fail.
- [ ] **Step 3:** Implement. The real `RenditionStore` uploads to `audio/gen/{piece_id}/{lang}.mp3` and upserts `piece_renditions` using the service-role client.
- [ ] **Step 4:** Run `npm test`. Expected: pass.
- [ ] **Step 5:** With a real `GOOGLE_API_KEY` in `.env.local`, run `npx tsx scripts/try-generation.ts "The Famagusta Gate was built in 1567."` (a ten-line script printing the three texts and writing three MP3 files to a temp folder). Expected: Greek and Turkish text and three playable files. If no key is available yet, mark this step blocked and continue; Task 13 repeats it.
- [ ] **Step 6:** Commit: `feat: translation and audio pipeline`.

---

### Task 7: Adding places and pieces

**Files:**
- Create: `src/lib/pieces/validate.ts`, `src/app/actions/pieces.ts`, `src/app/actions/places.ts`, `src/app/add/piece/[placeId]/page.tsx`, `src/app/add/place/page.tsx`, `src/components/DictateButton.tsx`, `src/components/Recorder.tsx`, `tests/unit/validate.test.ts`, `tests/db/pieces.test.ts`, `tests/e2e/add.spec.ts`
- Modify: `supabase/migrations/0002_functions.sql`

**Interfaces:**
- Consumes: `requireUser`, `generateRenditions`, `getGenerationDeps`.
- Produces:
  - `validatePieceText(raw: string): { ok: true, text: string } | { ok: false, error: 'too_short' | 'too_long' }` (trims, collapses runs of blank lines, counts characters 80 to 1200)
  - `validatePlaceName(raw: string): { ok: true, name: string } | { ok: false, error: 'invalid' }` (2 to 80 characters after trimming)
  - SQL `create_piece(p_place_id uuid, p_text text, p_lang text) returns uuid` and `update_piece(p_piece_id uuid, p_text text, p_lang text) returns void` (security definer; enforce author, length, and the limit of 10 per 24 hours with error code `rate_limited`)
  - SQL `places_within(p_lat float8, p_lng float8, p_m int) returns setof places`
  - server actions `postPiece(placeId, text, lang): Promise<{ ok: true, pieceId: string, renditions: Array<{lang: Lang, text: boolean, audio: boolean}> } | { ok: false, error: string }>`, `editPiece(pieceId, text, lang)`, `deletePiece(pieceId)`, `retryRenditions(pieceId)`, `saveOwnRecording(pieceId, formData)`, `createPlace(name, lat, lng, confirmNew: boolean): Promise<{ ok: true, placeId: string } | { ok: false, error: 'invalid' } | { ok: false, error: 'similar', places: Array<{ id: string, name: string, distanceM: number }> }>`

Behaviour:
- `postPiece` and `editPiece` save the piece first, then run `generateRenditions` and return its result. A generation failure never undoes the save. `editPiece` keeps ratings, deletes the old renditions and regenerates. `retryRenditions` is available to the author and to admins.
- The piece form has a language select (Greek, English, Turkish, Other; default the reader's language; Other stores `und`), a character counter, and a mic button.
- `DictateButton` uses `SpeechRecognition` or `webkitSpeechRecognition` with `el-GR`, `en-GB` or `tr-TR` and appends final results to the text box. It renders nothing when neither exists.
- `Recorder` (shown after posting, optional) uses `MediaRecorder`, max 3 minutes, uploads to `audio/own/{piece_id}` with the recorded mime type and sets `own_audio_path`. It renders nothing when `MediaRecorder` is missing.
- `createPlace` with `confirmNew = false` returns `similar` when `places_within(lat, lng, 30)` is not empty. The pin page centres on the current position or, without one, the default centre; the pin is placed by moving the map under a fixed crosshair.

- [ ] **Step 1:** Write `tests/unit/validate.test.ts`:

```ts
expect(validatePieceText('  ' + 'a'.repeat(79) + '  ')).toEqual({ ok: false, error: 'too_short' })
expect(validatePieceText('a'.repeat(80)).ok).toBe(true)
expect(validatePieceText('a'.repeat(1201))).toEqual({ ok: false, error: 'too_long' })
expect(validatePlaceName(' x ')).toEqual({ ok: false, error: 'invalid' })
```

- [ ] **Step 2:** Write `tests/db/pieces.test.ts`: `create_piece` by a signed-in user returns an id; an 11th piece inside 24 hours raises `rate_limited`; `update_piece` by a non-author raises; `update_piece` leaves the piece's ratings in place; text of 79 characters raises.
- [ ] **Step 3:** Write `tests/e2e/add.spec.ts`:
  - a signed-in user posts a piece on place A; it appears on `/place/[id]` and a reader in `tr` sees `[tr] ` followed by the text (fake provider)
  - posting text that contains `<b>bold</b>` shows those characters literally on the place page (Review Focus 4)
  - posting text with `FAIL_SPEAK` succeeds; the place page shows "Audio not ready" and the author sees "Try again"; the piece text is readable (Review Focus 2)
  - editing a rated piece keeps its star count
  - dropping a pin 10 m from place A shows "Is it one of these?" listing A; choosing "No, it's new" creates the place (Review Focus 5)
  - deleting a piece removes it from the place page
- [ ] **Step 4:** Run all three suites. Expected: fail.
- [ ] **Step 5:** Implement.
- [ ] **Step 6:** Run `npm test && npm run db:reset && npm run test:db && npm run test:e2e`. Expected: pass.
- [ ] **Step 7:** Commit: `feat: add places and pieces`.

---

### Task 8: Listening, walk mode and visits

**Files:**
- Create: `src/components/PiecePlayer.tsx`, `src/lib/surfacing.ts`, `src/app/actions/visits.ts`, `tests/unit/surfacing.test.ts`, `tests/e2e/listen.spec.ts`
- Modify: `src/app/page.tsx`, `src/components/PlaceCard.tsx`

**Interfaces:**
- Consumes: `usePosition`, `isUsableFix`, `distanceM`, `record_visit`, `pieces_for_place`.
- Produces:
  - `chooseSurfaced(input: { fix: { lat: number, lng: number, accuracyM: number }, places: Array<{ id: string, lat: number, lng: number, radius_m: number }>, current: string | null, alreadySurfaced: Set<string> }): string | null`
  - `<PiecePlayer src title onEnded />` (an `<audio>` element with play/pause and a progress bar; shows "Audio not ready" when `src` is null)
  - server action `markVisited(placeId: string, lat: number, lng: number, accuracyM: number): Promise<boolean>`

Rules for `chooseSurfaced`:
- an unusable fix (accuracy above 75 m) returns `current` unchanged
- candidates are places whose distance is within their `radius_m`; the nearest wins
- if `current` is still a candidate, it stays unless another candidate is nearer by more than 15 m
- a place in `alreadySurfaced` is not surfaced again in the same session unless it is `current`

Walk mode is a toggle on the walking screen, off by default, remembered in `localStorage`. When a new place is surfaced its card opens; with walk mode on and after the toggle tap (which unlocks audio), the top piece plays automatically. When a signed-in user has a usable fix inside a place's radius, `markVisited` is called once per place per session and the card shows "Visited".

- [ ] **Step 1:** Write `tests/unit/surfacing.test.ts`:

```ts
test('accuracy 120 m keeps current', ...)
test('inside A only: returns A', ...)
test('inside A and B, B nearer by 5 m, current A: stays A', ...)      // Review Focus 3
test('inside A and B, B nearer by 30 m, current A: switches to B', ...)
test('A already surfaced and not current: returns null', ...)
test('outside every radius: returns null', ...)
```

- [ ] **Step 2:** Write `tests/e2e/listen.spec.ts`: tapping "Listen" starts the audio element playing; with walk mode on, moving the mocked position from 300 m to 20 m of place A opens A's card and its audio starts; a signed-in user at 20 m with accuracy 10 m sees "Visited"; at accuracy 200 m no "Visited" appears.
- [ ] **Step 3:** Run. Expected: fail.
- [ ] **Step 4:** Implement.
- [ ] **Step 5:** Run `npm test && npm run test:e2e`. Expected: pass.
- [ ] **Step 6:** Commit: `feat: listening, walk mode, visits`.

---

### Task 9: Rating pieces

**Files:**
- Create: `src/components/Stars.tsx`, `src/app/actions/ratings.ts`, `tests/e2e/rate.spec.ts`
- Modify: `src/components/PlaceCard.tsx`, `src/app/place/[id]/page.tsx`

**Interfaces:**
- Consumes: `rate_piece`, `usePosition`, `requireUser`.
- Produces: server action `ratePiece(pieceId: string, stars: 1|2|3|4|5, fix?: { lat: number, lng: number, accuracyM: number }): Promise<{ ok: true } | { ok: false, error: 'own_piece' | 'signed_out' }>`; `<Stars value onRate readOnly />`.

Each piece shows its quality as stars (one decimal) and its rating count. A signed-in reader sees five tappable stars with their own rating filled in. A signed-out tap goes to sign-in and returns. Authors see their own piece's stars read-only. The latest fix is sent with the rating when one exists. A rating given on-site shows a small "rated here" mark to the rater.

- [ ] **Step 1:** Write `tests/e2e/rate.spec.ts`: a reader rates a piece 5 from far away and the displayed quality becomes 3.3; a second reader at 20 m with accuracy 10 m rates 5 and sees "rated here"; the same reader at accuracy 200 m does not (Review Focus 3); an author cannot tap stars on their own piece; changing a rating from 5 to 1 changes the displayed quality.
- [ ] **Step 2:** Run. Expected: fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm run test:e2e`. Expected: pass.
- [ ] **Step 5:** Commit: `feat: ratings`.

---

### Task 10: Profiles and leaderboard

**Files:**
- Create: `src/app/u/[handle]/page.tsx`, `src/app/leaderboard/[city]/page.tsx`, `tests/e2e/profile.spec.ts`
- Modify: `supabase/migrations/0002_functions.sql`, `src/app/layout.tsx` (navigation links)

**Interfaces:**
- Consumes: `contributor_scores`.
- Produces: SQL `profile_summary(p_handle text) returns table(handle text, score int, piece_count int, places_covered int, places_visited int)`.

The profile shows score, number of pieces, places covered, places visited, and the person's pieces with each one's place and quality. The leaderboard shows rank, handle, score and piece count for the top 100 in the city, linking to profiles. House accounts have no profile page (404) and never appear on the board.

- [ ] **Step 1:** Write `tests/e2e/profile.spec.ts`: after one remote 5-star rating on the author's only piece, `/u/[handle]` shows score 33 and 1 piece; `/leaderboard/nicosia` lists that author at rank 1 above an author with no ratings; `/u/guide` returns 404; a piece outside the Nicosia boundary raises the profile score but not the Nicosia board score.
- [ ] **Step 2:** Run. Expected: fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm run db:reset && npm run test:e2e`. Expected: pass.
- [ ] **Step 5:** Commit: `feat: profiles and leaderboard`.

---

### Task 11: Reports and admin

**Files:**
- Create: `src/app/actions/reports.ts`, `src/app/admin/page.tsx`, `src/components/ReportButton.tsx`, `tests/e2e/admin.spec.ts`

**Interfaces:**
- Consumes: `requireUser`, Task 2 access rules, `retryRenditions`.
- Produces: server actions `report(targetType: 'piece' | 'place', targetId: string, reason: string): Promise<{ ok: boolean }>`, `setHidden(targetType, targetId, hidden: boolean)`, `resolveReport(reportId)`; the last two reject non-admins.

Every piece and place has a "Report" control asking for a short reason (up to 300 characters). `/admin` (404 for non-admins) lists open reports newest first with the reported content, and offers Hide, Unhide, Resolve and "Regenerate audio". Hidden content disappears for everyone but admins and stops counting toward its author's score.

- [ ] **Step 1:** Write `tests/e2e/admin.spec.ts`: a user reports a piece; a non-admin gets 404 on `/admin`; the admin sees the report, hides the piece, and it is gone from the place page for an anonymous visitor; the author's score drops accordingly; unhiding restores it.
- [ ] **Step 2:** Run. Expected: fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm run test:e2e`. Expected: pass.
- [ ] **Step 5:** Commit: `feat: reports and admin`.

---

### Task 12: Seeding the walled city

**Files:**
- Create: `scripts/seed-nicosia.ts`, `scripts/lib/overpass.ts`, `scripts/lib/wikipedia.ts`, `scripts/lib/starter.ts`, `tests/unit/seed.test.ts`, `tests/fixtures/overpass-sample.json`, `tests/fixtures/wikipedia-summary-sample.json`

**Interfaces:**
- Consumes: `generateRenditions`, `getGenerationDeps`, service-role client, the house profile `guide`.
- Produces:
  - `parseOverpass(json: unknown): Array<{ sourceRef: string, names: Record<string, string>, lat: number, lng: number, wikipedia?: { lang: string, title: string } }>` (`sourceRef` like `node/123`; ways and relations use their centre; elements without any name are dropped; `names` takes `name:el`, `name:en`, `name:tr`, and `name` as `und`)
  - `starterText(extract: string): string | null` (cuts at the last sentence end at or before 1200 characters; returns null when the result is under 80)
  - CLI: `npx tsx scripts/seed-nicosia.ts [--dry-run] [--no-pieces]`

The script:
1. Queries Overpass for named features within 900 m of 35.1740 N, 33.3640 E tagged `historic=*`, `tourism=attraction|museum|gallery|artwork`, or `amenity=place_of_worship`. Before the first real run, open the dry-run output on a map and confirm the circle covers the full ring of walls on both sides of the Green Line; adjust the centre or radius if it does not.
2. Upserts places on `(source, source_ref)` with `source = 'osm'`, so re-running never duplicates.
3. For each place with a `wikipedia` tag, fetches `https://{lang}.wikipedia.org/api/rest_v1/page/summary/{title}` with a descriptive `User-Agent`, at most one request per second.
4. Where `starterText` gives a result and the place has no house piece yet, inserts a piece authored by `guide` with `original_lang` set to the article's language, `attribution_url` set to the article URL, then runs `generateRenditions`.
5. Prints counts: places added, places already present, starter pieces added, places without an article.

`--dry-run` prints what would be written and calls no paid service.

- [ ] **Step 1:** Save a small real Overpass response and one Wikipedia summary response as fixtures. Write `tests/unit/seed.test.ts`: `parseOverpass` on the fixture yields the expected count, a way's centre is used, an unnamed element is dropped, and `name:tr` lands in `names.tr`; `starterText` on a 2000-character extract ends with a full stop and is at most 1200 characters; on a 40-character extract it is null.
- [ ] **Step 2:** Run `npm test`. Expected: fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test`. Expected: pass.
- [ ] **Step 5:** Run `npx tsx scripts/seed-nicosia.ts --dry-run` against the local database. Expected: a list of several dozen places including the Famagusta Gate, Büyük Han and Selimiye Mosque, and zero writes. Run it twice without `--dry-run` using `GENERATION_PROVIDER=fake`; the second run must report 0 places added and 0 starter pieces added.
- [ ] **Step 6:** Commit: `feat: seed import for walled Nicosia`.

---

### Task 13: Legal pages, attribution and going live

**Files:**
- Create: `src/app/terms/page.tsx`, `src/app/privacy/page.tsx`, `src/components/Attribution.tsx`, `README.md`, `tests/e2e/legal.spec.ts`
- Modify: `src/components/PlaceCard.tsx`, `src/app/place/[id]/page.tsx`, `src/app/layout.tsx`

**Interfaces:**
- Consumes: everything above.
- Produces: a deployed app and a README with setup, environment variables, the seed command and how to make an account an admin (`update profiles set is_admin = true where handle = '...'`).

Terms of use must state: minimum age 16; contributors keep ownership of their pieces and grant the app a licence to store, translate, voice and show them; content may be hidden or removed; accounts can be deleted, which removes the person's pieces and ratings. The privacy notice must state: location is used in the browser and sent only when rating or recording a visit; what is stored (email, handle, pieces, ratings, visits, own recordings); the processors (Supabase, the hosting provider, Google for translation and speech); how to delete an account. Both pages carry a visible "Draft, pending owner review" line until the owner approves them. A "Delete my account" button on the user's own profile performs the deletion.

- [ ] **Step 1:** Write `tests/e2e/legal.spec.ts`: `/terms` and `/privacy` render and are linked from the footer; a starter piece shows "From Wikipedia, CC BY-SA" linking to its article; a place with `source = 'osm'` shows "© OpenStreetMap contributors"; the map attribution is visible on the walking screen; deleting an account removes that user's pieces from their place page.
- [ ] **Step 2:** Run. Expected: fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the full suite: `npm test && npm run db:reset && npm run test:db && npm run test:e2e`. Expected: pass.
- [ ] **Step 5:** Commit: `feat: legal pages and attribution`.
- [ ] **Step 6 (needs the owner):** The owner creates a Supabase project, a Google Cloud API key with Translation and Text-to-Speech enabled, and a hosting project, and supplies the values named in `.env.example`. Then: `npx supabase db push`, deploy, set `GENERATION_PROVIDER=google`, repeat Task 6 Step 5 if it was blocked, run `scripts/seed-nicosia.ts` against production, and mark the owner's account as admin.
- [ ] **Step 7:** On a phone, over HTTPS: open the app, allow location, confirm a nearby place and its audio play in each of the three languages, post one piece by dictation, and rate another. Record the result in `CHANGELOG.md`.
