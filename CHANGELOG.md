# Changelog

## Task 1: Project skeleton (2026-11-30)
- Scaffolded Next.js (TypeScript, App Router, src dir, ESLint, Tailwind) in the project root.
- Added `@supabase/supabase-js`, `@supabase/ssr`, `maplibre-gl`; dev deps `vitest`, `@playwright/test`, `supabase`.
- Added `supabase/config.jsonc` (written by Supabase CLI 3.4.0, which no longer emits `config.toml`).
- Added npm scripts `test`, `test:db`, `test:e2e`, `db:reset`; `vitest.config.ts`, `playwright.config.ts` (Pixel 7 profile, `GENERATION_PROVIDER=fake`).
- Added PWA manifest linked from the root layout (no service worker), minimal home page with `<main>`, smoke tests, `.env.example`.

## Task 2: Schema and access rules (2026-11-30)
- Added `supabase/migrations/0001_schema.sql`: PostGIS, tables (profiles, cities, places, pieces, piece_renditions, ratings, visits, reports), `auth.users` -> `profiles` trigger, `is_admin()` security-definer helper, column-level grants plus RLS policies, public `audio` bucket.
- Added `supabase/seed.sql`: `nicosia` city (8 km buffer) and `guide` house profile (login-less `auth.users` row).
- Added `tests/db/helpers.ts` (`asAnon`, `asUser`, `asAdmin`, `asService`, `userId`, `resetDb`), `tests/db/setup.ts` (loads `.env.local`), `tests/db/rls.test.ts`; Vitest runs files serially.

## Task 3: Nearby, ranking and scoring functions (2026-11-30)
- Added `supabase/migrations/0002_functions.sql`: `places_nearby`, `places_in_bounds`, `pieces_for_place`, `contributor_scores`, `rate_piece`, `record_visit` and the `piece_stats` view. Read functions are security definer and filter hidden places and pieces themselves; execute is revoked from public, anon and authenticated and granted explicitly (`rate_piece`, `record_visit` to authenticated only).
- Added `tests/db/nearby.test.ts` and `tests/db/ranking.test.ts`.

## Task 4: Walking screen, read-only (2026-11-30)
- Added the walking screen: MapLibre map with user dot and place markers (`places_in_bounds` on moveend), nearby list (`places_nearby`, refreshed after 25 m of movement), place card with plain `<audio controls>` or "Audio not ready", and `/place/[id]` listing all pieces; location-off notice hides the list.
- Added `src/lib/{lang,geo,lang.server,useLang,usePosition,types}.ts`, Supabase `@supabase/ssr` browser/server clients, `LanguagePicker` in the root layout (`lang` cookie), unit tests and `tests/e2e/walk.spec.ts`.

## Task 5: Sign-in and profile handle (2026-11-30)
- Email magic-link sign-in (`/auth/sign-in`, `/auth/callback`), first-run `/auth/welcome` (handle, 16+ and terms checkboxes), `completeProfile` and `signOut` server actions, `getUser`/`requireUser` in `src/lib/auth.ts`, `safeNext` open-redirect guard, `src/proxy.ts` session refresh, header sign-in/sign-out, placeholder `/add/place`.
- Added `my_profile()` to `0002_functions.sql` and `0003_handle_rules.sql` (handle format check). Local auth config: allow-listed `localhost:3000` redirects, raised email rate limit. Playwright now runs with one worker (specs share the database).
- Added `tests/db/profile.test.ts`, `tests/unit/{safe-next,complete-profile}.test.ts`, `tests/e2e/auth.spec.ts`.
- Task 5 fix round 1: `0004_complete_profile.sql` removes client writes to `profiles` and adds `complete_profile()` (handle set once, terms timestamp set by the database, `admin` blocked by a check constraint); magic link now uses the token-hash flow (custom template in `supabase/templates/magic_link.html`) so it opens in any browser; `asAdmin` default handle is now `site_admin`.

## Task 6: Translation and audio pipeline (2026-11-30)
- Added `src/lib/generation/` (`types`, `google`, `fake`, `renditions`, `deps`): `generateRenditions` produces el/en/tr text and MP3 audio per piece, each language independent (translation failure saves nothing for that language; speech failure saves text only). `getGenerationDeps()` (in `deps.ts`, with the Supabase-backed store) picks `google` or `fake` from `GENERATION_PROVIDER` (unset: fake outside production, error in production).
- Added `src/lib/supabase/admin.ts` (service-role client, `server-only`), the `server-only` dependency, `tests/unit/renditions.test.ts` and `scripts/try-generation.ts` (Step 5; not run, no key).

## Task 7: Adding places and pieces (2026-11-30)
- Added `0005_pieces.sql`: `create_piece` / `update_piece` (author, 80-1200 trimmed characters, 10 per rolling 24 hours, `rate_limited`), `places_within`, check constraints on `places.radius_m` (20-500) and `pieces.original_lang`, and a before-insert rule that gives client-inserted places the default radius.
- Added `/add/piece/[placeId]` (post, or edit with `?edit=`) and `/add/place` (pin under a fixed crosshair, "Is it one of these?" within 30 m), server actions `postPiece`, `editPiece`, `deletePiece`, `retryRenditions`, `saveOwnRecording`, `createPlace`, `validatePieceText` / `validatePlaceName`, optional `DictateButton` and `Recorder` (render nothing without the browser API), and Edit / Delete / Try again on `/place/[id]`. The walking screen links to "Add a place".
- Server actions body limit raised to 6 MB for recordings. `signIn`/`magicLink` moved to `tests/e2e/helpers.ts`; added `tests/unit/validate.test.ts`, `tests/db/pieces.test.ts`, `tests/e2e/add.spec.ts`.
- Task 7 fix round 1: `0006_limits.sql` adds the `piece_events` log (posts, edits, retries survive deletes), 10 posts and 30 edits+retries per 24 hours, `claim_retry`, `create_place` (clients can no longer insert places directly); editing clears the author's own recording; retry regenerates only languages missing audio (`generateRenditions` takes `only`).

## Task 8: Listening, walk mode and visits (2026-11-30)
- Added `PiecePlayer` (play/pause, progress bar, "Audio not ready"), used on the place card and `/place/[id]`; `chooseSurfaced` (`src/lib/surfacing.ts`, 15 m switch margin, session memory); `markVisited` server action over `record_visit`; `0007_visits.sql` with `my_visited(uuid[])` (authenticated only) so earlier visits show "Visited".
- Walking screen: "Walk mode" toggle (`aria-pressed`, remembered in `localStorage`, tap unlocks audio), surfaced place opens its card and plays its top piece (a playing piece finishes first; "Tap to listen" if the browser refuses). State lives in `src/lib/useWalkMode.ts`.
- Fixes: the map centres on the first fix only and has a "Recentre" button; a transient position error keeps the last good fix (only a refusal shows the location-off notice).
- Added `tests/unit/{surfacing,mark-visited}.test.ts`, `tests/db/visits.test.ts`, `tests/e2e/listen.spec.ts` (silent WAV uploaded to the `audio` bucket) and map/position cases in `tests/e2e/walk.spec.ts`.
- Task 8 fix round 1: the walking screen now owns one always-mounted `<audio>`; `PiecePlayer` (with `shared`) and `PlaceCard` drive it by changing its src, so the walk-mode unlock holds for every later place and a playing piece is never cut off by a card change. Turning walk mode on inside a surfaced place plays its piece. On `/place/[id]` starting one player pauses the others.
- Task 8 fix round 2: a "now playing" bar (`NowPlaying.tsx`) on the walking screen names the piece loaded in the shared audio element and pauses/resumes it whichever card is open; a card's player picks up an already-playing piece on mount.

## Task 9: Rating pieces (2026-11-30)
- Server action `ratePiece` (`src/app/actions/ratings.ts`): validates stars (integer 1 to 5) and fix numbers, calls `rate_piece` as the signed-in user; signed-out returns `signed_out` (no redirect), own piece `own_piece`, anything else `failed`. The database decides `on_site`.
- `src/components/Stars.tsx`: `Stars` (five "Rate N stars" buttons with `aria-pressed`, or read-only with a label such as "3.3 out of 5, 4 ratings") and `PieceRating` (quality, count, "rated here", error text; signed-out tap goes to `/auth/sign-in?next=`). Authors see read-only stars. Replaces the old display-only `Stars` in `PlaceCard.tsx`.
- Walking screen passes its latest fix and refetches pieces after a rating; `/place/[id]` reads the reader's own ratings in one query and calls `router.refresh()`.
- Added `tests/e2e/rate.spec.ts` (far rating 3.3, 5 to 1 gives 2.7, on-site "rated here", 200 m fix is not on-site, author read-only, signed-out redirect, walking screen).

## Task 10: Profiles and leaderboard (2026-11-30)
- Migration `0009_profiles.sql`: `profile_summary(handle)` and `profile_pieces(handle, lang)` (security definer, anon and authenticated; no rows for unknown handles and house accounts; non-hidden pieces at non-hidden places only; visits exposed only as a count).
- `/u/[handle]` (score, pieces, places covered, places visited, the author's pieces with place link and quality; 404 for no profile) and `/leaderboard/[city]` (top 100 from `contributor_scores`, 404 for an unknown city).
- Header "Leaderboard" link and own-handle link to the profile; `@handle` on the place page and place card links to the profile except for house accounts.
- Added `tests/db/profiles.test.ts` and `tests/e2e/profile.spec.ts`.
- Task 10 fix round 1: migration `0010_hidden_places.sql` makes a hidden place hide its pieces everywhere (`piece_stats`, `contributor_scores` now with `limit 100`, `rate_piece`, `claim_retry` for non-admins, `pieces` select policy and so renditions); added db and e2e tests for it and for the profile links in the header, place page and place card.

## Task 11: Reports and admin (2026-12-01)
- Migration `0011_reports.sql`: `report_content(type, id, reason)` (security definer, authenticated only; `not_authenticated`, `profile_incomplete`, `invalid`, `not_found` for content a non-admin cannot see, `rate_limited` at 20 reports per 24 hours; a repeat of an open report is a no-op). Direct client inserts into `reports` are revoked, and `reports.reason` is now required with a 1 to 300 character check.
- Server actions `report`, `setHidden`, `resolveReport` (`src/app/actions/reports.ts`); the last two reject non-admins and run in the admin's own session. `ReportButton` on every place and piece (not the reader's own pieces); `/admin` lists open reports newest first with Hide/Unhide, Resolve and Regenerate audio (404 for everyone but admins); header "Admin" link for admins.
- Added `tests/db/reports.test.ts` and `tests/e2e/admin.spec.ts`.

## Task 12: Seeding the walled city (2026-12-01)
- `npm run seed:nicosia -- [--dry-run] [--no-pieces] [--yes] [--geojson <file>] [--overpass-file <file>]` (`scripts/seed-nicosia.ts`, helpers in `scripts/lib/{overpass,wikipedia,starter}.ts`): imports named historic, attraction, museum, gallery, artwork and place-of-worship features within 900 m of the walls (OSM, `source = 'osm'`), adds a Wikipedia starter piece (80 to 1200 characters, `attribution_url` = article URL, renditions generated) under the house profile `guide` for places with a `wikipedia` tag, and prints counts. Idempotent; never writes `hidden`; a place or house piece an admin hid stays hidden and is not duplicated. Creates the `nicosia` city and the `guide` house profile when missing (production has no `seed.sql`).
- The circle is centred on 35.1757 N, 33.3639 E (the OSM walls relation's centre) instead of the brief's 35.1740, 33.3640, which clipped the northern wall.
- Script safeguards: prints the database host and requires `--yes` for anything but localhost; stops before writing when `GENERATION_PROVIDER=google` has no `GOOGLE_API_KEY`; Wikipedia at most one request per second with retry on 429/5xx.
- Added dev dependency `tsx`; the npm script runs it with `--conditions=react-server` so `server-only` is a no-op, and loads `.env.local` if present.
- Added `tests/unit/seed.test.ts` and fixtures `tests/fixtures/overpass-sample.json`, `tests/fixtures/wikipedia-summary-sample.json`.
- Task 12 fix round 1: the seed script now repairs house pieces whose el/en/tr renditions are missing or have no audio (visible pieces only, "starter pieces repaired"); updates to existing places only fill gaps (missing name keys, null `wikipedia_url`); places with no usable `wikipedia` tag, or whose tagged article is a 404, get their article through the Wikidata item (`scripts/lib/wikidata.ts`, `wbgetentities` in batches, en then el then tr; "resolved via Wikidata"); `#fragment` and repeated language prefix (`en:En:Title`) are stripped from `wikipedia` tags. Added `tests/fixtures/wikidata-sitelinks-sample.json` and tests.

## Task 13: Legal pages, attribution and account deletion (2026-12-03)
- `/terms` and `/privacy` (draft, with owner placeholders for contact and region), a footer on every page with Terms, Privacy and the OpenStreetMap credit, `Attribution` component ("From Wikipedia, CC BY-SA" linking only https wikipedia.org URLs; "© OpenStreetMap contributors" for `source = 'osm'`) on the place card and place page, map attribution always expanded with a fixed OpenStreetMap credit.
- "Delete my account" on the user's own profile (typed-handle confirmation); server action `deleteAccount` (`src/app/actions/account.ts`) removes the caller's audio objects, then the auth user (cascades), signs out and redirects to `/` with "Your account was deleted.".
- Logged production 404: not reproduced on `/` in headless Chromium (favicon and manifest return 200); the manifest had no icons and `/apple-touch-icon.png` returned 404. Added `public/icon-192.png` and `public/icon-512.png`, listed them in the manifest, and linked the apple touch icon in the layout metadata.
- README replaced: setup, tests, environment variables, generation providers, seeding, admin, going-live checklist, known limits.
- Added `tests/e2e/legal.spec.ts`. Steps 6 and 7 (hosted setup, phone check) are left to the owner.
